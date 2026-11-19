/**
 * 召回策略：意图门、门槛、去重、名额分档、弱线索、落选主因。
 *
 * 设计依据：v4.0 §4.3（门槛只卡相关性）、§4.4（分档/去重/第一条必进/预算/重复来源不占名额）、
 * §4.5（落选原因单主因 + 互斥优先级）、§4.6（空召回不占位；弱线索区）、§4.7（意图门）。
 *
 * 约束：
 * - 本模块**不接触数据库**：输入候选数组，输出选择结果（便于单测与重放）。
 * - 落选原因只记一个主因，优先级固定（§4.5）。
 */

import { SCORING, BUDGET } from '../constants.js'
import { clamp01, quotaFor, queryTimeCue } from './scoring.js'
import { getParams } from '../params.js'
import { diceSimilarity } from '../util/text.js'
import { sourceSuffix } from '../self/source.js'
import { temperatureOf } from './temperature.js'

/** 落选主因优先级（§4.5，从左到右） */
export const REASON_ORDER = Object.freeze([
  'permission_denied',
  'expired',
  'no_cue',
  'low_score',
  'duplicate',
  'over_budget',
  'weak',
  'not_selected',
])

export function pickPrimaryReason(reasons) {
  for (const r of REASON_ORDER) if (reasons.includes(r)) return r
  return reasons[0] ?? 'not_selected'
}

/** 意图门：寒暄/确认类不检索（§4.7） */
export function isChitchat(query) {
  const q = String(query || '').trim()
  if (!q) return true
  if (q.length <= 3 && /^(在吗|在么|你好|嗨|hi|hello|嗯|哦|好|ok|早|晚安|谢谢|谢)$/i.test(q)) return true
  return false
}

/**
 * 决定本次召回参数（门槛、名额、预算）。
 * @param {{query:string, k?:number, includeArchived?:boolean, weakEnabled?:boolean}} input
 */
export function planRecall(input) {
  const gate = isChitchat(input.query)
  const ctx = queryTimeCue(input.query)
  return {
    gated: gate,
    gateReason: gate ? 'chitchat' : null,
    ctx,
    threshold: getParams().scoring.threshold,
    poolSize: Math.max(4, (input.k ?? 8) * 4),
    budgetChars: BUDGET.memoryPack,
    includeArchived: Boolean(input.includeArchived),
    weakEnabled: Boolean(input.weakEnabled),
  }
}

/**
 * 从已打分的候选中做选择。
 * @param {Array<{id:string, C:number, A:number, I:number, P:number, gist?:string, content_hash?:string,
 *                chars:number, reasons:string[], source_key?:string, weak?:boolean}>} scored
 * @param {{threshold:number, budgetChars:number, weakEnabled:boolean, weakFactor?:number}} plan
 * @returns {{hits:Array, rejects:Array<{id:string, reason:string}>, quota:number, stats:object}}
 */
export function selectHits(scored, plan) {
  const rejects = []
  const stats = { candidates: scored.length, eligible: 0, duplicates: 0, overBudget: 0, weakConsidered: 0, maxC: 0 }

  // 1) 门槛只卡相关性（§4.3）
  const eligible = []
  for (const c of scored) {
    const reasons = [...(c.reasons || [])]
    if (c.C < plan.threshold) reasons.push('low_score')
    if (reasons.length > 0) {
      rejects.push({ id: c.id, reason: pickPrimaryReason(reasons) })
      continue
    }
    eligible.push(c)
  }
  stats.eligible = eligible.length
  if (eligible.length === 0) {
    // 空召回：默认不占位；只有显式开启弱线索才考虑（§4.6）
    if (plan.weakEnabled) {
      const weak = scored
        .filter((c) => c.C >= plan.threshold * (plan.weakFactor ?? getParams().scoring.weakFactor) && c.C < plan.threshold)
        .sort((a, b) => b.P - a.P)
      stats.weakConsidered = weak.length
      if (weak.length > 0) {
        const top = { ...weak[0], weak: true }
        rejects.push({ id: top.id, reason: 'weak' })
        return { hits: [], rejects, quota: 0, stats, weakSection: [top] }
      }
    }
    return { hits: [], rejects, quota: 0, stats, weakSection: [] }
  }

  // 2) 去重（词像度 ≥0.8）：保留 P 更高的；同一事实的重复来源不占多个名额（§4.4）
  const sortedByP = [...eligible].sort((a, b) => b.P - a.P)
  const deduped = []
  for (const c of sortedByP) {
    let dupOf = null
    for (const kept of deduped) {
      if (c.source_key && kept.source_key && c.source_key === kept.source_key) dupOf = kept
      else if (c.gist && kept.gist && diceSimilarity(c.gist, kept.gist) >= 0.8) dupOf = kept
      if (dupOf) break
    }
    if (dupOf) {
      stats.duplicates += 1
      rejects.push({ id: c.id, reason: 'duplicate' })
      continue
    }
    deduped.push(c)
  }

  // 3) 名额由最高合格候选的 C 决定（用去重后的集合）
  const maxC = Math.max(...deduped.map((c) => c.C))
  stats.maxC = maxC
  const quota = quotaFor(maxC)

  // 4) 按 P 排序取名额；第一条必须是合格候选（本身已合格）
  const hits = []
  let used = 0
  for (const c of deduped) {
    if (hits.length >= quota) {
      rejects.push({ id: c.id, reason: 'not_selected' })
      continue
    }
    if (used + c.chars > plan.budgetChars) {
      if (hits.length === 0) {
        // 第一条必进：即使超预算也放行（否则会把候选全裁空，§4.4）
        hits.push(c)
        used += c.chars
        continue
      }
      stats.overBudget += 1
      rejects.push({ id: c.id, reason: 'over_budget' })
      continue
    }
    hits.push(c)
    used += c.chars
  }

  return { hits, rejects, quota, stats, weakSection: [] }
}

/** 把命中渲染成注入片段（§4.6：空则不注入；格式：「- 相对时间：正文」） */
export function renderMemorySection(hits, opts = {}) {
  if (!hits || hits.length === 0) return ''
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const lines = hits.filter((h) => !(opts.filterCold !== false && temperatureOf(h, { nowMs }) === 'cold' && !h.weak && !h.cue)).map((h) => {
    const when = h.relative_time ? `${h.relative_time}：` : ''
    // §1.2「会淡」：detail 给细节 / gist 给摘要 / hazy 只给「有这么回事」
    const tier = h.fade?.tier ?? 'gist'
    const body = tier === 'detail'
      ? (h.detail ?? h.gist ?? h.title ?? '')
      : tier === 'hazy'
        ? `（记得有这么回事，细节模糊了：${String(h.gist ?? '').slice(0, 10)}…）`
        : (h.gist ?? h.title ?? '')
    const flag = h.weak ? '（不太确定）' : ''
    const src = sourceSuffix({ origin: h.origin, confidence: h.confidence })
    return `- ${when}${body}${src}${flag}`
  })
  const text = lines.join('\n')
  const max = opts.maxChars ?? BUDGET.memoryPack
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

/** 组装 trace（§13.4 / §9.2：用户可读的落选理由） */
export function buildTrace({ plan, stats, rejects, hits, watermark = null }) {
  return {
    gate: plan.gated ? 'chitchat' : 'search',
    threshold: plan.threshold,
    candidates: stats.candidates,
    eligible: stats.eligible,
    quota: stats.quota ?? 0,
    injectedChars: (hits || []).reduce((n, h) => n + (h.chars || 0), 0),
    injectedCount: (hits || []).length,
    duplicates: stats.duplicates ?? 0,
    overBudget: stats.overBudget ?? 0,
    maxC: Number.isFinite(stats.maxC) ? Number(stats.maxC.toFixed(4)) : 0,
    rejects: (rejects || []).slice(0, 20),
    watermark,
  }
}

/** 用户可见的落选说明（人话，§9.2） */
export function humanizeReason(reason) {
  switch (reason) {
    case 'permission_denied':
      return '这条不该给我看'
    case 'expired':
      return '这条过期了'
    case 'no_cue':
      return '这个词太常见，没当线索'
    case 'low_score':
      return '想起了几条，但分数不够'
    case 'duplicate':
      return '和另一条重复了'
    case 'over_budget':
      return '有内容被字数裁掉了'
    case 'weak':
      return '只有一条不太确定的'
    default:
      return '这次没排上'
  }
}
