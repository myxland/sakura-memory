/** L0 编辑/删除：只追加事件 + 墓碑，不物理改写原话。 */
import { appendEvent, getEvent } from './month.js'
import { addTombstone, listTombstones } from './catalog.js'

export function editArchiveEvent(mind, { targetRef = '', text = '', sessionId = '', nowMs = Date.now() } = {}) {
  const old = getEvent(mind, targetRef)
  if (!old) return { ok: false, reason: 'target_not_found' }
  const body = String(text ?? '')
  if (!body.trim()) return { ok: false, reason: 'empty' }
  const r = appendEvent(mind, { role: old.role, kind: 'edit', text: body, sessionId: sessionId || old.session_id, turnId: old.turn_id, channel: old.channel, meta: { target: old.ref, previousHash: old.hash }, nowMs })
  return r.ok ? { ok: true, ...r, target: old.ref } : r
}

export function deleteArchiveEvent(mind, { targetRef = '', reason = '', nowMs = Date.now() } = {}) {
  const old = getEvent(mind, targetRef)
  if (!old) return { ok: false, reason: 'target_not_found' }
  const r = appendEvent(mind, { role: old.role, kind: 'delete', text: 'delete:' + old.ref, sessionId: old.session_id, turnId: old.turn_id, channel: old.channel, meta: { target: old.ref, reason: String(reason).slice(0, 200) }, nowMs })
  if (!r.ok) return r
  addTombstone(mind, { target: old.ref, reason: reason || 'deleted', nowMs })
  return { ok: true, ...r, target: old.ref }
}

export function isTombstoned(mind, targetRef) {
  return listTombstones(mind).some((x) => x.target === String(targetRef))
}

export function listEventTombstones(mind) {
  return listTombstones(mind).filter((x) => String(x.target).startsWith('arc:'))
}
