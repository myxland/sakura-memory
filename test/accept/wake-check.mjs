#!/usr/bin/env node
/** v70 醒来自检：只读人格/摘要/承诺，输出结论。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { wakeCheck } from '../../lib/self/wake-check.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wake-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const r = wakeCheck(m, { nowMs: Date.now() })
  assert(r.text.includes('【醒来自检】'), r.text)
  assert(r.verdict.includes('可以开始') || r.verdict.includes('先别干活'), r.verdict)
  assert(Array.isArray(r.checks) && r.checks.length >= 3, 'checks')
  pass += 1; console.log('- ✅ WAKE-1 醒来自检')
} catch (e) { fail += 1; console.log('- ❌ WAKE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
