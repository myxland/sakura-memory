/**
 * 边界与同意：她不做的事、你设的"别问/别这样叫"。
 * 可撤销、可查看；越界时停，不继续。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'boundaries.v1'
const KINDS = ['topic', 'call', 'behavior']

export function listBoundaries(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addBoundary(db, { text, kind = 'behavior', nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  if (!KINDS.includes(kind)) return { ok: false, reason: 'bad_kind' }
  const all = listBoundaries(db)
  if (all.some((x) => x.active && x.text === t)) return { ok: true, duplicate: true, id: all.find((x) => x.text === t).id }
  const item = { id: 'bd_' + (Number.isFinite(nowMs) ? nowMs : Date.now()).toString(36), text: t.slice(0, 120), kind, active: true, at: new Date().toISOString() }
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 30)))
    return { ok: true, id: item.id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function removeBoundary(db, { id } = {}) {
  const all = listBoundaries(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], active: false, removedAt: new Date().toISOString() }
  try {
    setMeta(db, KEY, JSON.stringify(all))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入：高优先级，避免她越界。 */
export function boundaryBrief(db) {
  const active = listBoundaries(db).filter((x) => x.active)
  if (!active.length) return ''
  return '【边界】' + active.slice(0, 5).map((x) => String(x.text).slice(0, 40)).join('；') + '。不要越界。'
}
