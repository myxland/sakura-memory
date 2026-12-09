#!/usr/bin/env node
/** P-04：场景 register 进入装配提示。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scenep-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '今天好累，想哭' })
  const text = String(inj.state ?? '') + String(inj.tail ?? '')
  assert(text.includes('场景') && text.includes('comfort'), text.slice(0, 600))
  assert(text.includes('先别给建议') || text.includes('先陪着'), text.slice(0, 600))
  pass += 1; console.log('- ✅ SCENE-PROMPT-1 安慰场景进入装配')
} catch (e) { fail += 1; console.log('- ❌ SCENE-PROMPT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
