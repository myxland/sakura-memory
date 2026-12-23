/**
 * 记忆质量反馈与体检。
 *
 * - 用户/系统对单条记忆的反馈落 memory_feedback（不回写正文）；
 * - 体检只返回计数、分布、问题 id 与下一步，不返回记忆正文；
 * - useful 反馈会轻量强化 last_reinforced_at，其余信号保留给汇总与后续审核。
 */

import { ulid } from '../util/ids.js'

export const FEEDBACK_SIGNALS = Object.freeze(['useful', 'irrelevant', 'wrong', 'should_forget', 'confirmed', 'corrected'])

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensureFeedbackTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_feedback (
    id TEXT PRIMARY KEY,
    memory_id TEXT NOT NULL,
    signal TEXT NOT NULL,
    note TEXT,
    source TEXT NOT NULL DEFAULT 'user',
    actor TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_memory_feedback_memory ON memory_feedback(memory_id, created_at DESC)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_memory_feedback_signal ON memory_feedback(signal, created_at DESC)')
}

export function recordMemoryFeedback(db, { memoryId, signal, note = '', source = 'user', actor = 'user', nowMs } = {}) {
  ensureFeedbackTable(db)
  const id = String(memoryId ?? '').trim()
  const sig = String(signal ?? '').trim()
  if (!id) return { ok: false, reason: 'memory_id_required' }
  if (!FEEDBACK_SIGNALS.includes(sig)) return { ok: false, reason: 'invalid_signal' }
  const row = db.prepare('SELECT id, lifecycle FROM memories WHERE id = ?').get(id)
  if (!row) return { ok: false, reason: 'memory_not_found' }
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const fbId = 'fb_' + ulid(now)
  db.prepare('INSERT INTO memory_feedback(id, memory_id, signal, note, source, actor, created_at) VALUES(?,?,?,?,?,?,?)').run(
    fbId,
    id,
    sig,
    note ? String(note).replace(/\s+/g, ' ').slice(0, 200) : null,
    String(source).slice(0, 40),
    String(actor).slice(0, 40),
    nowIso(now),
  )
  let effect = 'recorded'
  if (sig === 'useful') {
    try {
      db.prepare('UPDATE memories SET last_reinforced_at = ? WHERE id = ?').run(nowIso(now), id)
      effect = 'reinforced'
    } catch {
      effect = 'recorded'
    }
  }
  return { ok: true, id: fbId, memoryId: id, signal: sig, effect }
}

export function listMemoryFeedback(db, { memoryId = null, signal = null, limit = 50 } = {}) {
  ensureFeedbackTable(db)
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const where = []
  const args = []
  if (memoryId) { where.push('memory_id = ?'); args.push(String(memoryId)) }
  if (signal) { where.push('signal = ?'); args.push(String(signal)) }
  const sql = `SELECT id, memory_id, signal, note, source, actor, created_at FROM memory_feedback${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC LIMIT ?`
  args.push(n)
  return db.prepare(sql).all(...args).map((r) => ({
    id: r.id,
    memoryId: r.memory_id,
    signal: r.signal,
    note: r.note ?? null,
    source: r.source,
    actor: r.actor,
    createdAt: r.created_at,
  }))
}

function countBy(rows, key = 'k') {
  const out = {}
  for (const r of rows) out[String(r[key] ?? 'unknown')] = Number(r.c ?? 0)
  return out
}

/**
 * 记忆体检报告（不含正文）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{nowMs?:number, staleDays?:number, sampleLimit?:number}} [opts]
 */
export function memoryQualityReport(db, { nowMs, staleDays = 90, sampleLimit = 5 } = {}) {
  ensureFeedbackTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const sample = Math.max(1, Math.min(20, Number(sampleLimit) || 5))
  const staleCutoff = new Date(now - Math.max(1, Number(staleDays) || 90) * 86400e3).toISOString()
  const check = (sql, ...args) => {
    try { return db.prepare(sql).all(...args) } catch { return [] }
  }
  const one = (sql, ...args) => {
    try { return Number(db.prepare(sql).get(...args)?.c ?? 0) } catch { return 0 }
  }

  const lifecycle = countBy(check('SELECT lifecycle AS k, COUNT(*) AS c FROM memories GROUP BY lifecycle'))
  const total = Object.values(lifecycle).reduce((n, v) => n + v, 0)
  const active = lifecycle.active ?? 0
  const types = countBy(check("SELECT memory_type AS k, COUNT(*) AS c FROM memories WHERE lifecycle = 'active' GROUP BY memory_type"))
  const inferred = one("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND (epistemic_status IN ('inferred','hypothesis') OR origin = 'inferred')")
  const lowConfidence = one("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND confidence < 0.4")
  const noSource = one("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND payload_ref IS NULL AND (quote IS NULL OR quote = '')")
  const stale = one(
    "SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND created_at < ? AND (last_recalled_at IS NULL OR last_recalled_at < ?)",
    staleCutoff,
    staleCutoff,
  )
  const staleIds = check(
    "SELECT id FROM memories WHERE lifecycle = 'active' AND created_at < ? AND (last_recalled_at IS NULL OR last_recalled_at < ?) ORDER BY created_at ASC LIMIT ?",
    staleCutoff,
    staleCutoff,
    sample,
  ).map((r) => r.id)

  const dupGroups = check(
    "SELECT gist, COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND gist IS NOT NULL AND gist != '' GROUP BY gist HAVING COUNT(*) > 1 ORDER BY c DESC LIMIT ?",
    sample,
  )
  const duplicateGroups = dupGroups.length
  const duplicateIds = dupGroups.length
    ? check(
        `SELECT id FROM memories WHERE lifecycle = 'active' AND gist IN (${dupGroups.map(() => '?').join(',')}) LIMIT ?`,
        ...dupGroups.map((g) => g.gist),
        sample,
      ).map((r) => r.id)
    : []

  const conflictGroups = check(
    "SELECT fact_key, COUNT(DISTINCT value) AS c FROM memories WHERE lifecycle = 'active' AND fact_key IS NOT NULL AND value IS NOT NULL GROUP BY fact_key HAVING COUNT(DISTINCT value) > 1 LIMIT ?",
    sample,
  )
  const factConflicts = conflictGroups.length

  const feedback = countBy(check('SELECT signal AS k, COUNT(*) AS c FROM memory_feedback GROUP BY signal'))
  const negative = (feedback.wrong ?? 0) + (feedback.irrelevant ?? 0) + (feedback.should_forget ?? 0)
  const negativeIds = check(
    "SELECT memory_id AS id, COUNT(*) AS c FROM memory_feedback WHERE signal IN ('wrong','irrelevant','should_forget') GROUP BY memory_id ORDER BY c DESC LIMIT ?",
    sample,
  ).map((r) => ({ id: r.id, count: Number(r.c ?? 0) }))

  const issues = []
  if (factConflicts > 0) issues.push({ kind: 'fact_conflict', severity: 'high', count: factConflicts, next: '对照原话执行 memory.correct 或保留冲突候选' })
  if (negative > 0) issues.push({ kind: 'negative_feedback', severity: 'medium', count: negative, next: '复核被标记记忆，必要时 correct / forget' })
  if (duplicateGroups > 0) issues.push({ kind: 'duplicate_gist', severity: 'medium', count: duplicateGroups, next: '合并相似记忆或标记旧条 dormant' })
  if (lowConfidence > 0) issues.push({ kind: 'low_confidence', severity: 'low', count: lowConfidence, next: '补充证据或降低注入优先级' })
  if (inferred > 0) issues.push({ kind: 'inferred_active', severity: 'info', count: inferred, next: '推断内容仅作候选，不写成事实' })
  if (stale > 0) issues.push({ kind: 'stale_unrecalled', severity: 'info', count: stale, next: '观察是否仍需注入；可按策略休眠' })
  if (noSource > 0) issues.push({ kind: 'missing_source', severity: 'low', count: noSource, next: '补原话引用或标记为导入/推断' })

  const penalty = Math.min(40, factConflicts * 8 + negative * 2 + duplicateGroups * 3 + lowConfidence * 0.5 + noSource * 0.5)
  const score = Math.max(0, Math.round(100 - penalty))
  return {
    ok: issues.every((x) => x.severity !== 'high'),
    at: new Date(now).toISOString(),
    score,
    total,
    active,
    lifecycle,
    types,
    inferred,
    lowConfidence,
    noSource,
    stale,
    duplicateGroups,
    factConflicts,
    feedback,
    samples: {
      staleIds,
      duplicateIds,
      negativeIds,
      conflictKeys: conflictGroups.map((r) => r.fact_key),
    },
    issues,
  }
}
