/** v69 B站登录态与回复留言（协议层；审核由调用方负责）。 */
const BASE = 'https://api.bilibili.com'
import { createBiliClient } from './bili-api.js'

function cookieValue(cookie = '', key = 'bili_jct') {
  const m = String(cookie).match(new RegExp('(?:^|;\\s*)' + key + '=([^;]+)'))
  return m ? decodeURIComponent(m[1]) : ''
}

async function jsonFetch(fetchImpl, url, opts = {}) {
  const f = fetchImpl ?? globalThis.fetch
  const res = await f(url, { ...opts, signal: opts.signal ?? AbortSignal.timeout(15000) })
  if (!res.ok) return { ok: false, reason: 'http_' + res.status }
  let data = null
  try { data = await res.json() } catch { return { ok: false, reason: 'bad_json' } }
  return { ok: true, data }
}

export async function biliLoginStatus({ cookie = '', fetchImpl } = {}) {
  if (!cookie) return { ok: true, loggedIn: false, reason: 'no_cookie' }
  const r = await jsonFetch(fetchImpl, BASE + '/x/web-interface/nav', { headers: { cookie: String(cookie), 'user-agent': 'Mozilla/5.0 Chrome/124' } })
  if (!r.ok) return { ok: false, loggedIn: false, reason: r.reason }
  const d = r.data?.data ?? {}
  return { ok: true, loggedIn: Number(d.isLogin) === 1, uname: String(d.uname ?? ''), mid: d.mid ?? null, reason: Number(d.isLogin) === 1 ? 'ok' : 'not_logged_in' }
}

export async function postBiliReply({ bvid = '', message = '', cookie = '', csrf = '', root = '', parent = '', fetchImpl } = {}) {
  const text = String(message ?? '').trim()
  if (!bvid || !text) return { ok: false, reason: 'missing_bvid_or_message' }
  if (!cookie) return { ok: false, reason: 'no_cookie' }
  const token = String(csrf || cookieValue(cookie, 'bili_jct'))
  if (!token) return { ok: false, reason: 'no_csrf' }
  const headers = { cookie: String(cookie), 'user-agent': 'Mozilla/5.0 Chrome/124', referer: 'https://www.bilibili.com/video/' + String(bvid) }
  const bili = createBiliClient({ fetchImpl, minGap: 0 })
  const view = await bili.getJson(BASE + '/x/web-interface/view?bvid=' + encodeURIComponent(String(bvid)), { headers })
  if (!view.ok) return { ok: false, reason: view.reason }
  const aid = Number(view.data?.data?.aid)
  if (!Number.isFinite(aid) || aid <= 0) return { ok: false, reason: 'no_aid' }
  const body = new URLSearchParams({ oid: String(aid), type: '1', message: text.slice(0, 1000), csrf: token })
  if (root) body.set('root', String(root))
  if (parent) body.set('parent', String(parent))
  const r = await jsonFetch(fetchImpl, BASE + '/x/v2/reply/add', { method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, body })
  if (!r.ok) return { ok: false, reason: r.reason }
  const code = Number(r.data?.code)
  if (code !== 0) return { ok: false, reason: 'bili_reject', code, message: r.data?.message ?? '' }
  return { ok: true, aid, data: r.data?.data ?? null }
}
