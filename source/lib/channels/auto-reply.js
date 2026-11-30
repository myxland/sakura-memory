/** v41 入站自动回复骨架：生成器可注入，默认走策略闸门与干跑。 */
import { getInbox, listInbox, markInbox } from './inbox.js'
import { checkOutbound } from './policy.js'
import { enqueueOutbox, markOutbox, sentToday, recentOutboundTexts } from './outbox.js'

export async function replyToInbox({ db, registry, inboxId, text, nowMs } = {}) {
  const inbox = getInbox(db, inboxId)
  if (!inbox) return { ok: false, reason: 'inbox_not_found' }
  if (inbox.status === 'replied') return { ok: true, duplicate: true, id: inbox.id }
  const body = String(text ?? '').trim()
  if (!body) return { ok: false, reason: 'missing_text' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const gate = checkOutbound({ db, channel: inbox.channel, conversationId: inbox.conversation_id, text: body, nowMs: now, sentToday: sentToday(db, { channel: inbox.channel, nowMs: now }), recentTexts: recentOutboundTexts(db, { channel: inbox.channel }) })
  if (!gate.ok) return { ok: false, reason: gate.reason }
  const q = enqueueOutbox(db, { channel: inbox.channel, conversationId: inbox.conversation_id, text: body, idempotencyKey: 'reply:' + inbox.id, nowMs: now })
  if (!q.ok) return { ok: false, reason: q.reason }
  if (gate.dryRun) {
    markOutbox(db, { id: q.id, status: 'dry_run', nowMs: now })
    markInbox(db, { id: inbox.id, status: 'dry_run', nowMs: now })
    return { ok: true, dryRun: true, id: q.id, inboxId: inbox.id }
  }
  const sent = await registry.send(inbox.channel, { conversationId: inbox.conversation_id, text: body })
  const mark = markOutbox(db, { id: q.id, status: sent.ok ? 'sent' : 'failed', error: sent.error, nowMs: now })
  markInbox(db, { id: inbox.id, status: sent.ok ? 'replied' : 'reply_failed', nowMs: now })
  return { ...sent, id: q.id, inboxId: inbox.id, attempts: mark.attempts }
}

/** 只处理 status=new 的入站；生成失败不标记已回，留给人工。 */
export async function autoReplyInbox({ db, registry, generate, limit = 3, nowMs } = {}) {
  if (typeof generate !== 'function') return { ok: false, reason: 'missing_generator' }
  const items = listInbox(db, { status: 'new', limit })
  const results = []
  for (const item of items) {
    let text = ''
    try { text = String(await generate(item) ?? '').trim() } catch { text = '' }
    if (!text) { results.push({ inboxId: item.id, ok: false, reason: 'empty_generation' }); continue }
    const r = await replyToInbox({ db, registry, inboxId: item.id, text, nowMs })
    results.push({ inboxId: item.id, ...r })
  }
  return { ok: true, ran: results.length, results }
}
