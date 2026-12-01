/**
 * 时间胶囊：写给未来某天的话，到时间才能读。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'capsules.v1'

export function listCapsules(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addCapsule(db, { text, openAt, nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'cap_' + at.toString(36), text: t.slice(0, 1000), openAt: String(openAt ?? ''), createdAt: at, opened: false }
  const all = listCapsules(db)
  all.unshift(item)
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 20))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

export function openCapsule(db, { id, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const all = listCapsules(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const due = all[i].openAt ? Date.parse(all[i].openAt) : 0
  if (Number.isFinite(due) && due > now) return { ok: false, reason: 'not_yet', waitMs: due - now }
  all[i] = { ...all[i], opened: true, openedAt: now }
  try { setMeta(db, KEY, JSON.stringify(all)); return { ok: true, text: all[i].text } } catch (error) { return { ok: false, reason: error.message } }
}

/** 已到时间但没打开的胶囊。 */
export function dueCapsules(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  return listCapsules(db).filter((x) => !x.opened && x.openAt && Date.parse(x.openAt) <= now)
}
