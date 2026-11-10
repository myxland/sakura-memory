/**
 * 参数体系（重写版·第三稿）—— **运行期权威**
 *
 * 结构：`values.js`（唯一字面量与结构化默认值）→ 本文件（可 get/set/回滚/版本）
 * `constants.js` 只是冻结视图与纯函数，**不得**用它拿"当前生效值"。
 *
 * 上一版被审核指出的两个真错，这里从结构上堵住：
 *   ① `Infinity` 不能 JSON 往返 → 用 `toWire/fromWire` 哨兵，落库前必转换
 *   ② `assertShape` 对嵌套对象失效 → 递归深校验（缺字段/多字段/类型漂移/Null 全拒）
 */
import * as V from './values.js'
import { toWire, fromWire } from './constants.js'

/** §11 十六个键的默认值（由 values.js 组装，不重复写字面量） */
export const PARAM_DEFAULTS = {
  'dlcm.budget': {
    constitution: V.BUDGET.constitution, anchor: V.BUDGET.anchor, stateCard: V.BUDGET.stateCard,
    memory: V.BUDGET.memory, task: V.BUDGET.task, overview: V.BUDGET.overview, prefs: V.BUDGET.prefs,
    total: V.BUDGET_TOTAL,
  },
  'dlcm.toolSchema': { max: V.BUDGET.toolSchema, grandTotal: V.BUDGET_GRAND_TOTAL },

  'memory.retrieval': {
    topK: V.ADMIT.topK, minRel: V.ADMIT.minRel, absFloor: V.ADMIT.absFloor, finalMin: V.ADMIT.finalMin,
    mmrLambda: V.ADMIT.mmrLambda, graphHops: V.ADMIT.graphHops, rrfK: V.RECALL.rrfK,
  },
  'memory.scoring.weights': { ...V.SCORING_WEIGHTS, algorithmVersion: V.ALGORITHM_VERSION },
  'memory.scoring.channelWeights': { ...V.CHANNEL_WEIGHTS },
  // §11 该行只登记 threshold / dailyQuota（软）+ 「超 2× 告警」，不含 salMin/salMax
  'memory.gate': { threshold: V.GATE.threshold, dailyQuota: V.GATE.dailyQuota, quotaSoft: true, alertRatio: V.GATE.alertRatio },

  'memory.decay': {
    alpha: V.DECAY.alpha, reviewDiscount: V.DECAY.reviewDiscount, rFloor: V.DECAY.rFloor,
    normalThreshold: V.RECALL.normalThreshold, fuzzyThreshold: V.RECALL.fuzzyThreshold, userAccessExtends: false,
  },
  'memory.lifecycle': {
    dormantAfterDays: V.LIFECYCLE.activeToDormantDays,
    archiveAfterDays: V.LIFECYCLE.dormantToArchivedDays,
    restoreMaxItems: V.LIFECYCLE.restoreMaxPerCall,
  },
  'memory.fuzzy': { maxItems: V.RECALL.fuzzyMaxItems, maxChars: V.RECALL.fuzzyMaxChars, enabled: true },
  'memory.half_life': { ...V.HALF_LIFE_DAYS },

  personality: { dims: '19', defaults: { ...V.TRAIT_DEFAULTS } },
  emotion: {
    beta: V.EMOTION.beta, deltaSMax: V.EMOTION.deltaSMax,
    hysteresisFactor: V.EMOTION.hysteresisFactor, breakThrough: V.EMOTION.breakThrough,
    baseline: { ...V.EMOTION.baseline },
  },
  'learning.threshold': { ...V.LEARNING },

  'evaluation.common': { ...V.EVAL.common },
  'evaluation.experiment_a': { ...V.EVAL.experiment_a },
  'evaluation.experiment_b': { ...V.EVAL.experiment_b },
}

/** 消费者台账：参数键 → 目标批次（最终验收必须全部有真实读者） */
export const PENDING_CONSUMERS = {
  'dlcm.budget': [5], 'dlcm.toolSchema': [5, 6],
  // 批 1 已真实读取的（decay.js 的 decayFactor/reinforceMemory/lifecycleState/passesGate 全部 getParam）
  'memory.retrieval': [1, 3], 'memory.scoring.weights': [2], 'memory.scoring.channelWeights': [3],
  'memory.gate': [1], 'memory.decay': [1], 'memory.lifecycle': [1], 'memory.fuzzy': [2], 'memory.half_life': [1],
  personality: [4], emotion: [4], 'learning.threshold': [4],
  'evaluation.common': [7], 'evaluation.experiment_a': [7], 'evaluation.experiment_b': [7],
}

const clone = (v) => {
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map(clone)
  const out = {}
  for (const [k, x] of Object.entries(v)) out[k] = clone(x)
  return out
}

/**
 * 第七轮 N5：默认值表必须**自冻结**。
 * 否则外部拿到 PARAM_DEFAULTS 的引用改一个值，resetParams() 会把脏值当默认值恢复。
 */
function deepFreezeAll(obj) {
  if (obj === null || typeof obj !== 'object') return obj
  for (const v of Object.values(obj)) deepFreezeAll(v)
  return Object.freeze(obj)
}
export const FROZEN_DEFAULTS = deepFreezeAll(clone(PARAM_DEFAULTS))

const state = { values: clone(FROZEN_DEFAULTS), configVersion: 0 }
const history = []

/**
 * 递归形状校验：键集相同、类型相同、**Null 一律拒绝**（上一版 null 被放行，
 * 导致 Infinity→null 之后能悄悄写进参数）。
 */

/** §5.6.2 取值域：比例/系数类参数必须在 [0,1]（含端点） */
export const PARAM_RANGES = Object.freeze({
  'memory.retrieval.minRel': [0, 1],
  'memory.retrieval.absFloor': [0, 1],
  'memory.retrieval.finalMin': [0, 1],
  'memory.retrieval.mmrLambda': [0, 1],
  'memory.retrieval.topK': [1, 100],
  // 键名必须与 §11 `memory.scoring.weights` 的对象形状逐字一致（rel / retention_factor / I / moodFit / timeFit）。
  // 上一版写成 rel_norm / mood_congruence / time_fit —— 那是**公式里的量名**，不是键名，
  // 于是 assertRange 对这些权重从未生效（范围校验空转）。
  'memory.scoring.weights.rel': [0, 1],
  'memory.scoring.weights.retention_factor': [0, 1],
  'memory.scoring.weights.I': [0, 1],
  'memory.scoring.weights.moodFit': [0, 1],
  'memory.scoring.weights.timeFit': [0, 1],
  'memory.scoring.channelWeights.L': [0, 100],
  'memory.scoring.channelWeights.V': [0, 100],
  'memory.scoring.channelWeights.G': [0, 100],
  'memory.scoring.channelWeights.T': [0, 100],
  'memory.scoring.channelWeights.A': [0, 100],
  'memory.scoring.channelWeights.P': [0, 100],
  'memory.decay.alpha': [0, 1],
  'memory.decay.reviewDiscount': [0, 1],
  'memory.decay.rFloor': [0, 1],
  'memory.decay.normalThreshold': [0, 1],
  'memory.decay.fuzzyThreshold': [0, 1],
  'emotion.beta': [0, 10],
  'emotion.hysteresisFactor': [1, 5],
  'emotion.breakThrough': [0, 1],
  'memory.gate.threshold': [0, 1],
  'memory.gate.dailyQuota': [0, 10000],
  'memory.fuzzy.maxItems': [0, 100],
  'memory.fuzzy.maxChars': [0, 10000],
  'memory.lifecycle.restoreMaxItems': [1, 3],
  'learning.threshold.confidenceMin': [0, 1],
})

/** 按域校验单个参数值（§11 形状与范围） */
export function assertRange(key, value) {
  // 允许整体传对象：凡以 key. 开头的登记项都要按各自域校验
  const scopes = Object.keys(PARAM_RANGES).filter((k) => k === key || k.startsWith(key + '.'))
  if (!scopes.length) return true
  const readPath = (obj, fullKey) => {
    let cur = obj
    for (const part of fullKey.split('.').slice(1)) {
      if (cur === null || typeof cur !== 'object' || !(part in cur)) return undefined
      cur = cur[part]
    }
    return cur
  }
  for (const fullKey of scopes) {
    const v = readPath(value, fullKey)
    if (v === undefined) {
      // 也可能是直接传单个字段的对象
      const leaf = fullKey.split('.').pop()
      if (value && typeof value === 'object' && leaf in value) {
        const vv = value[leaf]
        const [lo, hi] = PARAM_RANGES[fullKey]
        if (Number.isFinite(Number(vv)) && (Number(vv) < lo || Number(vv) > hi)) {
          throw new Error(`${fullKey} 超出取值范围 [${lo}, ${hi}]：${vv}`)
        }
      }
      continue
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    const [lo, hi] = PARAM_RANGES[fullKey]
    if (v < lo || v > hi) throw new Error(`${fullKey} 超出取值范围 [${lo}, ${hi}]：${v}`)
  }
  return true
}


/** §11 计数类参数：必须是整数（参与名额守恒，不允许 4.9999） */
export const PARAM_INTS = Object.freeze(new Set([
  'memory.retrieval.topK', 'memory.retrieval.rrfK', 'memory.retrieval.graphHops',
  'memory.retrieval.mergeTopN', 'memory.gate.dailyQuota', 'memory.fuzzy.maxItems',
  'memory.fuzzy.maxChars', 'memory.lifecycle.dormantAfterDays', 'memory.lifecycle.archiveAfterDays',
  'memory.lifecycle.restoreMaxItems', 'memory.consolidation.microLimit',
  'memory.consolidation.replayLimit', 'memory.consolidation.schemaLimit',
]))

/** 半衰期：∞ 合法，>0 才合法（§4.2 H ≤ 0 会让衰减变成增强） */
export const PARAM_POSITIVE = Object.freeze(new Set([
  'memory.half_life.episodic', 'memory.half_life.semantic', 'memory.half_life.social',
  'memory.half_life.procedural', 'memory.half_life.affective',
]))

export function assertIntegers(key, value) {
  const scopes = [...PARAM_INTS].filter((k) => k === key || k.startsWith(key + '.'))
  if (!scopes.length) return true
  const read = (obj, full) => {
    const leaf = full.split('.').pop()
    if (obj && typeof obj === 'object' && leaf in obj) return obj[leaf]
    let cur = obj
    for (const part of full.split('.').slice(1)) {
      if (cur === null || typeof cur !== 'object' || !(part in cur)) return undefined
      cur = cur[part]
    }
    return cur
  }
  for (const full of scopes) {
    const v = read(value, full)
    if (v === undefined || v === null) continue
    if (!Number.isInteger(Number(v))) throw new Error(`${full} 必须是整数：${v}`)
  }
  return true
}

export function assertPositive(key, value) {
  const scopes = [...PARAM_POSITIVE].filter((k) => k === key || k.startsWith(key + '.'))
  if (!scopes.length) return true
  for (const full of scopes) {
    const leaf = full.split('.').pop()
    const v = (value && typeof value === 'object') ? value[leaf] : undefined
    if (v === undefined) continue
    const n = Number(v)
    if (!Number.isFinite(n) && n !== Infinity) throw new Error(`${full} 必须是有限数或 ∞：${v}`)
    if (n !== Infinity && n <= 0) throw new Error(`${full} 必须 > 0（否则衰减变成增强）：${v}`)
  }
  return true
}

/** 跨字段约束（§5.6.3 三档区间不得重叠） */
export function assertCrossField(key, value) {
  if (key !== 'memory.decay' || !value || typeof value !== 'object') return true
  const nt = Number(value.normalThreshold)
  const ft = Number(value.fuzzyThreshold)
  // §5.6.3：≥normalThreshold 正常；fuzzyThreshold 以下为模糊 → 必须 normal > fuzzy
  if (Number.isFinite(nt) && Number.isFinite(ft) && nt <= ft) {
    throw new Error(`三档区间重叠：normalThreshold(${nt}) 必须 > fuzzyThreshold(${ft})`)
  }
  return true
}

export function assertShape(key, value, def = PARAM_DEFAULTS[key], path = key) {
  if (def === undefined) throw new Error(`参数 ${key} 未登记`)
  if (def === null) {
    if (value !== null) throw new Error(`${path} 应为 null`)
    return true
  }
  if (typeof def !== 'object') {
    if (value === null || value === undefined) throw new Error(`${path} 不得为 null/undefined`)
    if (typeof value !== typeof def) throw new Error(`${path} 类型应为 ${typeof def}，收到 ${typeof value}`)
    // ∞ 是合法值（identity/prospective 的半衰期），但不能是 NaN
    if (typeof def === 'number' && Number.isNaN(value)) throw new Error(`${path} 不得为 NaN`)
    return true
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} 应为对象`)
  }
  const defKeys = Object.keys(def).sort()
  const valKeys = Object.keys(value).sort()
  const missing = defKeys.filter((k) => !valKeys.includes(k))
  const extra = valKeys.filter((k) => !defKeys.includes(k))
  if (missing.length) throw new Error(`${path} 缺少字段：${missing.join(',')}`)
  if (extra.length) throw new Error(`${path} 出现未登记字段：${extra.join(',')}`)
  for (const k of defKeys) assertShape(key, value[k], def[k], `${path}.${k}`)
  return true
}

export function getParam(key) {
  if (!Object.hasOwn(state.values, key)) throw new Error(`未登记的参数键：${key}`)
  return clone(state.values[key])
}
export function getAllParams() { return clone(state.values) }

export function setParam(key, value, { by = 'system', reason = null } = {}) {
  if (!Object.hasOwn(state.values, key)) throw new Error(`未登记的参数键：${key}`)
  assertShape(key, value)
  assertRange(key, value)
  assertIntegers(key, value)
  assertPositive(key, value)
  assertCrossField(key, value)
  const before = clone(state.values[key])
  state.values[key] = clone(value)
  state.configVersion += 1
  history.push({ key, before, after: clone(value), by, reason, at: new Date().toISOString(), version: state.configVersion })
  return { key, before, after: clone(value), configVersion: state.configVersion }
}

export function rollbackParam(key, { toVersion = null } = {}) {
  if (!Object.hasOwn(state.values, key)) throw new Error(`未登记的参数键：${key}`)
  const rows = history.filter((h) => h.key === key)
  if (!rows.length) throw new Error(`参数 ${key} 没有历史版本`)
  const target = toVersion == null ? rows[rows.length - 1] : rows.find((h) => h.version === toVersion)
  if (!target) throw new Error(`参数 ${key} 找不到版本 ${toVersion}`)
  const beforeRollback = clone(state.values[key])
  state.values[key] = clone(target.before)
  state.configVersion += 1
  history.push({
    key, before: beforeRollback, after: clone(state.values[key]),
    by: 'rollback', reason: 'rollback', at: new Date().toISOString(), version: state.configVersion,
  })
  return { key, value: clone(state.values[key]), configVersion: state.configVersion }
}

export function paramHistory(key = null) {
  return clone(key ? history.filter((h) => h.key === key) : history)
}
export function configVersion() { return state.configVersion }

/** §11：参数落库必须可 JSON 往返（Infinity 用哨兵） */
export function dumpForStorage() {
  return JSON.stringify({ configVersion: state.configVersion, values: toWire(state.values) })
}
export function loadFromStorage(json) {
  const parsed = JSON.parse(json)
  const values = fromWire(parsed.values)
  // 第三轮审核 N4：上一版对未登记键"悄悄合并"，等于开了一个后门。
  const unknown = Object.keys(values).filter((k) => !Object.hasOwn(state.values, k))
  if (unknown.length) throw new Error(`落库数据含未登记的参数键：${unknown.join(',')}`)
  for (const [k, v] of Object.entries(values)) assertShape(k, v)
  for (const [k, v] of Object.entries(values)) assertRange(k, v)
  state.values = { ...clone(FROZEN_DEFAULTS), ...values }
  state.configVersion = Number(parsed.configVersion || 0)
  return state.configVersion
}

export function resetParams() {
  state.values = clone(FROZEN_DEFAULTS)
  state.configVersion += 1
  history.length = 0
}

export function assertRegistryConsistent() {
  const a = Object.keys(PARAM_DEFAULTS).sort()
  const b = Object.keys(PENDING_CONSUMERS).sort()
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`参数注册表与消费者台账不一致：${a.join(',')} vs ${b.join(',')}`)
  }
  return true
}

/**
 * 与 constants 的"单一真源"校验：两边的值必须**由构造保证相等**。
 * 不允许出现"改一处忘另一处"。
 */
export function assertSingleSource() {
  const diffs = []
  const eq = (label, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`${label}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`) }
  const budget = getParam('dlcm.budget')
  eq('budget.constitution', budget.constitution, V.BUDGET.constitution)
  eq('budget.anchor', budget.anchor, V.BUDGET.anchor)
  eq('budget.prefs', budget.prefs, V.BUDGET.prefs)
  eq('budget.stateCard', budget.stateCard, V.BUDGET.stateCard)
  eq('budget.memory', budget.memory, V.BUDGET.memory)
  eq('budget.task', budget.task, V.BUDGET.task)
  eq('budget.overview', budget.overview, V.BUDGET.overview)
  eq('budget.total', budget.total, V.BUDGET_TOTAL)
  eq('half_life', getParam('memory.half_life'), V.HALF_LIFE_DAYS)
  eq('retrieval.rrfK', getParam('memory.retrieval').rrfK, V.RECALL.rrfK)
  eq('decay.alpha', getParam('memory.decay').alpha, V.DECAY.alpha)
  eq('lifecycle', getParam('memory.lifecycle').dormantAfterDays, V.LIFECYCLE.activeToDormantDays)
  eq('fuzzy', getParam('memory.fuzzy').maxChars, V.RECALL.fuzzyMaxChars)
  eq('weights', getParam('memory.scoring.weights').rel, V.SCORING_WEIGHTS.rel)
  eq('channels', getParam('memory.scoring.channelWeights'), V.CHANNEL_WEIGHTS)
  eq('gate', getParam('memory.gate').threshold, V.GATE.threshold)
  eq('emotion.beta', getParam('emotion').beta, V.EMOTION.beta)
  eq('learning', getParam('learning.threshold'), V.LEARNING)
  eq('eval.common', getParam('evaluation.common'), V.EVAL.common)
  eq('personality.defaults', getParam('personality').defaults, V.TRAIT_DEFAULTS)
  return diffs
}
