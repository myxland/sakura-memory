/**
 * 投影器：事件流（真源）→ SQLite（可重建派生）。
 *
 * 设计依据：v4.0 §5.1（派生可重算）、§5.2（以 event_id 幂等写入；记录最后连续处理的
 * sequence；启动时补齐缺失投影）、§5.3（原始事件 vs 派生实体）。
 *
 * 关键约束：
 * - **幂等**：同一 event_id 重复应用不得重复计数或产生重复行。
 * - **只读真源**：本模块只读事件流，绝不改写它。
 * - **可重建**：删掉投影表内容后，catchUp 必须能得到同样结果。
 * - 投影不读载荷内容（正文在载荷仓、可能需要密钥）；因此 claim 只存引用。
 */

import { readEvents, lastSequence } from '../self/eventlog.js'
import { getMetaNumber, setMeta, withTx } from '../db/db.js'
import { ulid } from '../util/ids.js'
import { nowMs, toIso } from '../util/time.js'

/** 事件类型 → 派生实体 kind（§5.3） */
const CLAIM_KIND = Object.freeze({
  utterance: 'utterance',
  revise: 'revise',
  refusal: 'refusal',
  scar_candidate: 'scar',
  rule_proposed: 'rule',
  evidence_link: 'evidence_link',
})

const AUDIT_TYPES = new Set(['user_correction', 'system_audit'])

/**
 * 应用单条事件（幂等）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} ev
 * @returns {{applied:boolean, reason:string}}
 */
export function applyEvent(db, ev) {
  const exists = db.prepare('SELECT event_id FROM events_index WHERE event_id = ?').get(ev.event_id)
  if (exists) return { applied: false, reason: 'already-applied' }

  const at = toIso(nowMs())
  db.prepare(
    `INSERT INTO events_index(event_id, sequence, type, created_at, session_id, payload_ref, payload_hash, refs_json, applied_at)
     VALUES(?,?,?,?,?,?,?,?,?)`,
  ).run(
    ev.event_id,
    ev.sequence,
    ev.type,
    ev.created_at,
    ev.session_id,
    ev.payload_ref ?? null,
    ev.payload_hash ?? null,
    ev.refs ? JSON.stringify(ev.refs) : null,
    at,
  )

  const kind = CLAIM_KIND[ev.type]
  if (kind) {
    // 派生：只存引用与计数，不复制正文（§3.2 / §5.3）
    const evidence = Array.isArray(ev.refs) ? ev.refs : []
    db.prepare(
      `INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at)
       VALUES(?,?,?,?,?,?,?)`,
    ).run(
      ev.event_id,
      ev.payload_ref ?? ev.note ?? '',
      kind,
      JSON.stringify(evidence),
      evidence.length,
      'candidate',
      ev.created_at,
    )
  }

  if (AUDIT_TYPES.has(ev.type)) {
    db.prepare(
      `INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version)
       VALUES(?,?,?,?,?,?,?)`,
    ).run(ulid(), ev.created_at, ev.source, ev.type, ev.event_id, null, null)
  }

  setMeta(db, 'derived_dirty', '1')
  return { applied: true, reason: 'applied' }
}

/**
 * 补齐投影到事件流末端。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} eventsPath
 * @param {{limit?: number}} [opts]
 * @returns {{applied:number, skipped:number, watermark:number, target:number, truncatedTail:string|null}}
 */
export function catchUp(db, eventsPath, opts = {}) {
  const watermark = getMetaNumber(db, 'projection_watermark', 0)
  const { events, truncatedTail } = readEvents(eventsPath, { fromSequence: watermark })
  const batch = Number.isSafeInteger(opts.limit) ? events.slice(0, opts.limit) : events
  let applied = 0
  let skipped = 0
  withTx(db, () => {
    for (const ev of batch) {
      const r = applyEvent(db, ev)
      if (r.applied) applied += 1
      else skipped += 1
      // 只有连续推进才算水位
      const cur = getMetaNumber(db, 'projection_watermark', 0)
      if (ev.sequence === cur + 1) setMeta(db, 'projection_watermark', ev.sequence)
    }
  })
  return {
    applied,
    skipped,
    watermark: getMetaNumber(db, 'projection_watermark', 0),
    target: lastSequence(eventsPath),
    truncatedTail,
  }
}

/**
 * 重建：清空派生后重放（§5.1 判据：删投影 → 重建 → 一致）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} eventsPath
 */
export function rebuild(db, eventsPath) {
  withTx(db, () => {
    db.exec('DELETE FROM events_index')
    db.exec('DELETE FROM self_claims')
    setMeta(db, 'projection_watermark', 0)
    setMeta(db, 'derived_dirty', '1')
  })
  return catchUp(db, eventsPath)
}

/** 投影一致性检查（供自检与备份切点） */
export function verifyProjection(db, eventsPath) {
  const watermark = getMetaNumber(db, 'projection_watermark', 0)
  const target = lastSequence(eventsPath)
  const row = db.prepare('SELECT COUNT(*) AS c FROM events_index').get()
  const count = Number(row?.c ?? 0)
  return {
    ok: watermark === target && count === target,
    watermark,
    target,
    indexed: count,
    lag: Math.max(0, target - watermark),
    note: watermark === target ? 'ok' : '投影落后于真源（需 catchUp）',
  }
}

/** 构建一个快照（§5.4：装配快照用于 golden 比对） */
export function summarize(db) {
  const claims = db.prepare('SELECT kind, COUNT(*) AS c FROM self_claims GROUP BY kind').all()
  return {
    watermark: getMetaNumber(db, 'projection_watermark', 0),
    claims: Object.fromEntries(claims.map((r) => [r.kind, Number(r.c)])),
    dirty: getMetaNumber(db, 'derived_dirty', 0) === 1,
  }
}
