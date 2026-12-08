import { withAiLabel } from './review.js'
import { toPlainText } from './plain-text.js'
/** v37 通道注册表：能力、健康、统一入站/出站形状。 */
export class ChannelRegistry {
  constructor() { this.map = new Map() }

  register(adapter) {
    if (!adapter || !adapter.id) throw new Error('adapter_id_required')
    this.map.set(String(adapter.id), adapter)
    return adapter
  }

  get(id) { return this.map.get(String(id)) ?? null }
  healthOf(id) { const a = this.get(id); try { return a && typeof a.health === 'function' ? a.health() : null } catch { return null } }
  list() { return [...this.map.values()].map((a) => ({ id: a.id, name: a.name ?? a.id, capabilities: a.capabilities ?? { read: false, send: false }, health: typeof a.health === 'function' ? a.health() : null })) }

  async read(id, req = {}) {
    const a = this.get(id)
    if (!a) return { ok: false, error: 'channel_not_found' }
    if (!a.capabilities?.read || typeof a.read !== 'function') return { ok: false, error: 'read_not_supported' }
    try { return { ok: true, result: await a.read(req) } } catch (error) { return { ok: false, error: 'read_failed', detail: String(error.message ?? error) } }
  }

  async send(id, message) {
    const a = this.get(id)
    if (!a) return { ok: false, error: 'channel_not_found' }
    if (!a.capabilities?.send || typeof a.send !== 'function') return { ok: false, error: 'send_not_supported' }
    try { const raw = message && typeof message === 'object' ? message.text : message
      const plain = ['qq', 'wechat'].includes(String(id)) ? toPlainText(raw) : raw
      const msg = message && typeof message === 'object' ? { ...message, text: withAiLabel(plain) } : message; return { ok: true, result: await a.send(msg) } } catch (error) { return { ok: false, error: 'send_failed', detail: String(error.message ?? error) } }
  }
}

export function normalizeInbound(raw = {}) {
  return {
    channel: String(raw.channel ?? ''),
    conversationId: String(raw.conversationId ?? ''),
    sender: { id: String(raw.sender?.id ?? ''), name: String(raw.sender?.name ?? '') },
    text: String(raw.text ?? ''),
    quote: raw.quote ?? null,
    attachments: Array.isArray(raw.attachments) ? raw.attachments.slice(0, 10) : [],
    at: raw.at ?? new Date().toISOString(),
    raw: raw.raw ?? {},
  }
}
