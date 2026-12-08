#!/usr/bin/env node
/** v67 真人聊天提示。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'
import { humanChatBrief } from '../../lib/self/chat-style.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '今天怎么样' })
  if (!String(inj.tail).includes('怎么聊')) throw new Error('missing style: ' + String(inj.tail).slice(0, 120))
  if (!String(inj.tail).includes('客服腔')) throw new Error('missing anti-service')
  const low = humanChatBrief({ battery: 0.1, band: 'low' })
  if (!low.includes('精力低') || !low.includes('心情偏低')) throw new Error(low)
  pass += 1; console.log('- ✅ CS-1 真人聊天提示')
} catch (e) { fail += 1; console.log('- ❌ CS-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
