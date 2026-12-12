#!/usr/bin/env node
/** P2-1：重提时机；太近/太旧/冲突场景不重提。 */
import { planTopicTiming } from '../../lib/persona/topic-timing.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 12, 12)
  const loop = { id: 'ol1', topic: '没聊完的书', status: 'open' }
  const ok = planTopicTiming({ nowMs: now, lastAt: now - 3 * 3600 * 1000, openLoops: [loop] })
  assert(ok.reintroduce && ok.loop.id === 'ol1', JSON.stringify(ok))
  const soon = planTopicTiming({ nowMs: now, lastAt: now - 10 * 60 * 1000, openLoops: [loop] })
  assert(!soon.reintroduce && soon.reason === 'too_soon', JSON.stringify(soon))
  const conflict = planTopicTiming({ nowMs: now, lastAt: now - 3 * 3600 * 1000, openLoops: [loop], scene: 'conflict' })
  assert(!conflict.reintroduce && conflict.reason === 'scene_not_suitable', JSON.stringify(conflict))
  pass += 1; console.log('- ✅ P2-1 重提时机')
} catch (e) { fail += 1; console.log('- ❌ P2-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
