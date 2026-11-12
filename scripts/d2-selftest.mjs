#!/usr/bin/env node
/** D2 专项验收：calendarRule 三态派生（explicit / default / unsupported） */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import * as C from '../core/claims.js'

const T0 = '2026-03-05T10:00:00Z'
const mkDb = () => { const db = new DatabaseSync(':memory:'); db.exec(fs.readFileSync('core/schema.sql', 'utf8')); return db }
const put = (db, id, gist) => {
  const row = {
    id, memory_type: 'semantic', gist, detail: '', quote: 'q', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
    sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
  }
  const k = Object.keys(row)
  db.prepare(`INSERT INTO memories (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => row[x]))
}
const run = (calendarRule) => {
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  const context = { timezone: 'Asia/Shanghai' }
  if (calendarRule !== undefined) context.calendarRule = calendarRule
  return C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { context, __now: T0, __diagnostics: true })
}
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

T('D2-a 显式 gregorian → 可比（未因状态派生被误拒）', () => {
  const r = run('gregorian')
  const wc = r.contract.windowComparison
  return { comparable: wc.comparable, reasons: wc.notComparableReasons, ok: wc.comparable === true && !wc.notComparableReasons.includes('calendar_rule_mismatch') }
})
T('D2-b 未提供 → 默认 gregorian 仍可比（行为不变）', () => {
  const r = run(undefined)
  const wc = r.contract.windowComparison
  return { comparable: wc.comparable, ok: wc.comparable === true }
})
T('D2-c 显式不支持值 → 不可比，且原因是 calendar_rule_mismatch', () => {
  const r = run('lunar')
  const wc = r.contract.windowComparison
  return { comparable: wc.comparable, reasons: wc.notComparableReasons, ok: wc.comparable === false && wc.notComparableReasons.includes('calendar_rule_mismatch') }
})
T('D2-d 不支持值不得回退成默认 gregorian（判定也不得照常 valid）', () => {
  const r = run('lunar')
  const wc = r.contract.windowComparison
  // 回退会导致 comparable=true；此处必须为 false
  return { comparable: wc.comparable, dec: r.decision_state, ok: wc.comparable === false }
})
T('D2-e 不改变原本合法 gregorian 的判定结果', () => {
  const a = run('gregorian')
  const b = run(undefined)
  return { explicitDec: a.decision_state, defaultDec: b.decision_state, ok: a.decision_state === b.decision_state }
})

let failed = 0
console.log('\nD2 专项验收：calendarRule 三态派生\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
