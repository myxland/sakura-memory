/** P-09 风格演化：按场景小步调整，可回滚，不改人格核心。 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'style.evolution.v1'
const FIELDS = Object.freeze({ shorter: 'length', longer: 'length', warmer: 'warmth', colder: 'warmth', less_emoji: 'emoji', more_emoji: 'emoji' })
const DELTA = 0.1
const SCENES = new Set(['private', 'group', 'public', 'work', 'conflict', 'comfort'])

function load(db) { try { const x = JSON.parse(getMeta(db, KEY, '{}') ?? '{}'); return x && typeof x === 'object' ? x : {} } catch { return {} } }
function save(db, doc) { setMeta(db, KEY, JSON.stringify(doc)) }
function clamp(v) { return Math.max(-0.5, Math.min(0.5, v)) }

export function applyStyleFeedback(db, { scene = '', signal = '', reason = '', nowMs } = {}) {
  const s = String(scene)
  if (!SCENES.has(s)) return { ok: false, reason: 'bad_scene' }
  const f = FIELDS[String(signal)]
  if (!f) return { ok: false, reason: 'bad_signal' }
  const doc = load(db)
  const cur = doc[s] ?? { length: 0, warmth: 0, emoji: 0 }
  const next = { ...cur }
  const sign = ['shorter', 'colder', 'less_emoji'].includes(String(signal)) ? -1 : 1
  next[f] = clamp(Number(cur[f] ?? 0) + sign * DELTA)
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const history = Array.isArray(doc.history) ? doc.history : []
  const item = { scene: s, signal: String(signal), field: f, from: Number(cur[f] ?? 0), to: next[f], reason: String(reason).slice(0, 120), at }
  doc[s] = next
  doc.history = [item, ...history].slice(0, 50)
  save(db, doc)
  return { ok: true, item, state: next }
}

export function styleFor(db, scene = 'private') {
  const doc = load(db)
  const s = SCENES.has(String(scene)) ? String(scene) : 'private'
  return { ok: true, scene: s, ...(doc[s] ?? { length: 0, warmth: 0, emoji: 0 }) }
}

export function styleBrief(db, scene = 'private') {
  const x = styleFor(db, scene)
  const bits = []
  if (x.length < 0) bits.push('短一点')
  if (x.length > 0) bits.push('可以多展开一点')
  if (x.warmth > 0) bits.push('暖一点')
  if (x.warmth < 0) bits.push('收一点')
  if (x.emoji < 0) bits.push('少 emoji')
  if (x.emoji > 0) bits.push('可多一点 emoji')
  return bits.length ? `【风格调整·${x.scene}】${bits.join('；')}。` : ''
}

export function rollbackStyle(db, { scene = '', nowMs } = {}) {
  const s = String(scene)
  if (!SCENES.has(s)) return { ok: false, reason: 'bad_scene' }
  const doc = load(db)
  const hist = Array.isArray(doc.history) ? doc.history : []
  const i = hist.findIndex((x) => x.scene === s)
  if (i < 0) return { ok: false, reason: 'nothing_to_rollback' }
  const item = hist[i]
  const cur = doc[s] ?? {}
  const back = { ...cur, [item.field]: item.from }
  doc[s] = back
  doc.history = hist.filter((_, idx) => idx !== i)
  save(db, doc)
  return { ok: true, rolledBack: item, state: back }
}
