/**
 * 评分数学：C（相关性）/ A（新鲜度）/ I（重要性）/ P（排序）与 BM25 归一化。
 *
 * 设计依据：v4.0 §4.3（三个分数各自范围、归一化、缺失策略；
 * A = 0.55 + 0.45·exp(−ln2·Δt/H)；I = clamp01(max(来源, 显式) + 0.05·min(提及,4))；
 * BM25 五种边界；ctx 只读查询侧时间表达，A 只读记忆侧时间）。
 * §4.4（名额分档、第一条必进、不得超预算、重复来源不占名额）。
 *
 * 约束：纯函数、无 IO、可复现（同一输入同一输出）。
 */

import { SCORING, IMPORTANCE_BY_ORIGIN, HALF_LIFE_DAYS } from '../constants.js'
import { getParams } from '../params.js'

export function clamp01(x) {
  if (!Number.isFinite(x)) return 0
  if (x < 0) return 0
  if (x > 1) return 1
  return x
}

/** 分位（线性插值；输入会被拷贝排序，不修改原数组） */
export function quantile(values, q) {
  if (!Array.isArray(values) || values.length === 0) return null
  const arr = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (arr.length === 0) return null
  const pos = (arr.length - 1) * clamp01(q)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return arr[lo]
  return arr[lo] + (arr[hi] - arr[lo]) * (pos - lo)
}

/**
 * BM25 原始分 → lex ∈ [0,1]。
 * - 方向：bm25 越小越相关（SQLite 约定），此处先取负再归一
 * - 空库/零候选 → 0（调用方记 no_cue）
 * - p95 = 0 且 max > 0 → score/max
 * - 小库（有效文档数 <50）→ min–max，norm='minmax'
 * @param {number[]} rawScores 已取负的相关性分（越大越好）
 * @param {{docs?: number}} [opts]
 * @returns {{norm:'p95'|'minmax'|'none', scale:number[], p95:number|null}}
 */
export function buildNormalizer(rawScores, opts = {}) {
  const docs = Number.isFinite(opts.docs) ? opts.docs : rawScores.length
  if (!rawScores || rawScores.length === 0) return { norm: 'none', scale: [], p95: null }
  const max = Math.max(...rawScores)
  const p95 = quantile(rawScores, 0.95)
  if (docs < 50) {
    const min = Math.min(...rawScores)
    const span = max - min
    const scale = span > 0 ? rawScores.map((s) => clamp01((s - min) / span)) : rawScores.map(() => (max > 0 ? 1 : 0))
    return { norm: 'minmax', scale, p95 }
  }
  if (!p95 || p95 <= 0) {
    const scale = max > 0 ? rawScores.map((s) => clamp01(s / max)) : rawScores.map(() => 0)
    return { norm: 'p95', scale, p95 }
  }
  return { norm: 'p95', scale: rawScores.map((s) => clamp01(s / p95)), p95 }
}

/**
 * 相关性 C。
 *
 * 缺失分量的处理是对称的（§4.3）：sem 缺失时 β=0 并重归一化 α、γ；
 * **lex 缺失**（纯语义候选：字面零重合，不是「字面分为 0」）时 α=0 并重归一化 β、γ。
 * 否则纯语义候选的 C 上限只有 β=0.35，永远过不了 0.30 门槛——那等于向量白算。
 *
 * @param {{lex?:number|null, sem?:number|null, ctx?:number, weights?:{alpha:number,beta:number,gamma:number}}} parts
 * @returns {{C:number, missing:string[], used:object}}
 */
export function relevance(parts) {
  const w = parts.weights ?? getParams().scoring.components
  const missing = []
  let alpha = w.alpha
  let beta = w.beta
  let gamma = w.gamma

  let sem = parts.sem
  if (sem === null || sem === undefined) {
    missing.push('sem')
    beta = 0
    sem = 0
    const rest = alpha + gamma
    const k = rest > 0 ? 1 / rest : 0
    alpha *= k
    gamma *= k
  } else {
    sem = clamp01(sem)
  }

  let lex
  if (parts.lex === null || parts.lex === undefined) {
    missing.push('lex')
    lex = 0
    // 词法证据缺失：把 α 的份额按比例分给其余**可用**分量
    const rest = beta + gamma
    const k = rest > 0 ? 1 / rest : 0
    alpha = 0
    beta *= k
    gamma *= k
  } else {
    lex = clamp01(parts.lex)
  }

  const ctx = clamp01(parts.ctx ?? 0)
  const C = clamp01(alpha * lex + beta * sem + gamma * ctx)
  if (lex === 0 && sem === 0 && ctx === 0) missing.push('all')
  return { C, missing, used: { alpha, beta, gamma, lex, sem, ctx } }
}

/**
 * 新鲜度 A（§4.3）。H 为半衰期（天）；identity/prospective/pinned 不衰减。
 * @param {{ageDays:number, halfLifeDays?:number, type?:string, pinned?:boolean}} args
 * @returns {{A:number, degraded:string[]}}
 */
export function freshness(args) {
  const degraded = []
  if (args.pinned) return { A: 1, degraded } // ∞ 分支：不进指数运算
  const type = args.type
  const H = Number.isFinite(args.halfLifeDays)
    ? args.halfLifeDays
    : type && HALF_LIFE_DAYS[type] !== undefined
      ? HALF_LIFE_DAYS[type]
      : HALF_LIFE_DAYS.semantic
  if (!Number.isFinite(H)) return { A: 1, degraded } // identity/prospective
  let ageDays = Number.isFinite(args.ageDays) ? args.ageDays : 0
  if (ageDays < 0) {
    degraded.push('clock_skew')
    ageDays = 0
  }
  const sp = getParams().scoring
  const A = clamp01(sp.freshnessFloor + sp.freshnessSpan * Math.exp((-Math.LN2 * ageDays) / H))
  return { A, degraded }
}

/**
 * 重要性 I（§4.3）。
 *
 * `I = clamp01(max(来源权重, 用户显式强调 ? 1 : 0) + 0.05 × min(提及次数, 4))`
 *
 * 无来源时只能按未证实假设 0.2 计，并**返回 `sourceMissing` 标记**（D-030：
 * 此前只返回数值、提及次数被硬编码为 0，文档要求的两件事都没落地）。
 *
 * @param {{origin?:string, explicit?:boolean, mentions?:number}} args
 * @returns {{I:number, sourceMissing:boolean}}
 */
export function importance(args = {}) {
  const known = typeof args.origin === 'string' && Object.hasOwn(IMPORTANCE_BY_ORIGIN, args.origin) && args.origin !== 'none'
  const base = known ? IMPORTANCE_BY_ORIGIN[args.origin] : IMPORTANCE_BY_ORIGIN.none
  const explicit = args.explicit ? 1 : 0
  const mentionBonus = 0.05 * Math.min(Math.max(0, Number(args.mentions ?? 0)), 4)
  return { I: clamp01(Math.max(base, explicit) + mentionBonus), sourceMissing: !known }
}

/** 排序分 P（权重非负且和为 1） */
export function rank(P_parts, weights) {
  const wv = weights ?? getParams().scoring.weights
  const sum = wv.rel + wv.fresh + wv.imp
  if (Math.abs(sum - 1) > 1e-9) {
    // 防御：权重必须和为 1（§4.3）
    throw new Error(`rank: 权重之和必须为 1，实际 ${sum}`)
  }
  return clamp01(wv.rel * P_parts.C + wv.fresh * P_parts.A + wv.imp * P_parts.I)
}

/**
 * 名额分档（§4.4）：由**最高合格候选**的 C 决定名额。
 * @param {number} maxC
 * @returns {number}
 */
export function quotaFor(maxC) {
  for (const tier of getParams().scoring.quotaTiers) {
    if (maxC >= tier.minC) return tier.quota
  }
  return 1
}

/**
 * 紧急度提示（供 trace；不参与排序）
 * 说明：ctx 只允许来自**查询侧**的时间表达，不得读记忆新近度（§4.3）。
 */
export function queryTimeCue(query) {
  if (!query || typeof query !== 'string') return 0
  return /(昨天|今天|前天|上周|上个月|去年|\d{4}年|\d+月\d+日)/.test(query) ? 0.3 : 0
}
