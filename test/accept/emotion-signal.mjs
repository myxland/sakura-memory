#!/usr/bin/env node
/** v70 对话信号 → 六维情绪增量。 */
import { emotionDeltasFromText, hasEmotionSignal } from '../../lib/self/emotion-signal.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const praise = emotionDeltasFromText('谢谢你，今天真温柔')
  assert(praise.pleasure > 0 && praise.connection > 0, JSON.stringify(praise))
  const angry = emotionDeltasFromText('你走开，别烦我')
  assert(angry.pleasure < 0 && angry.connection < 0, JSON.stringify(angry))
  const tired = emotionDeltasFromText('今天加班好累，不想动')
  assert(tired.arousal < 0, JSON.stringify(tired))
  assert(hasEmotionSignal('为什么你会记得这个？'), 'question signal')
  assert(Object.keys(emotionDeltasFromText('今天天气一般')).length === 0, 'neutral')
  for (const v of Object.values(angry)) assert(Math.abs(v) <= 12, 'cap')
  pass += 1; console.log('- ✅ EMO-2 对话信号增量')
} catch (e) { fail += 1; console.log('- ❌ EMO-2：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
