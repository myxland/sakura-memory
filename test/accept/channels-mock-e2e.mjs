#!/usr/bin/env node
/** v38 mock 通道端到端：不联网。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { replayMock } from '../../lib/channels/mock-bridge.js'
import { listInbox } from '../../lib/channels/inbox.js'
import { listOutbox } from '../../lib/channels/outbox.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MOCK-1 入站→策略→发件箱→干跑', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = replayMock({ db: m.db, channel: 'qq', conversationId: 'private:1', text: '在吗', reply: '在', nowMs: Date.parse('2026-11-29T12:00:00+08:00') })
    assert(r.ok && r.gate.dryRun === true && r.outbox.status === 'dry_run', JSON.stringify(r))
    assert(listInbox(m.db, { channel: 'qq' }).length === 1, 'inbox')
    assert(listOutbox(m.db, { channel: 'qq' }).some((x) => x.status === 'dry_run'), 'outbox')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('MOCK-2 白名单拒绝', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = replayMock({ db: m.db, channel: 'qq', conversationId: 'private:2', text: '在吗', reply: '在', allowlist: ['private:other'], nowMs: Date.parse('2026-11-29T12:00:00+08:00') })
    assert(!r.ok && r.stage === 'policy' && r.error === 'not_allowlisted', JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
