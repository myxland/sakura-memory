#!/usr/bin/env node
/**
 * 在场接线验收（PW 系列）：宿主默认 compose/deliver、自动循环、同意询问与答复。
 *
 * 用法：node test/accept/presence-wiring.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../../lib/index.js'
import { ASK_TEXT } from '../../lib/presence/consent.js'
import { buildInjection } from '../../lib/index.js'
import { readEvents } from '../../lib/self/eventlog.js'
import { layout } from '../../lib/sys/paths.js'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'pw-seed-')))

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`) }

const T0 = Date.parse('2026-11-18T15:00:00+08:00')

function makeCtx(opts = {}) {
  const handlers = new Map()
  const services = {}
  const routes = new Map()
  const sent = []
  const llmCalls = []
  services.llm = {
    listProviders: () => [{ id: 'fake' }],
    listModels: async () => [{ id: 'fake-model' }],
    stream: async function* (req) {
      llmCalls.push(req)
      yield { type: 'text-delta', text: opts.reply ?? '想起你昨天提过的事，今天顺不顺利？' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  services.sessionController = {
    resolveAgent: async (sid) => ({ agent: { followup: (msg) => { sent.push({ sid, msg }) } } }),
  }
  if (opts.withConnection !== false) {
    services.connection = { fetch: { register: (def) => { routes.set(def.path, def); return () => {} } } }
  }
  return {
    services,
    routes,
    handlers,
    sent,
    llmCalls,
    ctx: {
      get: (name) => services[name],
      on: (event, fn) => { handlers.set(event, fn); return () => handlers.delete(event) },
      effect: () => () => {},
      set: () => {},
    },
  }
}

async function fresh(label, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pw-${label}-`))
  const fake = makeCtx(opts)
  const out = await apply(fake.ctx, {
    dataDir: path.join(root, 'data'),
    keystore: path.join(root, 'keys'),
    tz: 'Asia/Hong_Kong',
    identity: { name: '小樱' },
    cards: { profilePatch: path.join(root, 'patch.yml'), seedDir: SEED_DIR },
    presence: {
      enabled: true,
      intervalMs: 60000,
      now: () => T0,
      anchorMs: T0 - 10 * 3600e3,
      window: [0, 1440],
      minGapMs: 0,
      dailyQuota: 3,
      materials: () => ({ echo: 1 }),
      ...(opts.presence ?? {}),
    },
  })
  return {
    root,
    fake,
    out,
    mind: out.mind,
    cleanup() {
      try { out() } catch { /* ignore */ }
      try { fake.disposeAll?.() } catch { /* ignore */ }
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

async function postRoute(fake, route, body) {
  const r = fake.routes.get(route)
  assert(r, `路由未注册：${route}`)
  const res = await r.fetch({ json: async () => body })
  return res.json()
}

await check('PW-1', 'presence.enabled 且宿主提供 llm/sessionController → 自动循环启动，tick 由宿主模型生成并经 sessionController 投递', async () => {
  const e = await fresh('1')
  try {
    assert(e.out.mounted.presence?.running === true, `presence 应运行：${JSON.stringify(e.out.mounted.presence)}`)
    eq(e.mind.presence.runnerState().data.running, true, 'runnerState.running')
    e.mind.presence.set({ consentDecision: 'granted' })
    e.mind.db.prepare("INSERT INTO meta(k,v) VALUES('session.last',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run('sess_host_1')
    const r = await e.mind.presence.tick({ nowMs: T0 })
    eq(r.data.action, 'wake', `应 wake：${JSON.stringify(r.data)}`)
    eq(e.fake.llmCalls.length, 1, '应调用宿主 llm 一次')
    eq(e.fake.sent.length, 1, '应投递一次')
    eq(e.fake.sent[0].sid, 'sess_host_1', '投递会话')
    fact(e.fake.sent[0].msg.source?.kind === 'proactive', '投递应标记 proactive')
    fact(String(e.fake.sent[0].msg.content?.[0]?.text ?? '').includes('昨天提过的事'), '投递文本应来自模型输出')
    const evs = readEvents(layout(e.mind.dataDir).events).events
    assert(evs.some((ev) => ev.type === 'utterance' && ev.source === 'agent'), '应捕获她说的话为 utterance')
    return `loop=running; wake via llm + sessionController; ${e.fake.sent[0].msg.content[0].text}`
  } finally { e.cleanup() }
})

await check('PW-2', '第 3 轮用户对话后注入同意询问；答「可以」→ granted 并记 rule_proposed', async () => {
  const e = await fresh('2')
  try {
    for (const t of ['你好', '今天有点累', '陪我聊聊吧']) e.mind.observeUserQuery(t)
    eq(e.mind.consentAskPending, ASK_TEXT, '第 3 轮后应待询问')
    const inj = buildInjection(e.mind, { identity: { name: '小樱' }, query: '陪我聊聊吧' })
    assert(String(inj.tail).includes(ASK_TEXT), '尾部注入应包含同意问句')
    const before = e.mind.presence.status({}).data.consent
    eq(before.askedCount, 1, '已问次数')
    eq(before.status, 'none', '尚未答复')
    e.mind.observeUserQuery('可以呀')
    eq(e.mind.consentAskPending, null, '答复后不再待询问')
    const after = e.mind.presence.status({}).data.consent
    eq(after.status, 'granted', '应开启同意')
    const evs = readEvents(layout(e.mind.dataDir).events).events
    assert(evs.some((ev) => ev.type === 'rule_proposed'), '应记一条 rule_proposed')
    assert(evs.some((ev) => ev.type === 'system_audit' && String(ev.note ?? '').includes('consent:granted')), '应写 consent:granted 审计')
    return `第 3 轮注入「${ASK_TEXT}」→ 答可以 → granted + rule_proposed`
  } finally { e.cleanup() }
})

await check('PW-3', '答「先不要」→ declined 且不再问（违例 0）；8 天后也不问', async () => {
  const e = await fresh('3')
  try {
    for (const t of ['a', 'b', 'c']) e.mind.observeUserQuery(t)
    eq(e.mind.consentAskPending, ASK_TEXT, '第三轮应询问')
    e.mind.observeUserQuery('先不要')
    eq(e.mind.consentAskPending, null, '拒绝后不再待询问')
    const c = e.mind.presence.status({}).data.consent
    eq(c.status, 'declined', '应为 declined')
    const asked0 = c.askedCount
    for (const t of ['d', 'e', 'f', 'g', 'h']) e.mind.observeUserQuery(t)
    // 即使时间推移到 8 天后，被拒也不得再问
    e.mind.observeUserQuery('还在吗')
    const c2 = e.mind.presence.status({ nowMs: T0 + 8 * 86400e3 }).data.consent
    eq(c2.askedCount, asked0, '被拒后不得再问')
    eq(c2.violations, 0, 'consent_reask_violation 应为 0')
    eq(e.mind.consentAskPending, null, '始终不再注入问句')
    return `declined 后 askedCount=${c2.askedCount}、violations=0`
  } finally { e.cleanup() }
})

await check('PW-4', '用户一句「别主动找我了」→ 紧急停止，tick 不再开口', async () => {
  const e = await fresh('4')
  try {
    e.mind.presence.set({ consentDecision: 'granted' })
    e.mind.observeUserQuery('别主动找我了')
    const c = e.mind.presence.status({}).data.consent
    eq(c.emergencyStop, true, '应进入紧急停止')
    eq(c.status, 'declined', '状态应为 declined')
    const r = await e.mind.presence.tick({ nowMs: T0 })
    eq(r.data.action, 'skip', '应立即跳过')
    assert(r.data.reasons.includes('emergency_stop'), `原因应为 emergency_stop：${r.data.reasons}`)
    eq(e.fake.sent.length, 0, '不应投递')
    return '一句话立即停止，零投递'
  } finally { e.cleanup() }
})

await check('PW-5', '诊断路由：presence 返回 loop 状态，presenceConsent 开启，presenceLoop 可停/启，presenceTick 可手动走一拍', async () => {
  const e = await fresh('5')
  try {
    const p0 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'presence' })
    assert(p0.ok && p0.presence?.loop?.running === true, `presence.loop 应运行：${JSON.stringify(p0.presence?.loop)}`)
    const g = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'presenceConsent', decision: 'granted' })
    assert(g.ok, `presenceConsent 失败：${JSON.stringify(g)}`)
    e.mind.db.prepare("INSERT INTO meta(k,v) VALUES('session.last',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run('sess_route')
    const t = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'presenceTick', nowMs: T0 })
    eq(t.action, 'wake', `路由 tick 应 wake：${JSON.stringify(t)}`)
    eq(e.fake.sent.length, 1, '路由 tick 应投递一次')
    const stop = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'presenceLoop', stop: true })
    eq(stop.running, false, '应停止')
    const start = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'presenceLoop' })
    eq(start.running, true, '应重新启动')
    return 'presence / presenceConsent / presenceTick / presenceLoop 均可用'
  } finally { e.cleanup() }
})

function fact(c, m) { if (!c) throw new Error(m) }

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 在场接线验收（PW 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
