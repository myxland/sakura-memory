#!/usr/bin/env node
/** v50 任务回执 / 交接。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordTaskRun, recordDecision, recordReceipt, resolveTaskContext } from '../../lib/self/task-receipts.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const db = m.db

check('TR-1 单目标 + committed', () => {
  recordTaskRun(db, { runId: 'r1' })
  recordDecision(db, { runId: 'r1', decisionId: 'd1', revision: 1, value: { targets: [{ resource: 'order', field: 'batch' }] } })
  recordReceipt(db, { runId: 'r1', resource: 'order', field: 'batch', receiptId: 'rc1', revision: 1, status: 'committed', value: 'cyan' })
  const r = resolveTaskContext(db, { runId: 'r1' })
  assert(r.ok && r.status === 'committed' && r.evidence.value === 'cyan', JSON.stringify(r))
})

check('TR-2 多目标 clarify', () => {
  recordDecision(db, { runId: 'r2', decisionId: 'd2', revision: 1, value: { targets: [{ resource: 'a', field: 'x' }, { resource: 'b', field: 'y' }] } })
  const r = resolveTaskContext(db, { runId: 'r2' })
  assert(!r.ok && r.status === 'clarify', JSON.stringify(r))
})

check('TR-3 冲突', () => {
  recordDecision(db, { runId: 'r3', decisionId: 'd3', revision: 2, value: { targets: [{ resource: 'a', field: 'x' }] } })
  recordReceipt(db, { runId: 'r3', resource: 'a', field: 'x', receiptId: 'rc3a', revision: 2, status: 'committed', value: 'one' })
  recordReceipt(db, { runId: 'r3', resource: 'a', field: 'x', receiptId: 'rc3b', revision: 2, status: 'committed', value: 'two' })
  const r = resolveTaskContext(db, { runId: 'r3' })
  assert(!r.ok && r.status === 'conflict', JSON.stringify(r))
})

check('TR-4 unknown / missing', () => {
  recordDecision(db, { runId: 'r4', decisionId: 'd4', revision: 1, value: { targets: [{ resource: 'a', field: 'x' }] } })
  recordReceipt(db, { runId: 'r4', resource: 'a', field: 'x', receiptId: 'rc4', revision: 1, status: 'unknown' })
  assert(resolveTaskContext(db, { runId: 'r4' }).status === 'uncertain', 'unknown')
  assert(resolveTaskContext(db, { runId: 'r-missing' }).status === 'missing_decision', 'missing')
})

m.close?.(); fs.rmSync(root, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
