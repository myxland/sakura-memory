/** B 站视频评论抓取：view 取 aid，reply 取热门评论。 */
const UA = 'Mozilla/5.0 Chrome/124'
const H = { 'user-agent': UA, referer: 'https://www.bilibili.com/' }

export function bvidOf(url) {
  const m = String(url ?? '').match(/\/video\/(BV[0-9A-Za-z]+)/)
  return m ? m[1] : ''
}

export async function fetchBiliComments(url, { fetchImpl = globalThis.fetch, limit = 8, timeoutMs = 12000 } = {}) {
  const bvid = bvidOf(url)
  if (!bvid) return { ok: false, reason: 'no_bvid', text: '' }
  try {
    const v = await fetchImpl('https://api.bilibili.com/x/web-interface/view?bvid=' + bvid, { headers: H, signal: AbortSignal.timeout(timeoutMs) })
    if (!v.ok) return { ok: false, reason: 'view_http_' + v.status, text: '' }
    const vj = await v.json()
    const aid = vj?.data?.aid
    if (!aid) return { ok: false, reason: 'no_aid', text: '' }
    const r = await fetchImpl('https://api.bilibili.com/x/v2/reply?type=1&oid=' + aid + '&sort=2&ps=' + Math.max(1, Math.min(20, limit)), { headers: H, signal: AbortSignal.timeout(timeoutMs) })
    if (!r.ok) return { ok: false, reason: 'reply_http_' + r.status, text: '' }
    const rj = await r.json()
    const replies = Array.isArray(rj?.data?.replies) ? rj.data.replies : []
    const text = replies.map((x) => String(x?.content?.message ?? '').replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, limit).join('\n')
    return { ok: true, text, count: replies.length }
  } catch (error) { return { ok: false, reason: String(error.message ?? error), text: '' } }
}
