/**
 * 发帖节流与失败退避。
 * 默认：两次至少 60 秒，一天最多 5 次；失败按 5/10/20… 分钟退避，上限 1 小时。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'outing.throttle.v1'
const DAY = 86400 * 1000

function read(db) {
  try { return JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { return null }
}
function write(db, v) {
  try { setMeta(db, KEY, JSON.stringify(v)); return true } catch { return false }
}

export function throttleState(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = read(db)
  const day = new Date(now).toISOString().slice(0, 10)
  if (!s || s.day !== day) return { day, count: 0, lastPostAt: 0, failures: 0, nextAt: 0 }
  return { day, count: Number(s.count ?? 0), lastPostAt: Number(s.lastPostAt ?? 0), failures: Number(s.failures ?? 0), nextAt: Number(s.nextAt ?? 0) }
}

export function canPost(db, { nowMs, minGapMs = 60_000, maxPerDay = 5 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = throttleState(db, { nowMs: now })
  if (s.nextAt && now < s.nextAt) return { ok: false, reason: 'backoff', waitMs: s.nextAt - now }
  if (s.count >= maxPerDay) return { ok: false, reason: 'daily_limit', waitMs: 0 }
  if (s.lastPostAt && now - s.lastPostAt < minGapMs) return { ok: false, reason: 'too_soon', waitMs: minGapMs - (now - s.lastPostAt) }
  return { ok: true }
}

/** 记一次结果；成功清退避，失败指数退避。 */
export function notePost(db, { ok, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = throttleState(db, { nowMs: now })
  const next = { day: s.day, count: ok ? s.count + 1 : s.count, lastPostAt: ok ? now : s.lastPostAt, failures: ok ? 0 : s.failures + 1, nextAt: 0 }
  if (!ok) next.nextAt = now + Math.min(3600_000, 5 * 60_000 * Math.pow(2, Math.max(0, next.failures - 1)))
  write(db, next)
  return next
}
