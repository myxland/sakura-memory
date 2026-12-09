/**
 * 冲突修复：冷战 → 缓和 → 修复 → 已修复。
 * 修复不是秒道歉：先降情绪，再解释，再改行为；没修好不装没事。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'repair.v1'
const STAGES = ['cold', 'thaw', 'repair', 'resolved']

function read(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, 'null') ?? 'null')
    return raw && STAGES.includes(raw.stage) ? raw : null
  } catch {
    return null
  }
}

export function repairState(db) {
  return read(db)
}

export function startConflict(db, { note = '', behavior = '', next = '', emotion = '', withPerson = '', nowMs } = {}) {
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = { stage: 'cold', note: String(note).slice(0, 120), behavior: String(behavior).slice(0, 120), next: String(next).slice(0, 120), emotion: String(emotion).slice(0, 40), withPerson: String(withPerson).slice(0, 40), at, changedAt: at, log: [{ stage: 'cold', at }] }
  try {
    setMeta(db, KEY, JSON.stringify(s))
    return { ok: true, state: s }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function advanceRepair(db, { stage, rule = '', behavior = '', next = '', nowMs } = {}) {
  const cur = read(db)
  if (!cur) return { ok: false, reason: 'no_conflict' }
  const nextStage = String(stage ?? '')
  if (!STAGES.includes(nextStage)) return { ok: false, reason: 'bad_stage' }
  const order = STAGES.indexOf(nextStage)
  if (order < STAGES.indexOf(cur.stage)) return { ok: false, reason: 'cannot_go_back' }
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const s = { ...cur, stage: nextStage, changedAt: at, rule: rule ? String(rule).slice(0, 200) : cur.rule ?? '', behavior: behavior ? String(behavior).slice(0, 120) : cur.behavior ?? '', next: next ? String(next).slice(0, 120) : cur.next ?? '' }
  s.log = [...(Array.isArray(cur.log) ? cur.log : []), { stage: nextStage, at }].slice(-10)
  try {
    setMeta(db, KEY, JSON.stringify(s))
    return { ok: true, state: s }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入：不同阶段给不同约束；已修复不再提。 */
export function repairBrief(db) {
  const s = read(db)
  if (!s || s.stage === 'resolved') return ''
  if (s.stage === 'cold') return '【还在别扭】可以短、可以沉默；不秒道歉，不讨好，不翻旧账。'
  if (s.stage === 'thaw') return '【缓和】可以说一句软话，但别急着解释一长串。'
  if (s.stage === 'repair') return `銆愪慨澶嶃€戞壙璁わ細${s.behavior || '鍏蜂綋琛屼负'}锛涗笅涓€姝ワ細${s.next || '涓€涓皬鏀瑰姩'}銆備笉瑕佹眰瀵规柟鍏堜綆澶淬€?`
  return ''
}

export function clearConflict(db) {
  try {
    setMeta(db, KEY, JSON.stringify(null))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
