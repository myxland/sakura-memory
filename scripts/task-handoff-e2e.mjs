#!/usr/bin/env node
/** v51 任务回执端到端：记录选择/回执 → 新连接 resolve。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../lib/api.js'
import { recordTaskRun, recordDecision, recordReceipt, resolveTaskContext } from '../lib/self/task-receipts.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-'))
const runId = 'e2e_' + Date.now()
const d1 = createMind({ dataDir: path.join(root, 'a'), keystore: path.join(root, 'k1'), tz: 'Asia/Hong_Kong' })
recordTaskRun(d1.db, { runId, title: '交接演示' })
recordDecision(d1.db, { runId, decisionId: 'decision-1', revision: 1, value: { targets: [{ resource: 'order', field: 'batch' }] } })
recordReceipt(d1.db, { runId, resource: 'order', field: 'batch', receiptId: 'r1', revision: 1, status: 'committed', value: 'cyan' })
recordDecision(d1.db, { runId, decisionId: 'decision-2', revision: 2, value: { targets: [{ resource: 'order', field: 'batch' }] } })
recordReceipt(d1.db, { runId, resource: 'order', field: 'batch', receiptId: 'r2', revision: 2, status: 'committed', value: 'amber' })
d1.close?.()

const d2 = createMind({ dataDir: path.join(root, 'a'), keystore: path.join(root, 'k1'), tz: 'Asia/Hong_Kong' })
const r = resolveTaskContext(d2.db, { runId })
d2.close?.()
fs.rmSync(root, { recursive: true, force: true })
const ok = r.status === 'committed' && r.evidence?.value === 'amber'
console.log(JSON.stringify({ ok, status: r.status, evidence: r.evidence }, null, 2))
process.exit(ok ? 0 : 1)
