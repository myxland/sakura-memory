#!/usr/bin/env node
/** v41 NapCat webhook 鉴权/入站（无网络）。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setChannelConfig, getChannelConfig, redactChannelConfig, checkOutbound } from '../../lib/channels/policy.js'
import { verifyWebhookToken } from '../../lib/channels/webhook.js'
import { normalizeOneBot } from '../../lib/channels/qq.js'
import { acceptInbound, listInbox, getInbox } from '../../lib/channels/inbox.js'
import { enqueueOutbox, markOutbox, dueOutbox } from '../../lib/channels/outbox.js'
import { autoReplyInbox, conversationHistory, replyToInbox } from '../../lib/channels/auto-reply.js'
import { drainDue, startChannelDrainTimer } from '../../lib/channels/drain.js'
import { sanitizeReply } from '../../lib/channels/sanitize.js'
import { detectFabrication } from '../../lib/channels/fabrication.js'
import { assessReply } from '../../lib/channels/quality.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('NC-1 token 未配置拒绝', () => {
  const db = { prepare: () => ({ get: () => null }) }
  const r = verifyWebhookToken({ db, channel: 'qq', headers: {} })
  assert(!r.ok && r.reason === 'webhook_token_not_configured', JSON.stringify(r))
})
check('NC-2 token 校验 + OneBot 归一', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { channels: { qq: { enabled: true, dryRun: true, webhookToken: 'secret', allowlist: ['private:42'] } } })
    assert(getChannelConfig(m.db).channels.qq.enabled, 'config')
    assert(verifyWebhookToken({ db: m.db, headers: { 'x-dsh-token': 'secret' } }).ok, 'ok')
    assert(!verifyWebhookToken({ db: m.db, headers: { 'x-dsh-token': 'bad' } }).ok, 'bad')
    const ev = normalizeOneBot({ message_type: 'private', user_id: 42, raw_message: '在吗', sender: { nickname: 'A' } })
    assert(ev.channel === 'qq' && ev.conversationId === 'private:42' && ev.text === '在吗', JSON.stringify(ev))
    const a = acceptInbound(m.db, ev, { nowMs: Date.now() })
    const b = acceptInbound(m.db, ev, { nowMs: Date.now() })
    assert(a.ok && b.duplicate === true, JSON.stringify({ a, b }))
    assert(listInbox(m.db, { channel: 'qq' }).length === 1, 'inbox')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-3 出站失败重试/退避', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:42', text: 'x', maxAttempts: 3 })
    const r1 = markOutbox(m.db, { id: q.id, status: 'failed', error: 'http_500' })
    assert(r1.status === 'retry' && r1.attempts === 1 && r1.nextRetryAt, JSON.stringify(r1))
    assert(dueOutbox(m.db, { nowMs: Date.now() + 60000 }).some((x) => x.id === q.id), 'due now')
    const r2 = markOutbox(m.db, { id: q.id, status: 'failed', error: 'http_500' })
    assert(r2.status === 'retry' && r2.attempts === 2, JSON.stringify(r2))
    const r3 = markOutbox(m.db, { id: q.id, status: 'failed', error: 'http_500' })
    assert(r3.status === 'failed' && r3.attempts === 3, JSON.stringify(r3))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('NC-4 自动回复骨架干跑', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [] } } })
    const ev = normalizeOneBot({ message_type: 'private', user_id: 42, raw_message: '在吗', sender: { nickname: 'A' } })
    acceptInbound(m.db, ev, { nowMs: Date.now() })
    const reg = { send: async () => ({ ok: true, message_id: 1 }) }
    const r = await autoReplyInbox({ db: m.db, registry: reg, generate: async () => '在的', nowMs: Date.now() })
    assert(r.ok && r.ran === 1 && r.results[0].dryRun === true, JSON.stringify(r))
    assert(listInbox(m.db, { status: 'dry_run' }).length === 1, 'inbox dry_run')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-5 token 脱敏 + 深度合并不丢', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { channels: { qq: { enabled: true, webhookToken: 'secret' } } })
    const r = redactChannelConfig(getChannelConfig(m.db))
    assert(r.channels.qq.webhookTokenSet === true && !('webhookToken' in r.channels.qq), JSON.stringify(r.channels.qq))
    setChannelConfig(m.db, { channels: { qq: { ...r.channels.qq, dailyCap: 5 } } })
    assert(getChannelConfig(m.db).channels.qq.webhookToken === 'secret', 'token lost')
    assert(getChannelConfig(m.db).channels.qq.dailyCap === 5, 'cap')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-6 失败回执保存', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:42', text: 'x' })
    markOutbox(m.db, { id: q.id, status: 'failed', error: 'http_500', detail: { ok: false, error: 'http_500', status: 500 } })
    const row = m.db.prepare('SELECT last_result_json FROM channels_outbox WHERE id = ?').get(q.id)
    assert(row && JSON.parse(row.last_result_json).status === 500, String(row?.last_result_json))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-7 入站重放去重', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const ev = normalizeOneBot({ message_type: 'private', user_id: 42, message_id: 9001, raw_message: '在吗', sender: { nickname: 'A' } })
    for (let i = 0; i < 5; i += 1) acceptInbound(m.db, ev, { nowMs: Date.now() })
    assert(listInbox(m.db, { channel: 'qq' }).length === 1, 'replay')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-8 100 次重放压力', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const ev = normalizeOneBot({ message_type: 'private', user_id: 42, message_id: 9002, raw_message: '压力', sender: { nickname: 'A' } })
    for (let i = 0; i < 100; i += 1) acceptInbound(m.db, ev, { nowMs: Date.now() })
    assert(listInbox(m.db, { channel: 'qq' }).length === 1, 'pressure')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-9 自动回复重复内容拦截', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    for (const mid of [1, 2]) acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 42, message_id: mid, raw_message: '在吗' + mid, sender: { nickname: 'A' } }), { nowMs: Date.now() })
    const reg = { send: async () => ({ ok: true }) }
    const r = await autoReplyInbox({ db: m.db, registry: reg, generate: async () => '在的', nowMs: Date.now() })
    assert(r.ran === 2 && r.results.filter((x) => x.ok === false && x.reason === 'duplicate').length >= 1, JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-10 多会话并发限流', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    for (let u = 0; u < 10; u += 1) for (let k = 0; k < 2; k += 1) acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 100 + u, message_id: u * 10 + k, raw_message: '消息' + u + '-' + k, sender: { nickname: 'U' + u } }), { nowMs: Date.now() })
    const reg = { send: async () => ({ ok: true }) }
    const r = await autoReplyInbox({ db: m.db, registry: reg, generate: async (item) => '回复' + item.id, limit: 3, nowMs: Date.now() })
    assert(r.ran === 3, JSON.stringify(r))
    assert(listInbox(m.db, { status: 'new' }).length === 17, 'remaining')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-11 长度上限', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, maxReplyChars: 20, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const g = checkOutbound({ db: m.db, channel: 'qq', conversationId: 'private:1', text: 'x'.repeat(21), nowMs: Date.now() })
    assert(!g.ok && g.reason === 'text_too_long' && g.maxChars === 20, JSON.stringify(g))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-12 自动回复带会话历史', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    for (const [mid, text] of [[11, '第一句'], [12, '第二句']]) acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 55, message_id: mid, raw_message: text, sender: { nickname: 'A' } }), { nowMs: Date.now() })
    const histories = []
    const reg = { send: async () => ({ ok: true }) }
    await autoReplyInbox({ db: m.db, registry: reg, limit: 2, generate: async (item, ctx) => { histories.push(ctx.history); return '回复:' + item.id }, nowMs: Date.now() })
    assert(histories.length === 2 && histories[1].some((x) => x.text === '第一句'), JSON.stringify(histories))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-13 上下文预算', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    for (let i = 0; i < 5; i += 1) acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 66, message_id: 200 + i, raw_message: '长消息'.repeat(20) + i, sender: { nickname: 'A' } }), { nowMs: Date.now() + i })
    const h = conversationHistory(m.db, { channel: 'qq', conversationId: 'private:66', maxChars: 120 })
    const total = h.reduce((n, x) => n + x.text.length, 0)
    assert(total <= 120, 'total=' + total)
    assert(h[h.length - 1].text.includes('4'), JSON.stringify(h))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-14 跨重启历史', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const dir = path.join(root, 'd'); const ks = path.join(root, 'k')
  const m1 = createMind({ dataDir: dir, keystore: ks, tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m1.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, autoReply: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    acceptInbound(m1.db, normalizeOneBot({ message_type: 'private', user_id: 77, message_id: 501, raw_message: '跨重启', sender: { nickname: 'A' } }), { nowMs: Date.now() })
    m1.close?.()
    const m2 = createMind({ dataDir: dir, keystore: ks, tz: 'Asia/Hong_Kong' })
    try {
      const h = conversationHistory(m2.db, { channel: 'qq', conversationId: 'private:77' })
      assert(h.some((x) => x.text === '跨重启'), JSON.stringify(h))
    } finally { m2.close?.() }
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-15 真实失败回执整链路', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: [], quiet: { start: '00:00', end: '00:00' }, dailyCap: 10 } } })
    const inb = acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 88, message_id: 502, raw_message: 'hi', sender: { nickname: 'A' } }), { nowMs: Date.now() })
    const reg = { send: async () => ({ ok: false, error: 'napcat_http_500', status: 500 }) }
    const r = await replyToInbox({ db: m.db, registry: reg, inboxId: inb.id, text: '回复', nowMs: Date.now() })
    assert(r.ok === false && r.error === 'napcat_http_500', JSON.stringify(r))
    const inbox = getInbox(m.db, inb.id)
    assert(inbox.status === 'reply_failed', JSON.stringify(inbox))
    const out = m.db.prepare('SELECT status, last_result_json FROM channels_outbox').get()
    assert(out.status === 'retry' && JSON.parse(out.last_result_json).status === 500, JSON.stringify(out))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('NC-16 drain 到期干跑', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:1', text: 'x' })
    markOutbox(m.db, { id: q.id, status: 'failed', error: '500' })
    const r = await drainDue({ db: m.db, registry: { healthOf: () => ({ ok: true }), send: async () => ({ ok: true }) }, nowMs: Date.now() + 60000 })
    assert(r.ran === 1 && r.results[0].dryRun === true, JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('NC-17 drain 降级跳过', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:1', text: 'x' })
    const r = await drainDue({ db: m.db, registry: { healthOf: () => ({ ok: false }), send: async () => ({ ok: true }) }, nowMs: Date.now() })
    assert(r.ran === 1 && r.results[0].skipped === true, JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('NC-18 定时器运行时', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, autoDrain: true, channels: { qq: { enabled: true, dryRun: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const q = enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:1', text: 'timer' })
    const timer = startChannelDrainTimer({ db: m.db, registry: { healthOf: () => ({ ok: true }), send: async () => ({ ok: true }) }, intervalMs: 50, limit: 1 })
    await new Promise((r) => setTimeout(r, 150))
    timer.stop()
    const row = m.db.prepare('SELECT status FROM channels_outbox WHERE id = ?').get(q.id)
    assert(row.status === 'dry_run', JSON.stringify(row))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('NC-19 双通道故障隔离', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const quiet = { start: '00:00', end: '00:00' }
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: [], quiet }, wechat: { enabled: true, dryRun: true, allowlist: [], quiet } } })
    enqueueOutbox(m.db, { channel: 'qq', conversationId: 'private:1', text: 'qq' })
    enqueueOutbox(m.db, { channel: 'wechat', conversationId: 'wx:1', text: 'wx' })
    const reg = { healthOf: () => ({ ok: true }), send: async (id) => { if (id === 'qq') throw new Error('qq_down'); return { ok: true } } }
    const r = await drainDue({ db: m.db, registry: reg, nowMs: Date.now() })
    assert(r.ran === 2, JSON.stringify(r))
    assert(r.results.some((x) => x.ok === false && String(x.error).includes('qq_down')), JSON.stringify(r.results))
    assert(r.results.some((x) => x.dryRun === true), JSON.stringify(r.results))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-20 外发清洗舞台动作', () => {
  assert(sanitizeReply('（微微皱眉）那别人说没事，你自己觉得呢？') === '那别人说没事，你自己觉得呢？', 'paren')
  assert(sanitizeReply('*叹气* 我在') === '我在', 'star')
  assert(sanitizeReply('听起来很累') === '听起来很累', 'plain')
})

check('NC-21 编造/舞台动作检测', () => {
  assert(detectFabrication('（微微皱眉）那别人说没事，你自己觉得呢？').risk === true, 'bracket')
  assert(detectFabrication('*叹气* 我在').risk === true, 'star')
  assert(detectFabrication('听起来很累，我在').risk === false, 'plain')
})

check('NC-22 编造风险拦截', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, blockFabrication: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const inb = acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 99, message_id: 700, raw_message: 'hi', sender: { nickname: 'A' } }), { nowMs: Date.now() })
    const r = await replyToInbox({ db: m.db, registry: { send: async () => ({ ok: true }) }, inboxId: inb.id, text: '你好（皱眉）', nowMs: Date.now() })
    assert(r.ok === false && r.reason === 'fabrication_risk', JSON.stringify(r))
    assert(getInbox(m.db, inb.id).status === 'fabrication_blocked', 'status')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('NC-23 质量检查/质量闸门', async () => {
  assert(assessReply('').ok === false, 'empty')
  assert(assessReply('你好？你还好吗？还有呢？').issues.includes('too_many_questions'), 'questions')
  assert(assessReply('作为一个AI，我理解').issues.includes('assistant_voice'), 'voice')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    setChannelConfig(m.db, { enabled: true, channels: { qq: { enabled: true, dryRun: true, qualityGate: true, allowlist: [], quiet: { start: '00:00', end: '00:00' } } } })
    const inb = acceptInbound(m.db, normalizeOneBot({ message_type: 'private', user_id: 101, message_id: 701, raw_message: 'hi', sender: { nickname: 'A' } }), { nowMs: Date.now() })
    const r = await replyToInbox({ db: m.db, registry: { send: async () => ({ ok: true }) }, inboxId: inb.id, text: '作为一个AI，我理解', nowMs: Date.now() })
    assert(r.ok === false && r.reason === 'quality_blocked', JSON.stringify(r))
    assert(getInbox(m.db, inb.id).status === 'quality_blocked', 'status')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
