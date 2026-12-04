#!/usr/bin/env node
/** v58 人物角色权限。 */
import { canAccess, accessBrief } from '../../lib/self/person-access.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PA-1 角色权限', () => {
  assert(canAccess('owner', 'restricted'), 'owner')
  assert(canAccess('beloved', 'sensitive'), 'beloved')
  assert(!canAccess('friend', 'sensitive'), 'friend sensitive')
  assert(canAccess('friend', 'personal'), 'friend personal')
  assert(!canAccess('stranger', 'personal'), 'stranger')
  assert(accessBrief('family').allowed.includes('personal'), 'brief')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
