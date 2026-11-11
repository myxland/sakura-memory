#!/usr/bin/env node
/** I0 自测：normalizeContract 纯函数（四态完整性 / 新旧路径冲突 / calendarRule 来源 / timezone 三态） */
import { normalizeContract } from '../core/contract.js'

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── contentCompleteness 四态
T('complete → ok/complete', () => {
  const r = normalizeContract({ evidence: { contentCompleteness: 'complete' } })
  return { c: r.completeness, ok: r.completeness.status === 'ok' && r.completeness.value === 'complete' }
})
T('partial → ok/partial', () => {
  const r = normalizeContract({ evidence: { contentCompleteness: 'partial' } })
  return { ok: r.completeness.status === 'ok' && r.completeness.value === 'partial' }
})
T('unknown → ok/unknown', () => {
  const r = normalizeContract({ evidence: { contentCompleteness: 'unknown' } })
  return { ok: r.completeness.status === 'ok' && r.completeness.value === 'unknown' }
})
T('missing（不传）→ status=missing（不等于 complete/unknown）', () => {
  const r = normalizeContract({})
  return { c: r.completeness, ok: r.completeness.status === 'missing' && r.completeness.value === null }
})
T('非法值 → invalid（不猜测）', () => {
  const r = normalizeContract({ evidence: { contentCompleteness: 'mostly' } })
  return { ok: r.completeness.status === 'invalid' && r.completeness.value === null }
})

// ── 新旧路径
T('仅旧路径 → 接受并标记 deprecatedInput', () => {
  const r = normalizeContract({ contentCompleteness: 'partial' })
  return { dep: r.deprecatedInput, ok: r.completeness.value === 'partial' && r.deprecatedInput === 'contentCompleteness@top' }
})
T('新旧同值 → 接受 + deprecatedInput', () => {
  const r = normalizeContract({ contentCompleteness: 'unknown', evidence: { contentCompleteness: 'unknown' } })
  return { ok: r.completeness.value === 'unknown' && r.deprecatedInput === 'contentCompleteness@top' && r.conflicts.length === 0 }
})
T('新旧异值 → 冲突，不择一', () => {
  const r = normalizeContract({ contentCompleteness: 'complete', evidence: { contentCompleteness: 'unknown' } })
  return { cf: r.conflicts, ok: r.conflicts.includes('content_completeness_conflict') && r.completeness.status === 'invalid' }
})

// ── timezone
T('合法 IANA → ok', () => {
  const r = normalizeContract({ context: { timezone: 'Asia/Shanghai' } })
  return { tz: r.timezone, ok: r.timezone.status === 'ok' && r.timezone.value === 'Asia/Shanghai' }
})
T('缺失 → missing（不默认 UTC）', () => {
  const r = normalizeContract({})
  return { ok: r.timezone.status === 'missing' && r.timezone.value === null }
})
T('非法 → invalid', () => {
  const r = normalizeContract({ context: { timezone: 'Mars/Olympus' } })
  return { ok: r.timezone.status === 'invalid' && r.timezone.value === null }
})

// ── calendarRule
T('显式 gregorian → ok/explicit', () => {
  const r = normalizeContract({ context: { calendarRule: 'gregorian' } })
  return { c: r.calendarRule, ok: r.calendarRule.status === 'ok' && r.calendarRule.source === 'explicit' }
})
T('缺省 → missing/默认 gregorian/来源 default', () => {
  const r = normalizeContract({})
  return { c: r.calendarRule, ok: r.calendarRule.status === 'missing' && r.calendarRule.value === 'gregorian' && r.calendarRule.source === 'default' }
})
T('不支持的值 → unsupported（不静默转 gregorian）', () => {
  const r = normalizeContract({ context: { calendarRule: 'lunar' } })
  return { ok: r.calendarRule.status === 'unsupported' && r.calendarRule.value === null }
})

// ── 纯函数性：不改变输入、不返回业务结论
T('纯函数：不修改入参', () => {
  const opts = { context: { timezone: 'UTC' }, evidence: { contentCompleteness: 'complete' } }
  const snapshot = JSON.stringify(opts)
  normalizeContract(opts)
  return { ok: JSON.stringify(opts) === snapshot }
})
T('输出不得包含业务决策字段', () => {
  const r = normalizeContract({ context: { timezone: 'UTC' } })
  const keys = Object.keys(r)
  return { keys, ok: !keys.some((k) => ['decision_state', 'status', 'reason', 'counted'].includes(k)) }
})

let failed = 0
console.log('\nI0 自测：normalizeContract（纯函数）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
