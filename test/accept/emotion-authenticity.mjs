#!/usr/bin/env node
/** P-08：真实状态、表达、场合允许量分开。 */
import { emotionAuthenticity, emotionBrief } from '../../lib/persona/emotion-authenticity.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const work = emotionAuthenticity({ actual: '难过', context: 'work' })
  const home = emotionAuthenticity({ actual: '难过', context: 'private' })
  assert(work.actual === '难过' && work.expressed === 'neutral' && work.suppressed === true, JSON.stringify(work))
  assert(home.expressed === '难过' && home.suppressed === false, JSON.stringify(home))
  assert(emotionBrief({ actual: '难过', context: 'work' }).includes('不演也不硬倒'), 'brief')
  pass += 1; console.log('- ✅ EMO-1 情绪内外分离')
} catch (e) { fail += 1; console.log('- ❌ EMO-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
