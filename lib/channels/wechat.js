/** v37.6 微信：按联系人隔离；默认不进人格记忆。 */
import { normalizeInbound } from './registry.js'

export function normalizeWechat({ wxid = '', sender = '', text = '', at } = {}) {
  return normalizeInbound({ channel: 'wechat', conversationId: 'wechat:' + String(wxid), sender: { id: String(wxid), name: String(sender || wxid) }, text, at, raw: {} })
}

export function createWechatAdapter({ sendFn = null, webhookUrl = '', fetchImpl = globalThis.fetch } = {}) {
  return {
    id: 'wechat',
    name: '微信',
    capabilities: { read: true, send: true },
    memoryPolicy: 'isolated',
    health() { return { ok: true, id: 'wechat', configured: Boolean(sendFn || webhookUrl), memoryPolicy: 'isolated' } },
    normalize: normalizeWechat,
    async read({ kind = 'status' } = {}) { return kind === 'status' ? { ok: true, configured: Boolean(sendFn || webhookUrl) } : { ok: false, reason: 'unsupported_kind' } },
    async send({ conversationId = '', text = '' } = {}) {
      const wxid = String(conversationId).startsWith('wechat:') ? String(conversationId).slice(7) : ''
      if (!wxid) throw new Error('bad_conversation')
      if (typeof sendFn === 'function') return sendFn({ wxid, text: String(text) })
      if (!webhookUrl) throw new Error('wechat_not_configured')
      const res = await fetchImpl(webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wxid, text: String(text) }) })
      if (!res?.ok) throw new Error('wechat_http_' + (res?.status ?? 0))
      let data = null
      try { data = await res.json() } catch { data = null }
      return { ok: true, ...(data && typeof data === 'object' ? data : {}) }
    },
  }
}
