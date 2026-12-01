/**
 * 房间已读（E10）：按房间记录最后已读时间，算未读数。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'rooms.read.v1'

export function readMap(db) {
  try { const v = JSON.parse(getMeta(db, KEY, '{}') ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} }
}

export function markRead(db, { roomId, nowMs } = {}) {
  const id = String(roomId ?? '')
  if (!id) return { ok: false, reason: 'missing_room' }
  const m = readMap(db)
  m[id] = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  try { setMeta(db, KEY, JSON.stringify(m)); return { ok: true, at: m[id] } } catch (error) { return { ok: false, reason: error.message } }
}

export function unreadByRoom(rooms = [], read = {}) {
  return (rooms ?? []).map((r) => {
    const since = String(read[String(r.id)] ?? '')
    const msgs = Array.isArray(r.messages) ? r.messages : []
    const n = since ? msgs.filter((m) => String(m.at ?? '') > since).length : msgs.length
    return { roomId: String(r.id), name: String(r.name ?? ''), unread: n }
  })
}
