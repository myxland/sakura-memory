/**
 * 共同秘密：只属于两个人的事，默认不转教、不当公开事实。
 */
import { getMeta, setMeta } from '../db/db.js'
import { encField, decField } from '../crypto/fields.js'

const KEY = 'secrets.v1'

export function listSecrets(db, { kek = null } = {}) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw.map((x) => {
      if (!x?.enc) return x
      if (!kek) return { ...x, text: '[加密]' }
      try { return { ...x, text: decField(x.text, kek) } } catch { return { ...x, text: '[解密失败]' } }
    })
  } catch {
    return []
  }
}

export function addSecret(db, { text, withName = '', nowMs, kek = null } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const all = listSecrets(db, { kek })
  if (all.some((x) => x.text === t && x.withName === withName)) return { ok: true, duplicate: true }
  const item = { id: 'sec_' + (Number.isFinite(nowMs) ? nowMs : Date.now()).toString(36), text: kek ? encField(t.slice(0, 160), kek) : t.slice(0, 160), enc: Boolean(kek), withName: String(withName).slice(0, 40), at: new Date().toISOString() }
  all.unshift(item)
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 20))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

/** 注入：只在她和这个人相处时提；不主动对第三方说。 */
export function secretBrief(db, { withName = '', kek = null } = {}) {
  const list = listSecrets(db, { kek }).filter((x) => !withName || !x.withName || x.withName === withName)
  if (!list.length) return ''
  return '【只有你们知道】' + list.slice(0, 2).map((x) => String(x.text).slice(0, 50)).join('；') + '（别对别人说）'
}
