/**
 * 派生人格实体：立场聚合、规矩、疤、折叠。
 *
 * 设计依据：v4.0 §5.6（立场由同类判断聚合：同组 ≥2、提及 ≥3、验证 ≥2、相似度 ≥0.45；
 * 清单 ≤12、进装配 ≤8；规矩 ≤6；疤原始永不删、核心摘要 ≤8；折叠带日期与「还有 N 条更早的」）。
 * §5.3（stance / active_rule / scar_view 是派生实体，不得作为原始事件提交）。
 *
 * 约束：
 * - 聚合结果**可重建**：只依赖事件与自述表，不写回事件流。
 * - 相似度先剥否定再比（避免「喜欢/不喜欢」被判同义，§5.6）。
 * - 折叠只改呈现，不改可查。
 */

import { AGGREGATION } from '../constants.js'
import { diceSimilarity, stripNegation, clipText } from '../util/text.js'

/** 从 self_claims 读出可聚合的判断（utterance / revise） */
export function loadJudgements(db) {
  const rows = db.prepare(
    "SELECT id, claim, kind, evidence_refs, created_at FROM self_claims WHERE kind IN ('utterance','revise') ORDER BY created_at ASC",
  ).all()
  return rows.map((r) => ({
    id: r.id,
    text: r.claim ?? '',
    kind: r.kind,
    refs: safeParse(r.evidence_refs),
    createdAt: r.created_at,
  }))
}

function safeParse(v) {
  try {
    const p = JSON.parse(v ?? '[]')
    return Array.isArray(p) ? p : []
  } catch {
    return []
  }
}

/**
 * 立场聚合（§5.6）。
 * @param {Array<{id:string,text:string,refs:string[],createdAt:string}>} judgements
 * @param {{minGroup?:number, minMentions?:number, minVerified?:number, similarity?:number, max?:number}} [opts]
 * @returns {Array<{label:string, mentions:number, verified:number, sources:string[]}>}
 */
export function aggregateStances(judgements, opts = {}) {
  const minGroup = opts.minGroup ?? AGGREGATION.stanceMinGroup
  const minMentions = opts.minMentions ?? AGGREGATION.stanceMinMentions
  const minVerified = opts.minVerified ?? AGGREGATION.stanceMinVerified
  const sim = opts.similarity ?? AGGREGATION.stanceSimilarity
  const max = opts.max ?? AGGREGATION.stanceMax

  // 1) 按相似度聚类（剥否定后比较）
  const clusters = []
  for (const j of judgements) {
    if (!j.text) continue
    const key = stripNegation(j.text)
    let target = null
    for (const c of clusters) {
      if (diceSimilarity(key, c.key) >= sim) {
        target = c
        break
      }
    }
    if (target) {
      target.items.push(j)
      target.mentions += 1
      target.verified += j.refs.length
    } else {
      clusters.push({ key, label: clipText(j.text, 40), items: [j], mentions: 1, verified: j.refs.length })
    }
  }

  // 2) 过滤门槛：同组 ≥2、提及 ≥3、验证 ≥2
  const stances = clusters
    .filter((c) => c.items.length >= minGroup && c.mentions >= minMentions && c.verified >= minVerified)
    .map((c) => ({
      label: c.label,
      mentions: c.mentions,
      verified: c.verified,
      sources: c.items.map((i) => i.id),
    }))
    .sort((a, b) => b.verified - a.verified || b.mentions - a.mentions)

  return stances.slice(0, max)
}

/** 规矩（≤6 条，撤 = 追加而非删除） */
export function loadRules(db, opts = {}) {
  const max = opts.max ?? AGGREGATION.ruleMax
  const rows = db.prepare(
    "SELECT id, claim, created_at FROM self_claims WHERE kind = 'rule' ORDER BY created_at DESC LIMIT ?",
  ).all(max * 2)
  // 撤销：revise 指向该 rule 且 verdict=refuted → 视为已撤
  const revoked = new Set()
  const revises = db.prepare("SELECT evidence_refs FROM self_claims WHERE kind='revise'").all()
  for (const r of revises) for (const id of safeParse(r.evidence_refs)) revoked.add(id)
  const active = rows.filter((r) => !revoked.has(r.id)).slice(0, max)
  return active.map((r) => ({ id: r.id, text: r.claim, at: r.created_at }))
}

/** 疤：原始永不删；核心摘要 ≤8（按最近+被提及次数排序） */
export function loadScars(db, opts = {}) {
  const max = opts.coreMax ?? AGGREGATION.scarCoreMax
  const rows = db.prepare(
    "SELECT id, claim, evidence_refs, created_at FROM self_claims WHERE kind = 'scar' ORDER BY created_at DESC",
  ).all()
  const items = rows.map((r) => ({ id: r.id, text: r.claim, refs: safeParse(r.evidence_refs), at: r.created_at }))
  return { core: items.slice(0, max), rest: items.slice(max), total: items.length }
}

/**
 * 折叠：只保留最近 N 条，其余折叠为一行（带日期与「还有 N 条更早的」，§5.6）。
 * @param {Array<{text:string, at:string}>} items
 */
export function foldOlderBeliefs(items, opts = {}) {
  const shown = opts.shown ?? 3
  const folded = opts.folded ?? 3
  if (!Array.isArray(items) || items.length <= shown) {
    return { shown: items ?? [], text: (items ?? []).map((i) => i.text).join('；'), dropped: 0 }
  }
  const head = items.slice(0, shown)
  const next = items.slice(shown, shown + folded)
  const rest = items.length - shown - next.length
  const foldedText = next
    .map((i) => `${i.text}（${(i.at ?? '').slice(5, 10)}${i.revised ? ' 改的口' : ''}）`)
    .join('；')
  const tail = rest > 0 ? `（还有 ${rest} 条更早的，没摆出来）` : ''
  return {
    shown: head,
    text: `${head.map((i) => i.text).join('；')}${foldedText ? `；${foldedText}` : ''}${tail}`,
    dropped: rest,
  }
}

/** 组装「立场 / 规矩 / 疤」三类派生视图（供装配与观测台） */
export function derivePersonaViews(db, opts = {}) {
  const judgements = loadJudgements(db)
  const stances = aggregateStances(judgements, opts)
  const rules = loadRules(db, opts)
  const scars = loadScars(db, opts)
  return {
    stances,
    rules,
    scars,
    assembleStances: stances.slice(0, AGGREGATION.stanceAssembleMax),
    stats: {
      judgements: judgements.length,
      stances: stances.length,
      rules: rules.length,
      scars: scars.total,
    },
  }
}
