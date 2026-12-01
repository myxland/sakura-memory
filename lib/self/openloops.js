/**
 * 未闭环话题：说了"回头聊/下次再说"的事，记下来，合适时机提一次，聊完关闭。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'openloops.v1'
const TRIGGERS = ['回头聊', '下次再说', '改天聊', '晚点说', '之后再聊', '继续聊', '明天聊', '有空再说']

export function detectOpenLoop(text) {
  const s = String(text ?? '').trim()
  if (!s) return null
  const hit = TRIGGERS.find((t) => s.includes(t))
  if (!hit) return null
  const topic = s.replace(hit, '').replace(/[，。！？,.!?]/g, ' ').trim().slice(0, 60) || '刚才没说完的事'
  return { topic, trigger: hit }
}

export function listOpenLoops(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function addOpenLoop(db, { topic, trigger, nowMs } = {}) {
  const t = String(topic ?? '').trim()
  if (!t) return { ok: false, reason: 'empty_topic' }
  const all = listOpenLoops(db)
  if (all.some((x) => x.status === 'open' && x.topic === t)) return { ok: true, id: all.find((x) => x.topic === t).id, duplicate: true }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = { id: 'ol_' + at.toString(36), topic: t, trigger: trigger ?? '', status: 'open', createdAt: at }
  all.unshift(item)
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 20)))
    return { ok: true, id: item.id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function closeOpenLoop(db, { id, nowMs } = {}) {
  const all = listOpenLoops(db)
  const i = all.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], status: 'closed', closedAt: Number.isFinite(nowMs) ? nowMs : Date.now() }
  try {
    setMeta(db, KEY, JSON.stringify(all))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 超过 12 小时还没聊的，提一次；太新的先不提。 */
export function openLoopBrief(db, { nowMs, minAgeMs = 12 * 3600 * 1000 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const item = listOpenLoops(db).find((x) => x.status === 'open' && now - Number(x.createdAt ?? 0) >= minAgeMs)
  if (!item) return ''
  return '【还没聊完】' + String(item.topic).slice(0, 80) + '（可以问一句，别翻旧账）'
}

/** 用户刚说的话里若有"回头聊"，记下来。 */
export function noteOpenLoop(db, text, { nowMs } = {}) {
  const found = detectOpenLoop(text)
  if (!found) return { ok: true, found: false }
  return { ...addOpenLoop(db, { ...found, nowMs }), found: true }
}
