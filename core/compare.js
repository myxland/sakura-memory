/**
 * 时间窗口比较器（切片 C / C-IMPLEMENT-01）
 *
 * 契约来源：C-DESIGN-01…05，最终以 v4.1（docs/切片C设计-compareWindows-v4.1-补丁.md）为准。
 *
 * 实现注释（人类 2026-11-12 审查补充，硬约束）：
 *   1. windowsComparable 始终为布尔值
 *   2. notComparableReasons 始终为数组
 *   3. notComparableReason === (notComparableReasons[0] ?? null)
 *   4. 不可比时 pairs 必须为空数组；可比时必须生成完整笛卡尔积
 *
 * 能力边界（本轮不含）：
 *   · G-C1：候选级 provenance / dstFold 未实现 → dstFold 恒为 'unavailable'
 *   · G-C2：parseWindow 不返回 referenceNowMs → referenceTimeDifferent 恒为 'unavailable'
 *   · 不得从绝对时间反推上述两项
 */

/** 工程边界（Q7 暂定批准，未做性能验收） */
export const MAX_CANDIDATES_PER_SIDE = 32
export const MAX_PAIRS = 1024

/** 精度序（Q4：month 纳入序，但当前解析器不产出） */
export const PRECISION_COARSENESS = Object.freeze({ minute: 1, hour: 2, date: 3, month: 4 })
export const SUPPORTED_PRECISION = Object.freeze(['minute', 'hour', 'date', 'month'])

/** 不可比原因码（v4.1 §1.2，数组顺序即优先级） */
export const NOT_COMPARABLE_REASONS = Object.freeze([
  'inconsistent_input',
  'interval_not_constructible',
  'invalid_interval',
  'candidate_count_exceeds_limit',
  'candidate_product_exceeds_limit',
  'timezone_missing',
  'timezone_invalid',
  'calendar_rule_mismatch',
  'precision_unavailable',
  'unsupported_precision',
])

const RELATIONS = Object.freeze(['equal', 'contains', 'contained_by', 'overlap', 'adjacent', 'disjoint'])

// ── 输入可用性判定（白名单；未知状态一律拒绝）

function timezoneStatusOf(side) {
  const tz = side?.timezone
  if (tz == null) return 'timezone_missing'
  if (tz.status === 'ok' && typeof tz.value === 'string' && tz.value !== '') return null
  if (tz.status === 'missing') return 'timezone_missing'
  // 'invalid' 及**任何 I0 契约之外的未知状态**一律按无效处理（白名单，不黑名单）
  return 'timezone_invalid'
}

function calendarRuleUsable(cr) {
  return cr != null
    && (cr.status === 'ok' || cr.status === 'missing')
    && cr.value === 'gregorian'
}

function validCandidates(c) {
  return Array.isArray(c) && c.length > 0 && c.every((x) => x != null
    && Number.isSafeInteger(x.startMs) && Number.isSafeInteger(x.endMs)
    && x.startMs < x.endMs)
}

// ── 单对关系（半开区间 [start, end)）

function relationOf(a, b) {
  if (a.startMs === b.startMs && a.endMs === b.endMs) return 'equal'
  if (a.startMs <= b.startMs && a.endMs >= b.endMs) return 'contains'
  if (b.startMs <= a.startMs && b.endMs >= a.endMs) return 'contained_by'
  if (a.startMs < b.endMs && b.startMs < a.endMs) return 'overlap'
  if (a.endMs === b.startMs || b.endMs === a.startMs) return 'adjacent'
  return 'disjoint'
}

const overlapMsOf = (a, b) => Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs))

// ── 五维（v4.1 §收口2 / v3 §4.2）

const DIM = Object.freeze({
  hasIntersection: (a, b) => a.startMs < b.endMs && b.startMs < a.endMs,
  leftContainsRight: (a, b) => a.startMs <= b.startMs && a.endMs >= b.endMs,
  rightContainsLeft: (a, b) => b.startMs <= a.startMs && b.endMs >= a.endMs,
  exactlyEqual: (a, b) => a.startMs === b.startMs && a.endMs === b.endMs,
  touchesAtEndpoint: (a, b) => a.endMs === b.startMs || b.endMs === a.startMs,
})

/** 统一聚合：全 true → always_true；全 false → always_false；混合 → candidate_dependent；无对 → unavailable */
function aggregate(values) {
  if (!values.length) return 'unavailable'
  if (values.every(Boolean)) return 'always_true'
  if (values.every((v) => !v)) return 'always_false'
  return 'candidate_dependent'
}

/** intersectionStatus 必须是 dimensions.hasIntersection 的**直接映射**（I10） */
const INTERSECTION_MAP = Object.freeze({
  always_true: 'always_non_empty',
  always_false: 'always_empty',
  candidate_dependent: 'candidate_dependent',
  unavailable: 'unavailable',
})

// ── dstFold：只读候选级诊断，缺失即 unavailable（不得推断）

function dstFoldOf(candidates) {
  const flags = candidates
    .map((c) => c?.provenance?.dstFold)
    .filter((v) => v === true || v === false)
  if (!flags.length) return 'unavailable'
  return flags.some((v) => v === true) ? true : false
}

// ── 主函数

export function compareWindows(left, right) {
  const reasons = []
  const L = left ?? {}
  const R = right ?? {}

  // 1) 输入一致性（v4.1 §1.3 五行表）
  for (const side of [L, R]) {
    const ic = side.interval_constructible
    const cands = side.candidates
    if (ic !== true && ic !== false) { reasons.push('inconsistent_input'); continue }
    const isArr = Array.isArray(cands)
    if (ic === true && (!isArr || cands.length === 0)) { reasons.push('inconsistent_input'); continue }
    if (ic === false && isArr && cands.length > 0) { reasons.push('inconsistent_input'); continue }
    if (ic === false) reasons.push('interval_not_constructible')
    else if (!validCandidates(cands)) reasons.push('invalid_interval')
  }

  // 2) 候选规模（超限即拒绝，绝不产生部分 pairs）
  const lc = Array.isArray(L.candidates) ? L.candidates.length : 0
  const rc = Array.isArray(R.candidates) ? R.candidates.length : 0
  if (lc > MAX_CANDIDATES_PER_SIDE || rc > MAX_CANDIDATES_PER_SIDE) reasons.push('candidate_count_exceeds_limit')
  if (lc > 0 && rc > 0 && lc * rc > MAX_PAIRS) reasons.push('candidate_product_exceeds_limit')

  // 3) 时区 / 历法 / 精度
  for (const side of [L, R]) {
    const tzs = timezoneStatusOf(side)
    if (tzs) reasons.push(tzs)
    if (!calendarRuleUsable(side.calendarRule)) reasons.push('calendar_rule_mismatch')
    const p = side.precision
    if (p == null || typeof p.aggregate !== 'string') reasons.push('precision_unavailable')
    else if (!SUPPORTED_PRECISION.includes(p.aggregate)) reasons.push('unsupported_precision')
  }

  // 去重并按 v4.1 优先级排序
  const uniqReasons = [...new Set(reasons)]
    .sort((a, b) => NOT_COMPARABLE_REASONS.indexOf(a) - NOT_COMPARABLE_REASONS.indexOf(b))

  const windowsComparable = uniqReasons.length === 0

  // 公共回显（无论可比与否都给出，便于诊断）
  const precisionOut = {
    left: L.precision ?? null,
    right: R.precision ?? null,
    different: (L.precision?.aggregate ?? null) !== (R.precision?.aggregate ?? null),
  }
  const crossTimezone = (L.timezone?.value ?? null) !== (R.timezone?.value ?? null)
  const precisionMismatch = precisionOut.different
  const coarseAggregate = (() => {
    const a = L.precision?.aggregate
    const b = R.precision?.aggregate
    if (!a || !b) return null
    return (PRECISION_COARSENESS[a] ?? 0) >= (PRECISION_COARSENESS[b] ?? 0) ? a : b
  })()

  const referenceTimeDifferent = (() => {
    const a = L.referenceNowMs
    const b = R.referenceNowMs
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 'unavailable'   // G-C2
    return a === b ? false : true
  })()

  const base = {
    windowsComparable,
    notComparableReasons: uniqReasons,
    notComparableReason: uniqReasons[0] ?? null,
    setRelation: 'insufficient',
    relation: null,
    directionVarying: false,
    relationCounts: Object.fromEntries(RELATIONS.map((r) => [r, 0])),
    dimensions: {
      hasIntersection: 'unavailable',
      leftContainsRight: 'unavailable',
      rightContainsLeft: 'unavailable',
      exactlyEqual: 'unavailable',
      touchesAtEndpoint: 'unavailable',
    },
    intersectionStatus: 'unavailable',   // I10：必须由 dimensions.hasIntersection 映射
    precision: precisionOut,
    referenceTimeDifferent,              // G-C2：未实现 → 'unavailable'
    dstFold: 'unavailable',              // G-C1：未实现 → 'unavailable'
    pairs: [],
    flags: { crossTimezone, precisionMismatch, coarsePrecision: coarseAggregate },
  }

  if (!windowsComparable) return base   // I11：不可比 ⇒ pairs 为空数组

  // 4) 全量笛卡尔积（I1：不漏组合；I9：带索引）
  const pairs = []
  L.candidates.forEach((a, i) => {
    R.candidates.forEach((b, j) => {
      pairs.push({
        leftIndex: i,
        rightIndex: j,
        relation: relationOf(a, b),
        overlapMs: overlapMsOf(a, b),
        left: { startMs: a.startMs, endMs: a.endMs },
        right: { startMs: b.startMs, endMs: b.endMs },
      })
    })
  })

  const relationCounts = Object.fromEntries(RELATIONS.map((r) => [r, 0]))
  for (const p of pairs) relationCounts[p.relation] += 1

  const dimensions = Object.fromEntries(
    Object.entries(DIM).map(([k, fn]) => [k, aggregate(pairs.map((p) => fn(p.left, p.right)))]),
  )
  const intersectionStatus = INTERSECTION_MAP[dimensions.hasIntersection]

  const directionVarying = dimensions.leftContainsRight === 'candidate_dependent'
    || dimensions.rightContainsLeft === 'candidate_dependent'

  // 5) 集合级标签（非权威；v4.1 §2.2 完备且互斥）
  let setRelation
  let relation = null
  const uniformHit = RELATIONS.find((r) => relationCounts[r] === pairs.length)
  if (uniformHit) { setRelation = 'uniform'; relation = uniformHit }
  else if (intersectionStatus === 'candidate_dependent') setRelation = 'conflicting'
  else setRelation = 'consistent'

  return {
    ...base,
    setRelation,
    relation,
    directionVarying,
    relationCounts,
    dimensions,
    intersectionStatus,
    dstFold: dstFoldOf(L.candidates) === 'unavailable' || dstFoldOf(R.candidates) === 'unavailable'
      ? 'unavailable'
      : (dstFoldOf(L.candidates) === true || dstFoldOf(R.candidates) === true),
    pairs,
  }
}
