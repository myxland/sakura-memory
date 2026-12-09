/** v41 入站自动回复骨架：生成器可注入，默认走策略闸门与干跑。 */
import { getInbox, listInbox, markInbox } from './inbox.js'
import { checkOutbound, getChannelConfig } from './policy.js'
import { enqueueOutbox, markOutbox, sentToday, recentOutboundTexts } from './outbox.js'
import { sanitizeReply } from './sanitize.js'
import { detectFabrication } from './fabrication.js'
import { assessReply } from './quality.js'
import { enqueueReview } from './review.js'
import { planBatches } from './batch.js'
import { checkOutboundText } from './outbound-guard.js'
import { guardInbound } from './inbound-guard.js'
import { registerBrief } from '../persona/register.js'

export function conversationHistory(db, { channel, conversationId, limit = 6, maxChars = 1200 } = {}) {
  try {
    const rows = [...db.prepare('SELECT text, at, \'them\' AS role FROM channels_inbox WHERE channel = ? AND conversation_id = ? ORDER BY at DESC LIMIT ?').all(String(channel), String(conversationId), Math.max(1, Math.min(20, Number(limit) || 6)))]
    try { rows.push(...db.prepare("SELECT text, created_at AS at, 'me' AS role FROM channels_outbox WHERE channel = ? AND conversation_id = ? AND status IN ('sent','dry_run') ORDER BY created_at DESC LIMIT ?").all(String(channel), String(conversationId), Math.max(1, Math.min(20, Number(limit) || 6)))) } catch { /* outbox may not exist */ }
    const sorted = rows.sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-limit)
    const budget = Math.max(100, Math.min(4000, Number(maxChars) || 1200))
    const out = []
    let used = 0
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const text = String(sorted[i].text ?? '').slice(0, 300)
      if (used + text.length > budget) break
      out.unshift({ role: sorted[i].role, text })
      used += text.length
    }
    return out
  } catch { return [] }
}

export async function replyToInbox({ db, registry, inboxId, text, nowMs, review } = {}) {
  const inbox = getInbox(db, inboxId)
  if (!inbox) return { ok: false, reason: 'inbox_not_found' }
  if (inbox.status === 'replied') return { ok: true, duplicate: true, id: inbox.id }
  const body = sanitizeReply(text)
  if (!body) return { ok: false, reason: 'missing_text' }
  const og = checkOutboundText(body)
  if (!og.ok) return { ok: false, reason: 'outbound_blocked', hits: og.hits }
  const fabrication = detectFabrication(body)
  const quality = assessReply(body)
  const cfg = getChannelConfig(db)
  if (!quality.ok && cfg.channels?.[inbox.channel]?.qualityGate === true) {
    markInbox(db, { id: inbox.id, status: 'quality_blocked', nowMs: Number.isFinite(nowMs) ? nowMs : Date.now() })
    return { ok: false, reason: 'quality_blocked', issues: quality.issues, quality }
  }
  if (fabrication.risk && cfg.channels?.[inbox.channel]?.blockFabrication === true) {
    markInbox(db, { id: inbox.id, status: 'fabrication_blocked', nowMs: Number.isFinite(nowMs) ? nowMs : Date.now() })
    return { ok: false, reason: 'fabrication_risk', fabrication }
  }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const gate = checkOutbound({ db, channel: inbox.channel, conversationId: inbox.conversation_id, text: body, nowMs: now, sentToday: sentToday(db, { channel: inbox.channel, nowMs: now }), recentTexts: recentOutboundTexts(db, { channel: inbox.channel }) })
  if (!gate.ok) return { ok: false, reason: gate.reason }
  const q = enqueueOutbox(db, { channel: inbox.channel, conversationId: inbox.conversation_id, text: body, idempotencyKey: 'reply:' + inbox.id, nowMs: now })
  if (!q.ok) return { ok: false, reason: q.reason }
  if (gate.dryRun) {
    markOutbox(db, { id: q.id, status: 'dry_run', nowMs: now })
    markInbox(db, { id: inbox.id, status: 'dry_run', nowMs: now })
    return { ok: true, dryRun: true, id: q.id, inboxId: inbox.id, fabrication, quality }
  }
  const reviewOn = review === undefined ? (cfg.channels?.[inbox.channel]?.review !== false) : review === true
  if (reviewOn) {
    const rv = enqueueReview(db, { channel: inbox.channel, conversationId: inbox.conversation_id, text: body, source: 'auto-reply', meta: { inboxId: inbox.id }, nowMs: now })
    markInbox(db, { id: inbox.id, status: 'pending_review', nowMs: now })
    return { ok: true, review: true, reviewId: rv.id, inboxId: inbox.id, fabrication, quality }
  }
  const sent = await registry.send(inbox.channel, { conversationId: inbox.conversation_id, text: body })
  const mark = markOutbox(db, { id: q.id, status: sent.ok ? 'sent' : 'failed', error: sent.error, nowMs: now })
  markInbox(db, { id: inbox.id, status: sent.ok ? 'replied' : 'reply_failed', nowMs: now })
  return { ...sent, id: q.id, inboxId: inbox.id, attempts: mark.attempts, fabrication, quality }
}

/** 只处理 status=new 的入站；生成失败不标记已回，留给人工。 */
export async function autoReplyInbox({ db, registry, generate, limit = 3, maxContextChars = 1200, nowMs, quietMs = 0 } = {}) {
  if (typeof generate !== 'function') return { ok: false, reason: 'missing_generator' }
  const items = listInbox(db, { status: 'new', limit })
  if (Number(quietMs) > 0) {
    const plan = planBatches(items, { nowMs: Number.isFinite(nowMs) ? nowMs : Date.now(), quietMs: Number(quietMs) })
    const ready = plan.filter((x) => !x.skip)
    const results = []
    for (const g of ready) {
      const item = { ...g.latest, text: g.text, batchIds: g.items.map((x) => x.id) }
      let text = ''
      const history = conversationHistory(db, { channel: item.channel, conversationId: item.conversation_id, maxChars: maxContextChars })
      try { text = String(await generate(item, { history, batch: g.text }) ?? '').trim() } catch { text = '' }
      if (!text) { results.push({ inboxId: item.id, ok: false, reason: 'empty_generation' }); continue }
      const r = await replyToInbox({ db, registry, inboxId: item.id, text, nowMs })
      results.push({ inboxId: item.id, ...r })
    }
    return { ok: true, ran: results.length, results, batching: true }
  }
  const results = []
  for (const item of items) {
    let text = ''
    const history = conversationHistory(db, { channel: item.channel, conversationId: item.conversation_id, maxChars: maxContextChars })
    const guarded = guardInbound(item.text, { label: item.channel || '外部消息' })
    try { text = String(await generate({ ...item, text: guarded.text }, { history }) ?? '').trim() } catch { text = '' }
    if (!text) { results.push({ inboxId: item.id, ok: false, reason: 'empty_generation' }); continue }
    const r = await replyToInbox({ db, registry, inboxId: item.id, text, nowMs })
    results.push({ inboxId: item.id, ...r })
  }
  return { ok: true, ran: results.length, results }
}

/** 频道自动回复的系统前缀：群聊让位，外部私聊按陌生人克制。 */
export function channelReplySystem(item = {}, base = '你在回复一条外部消息。只写回复正文，不要解释，不要提到系统或评测。') {
  const conv = String(item.conversation_id ?? item.conversationId ?? '')
  const kind = /group|room|群|频道/i.test(conv) ? 'group' : 'stranger'
  return registerBrief({ kind }) + '\n' + base
}
