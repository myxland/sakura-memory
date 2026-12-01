/** T15 依恋：安全/焦虑/回避；沉默会想念，但不会无限升级。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'attachment.state.v1'
export const ATTACHMENT_STYLES = Object.freeze(['secure', 'anxious', 'avoidant'])
const HOUR = 3600000

export function attachmentState(db, { nowMs, lastContactAt = 0 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let raw = null
  try { raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { raw = null }
  const s = raw && typeof raw === 'object' ? raw : {}
  const style = ATTACHMENT_STYLES.includes(s.style) ? s.style : 'secure'
  const last = Math.max(Number(lastContactAt) || 0, Number(s.lastContactAt) || 0)
  const gapH = last ? Math.max(0, (now - last) / HOUR) : 0
  const anxiety = s.anxiety != null ? Math.max(0, Math.min(1, Number(s.anxiety))) : 0
  let mood = 'steady'; let note = ''
  if (style === 'anxious' && gapH > 48) { mood = 'anxious'; note = '很久没说话了，但不会一直追问。' }
  else if (style === 'anxious' && gapH > 24) { mood = 'miss'; note = '有点想他，先做自己的事。' }
  else if (style === 'avoidant' && gapH > 72) { mood = 'withdraw'; note = '太久没联系，会退一步。' }
  else if (style === 'secure' && gapH > 72) { mood = 'steady'; note = '各自忙，回来还能接上。' }
  return { ok: true, style, anxiety: Number(anxiety.toFixed(2)), gapHours: Number(gapH.toFixed(1)), mood, note, at: new Date(now).toISOString() }
}

export function setAttachmentStyle(db, { style = 'secure', lastContactAt = null, nowMs } = {}) {
  const s = ATTACHMENT_STYLES.includes(style) ? style : 'secure'
  let raw = {}
  try { raw = JSON.parse(getMeta(db, KEY, '{}') ?? '{}') } catch { raw = {} }
  const next = { ...raw, style: s, lastContactAt: lastContactAt ?? raw.lastContactAt ?? null, updatedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString() }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true, style: s } } catch (error) { return { ok: false, reason: error.message } }
}

export function repairAttachment(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let raw = {}
  try { raw = JSON.parse(getMeta(db, KEY, '{}') ?? '{}') } catch { raw = {} }
  const next = { ...raw, anxiety: 0, lastRepairAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() }
  try { setMeta(db, KEY, JSON.stringify(next)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}

export function attachmentBrief(db, { nowMs, lastContactAt = 0 } = {}) {
  const s = attachmentState(db, { nowMs, lastContactAt })
  if (s.mood === 'steady') return ''
  return '【依恋】' + (s.note || s.mood)
}
