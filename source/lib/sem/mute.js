/**
 * 「别再提」：只静音，不删除。
 * 召回 SQL 会排除 muted；可由用户随时取消。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'memory.muted.v1'

export function listMuted(db) {
  try { const v = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
}

export function isMuted(db, id) {
  return listMuted(db).includes(String(id))
}

export function muteMemory(db, id) {
  const key = String(id ?? '')
  if (!key) return { ok: false, reason: 'missing_id' }
  const list = listMuted(db)
  if (!list.includes(key)) list.push(key)
  try { setMeta(db, KEY, JSON.stringify(list.slice(-500))); return { ok: true, muted: true } } catch (error) { return { ok: false, reason: error.message } }
}

export function unmuteMemory(db, id) {
  const key = String(id ?? '')
  const list = listMuted(db).filter((x) => x !== key)
  try { setMeta(db, KEY, JSON.stringify(list)); return { ok: true, muted: false } } catch (error) { return { ok: false, reason: error.message } }
}
