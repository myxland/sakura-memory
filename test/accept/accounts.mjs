#!/usr/bin/env node
/** v70 关系账本：复用承诺/边界/和解，不建新表。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { makePromise } from '../../lib/self/promises.js'
import { addBoundary } from '../../lib/self/boundaries.js'
import { startConflict } from '../../lib/self/repair.js'
import { accountSummary, accountsBrief } from '../../lib/self/accounts.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  assert(makePromise({ db: m.db, text: '明天告诉她', nowMs: now }).ok, 'promise')
  addBoundary(m.db, { text: '不翻旧账', kind: 'behavior', nowMs: now })
  startConflict(m.db, { note: '测试', nowMs: now })
  const s = accountSummary(m.db)
  assert(s.promises.open >= 1, 'open promise: ' + JSON.stringify(s))
  assert(s.boundaries >= 1, 'boundary')
  assert(s.repair?.stage, 'repair')
  const brief = accountsBrief(s)
  assert(brief.includes('承诺未兑现') && brief.includes('边界'), brief)
  pass += 1; console.log('- ✅ ACC-1 关系账本')
} catch (e) { fail += 1; console.log('- ❌ ACC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
