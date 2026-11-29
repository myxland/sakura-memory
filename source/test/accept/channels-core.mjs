#!/usr/bin/env node
/** v37.1 通道内核：注册/策略/发件箱。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ChannelRegistry, normalizeInbound } from '../../lib/channels/registry.js'
import { getChannelConfig, setChannelConfig, checkOutbound, similarity } from '../../lib/channels/policy.js'
import { enqueueOutbox, markOutbox, listOutbox, sentToday, recentSentTexts } from '../../lib/channels/outbox.js'
import { createMockAdapter } from '../../lib/channels/mock.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })

await check('CH-1 默认关闭 + 干跑', () => {
  const c = getChannelConfig(m.db)
  assert(c.enabled === false, 'global')
  assert(c.channels.qq.dryRun === true, 'dry')
  const r = checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'hi' })
  assert(!r.ok && r.reason === 'global_disabled', JSON.stringify(r))
})
await check('CH-2 开启后白名单/干跑', () => {
  setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, allowlist: ['u1'], quiet: { start: '23:30', end: '08:00' } } } })
  const ok = checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'hi', nowMs: Date.parse('2026-11-29T12:00:00+08:00') })
  assert(ok.ok && ok.dryRun, JSON.stringify(ok))
  const no = checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u2', text: 'hi', nowMs: Date.parse('2026-11-29T12:00:00+08:00') })
  assert(!no.ok && no.reason === 'not_allowlisted', JSON.stringify(no))
})
await check('CH-3 静默/日额/重复/长度', () => {
  const now = Date.parse('2026-11-29T23:45:00+08:00')
  assert(checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'x', nowMs: now }).reason === 'quiet_hours', 'quiet')
  assert(checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'x', nowMs: Date.parse('2026-11-29T12:00:00+08:00'), sentToday: 99 }).reason === 'daily_cap', 'cap')
  assert(checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'x', nowMs: Date.parse('2026-11-29T12:00:00+08:00'), recentTexts: ['x'] }).reason === 'duplicate', 'dup')
  assert(checkOutbound({ db: m.db, channel: 'qq', conversationId: 'u1', text: 'x'.repeat(501), nowMs: Date.parse('2026-11-29T12:00:00+08:00') }).reason === 'text_too_long', 'len')
})
await check('CH-4 发件箱幂等/状态/计数', () => {
  const a = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'u1', text: 'hi', idempotencyKey: 'k1' })
  const b = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'u1', text: 'hi', idempotencyKey: 'k1' })
  assert(a.ok && b.duplicate === true, JSON.stringify(b))
  markOutbox(m.db, { id: a.id, status: 'sent' })
  assert(listOutbox(m.db, { channel: 'qq' }).some((x) => x.id === a.id && x.status === 'sent'), 'list')
  assert(recentSentTexts(m.db, { channel: 'qq' }).includes('hi'), 'recent')
})
await check('CH-5 注册表 + 归一化', async () => {
  const reg = new ChannelRegistry(); const mock = createMockAdapter({ id: 'qq' }); reg.register(mock)
  const r = await reg.send('qq', { conversationId: 'u1', text: 'hi' })
  assert(r.ok && mock.sent.length === 1, JSON.stringify(r))
  const n = normalizeInbound({ channel: 'qq', conversationId: 'u1', sender: { id: '1', name: 'A' }, text: 'hi' })
  assert(n.channel === 'qq' && n.sender.id === '1', JSON.stringify(n))
  assert(similarity('你好呀', '你好呀') === 1, 'sim')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
m.close?.(); fs.rmSync(root, { recursive: true, force: true })
process.exit(fail ? 1 : 0)
