#!/usr/bin/env node
/** v70 冲突提醒：只读承诺/边界/和解。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { makePromise } from '../../lib/self/promises.js'
import { addBoundary } from '../../lib/self/boundaries.js'
import { startConflict } from '../../lib/self/repair.js'
import { conflictState, conflictBrief } from '../../lib/self/conflict.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  for (let i = 0; i < 3; i += 1) makePromise({ db: m.db, text: '承诺' + i, dueAt: now - 86400_000, nowMs: now })
  startConflict(m.db, { note: '冷战', nowMs: now })
  const s = conflictState(m.db, { nowMs: now })
  assert(s.active && s.overdue >= 3, JSON.stringify(s))
  const brief = conflictBrief(s)
  assert(brief.includes('【冲突】') && brief.includes('承诺'), brief)
  pass += 1; console.log('- ✅ CONFLICT-1 冲突提醒')
} catch (e) { fail += 1; console.log('- ❌ CONFLICT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
