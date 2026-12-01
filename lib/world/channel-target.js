/** C：外部通道目标。只做目标登记与路由接口，不做 QQ/微信实现。 */
import { getMeta, setMeta } from '../db/db.js'

export const CHANNELS = Object.freeze(['dsh', 'qq', 'wechat', 'other'])
const KEY = 'channel.targets.v1'

export function normalizeChannelTarget(t = {}) {
  const channel = CHANNELS.includes(t.channel) ? t.channel : 'other'
  const conversationId = String(t.conversationId ?? '').trim().slice(0, 160)
  return { channel, conversationId, personId: t.personId ? String(t.personId).slice(0, 120) : null, cardId: t.cardId ? String(t.cardId).slice(0, 120) : null, label: t.label ? String(t.label).slice(0, 80) : '' }
}

export function setChannelTarget(db, target) {
  const t = normalizeChannelTarget(target)
  if (!t.conversationId) return { ok: false, reason: 'missing_conversation' }
  try { const list = listChannelTargets(db).filter((x) => !(x.channel === t.channel && x.conversationId === t.conversationId)); list.unshift(t); setMeta(db, KEY, JSON.stringify(list.slice(0, 50))); return { ok: true, target: t } } catch (error) { return { ok: false, reason: error.message } }
}

export function listChannelTargets(db) {
  try { const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]'); return Array.isArray(raw) ? raw : [] } catch { return [] }
}

export function channelSend({ target, text, adapters = {} } = {}) {
  const t = normalizeChannelTarget(target)
  if (!t.conversationId) return { ok: false, reason: 'missing_conversation' }
  const fn = adapters[t.channel]
  if (typeof fn !== 'function') return { ok: false, reason: 'adapter_unavailable', target: t }
  try { return { ok: true, target: t, result: fn({ conversationId: t.conversationId, text: String(text ?? '') }) } } catch (error) { return { ok: false, reason: 'adapter_failed', error: String(error.message ?? error), target: t } }
}
