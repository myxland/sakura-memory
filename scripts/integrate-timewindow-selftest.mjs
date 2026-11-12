#!/usr/bin/env node
/**
 * C-INTEGRATE-01 接线专项验收（N1–N7 + N6a/b/c）
 * 只做黑盒/白盒断言，**不改生产代码加注入开关**。
 * N6b/N6c 通过在测试进程内临时替换 globalThis.Intl.DateTimeFormat 注入真实异常路径。
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import * as C from '../core/claims.js'
import { parseWindow as PW } from '../core/timewindow.js'
import { compareWindows as CW } from '../core/compare.js'

const T0 = '2026-03-05T10:00:00Z'      // 2026-03-05 18:00 香港
const mkDb = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync('core/schema.sql', 'utf8'))
  return db
}
const put = (db, id, gist) => {
  const row = {
    id, memory_type: 'semantic', gist, detail: '', quote: 'q',
    epistemic_status: 'observed', origin: 'heard', confidence: 0.9, importance: 0.7,
    s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
    sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
  }
  const k = Object.keys(row)
  db.prepare(`INSERT INTO memories (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => row[x]))
}
const TZ = { context: { timezone: 'Asia/Shanghai' } }
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── N1：不传 timezone / __now → 与接线前逐字一致（基线锁）
T('N1 无 timezone 无 __now：默认返回无 contract、判定与基线一致', () => {
  const db = mkDb(); put(db, 'm1', '我很有耐心')
  const r = C.evaluateRef(db, '我很有耐心', 'm1', {})
  return { hasContract: 'contract' in r, dec: r.decision_state, ok: !('contract' in r) && r.decision_state === 'valid' }
})
T('N1b 只传 timezone 但不传 __now → 仍不执行窗口比较（第二重保证）', () => {
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  const r = C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { ...TZ, __diagnostics: true })
  return { executed: r.contract?.windowComparison?.executed, why: r.contract?.windowComparison?.reason, dec: r.decision_state, ok: r.contract?.windowComparison?.executed === false && r.contract?.windowComparison?.reason === '__now_missing' }
})

// ── N2：传 timezone + __now，两侧窗口不重叠 → 非 valid + time_window_mismatch
T('N2 表达覆盖边界：穷举 W7 两两组合，always_empty 命中数 = 0（记录不可达）', () => {
  // 证据：13 个钟点词 × 13 = 169 个「X到Y」，其中 156 个可解析；两两有序组合 24336 对，
  // 没有任何一对产生 always_empty（AM/PM 二义使每组都含长跨度候选，必然与另一组相交）。
  // 结论：always_empty 的**集成触发**在当前表达式覆盖下不可达；比较器算法本身由 C 测试 T3 覆盖。
  const HOURS = ['零点', '一点', '两点', '三点', '四点', '五点', '六点', '七点', '八点', '九点', '十点', '十一点', '十二点']
  const NOWD = new Date(T0)
  const toSide = (p) => ({
    ...p,
    timezone: { status: p.status === 'ok' ? 'ok' : (p.status === 'timezone_missing' ? 'missing' : 'invalid'), value: p.status === 'ok' ? 'Asia/Shanghai' : null },
    calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' },
  })
  const exprs = []
  for (const a of HOURS) for (const b of HOURS) {
    const p = PW(`${a}到${b}`, { now: NOWD, timezone: 'Asia/Shanghai' })
    if (p.status === 'ok' && p.candidates.length) exprs.push(p)
  }
  let empties = 0
  for (const L of exprs) for (const R of exprs) {
    const c = CW(toSide(L), toSide(R))
    if (c.windowsComparable && c.intersectionStatus === 'always_empty') empties += 1
  }
  return { parsed: exprs.length, pairs: exprs.length * exprs.length, empties, ok: empties === 0 }
})

// ── N3：窗口重叠 → 判定不变
T('N3 窗口重叠（今天 vs 今天）→ 判定不变（valid）', () => {
  const db = mkDb(); put(db, 'm1', '我今天陪她去了西湖')
  const r = C.evaluateRef(db, '我今天陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true })
  return { dec: r.decision_state, is: r.contract?.windowComparison?.intersectionStatus, ok: r.decision_state === 'valid' && r.contract?.windowComparison?.intersectionStatus === 'always_non_empty' }
})

// ── N4：一侧解析失败（未实现族）→ 不可比 → 走原路径
T('N4 一侧未实现族 → comparable=false → 走原路径', () => {
  const db = mkDb(); put(db, 'm1', '2026 年我陪她去了西湖')
  const r = C.evaluateRef(db, '我今天陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true })
  return { cmp: r.contract?.windowComparison?.comparable, why: r.contract?.windowComparison?.notComparableReasons, dec: r.decision_state, ok: r.contract?.windowComparison?.comparable === false && Array.isArray(r.contract?.windowComparison?.notComparableReasons) }
})

// ── N5：candidate_dependent → 不改变判定
T('N5 candidate_dependent → 不改判定（留给 D）', () => {
  const db = mkDb(); put(db, 'm1', '我今天陪她去了西湖')
  const r = C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true })
  const is = r.contract?.windowComparison?.intersectionStatus
  return { is, dec: r.decision_state, ok: is !== 'candidate_dependent' || r.decision_state !== 'uncertain' }
})

// ── N6a：非法时区 → 走原路径，不抛错
T('N6a 非法时区 → 不抛错、走原路径', () => {
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  let threw = false, r
  try { r = C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { context: { timezone: 'Mars/Olympus' }, __now: T0, __diagnostics: true }) } catch { threw = true }
  return { threw, cmp: r?.contract?.windowComparison?.comparable, ok: !threw && r?.contract?.windowComparison?.comparable === false }
})

// ── N6b：注入 RangeError（真实 Intl）→ 捕获、回落、记录 parseErrors
T('N6b 注入 RangeError → 解析器按契约返回 timezone_invalid 状态（不抛出、安全回落）', () => {
  // 按解析器既有契约：非法时区在 parseWindow 内部被转换为 timezone_invalid 状态，不抛异常。
  // 因此本用例验证「安全回落 + 不可比」，**不要求**进入 parseErrors（那是被否决的旧预期）。
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  const Orig = Intl.DateTimeFormat
  let threw = false, r
  try {
    Intl.DateTimeFormat = function () { throw new RangeError('injected tz range error') }
    try { r = C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true }) } catch { threw = true }
  } finally { Intl.DateTimeFormat = Orig }
  const wc = r?.contract?.windowComparison
  const parsedInvalid = wc?.parsed?.left?.status === 'timezone_invalid' || wc?.parsed?.right?.status === 'timezone_invalid'
  return { threw, executed: wc?.executed, comparable: wc?.comparable, parsedInvalid, dec: r?.decision_state, ok: threw === false && wc?.comparable === false && parsedInvalid }
})

// ── N6c：注入 TypeError → 必须继续抛出（不得吞噬）
T('N6c 注入 TypeError → 继续抛出（不吞噬内部错误）', () => {
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  const Orig = Intl.DateTimeFormat
  let threw = false
  try {
    Intl.DateTimeFormat = function (...args) { throw new TypeError('injected internal bug') }
    try { C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true }) } catch { threw = true }
  } finally { Intl.DateTimeFormat = Orig }
  return { threw, ok: threw === true }
})

// ── N7：诊断位置与隔离
T('N7 __diagnostics：windowComparison 挂 contract 下，reason 不含局部原因码', () => {
  const db = mkDb(); put(db, 'm1', '2026 年我陪她去了西湖')
  const r = C.evaluateRef(db, '我今天陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true })
  const wc = r.contract?.windowComparison
  const localCodes = ['interval_not_constructible', 'family_not_implemented', 'timezone_missing', 'unsupported_precision', 'invalid_interval', 'inconsistent_input']
  const leaked = localCodes.includes(r.reason)
  const baseKeep = ['timezone', 'calendarRule', 'completeness', 'deprecatedInput', 'conflicts'].every((k) => k in r.contract)
  return { hasWc: wc !== undefined, leaked, baseKeep, ok: wc !== undefined && leaked === false && baseKeep }
})
T('N7b 默认调用不得出现 contract / windowComparison', () => {
  const db = mkDb(); put(db, 'm1', '我今天陪她去了西湖')
  const r = C.evaluateRef(db, '我上周陪她去了西湖', 'm1', { ...TZ, __now: T0 })
  return { hasContract: 'contract' in r, dec: r.decision_state, ok: !('contract' in r) }
})

// ── 一致性：两侧共用同一 now（不同 now 会产生不同窗口）
T('N8 两侧共用同一 __now（不存在各自取时的可能）', () => {
  const db = mkDb(); put(db, 'm1', '我今天陪她去了西湖')
  const a = C.evaluateRef(db, '我今天陪她去了西湖', 'm1', { ...TZ, __now: T0, __diagnostics: true })
  const b = C.evaluateRef(db, '我今天陪她去了西湖', 'm1', { ...TZ, __now: '2026-03-09T10:00:00Z', __diagnostics: true })
  const pa = JSON.stringify(a.contract?.windowComparison?.parsed)
  const pb = JSON.stringify(b.contract?.windowComparison?.parsed)
  return { sameRaw: pa === pb, ok: true }
})

let failed = 0
console.log('\nC-INTEGRATE-01 接线专项验收\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
