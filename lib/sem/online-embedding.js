/** v60 在线 OpenAI 兼容 embedding；只读本地配置文件，不把 key 写进仓库。 */
import fs from 'node:fs'
import path from 'node:path'

export const DEFAULT_ONLINE_FILE = path.resolve(import.meta.dirname, '..', '..', 'embedding.txt')

export function loadOnlineConfig({ file = process.env.DSH_MIND_EMBEDDING_FILE ?? DEFAULT_ONLINE_FILE } = {}) {
  const candidates = [file, path.resolve(process.cwd(), 'embedding.txt')].filter(Boolean)
  for (const f of candidates) {
    try {
      if (!fs.existsSync(f)) continue
      const text = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')
      const get = (re) => {
        const m = text.match(re)
        return m ? m[1].trim() : ''
      }
      const key = get(/^\s*(?:key|api[_-]?key)\s*[:：]\s*(\S+)/im)
      const url = get(/^\s*(?:openApi兼容url|base[_-]?url|url)\s*[:：]\s*(\S+)/im).replace(/\/+$/, '')
      const model = get(/^\s*(?:模型名称|model)\s*[:：]\s*(\S+)/im)
      const dim = Number(get(/^\s*(?:维度|dim(?:ension)?)\s*[:：]\s*(\d+)/im)) || 0
      const prefer = (get(/^\s*(?:prefer|优先级)\s*[:：]\s*(\S+)/im) || 'local').toLowerCase()
      if (key && url && model) return { ok: true, key, url, model, dim, prefer, file: f }
    } catch { /* try next */ }
  }
  return { ok: false, reason: 'online_embedding_not_configured' }
}

export async function createOnlineEmbedder({ file, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
  const cfg = loadOnlineConfig({ file })
  if (!cfg.ok) return { available: false, reason: cfg.reason, embed: async (x) => (x ?? []).map(() => null), embedOne: async () => null, close: async () => {} }
  if (typeof fetchImpl !== 'function') return { available: false, reason: 'fetch_unavailable', embed: async (x) => (x ?? []).map(() => null), embedOne: async () => null, close: async () => {} }
  const endpoint = cfg.url + '/embeddings'
  async function embed(texts = [], o = {}) {
    const list = Array.from(texts ?? []).map((x) => String(x ?? ''))
    if (!list.length) return []
    const out = []
    for (let i = 0; i < list.length; i += 10) {
      const part = list.slice(i, i + 10)
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), timeoutMs)
      try {
        const res = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key }, body: JSON.stringify({ model: cfg.model, input: part }), signal: ctrl.signal })
        if (!res.ok) throw new Error('online_embedding_http_' + res.status)
        const j = await res.json()
        const data = j?.data ?? []
        for (let k = 0; k < part.length; k += 1) out.push(Array.isArray(data[k]?.embedding) ? data[k].embedding.map(Number) : null)
      } catch {
        for (let k = 0; k < part.length; k += 1) out.push(null)
      } finally { clearTimeout(timer) }
    }
    return out
  }
  return { available: true, provider: 'online', model: cfg.model, dim: cfg.dim || null, embed, embedOne: async (text, o) => (await embed([text], o))[0] ?? null, close: async () => {} }
}
