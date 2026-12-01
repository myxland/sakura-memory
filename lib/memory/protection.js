/** v39 记忆保护与显式遗忘审计。 */
import { ulid } from '../util/ids.js'
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function audit(db, { memoryId, action, detail = '', nowMs } = {}) {
  try { db.prepare('INSERT INTO memory_protection_audit(id, memory_id, action, at, detail) VALUES(?,?,?,?,?)').run('mpa_' + ulid(Date.now()), String(memoryId), String(action), nowIso(nowMs), String(detail).slice(0, 300)) } catch { /* ignore */ }
}

export function protectIfImportant(db, id, { importance, nowMs } = {}) {
  const n = Number(importance)
  if (!(n >= 0.7)) return { ok: false, protected: false }
  try {
    db.prepare('UPDATE memories SET protected = 1, pinned = 1 WHERE id = ?').run(String(id))
    audit(db, { memoryId: id, action: 'protect', detail: 'importance=' + n, nowMs })
    return { ok: true, protected: true }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function setMemoryProtected(db, { id, protect = true, override = false, nowMs } = {}) {
  try {
    const row = db.prepare('SELECT id, protected FROM memories WHERE id = ?').get(String(id))
    if (!row) return { ok: false, reason: 'not_found' }
    if (protect === false && Number(row.protected) === 1 && override !== true) return { ok: false, reason: 'needs_override' }
    db.prepare('UPDATE memories SET protected = ?, pinned = ? WHERE id = ?').run(protect ? 1 : 0, protect ? 1 : 0, String(id))
    audit(db, { memoryId: id, action: protect ? 'protect_explicit' : 'unprotect', detail: override ? 'override' : '', nowMs })
    return { ok: true, protected: Boolean(protect) }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function isProtected(db, id) {
  try { return Number(db.prepare('SELECT protected FROM memories WHERE id = ?').get(String(id))?.protected ?? 0) === 1 } catch { return false }
}

/** 显式遗忘：默认归档，不静默删除；保护记忆必须 override。 */
export function forgetMemory(db, { id, override = false, reason = '', nowMs } = {}) {
  try {
    const row = db.prepare('SELECT id, protected, lifecycle FROM memories WHERE id = ?').get(String(id))
    if (!row) return { ok: false, reason: 'not_found' }
    if (Number(row.protected) === 1 && override !== true) return { ok: false, reason: 'protected', needsOverride: true }
    db.prepare("UPDATE memories SET lifecycle = 'archived' WHERE id = ?").run(String(id))
    audit(db, { memoryId: id, action: 'forget', detail: (override ? 'override ' : '') + String(reason).slice(0, 200), nowMs })
    return { ok: true, id: String(id), state: 'archived' }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function protectionAudit(db, { memoryId = null, limit = 20 } = {}) {
  try {
    return memoryId
      ? db.prepare('SELECT * FROM memory_protection_audit WHERE memory_id = ? ORDER BY at DESC LIMIT ?').all(String(memoryId), Math.max(1, Math.min(100, Number(limit) || 20)))
      : db.prepare('SELECT * FROM memory_protection_audit ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch { return [] }
}
