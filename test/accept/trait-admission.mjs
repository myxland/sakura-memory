#!/usr/bin/env node
/** 人格八项准入：缺一不得注入。 */
import { canInject, validateAdmission } from '../../lib/persona/traits.js'

let pass = 0
let fail = 0
const check = (name, fn) => {
  try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

const base = {
  behavior: '被夸时先轻推回去',
  observation: '每轮用户明确夸奖计一次',
  unit: '次/轮',
  humanBaseline: { value: 0.42, ci: [0.38, 0.46] },
  modelBaseline: { value: 0.51, ci: [0.47, 0.55] },
  mapping: 'z 分数线性映射到 0-100',
  driftBudget: { single: 3, monthly: 10 },
  rules: [
    { name: 'r1', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't1' },
    { name: 'r2', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't2' },
    { name: 'r3', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't3' },
  ],
}

check('TA-1 完整八项通过', () => {
  const v = validateAdmission(base)
  assert(v.ok, JSON.stringify(v))
})
check('TA-2 缺模型基线不通过', () => {
  const v = validateAdmission({ ...base, modelBaseline: undefined })
  assert(!v.ok && v.missing.includes('modelBaseline'), JSON.stringify(v))
})
check('TA-3 规则少于3条不通过', () => {
  const v = validateAdmission({ ...base, rules: base.rules.slice(0, 2) })
  assert(!v.ok && v.missing.includes('rules'), JSON.stringify(v))
})
check('TA-4 canInject 无准入不得放行', () => {
  const r = canInject({ warmth: { injectionEnabled: true, baselineHuman: 50, baselineModel: 50, admission: null } }, 'warmth')
  assert(!r.ok && r.reason === 'incomplete_admission', JSON.stringify(r))
})
check('TA-5 canInject 完整才放行', () => {
  const r = canInject({ warmth: { injectionEnabled: true, baselineHuman: 50, baselineModel: 50, admission: base } }, 'warmth')
  assert(r.ok, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
