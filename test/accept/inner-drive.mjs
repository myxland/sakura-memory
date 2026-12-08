#!/usr/bin/env node
/** v70 孤独≠抑郁：投影与行为参数。 */
import { emptyState } from '../../lib/persona/state.js'
import { deriveInnerDrive, innerDriveBrief } from '../../lib/self/inner-drive.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
const withDims = (dims) => ({ ...emptyState(0), layers: { background: { ...dims }, primary: { ...dims }, social: { ...dims } } })
try {
  const now = Date.now()
  const lonely = deriveInnerDrive(withDims({ connection: -80, pleasure: 0, arousal: 0, dominance: 0 }), { nowMs: now, lastInteractionMs: now - 20 * 3600_000 })
  assert(lonely.loneliness >= 60, '孤独应高：' + JSON.stringify(lonely))
  assert(lonely.initiative >= 1, '孤独应推主动：' + lonely.initiative)
  const depressed = deriveInnerDrive(withDims({ pleasure: -80, arousal: -60, dominance: -50 }), { nowMs: now, lastInteractionMs: now - 3600_000 })
  assert(depressed.depression >= 55, '抑郁应高：' + JSON.stringify(depressed))
  assert(depressed.initiative < 1, '抑郁应压主动：' + depressed.initiative)
  assert(innerDriveBrief(lonely).includes('【内驱】'), 'brief')
  pass += 1; console.log('- ✅ DRIVE-1 孤独/抑郁分离')
} catch (e) { fail += 1; console.log('- ❌ DRIVE-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
