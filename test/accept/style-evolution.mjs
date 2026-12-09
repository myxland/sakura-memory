#!/usr/bin/env node
/** P-09：负反馈只改对应场景，可回滚。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { applyStyleFeedback, styleFor, styleBrief, rollbackStyle } from '../../lib/persona/style-evolution.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'style-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(!applyStyleFeedback(m.db, { scene: 'group', signal: 'bad' }).ok, 'bad signal')
  assert(!applyStyleFeedback(m.db, { scene: 'nowhere', signal: 'shorter' }).ok, 'bad scene')
  applyStyleFeedback(m.db, { scene: 'group', signal: 'shorter', reason: '群聊太长' })
  const g = styleFor(m.db, 'group')
  const p = styleFor(m.db, 'private')
  assert(g.length === -0.1 && p.length === 0, JSON.stringify({ g, p }))
  assert(styleBrief(m.db, 'group').includes('短一点'), styleBrief(m.db, 'group'))
  applyStyleFeedback(m.db, { scene: 'group', signal: 'warmer', reason: '群聊太冷' })
  const rb = rollbackStyle(m.db, { scene: 'group' })
  assert(rb.ok && styleFor(m.db, 'group').warmth === 0, JSON.stringify(rb))
  pass += 1; console.log('- ✅ STYLE-1 分场景/回滚')
} catch (e) { fail += 1; console.log('- ❌ STYLE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
