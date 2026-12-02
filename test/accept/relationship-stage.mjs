#!/usr/bin/env node
/** v54 关系阶段 / 修复提示。 */
import { stageOf, stageBrief } from '../../lib/self/relationship-stage.js'
import { repairTips } from '../../lib/self/relation-repair.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('RS-1 阶段阈值', () => {
  assert(stageOf({ strength: 0.1 }) === 'stranger', 's')
  assert(stageOf({ strength: 0.5 }) === 'familiar', 'f')
  assert(stageOf({ strength: 0.9 }) === 'bonded', 'b')
  assert(stageOf({ kind: 'rival', strength: 0.9 }) === 'rival', 'r')
  assert(stageBrief([{ label: '小樱', strength: 0.7 }]).items[0].stage === 'close', 'brief')
})
check('RS-2 修复提示', () => {
  const t = repairTips([{ label: '小樱', kind: 'partner', strength: 0.2 }])
  assert(t[0].level === 'low', JSON.stringify(t))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
