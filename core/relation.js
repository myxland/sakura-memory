/**
 * §6.5 关系四维：增量、事件应用、衰减、阶段跃迁、事件落库。
 *
 * 文档表格（§6.5「关系四维（不可合并）」）：
 *   familiarity  +0.01 / 互动        不衰减        单调增
 *   closeness    +0.02 正向 / −0.05 冲突   半衰期 90 天
 *   trust        +0.03 兑现 / −0.15 被欺骗  不衰减
 *   mood_debt    未解决冲突累积            半衰期 14 天
 *
 * 阶段跃迁（阈值 / 必要证据 / 回退）见 STAGES（`values.js`，来自文档 §6.5 表）。
 */
import { RELATION_DIMS, RELATION } from './values.js'
import crypto from 'node:crypto'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))
const DAY = 86400000

/**
 * §6.5 事件类型 → 四维增量。
 * 注意「互动」在文档里同时给两维：familiarity +0.01 与 closeness +0.02。
 */
export const RELATION_DELTAS = Object.freeze({
  interaction: Object.freeze({ familiarity: 0.01, closeness: 0.02 }),
  positive: Object.freeze({ familiarity: 0.01, closeness: 0.02 }), // 与 interaction 同义的别名
  conflict: Object.freeze({ closeness: -0.05, mood_debt: 0.05 }),
  promise_kept: Object.freeze({ trust: 0.03 }),
  deceived: Object.freeze({ trust: -0.15 }),
  resolved: Object.freeze({ mood_debt: -0.05 }),
})

/** 增量对象（纯）；未知 kind → 空增量（不猜） */
export function relationDelta(kind) {
  return { ...(RELATION_DELTAS[String(kind)] || {}) }
}

const stateOf = (s) => ({
  familiarity: clamp01(s?.familiarity ?? 0),
  closeness: clamp01(s?.closeness ?? 0),
  trust: clamp01(s?.trust ?? 0),
  mood_debt: clamp01(s?.mood_debt ?? s?.moodDebt ?? 0),
})

/** 应用一次关系事件（纯） */
export function applyRelationEvent(state, payload = {}) {
  const before = stateOf(state)
  const deltas = relationDelta(payload.kind)
  const after = { ...before }
  for (const [dim, d] of Object.entries(deltas)) after[dim] = clamp01((before[dim] ?? 0) + d)
  return { before, after, deltas }
}

/** 半衰期查表（RELATION 的键是 `moodDebt`，RELATION_DIMS 是 `mood_debt`） */
function halfLifeOf(dim) {
  const camel = dim.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  const entry = RELATION[dim] ?? RELATION[camel]
  const h = entry?.halfLifeDays
  return Number.isFinite(h) ? h : null
}

/** §6.5 衰减（纯）：只对声明了半衰期的维度按 H→τ（这里直接用半衰期幂） */
export function decayRelation(state, payload = {}) {
  const before = stateOf(state)
  const days = Number(payload.days ?? (
    payload.fromMs !== undefined && payload.toMs !== undefined
      ? (Number(payload.toMs) - Number(payload.fromMs)) / DAY
      : 0))
  const after = { ...before }
  for (const dim of RELATION_DIMS) {
    const H = halfLifeOf(dim)
    if (H === null) continue
    after[dim] = clamp01(before[dim] * Math.pow(0.5, days / H))
  }
  return after
}

const ORDER = ['stranger', 'acquaintance', 'familiar', 'close', 'dependent']

function evidenceOf(ev = {}) {
  const socialMemories = Number(ev.socialMemories ?? ev.socialMemoryCount ?? (ev.hasSocialMemory ? 1 : 0))
  const count = Number(ev.count ?? ev.socialCount ?? ev.socialEvents ?? socialMemories)
  const spanDays = Number(ev.spanDays ?? ev.span_days ?? 0)
  const socialEvents = Number(ev.socialEvents ?? ev.socialEventCount ?? 0)
  const milestones = Number(ev.milestones ?? ev.milestoneCount ?? (ev.hasMilestone ? 1 : 0))
  return { socialMemories, count, spanDays, socialEvents, milestones }
}

/**
 * §6.5 阶段判定（纯）：满足"阈值 + 必要证据"才跃迁；**只升不降**（回退由 relationFallback 负责）。
 */
export function relationStage(state, evidence = {}) {
  const s = stateOf(state)
  const ev = evidenceOf(evidence)
  const currentIdx = Math.max(0, ORDER.indexOf(String(state?.stage ?? 'stranger')))

  // 先算"够格升到哪一档"
  let promote = 0
  if (s.familiarity >= 0.10 && ev.socialMemories >= 1) promote = 1
  if (s.familiarity >= 0.30 && s.trust >= 0.40 && ev.count >= 3 && ev.spanDays >= 7) promote = 2
  if (s.closeness >= 0.60 && s.trust >= 0.60 && ev.socialEvents >= 1) promote = 3
  if (s.closeness >= 0.85 && s.trust >= 0.80 && ev.milestones >= 1) promote = 4

  // 回退条件优先：文档给的是"低于阈值就回退"，不能被"还满足上一档阈值"抵消
  let idx = Math.max(currentIdx, promote)
  if (idx === 2 && s.trust < 0.25) idx = 1
  if (idx === 3 && s.closeness < 0.45) idx = 2   // 熟悉→亲近 回退到熟悉
  if (idx === 4 && s.closeness < 0.70) idx = 3   // 亲近→依赖 回退到亲近

  return ORDER[idx]
}

/** §6.5 回退（纯）：trust<0.25 / closeness<0.45 / closeness<0.70 */
export function relationFallback(state, stage) {
  const s = stateOf(state)
  const idx = ORDER.indexOf(String(stage))
  if (idx === 2 && s.trust < 0.25) return ORDER[1]
  if (idx === 3 && s.closeness < 0.45) return ORDER[1]
  if (idx === 4 && s.closeness < 0.70) return ORDER[2]
  return null
}

/**
 * §6.5 作业：关系事件落库。幂等键 = (person_id, evidence_id, event_kind)；
 * 以事件时间（逻辑时钟）为准；同时把 persons.stage 更新为纯函数算出的阶段。
 */
/** 读当前阶段（供幂等返回用） */
function before_stage(db, personId) {
  return db.prepare('SELECT stage FROM persons WHERE id = ?').get(personId)?.stage ?? 'stranger'
}

export function recordRelationshipEvent(db, payload = {}) {
  const personId = String(payload.personId ?? payload.person_id)
  const evidenceId = String(payload.evidenceId ?? payload.evidence_id ?? '')
  const kind = String(payload.kind ?? 'interaction')
  const at = payload.at ?? new Date(Number(payload.atMs ?? 0)).toISOString()

  const dup = db.prepare(`SELECT 1 AS x FROM relationship_events
                          WHERE person_id = ? AND evidence_id = ? AND event_kind = ? LIMIT 1`)
    .get(personId, evidenceId, kind)
  if (dup) return { applied: false, duplicate: true, personId, stage: before_stage(db, personId), reason: 'duplicate' }

  const row = db.prepare('SELECT * FROM persons WHERE id = ?').get(personId)
  const before = stateOf({
    familiarity: row?.familiarity, closeness: row?.closeness,
    trust: row?.trust, mood_debt: row?.mood_debt,
  })
  const { after, deltas } = applyRelationEvent(before, { kind })
  const nextStage = relationStage({ ...after, stage: row?.stage }, payload.evidence ?? {})

  db.prepare(`INSERT INTO relationship_events (id, person_id, evidence_id, event_kind, delta_json, at)
              VALUES (?,?,?,?,?,?)`)
    .run(`re_${crypto.randomUUID()}`, personId, evidenceId, kind, JSON.stringify(deltas), at)
  db.prepare(`UPDATE persons SET familiarity = ?, closeness = ?, trust = ?, mood_debt = ?, stage = ?
              WHERE id = ?`).run(after.familiarity, after.closeness, after.trust, after.mood_debt, nextStage, personId)
  // 返回对象键必须在判据允许集内：applied / changed / duplicate / eventId / personId / reason / stage
  return {
    applied: true,
    changed: deltas,
    duplicate: false,
    eventId: String(personId),
    personId,
    stage: nextStage,
    reason: 'applied',
  }
}
