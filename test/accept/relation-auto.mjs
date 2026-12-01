#!/usr/bin/env node
/** P1-3 关系自动演进：按关联记忆数，单次上限 0.05，留痕。 */
import { planRelationAuto, applyRelationAuto, rollbackRelationAuto } from '../../lib/cards/relation-auto.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const rel = { subject_ref: 'p1', label: '小李', kind: 'friend', strength: 0.5, volatility: 0.05, ceiling_strength: 1, evidence_count: 0 }
check('RAUTO-1 关联 10 条只加 0.05', () => {
  const { next, proposals } = planRelationAuto({ relations: [rel], counts: [{ person_id: 'p1', c: 10 }], nowMs: Date.now() })
  assert(proposals.length === 1 && proposals[0].delta === 0.05, JSON.stringify(proposals))
  assert(Math.abs(next[0].strength - 0.55) < 1e-9, JSON.stringify(next[0]))
})
check('RAUTO-2 没有关联不加', () => {
  const { proposals } = planRelationAuto({ relations: [rel], counts: [], nowMs: Date.now() })
  assert(proposals.length === 0, JSON.stringify(proposals))
})
check('RAUTO-3 应用写入历史', () => {
  const { next, proposals } = planRelationAuto({ relations: [rel], counts: [{ person_id: 'p1', c: 10 }], nowMs: Date.now() })
  const out = applyRelationAuto({ relations: next, history: [], proposals, nowMs: Date.now() })
  assert(out.history.length === 1 && out.history[0].to === 0.55, JSON.stringify(out.history))
})

check('RAUTO-4 回滚自动调整', () => {
  const { next, proposals } = planRelationAuto({ relations: [rel], counts: [{ person_id: 'p1', c: 10 }], nowMs: Date.now() })
  const out = applyRelationAuto({ relations: next, history: [], proposals, nowMs: Date.now() })
  const rb = rollbackRelationAuto({ relations: out.relations, history: out.history, subjectRef: 'p1', nowMs: Date.now() })
  assert(rb.ok && Math.abs(rb.relations[0].strength - 0.5) < 1e-9, JSON.stringify(rb))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
