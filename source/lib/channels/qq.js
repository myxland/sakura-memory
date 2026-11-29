/** v37.4 QQ / NapCat OneBot v11：只做协议适配，不内置登录。 */
import { normalizeInbound } from './registry.js'

export function normalizeOneBot(event = {}) {
  const privateMsg = event.message_type === 'private'
  const group = event.message_type === 'group'
  return normalizeInbound({
    channel: 'qq',
    conversationId: privateMsg ? 'private:' + String(event.user_id ?? '') : group ? 'group:' + String(event.group_id ?? '') : 'channel:' + String(event.channel_id ?? ''),
    sender: { id: String(event.sender?.user_id ?? event.user_id ?? ''), name: String(event.sender?.card ?? event.sender?.nickname ?? '') },
    text: String(event.raw_message ?? event.message ?? ''),
    at: new Date().toISOString(),
    raw: event,
  })
}

/** @param {{sendFn?:Function, fetchImpl?:Function, baseUrl?:string, token?:string}} opts */
export function createQqAdapter({ sendFn = null, fetchImpl = globalThis.fetch, baseUrl = '', token = '' } = {}) {
  const call = async (action, params) => {
    if (typeof sendFn === 'function') return sendFn(action, params)
    if (!baseUrl) throw new Error('napcat_not_configured')
    const r = await fetchImpl(baseUrl.replace(/\/$/, '') + '/' + action, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(params ?? {}) })
    if (!r.ok) throw new Error('napcat_http_' + r.status)
    return r.json()
  }
  return {
    id: 'qq',
    name: 'QQ / NapCat',
    capabilities: { read: true, send: true },
    health() { return { ok: true, id: 'qq', configured: Boolean(baseUrl || sendFn), mode: 'onebot11' } },
    normalize: normalizeOneBot,
    async read({ kind = 'status' } = {}) {
      if (kind === 'status') return { ok: true, configured: Boolean(baseUrl || sendFn) }
      return { ok: false, reason: 'unsupported_kind' }
    },
    async send({ conversationId = '', text = '' } = {}) {
      const [kind, id] = String(conversationId).split(':')
      if (!id) throw new Error('bad_conversation')
      if (kind === 'group') return call('send_group_msg', { group_id: Number(id), message: String(text) })
      if (kind === 'private') return call('send_private_msg', { user_id: Number(id), message: String(text) })
      throw new Error('bad_conversation')
    },
  }
}
