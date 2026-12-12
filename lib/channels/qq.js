/** v37.4 QQ / NapCat OneBot v11：只做协议适配，不内置登录。 */
import { normalizeInbound } from './registry.js'
import { guardQqAction, qqConversationAllowed } from './qq-guard.js'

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
export function createQqAdapter({ sendFn = null, fetchImpl = globalThis.fetch, baseUrl = '', token = '', configProvider = null } = {}) {
  let lastError = null
  let lastErrorAt = 0
  let lastOkAt = 0
  const resolved = () => {
    const c = typeof configProvider === 'function' ? (configProvider() ?? {}) : {}
    return { baseUrl: String(c.baseUrl ?? baseUrl ?? '').trim(), token: String(c.napcatToken ?? token ?? '').trim(), allowlist: Array.isArray(c.allowlist) ? c.allowlist.map(String) : [], enabled: c.enabled !== false }
  }
  const markOk = () => { lastOkAt = Date.now(); lastError = null }
  const markFail = (error) => { lastErrorAt = Date.now(); lastError = String(error?.message ?? error) }
  const call = async (action, params) => {
    try {
      const guard = guardQqAction(action)
      if (!guard.ok) throw new Error(guard.reason)
      if (typeof sendFn === 'function') { const out = await sendFn(action, params); markOk(); return out }
      const cfg = resolved()
      if (!cfg.baseUrl) throw new Error('napcat_not_configured')
      const r = await fetchImpl(cfg.baseUrl.replace(/\/$/, '') + '/' + action, { method: 'POST', headers: { 'content-type': 'application/json', ...(cfg.token ? { authorization: 'Bearer ' + cfg.token } : {}) }, body: JSON.stringify(params ?? {}) })
      if (!r.ok) throw new Error('napcat_http_' + r.status)
      const out = await r.json(); markOk(); return out
    } catch (error) { markFail(error); throw error }
  }
  return {
    id: 'qq',
    name: 'QQ / NapCat',
    capabilities: { read: true, send: true },
    health() {
      const stale = lastError && Date.now() - lastErrorAt > 60000
      return { ok: !lastError || stale, id: 'qq', configured: Boolean(resolved().baseUrl || sendFn), mode: 'onebot11', lastError, lastErrorAt: lastErrorAt || null, lastOkAt: lastOkAt || null, degraded: Boolean(lastError && !stale) }
    },
    normalize: normalizeOneBot,
    async read({ kind = 'status' } = {}) {
      if (kind === 'status') return { ...this.health(), configured: Boolean(resolved().baseUrl || sendFn) }
      return { ok: false, reason: 'unsupported_kind' }
    },
    async send({ conversationId = '', text = '' } = {}) {
      const cfg = resolved()
      if (cfg.allowlist.length) { const allowed = qqConversationAllowed({ conversationId, allowlist: cfg.allowlist }); if (!allowed.ok) throw new Error('qq_' + allowed.reason) }
      const [kind, id] = String(conversationId).split(':')
      if (!id) throw new Error('bad_conversation')
      if (kind === 'group') return call('send_group_msg', { group_id: Number(id), message: String(text) })
      if (kind === 'private') return call('send_private_msg', { user_id: Number(id), message: String(text) })
      throw new Error('bad_conversation')
    },
  }
}
