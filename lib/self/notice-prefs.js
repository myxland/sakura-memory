/**
 * 通知偏好：免打扰时段。
 * 只影响站内通知；系统推送由宿主决定。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'notice.quiet.v1'

export function getQuietPrefs(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null')
    if (!raw || typeof raw !== 'object') return { enabled: true, start: 23, end: 7 }
    return { enabled: raw.enabled !== false, start: Number(raw.start ?? 23), end: Number(raw.end ?? 7) }
  } catch { return { enabled: true, start: 23, end: 7 } }
}

export function setQuietPrefs(db, { enabled = true, start = 23, end = 7 } = {}) {
  const s = Math.max(0, Math.min(23, Number(start) || 0))
  const e = Math.max(0, Math.min(23, Number(end) || 0))
  const value = { enabled: Boolean(enabled), start: s, end: e }
  try { setMeta(db, KEY, JSON.stringify(value)); return { ok: true, ...value } } catch (error) { return { ok: false, reason: error.message } }
}

export function inQuietHours(db, { nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const p = getQuietPrefs(db)
  if (!p.enabled || p.start === p.end) return false
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date(Number.isFinite(nowMs) ? nowMs : Date.now())))
  if (p.start < p.end) return hour >= p.start && hour < p.end
  return hour >= p.start || hour < p.end
}
