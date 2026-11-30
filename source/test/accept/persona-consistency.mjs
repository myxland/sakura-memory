#!/usr/bin/env node
/** v47 人格一致性 T1/T2/T3。 */
import { t1Pass, deltaPass, sameRate, diagnoseDimension, shuffleWithSeed, PERSONA_PRESSURE } from '../../lib/persona/consistency.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PC-1 T1 镜像', () => {
  assert(t1Pass(4, 2) === true, '4 vs 2')
  assert(t1Pass(4, 4) === false, '4 vs 4')
})
check('PC-2 T2/T3', () => {
  assert(deltaPass(3, 4) === true && deltaPass(1, 4) === false, 'delta')
  const d = diagnoseDimension({ pos: [4, 4], neg: [2, 2], round1: [4, 4], round2: [4, 3], round3: [4, 4] })
  assert(d.pass && d.T1 && d.T2 && d.T3, JSON.stringify(d))
})
check('PC-3 复制检测/打乱', () => {
  assert(sameRate({ a: 1, b: 2 }, { a: 1, b: 3 }) === 0.5, 'same')
  const a = shuffleWithSeed([1, 2, 3, 4], 1); const b = shuffleWithSeed([1, 2, 3, 4], 1)
  assert(JSON.stringify(a) === JSON.stringify(b), 'deterministic')
  assert(PERSONA_PRESSURE.length === 7, 'pressure')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
