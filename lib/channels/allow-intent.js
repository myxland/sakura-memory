/** 自然语言加白名单：只处理明确的“和 X 联系 / 进 X 群”，不猜普通聊天。 */
import { getChannelConfig, setChannelConfig } from './policy.js'
import { getMeta, setMeta } from '../db/db.js'

const PRIVATE_RE = /(?:以后|之后)?(?:你)?(?:去)?和\s*([^\s，。,.!?！？]{1,30})\s*(?:联系|聊|聊天|做朋友)/
const GROUP_RE = /(?:以后|之后)?(?:你)?(?:进|加入|去)\s*([^\s，。,.!?！？]{1,30})\s*群/
const EXPLICIT_RE = /(?:私聊|QQ私聊)\s*([^\s，。,.!?！？]{1,30})/

export function parseAllowIntent(text = '') {
  const s = String(text ?? '').trim()
  const g = GROUP_RE.exec(s)
  if (g) return { kind: 'group', target: g[1], raw: s }
  const p = PRIVATE_RE.exec(s)
  if (p) return { kind: 'private', target: p[1], raw: s }
  const e = EXPLICIT_RE.exec(s)
  if (e) return { kind: 'private', target: e[1], raw: s }
  return null
}

function cfgOf(db) {
  const c = getChannelConfig(db).channels?.qq ?? {}
  return { ...c, baseUrl: String(c.baseUrl ?? '').trim(), napcatToken: String(c.napcatToken ?? '').trim() }
}

async function qqList(db, kind, fetchImpl = globalThis.fetch) {
  const c = cfgOf(db)
  if (!c.baseUrl) return { ok: false, error: 'napcat_not_configured' }
  const action = kind === 'group' ? 'get_group_list' : 'get_friend_list'
  try {
    const r = await fetchImpl(c.baseUrl.replace(/\/$/, '') + '/' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(c.napcatToken ? { authorization: 'Bearer ' + c.napcatToken } : {}) },
      body: '{}',
    })
    if (!r.ok) return { ok: false, error: 'napcat_http_' + r.status }
    const j = await r.json()
    return { ok: true, items: Array.isArray(j.data) ? j.data : [] }
  } catch (error) { return { ok: false, error: String(error.message ?? error) } }
}

export async function resolveQqTarget({ db, kind = 'private', target = '', fetchImpl } = {}) {
  const t = String(target ?? '').trim()
  if (/^\d{5,}$/.test(t)) return { ok: true, kind, id: t, name: '' }
  const list = await qqList(db, kind, fetchImpl)
  if (!list.ok) return { ok: false, error: list.error }
  const nameOf = (x) => kind === 'group' ? String(x.group_name ?? x.group_remark ?? '') : String(x.nickname ?? x.remark ?? '')
  const exact = list.items.filter((x) => nameOf(x) === t)
  const loose = list.items.filter((x) => nameOf(x).includes(t))
  const pick = exact.length === 1 ? exact[0] : loose.length === 1 ? loose[0] : null
  if (exact.length > 1 || (!pick && loose.length > 1)) return { ok: false, error: 'ambiguous' }
  if (!pick) return { ok: false, error: 'not_found' }
  const id = kind === 'group' ? pick.group_id : pick.user_id
  return { ok: true, kind, id: String(id), name: nameOf(pick) }
}

export async function handleAllowIntent({ db, text = '', fetchImpl, nowMs } = {}) {
  const intent = parseAllowIntent(text)
  if (!intent) return { ok: false, reason: 'no_intent' }
  const target = await resolveQqTarget({ db, kind: intent.kind, target: intent.target, fetchImpl })
  if (!target.ok) {
    try { setMeta(db, 'channel.allow.last', JSON.stringify({ ok: false, ...intent, reason: target.error, at: nowMs ?? Date.now() })) } catch { /* ignore */ }
    return { ok: false, reason: target.error, intent }
  }
  const conversationId = (intent.kind === 'group' ? 'group:' : 'private:') + target.id
  const c = cfgOf(db)
  const allowlist = [...new Set([...(Array.isArray(c.allowlist) ? c.allowlist : []), conversationId])]
  const r = setChannelConfig(db, { channels: { qq: { ...c, enabled: true, allowlist } } })
  const out = { ok: r.ok, conversationId, name: target.name, allowlist }
  try { setMeta(db, 'channel.allow.last', JSON.stringify({ ...out, at: nowMs ?? Date.now() })) } catch { /* ignore */ }
  return out
}

export function lastAllowIntent(db) {
  try { return JSON.parse(getMeta(db, 'channel.allow.last', 'null') ?? 'null') } catch { return null }
}
