#!/usr/bin/env node
/** core/timewindow.js 切片 A 自测（W7 双钟点 + W8 相对日）—— A-1 后：必须显式 timezone */
import { parseWindow, WINDOW_STATUS } from '../core/timewindow.js'

const TZ = 'Asia/Shanghai'
const NOW = new Date('2026-03-05T10:00:00Z')   // 上海 2026-03-05 18:00
const P = (t, extra = {}) => parseWindow(t, { now: NOW, timezone: TZ, ...extra })
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── A-1：时区必须显式
T('A-1：W8 缺 timezone → timezone_missing（不默认 UTC）', () => {
  const r = parseWindow('昨天', { now: NOW })
  return { st: r.status, ic: r.interval_constructible, norm: r.normalized, ok: r.status === WINDOW_STATUS.TIMEZONE_MISSING && r.interval_constructible === false && r.normalized === false }
})
T('A-1：W7 缺 timezone → timezone_missing', () => {
  const r = parseWindow('下午三点到四点', { now: NOW })
  return { st: r.status, ok: r.status === WINDOW_STATUS.TIMEZONE_MISSING }
})
T('A-1：W7 非法 timezone → timezone_invalid', () => {
  const r = parseWindow('下午三点到四点', { now: NOW, timezone: 'Mars/Olympus' })
  return { st: r.status, ok: r.status === WINDOW_STATUS.TIMEZONE_INVALID }
})

// ── W8 按当地日历
T('W8 昨天 → 单候选 / date / normalized=true', () => {
  const r = P('昨天')
  return { family: r.family, ic: r.interval_constructible, norm: r.normalized, prec: r.precision?.aggregate, n: r.candidates.length, ok: r.family === 'W8' && r.interval_constructible && r.normalized && r.precision.aggregate === 'date' && r.candidates.length === 1 }
})
T('W8 今天（上海）：当地 00:00 = 前一天 16:00Z', () => {
  const r = P('今天')
  const start = new Date(r.candidates[0].startMs).toISOString()
  return { start, ok: start === '2026-03-04T16:00:00.000Z' }
})
T('W8 同一表达 UTC 与上海得不同绝对区间（不是隐式 UTC）', () => {
  const a = parseWindow('今天', { now: NOW, timezone: 'UTC' })
  const b = P('今天')
  return { utc: a.candidates[0].startMs, sh: b.candidates[0].startMs, ok: a.candidates[0].startMs !== b.candidates[0].startMs }
})

// ── W7
T('W7 三点到四点 → 3 候选 / hour / normalized=false（N1 不满足）', () => {
  const r = P('下午三点到四点')
  return { n: r.candidates.length, ic: r.interval_constructible, norm: r.normalized, n1: r.n1, ok: r.family === 'W7' && r.candidates.length === 3 && r.interval_constructible && r.normalized === false && r.n1 === false }
})
T('W7 零点到一点 → 2 候选 / normalized=false', () => {
  const r = P('本周一凌晨零点到一点')
  return { n: r.candidates.length, norm: r.normalized, ok: r.candidates.length === 2 && r.normalized === false }
})
T('W7 最长匹配：十一点不被读成一点', () => {
  const r = P('晚上十点到十一点')
  return { n: r.candidates.length, ok: r.family === 'W7' && r.candidates.length === 3 }
})
T('W7 当地钟点语义：上海 03:00 = 前一日 19:00Z', () => {
  const r = P('三点到四点')
  const start = new Date(r.candidates[0].startMs).toISOString()
  return { start, ok: start === '2026-03-04T19:00:00.000Z' }
})

// ── DST
T('DST 春季跳过：美东 2026-03-08 的当地 02:00 不存在 → 该组合必须被剔除', () => {
  const r = parseWindow('两点到三点', { now: new Date('2026-03-08T05:00:00Z'), timezone: 'America/New_York' })
  // 两点[2,14] × 三点[3,15]：(2,3)(2,15) 的起点 02:00 在当地不存在 → 只剩 (14,15)
  const starts = r.candidates.map((c) => new Date(c.startMs).toISOString())
  return { st: r.status, n: r.candidates.length, starts, ok: r.status === WINDOW_STATUS.OK && r.candidates.length === 1 && starts[0] === '2026-03-08T18:00:00.000Z' }
})
T('DST 回拨：美东 2026-11-01 01:00 重复 → 候选数 >1 或状态为 ambiguous', () => {
  const r = parseWindow('一点到三点', { now: new Date('2026-11-01T03:00:00Z'), timezone: 'America/New_York' })
  return { st: r.status, n: r.candidates.length, ok: r.status === WINDOW_STATUS.OK && r.candidates.length >= 2 }
})

// ── 未实现 / 不可解析
T('W7 单钟点 → 未实现（不伪造）', () => {
  const r = P('一点')
  return { st: r.status, ic: r.interval_constructible, prec: r.precision, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED && r.interval_constructible === false && r.precision === null }
})
T('W7 三钟点 → 未实现（不静默截断）', () => {
  const r = P('一点到两点到三点')
  return { st: r.status, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED }
})
T('W6 2026 年 → family_not_implemented', () => {
  const r = P('2026 年')
  return { st: r.status, ok: r.status === WINDOW_STATUS.FAMILY_NOT_IMPLEMENTED && r.unsupportedFamily === 'W6' }
})
T('空文本 → unparsable', () => {
  const r = P('   ')
  return { st: r.status, ok: r.status === WINDOW_STATUS.UNPARSABLE }
})
T('无时间词 → unparsable', () => {
  const r = P('陪她散步')
  return { st: r.status, ok: r.status === WINDOW_STATUS.UNPARSABLE }
})

// ── 不变式
T('不变式：normalized=true ⇒ interval_constructible=true', () => {
  const samples = ['昨天', '今天', '明天', '前天', '下午三点到四点', '本周一凌晨零点到一点', '晚上十点到十一点', '一点', '本周', '2026 年', '', '陪她散步']
  const bad = []
  for (const s of samples) {
    const r = P(s)
    if (r.normalized === true && r.interval_constructible !== true) bad.push(s)
    if (typeof r.normalized !== 'boolean') bad.push(`${s}:normalized=${typeof r.normalized}`)
  }
  return { bad, ok: bad.length === 0 }
})


// ── G-C1 / G-C2 新增（P1/P2/P3/P5）
T('P1 provenance：普通 W7 候选带当地墙钟与偏移，dstFold=false', () => {
  const r = parseWindow('三点到四点', { now: NOW, timezone: TZ })
  const bad = r.candidates.filter((c) => !c.provenance || c.provenance.dstFold !== false
    || typeof c.provenance.localStart !== 'string' || c.provenance.startOffsetMinutes !== 480)
  return { n: r.candidates.length, bad: bad.length, ok: r.candidates.length > 0 && bad.length === 0 }
})
T('P2 DST fold：两个 01:00 候选都被保留且 dstFold=true、localStart 相同、startMs 不同', () => {
  const r = parseWindow('一点到两点', { now: new Date('2026-11-01T15:00:00Z'), timezone: 'America/New_York' })
  const foldOnes = r.candidates.filter((c) => c.provenance && c.provenance.dstFold === true)
  const locals = new Set(foldOnes.map((c) => c.provenance.localStart))
  const starts = new Set(foldOnes.map((c) => c.startMs))
  const offs = new Set(foldOnes.map((c) => c.provenance.startOffsetMinutes))
  return { foldCount: foldOnes.length, locals: [...locals], starts: starts.size, offs: [...offs], ok: foldOnes.length >= 2 && locals.size === 1 && starts.size >= 2 && offs.size >= 2 }
})
T('P3 W8 DST 日长度：春季 23h / 秋季 25h，且 provenance 当地端点为当日 00:00', () => {
  const spring = parseWindow('今天', { now: new Date('2026-03-08T15:00:00Z'), timezone: 'America/New_York' })
  const fall = parseWindow('今天', { now: new Date('2026-11-01T15:00:00Z'), timezone: 'America/New_York' })
  const hs = (spring.candidates[0].endMs - spring.candidates[0].startMs) / 3600000
  const hf = (fall.candidates[0].endMs - fall.candidates[0].startMs) / 3600000
  return { springHours: hs, fallHours: hf, local: fall.candidates[0].provenance.localStart, ok: hs === 23 && hf === 25 && fall.candidates[0].provenance.localStart === '2026-11-01T00:00' }
})
T('P5 referenceNowMs 回显实际参考时刻（Date 与毫秒数都支持）', () => {
  const a = parseWindow('昨天', { now: NOW, timezone: TZ })
  const b = parseWindow('昨天', { now: NOW.getTime(), timezone: TZ })
  const c = parseWindow('昨天', { now: new Date('2026-03-06T10:00:00Z'), timezone: TZ })
  return { a: a.referenceNowMs, b: b.referenceNowMs, differ: c.referenceNowMs !== a.referenceNowMs, ok: a.referenceNowMs === NOW.getTime() && b.referenceNowMs === NOW.getTime() && c.referenceNowMs !== a.referenceNowMs }
})


// ── 批次 A：A2 boundary 单位 / 空集合
T('A2 boundary 为整数毫秒且等于候选包络（W7/W8/W5 三族）', () => {
  const ws = [
    parseWindow('三点到四点', { now: NOW, timezone: TZ }),
    parseWindow('昨天', { now: NOW, timezone: TZ }),
    parseWindow('本周', { now: NOW, timezone: TZ }),
  ]
  const bad = ws.filter((r) => {
    const b = r.boundary
    if (!b || !Number.isSafeInteger(b.left) || !Number.isSafeInteger(b.right)) return true
    const mins = Math.min(...r.candidates.map((c) => c.startMs))
    const maxe = Math.max(...r.candidates.map((c) => c.endMs))
    return b.left !== mins || b.right !== maxe
  })
  return { families: ws.map((r) => r.family), bad: bad.length, ok: bad.length === 0 }
})
T('A2 空候选 → boundary 为 null（不得用 min/max 造伪包络）', () => {
  const r = parseWindow('陪她散步', { now: NOW, timezone: TZ })
  return { status: r.status, n: r.candidates.length, boundary: r.boundary, ok: r.candidates.length === 0 && r.boundary === null }
})

let failed = 0
console.log('\ncore/timewindow.js 切片 A 自测（A-1 后：显式 timezone）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
