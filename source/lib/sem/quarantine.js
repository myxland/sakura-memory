/**
 * 隔离区审核：显著性不足被拦下的记忆，可看、可放行、可忽略。
 * 放行是"人工确认"，写入时标 approved，不再走显著性门。
 */
import { ulid } from '../util/ids.js'

export function listQuarantine(db, { status = 'pending', limit = 50 } = {}) {
  try {
    const rows = db.prepare('SELECT id, at, reason, payload, status FROM quarantine WHERE status = ? ORDER BY at DESC LIMIT ?').all(String(status), Math.max(1, Math.min(200, Number(limit) || 50)))
    return rows.map((r) => {
      let payload = null
      try { payload = JSON.parse(r.payload ?? 'null') } catch { payload = null }
      return { ...r, payload }
    })
  } catch {
    return []
  }
}

export function approveQuarantine(db, id, { nowMs } = {}) {
  const qid = String(id ?? '')
  if (!qid) return { ok: false, reason: 'missing_id' }
  const row = db.prepare('SELECT id, payload, status FROM quarantine WHERE id = ?').get(qid)
  if (!row) return { ok: false, reason: 'not_found' }
  if (row.status !== 'pending') return { ok: false, reason: 'already_decided' }
  let p = null
  try { p = JSON.parse(row.payload ?? 'null') } catch { p = null }
  const text = String(p?.text ?? '').trim()
  if (!text) {
    db.prepare("UPDATE quarantine SET status = 'approved' WHERE id = ?").run(qid)
    return { ok: true, promoted: false, reason: 'no_text' }
  }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const mid = ulid(at)
  try {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
      mid, 'owner', 'user', String(p.type ?? 'semantic'), String(p.gist ?? text).slice(0, 200), String(p.origin ?? 'inferred'), 'confirmed', 0.7, 0.6, 'active', 'approved', new Date(at).toISOString(),
    )
    db.prepare("UPDATE quarantine SET status = 'approved' WHERE id = ?").run(qid)
    return { ok: true, promoted: true, id: mid }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function rejectQuarantine(db, id) {
  const qid = String(id ?? '')
  if (!qid) return { ok: false, reason: 'missing_id' }
  const row = db.prepare('SELECT status FROM quarantine WHERE id = ?').get(qid)
  if (!row) return { ok: false, reason: 'not_found' }
  if (row.status !== 'pending') return { ok: false, reason: 'already_decided' }
  db.prepare("UPDATE quarantine SET status = 'rejected' WHERE id = ?").run(qid)
  return { ok: true }
}

/** 批量放行/忽略；返回处理数量。 */
export function decideAllQuarantine(db, { action = 'approve', ids = null, nowMs } = {}) {
  const rows = Array.isArray(ids) && ids.length ? ids.map(String) : listQuarantine(db, { status: 'pending', limit: 200 }).map((x) => x.id)
  let done = 0
  for (const id of rows) {
    const r = action === 'reject' ? rejectQuarantine(db, id) : approveQuarantine(db, id, { nowMs })
    if (r.ok) done += 1
  }
  return { ok: true, done }
}
