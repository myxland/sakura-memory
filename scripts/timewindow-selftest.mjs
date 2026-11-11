#!/usr/bin/env node
/** core/timewindow.js 切片 A 自测（W7 双钟点 + W8 相对日） */
import { parseWindow, WINDOW_STATUS } from '../core/timewindow.js'

const NOW = new Date('2026-03-05T10:00:00Z')   // 2026-03-05 UTC
const cases = []
const T = (n, fn, want) => cases.push({ n, fn, want })

// ── W8 相对日
T('W8 昨天 → 单候选 / date / normalized=true', () => {
  const r = parseWindow('昨天', { now: NOW })
  return {
    family: r.family, ic: r.interval_constructible, norm: r.normalized,
    prec: r.precision?.aggregate, n: r.candidates.length,
    ok: r.family === 'W8' && r.interval_constructible === true && r.normalized === true
      && r.precision.aggregate === 'date' && r.candidates.length === 1,
  }
}, true)

T('W8 今天 与 昨天 区间不重叠（日界正确）', () => {
  const a = parseWindow('昨天', { now: NOW }), b = parseWindow('今天', { now: NOW })
  const disjoint = a.candidates[0].endMs <= b.candidates[0].startMs
  return { disjoint, ok: disjoint === true }
}, true)

// ── W7 双钟点
T('W7 三点到四点 → 3 候选 / hour / normalized=false（N1 不满足）', () => {
  const r = parseWindow('下午三点到四点', { now: NOW })
  return {
    n: r.candidates.length, ic: r.interval_constructible, norm: r.normalized, n1: r.n1, n4: r.n4,
    ok: r.family === 'W7' && r.candidates.length === 3 && r.interval_constructible === true
      && r.normalized === false && r.n1 === false,
  }
}, true)

T('W7 零点到一点 → 2 候选（一点二义）/ normalized=false', () => {
  const r = parseWindow('本周一凌晨零点到一点', { now: NOW })
  return { n: r.candidates.length, norm: r.normalized, ok: r.candidates.length === 2 && r.normalized === false }
}, true)

T('W7 最长匹配：十一点不被读成一点', () => {
  const r = parseWindow('晚上十点到十一点', { now: NOW })
  return {
    n: r.candidates.length,
    // 十点[10,22] × 十一点[11,23] → (10,11)(10,23)(22,23) = 3
    ok: r.family === 'W7' && r.candidates.length === 3,
  }
}, true)

T('W7 单钟点 → 未实现（不伪造）', () => {
  const r = parseWindow('一点', { now: NOW })
  return {
    st: r.status, ic: r.interval_constructible, norm: r.normalized, prec: r.precision,
    ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED && r.interval_constructible === false
      && r.normalized === false && r.precision === null,
  }
}, true)

T('W7 三钟点 → 未实现（不静默截断）', () => {
  const r = parseWindow('一点到两点到三点', { now: NOW })
  return { st: r.status, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED }
}, true)

// ── 未实现族必须显式
T('W5 本周 → family_not_implemented（切片 B 才做）', () => {
  const r = parseWindow('本周', { now: NOW })
  return { st: r.status, fam: r.unsupportedFamily, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED && r.unsupportedFamily === 'W5' }
}, true)

T('W6 2026 年 → family_not_implemented', () => {
  const r = parseWindow('2026 年', { now: NOW })
  return { st: r.status, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED && r.unsupportedFamily === 'W6' }
}, true)

T('空文本 → unparsable（与"未实现"区分）', () => {
  const r = parseWindow('   ', { now: NOW })
  return { st: r.status, ok: r.status === WINDOW_STATUS.UNPARSABLE }
}, true)

T('无时间词 → unparsable', () => {
  const r = parseWindow('陪她散步', { now: NOW })
  return { st: r.status, ok: r.status === WINDOW_STATUS.UNPARSABLE }
}, true)

// ── 三层一致性：normalized ⇒ interval_constructible
T('不变式：所有样例 normalized=true 时必须 ic=true', () => {
  const samples = ['昨天', '今天', '明天', '前天', '下午三点到四点', '本周一凌晨零点到一点', '晚上十点到十一点', '一点', '本周', '2026 年', '', '陪她散步']
  const bad = []
  for (const s of samples) {
    const r = parseWindow(s, { now: NOW })
    if (r.normalized === true && r.interval_constructible !== true) bad.push(s)
    if (typeof r.normalized !== 'boolean') bad.push(`${s}(normalized 非布尔: ${typeof r.normalized})`)
  }
  return { bad, ok: bad.length === 0 }
}, true)

let failed = 0
console.log('\ncore/timewindow.js 切片 A 自测（W7 双钟点 + W8 相对日）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
