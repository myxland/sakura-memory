/**
 * 记忆质量反馈与体检。
 *
 * - 用户/系统对单条记忆的反馈落 memory_feedback（不回写正文）；
 * - 体检只返回计数、分布、问题 id 与下一步，不返回记忆正文；
 * - useful 反馈会轻量强化 last_reinforced_at，其余信号保留给汇总与后续审核。
 */

import { ulid } from '../util/ids.js'
import { canonicalHash } from '../util/hash.js'
import { getMeta, setMeta } from '../db/db.js'
import { VERSIONS } from '../constants.js'
import { forget } from './lifecycle.js'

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

const REPAIR_POLICY_KEY = 'memory.repair.policy.v1'

export const REPAIR_ACTIONS = Object.freeze(['archive', 'delete', 'dismiss'])
export const REPAIR_POLICY_DEFAULTS = Object.freeze({ autoArchive: false, maxPerRun: 10 })

export function ensureRepairTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_repairs (
    id TEXT PRIMARY KEY,
    memory_id TEXT NOT NULL,
    feedback_id TEXT,
    action TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reason TEXT,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    applied_at TEXT,
    result_json TEXT,
    error TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_memory_repairs_status ON memory_repairs(status, created_at)')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_memory_repairs_feedback ON memory_repairs(memory_id, feedback_id) WHERE feedback_id IS NOT NULL')
}

export function getMemoryRepairPolicy(db) {
  let raw = {}
  try { raw = JSON.parse(getMeta(db, REPAIR_POLICY_KEY, '{}') ?? '{}') || {} } catch { raw = {} }
  const out = { ...REPAIR_POLICY_DEFAULTS }
  out.autoArchive = raw.autoArchive === true
  if (Number.isFinite(Number(raw.maxPerRun))) out.maxPerRun = Math.max(1, Math.min(50, Math.round(Number(raw.maxPerRun))))
  return out
}

export function setMemoryRepairPolicy(db, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, reason: 'invalid_policy' }
  const ignored = new Set(['actor', 'op', 'cardId'])
  for (const k of Object.keys(patch)) {
    if (!ignored.has(k) && !['autoArchive', 'maxPerRun'].includes(k)) return { ok: false, reason: `unknown_key:${k}` }
  }
  const next = getMemoryRepairPolicy(db)
  if (patch.autoArchive !== undefined) {
    if (typeof patch.autoArchive !== 'boolean') return { ok: false, reason: 'invalid_autoArchive' }
    next.autoArchive = patch.autoArchive
  }
  if (patch.maxPerRun !== undefined) {
    const n = Number(patch.maxPerRun)
    if (!Number.isFinite(n) || n < 1 || n > 50) return { ok: false, reason: 'invalid_maxPerRun' }
    next.maxPerRun = Math.round(n)
  }
  setMeta(db, REPAIR_POLICY_KEY, JSON.stringify(next))
  writeRepairAudit(db, {
    actor: String(patch.actor ?? 'user').slice(0, 40),
    action: 'memory_repair_policy_set',
    target: REPAIR_POLICY_KEY,
    payloadHash: canonicalHash(next),
    at: nowIso(Date.now()),
  })
  return { ok: true, policy: next }
}

function repairRow(r) {
  if (!r) return null
  return {
    id: r.id,
    memoryId: r.memory_id,
    feedbackId: r.feedback_id ?? null,
    action: r.action,
    status: r.status,
    reason: r.reason ?? null,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    appliedAt: r.applied_at ?? null,
    result: (() => { try { return JSON.parse(r.result_json ?? 'null') } catch { return null } })(),
    error: r.error ?? null,
  }
}

function writeRepairAudit(db, { actor, action, target, payloadHash, at }) {
  try {
    db.prepare('INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)')
      .run('au_' + ulid(), at, actor, action, target, payloadHash, VERSIONS.POLICY_VERSION)
  } catch { /* ignore */ }
}

/**
 * 从负反馈生成待处理修复（只生成候选，不直接改记忆）。
 * 映射：should_forget / wrong / irrelevant → archive（可逆，默认不物理删除）。
 */
export function generateMemoryRepairs(db, { nowMs, limit = 50 } = {}) {
  ensureFeedbackTable(db)
  ensureRepairTable(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const at = nowIso(now)
  const cap = Math.max(1, Math.min(200, Number(limit) || 50))
  const rows = db.prepare(
    `SELECT f.id, f.memory_id, f.signal, m.lifecycle
       FROM memory_feedback f
       JOIN memories m ON m.id = f.memory_id
      WHERE f.signal IN ('wrong','irrelevant','should_forget')
        AND m.lifecycle IN ('active','dormant')
        AND NOT EXISTS (SELECT 1 FROM memory_repairs r WHERE r.memory_id = f.memory_id AND r.feedback_id = f.id)
      ORDER BY f.created_at ASC, f.id ASC
      LIMIT ?`,
  ).all(cap)
  let created = 0
  let skipped = 0
  for (const f of rows) {
    if (!['active', 'dormant'].includes(f.lifecycle)) { skipped += 1; continue }
    const id = 'mr_' + ulid(now)
    try {
      db.prepare(
        'INSERT INTO memory_repairs(id, memory_id, feedback_id, action, status, reason, created_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
      ).run(id, f.memory_id, f.id, 'archive', 'pending', `feedback:${f.signal}`, 'system', at, at)
      created += 1
    } catch {
      skipped += 1
    }
  }
  return { ok: true, at, created, skipped, scanned: rows.length }
}

export function listMemoryRepairs(db, { status = null, memoryId = null, limit = 50, oldestFirst = false } = {}) {
  ensureRepairTable(db)
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const where = []
  const args = []
  if (status) { where.push('status = ?'); args.push(String(status)) }
  if (memoryId) { where.push('memory_id = ?'); args.push(String(memoryId)) }
  const order = oldestFirst ? 'created_at ASC, id ASC' : 'created_at DESC, id DESC'
  const sql = `SELECT * FROM memory_repairs${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`
  args.push(n)
  return db.prepare(sql).all(...args).map(repairRow)
}

/**
 * 应用一条修复：
 * - archive 调用现有 forget(archive)，不物理删除；
 * - delete 必须显式 confirmDelete=true，走 forget(delete) 与账本；
 * - dismiss 仅关闭候选。
 * 失败保持 pending 并记录 error，便于重试；不吞掉底层原因。
 */
export function applyMemoryRepair(db, { id, action = null, dataDir, actor = 'user', nowMs, confirmDelete = false } = {}) {
  ensureRepairTable(db)
  const row = db.prepare('SELECT * FROM memory_repairs WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, reason: 'repair_not_found' }
  if (row.status !== 'pending') return { ok: false, reason: `cannot_apply_${row.status}` }
  const act = String(action ?? row.action ?? '')
  if (!REPAIR_ACTIONS.includes(act)) return { ok: false, reason: 'invalid_action' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const at = nowIso(now)
  const actorName = String(actor ?? 'user').slice(0, 40)
  if (act === 'delete' && confirmDelete !== true) return { ok: false, reason: 'confirm_delete_required' }
  if (act === 'dismiss') {
    db.prepare("UPDATE memory_repairs SET action = 'dismiss', status = 'dismissed', applied_at = ?, updated_at = ?, result_json = ?, error = NULL WHERE id = ?")
      .run(at, at, JSON.stringify({ dismissed: true }), row.id)
    writeRepairAudit(db, { actor: actorName, action: 'memory_repair_dismissed', target: row.memory_id, payloadHash: null, at })
    return { ok: true, id: row.id, status: 'dismissed', action: 'dismiss', memoryId: row.memory_id }
  }
  const mem = db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(row.memory_id)
  const terminal = act === 'archive'
    ? (!mem || ['archived', 'deleted', 'withdrawn'].includes(mem.lifecycle))
    : (!mem || mem.lifecycle === 'deleted')
  if (terminal) {
    const status = act === 'archive' && mem?.lifecycle === 'archived' ? 'applied' : 'dismissed'
    const result = { noop: true, lifecycle: mem?.lifecycle ?? 'missing' }
    db.prepare('UPDATE memory_repairs SET action = ?, status = ?, applied_at = ?, updated_at = ?, result_json = ?, error = NULL WHERE id = ?')
      .run(act, status, at, at, JSON.stringify(result), row.id)
    writeRepairAudit(db, { actor: actorName, action: status === 'applied' ? 'memory_repair_noop' : 'memory_repair_dismissed', target: row.memory_id, payloadHash: canonicalHash(result), at })
    return { ok: true, id: row.id, status, action: act, memoryId: row.memory_id, result }
  }
  const res = forget(db, {
    id: row.memory_id,
    action: act,
    reason: row.reason ?? `repair:${row.id}`,
    actor: 'repair:' + actorName,
    nowMs: now,
    dataDir,
  })
  if (!res.ok) {
    db.prepare('UPDATE memory_repairs SET error = ?, updated_at = ? WHERE id = ?').run(String(res.detail ?? res.outcome ?? 'failed').slice(0, 200), at, row.id)
    return { ok: false, id: row.id, reason: res.outcome ?? 'forget_failed', detail: res.detail ?? null }
  }
  db.prepare("UPDATE memory_repairs SET action = ?, status = 'applied', applied_at = ?, updated_at = ?, result_json = ?, error = NULL WHERE id = ?")
    .run(act, at, at, JSON.stringify(res), row.id)
  writeRepairAudit(db, { actor: actorName, action: 'memory_repair_applied', target: row.memory_id, payloadHash: null, at })
  return { ok: true, id: row.id, status: 'applied', action: act, memoryId: row.memory_id, result: res }
}

/**
 * 周期体检修复：生成修复候选；仅当 policy.autoArchive=true 时自动应用 archive。
 * 默认策略关闭自动应用，先生成待审候选。
 */
export function runMemoryRepairCycle(db, { dataDir, nowMs, actor = 'system', policy = null, limit = null } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const pol = policy && typeof policy === 'object' ? { ...getMemoryRepairPolicy(db), ...policy } : getMemoryRepairPolicy(db)
  const gen = generateMemoryRepairs(db, { nowMs: now, limit: limit ?? Math.max(50, pol.maxPerRun * 2) })
  const results = []
  let applied = 0
  if (pol.autoArchive === true) {
    const pending = listMemoryRepairs(db, { status: 'pending', limit: pol.maxPerRun, oldestFirst: true })
    for (const item of pending) {
      const r = applyMemoryRepair(db, { id: item.id, action: 'archive', dataDir, actor, nowMs: now })
      if (r.ok) applied += 1
      results.push({ id: item.id, memoryId: item.memoryId, ok: r.ok, action: r.action ?? 'archive', reason: r.reason })
    }
  }
  return {
    ok: true,
    at: nowIso(now),
    policy: pol,
    generated: gen.created,
    skipped: gen.skipped,
    applied,
    results,
    remaining: Number(db.prepare("SELECT COUNT(*) AS c FROM memory_repairs WHERE status = 'pending'").get()?.c ?? 0),
  }
}
