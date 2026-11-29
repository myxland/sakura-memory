/** v37.3 B 站只读 adapter：视频评论；不发评论。 */
import { bvidOf, fetchBiliComments } from '../learn/bili.js'

export function createBiliAdapter({ fetchImpl = globalThis.fetch } = {}) {
  return {
    id: 'bili',
    name: 'B站',
    capabilities: { read: true, send: false },
    health() { return { ok: true, id: 'bili', mode: 'read_only' } },
    async read({ kind = 'comments', url = '', limit = 8 } = {}) {
      if (kind !== 'comments') return { ok: false, reason: 'unsupported_kind' }
      const bvid = bvidOf(url)
      if (!bvid) return { ok: false, reason: 'no_bvid' }
      const r = await fetchBiliComments(url, { fetchImpl, limit })
      if (!r.ok) return { ok: false, reason: r.reason }
      return { ok: true, bvid, count: r.count ?? 0, text: r.text ?? '', items: String(r.text ?? '').split('\n').filter(Boolean).slice(0, limit) }
    },
  }
}
