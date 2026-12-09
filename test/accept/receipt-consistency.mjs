#!/usr/bin/env node
/** §16.5-5（基础）：失败/待处理不得出现完成态回执。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordTaskRun, recordDecision, recordReceipt, resolveTaskContext } from '../../lib/self/task-receipts.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const bad = await m.memory.rememberAsync({ text: '' })
  assert(bad.ok === false && !bad.receipt, '空文本不得回执')
  const gated = await m.memory.rememberAsync({ text: '需要复核', memoryLevel: 'structural', reviews: [] })
  assert(gated.ok === false && !gated.receipt, '复核缺失不得回执')
  recordTaskRun(m.db, { runId: 'r1' })
  recordDecision(m.db, { runId: 'r1', decisionId: 'd1', revision: 1, value: { targets: [{ resource: 'a', field: 'x' }] } })
  recordReceipt(m.db, { runId: 'r1', resource: 'a', field: 'x', receiptId: 'r1', revision: 1, status: 'unknown' })
  assert(resolveTaskContext(m.db, { runId: 'r1' }).status === 'uncertain', 'unknown 不得 committed')
  pass += 1; console.log('- ✅ RECEIPT-1 失败/待处理不回完成态')
} catch (e) { fail += 1; console.log('- ❌ RECEIPT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
