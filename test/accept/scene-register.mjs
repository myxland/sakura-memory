#!/usr/bin/env node
/** P-04：六种场景 register，同一句话不同约束。 */
import { resolveScene, sceneBrief, SCENES } from '../../lib/persona/scene.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(Object.keys(SCENES).length === 6, 'six scenes')
  const priv = resolveScene({ scene: 'private' })
  const group = resolveScene({ scene: 'group' })
  const work = resolveScene({ scene: 'work' })
  const comfort = resolveScene({ scene: 'comfort' })
  assert(priv.maxSentences === 3 && priv.allowTease === true, JSON.stringify(priv))
  assert(group.maxSentences === 2 && group.allowTease === false, JSON.stringify(group))
  assert(work.allowAdvice === true && work.allowTease === false, JSON.stringify(work))
  assert(comfort.allowAdvice === false, JSON.stringify(comfort))
  assert(resolveScene({ text: '今天好累，想哭' }).scene === 'comfort', 'comfort infer')
  assert(resolveScene({ text: '客户要这个报表' }).scene === 'work', 'work infer')
  assert(resolveScene({ text: '在吗', isGroup: true }).scene === 'group', 'group infer')
  assert(sceneBrief({ scene: 'conflict' }).includes('先接情绪'), sceneBrief({ scene: 'conflict' }))
  pass += 1; console.log('- ✅ SCENE-1 六场景 register')
} catch (e) { fail += 1; console.log('- ❌ SCENE-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
