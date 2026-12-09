#!/usr/bin/env node
/** P-09：风格负反馈按场景进入装配。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'
import { applyStyleFeedback } from '../../lib/persona/style-evolution.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stylep-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  applyStyleFeedback(m.db, { scene: 'group', signal: 'shorter', reason: '群聊太长' })
  applyStyleFeedback(m.db, { scene: 'group', signal: 'less_emoji', reason: '群聊少表情' })
  const group = buildInjection(m, { identity: { name: '小樱' }, query: '在吗', isGroup: true })
  const text = String(group.state ?? '') + String(group.tail ?? '')
  assert(text.includes('风格调整') && text.includes('短一点') && text.includes('少 emoji'), text.slice(0, 800))
  const priv = buildInjection(m, { identity: { name: '小樱' }, query: '在吗' })
  const ptext = String(priv.state ?? '') + String(priv.tail ?? '')
  assert(!ptext.includes('风格调整'), ptext.slice(0, 500))
  pass += 1; console.log('- ✅ STYLE-PROMPT-1 分场景风格进入装配')
} catch (e) { fail += 1; console.log('- ❌ STYLE-PROMPT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
