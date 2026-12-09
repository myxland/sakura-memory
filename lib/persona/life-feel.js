/** P-12 生活感：只收小而可核对的事；重大事件、无证据一律拒绝。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'life.moments.v1'
const MAX = 30
const BIG = /(结婚|离婚|去世|死亡|重病|癌症|车祸|怀孕|生子|搬家|辞职|退学|中奖|破产|火灾|地震)/

function load(db) { try { const x = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }
function save(db, list) { setMeta(db, KEY, JSON.stringify(list.slice(0, MAX))) }
const dayOf = (ms) => new Date(Number(ms)).toISOString().slice(0, 10)

export function addLifeMoment(db, { text = '', evidence = [], nowMs } = {}) {
  const body = String(text).trim()
  if (!body) return { ok: false, reason: 'empty' }
  if (body.length > 120) return { ok: false, reason: 'too_long' }
  if (BIG.test(body)) return { ok: false, reason: 'major_event_out_of_scope' }
  if (!Array.isArray(evidence) || evidence.length === 0) return { ok: false, reason: 'no_evidence' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = dayOf(now)
  const list = load(db)
  if (list.some((x) => x.day === day)) return { ok: false, reason: 'daily_limit' }
  const item = { id: 'lm_' + now.toString(36), day, text: body, evidence: evidence.slice(0, 3).map(String), at: new Date(now).toISOString() }
  list.unshift(item)
  save(db, list)
  return { ok: true, item }
}

export function listLifeMoments(db, { limit = 10 } = {}) {
  return load(db).slice(0, Math.max(1, Math.min(30, Number(limit) || 10)))
}

export function lifeMomentBrief(db) {
  const one = listLifeMoments(db, { limit: 1 })[0]
  return one ? `【最近的小事】${one.text}` : ''
}
