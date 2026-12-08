/**
 * v70 B站请求层：缓存 / 节流 / 风控熔断。
 *
 * 只处理稳定元信息（view/nav）；评论、回复、动态等动态内容不缓存。
 * 不引依赖；测试可注入 fetch/now。
 */
const CACHEABLE = [/\/x\/web-interface\/view$/, /\/x\/web-interface\/wbi\/view$/, /\/x\/web-interface\/nav$/]
const BAN_CODES = new Set([-412, -352, -799, -509, -10403])
const TTL = 24 * 3600 * 1000
const MIN_GAP = 300

export function createBiliClient({ fetchImpl = globalThis.fetch, now = () => Date.now(), minGap = MIN_GAP, ttlMs = TTL } = {}) {
  const cache = new Map()
  const state = { lastAt: 0, banUntil: 0, banReason: '' }
  const cacheable = (url) => CACHEABLE.some((re) => re.test(new URL(url).pathname))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  async function getJson(url, { cookie = '', headers = {}, noCache = false } = {}) {
    const at = now()
    if (state.banUntil > at) return { ok: false, reason: 'banned', until: state.banUntil, banReason: state.banReason }
    const key = new URL(url).pathname + new URL(url).search
    if (!noCache && cacheable(url)) {
      const hit = cache.get(key)
      if (hit && at - hit.at < ttlMs) return { ok: true, data: hit.data, cached: true }
    }
    const gap = at - state.lastAt
    if (gap < minGap) await sleep(minGap - gap)
    state.lastAt = now()
    let res
    try { res = await fetchImpl(url, { headers: { ...(cookie ? { cookie } : {}), ...headers } }) } catch (e) { return { ok: false, reason: 'network', error: e.message } }
    if (!res?.ok) return { ok: false, reason: 'http_' + (res?.status ?? 0) }
    let data
    try { data = await res.json() } catch { return { ok: false, reason: 'bad_json' } }
    const code = Number(data?.code)
    if (BAN_CODES.has(code)) {
      state.banUntil = now() + 30 * 60_000
      state.banReason = 'bili_code_' + code
      return { ok: false, reason: state.banReason, until: state.banUntil, data }
    }
    if (!noCache && cacheable(url)) cache.set(key, { at, data })
    return { ok: true, data, cached: false }
  }

  return { getJson, state, clearCache: () => cache.clear() }
}
