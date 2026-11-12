#!/usr/bin/env node
/** 切片 C 专项验收：compareWindows（C-IMPLEMENT-01）· 覆盖 T1–T10 与 I1–I11 */
import { compareWindows } from '../core/compare.js'
import { parseWindow as PW } from '../core/timewindow.js'

// 原因码优先序按 **v4.1 设计文档** 写死（不 import 实现内部常量，避免"用实现验证实现"）
const REASON_ORDER = [
  'inconsistent_input', 'interval_not_constructible', 'invalid_interval',
  'candidate_count_exceeds_limit', 'candidate_product_exceeds_limit',
  'timezone_missing', 'timezone_invalid', 'calendar_rule_mismatch',
  'precision_unavailable', 'unsupported_precision',
]

const H = 3600000
const T0 = Date.UTC(2026, 2, 5)          // 2026-03-05T00:00:00Z
const iv = (h1, h2) => ({ startMs: T0 + h1 * H, endMs: T0 + h2 * H })

/** 构造一侧（默认合法：gregorian / 固定时区 / hour 精度） */
const side = (cands, over = {}) => ({
  candidates: cands,
  interval_constructible: cands.length > 0,
  normalized: true,
  precision: { left: 'hour', right: 'hour', aggregate: 'hour' },
  timezone: { status: 'ok', value: 'Asia/Shanghai' },
  calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' },
  raw: 'x',
  status: 'ok',
  ...over,
})

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ── T1：contains + overlap（人类给出的反例）
T('T1 contains+overlap → consistent + directionVarying + always_non_empty', () => {
  const r = compareWindows(
    side([iv(0, 10), iv(2, 4)]),      // 期望：两个左候选：一个与右相等包含、一个 overlap
    side([iv(1, 3)]),
  )
  return { set: r.setRelation, dv: r.directionVarying, is: r.intersectionStatus, dims: r.dimensions.leftContainsRight, ok: r.setRelation === 'consistent' && r.directionVarying === true && r.intersectionStatus === 'always_non_empty' }
})

// ── T2：overlap + disjoint → conflicting
T('T2 overlap+disjoint → conflicting + candidate_dependent', () => {
  const r = compareWindows(side([iv(0, 2), iv(10, 12)]), side([iv(1, 3)]))
  return { set: r.setRelation, is: r.intersectionStatus, ok: r.setRelation === 'conflicting' && r.intersectionStatus === 'candidate_dependent' }
})

// ── T3：全 disjoint → uniform
T('T3 全 disjoint → uniform/always_empty', () => {
  const r = compareWindows(side([iv(0, 1), iv(2, 3)]), side([iv(10, 11)]))
  return { set: r.setRelation, rel: r.relation, is: r.intersectionStatus, ok: r.setRelation === 'uniform' && r.relation === 'disjoint' && r.intersectionStatus === 'always_empty' }
})

// ── T4：contains + contained_by 混合 → consistent + directionVarying
T('T4 contains+contained_by → consistent + directionVarying', () => {
  // 左侧 1 个、右侧 2 个：右一被左包含（contains），右二包含左（contained_by）；两对均有非空交集
  const r = compareWindows(side([iv(0, 10)]), side([iv(1, 3), iv(-1, 20)]))
  return { set: r.setRelation, dv: r.directionVarying, is: r.intersectionStatus, counts: r.relationCounts, ok: r.setRelation === 'consistent' && r.directionVarying === true && r.intersectionStatus === 'always_non_empty' && r.relationCounts.contains === 1 && r.relationCounts.contained_by === 1 }
})

// ── T5：单候选 adjacent
T('T5 adjacent：relation=adjacent、always_empty、D5 always_true、D1 always_false', () => {
  const r = compareWindows(side([iv(0, 1)]), side([iv(1, 2)]))
  return { rel: r.relation, is: r.intersectionStatus, d1: r.dimensions.hasIntersection, d5: r.dimensions.touchesAtEndpoint, ok: r.relation === 'adjacent' && r.intersectionStatus === 'always_empty' && r.dimensions.hasIntersection === 'always_false' && r.dimensions.touchesAtEndpoint === 'always_true' }
})

// ── T6：3×3 全 equal
T('T6 3×3 全 equal → uniform/always_non_empty/pairs=9 且索引齐全', () => {
  const a = side([iv(0, 1), iv(0, 1), iv(0, 1)])
  const b = side([iv(0, 1), iv(0, 1), iv(0, 1)])
  const r = compareWindows(a, b)
  const idx = new Set(r.pairs.map((p) => `${p.leftIndex}-${p.rightIndex}`))
  return { set: r.setRelation, is: r.intersectionStatus, n: r.pairs.length, idxCount: idx.size, ok: r.setRelation === 'uniform' && r.relation === 'equal' && r.intersectionStatus === 'always_non_empty' && r.pairs.length === 9 && idx.size === 9 }
})

// ── T7：ic=true 但候选为空 → inconsistent_input
T('T7 ic=true + 空候选 → inconsistent_input', () => {
  const bad = { ...side([]), interval_constructible: true }
  const r = compareWindows(bad, side([iv(0, 1)]))
  return { cmp: r.windowsComparable, why: r.notComparableReasons, ok: r.windowsComparable === false && eq(r.notComparableReasons, ['inconsistent_input']) }
})

// ── T8/T9：规模边界
T('T8 32×32 允许（pairs=1024）', () => {
  const mk = () => Array.from({ length: 32 }, (_, i) => iv(i, i + 1))
  const r = compareWindows(side(mk()), side(mk()))
  return { cmp: r.windowsComparable, n: r.pairs.length, ok: r.windowsComparable === true && r.pairs.length === 1024 }
})
T('T9a 33×1 拒绝', () => {
  const r = compareWindows(side(Array.from({ length: 33 }, (_, i) => iv(i, i + 1))), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.windowsComparable === false && r.notComparableReasons.includes('candidate_count_exceeds_limit') }
})

// ── T10：超限不得伪装成具体关系，且零 pairs
T('T10 超限 → 无 pairs、无 relation、不伪装 disjoint/conflicting', () => {
  const r = compareWindows(side(Array.from({ length: 33 }, (_, i) => iv(i, i + 1))), side([iv(0, 1)]))
  return { n: r.pairs.length, rel: r.relation, set: r.setRelation, ok: r.pairs.length === 0 && r.relation === null && r.setRelation === 'insufficient' }
})

// ── 十项原因码可达性
T('R1 interval_not_constructible（合法不可构造）', () => {
  const r = compareWindows(side([]), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: eq(r.notComparableReasons, ['interval_not_constructible']) }
})
T('R2 timezone_missing', () => {
  const r = compareWindows(side([iv(0, 1)], { timezone: { status: 'missing', value: null } }), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('timezone_missing') }
})
T('R3 timezone_invalid（未知状态也按无效）', () => {
  const r = compareWindows(side([iv(0, 1)], { timezone: { status: 'ambiguous', value: 'x' } }), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('timezone_invalid') }
})
T('R4 calendar_rule_mismatch（unsupported）', () => {
  const r = compareWindows(side([iv(0, 1)], { calendarRule: { status: 'unsupported', value: null, source: 'explicit' } }), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('calendar_rule_mismatch') }
})
T('R5 缺省 gregorian（missing + default）可用', () => {
  const r = compareWindows(side([iv(0, 1)], { calendarRule: { status: 'missing', value: 'gregorian', source: 'default' } }), side([iv(0, 1)]))
  return { cmp: r.windowsComparable, ok: r.windowsComparable === true }
})
T('R6 precision_unavailable', () => {
  const r = compareWindows(side([iv(0, 1)], { precision: null }), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('precision_unavailable') }
})
T('R7 unsupported_precision', () => {
  const r = compareWindows(side([iv(0, 1)], { precision: { left: 'x', right: 'x', aggregate: 'decade' } }), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('unsupported_precision') }
})
T('R8 invalid_interval（小数毫秒）', () => {
  const r = compareWindows(side([{ startMs: T0 + 0.5, endMs: T0 + H }]), side([iv(0, 1)]))
  return { why: r.notComparableReasons, ok: r.notComparableReasons.includes('invalid_interval') }
})
T('R9 多原因按优先级排序且全部记录', () => {
  const r = compareWindows(
    side([], { timezone: { status: 'missing', value: null }, precision: null }),
    side([iv(0, 1)]),
  )
  const order = r.notComparableReasons.map((x) => REASON_ORDER.indexOf(x))
  const sorted = order.every((v, i) => i === 0 || order[i - 1] <= v)
  return { why: r.notComparableReasons, ok: r.notComparableReasons.length >= 3 && sorted }
})

// ── 不变量 I1–I11
T('I1 组合不遗漏（3×2=6）', () => {
  const r = compareWindows(side([iv(0, 2), iv(5, 7), iv(20, 22)]), side([iv(1, 3), iv(6, 8)]))
  return { n: r.pairs.length, ok: r.pairs.length === 6 }
})
T('I2 无多数投票字段（5 overlap + 1 disjoint 必须 conflicting）', () => {
  // 左：5 个与右侧「相交但不包含」的区间 + 1 个远隔区间
  const L = side([iv(0, 2), iv(0, 2), iv(0, 2), iv(0, 2), iv(0, 2), iv(100, 101)])
  const R = side([iv(1, 3)])
  const r = compareWindows(L, R)
  return { set: r.setRelation, counts: r.relationCounts, hasDominant: 'dominantRelation' in r, ok: r.setRelation === 'conflicting' && r.relationCounts.overlap === 5 && r.relationCounts.disjoint === 1 && !('dominantRelation' in r) }
})
T('I3 normalized=false 不影响可比性', () => {
  const r = compareWindows(side([iv(0, 1)], { normalized: false }), side([iv(0, 1)]))
  return { cmp: r.windowsComparable, ok: r.windowsComparable === true }
})
T('I4 adjacent 不误判 overlap（overlapMs=0）', () => {
  const r = compareWindows(side([iv(10, 11)]), side([iv(11, 12)]))
  return { rel: r.pairs[0].relation, ms: r.pairs[0].overlapMs, ok: r.pairs[0].relation === 'adjacent' && r.pairs[0].overlapMs === 0 }
})
T('I5 跨时区：按绝对时间比较等值', () => {
  const a = side([iv(0, 1)], { timezone: { status: 'ok', value: 'UTC' } })
  const b = side([iv(0, 1)], { timezone: { status: 'ok', value: 'Asia/Shanghai' } })
  const r = compareWindows(a, b)
  return { rel: r.relation, cross: r.flags.crossTimezone, ok: r.relation === 'equal' && r.flags.crossTimezone === true }
})
T('I6 dstFold：真实解析输入下 fold=true / 无 fold=false / 无 provenance=unavailable', () => {
  // 断言变更（能力升级，非放宽）：G-C1 落地后候选带 provenance，比较器应反映真实能力。
  const NOWF = new Date('2026-11-01T15:00:00Z')
  const fold = PW('一点到两点', { now: NOWF, timezone: 'America/New_York' })
  const plain = PW('昨天', { now: NOWF, timezone: 'Asia/Shanghai' })
  const wrap = (p) => ({
    ...p,
    timezone: { status: 'ok', value: p.timezone },
    calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' },
  })
  const rFold = compareWindows(wrap(fold), wrap(plain))
  const rNoProv = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))   // 手工构造：无 provenance
  return { withFold: rFold.dstFold, withoutProvenance: rNoProv.dstFold, ok: rFold.dstFold === true && rNoProv.dstFold === 'unavailable' }
})
T('I6b referenceTimeDifferent：两侧参考时刻不同 → true；缺失 → unavailable', () => {
  const NOWA = new Date('2026-03-05T10:00:00Z')
  const NOWB = new Date('2026-03-09T10:00:00Z')
  const a = PW('昨天', { now: NOWA, timezone: 'Asia/Shanghai' })
  const b = PW('昨天', { now: NOWB, timezone: 'Asia/Shanghai' })
  const wrap = (p) => ({ ...p, timezone: { status: 'ok', value: p.timezone }, calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' } })
  const diff = compareWindows(wrap(a), wrap(b))
  const noRef = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))
  return { diff: diff.referenceTimeDifferent, missing: noRef.referenceTimeDifferent, ok: diff.referenceTimeDifferent === true && noRef.referenceTimeDifferent === 'unavailable' }
})
T('I7 不可比不伪装 disjoint', () => {
  const r = compareWindows(side([iv(0, 1)], { timezone: { status: 'missing', value: null } }), side([iv(10, 11)]))
  return { rel: r.relation, n: r.pairs.length, ok: r.relation === null && r.pairs.length === 0 }
})
T('I8/I9 结论可追溯：pairs 全带索引与绝对区间', () => {
  const r = compareWindows(side([iv(0, 2), iv(3, 4)]), side([iv(1, 3)]))
  const ok = r.pairs.every((p) => Number.isInteger(p.leftIndex) && Number.isInteger(p.rightIndex)
    && Number.isSafeInteger(p.left.startMs) && Number.isSafeInteger(p.right.endMs))
  return { n: r.pairs.length, ok: ok && r.pairs.length === 2 }
})
T('I10 intersectionStatus 必须由 dimensions.hasIntersection 映射', () => {
  const map = { always_true: 'always_non_empty', always_false: 'always_empty', candidate_dependent: 'candidate_dependent', unavailable: 'unavailable' }
  const samples = [[side([iv(0, 2)]), side([iv(1, 3)])], [side([iv(0, 1)]), side([iv(1, 2)])], [side([iv(0, 2), iv(10, 12)]), side([iv(1, 3)])]]
  const bad = samples.filter(([a, b]) => { const r = compareWindows(a, b); return map[r.dimensions.hasIntersection] !== r.intersectionStatus })
  return { bad: bad.length, ok: bad.length === 0 }
})
T('I11 不可比 ⟺ 至少一原因；有原因 ⇒ pairs 为空；reason === reasons[0]', () => {
  const samples = [
    compareWindows(side([]), side([iv(0, 1)])),
    compareWindows(side([iv(0, 1)], { precision: null }), side([iv(0, 1)])),
    compareWindows(side([iv(0, 1)]), side([iv(0, 1)])),
  ]
  const bad = samples.filter((r) => {
    const hasReason = r.notComparableReasons.length > 0
    if (r.windowsComparable === hasReason) return true          // 必须互补
    if (hasReason && r.pairs.length !== 0) return true
    if (r.notComparableReason !== (r.notComparableReasons[0] ?? null)) return true
    return false
  })
  return { bad: bad.length, ok: bad.length === 0 }
})
T('字段类型恒定性：windowsComparable 布尔 / reasons 数组', () => {
  const a = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))
  const b = compareWindows(side([]), side([iv(0, 1)]))
  return { ok: [a, b].every((r) => typeof r.windowsComparable === 'boolean' && Array.isArray(r.notComparableReasons)) }
})

let failed = 0
console.log('\n切片 C 专项验收：compareWindows（C-IMPLEMENT-01）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
