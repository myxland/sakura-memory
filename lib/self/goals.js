/**
 * 主动性预算 + 她自己的短期目标。
 * 主动：有动机，但一天最多两次，且至少隔 4 小时；被冷落不追问。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'goals.v1'
const DAY = 86400 * 1000

/** 今天已经主动几次（由调用方记账）。 */
export function initiativeState(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let s = null
  try { s = JSON.parse(getMeta(db, 'initiative.v1', 'null') ?? 'null') } catch { s = null }
  const day = new Date(now).toISOString().slice(0, 10)
  if (!s || s.day !== day) return { day, count: 0, lastAt: 0 }
  return s
}

export function shouldReachOut(db, { nowMs, minGapMs = 4 * 3600 * 1000, maxPerDay = 2, lastContactAt = 0 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = initiativeState(db, { nowMs: now })
  if (s.count >= maxPerDay) return { ok: false, reason: 'daily_budget_used' }
  if (s.lastAt && now - s.lastAt < minGapMs) return { ok: false, reason: 'too_soon' }
  if (lastContactAt && now - lastContactAt < minGapMs) return { ok: false, reason: 'recent_contact' }
  return { ok: true, remaining: maxPerDay - s.count }
}

export function noteReachOut(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = initiativeState(db, { nowMs: now })
  try {
    setMeta(db, 'initiative.v1', JSON.stringify({ day: s.day, count: Number(s.count ?? 0) + 1, lastAt: now }))
    return { ok: true, count: Number(s.count ?? 0) + 1 }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

// ── 短期目标 ──────────────────────────────────────────────

export function listGoals(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addGoal(db, { text, dueAt = null, nowMs } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_text' }
  const all = listGoals(db)
  const goal = { id: 'g_' + (Number.isFinite(nowMs) ? nowMs : Date.now()).toString(36), text: t.slice(0, 120), dueAt, done: false }
  all.unshift(goal)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 20)))
    return { ok: true, goal }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function completeGoal(db, { id } = {}) {
  const all = listGoals(db)
  const i = all.findIndex((g) => g.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], done: true, doneAt: new Date().toISOString() }
  try {
    setMeta(db, KEY, JSON.stringify(all))
    return { ok: true, goal: all[i] }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入：未完成且不过期的一条；没做到要承认，不装。 */
export function goalBrief(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const open = listGoals(db).filter((g) => !g.done)
  const due = open.find((g) => g.dueAt && Date.parse(g.dueAt) < now)
  if (due) return '【她答应自己的】' + String(due.text).slice(0, 80) + '（已经过了，没做到要承认）'
  const top = open[0]
  return top ? '【她想做的】' + String(top.text).slice(0, 80) : ''
}

/** 到点未完成的目标。 */
export function dueGoals(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  return listGoals(db).filter((g) => !g.done && g.dueAt && Date.parse(g.dueAt) <= now)
}
