/**
 * 多模态引用（P2）：记忆可以挂一张图/一段音频的引用。
 * 只存引用与描述，不把二进制塞进记忆正文。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'media.v1'
const KINDS = ['image', 'audio', 'video']

export function listMedia(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function attachMedia(db, { memoryId, kind = 'image', ref = '', desc = '', nowMs } = {}) {
  if (!KINDS.includes(kind)) return { ok: false, reason: 'bad_kind' }
  const r = String(ref ?? '').trim()
  if (!r) return { ok: false, reason: 'empty_ref' }
  const all = listMedia(db)
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'md_' + at.toString(36), memoryId: String(memoryId ?? ''), kind, ref: r.slice(0, 500), desc: String(desc).slice(0, 120), at: new Date(at).toISOString() }
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 50)))
    return { ok: true, item }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function mediaFor(db, memoryId) {
  return listMedia(db).filter((x) => !memoryId || x.memoryId === String(memoryId))
}
