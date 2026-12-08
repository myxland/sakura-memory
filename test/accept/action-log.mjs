#!/usr/bin/env node
/** v70 改动流水：只追加，可回看。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { recordAction, recentActions } from '../../lib/self/action-log.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'act-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const a = recordAction(db, { kind: 'style', target: 'card:1', note: '调了话痨+1', rollback: 'styleRollback v2', nowMs: Date.now() })
  assert(a.ok, JSON.stringify(a))
  const rows = recentActions(db)
  assert(rows.length === 1 && rows[0].kind === 'style' && rows[0].rollback.includes('v2'), JSON.stringify(rows))
  pass += 1; console.log('- ✅ ACTION-1 改动流水')
} catch (e) { fail += 1; console.log('- ❌ ACTION-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
