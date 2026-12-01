/** v38 mock 端到端：入站 → 策略 → 发件箱 → 干跑；不联网。 */
import { setChannelConfig, checkOutbound } from './policy.js'
import { acceptInbound } from './inbox.js'
import { enqueueOutbox, markOutbox } from './outbox.js'

export function replayMock({ db, channel = 'qq', conversationId = 'private:1', text = '在吗', reply = '在', nowMs, allowlist = null } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  setChannelConfig(db, { enabled: true, channels: { [channel]: { enabled: true, dryRun: true, allowlist: allowlist ?? [conversationId], quiet: { start: '00:00', end: '00:00' } } } })
  const inbound = acceptInbound(db, { channel, conversationId, sender: { id: 'mock_user', name: 'Mock' }, text, raw: { message_id: 'mock_' + now } }, { nowMs: now })
  const gate = checkOutbound({ db, channel, conversationId, text: reply, nowMs: now, sentToday: 0, recentTexts: [] })
  if (!inbound.ok) return { ok: false, stage: 'inbound', error: inbound.reason }
  if (!gate.ok) return { ok: false, stage: 'policy', error: gate.reason }
  const q = enqueueOutbox(db, { channel, conversationId, text: reply, idempotencyKey: 'mock_' + now, nowMs: now })
  if (!q.ok) return { ok: false, stage: 'outbox', error: q.reason }
  markOutbox(db, { id: q.id, status: 'dry_run', nowMs: now })
  return { ok: true, inbound, gate, outbox: { id: q.id, status: 'dry_run' } }
}
