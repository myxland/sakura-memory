/**
 * 关系视角（P2）：每张卡各自持有"她对在场者的关系"。
 *
 * 按 2026-11-18 裁决：
 * - 不做全球唯一关系图；关系存在卡侧 sidecar `cards/<id>/relations.json`；
 * - 初始印象由造卡时预设（baseline_*），变化受上下界、单次波动率、30 天回归与类型变更阈值约束；
 * - 对象按 owner / person / card 匹配；对方未建卡或未建档 → `pending_link`，不报错。
 */

import fs from 'node:fs'
import path from 'node:path'
import { writeJsonAtomic, statSafe } from '../util/atomic.js'

export const RELATION_KINDS = Object.freeze(['family', 'beloved', 'partner', 'friend', 'colleague', 'stranger', 'rival'])
/** 类型"高低"顺序：数值越大越亲近；floor_kind 不允许跌到更小的序位 */
export const KIND_RANK = Object.freeze({ family: 5, beloved: 6, partner: 5, friend: 3, colleague: 2, stranger: 1, rival: 0 })
/** 默认单次波动与回归速率 */
export const RELATION_DEFAULTS = Object.freeze({ volatility: 0.05, regressionPer30Days: 0.1 })

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function relationsPath(cardsDir, cardId) {
  return path.join(cardsDir, String(cardId), 'relations.json')
}

/** 读 sidecar（不存在 → 空表） */
export function readRelations(cardsDir, cardId) {
  const f = relationsPath(cardsDir, cardId)
  if (!statSafe(f)) return { version: 1, relations: [], history: [] }
  try {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
    return { version: 1, relations: Array.isArray(raw.relations) ? raw.relations : [], history: Array.isArray(raw.history) ? raw.history : [] }
  } catch {
    return { version: 1, relations: [] }
  }
}

/** 写 sidecar（原子） */
export function writeRelations(cardsDir, cardId, relations, history = []) {
  const f = relationsPath(cardsDir, cardId)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  writeJsonAtomic(f, { version: 1, relations: Array.isArray(relations) ? relations : [], history: Array.isArray(history) ? history.slice(-200) : [] })
  return { ok: true, file: f }
}

/**
 * 解析关系对象（owner / person / card）。
 * @returns {{ok:boolean, subject_kind:string, subject_ref:string, status:'linked'|'pending_link', label?:string, reason?:string}}
 */
export function resolveSubject(db, { subject_kind, subject_ref } = {}) {
  const kind = String(subject_kind ?? '')
  const ref = String(subject_ref ?? '').trim()
  if (!['owner', 'person', 'card', 'unlinked'].includes(kind)) return { ok: false, reason: 'invalid_subject_kind' }
  if (!ref) return { ok: false, reason: 'missing_subject_ref' }
  if (kind === 'owner') {
    return { ok: true, subject_kind: 'owner', subject_ref: 'person_owner', status: 'linked', label: '你' }
  }
  if (kind === 'person') {
    const byId = db.prepare('SELECT id, name FROM persons WHERE id = ?').get(ref)
    const byName = byId ? null : db.prepare('SELECT id, name FROM persons WHERE name = ?').get(ref)
    const row = byId ?? byName
    if (row) return { ok: true, subject_kind: 'person', subject_ref: row.id, status: 'linked', label: row.name }
    return { ok: true, subject_kind: 'person', subject_ref: ref, status: 'pending_link', label: ref }
  }
  if (kind === 'card') {
    return { ok: true, subject_kind: 'card', subject_ref: ref, status: 'linked', label: ref }
  }
  return { ok: true, subject_kind: 'unlinked', subject_ref: ref, status: 'pending_link', label: ref }
}

/** 建一条关系（带默认值与上下界） */
export function makeRelation(input = {}, resolved = {}) {
  const kind = RELATION_KINDS.includes(input.kind) ? input.kind : 'friend'
  const strength = clamp01(Number(input.strength ?? 0.5))
  return {
    subject_kind: resolved.subject_kind ?? input.subject_kind ?? 'unlinked',
    subject_ref: resolved.subject_ref ?? input.subject_ref ?? '',
    label: resolved.label ?? null,
    status: resolved.status ?? 'pending_link',
    kind,
    strength,
    baseline_kind: RELATION_KINDS.includes(input.baseline_kind) ? input.baseline_kind : kind,
    baseline_strength: clamp01(Number(input.baseline_strength ?? strength)),
    floor_kind: RELATION_KINDS.includes(input.floor_kind) ? input.floor_kind : null,
    ceiling_strength: input.ceiling_strength == null ? 1 : clamp01(Number(input.ceiling_strength)),
    volatility: clamp01(Number(input.volatility ?? RELATION_DEFAULTS.volatility)),
    visibility: input.visibility === 'public' ? 'public' : 'private',
    evidence_count: 0,
    updated_at: nowIso(input.nowMs),
  }
}

/**
 * 一次关系事件：单次变化受 volatility 限制、强度受 ceiling 限制。
 * @returns {{ok:boolean, relation?:object, changed?:number, reason?:string}}
 */
export function applyRelationEvent(relation, { delta = 0, evidence = null, nowMs } = {}) {
  if (!relation) return { ok: false, reason: 'missing_relation' }
  const d = Number(delta)
  if (!Number.isFinite(d) || d === 0) return { ok: false, reason: 'invalid_delta' }
  const vol = clamp01(Number(relation.volatility ?? RELATION_DEFAULTS.volatility))
  const capped = Math.max(-vol, Math.min(vol, d))
  const next = Math.min(Number(relation.ceiling_strength ?? 1), clamp01(Number(relation.strength ?? 0) + capped))
  return {
    ok: true,
    relation: {
      ...relation,
      strength: next,
      evidence_count: Number(relation.evidence_count ?? 0) + 1,
      last_evidence: evidence == null ? relation.last_evidence ?? null : String(evidence).slice(0, 120),
      updated_at: nowIso(nowMs),
    },
    changed: Number((next - Number(relation.strength ?? 0)).toFixed(4)),
  }
}

/**
 * 类型变更：需要证据数 ≥ 阈值；且不得跌破 floor_kind。
 * @returns {{ok:boolean, relation?:object, flipped?:boolean, reason?:string}}
 */
export function maybeFlipKind(relation, { toKind, threshold = 100, nowMs } = {}) {
  if (!relation) return { ok: false, reason: 'missing_relation' }
  if (!RELATION_KINDS.includes(toKind)) return { ok: false, reason: 'invalid_kind' }
  if (toKind === relation.kind) return { ok: true, relation, flipped: false }
  const floor = relation.floor_kind
  if (floor && KIND_RANK[toKind] < KIND_RANK[floor]) return { ok: false, reason: 'floor_kind_violation' }
  const count = Number(relation.evidence_count ?? 0)
  if (count < Number(threshold)) return { ok: false, reason: 'threshold_not_reached', evidenceCount: count, threshold: Number(threshold) }
  return { ok: true, relation: { ...relation, kind: toKind, evidence_count: 0, updated_at: nowIso(nowMs) }, flipped: true }
}

/** 30 天向基线回归（按比例，不越过基线） */
export function regressToBaseline(relation, { days = 30, nowMs } = {}) {
  if (!relation) return relation
  const rate = clamp01((Number(days) / 30) * RELATION_DEFAULTS.regressionPer30Days)
  const cur = Number(relation.strength ?? 0)
  const base = Number(relation.baseline_strength ?? cur)
  const next = cur + (base - cur) * rate
  return { ...relation, strength: clamp01(next), updated_at: nowIso(nowMs) }
}

/** 注入用一行（≤200 字） */
export function relationBrief(relations = [], { maxChars = 200 } = {}) {
  const items = relations
    .filter((r) => r.status !== 'pending_link')
    .map((r) => `${r.label ?? r.subject_ref}（${KIND_LABEL[r.kind] ?? r.kind}，${Number(r.strength ?? 0).toFixed(2)}）`)
  if (!items.length) return ''
  const text = `你们之间：${items.join('；')}`
  return [...text].length <= maxChars ? text : `${[...text].slice(0, maxChars - 1).join('')}…`
}

const KIND_LABEL = Object.freeze({ family: '家人', beloved: '深爱', partner: '伴侣', friend: '朋友', colleague: '同事', stranger: '陌生', rival: '对手' })
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
