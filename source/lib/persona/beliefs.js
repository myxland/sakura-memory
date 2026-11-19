/**
 * 看法（beliefs）：她自己的判断，不是事实。
 *
 * 规则（来自七层结构）：种子 + 被事件推动的立场；只挑**有底气**的三条进 prompt；
 * 一句话翻面要留证据；不把「她相信」写成用户说过。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'beliefs.v1'
const MAX = 50

export function listBeliefs(db, { limit = 50 } = {}) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw.slice(0, Math.min(limit, MAX)) : []
  } catch {
    return []
  }
}

function save(db, list) {
  setMeta(db, KEY, JSON.stringify(list.slice(0, MAX)))
}

let seq = 0
function newId(nowMs) {
  seq = (seq + 1) % 1000
  return `bl_${Number(nowMs).toString(36)}_${seq}`
}

/** 加一条；confidence 0..1，evidence 是依据（谁说的/哪件事）。 */
export function addBelief(db, { text, confidence = 0.5, evidence = '', nowMs } = {}) {
  const body = String(text ?? '').trim()
  if (!body) return { ok: false, reason: 'empty' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const list = listBeliefs(db, { limit: MAX })
  if (list.some((b) => b.text === body)) return { ok: false, reason: 'duplicate' }
  const item = { id: newId(now), text: body.slice(0, 120), confidence: Math.max(0, Math.min(1, Number(confidence) || 0.5)), evidence: String(evidence).slice(0, 160), updated_at: new Date(now).toISOString() }
  save(db, [item, ...list])
  return { ok: true, id: item.id }
}

export function updateBelief(db, { id, text, confidence, evidence, nowMs } = {}) {
  const list = listBeliefs(db, { limit: MAX })
  const i = list.findIndex((b) => b.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const b = { ...list[i] }
  if (text !== undefined) b.text = String(text).slice(0, 120)
  if (confidence !== undefined) b.confidence = Math.max(0, Math.min(1, Number(confidence) || 0))
  if (evidence !== undefined) b.evidence = String(evidence).slice(0, 160)
  b.updated_at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  list[i] = b
  save(db, list)
  return { ok: true }
}

export function deleteBelief(db, { id } = {}) {
  const list = listBeliefs(db, { limit: MAX })
  const next = list.filter((b) => b.id !== String(id))
  if (next.length === list.length) return { ok: false, reason: 'not_found' }
  save(db, next)
  return { ok: true }
}

/** 注入用：只挑有底气（≥0.5）的前三条，写成一句话。 */
export function beliefsBrief(db, { max = 3 } = {}) {
  const items = listBeliefs(db, { limit: MAX })
    .filter((b) => Number(b.confidence) >= 0.5)
    .slice(0, max)
    .map((b) => String(b.text).trim())
    .filter(Boolean)
  return items.length ? '【她的看法】' + items.join('；') : ''
}
