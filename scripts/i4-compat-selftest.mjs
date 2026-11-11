#!/usr/bin/env node
/**
 * I4 兼容性验收（**只测不改业务逻辑**）
 * 目标：证明旧顶层 contentCompleteness 路径仍生效、公共返回形状未变、冲突与弃用标记正确，
 *       并如实记录"evaluateRef 直调"与"refreshRefs 逐 ref"两条路径的差异。
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import * as C from '../core/claims.js'
import { normalizeContract } from '../core/contract.js'

const T0 = '2026-03-05T10:00:00Z'
const mkDb = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync('core/schema.sql', 'utf8'))
  const row = {
    id: 'm1', memory_type: 'semantic', gist: '我很有耐心', detail: '', quote: 'q',
    epistemic_status: 'observed', origin: 'heard', confidence: 0.9, importance: 0.7,
    s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
    sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
  }
  const k = Object.keys(row)
  db.prepare(`INSERT INTO memories (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => row[x]))
  return db
}

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// ── 1. 默认调用：不产生 contract，公共形状不变
T('默认调用（不带 __diagnostics）不产生 contract 字段', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', {})
  return { hasContract: 'contract' in r, keys: Object.keys(r).sort().join(','), ok: !('contract' in r) }
})
T('默认调用的键集合 == 已知公共契约（decision_state/status/evaluation_status/reason/ratio…）', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', {})
  const need = ['decision_state', 'evaluation_status', 'status', 'ratio', 'reason']
  return { missing: need.filter((k) => !(k in r)), ok: need.every((k) => k in r) }
})

// ── 2. 旧顶层字段仍生效
T('旧顶层 contentCompleteness="unknown" → uncertain/content_incomplete', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'unknown' })
  return { dec: r.decision_state, reason: r.reason, ok: r.decision_state === 'uncertain' && r.reason === 'content_incomplete' }
})
T('旧顶层 contentCompleteness="partial" → uncertain/content_incomplete', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'partial' })
  return { dec: r.decision_state, ok: r.decision_state === 'uncertain' }
})
T('旧顶层 contentCompleteness="complete" → 与原行为一致（valid）', () => {
  const db = mkDb()
  const base = C.evaluateRef(db, '我很有耐心', 'm1', {})
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'complete' })
  return { base: base.decision_state, withComplete: r.decision_state, ok: base.decision_state === r.decision_state }
})

// ── 3. 诊断通道：deprecatedInput 与冲突
T('diagnostics：仅旧路径 → deprecatedInput 标记正确', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'unknown', __diagnostics: true })
  return { dep: r.contract?.deprecatedInput, ok: r.contract?.deprecatedInput === 'contentCompleteness@top' }
})
T('diagnostics：仅新路径 → 无 deprecatedInput', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { evidence: { contentCompleteness: 'unknown' }, __diagnostics: true })
  return { dep: r.contract?.deprecatedInput ?? null, ok: (r.contract?.deprecatedInput ?? null) === null }
})
T('diagnostics：新旧同值 → 接受且不报冲突', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'unknown', evidence: { contentCompleteness: 'unknown' }, __diagnostics: true })
  return { conflicts: r.contract?.conflicts, ok: Array.isArray(r.contract?.conflicts) && r.contract.conflicts.length === 0 }
})
T('diagnostics：新旧异值 → content_completeness_conflict', () => {
  const db = mkDb()
  const r = C.evaluateRef(db, '我很有耐心', 'm1', { contentCompleteness: 'complete', evidence: { contentCompleteness: 'unknown' }, __diagnostics: true })
  return { conflicts: r.contract?.conflicts, status: r.contract?.completeness?.status, ok: r.contract?.conflicts?.includes('content_completeness_conflict') && r.contract.completeness.status === 'invalid' }
})
T('diagnostics：timezone 三态在真实链上可见', () => {
  const db = mkDb()
  const ok1 = C.evaluateRef(db, '我很有耐心', 'm1', { context: { timezone: 'Asia/Shanghai' }, __diagnostics: true }).contract.timezone.status
  const ok2 = C.evaluateRef(db, '我很有耐心', 'm1', { __diagnostics: true }).contract.timezone.status
  const ok3 = C.evaluateRef(db, '我很有耐心', 'm1', { context: { timezone: 'Mars/Olympus' }, __diagnostics: true }).contract.timezone.status
  return { ok1, ok2, ok3, ok: ok1 === 'ok' && ok2 === 'missing' && ok3 === 'invalid' }
})

// ── 4. 两条路径的差异（如实记录，不评判）
T('差异记录：evaluateRef 直调 + 仅 evidence 嵌套 → 判定不受影响（嵌套不消费）', () => {
  const db = mkDb()
  const base = C.evaluateRef(db, '我很有耐心', 'm1', {})
  const nested = C.evaluateRef(db, '我很有耐心', 'm1', { evidence: { contentCompleteness: 'unknown' } })
  return { base: base.decision_state, nested: nested.decision_state, sameAsBase: base.decision_state === nested.decision_state, ok: base.decision_state === nested.decision_state }
})
T('差异记录：refreshRefs 逐 ref 带 completeness=unknown → 判定改变', () => {
  const db = mkDb()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'unknown' }], { at: T0, trigger: 'encode' })
  const r = out.refs[0]
  return { status: r.status, completeness: r.completeness, ok: r.completeness === 'unknown' && r.status === 'uncertain' }
})

// ── 5. normalizeContract 单独调用（不经过 evaluateRef）
T('normalizeContract 直调：缺省 calendarRule → missing/gregorian/default', () => {
  const c = normalizeContract({})
  return { c: c.calendarRule, ok: c.calendarRule.status === 'missing' && c.calendarRule.value === 'gregorian' && c.calendarRule.source === 'default' }
})

let failed = 0
console.log('\nI4 兼容性验收（只测不改）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
