/**
 * 每日一问：每天一个问题，避免不知道聊什么。
 * 按日期稳定；同一天同题。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'daily.question.v1'
const POOL = [
  '今天有什么小事让你心情变好？',
  '最近有没有想做但一直没开始的事？',
  '如果明天休息，你最想怎么过？',
  '最近一次觉得"被理解"是什么时候？',
  '有什么话你一直想对某个人说？',
  '最近在单曲循环什么？',
  '你小时候最相信的一件事是什么？',
  '如果现在能去一个地方，去哪？',
  '最近学到的一个新东西？',
  '有什么事你希望别人主动问你？',
]

function dayKey(now, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
}

function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function dailyQuestion({ nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = dayKey(now, tz)
  return { ok: true, day, question: POOL[hash(day) % POOL.length] }
}

/** 注入：今天还没问过才给。 */
export function questionBrief(db, { nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const q = dailyQuestion({ nowMs, tz })
  let state = null
  try { state = JSON.parse(getMeta(db, KEY, 'null') ?? 'null') } catch { state = null }
  if (state && state.day === q.day) return ''
  try { setMeta(db, KEY, JSON.stringify({ day: q.day, at: Date.now() })) } catch { /* ignore */ }
  return '【今天可以问】' + q.question
}
