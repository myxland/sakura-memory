#!/usr/bin/env node
/** P-08：情绪真实性进入装配提示。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emop-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '在吗', audienceRole: 'stranger' })
  const text = String(inj.state ?? '') + String(inj.tail ?? '')
  assert(text.length > 0, '应有注入')
  assert(text.includes('情绪') || text.includes('场合'), text.slice(0, 500))
  pass += 1; console.log('- ✅ EMO-PROMPT-1 情绪内外分离进入装配')
} catch (e) { fail += 1; console.log('- ❌ EMO-PROMPT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
