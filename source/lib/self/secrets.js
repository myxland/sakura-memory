/**
 * 共同秘密：只属于两个人的事，默认不转教、不当公开事实。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'secrets.v1'

export function listSecrets(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addSecret(db, { text, withName = '', nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const all = listSecrets(db)
  if (all.some((x) => x.text === t && x.withName === withName)) return { ok: true, duplicate: true }
  const item = { id: 'sec_' + (Number.isFinite(nowMs) ? nowMs : Date.now()).toString(36), text: t.slice(0, 160), withName: String(withName).slice(0, 40), at: new Date().toISOString() }
  all.unshift(item)
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 20))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

/** 注入：只在她和这个人相处时提；不主动对第三方说。 */
export function secretBrief(db, { withName = '' } = {}) {
  const list = listSecrets(db).filter((x) => !withName || !x.withName || x.withName === withName)
  if (!list.length) return ''
  return '【只有你们知道】' + list.slice(0, 2).map((x) => String(x.text).slice(0, 50)).join('；') + '（别对别人说）'
}
