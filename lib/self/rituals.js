/**
 * 仪式与内部梗：纪念日、只属于两个人的说法。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'rituals.v1'
const KINDS = ['anniversary', 'inside', 'ritual']

export function listRituals(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addRitual(db, { text, kind = 'ritual', date = '', nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  if (!KINDS.includes(kind)) return { ok: false, reason: 'bad_kind' }
  const all = listRituals(db)
  const item = { id: 'rt_' + (Number.isFinite(nowMs) ? nowMs : Date.now()).toString(36), text: t.slice(0, 80), kind, date: String(date).slice(0, 10), at: new Date().toISOString() }
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 30)))
    return { ok: true, item }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

const pad = (n) => String(n).padStart(2, '0')

/** 注入：今天是不是纪念日；内部梗一句。 */
export function ritualBrief(db, { nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const md = new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: '2-digit', day: '2-digit' }).format(new Date(now))
  const list = listRituals(db)
  const today = list.find((x) => x.kind === 'anniversary' && String(x.date).slice(5) === md)
  if (today) return '【今天】' + String(today.text).slice(0, 60) + '。'
  const inside = list.find((x) => x.kind === 'inside')
  return inside ? '【你们之间的说法】' + String(inside.text).slice(0, 60) : ''
}
