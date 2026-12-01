#!/usr/bin/env node
/** v51 八维情绪标签 / 身体派生层。 */
import { affectLabels } from '../../lib/persona/affect-labels.js'
import { deriveBody } from '../../lib/self/body-state.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('AF-1 八维标签', () => {
  const a = affectLabels({ pleasure: 0.4, arousal: 0.2, connection: 0.3 })
  assert(a.key === 'calm' && a.label === '安宁', JSON.stringify(a))
  const b = affectLabels({ pleasure: -0.3, arousal: 0.1, connection: -0.4 })
  assert(b.values.lonely > 0 || b.values.weary > 0, JSON.stringify(b))
})
check('BD-1 身体派生', () => {
  const now = Date.now()
  const r = deriveBody([{ type: 'scolded', at: new Date(now - 60000).toISOString() }], { nowMs: now })
  assert(r.ok && r.state.cortisol > 0.3, JSON.stringify(r.state))
  assert(r.state.cortisol <= 1 && r.state.serotonin >= 0, 'range')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
