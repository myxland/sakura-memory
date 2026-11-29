/** v37.5 贴吧/NGA 只读：抓页面文本；不登录、不回帖。 */
const UA = 'Mozilla/5.0 Chrome/124'

export function stripHtml(html = '') {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

export function createReadOnlyAdapter({ id, name, fetchImpl = globalThis.fetch, readFn = null } = {}) {
  return {
    id,
    name,
    capabilities: { read: true, send: false },
    health() { return { ok: true, id, mode: 'read_only' } },
    async read({ kind = 'url', url = '', limit = 4000 } = {}) {
      if (kind !== 'url' || !url) return { ok: false, reason: 'bad_request' }
      if (typeof readFn === 'function') return { ok: true, id, ...(await readFn({ url, limit })) }
      const r = await fetchImpl(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12000) })
      if (!r.ok) return { ok: false, reason: 'http_' + r.status }
      const text = stripHtml(await r.text())
      return { ok: true, id, text: text.slice(0, Math.max(100, Math.min(10000, Number(limit) || 4000))) }
    },
  }
}

export const createTiebaAdapter = (opts = {}) => createReadOnlyAdapter({ id: 'tieba', name: '贴吧', ...opts })
export const createNgaAdapter = (opts = {}) => createReadOnlyAdapter({ id: 'nga', name: 'NGA', ...opts })
