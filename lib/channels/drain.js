/** v41 到期发件箱 drain：统一 route 与定时器。 */
import { dueOutbox, markOutbox, sentToday, recentSentTexts } from './outbox.js'
import { checkOutbound, getChannelConfig } from './policy.js'
import { startObservedInterval } from '../ops/timer-status.js'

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

export function startChannelDrainTimer({ db, registry, intervalMs = 60000, limit = 10, now = () => Date.now() } = {}) {
  const ms = Math.max(50, Math.min(3600000, Number(intervalMs) || 60000))
  const entry = startObservedInterval({
    name: 'channel-drain',
    intervalMs: ms,
    run: async () => {
      const cfg = getChannelConfig(db)
      if (cfg.autoDrain !== true || cfg.enabled !== true) return
      await drainDue({ db, registry, nowMs: now(), limit })
    },
  })
  activeDrainTimer = entry
  return { stop: () => entry.stop(), intervalMs: entry.intervalMs, status: entry.status, snapshot: entry.snapshot }
}
