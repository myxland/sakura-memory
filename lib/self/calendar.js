/**
 * 共享日历 / 待办：两个人的事，不是她单方面的目标。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'calendar.v1'

export function listEvents(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addEvent(db, { title, date = '', time = '', nowMs } = {}) {
  const t = String(title ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_title' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'cal_' + at.toString(36), title: t.slice(0, 100), date: String(date).slice(0, 10), time: String(time).slice(0, 5), done: false, at: new Date(at).toISOString() }
  const all = listEvents(db)
  all.push(item)
  all.sort((a, b) => String(a.date + a.time).localeCompare(String(b.date + b.time)))
  try { setMeta(db, KEY, JSON.stringify(all.slice(0, 100))); return { ok: true, item } } catch (error) { return { ok: false, reason: error.message } }
}

export function completeEvent(db, { id } = {}) {
  const all = listEvents(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], done: true }
  try { setMeta(db, KEY, JSON.stringify(all)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}

/** 今天/明天的事；注入用。 */
export function upcomingEvents(db, { nowMs, days = 1 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const dates = new Set()
  for (let i = 0; i <= Number(days || 1); i += 1) dates.add(new Date(now + i * 86400000).toISOString().slice(0, 10))
  return listEvents(db).filter((x) => !x.done && dates.has(String(x.date ?? '')))
}

export function calendarBrief(db, { nowMs } = {}) {
  const list = upcomingEvents(db, { nowMs, days: 1 })
  if (!list.length) return ''
  return '【日历】' + list.slice(0, 3).map((x) => x.date + ' ' + (x.time ? x.time + ' ' : '') + x.title).join('；')
}
