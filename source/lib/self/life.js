/**
 * 离线生活：她不在聊天时也在过日子。
 * 只生成小的、日常的、可核对的事，不编重要事实；标 offscreen。
 */
import { getMeta, setMeta } from '../db/db.js'

const POOL = [
  '整理了一下书桌',
  '去便利店买了点东西',
  '在窗边看了会儿书',
  '听了一会儿歌',
  '给窗台的植物浇了水',
  '翻了两页笔记',
  '傍晚出去走了走',
  '把衣服叠好收起来',
]

const KEY = 'life.last'

function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function pick(pool, seed) {
  return pool[hash(seed) % pool.length]
}

/**
 * 今天的日常；同一天同一张卡稳定，隔天换一条。
 * @returns {{ok:boolean, text:string, day:string, offscreen:boolean}}
 */
export function dailyLife(db, { name = '', nowMs, tz = 'Asia/Hong_Kong', pool = POOL } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
  const seed = name + '|' + day
  let last = null
  try { last = getMeta(db, KEY, 'null') } catch { last = null }
  try { last = JSON.parse(last ?? 'null') } catch { last = null }
  let text = pick(pool, seed)
  if (last && last.day === day) text = last.text
  else if (last && last.text === text) text = pick(pool, seed + '#2')
  try { setMeta(db, KEY, JSON.stringify({ day, text })) } catch { /* ignore */ }
  return { ok: true, text, day, offscreen: true }
}

/** 不依赖库的纯函数版本（卡前缀用）。 */
export function lifeSentence({ name = '', nowMs, tz = 'Asia/Hong_Kong', pool = POOL } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
  return pick(pool, name + '|' + day)
}

/** 注入一行；很短，不抢记忆的预算。 */
export function lifeBrief(db, opts = {}) {
  const r = dailyLife(db, opts)
  return r.text ? '【今天】' + r.text + '。' : ''
}

/** 记成记忆时标 offscreen，避免和"你说过的话"混。 */
export function recordLife(db, { text, nowMs, ulid } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const id = ulid ? ulid(at) : 'life_' + at.toString(36)
  try {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, detail, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
      id, 'owner', 'user', 'episodic', t.slice(0, 120), 'offscreen', 'inferred', 'inferred', 0.4, 0.3, 'active', 'none', new Date(at).toISOString(),
    )
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
