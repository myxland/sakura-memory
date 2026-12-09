#!/usr/bin/env node
/** §16.5-9b：发送结果不确定 → unknown_delivery，不自动重发。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { enqueueOutbox, listOutbox, dueOutbox } from '../../lib/channels/outbox.js'
import { drainDue } from '../../lib/channels/drain.js'
import { setChannelConfig, getChannelConfig } from '../../lib/channels/policy.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: ['c1'], quiet: { start: '00:00', end: '00:00' } } } })
  const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'c1', text: '你好', idempotencyKey: 'k1', nowMs: Date.now() })
  assert(q.ok, JSON.stringify(q))
  const registry = { send: async () => ({ ok: false, unknown: true, error: 'timeout_no_ack' }) }
  const r = await drainDue({ db: m.db, registry, nowMs: Date.now() })
  assert(r.results[0]?.status === 'unknown_delivery', JSON.stringify(r))
  const rows = listOutbox(m.db, { channel: 'qq' })
  assert(rows[0]?.status === 'unknown_delivery', JSON.stringify(rows))
  assert(dueOutbox(m.db, { nowMs: Date.now() }).length === 0, '不得自动重发')
  pass += 1; console.log('- ✅ DELIVERY-1 unknown_delivery 不重发')
} catch (e) { fail += 1; console.log('- ❌ DELIVERY-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
