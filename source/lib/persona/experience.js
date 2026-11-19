/**
 * 经验（L3）与想事情的路子（L4）。
 *
 * L3：这种时候 → 我做了什么 → 结果 → 下回；至少要 2 个证据 + 1 条反证，否则一律拒绝。
 * L4：注意力先落在哪（习惯，不是自我介绍）；要 3 个证据 + because + limit，且不能是"换谁都能说"的套话。
 *
 * 存 meta JSON；不读写时钟以外的东西；纯函数可测。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'experience.v1'
const MAX = 100

function load(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '{}') ?? '{}')
    return { experiences: Array.isArray(raw.experiences) ? raw.experiences : [], dispositions: Array.isArray(raw.dispositions) ? raw.dispositions : [] }
  } catch {
    return { experiences: [], dispositions: [] }
  }
}
function save(db, doc) {
  setMeta(db, KEY, JSON.stringify({ experiences: doc.experiences.slice(0, MAX), dispositions: doc.dispositions.slice(0, MAX) }))
}

let seq = 0
const nid = (p, t) => `${p}_${Number(t).toString(36)}_${(seq = (seq + 1) % 1000)}`

/** 套话闸门：太泛的话不许进 L4。 */
export function isPlatitude(text) {
  const s = String(text ?? '').trim()
  if (s.length < 8) return true
  return /^(要|应该|学会|保持|多|少|做自己|顺其自然|积极|乐观)/.test(s) && !/[，。；,;]/.test(s)
}

export function listExperiences(db) {
  return load(db).experiences
}
export function listDispositions(db) {
  return load(db).dispositions
}

export function addExperience(db, { trigger, action, outcome, outcomeScore, evidence = [], counter = [], nowMs } = {}) {
  if (!trigger || !action || !outcome) return { ok: false, reason: 'missing_fields' }
  if (!Array.isArray(evidence) || evidence.length < 2) return { ok: false, reason: 'no_evidence' }
  if (!Array.isArray(counter) || counter.length < 1) return { ok: false, reason: 'no_counter' }
  const t = Number.isFinite(nowMs) ? nowMs : Date.now()
  const doc = load(db)
  const score = Number.isFinite(Number(outcomeScore)) ? Math.max(-1, Math.min(1, Number(outcomeScore))) : null
  const item = { id: nid('ex', t), trigger: String(trigger).slice(0, 80), action: String(action).slice(0, 120), outcome: String(outcome).slice(0, 120), outcome_score: score, evidence: evidence.slice(0, 5), counter: counter.slice(0, 3), created_at: new Date(t).toISOString() }
  doc.experiences.unshift(item)
  save(db, doc)
  return { ok: true, id: item.id }
}

export function addDisposition(db, { text, because, limit, evidence = [], nowMs } = {}) {
  if (!text || !because || !limit) return { ok: false, reason: 'missing_fields' }
  if (!Array.isArray(evidence) || evidence.length < 3) return { ok: false, reason: 'no_evidence' }
  if (isPlatitude(text)) return { ok: false, reason: 'platitude' }
  const t = Number.isFinite(nowMs) ? nowMs : Date.now()
  const doc = load(db)
  const item = { id: nid('dp', t), text: String(text).slice(0, 80), because: String(because).slice(0, 120), limit: String(limit).slice(0, 120), evidence: evidence.slice(0, 5), created_at: new Date(t).toISOString() }
  doc.dispositions.unshift(item)
  save(db, doc)
  return { ok: true, id: item.id }
}

export function deleteExperience(db, { id, kind = 'experience' } = {}) {
  const doc = load(db)
  if (kind === 'disposition') {
    const next = doc.dispositions.filter((x) => x.id !== String(id))
    if (next.length === doc.dispositions.length) return { ok: false, reason: 'not_found' }
    doc.dispositions = next
  } else {
    const next = doc.experiences.filter((x) => x.id !== String(id))
    if (next.length === doc.experiences.length) return { ok: false, reason: 'not_found' }
    doc.experiences = next
  }
  save(db, doc)
  return { ok: true }
}

/** 注入：经验最多挑一条（触发词命中）；路子作为背景，不写成自我介绍。 */
export function experienceBrief(db, { text = '', max = 1 } = {}) {
  const doc = load(db)
  const hit = doc.experiences.find((x) => String(x.trigger).split(/[、,，]/).some((k) => k && String(text).includes(k)))
  const parts = []
  if (hit) { const tone = hit.outcome_score > 0.2 ? '（结果不错）' : hit.outcome_score < -0.2 ? '（结果不太好）' : ''; parts.push(`【经验】${hit.trigger}时，${hit.action}，结果${hit.outcome}${tone}`) }
  const dp = doc.dispositions[0]
  if (dp) parts.push(`【她看事的路子】${dp.text}（不适用：${dp.limit}）`)
  return parts.slice(0, max + 1).join('\n')
}

export function updateExperience(db, { id, trigger, action, outcome, outcomeScore, evidence, counter, nowMs } = {}) {
  const doc = load(db)
  const i = doc.experiences.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const cur = { ...doc.experiences[i] }
  for (const [k, v] of Object.entries({ trigger, action, outcome })) if (v !== undefined) cur[k] = String(v).slice(0, 120)
  if (outcomeScore !== undefined) cur.outcome_score = Number.isFinite(Number(outcomeScore)) ? Math.max(-1, Math.min(1, Number(outcomeScore))) : null
  if (Array.isArray(evidence)) cur.evidence = evidence.slice(0, 5)
  if (Array.isArray(counter)) cur.counter = counter.slice(0, 3)
  doc.experiences[i] = cur
  save(db, doc)
  return { ok: true }
}

export function updateDisposition(db, { id, text, because, limit, evidence, nowMs } = {}) {
  const doc = load(db)
  const i = doc.dispositions.findIndex((x) => x.id === String(id))
  if (i < 0) return { ok: false, reason: 'not_found' }
  const cur = { ...doc.dispositions[i] }
  for (const [k, v] of Object.entries({ text, because, limit })) if (v !== undefined) cur[k] = String(v).slice(0, 120)
  if (Array.isArray(evidence)) cur.evidence = evidence.slice(0, 5)
  if (isPlatitude(cur.text)) return { ok: false, reason: 'platitude' }
  doc.dispositions[i] = cur
  save(db, doc)
  return { ok: true }
}
