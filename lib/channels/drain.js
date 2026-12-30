/** v41 到期发件箱 drain：统一 route 与任务调度器。 */
import { dueOutbox, markOutbox, sentToday, recentSentTexts } from './outbox.js'
import { checkOutbound, getChannelConfig } from './policy.js'
import { createJobRunner } from '../jobs/runner.js'

export async function drainDue({ db, registry, nowMs, limit = 20 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const items = dueOutbox(db, { nowMs: now, limit })
  const out = []
  for (const item of items) {
    const health = registry?.healthOf ? registry.healthOf(item.channel) : null
    if (health && health.ok === false) { out.push({ id: item.id, ok: false, skipped: true, error: 'adapter_degraded' }); continue }
    const gate = checkOutbound({ db, channel: item.channel, conversationId: item.conversation_id, text: item.text, nowMs: now, sentToday: sentToday(db, { channel: item.channel, nowMs: now }), recentTexts: recentSentTexts(db, { channel: item.channel }) })
    if (!gate.ok) { out.push({ id: item.id, ok: false, error: gate.reason }); continue }
    if (gate.dryRun) { markOutbox(db, { id: item.id, status: 'dry_run', nowMs: now }); out.push({ id: item.id, ok: true, dryRun: true }); continue }
    let sent
    try { sent = await registry.send(item.channel, { conversationId: item.conversation_id, text: item.text }) } catch (error) { sent = { ok: false, error: String(error?.message ?? error) } }
    const mark = markOutbox(db, { id: item.id, status: sent.ok ? 'sent' : sent.unknown === true ? 'unknown_delivery' : 'failed', error: sent.error, detail: sent, nowMs: now })
    out.push({ id: item.id, ...sent, status: mark.status, attempts: mark.attempts })
  }
  return { ok: true, ran: out.length, results: out }
}

let activeDrainTimer = null

export function lastDrainSnapshot() { try { return activeDrainTimer?.snapshot?.() ?? null } catch { return null } }

/**
 * 把渠道 drain 调度到持久任务队列：
 * - 传 jobs（通常是 mind.jobs）时复用统一调度器，只登记周期任务；
 * - 未传时自建一个本地 runner 并立即启动轮询（模块/测试直用）。
 */
export function startChannelDrainTimer({ db, registry, intervalMs = 60000, limit = 10, now = () => Date.now(), jobs = null } = {}) {
  const ms = Math.max(50, Math.min(3600000, Number(intervalMs) || 60000))
  const runner = jobs ?? createJobRunner({ db, owner: 'channel-drain', now })
  runner.register('channel.drain', async () => {
    const cfg = getChannelConfig(db)
    if (cfg.autoDrain !== true || cfg.enabled !== true) return { skipped: true, reason: 'auto_drain_disabled' }
    return drainDue({ db, registry, nowMs: now(), limit })
  })
  const queued = jobs
    ? runner.enqueue({ kind: 'channel.drain', repeatMs: ms, dedupeKey: 'recurring', runAt: now() + ms, nowMs: now() })
    : runner.enqueue({ kind: 'channel.drain', repeatMs: ms, dedupeKey: 'recurring', nowMs: now() })
  if (!jobs) runner.start({ intervalMs: Math.min(ms, 5000), immediate: true })
  const snapshot = () => runner.snapshot()
  activeDrainTimer = { snapshot }
  return {
    jobId: queued.id,
    intervalMs: ms,
    snapshot,
    stop: () => {
      activeDrainTimer = null
      if (jobs) return runner.cancel(queued.id)
      return runner.stop()
    },
  }
}
