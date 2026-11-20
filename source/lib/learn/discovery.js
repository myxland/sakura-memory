/** B 自主发现：从吧列表里按兴趣挑帖子入队（纯函数 + 可注入抓取）。 */
export function tiebaForumUrl(kw, page = 1) {
  const name = encodeURIComponent(String(kw ?? '').trim())
  return `https://tieba.baidu.com/f?kw=${name}&pn=${Math.max(1, Number(page) || 1)}`
}

export function matchesInterest(item, terms = []) {
  if (!terms.length) return true
  const text = String(item?.title ?? '') + ' ' + String(item?.excerpt ?? '')
  return terms.some((t) => t && text.includes(String(t)))
}

export function pickDiscovered(items = [], { terms = [], limit = 5 } = {}) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    if (!item?.url || !item?.tid) continue
    if (seen.has(item.tid)) continue
    const title = String(item?.title ?? '').trim()
    if (!title || /^(置顶|公告|吧规|广告)/.test(title)) continue
    if (title.length < 6 || /^\d+$/.test(title)) continue
    if (!matchesInterest(item, terms)) continue
    seen.add(item.tid)
    out.push({ url: item.url, tid: item.tid, title: item.title })
    if (out.length >= Math.max(1, Math.min(10, Number(limit) || 5))) break
  }
  return out
}

export async function discoverTieba({ forum, terms = [], limit = 5, fetchForum } = {}) {
  if (typeof fetchForum !== 'function') return { ok: false, reason: 'no_fetcher' }
  const r = await fetchForum(forum)
  if (!r?.ok) return { ok: false, reason: r?.reason ?? 'fetch_failed', items: [] }
  return { ok: true, items: pickDiscovered(r.items ?? [], { terms, limit }) }
}
