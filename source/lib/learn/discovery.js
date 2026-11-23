/** B 自主发现：从吧列表里按兴趣挑帖子入队（纯函数 + 可注入抓取）。 */
export const SOURCE_WEIGHT = Object.freeze({ tieba: 1, nga: 0.9, zhihu: 0.9, bilibili: 0.8, web: 0.7 })

export function sourceWeight(key) {
  return SOURCE_WEIGHT[String(key ?? '')] ?? 0.5
}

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
    if (!title || /(置顶|公告|吧规|广告)/.test(title)) continue
    if (title.length < 6 || /^\d+$/.test(title)) continue
    if (!matchesInterest(item, terms)) continue
    seen.add(item.tid)
    out.push({ url: item.url, tid: item.tid, title: item.title })
    if (out.length >= Math.max(1, Math.min(10, Number(limit) || 5))) break
  }
  return out
}

export function bilibiliRankingUrl() {
  return 'https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all'
}

export function bilibiliSearchUrl(keyword) {
  return 'https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=' + encodeURIComponent(String(keyword ?? '').trim())
}

export function parseBilibiliSearch(json, { limit = 5 } = {}) {
  const list = Array.isArray(json?.data?.result) ? json.data.result : []
  return list.map((x) => ({ tid: String(x.bvid ?? ''), title: String(x.title ?? '').replace(/<[^>]+>/g, ''), url: x.bvid ? 'https://www.bilibili.com/video/' + x.bvid : '' })).filter((x) => x.url && x.title).slice(0, limit)
}

export function parseBilibiliRanking(json, { terms = [], limit = 5 } = {}) {
  const list = Array.isArray(json?.data?.list) ? json.data.list : []
  const items = list.map((x) => ({ tid: String(x.bvid ?? x.aid ?? ''), title: String(x.title ?? ''), url: x.bvid ? 'https://www.bilibili.com/video/' + x.bvid : '' })).filter((x) => x.url && x.title)
  return pickDiscovered(items, { terms, limit })
}

export async function discoverBilibili({ terms = [], limit = 5, fetchImpl = globalThis.fetch } = {}) {
  const headers = { 'user-agent': 'Mozilla/5.0 Chrome/124', referer: 'https://www.bilibili.com/' }
  try {
    const items = []
    for (const term of terms.slice(0, 2)) {
      const res = await fetchImpl(bilibiliSearchUrl(term), { headers })
      if (!res.ok) continue
      items.push(...parseBilibiliSearch(await res.json(), { limit }))
    }
    if (!items.length) {
      const res = await fetchImpl(bilibiliRankingUrl(), { headers })
      if (!res.ok) return { ok: false, reason: 'http_' + res.status, items: [] }
      return { ok: true, items: parseBilibiliRanking(await res.json(), { terms, limit }) }
    }
    const seen = new Set()
    const out = []
    for (const x of items) { if (seen.has(x.tid)) continue; seen.add(x.tid); out.push(x); if (out.length >= limit) break }
    return { ok: true, items: out }
  } catch (error) { return { ok: false, reason: String(error.message ?? error), items: [] } }
}

export async function discoverTieba({ forum, terms = [], limit = 5, fetchForum } = {}) {
  if (typeof fetchForum !== 'function') return { ok: false, reason: 'no_fetcher' }
  const r = await fetchForum(forum)
  if (!r?.ok) return { ok: false, reason: r?.reason ?? 'fetch_failed', items: [] }
  return { ok: true, items: pickDiscovered(r.items ?? [], { terms, limit }) }
}
