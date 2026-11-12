#!/usr/bin/env node
/** D1 专项验收：O2 —— 仅"声明依赖完整性"的规则在 missing 时阻断 */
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
/** 走真实业务路径：refreshRefs → evaluateRef */
const viaRefresh = (refs) => {
  const db = mkDb(); put(db, 'm1', '我很有耐心')
  return C.refreshRefs(db, '我很有耐心', [], refs, { at: T0, trigger: 'encode' }).refs[0]
}
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── D1-a：声明依赖 + missing → not_evaluable
T('D1-a 声明依赖 + missing → not_evaluable + blocked_by（真实 refreshRefs 链路）', () => {
  const r = viaRefresh([{ memory_id: 'm1', requiresCompleteness: true }])
  // 持久化形状只含 status/blocked_by；decision_state 由 evaluateRef 直调断言（见 D1-a2）
  return {
    status: r.status,
    reason: r.reason,
    blockedBy: r.blocked_by,
    complStatus: r.completeness_status,
    ok: r.status === 'not_evaluable' && r.reason === null
      && r.blocked_by === 'contentCompleteness' && r.completeness_status === 'missing',
  }
})

T('D1-a2 直调 evaluateRef：decision_state=null / evaluation_status=not_evaluable', () => {
  const db = mkDb(); put(db, 'm1', '我很有耐心')
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { __requiresCompleteness: true })
  return { dec: r.decision_state, ev: r.evaluation_status, st: r.status, blockedBy: r.blocked_by, ok: r.decision_state === null && r.evaluation_status === 'not_evaluable' && r.status === 'not_evaluable' && r.blocked_by === 'contentCompleteness' }
})

// ── D1-b：未声明 → 与原行为完全一致
T('D1-b 未声明依赖 + missing → 行为不变（基线锁）', () => {
  const r = viaRefresh([{ memory_id: 'm1' }])
  return { status: r.status, dec: r.decision_state, blockedBy: r.blocked_by, ok: r.status === 'valid' && r.blocked_by === null }
})

// ── D1-c：声明依赖 + complete → 正常判定
T('D1-c 声明依赖 + complete → 正常判定（不阻断）', () => {
  const r = viaRefresh([{ memory_id: 'm1', requiresCompleteness: true, completeness: 'complete' }])
  return { status: r.status, dec: r.decision_state, ok: r.status === 'valid' }
})

// ── D1-d：unknown / partial 行为不变
T('D1-d unknown / partial 仍为 uncertain/content_incomplete', () => {
  const u = viaRefresh([{ memory_id: 'm1', requiresCompleteness: true, completeness: 'unknown' }])
  const p = viaRefresh([{ memory_id: 'm1', requiresCompleteness: true, completeness: 'partial' }])
  return { unknown: u.status, partial: p.status, ok: u.status === 'uncertain' && p.status === 'uncertain' }
})

// ── D1-e：conflict / invalid 阻断行为不变（I2b 既有）
T('D1-e conflict / invalid 仍阻断，且 status=not_evaluable', () => {
  const c = viaRefresh([{ memory_id: 'm1', completeness: 'complete', contentCompleteness: 'unknown' }])
  const i = viaRefresh([{ memory_id: 'm1', completeness: 'mostly' }])
  return { conflict: c.status, invalid: i.status, ok: c.status === 'not_evaluable' && i.status === 'not_evaluable' }
})

// ── D1-f：不依赖完整性的规则不受影响（未声明路径下 W7 时间窗判定照常）
T('D1-f 不依赖 completeness 的规则不受影响（时间窗判定照常）', () => {
  const db = mkDb(); put(db, 'm1', '我十点到十一点陪她去了西湖')
  const r = C.evaluateRef(db, '我三点到四点陪她去了西湖', 'm1', { context: { timezone: 'Asia/Shanghai' }, __now: T0, __diagnostics: true })
  const wc = r.contract.windowComparison
  return { comparable: wc.comparable, executed: wc.executed, ok: wc.executed === true && wc.comparable === true }
})

// ── D1-g：非严格 true 不生效
T('D1-g 非严格 true（"true"/1/对象）不生效', () => {
  const a = viaRefresh([{ memory_id: 'm1', requiresCompleteness: 'true' }])
  const b = viaRefresh([{ memory_id: 'm1', requiresCompleteness: 1 }])
  return { strStatus: a.status, numStatus: b.status, ok: a.status === 'valid' && b.status === 'valid' }
})

let failed = 0
console.log('\nD1 专项验收：O2 显式依赖声明\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
