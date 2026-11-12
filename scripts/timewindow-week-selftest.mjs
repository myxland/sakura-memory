#!/usr/bin/env node
/** 切片 B 自测：周窗归一化（本周/上周/下周；Gregorian；周一起始；显式时区） */
import { parseWindow, weekWindow, WINDOW_STATUS } from '../core/timewindow.js'

const TZ = 'Asia/Hong_Kong'
const NOW = new Date('2026-03-05T10:00:00Z')     // 香港时间 2026-03-05 18:00（周四）
const NOW_NY = new Date('2026-03-08T12:00:00Z')  // 美东 DST 切换日（2026-03-08 当地 08:00 EDT）
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── 基本周窗
T('本周：周一 00:00 至下周一 00:00（左闭右开）', () => {
  const r = parseWindow('本周', { now: NOW, timezone: TZ })
  const w = weekWindow(0, { now: NOW, timezone: TZ })
  return { st: r.status, n: r.candidates.length, hours: w.hours, ok: r.status === WINDOW_STATUS.OK && r.candidates[0].startMs === w.startMs && r.candidates[0].endMs === w.endMs }
})

T('上周 = 本周起点 − 7 天（当地日历，不是 UTC 减 7 天）', () => {
  const cur = weekWindow(0, { now: NOW, timezone: TZ })
  const prev = weekWindow(1, { now: NOW, timezone: TZ })
  return { prevEndEqCurStart: prev.endMs === cur.startMs, ok: prev.endMs === cur.startMs }
})

T('下周 = 本周终点 = 下下周起点（相邻周首尾相接）', () => {
  const cur = weekWindow(0, { now: NOW, timezone: TZ })
  const next = weekWindow(-1, { now: NOW, timezone: TZ })
  return { curEndEqNextStart: cur.endMs === next.startMs, ok: cur.endMs === next.startMs }
})

T('precision = date（§13.1：周展开后不新增 week 精度）', () => {
  const r = parseWindow('本周', { now: NOW, timezone: TZ })
  return { p: r.precision, ok: r.precision.aggregate === 'date' && r.precision.left === 'date' && r.precision.right === 'date' }
})

// ── 时区 / DST
T('DST 周不假定 168h（美东 2026-03-08 起的一周 = 167h）', () => {
  const w = weekWindow(0, { now: NOW_NY, timezone: 'America/New_York' })
  return { hours: w.hours, ok: w.hours === 167 }
})

T('同一瞬间不同时区的本周起点不同（不是本地时区）', () => {
  const hk = weekWindow(0, { now: NOW, timezone: TZ })
  const ny = weekWindow(0, { now: NOW, timezone: 'America/New_York' })
  return { hk: hk.startMs, ny: ny.startMs, diff: hk.startMs !== ny.startMs, ok: hk.startMs !== ny.startMs }
})

// ── 边界：跨年 / 闰年 / 月末
T('跨年：2027-01-01（周五）所在周 = 2026-12-28 起', () => {
  const w = weekWindow(0, { now: new Date('2027-01-01T12:00:00Z'), timezone: TZ })
  return { localStart: w.localStart, ok: w.localStart.y === 2026 && w.localStart.m === 12 && w.localStart.d === 28 }
})

T('闰年：2028-02-29（周二）所在周 = 2028-02-28 起', () => {
  const w = weekWindow(0, { now: new Date('2028-02-29T12:00:00Z'), timezone: TZ })
  return { localStart: w.localStart, ok: w.localStart.y === 2028 && w.localStart.m === 2 && w.localStart.d === 28 }
})

T('月末：2026-03-31（周二）所在周 = 2026-03-30 起', () => {
  const w = weekWindow(0, { now: new Date('2026-03-31T12:00:00Z'), timezone: TZ })
  return { localStart: w.localStart, ok: w.localStart.d === 30 && w.localStart.m === 3 }
})

T('年末：2026-12-31（周四）所在周 = 2026-12-28 起', () => {
  const w = weekWindow(0, { now: new Date('2026-12-31T12:00:00Z'), timezone: TZ })
  return { localStart: w.localStart, ok: w.localStart.y === 2026 && w.localStart.m === 12 && w.localStart.d === 28 }
})

// ── 负例
T('缺时区 → timezone_missing（不伪造归一化）', () => {
  const r = parseWindow('本周', { now: NOW })
  return { st: r.status, ic: r.interval_constructible, norm: r.normalized, ok: r.status === WINDOW_STATUS.TIMEZONE_MISSING && r.interval_constructible === false && r.normalized === false }
})

T('非法时区 → timezone_invalid（不伪造）', () => {
  const r = parseWindow('本周', { now: NOW, timezone: 'Mars/Olympus' })
  return { st: r.status, ic: r.interval_constructible, ok: r.status === WINDOW_STATUS.TIMEZONE_INVALID && r.interval_constructible === false }
})

T('无时间词 → unparsable', () => {
  const r = parseWindow('陪她散步', { now: NOW, timezone: TZ })
  return { st: r.status, ok: r.status === WINDOW_STATUS.UNPARSABLE }
})

// ── 不变式
T('不变式：normalized=true ⇒ interval_constructible=true（含周窗）', () => {
  const samples = ['本周', '上周', '下周', '昨天', '今天', '下午三点到四点', '零点到一点', '一点', '2026 年', '', '陪她散步']
  const bad = []
  for (const s of samples) {
    const r = parseWindow(s, { now: NOW, timezone: TZ })
    if (r.normalized === true && r.interval_constructible !== true) bad.push(s)
    if (typeof r.normalized !== 'boolean') bad.push(`${s}:normalized=${typeof r.normalized}`)
  }
  return { bad, ok: bad.length === 0 }
})


T('P4 周窗 provenance：当地端点与 boundary 一致，且不改变周窗长度', () => {
  const r = parseWindow('本周', { now: NOW, timezone: TZ })
  const c = r.candidates[0]
  return { local: c.provenance.localStart, off: c.provenance.startOffsetMinutes, fold: c.provenance.dstFold, hours: (c.endMs - c.startMs) / 3600000, ok: c.provenance.localStart === '2026-03-02T00:00' && c.provenance.dstFold === false && (c.endMs - c.startMs) / 3600000 === 168 }
})

let failed = 0
console.log('\n切片 B 自测：周窗归一化（本周/上周/下周）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
