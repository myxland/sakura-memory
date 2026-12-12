#!/usr/bin/env node
/** P0-4：证据自检；无来源/不支撑时阻断。 */
import { checkMentalEvidence } from '../../lib/persona/evidence-check.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const good = checkMentalEvidence(null, { states: [{ id: 'a', slotKey: 'user.current_needs', summary: '今天很累，需要先被接住', sourceRefs: ['arc:a1'], role: 'required' }] }, { query: '今天好累' })
  assert(good.ok && good.items[0].refs === 1, JSON.stringify(good))
  const noSource = checkMentalEvidence(null, { states: [{ id: 'b', slotKey: 'user.preferences', summary: '喜欢乌龙茶', sourceRefs: [], role: 'supportive' }] }, { query: '喜欢什么' })
  assert(!noSource.ok && noSource.blocked.length === 1, JSON.stringify(noSource))
  const unrelated = checkMentalEvidence(null, { states: [{ id: 'c', slotKey: 'user.preferences', summary: '喜欢乌龙茶', sourceRefs: ['memory:m1'], role: 'supportive' }] }, { query: '今天下雨' })
  assert(!unrelated.ok, JSON.stringify(unrelated))
  pass += 1; console.log('- ✅ P0-4 证据自检/阻断')
} catch (e) { fail += 1; console.log('- ❌ P0-4：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
