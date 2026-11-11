#!/usr/bin/env node
/** I2b 验收：证据级 completeness 的持久化、逐条粘性、冲突阻断、不跨 ref 借值 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import * as C from '../core/claims.js'

const db0 = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync('core/schema.sql', 'utf8'))
  const T0 = '2026-03-05T10:00:00Z'
  for (const id of ['m1', 'm2']) {
    const row = {
      id, memory_type: 'semantic', gist: '我很有耐心', detail: '', quote: 'q',
      epistemic_status: 'observed', origin: 'heard', confidence: 0.9, importance: 0.7,
      s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
      sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
      occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
    }
    const k = Object.keys(row)
    db.prepare(`INSERT INTO memories (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => row[x]))
  }
  return db
}

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// 新引用：三种合法值 + 缺失
for (const v of ['complete', 'partial', 'unknown']) {
  T(`新引用带 ${v} → 写回 ${v}`, () => {
    const db = db0()
    const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: v }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
    return { got: out.refs[0].completeness, ok: out.refs[0].completeness === v }
  })
}
T('新引用不带完整性 → 写回 null', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  return { got: out.refs[0].completeness, st: out.refs[0].completeness_status, ok: out.refs[0].completeness === null && out.refs[0].completeness_status === 'missing' }
})
T('两条新引用不同完整性 → 分别保存，不串值', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'complete' }, { memory_id: 'm2', completeness: 'partial' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  const m1 = out.refs.find((r) => r.memory_id === 'm1'), m2 = out.refs.find((r) => r.memory_id === 'm2')
  return { m1: m1.completeness, m2: m2.completeness, ok: m1.completeness === 'complete' && m2.completeness === 'partial' }
})

// 历史引用粘性（maintain）
for (const v of ['complete', 'partial']) {
  T(`历史引用有 ${v} → maintain 后仍为 ${v}`, () => {
    const db = db0()
    const first = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: v }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
    const persisted = JSON.parse(JSON.stringify(first.refs))
    const second = C.refreshRefs(db, '我很有耐心', persisted, [], { at: '2026-03-05T11:00:00Z', trigger: 'maintain' })
    return { got: second.refs[0].completeness, ok: second.refs[0].completeness === v }
  })
}
T('历史引用无字段 → maintain 后仍为 null', () => {
  const db = db0()
  const legacy = [{ memory_id: 'm1', status: 'valid', reason: null, first_seen_at: '2026-03-05T10:00:00Z' }]
  const out = C.refreshRefs(db, '我很有耐心', legacy, [], { at: '2026-03-05T11:00:00Z', trigger: 'maintain' })
  return { got: out.refs[0].completeness, ok: out.refs[0].completeness === null }
})
T('历史引用已有值 + 本轮 incoming 再次出现 → 不隐式覆盖', () => {
  const db = db0()
  const first = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'complete' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  const persisted = JSON.parse(JSON.stringify(first.refs))
  const second = C.refreshRefs(db, '我很有耐心', persisted, [{ memory_id: 'm1' }], { at: '2026-03-05T11:00:00Z', trigger: 'encode' })
  return { got: second.refs[0].completeness, ok: second.refs[0].completeness === 'complete' }
})

// 冲突 / 非法 → 阻断且不落真值
T('两个输入字段冲突 → 本轮阻断，写回 null + status=conflict', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'complete', contentCompleteness: 'unknown' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  const r = out.refs[0]
  return { status: r.status, blocked_by: r.blocked_by, compl: r.completeness, cs: r.completeness_status, ok: r.status === 'not_evaluable' && r.blocked_by === 'contentCompleteness' && r.completeness === null && r.completeness_status === 'conflict' }
})
T('非法完整性值 → 本轮阻断，不猜测', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'mostly' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  const r = out.refs[0]
  return { status: r.status, cs: r.completeness_status, ok: r.status === 'not_evaluable' && r.completeness_status === 'invalid' && r.completeness === null }
})
T('合法单字段 contentCompleteness=partial → 接受并写回', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', contentCompleteness: 'partial' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  return { got: out.refs[0].completeness, ok: out.refs[0].completeness === 'partial' }
})

// 不退化：status_history / context / fact_identity 仍在
T('对象重建后既有字段未退化', () => {
  const db = db0()
  const out = C.refreshRefs(db, '我很有耐心', [], [{ memory_id: 'm1', completeness: 'complete' }], { at: '2026-03-05T10:00:00Z', trigger: 'encode' })
  const r = out.refs[0]
  return { has_history: Array.isArray(r.status_history), has_ctx: r.context !== undefined, has_fi: 'fact_identity' in r, has_algo: !!r.algorithm_version, ok: Array.isArray(r.status_history) && r.context !== undefined && 'fact_identity' in r && !!r.algorithm_version }
})

let failed = 0
console.log('\nI2b 验收：证据级 completeness 持久化\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok' && k !== 'keys').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
