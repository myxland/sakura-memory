#!/usr/bin/env node
/**
 * 后台任务队列验收（JB 系列）：幂等入队、成功/失败/退避、周期任务、租约回收与观测。
 */
import { openDatabase } from '../../lib/db/db.js'
import { createMetrics } from '../../lib/ops/metrics.js'
import {
  createJobRunner,
  enqueueJob,
  claimDueJobs,
  recoverExpiredJobs,
  listJobs,
  jobStats,
  pruneJobs,
  JOB_DEFAULTS,
} from '../../lib/jobs/runner.js'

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

function fresh() {
  const db = openDatabase({ file: ':memory:' })
  return { db, cleanup() { try { db.close() } catch { /* ignore */ } } }
}
const T = Date.parse('2026-12-23T10:00:00+08:00')

await check('JB-1', '入队幂等与 payload 不外露到列表', async () => {
  const e = fresh()
  try {
    const a = enqueueJob(e.db, { kind: 'demo.one', dedupeKey: 'k1', payload: { secret: 'x' }, nowMs: T })
    const b = enqueueJob(e.db, { kind: 'demo.one', dedupeKey: 'k1', payload: { secret: 'y' }, nowMs: T })
    assert(a.ok && b.ok, JSON.stringify({ a, b }))
    eq(b.duplicate, true, '重复入队')
    eq(a.id, b.id, '同任务 id')
    const list = listJobs(e.db, { limit: 10 })
    eq(list.length, 1, '任务数')
    eq(list[0].payload, undefined, '列表默认不带 payload')
    const withP = listJobs(e.db, { includePayload: true })
    eq(withP[0].payload.secret, 'x', '显式请求才带 payload')
    const badKind = enqueueJob(e.db, { kind: 'bad kind!', nowMs: T })
    eq(badKind.ok, false, '非法 kind')
    const big = enqueueJob(e.db, { kind: 'demo.big', payload: { x: 'a'.repeat(JOB_DEFAULTS.maxPayloadBytes + 1) }, nowMs: T })
    eq(big.ok, false, '超大 payload')
    return '同键幂等；列表默认脱敏 payload；非法/超大入队被拒'
  } finally { e.cleanup() }
})

await check('JB-2', 'runDue 执行 handler，结果与指标记录', async () => {
  const e = fresh()
  try {
    const metrics = createMetrics({ now: () => T })
    const runner = createJobRunner({ db: e.db, now: () => T, metrics, owner: 'test' })
    const seen = []
    runner.register('demo.echo', async (payload, ctx) => {
      seen.push({ payload, id: ctx.id, attempts: ctx.attempts })
      return { echoed: payload.value, ok: true }
    })
    const q = runner.enqueue({ kind: 'demo.echo', payload: { value: 42 }, nowMs: T })
    assert(q.ok, JSON.stringify(q))
    const r = await runner.runDue({ nowMs: T })
    eq(r.ran, 1, '执行数量')
    eq(r.results[0].status, 'succeeded', '任务状态')
    eq(seen.length, 1, 'handler 调用')
    eq(seen[0].payload.value, 42, 'payload 传递')
    const list = runner.list({ status: 'succeeded' })
    eq(list[0].result.echoed, 42, '结果落库')
    const snap = metrics.snapshot()
    assert(snap.entries.some((x) => x.name === 'jobs.run' && x.labels.kind === 'demo.echo'), '应有 jobs.run 指标')
    eq(runner.stats().counts.succeeded, 1, '统计')
    return `echo=${seen[0].payload.value}，指标已记录`
  } finally { e.cleanup() }
})

await check('JB-3', '一次性任务失败指数退避；达到 max_attempts 进入 failed', async () => {
  const e = fresh()
  try {
    const runner = createJobRunner({ db: e.db, now: () => T, backoffBaseMs: 1000, owner: 'test' })
    let calls = 0
    runner.register('demo.fail', async () => { calls += 1; throw new Error('boom') })
    runner.enqueue({ kind: 'demo.fail', maxAttempts: 2, nowMs: T })
    const r1 = await runner.runDue({ nowMs: T })
    eq(r1.results[0].status, 'pending', '第一次重试挂起')
    eq(r1.results[0].nextRunAt, T + 1000, '退避 1s')
    const early = await runner.runDue({ nowMs: T + 500 })
    eq(early.ran, 0, '未到退避时间不执行')
    const r2 = await runner.runDue({ nowMs: T + 1000 })
    eq(r2.results[0].status, 'failed', '第二次达到上限失败')
    eq(calls, 2, '实际调用次数')
    eq(jobStats(e.db, { nowMs: T + 1000 }).counts.failed, 1, 'failed 统计')
    return '失败 → 1s 退避 → 达到上限 failed'
  } finally { e.cleanup() }
})

await check('JB-4', '周期任务完成后回到 pending 并按周期重复', async () => {
  const e = fresh()
  try {
    const runner = createJobRunner({ db: e.db, now: () => T, owner: 'test' })
    let n = 0
    runner.register('demo.tick', async () => ({ n: ++n }))
    runner.enqueue({ kind: 'demo.tick', repeatMs: 5000, nowMs: T })
    const a = await runner.runDue({ nowMs: T })
    eq(a.results[0].status, 'pending', '周期任务仍 pending')
    eq(a.results[0].nextRunAt, T + 5000, '下次时间')
    const b = await runner.runDue({ nowMs: T + 5000 })
    eq(b.ran, 1, '周期到点再次运行')
    eq(n, 2, 'handler 调用 2 次')
    const dup = runner.enqueue({ kind: 'demo.tick', repeatMs: 5000, nowMs: T + 5001 })
    eq(dup.duplicate, true, '周期任务同 kind 默认去重')
    return '周期 5s 重复执行；不产生重复任务'
  } finally { e.cleanup() }
})

await check('JB-5', '租约过期回收：重新入 pending 并保留错误原因', async () => {
  const e = fresh()
  try {
    const q = enqueueJob(e.db, { kind: 'demo.lease', nowMs: T })
    assert(q.ok, JSON.stringify(q))
    const c1 = claimDueJobs(e.db, { nowMs: T, owner: 'worker-a', leaseMs: 2000, limit: 1 })
    eq(c1.length, 1, '认领 1 个')
    eq(c1[0].status, 'running', 'running')
    eq(c1[0].attempts, 1, 'attempts 递增')
    const none = claimDueJobs(e.db, { nowMs: T + 500, owner: 'worker-b', leaseMs: 2000, limit: 1 })
    eq(none.length, 0, '租约内不可抢占')
    const rec = recoverExpiredJobs(e.db, { nowMs: T + 2001 })
    eq(rec.recovered, 1, '回收 1 个')
    const [job] = listJobs(e.db, { limit: 1 })
    eq(job.status, 'pending', '回到 pending')
    eq(job.lastError, 'lease_expired', '保留错误')
    const c2 = claimDueJobs(e.db, { nowMs: T + 2001 + 10000, owner: 'worker-b', leaseMs: 2000, limit: 1 })
    eq(c2.length, 1, '退避后可再次认领')
    eq(c2[0].attempts, 2, 'attempts 累计')
    return '租约过期回收，退避后可再次认领'
  } finally { e.cleanup() }
})

await check('JB-6', '未知 kind 直接 failed；取消未执行任务', async () => {
  const e = fresh()
  try {
    const runner = createJobRunner({ db: e.db, now: () => T, owner: 'test' })
    const q1 = runner.enqueue({ kind: 'demo.unknown', nowMs: T })
    const r = await runner.runDue({ nowMs: T })
    eq(r.results[0].status, 'failed', '未知 kind failed')
    eq(r.results[0].error, 'unknown_job_kind', '原因')
    const q2 = runner.enqueue({ kind: 'demo.cancel', nowMs: T })
    const c = runner.cancel(q2.id)
    assert(c.ok && c.status === 'cancelled', JSON.stringify(c))
    const c2 = runner.cancel(q2.id)
    eq(c2.ok, false, '不可重复取消')
    eq(jobStats(e.db, { nowMs: T }).counts.cancelled, 1, '取消计数')
    return '未知 kind 失败；pending 可取消'
  } finally { e.cleanup() }
})

await check('JB-7', '终态任务按保留期与总量上限清理，不影响待执行任务', async () => {
  const e = fresh()
  try {
    const runner = createJobRunner({ db: e.db, now: () => T, owner: 'test' })
    runner.register('demo.prune', async () => ({ ok: true }))
    runner.enqueue({ kind: 'demo.prune', dedupeKey: 'old', nowMs: T })
    await runner.runDue({ nowMs: T })
    const pending = runner.enqueue({ kind: 'demo.prune', dedupeKey: 'pending', runAt: T + 30 * 86400e3, nowMs: T })
    assert(pending.ok, JSON.stringify(pending))
    const p1 = pruneJobs(e.db, { nowMs: T + 8 * 86400e3, finishedMs: 7 * 86400e3, maxFinished: 100 })
    eq(p1.deleted, 1, '过期 succeeded 被清理')
    eq(listJobs(e.db, { status: 'pending' }).length, 1, 'pending 不清理')
    for (let i = 0; i < 3; i += 1) {
      runner.enqueue({ kind: 'demo.prune', dedupeKey: `new-${i}`, nowMs: T + 9 * 86400e3 + i })
      await runner.runDue({ nowMs: T + 9 * 86400e3 + i })
    }
    const p2 = runner.prune({ nowMs: T + 9 * 86400e3 + 10, finishedMs: 30 * 86400e3, maxFinished: 1 })
    assert(p2.ok, JSON.stringify(p2))
    eq(p2.deleted, 2, '超过终态上限被清理')
    eq(listJobs(e.db, { status: 'succeeded' }).length, 1, '保留最新一条')
    eq(listJobs(e.db, { status: 'pending' }).length, 1, '待执行仍在')
    return '保留期与上限清理正常'
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 后台任务队列验收（JB 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
