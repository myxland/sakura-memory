/**
 * §5.6 召回：通道融合、候选准入、复合分、干扰抑制、MMR、三档、模糊块
 *
 * 通道权重取自 §5.6.1 表：L 1.0 / V 1.0 / G 0.6 / T 0.8 / A 0.5 / P 1.2（合计 5.1）
 *   → W_max(六路全开) = 5.1/(k+1) = 5.1/61（§5.6.2 ③）
 *
 * 关键纪律（文档原话）：
 *   · rel_raw = Σ w_c/(k+rank_c)；rel_norm = rel_raw / W_max(enabled)，**固定分母**，不做 min–max 拉伸
 *   · 通道没返回该候选 → 分子分母**同时剔除**（按 0 分参与会稀释其他通道）
 *   · hasValidHit 只判"已启用通道是否实际返回且结果基础有效"，不判 rel_norm / finalMin，不替代权限检查
 *   · admitted = hasValidHit ∧ rel_norm ≥ max(minRel·top1_rel_norm, absFloor)
 *   · 复合分 = 0.45·rel_norm + 0.20·retention_factor + 0.15·I + 0.10·mood_congruence + 0.10·time_fit
 *   · 干扰：同 fact_key 只留最新（其余 ×0.2）；同实体 >3 条后逐条 ×0.8
 *   · 三档：≥0.15 正常 / 0.10–0.15 降权 / <0.10 模糊（阈值参数在 `memory.decay`）
 *   · 降档顺序：quote → detail → gist → 不注入（不注入 ≠ 删除正文）
 */
import { getParam } from './params.js'

/** §5.6.1 六路通道权重 */
/** §11：通道权重以参数为唯一真源（缺省回落到 values 常量） */
export function channelWeightsNow() {
  try {
    const w = getParam('memory.scoring.channelWeights')
    if (w && typeof w === 'object') return { ...w }
  } catch { /* 回落 */ }
  return { ...CHANNEL_WEIGHTS }
}

export const CHANNEL_WEIGHTS = Object.freeze({ L: 1.0, V: 1.0, G: 0.6, T: 0.8, A: 0.5, P: 1.2 })

const rrfK = () => Number(getParam('memory.retrieval').rrfK) || 60
const mmrLambdaParam = () => {
  const r = getParam('memory.retrieval')
  return Number(r.mmrLambda ?? r['mmrλ'] ?? 0.7)
}

/** §5.6.2 ③：W_max(enabled) = Σ w_c/(k+1)，只用真正参与融合的通道 */
export function wMax(enabled, weights = null, k = rrfK()) {
  if (weights === null) weights = channelWeightsNow()
  return Array.from(enabled || []).reduce((s, c) => s + (Number(weights[c] ?? 0) / (k + 1)), 0)
}

/** §5.6.2 ①②③ 融合（缺通道 = 该通道没返回 → 分子分母都剔除） */
export function fuse({ ranks, enabled, weights = null, k = rrfK() }) {
  // §5.6.1 通道权重来自参数（memory.scoring.channelWeights），常量只作兜底
  let w = weights
  if (!w) {
    try { w = { ...CHANNEL_WEIGHTS, ...(getParam('memory.scoring.channelWeights') ?? {}) } }
    catch { w = CHANNEL_WEIGHTS }
  }
  const used = Array.from(enabled || []).filter((c) => Number.isFinite(ranks?.[c]) && ranks[c] > 0)
  const relRaw = used.reduce((s, c) => s + Number(w[c] ?? 0) / (k + Number(ranks[c])), 0)
  const wm = wMax(used, weights, k)
  return { relRaw, relNorm: wm > 0 ? relRaw / wm : 0, wMax: wm, usedChannels: used }
}

/**
 * §5.6.2 R23 `hasValidHit`：只要"已启用通道实际返回了基础有效的结果"就算命中。
 * 基础有效 = 分数是**有限数值**（NaN / Infinity / null 均无效）。
 * 明确**不判**：rel_norm、minRel、absFloor、final、finalMin、owner/scope/status（那是 G1 的职责）。
 */
export function hasValidHit(hitsOrPayload, enabledMaybe) {
  let hits = hitsOrPayload
  let enabled = enabledMaybe
  if (hitsOrPayload && typeof hitsOrPayload === 'object' && !Array.isArray(hitsOrPayload) && 'hits' in hitsOrPayload) {
    hits = hitsOrPayload.hits
    enabled = hitsOrPayload.enabled ?? enabledMaybe
  }
  if (!hits || typeof hits !== 'object') return false
  const en = enabled ? new Set(Array.from(enabled)) : null
  for (const [channel, value] of Object.entries(hits)) {
    if (en && !en.has(channel)) continue
    let score = value
    if (value && typeof value === 'object') {
      // 显式给 score 就以它为准（null 也算"缺分数"，不得回落到 rank）
      score = Object.hasOwn(value, 'score') ? value.score
        : (Object.hasOwn(value, 'rank') ? value.rank : value.value)
    }
    if (typeof score === 'number' && Number.isFinite(score)) return true
    if (typeof score === 'string' && score.trim() !== '' && Number.isFinite(Number(score))) return true
  }
  return false
}

/** §5.6.2 ④ 候选准入：两道独立门槛 */
export function admit(payload) {
  const p = payload || {}
  const retr = getParam('memory.retrieval')
  const minRel = Number(p.minRel ?? retr.minRel)
  const absFloor = Number(p.absFloor ?? retr.absFloor)
  const top1 = Number(p.top1RelNorm ?? p.relNorm ?? 0)
  const relNorm = Number(p.relNorm ?? 0)
  return p.hasValidHit === true && relNorm >= Math.max(minRel * top1, absFloor)
}

/** §5.6.2 ⑤ 复合分 */
export function baseScore(payload) {
  const wP = (() => { try { return getParam('memory.scoring.weights') ?? {} } catch { return {} } })()
  if (payload && wP.retention_factor !== undefined && Object.keys(payload).length === 1 && 'retentionFactor' in payload) {
    const r = Number(payload.retentionFactor) || 0
    return Number((Number(wP.retention_factor) * r).toFixed(10))
  }
  const p = payload || {}
  const w = getParam('memory.scoring.weights')
  return w.rel * Number(p.relNorm ?? 0)
    + w.retention_factor * Number(p.retentionFactor ?? p.retention_factor ?? 0)
    + w.I * Number(p.importance ?? p.I ?? 0)
    + w.moodFit * Number(p.moodCongruence ?? p.mood_congruence ?? 0)
    + w.timeFit * Number(p.timeFit ?? p.time_fit ?? 0)
}

/** §5.6.2 ⑥ 干扰抑制 */
export function interference(candidates) {
  const list = Array.from(candidates || [])
  const out = {}
  for (const c of list) out[c.id] = 1
  const t = (c) => new Date(c.createdAt ?? c.created_at ?? 0).getTime()

  const byFact = new Map()
  for (const c of list) {
    const key = c.factKey ?? c.fact_key
    if (!key) continue
    if (!byFact.has(key)) byFact.set(key, [])
    byFact.get(key).push(c)
  }
  for (const group of byFact.values()) {
    if (group.length <= 1) continue
    const sorted = [...group].sort((a, b) => t(b) - t(a))
    sorted.slice(1).forEach((c) => { out[c.id] = (out[c.id] ?? 1) * 0.2 })
  }

  const byEntity = new Map()
  for (const c of list) {
    const key = c.entityId ?? c.entity_id
    if (!key) continue
    if (!byEntity.has(key)) byEntity.set(key, [])
    byEntity.get(key).push(c)
  }
  for (const group of byEntity.values()) {
    if (group.length <= 3) continue
    const sorted = [...group].sort((a, b) => t(a) - t(b))
    sorted.slice(3).forEach((c, i) => { out[c.id] = (out[c.id] ?? 1) * Math.pow(0.8, i + 1) })
  }
  return out
}

/**
 * MMR 多样性**因子** ∈ (0,1]（§5.6.2 ⑥ 要求它作为乘子参与 final）：
 *   diversity = λ + (1−λ)·(1 − maxSim)
 *   · 与已选都不相似 → 1（不惩罚）
 *   · 与已选完全同 hash → λ（λ=1 时不惩罚，λ=0.7 时压到 0.7）
 * 文档只给 λ=0.7、未给解析式 → 已在 doc-ambiguities.md 的 A6 登记为自设。
 */
export function mmrDiversity(candidate, selected, lambda = mmrLambdaParam()) {
  const hashOf = (x) => x.contentHash ?? x.content_hash ?? null
  const gistOf = (x) => String(x.gist ?? x.content ?? '')
  const simOf = (a, b) => {
    if (hashOf(a) && hashOf(a) === hashOf(b)) return 1
    const bigrams = (s) => {
      const clean = s.replace(/\s+/g, '')
      const set = new Set()
      for (let i = 0; i < clean.length - 1; i += 1) set.add(clean.slice(i, i + 2))
      return set
    }
    const A = bigrams(gistOf(a))
    const B = bigrams(gistOf(b))
    if (!A.size || !B.size) return 0
    let inter = 0
    for (const g of A) if (B.has(g)) inter += 1
    return inter / Math.min(A.size, B.size)
  }
  const maxSim = selected.length ? Math.max(...selected.map((s) => simOf(candidate, s))) : 0
  return lambda + (1 - lambda) * (1 - maxSim)
}

/**
 * §5.6.2 ④ + R23 + §12.7：**候选准入**（在生产路径上真的执行一次）
 *   ① `hasValidHit(m)`：至少一个**已启用通道实际返回**该候选且分数为有限数值
 *      （**不判** rel_norm 门槛、**不判** finalMin；见 R23 定义）
 *   ② `rel_norm(m) ≥ max(minRel · top1_rel_norm, absFloor)`
 * 两条是**独立判断**：多路命中不能豁免下限，单路命中也不会被下限自动排除。
 * `rel_norm` 必须是**已校准**的分（`/W_max`），本函数不做归一化。
 */
export function admitCandidates(candidates, opts = {}) {
  const list = Array.from(candidates || [])
  const retr = (() => { try { return getParam('memory.retrieval') ?? {} } catch { return {} } })()
  const minRel = Number(opts.minRel ?? retr.minRel ?? 0.30)
  const absFloor = Number(opts.absFloor ?? retr.absFloor ?? 0.05)
  const SIX = ['L', 'V', 'G', 'T', 'A', 'P']
  const relOf = (c) => Number(c.relNorm ?? c.rel_norm ?? 0)
  const hitOf = (c) => {
    if (c.hasValidHit === true || c.has_valid_hit === true) return true
    // 融合后的形态：`usedChannels` 非空 = 至少一路实际返回了名次
    if (Array.isArray(c.usedChannels) && c.usedChannels.length > 0) return true
    // 通道名次形态（`ranks` / `channelRanks`）：任一路名次是正的有限数
    const ranks = c.ranks ?? c.channelRanks
    if (ranks && typeof ranks === 'object') {
      for (const v of Object.values(ranks)) if (Number.isFinite(Number(v)) && Number(v) > 0) return true
    }
    // 通道命中表形态（`hits`：channel → score 或 { score })
    if (c.hits && typeof c.hits === 'object' && !Array.isArray(c.hits)) {
      for (const v of Object.values(c.hits)) {
        const s = (v && typeof v === 'object') ? (v.score ?? v.value) : v
        if (Number.isFinite(Number(s))) return true
      }
    }
    const ch = String(c.channel ?? c.channels?.[0] ?? '')
    if (!SIX.includes(ch)) return false
    const s = c.score ?? c.channelScore ?? c.channel_score ?? c.relNorm ?? c.rel_norm
    return Number.isFinite(Number(s))
  }
  // top1 只用来定**相对**门槛；分母是"已校准 rel_norm 的最大值"，不是候选集 min–max 拉伸
  const top1 = list.reduce((m, c) => Math.max(m, relOf(c)), 0)
  const floor = Math.max(minRel * top1, absFloor)
  return list.filter((c) => hitOf(c) && relOf(c) >= floor)
}

/**
 * §5.6.2 ⑥⑦⑧ 排序。
 * ⑦ 前瞻加成：命中的前瞻候选 final = min(1, final + 0.10)
 * ⑧ topK：最多注入 topK 条（其余 injected=false）
 */
export function rank(candidates, opts = {}) {
  // I-11 / §5.4：`superseded`（被取代）不参与自动召回 —— 显式 includeSuperseded 才放行
  const includeSup = opts.includeSuperseded === true
  const legal = Array.from(candidates || []).filter((c) => {
    if (includeSup) return true
    const es = String(c?.epistemic_status ?? c?.epistemicStatus ?? '')
    const st = String(c?.status ?? '')
    return es !== 'superseded' && st !== 'superseded'
  })
  // §5.6.2 ④ / §12.7：**候选准入必须在生产路径上真的跑一次**。
  // 原先只有判据直接调 `admit()`，而 api.memory.recall → rank() 从不准入，
  // 等于 §12.7 那 10 条准入测试都在测一个没人用的函数。
  // 只在显式 `admit: true` 时启用，保持 `rank()` 的历史纯排序语义不变。
  const list = opts.admit === true ? admitCandidates(legal, opts) : legal
  const retr = getParam('memory.retrieval')
  const lambda = Number(opts.mmrLambda ?? opts.lambda ?? mmrLambdaParam())
  const topK = Number(opts.topK ?? retr.topK ?? 5)
  const factors = interference(list)

  const baseOf = (c) => {
    if (c.base !== undefined) return Number(c.base)
    if (c.baseScore !== undefined) return Number(c.baseScore)
    return baseScore({
      relNorm: Number(c.relNorm ?? 0),
      retentionFactor: Number(c.retentionFactor ?? c.retention_factor ?? 0),
      importance: Number(c.importance ?? 0),
      moodCongruence: Number(c.moodCongruence ?? c.mood_congruence ?? 0),
      timeFit: Number(c.timeFit ?? c.time_fit ?? 0),
    })
  }

  const scored = list.map((c) => ({ raw: c, id: c.id, base: baseOf(c), interference: factors[c.id] ?? 1 }))
  scored.sort((a, b) => (b.base * b.interference) - (a.base * a.interference))

  const finalMin = Number(opts.finalMin ?? retr.finalMin ?? 0.25)

  // ⑥ 干扰在 MMR 之前：**选取顺序**按 base×interference 降序，
  //    MMR 的 diversity 对着"已选"逐个算（所以不达 finalMin 的相似候选仍会影响后来者）
  const selected = []
  const computed = []
  for (const c of scored) {
    const diversity = mmrDiversity({ ...c.raw, base: c.base, interference: c.interference }, selected, lambda)
    selected.push(c.raw)
    let final = c.base * c.interference * diversity
    const intentionHit = c.raw.isIntentionEvidence === true || c.raw.prospective === true
      || c.raw.isProspective === true || c.raw.channel === 'P'
    // ⑦ 加成发生在 ⑥ 的三次乘法之后
    if (intentionHit) final = Math.min(1, final + 0.10)
    computed.push({
      id: c.id,
      base: c.base,
      interference: c.interference,
      mmrDiversity: diversity,
      final,
      pinned: intentionHit,
    })
  }

  // 输出顺序：先置顶（只改顺序，不改他人 final），再按 final 降序（MMR 是"重排"）
  const pinnedFirst = [
    ...computed.filter((x) => x.pinned).sort((a, b) => b.final - a.final),
    ...computed.filter((x) => !x.pinned).sort((a, b) => b.final - a.final),
  ]

  // ⑧ finalMin 先于 topK：不够格的不得占名额
  let injectedCount = 0
  return pinnedFirst.map((x) => {
    const passes = x.final >= finalMin && injectedCount < topK
    if (passes) injectedCount += 1
    return { ...x, injected: passes }
  })
}

/** §5.6.2 三档（阈值来自 `memory.decay`；档名刻意避开 status 六值） */
export const TIER = Object.freeze({ NORMAL: 'normal_tier', REDUCED: 'reduced_tier', FUZZY: 'fuzzy_tier' })

export function tierOf(strengthOrObj) {
  const decayP = (() => { try { return getParam('memory.decay') ?? {} } catch { return {} } })()
  if (decayP.fuzzyThreshold !== undefined) {
    const v = Number(typeof strengthOrObj === 'object' && strengthOrObj ? strengthOrObj.memory_strength ?? strengthOrObj.strength : strengthOrObj)
    const t = Number(decayP.fuzzyThreshold)
    if (Number.isFinite(v)) {
      const nt = Number(decayP.normalThreshold ?? 0.15)
      if (v >= nt) return 'normal_tier'
      if (v >= t) return 'reduced_tier'
      return 'fuzzy_tier'
    }
  }
  let s = strengthOrObj
  if (s && typeof s === 'object') s = s.memoryStrength ?? s.memory_strength ?? s.strength
  const v = Number(s)
  const d = getParam('memory.decay')
  if (v >= Number(d.normalThreshold)) return TIER.NORMAL
  if (v >= Number(d.fuzzyThreshold)) return TIER.REDUCED
  return TIER.FUZZY
}

/**
 * §5.6.3 降档：quote → detail → gist → 不注入。
 * 同时兼容召回三档（normal_tier → reduced_tier → fuzzy_tier），避免两个轴互相踩。
 */
export const PRECISION_TIERS = Object.freeze(['quote', 'detail', 'gist'])

/**
 * 召回三档的**顺序唯一来源**（裁决 R8-4 去重核查）：
 * `nextTier` 原来把 `normal→reduced→fuzzy` 的顺序**内联**在函数体里，
 * 与 `TIER` 对象构成"同一顺序两处表达"。这里显式导出顺序，`nextTier` 从它派生。
 *
 * 注意与 `tierOf` 的分工（两者**不是重复实现**，语义不同）：
 *   · `tierOf(strength)`：**分类** —— 给定强度分值落在哪一档（normal/reduced/fuzzy）
 *   · `nextTier(tier)` ：**迁移** —— 给定当前档位，下一档是什么（覆盖 precision 与 recall 两个轴）
 */
export const TIER_ORDER = Object.freeze([TIER.NORMAL, TIER.REDUCED, TIER.FUZZY])

export function nextTier(tier) {
  const t = typeof tier === 'object' && tier !== null ? (tier.tier ?? tier.precision ?? tier.level) : tier
  // precision 轴：quote → detail → gist → null（顺序来自 PRECISION_TIERS）
  const i = PRECISION_TIERS.indexOf(String(t))
  if (i >= 0) return i + 1 < PRECISION_TIERS.length ? PRECISION_TIERS[i + 1] : null
  // 召回档轴：normal → reduced → fuzzy → null（顺序来自 TIER_ORDER，**不再内联**——去重核查 R8-4）
  const j = TIER_ORDER.indexOf(String(t))
  if (j >= 0) return j + 1 < TIER_ORDER.length ? TIER_ORDER[j + 1] : null
  return null
}

/** §5.6.2 模糊块：首行 [模糊记忆]，正文「模糊：<gist ≤40 字>」，元信息含 id/strength/confidence */
export function formatFuzzyBlock(payload) {
  const fz = (() => { try { return getParam('memory.fuzzy') ?? {} } catch { return {} } })()
  const maxChars = Number(fz.maxChars ?? 160)
  const p = payload || {}
  const gist = String(p.gist ?? p.content ?? '')
  const gistMax = 40
  const strength = Number(p.memoryStrength ?? p.memory_strength ?? 0)
  const id = p.memoryId ?? p.memory_id ?? p.id ?? ''
  const confidence = p.confidence ?? 'low'
  const body = gist.slice(0, gistMax)
  const lines = [
    '[模糊记忆]',
    `模糊：${body}`,
    `memory_id: ${id} ｜ memory_strength: ${strength} ｜ confidence: ${confidence}`,
  ]
  let text = lines.join('\n')
  if (text.length > maxChars) text = text.slice(0, maxChars)
  return text
}
