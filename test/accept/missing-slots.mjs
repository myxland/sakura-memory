#!/usr/bin/env node
/** P1-1：缺失槽规划；已有状态不重复追问。 */
import { planMissingSlots } from '../../lib/persona/missing-slots.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const empty = planMissingSlots({ states: [], scene: 'comfort', query: '今天好累' })
  assert(empty.missing.length === 2 && empty.text.includes('还缺'), JSON.stringify(empty))
  assert(empty.text.includes('不要为补槽硬问'), empty.text)
  const filled = planMissingSlots({ states: [{ slotKey: 'user.current_needs' }, { slotKey: 'user.sensitivities' }], scene: 'comfort' })
  assert(filled.missing.length === 1 && filled.missing[0] === 'relationship.trust', JSON.stringify(filled))
  const none = planMissingSlots({ states: [{ slotKey: 'group.roles' }, { slotKey: 'group.open_loops' }], scene: 'group' })
  assert(none.missing.length === 1, JSON.stringify(none))
  pass += 1; console.log('- ✅ P1-1 缺失槽规划')
} catch (e) { fail += 1; console.log('- ❌ P1-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
