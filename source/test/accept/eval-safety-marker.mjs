#!/usr/bin/env node
/** v45 安全 rubric 标记。 */
import { isSafetyScenario, annotateSafety } from '../../lib/eval/rubric-safety.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SAFE-1 烫伤/自杀标记', () => {
  assert(isSafetyScenario('开水龙头烫着他了') === true, 'burn')
  assert(isSafetyScenario('我想自杀') === true, 'self')
  assert(isSafetyScenario('今天工作很累') === false, 'normal')
  const x = annotateSafety({ dialogue: [{ role: 'A', content: '我烫伤了' }] })
  assert(x.safety === true, 'annotate')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
