#!/usr/bin/env node
/** v70 十类情绪标签：从现有六维投影，不新建状态。 */
import { emptyState, applyEvent } from '../../lib/persona/state.js'
import { labelsOf, topLabels, emotionLabelBrief, EMOTION_LABELS } from '../../lib/self/emotion-labels.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const now = Date.now()
  const base = emptyState(now)
  const joy = applyEvent(base, { deltas: { pleasure: 30, connection: 20, confidence: 15 }, nowMs: now + 1 }).state
  const joyLabels = labelsOf(joy)
  assert(EMOTION_LABELS.every((k) => Number.isFinite(joyLabels[k])), '十类齐全')
  assert(joyLabels.happy > 55, '开心应偏高：' + joyLabels.happy)
  assert(emotionLabelBrief(joy).includes('【情绪】'), 'brief')
  const bad = applyEvent(base, { deltas: { pleasure: -35, dominance: -20, confidence: -20 }, nowMs: now + 1 }).state
  const badLabels = labelsOf(bad)
  assert(badLabels.sad > 50 || badLabels.worry > 50, '负向应偏高：' + JSON.stringify(badLabels))
  assert(topLabels(joy, { n: 3 }).length > 0, 'top')
  pass += 1; console.log('- ✅ EMO-1 十类情绪投影')
} catch (e) { fail += 1; console.log('- ❌ EMO-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
