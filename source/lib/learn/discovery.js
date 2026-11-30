/**
 * B 自主发现：从吧列表里按兴趣挑帖子入队（纯函数 + 可注入抓取）。
 *
 * v42（15–20）本文件新增两块：
 * - 来源权重/白名单的**纯函数**部分：默认权重表、配置归一化、按 key/source 解析权重；
 * - 多来源自动发现：`planDiscoverySources` + `discoverFromSources`，
 *   默认至少 B 站 + 贴吧，其余来源（NGA / 知乎 / 自定义）通过可注入 adapter 接入。
 * 读写配置（meta）在 `autonomous.js`，这里保持无 DB 依赖，便于单测。
 */

/** 默认来源权重（`learn.source_weights` 只覆盖默认值，不重写整张表）。 */
export const DEFAULT_SOURCE_WEIGHTS = Object.freeze({ tieba: 1, nga: 0.9, zhihu: 0.9, bilibili: 0.8, web: 0.7 })
/** 兼容旧导出：默认权重表（只读）。 */
export const SOURCE_WEIGHT = DEFAULT_SOURCE_WEIGHTS
export const MIN_SOURCE_WEIGHT = 0
export const MAX_SOURCE_WEIGHT = 2
/** 已知来源键（用于「白名单是否在限制来源键」的判断）。 */
export const KNOWN_SOURCES = Object.freeze(Object.keys(DEFAULT_SOURCE_WEIGHTS))
/** 自动发现默认先试哪些来源（顺序即优先级）：至少 B 站 + 贴吧。 */
export const DEFAULT_DISCOVERY_SOURCES = Object.freeze(['bilibili', 'tieba'])
/** 自定义来源键：小写字母/数字开头，允许 . _ -。 */
export const SOURCE_KEY_RE = /^[a-z0-9][a-z0-9._-]{0,30}$/

const clampWeight = (n) => Math.max(MIN_SOURCE_WEIGHT, Math.min(MAX_SOURCE_WEIGHT, n))

export function sourceWeight(key) {
  return DEFAULT_SOURCE_WEIGHTS[String(key ?? '').trim().toLowerCase()] ?? 0.5
}

/**
 * 解析某个来源的生效权重：
 * 配置项（按 key，再按 source 兜底）> 默认表（key / source）> 0.5。
 * 网页来源的 key 是域名，source 是 'web'，所以两级兜底能同时支持「按域名配」和「按 web 配」。
 */
export function resolveSourceWeight(key, weights = null, { source = '' } = {}) {
  const k = String(key ?? '').trim().toLowerCase()
  const s = String(source ?? '').trim().toLowerCase()
  const custom = weights && typeof weights === 'object' ? weights : null
  const pick = (obj) => (obj && Object.prototype.hasOwnProperty.call(obj, k) ? Number(obj[k]) : undefined)
  const candidates = [
    custom ? pick(custom) : undefined,
    custom && s ? Number(custom[s]) : undefined,
    Object.prototype.hasOwnProperty.call(DEFAULT_SOURCE_WEIGHTS, k) ? Number(DEFAULT_SOURCE_WEIGHTS[k]) : undefined,
    s && Object.prototype.hasOwnProperty.call(DEFAULT_SOURCE_WEIGHTS, s) ? Number(DEFAULT_SOURCE_WEIGHTS[s]) : undefined,
  ]
  for (const value of candidates) {
    if (Number.isFinite(value)) return clampWeight(value)
  }
  return 0.5
}

/**
 * 归一化来源权重配置（对象 / `[{source,weight}]` / `[[source,weight]]` 都接受）。
 * 非法键进 `ignored`；数值越界按 [0,2] 夹紧；只返回「覆盖项」。
 */
export function normalizeSourceWeights(input, { max = MAX_SOURCE_WEIGHT } = {}) {
  const out = {}
  const ignored = []
  const entries = Array.isArray(input)
    ? input.map((x) => (Array.isArray(x) ? [x[0], x[1]] : [x?.source ?? x?.key, x?.weight]))
    : Object.entries(input && typeof input === 'object' ? input : {})
  for (const [rawKey, rawVal] of entries) {
    const key = String(rawKey ?? '').trim().toLowerCase()
    const val = Number(rawVal)
    if (!SOURCE_KEY_RE.test(key) || !Number.isFinite(val)) { ignored.push(String(rawKey ?? '')); continue }
    out[key] = Math.max(MIN_SOURCE_WEIGHT, Math.min(Number(max) || MAX_SOURCE_WEIGHT, val))
  }
  return { ok: true, weights: out, ignored }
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

/**
 * 自动发现的来源计划（纯函数）：
 * 默认永远先试 B 站 + 贴吧，再按配置追加自定义来源；顺序即优先级，去重。
 * 白名单里如果只有主机名（网页白名单），不限制来源键；只有当白名单含已知来源键时才收窄。
 */
export function planDiscoverySources({ configured = [], forum = '', allow = [], extra = [], defaults = DEFAULT_DISCOVERY_SOURCES } = {}) {
  const norm = (x) => String(x ?? '').trim().toLowerCase()
  const requested = []
  const sourceKeys = [...(Array.isArray(defaults) ? defaults : DEFAULT_DISCOVERY_SOURCES), ...(Array.isArray(configured) ? configured : []), ...(Array.isArray(extra) ? extra : [])]
  for (const raw of sourceKeys) {
    const key = norm(raw)
    if (!key || requested.includes(key)) continue
    requested.push(key)
  }
  const allowKeys = (Array.isArray(allow) ? allow : []).map(norm).filter((x) => x && KNOWN_SOURCES.includes(x))
  const selected = allowKeys.length ? requested.filter((k) => allowKeys.includes(k)) : requested
  return selected.map((key) => ({ key, forum: key === 'tieba' ? String(forum ?? '') : '', custom: !KNOWN_SOURCES.includes(key) }))
}

function normalizeAdapterResult(result) {
  if (Array.isArray(result)) return { ok: result.length > 0, items: result }
  const items = Array.isArray(result?.items) ? result.items : []
  return { ok: result?.ok !== false, items, reason: result?.reason ?? null }
}

/** 内置来源 adapter；自定义来源走 deps.adapters[key] 或 descriptor.fetch / descriptor.url+parse。 */
async function runSourceAdapter(descriptor, { terms = [], limit = 5, forum = '', deps = {} } = {}) {
  const key = String(typeof descriptor === 'string' ? descriptor : descriptor?.key ?? '').trim().toLowerCase()
  if (!key) return { ok: false, reason: 'bad_source', items: [] }
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch
  try {
    const custom = deps.adapters?.[key]
    if (typeof custom === 'function') {
      return normalizeAdapterResult(await custom({ source: key, key, terms, limit, forum, fetchImpl }))
    }
    if (key === 'bilibili') return normalizeAdapterResult(await discoverBilibili({ terms, limit, fetchImpl }))
    if (key === 'tieba') {
      if (!forum) return { ok: false, reason: 'no_forum', items: [] }
      return normalizeAdapterResult(await discoverTieba({ forum, terms, limit, fetchForum: deps.fetchForum }))
    }
    const desc = typeof descriptor === 'object' && descriptor ? descriptor : null
    if (desc && typeof desc.fetch === 'function') {
      return normalizeAdapterResult(await desc.fetch({ source: key, terms, limit, forum, fetchImpl }))
    }
    if (desc && (typeof desc.url === 'string' || typeof desc.url === 'function')) {
      const url = typeof desc.url === 'function' ? desc.url(terms[0] ?? '', { terms, limit }) : String(desc.url).replace('{term}', encodeURIComponent(String(terms[0] ?? '')))
      const res = await fetchImpl(url, { headers: desc.headers ?? {} })
      if (!res?.ok) return { ok: false, reason: 'http_' + (res?.status ?? 0), items: [] }
      const body = typeof res.json === 'function' ? await res.json() : await res.text()
      const parsed = typeof desc.parse === 'function' ? desc.parse(body, { terms, limit }) : []
      return normalizeAdapterResult(parsed)
    }
    return { ok: false, reason: 'no_adapter', items: [] }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error), items: [] }
  }
}

/**
 * 多来源发现：逐个来源抓，轮转合并（保证每个成功的来源至少有一条先出现在结果里），
 * 再按 limit 截断。抓取全部可注入，缺 adapter 的来源明确返回 `no_adapter`，不静默失败。
 * @returns {{ok:boolean, items:Array, results:Array, planned:Array}}
 */
export async function discoverFromSources({ sources = null, terms = [], limit = 5, forum = '', deps = {} } = {}) {
  const list = Array.isArray(sources) && sources.length ? sources : planDiscoverySources({ forum })
  const cap = Math.max(1, Math.min(20, Number(limit) || 5))
  const results = []
  const buckets = []
  const seen = new Set()
  for (const descriptor of list) {
    const key = String(typeof descriptor === 'string' ? descriptor : descriptor?.key ?? '').trim().toLowerCase()
    const runForum = (typeof descriptor === 'object' && descriptor?.forum) || forum
    const r = await runSourceAdapter(descriptor, { terms, limit: cap, forum: runForum, deps })
    results.push({ source: key, ok: Boolean(r.ok), count: (r.items ?? []).length, reason: r.reason ?? null })
    const fresh = []
    for (const x of r.items ?? []) {
      const url = String(x?.url ?? '').trim()
      if (!url || seen.has(url)) continue
      seen.add(url)
      fresh.push({ ...x, url, source: String(x?.source ?? key).slice(0, 20) })
    }
    if (fresh.length) buckets.push(fresh)
  }
  const items = []
  for (let i = 0; items.length < cap && buckets.some((b) => b.length > i); i += 1) {
    for (const bucket of buckets) {
      if (items.length >= cap) break
      if (bucket[i]) items.push(bucket[i])
    }
  }
  return { ok: items.length > 0, items, results, planned: list.map((x) => String(typeof x === 'string' ? x : x?.key ?? '').trim().toLowerCase()) }
}
