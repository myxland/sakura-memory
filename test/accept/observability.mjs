#!/usr/bin/env node
/**
 * 运行观测、持久任务、记忆质量与成长编排接线验收（OB 系列）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { apply } from '../../lib/index.js'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'ob-seed-')))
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

function makeCtx() {
  const services = {}
  const routes = new Map()
  const handlers = new Map()
  const fake = { routeDisposed: 0 }
  services.connection = { fetch: { register: (def) => { routes.set(def.path, def); return () => { routes.delete(def.path); fake.routeDisposed += 1 } } } }
  return {
    services,
    routes,
    handlers,
    get routeDisposed() { return fake.routeDisposed },
    ctx: { get: (name) => services[name], on: (ev, fn) => { handlers.set(ev, fn); return () => handlers.delete(ev) }, effect: () => () => {}, set: () => {} },
  }
}

async function postRoute(fake, route, body) {
  const r = fake.routes.get(route)
  assert(r, `路由未注册：${route}`)
  const res = await r.fetch({ json: async () => body })
  return res.json()
}

async function freshPlugin(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ob-${label}-`))
  const fake = makeCtx()
  const config = {
    dataDir: path.join(root, 'data'),
    keystore: path.join(root, 'keys'),
    tz: 'Asia/Hong_Kong',
    identity: { name: '小樱' },
    cards: { profilePatch: path.join(root, 'patch.yml'), seedDir: SEED_DIR },
    jobPollMs: 30000,
  }
  const out = await apply(fake.ctx, config)
  return {
    root,
    fake,
    out,
    mind: out.mind,
    cleanup() {
      try { out() } catch { /* ignore */ }
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

await check('OB-1', 'createMind 暴露指标与任务运行器，操作被计量，close 停止调度', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-direct-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(mind.metrics && typeof mind.metrics.snapshot === 'function', '应暴露 metrics')
    assert(mind.jobs && typeof mind.jobs.enqueue === 'function', '应暴露 jobs')
    const r = mind.memory.remember({ text: '指标测试记忆', gist: '指标', salience: 0.5, sensitivity: 'normal' })
    assert(r.ok, JSON.stringify(r))
    mind.memory.recall({ query: '指标测试记忆', recordAccess: false })
    const t = mind.turn.begin({ text: '你好' })
    assert(t.ok, JSON.stringify(t))
    const snap = mind.metrics.snapshot()
    const names = snap.entries.map((e) => e.name)
    assert(names.includes('memory.remember'), `应有 memory.remember：${names}`)
    assert(names.includes('memory.recall'), '应有 memory.recall')
    assert(names.includes('turn.begin'), '应有 turn.begin')
    assert(names.includes('memory.remember.duration_ms'), '应有耗时观测')
    const handlers = mind.jobs.snapshot().handlers
    assert(handlers.includes('sync.drain'), `应注册 sync.drain：${handlers}`)
    const q = mind.jobs.enqueue({ kind: 'demo.ping', dedupeKey: 'one', nowMs: Date.now() })
    assert(q.ok, JSON.stringify(q))
    mind.jobs.register('demo.ping', () => ({ pong: true }))
    const run = await mind.jobs.runDue({ nowMs: Date.now(), limit: 5 })
    assert(run.ok && run.ran >= 1, JSON.stringify(run))
    assert(mind.metrics.snapshot().entries.some((e) => e.name === 'jobs.run'), '应记录 jobs.run')
    const started = mind.jobs.start({ intervalMs: 60000 })
    assert(started.ok, JSON.stringify(started))
    assert(mind.jobs.running === true, '应运行')
    mind.close()
    eq(mind.jobs.running, false, 'close 停止任务定时器')
    return `series=${snap.series_count}，调度器可入队/运行/停止`
  } finally {
    try { mind.close?.() } catch { /* ignore */ }
    try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

await check('OB-2', '诊断 metrics/timers/jobs 可读，插件调度器启动并登记 sync/channel 任务', async () => {
  const e = await freshPlugin('2')
  try {
    assert(e.out.mounted.jobs && !e.out.mounted.jobs.error, `mounted.jobs：${JSON.stringify(e.out.mounted.jobs)}`)
    const m = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'metrics' })
    assert(m.ok && m.metrics && Array.isArray(m.metrics.entries), JSON.stringify(m).slice(0, 300))
    assert(m.jobs && m.jobs.running === true, 'metrics 响应带 jobs 快照')
    const tm = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'timers' })
    assert(tm.ok && tm.jobs && tm.jobs.handlers.includes('sync.drain'), JSON.stringify(tm.jobs?.handlers))
    assert(tm.jobs.handlers.includes('channel.drain'), `应登记 channel.drain：${JSON.stringify(tm.jobs.handlers)}`)
    assert(tm.jobs.handlers.includes('growth.review'), `应登记 growth.review：${JSON.stringify(tm.jobs.handlers)}`)
    assert(tm.jobs.handlers.includes('memory.repair'), `应登记 memory.repair：${JSON.stringify(tm.jobs.handlers)}`)
    const j = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobs', limit: 20 })
    assert(j.ok && j.snapshot && Array.isArray(j.items), JSON.stringify(j).slice(0, 300))
    assert(j.items.some((x) => x.kind === 'channel.drain'), '应有 channel.drain 周期任务')
    const enq = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobEnqueue', kind: 'diagnostic.echo', payload: { n: 1 } })
    assert(enq.ok, JSON.stringify(enq))
    const run = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobRun', limit: 5 })
    assert(run.ok && Array.isArray(run.results), JSON.stringify(run).slice(0, 300))
    const j2 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobs', kind: 'diagnostic.echo', limit: 10 })
    assert(j2.items.some((x) => x.kind === 'diagnostic.echo' && x.status === 'failed'), '未注册任务应 failed')
    const j3 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobs', limit: 20 })
    assert(j3.items.some((x) => x.kind === 'growth.review'), '应已排期 growth.review')
    assert(j3.items.some((x) => x.kind === 'memory.repair'), '应已排期 memory.repair')
    return `handlers=${tm.jobs.handlers.join(',')}`
  } finally { e.cleanup() }
})

await check('OB-3', '诊断记忆反馈与质量体检闭环，不泄漏正文', async () => {
  const e = await freshPlugin('3')
  try {
    const secret = '不要出现在体检里的独特正文-QUARTZ-33'
    const r = e.mind.memory.remember({ text: secret, gist: '短概括', salience: 0.6, sensitivity: 'normal' })
    assert(r.ok, JSON.stringify(r))
    const id = r.data.id
    const bad = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryFeedback', memoryId: id, signal: 'invalid' })
    eq(bad.ok, false, '非法反馈拒绝')
    const fb = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryFeedback', memoryId: id, signal: 'wrong', note: '记错了' })
    assert(fb.ok && fb.effect === 'recorded', JSON.stringify(fb))
    const list = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryFeedbackList', memoryId: id })
    assert(list.ok && list.items.length === 1 && list.items[0].signal === 'wrong', JSON.stringify(list))
    const q = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryQuality', sampleLimit: 5 })
    assert(q.ok === true && q.feedback && q.feedback.wrong === 1, JSON.stringify(q).slice(0, 300))
    assert(Array.isArray(q.issues) && q.issues.some((x) => x.kind === 'negative_feedback'), '应报告负反馈问题')
    assert(!JSON.stringify(q).includes('QUARTZ-33'), '体检报告不应包含正文')
    return `score=${q.score} issues=${q.issues.length}`
  } finally { e.cleanup() }
})

await check('OB-4', '诊断成长提案/候选/解释/审批提交/回滚形成闭环', async () => {
  const e = await freshPlugin('4')
  try {
    const p = await postRoute(e.fake, '/api/dsh-mind/diagnostics', {
      op: 'growthPropose',
      change: { kind: 'value', value: '诚实', weight: 0.7 },
      evidence: ['evt_1'],
    })
    assert(p.ok, JSON.stringify(p))
    eq(p.item.status, 'pending', '提案待审批')
    const list = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthCandidates', status: 'pending' })
    assert(list.ok && list.items.some((x) => x.id === p.item.id && x.source === 'self_change'), JSON.stringify(list).slice(0, 400))
    const ex = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthExplain', id: p.item.id })
    assert(ex.ok && ex.canRollback === false && ex.nextStep.includes('approve'), JSON.stringify(ex))
    const ap = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'selfChangeApprove', id: p.item.id })
    assert(ap.ok, JSON.stringify(ap))
    const cm = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'selfChangeCommit', id: p.item.id })
    assert(cm.ok && cm.item.version === 1, JSON.stringify(cm))
    const ex2 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthExplain', id: p.item.id })
    assert(ex2.ok && ex2.canRollback === true, JSON.stringify(ex2))
    const hist = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthHistory' })
    assert(hist.ok && hist.items.some((x) => x.version === 1), JSON.stringify(hist).slice(0, 300))
    const rb = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthRollback', proposalId: p.item.id, reason: '验证回滚' })
    assert(rb.ok && rb.version === 2 && rb.kind === 'value', JSON.stringify(rb))
    const hist2 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthHistory' })
    assert(hist2.items.some((x) => x.version === 2 && x.kind === 'rollback'), '历史包含回滚版本')
    return '提案→审批→提交→解释→回滚链路完整'
  } finally { e.cleanup() }
})

await check('OB-5', '诊断自动成长策略/复盘与记忆修复闭环接线', async () => {
  const e = await freshPlugin('5')
  try {
    const p0 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthPolicy' })
    assert(p0.ok && p0.policy.autoLowRisk === false, JSON.stringify(p0))
    const p = await postRoute(e.fake, '/api/dsh-mind/diagnostics', {
      op: 'growthPropose',
      change: { kind: 'trait', dim: 'warmth', delta: 2, reason: '更愿意回应' },
      evidence: ['evt_1'],
    })
    assert(p.ok && p.risk === 'low', JSON.stringify(p))
    const r0 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthReview' })
    assert(r0.ok && r0.auto.selfChanges === 0, JSON.stringify(r0))
    const ps = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthPolicySet', policy: { autoLowRisk: true } })
    assert(ps.ok && ps.policy.autoLowRisk === true, JSON.stringify(ps))
    const r1 = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthReview' })
    assert(r1.ok && r1.auto.selfChanges === 1, JSON.stringify(r1))
    const h = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthHistory' })
    assert(h.ok && h.items.some((x) => x.version === 1 && x.kind === 'trait'), '自动提交进入版本历史')

    const mem = e.mind.memory.remember({ text: '诊断修复目标', gist: '诊断修复', salience: 0.5, sensitivity: 'normal' })
    assert(mem.ok, JSON.stringify(mem))
    const fb = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryFeedback', memoryId: mem.data.id, signal: 'wrong' })
    assert(fb.ok, JSON.stringify(fb))
    const gen = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryRepairGenerate' })
    assert(gen.ok && gen.created === 1, JSON.stringify(gen))
    const list = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryRepairList', status: 'pending' })
    assert(list.ok && list.items.length === 1, JSON.stringify(list))
    const rp = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryRepairPolicySet', policy: { autoArchive: true } })
    assert(rp.ok && rp.policy.autoArchive === true, JSON.stringify(rp))
    const run = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'memoryRepairRun' })
    assert(run.ok && run.applied === 1 && run.remaining === 0, JSON.stringify(run))
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(mem.data.id).lifecycle, 'archived', '修复已归档')
    return '策略→复盘自动提交；反馈→修复→归档接线正常'
  } finally { e.cleanup() }
})

await check('OB-6', 'dispose 执行全部 disposers：反注册路由并停止任务，重复调用幂等', async () => {
  const e = await freshPlugin('6')
  try {
    assert(e.fake.routes.size > 0, '路由已注册')
    eq(e.mind.jobs.running, true, '任务运行中')
    e.out()
    eq(e.fake.routes.size, 0, 'dispose 后路由已反注册')
    assert(e.fake.routeDisposed > 0, '路由 disposer 被调用')
    eq(e.mind.jobs.running, false, 'dispose 后任务停止')
    e.out()
    eq(e.fake.routes.size, 0, '重复 dispose 幂等')
    return `routes disposed=${e.fake.routeDisposed}`
  } finally { e.cleanup() }
})

await check('OB-7', '多卡 mind 自动启动任务，诊断按 cardId 隔离', async () => {
  const e = await freshPlugin('7')
  try {
    const cards = await postRoute(e.fake, '/api/dsh-mind/cards', { op: 'list' })
    assert(cards.ok && Array.isArray(cards.cards) && cards.cards.length > 0, JSON.stringify(cards).slice(0, 300))
    const cardId = cards.cards[0].id
    const cj = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'jobs', cardId, limit: 20 })
    assert(cj.ok && cj.snapshot && cj.snapshot.running === true, JSON.stringify(cj).slice(0, 300))
    assert(cj.items.some((x) => x.kind === 'growth.review'), '卡片排期 growth.review')
    assert(cj.items.some((x) => x.kind === 'memory.repair'), '卡片排期 memory.repair')
    const cp = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthPolicy', cardId })
    assert(cp.ok && cp.policy.autoMicroDrift === true && cp.policy.autoLowRisk === false, JSON.stringify(cp))
    const set = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthPolicySet', cardId, policy: { autoMicroDrift: false } })
    assert(set.ok && set.policy.autoMicroDrift === false, JSON.stringify(set))
    const gp = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'growthPolicy' })
    assert(gp.ok && gp.policy.autoMicroDrift === true, '卡片策略不影响全局')
    const cardTimers = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'timers', cardId })
    assert(cardTimers.ok && cardTimers.jobs && cardTimers.jobs.owner && cardTimers.jobs.running === true, JSON.stringify(cardTimers).slice(0, 300))
    return `card=${cardId} 独立启动并隔离诊断`
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 观测、持久任务、记忆质量与成长接线验收（OB 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
