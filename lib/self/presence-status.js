/**
 * 她的状态与打扰规则：忙/困/在路上/有空。
 * 状态影响回复长度与是否接话；不是全局免打扰。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'status.v1'
const HISTORY_KEY = 'status.history.v1'
const STATES = ['free', 'busy', 'sleep', 'away']

export function statusHistory(db, { limit = 20 } = {}) {
  try { const v = JSON.parse(getMeta(db, HISTORY_KEY, '[]') ?? '[]'); return Array.isArray(v) ? v.slice(0, Math.max(1, Math.min(50, Number(limit) || 20))) : [] } catch { return [] }
}

export function getStatus(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null')
    if (!raw || !STATES.includes(raw.state)) return { state: 'free', note: '', until: 0 }
    return { state: raw.state, note: String(raw.note ?? ''), until: Number(raw.until ?? 0) }
  } catch {
    return { state: 'free', note: '', until: 0 }
  }
}

export function setStatus(db, { state = 'free', note = '', until = 0, nowMs } = {}) {
  if (!STATES.includes(state)) return { ok: false, reason: 'bad_state' }
  const value = { state, note: String(note).slice(0, 60), until: Number(until) || 0, at: Number.isFinite(nowMs) ? nowMs : Date.now() }
  try {
    setMeta(db, KEY, JSON.stringify(value))
    let hist = []
    try { hist = JSON.parse(getMeta(db, HISTORY_KEY, '[]') ?? '[]') } catch { hist = [] }
    hist.unshift({ state, note: value.note, at: value.at, until: value.until })
    setMeta(db, HISTORY_KEY, JSON.stringify(hist.slice(0, 50)))
    return { ok: true, ...value }
  } catch (error) { return { ok: false, reason: error.message } }
}

/** 现在能不能被打扰：忙碌/睡觉/直到某时刻都算不行；深夜也算困。 */
export function canBeInterrupted(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = getStatus(db)
  if (s.until && now < s.until) return { ok: false, reason: 'busy_until', state: s.state, until: s.until }
  if (s.state === 'busy' || s.state === 'sleep') return { ok: false, reason: s.state, state: s.state }
  const h = new Date(now).getHours()
  if (h >= 23 || h < 7) return { ok: false, reason: 'night', state: s.state }
  return { ok: true, state: s.state }
}

/** 注入：当前状态，让她说话像那个状态。 */
export function statusBrief(db, { nowMs } = {}) {
  const s = getStatus(db)
  if (s.state === 'free' && !s.note) return ''
  const label = s.state === 'busy' ? '在忙' : s.state === 'sleep' ? '困了' : s.state === 'away' ? '在外面' : '有空'
  return '【她的状态】' + label + (s.note ? '（' + s.note + '）' : '') + '。'
}
