#!/usr/bin/env node
/** v42 校准建议只读。 */
import { suggestCalibration } from '../../lib/learn/calibration.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CAL-1 只建议不写', () => {
  const r = suggestCalibration({ learned: { interests: [{ topic: '旧书', weight: 0.9, sources: ['a', 'b'] }], stances: [{ topic: '自由', view: '重要', weight: 0.8 }] }, traits: { openness: { value: 85 } } })
  assert(r.ok && r.write === false && r.suggestions.length === 3, JSON.stringify(r))
  assert(r.suggestions.some((x) => x.kind === 'interest' && x.action === 'consider_core'), 'interest')
  assert(r.suggestions.some((x) => x.kind === 'trait' && x.action === 'review_arc'), 'trait')
})
check('CAL-2 低权重不扰', () => {
  const r = suggestCalibration({ learned: { interests: [{ topic: 'x', weight: 0.2, sources: ['a'] }] }, traits: {} })
  assert(r.suggestions.length === 0, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
