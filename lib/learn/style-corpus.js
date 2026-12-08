/** v69 风格语料入口：公开 B站/Tieba 文本 → 风格学习。 */
import { createBiliAdapter } from '../channels/bili.js'
import { createTiebaAdapter } from '../channels/read-only.js'
import { learnStyle } from '../self/style-store.js'
import { ingestStyleSamples } from '../self/style-library.js'

function biliTexts(result = {}) {
  const out = []
  for (const item of Array.isArray(result.items) ? result.items : []) {
    if (item?.text) out.push(String(item.text))
    for (const r of Array.isArray(item?.replies) ? item.replies : []) if (r?.text) out.push(String(r.text))
  }
  if (!out.length && result.text) out.push(...String(result.text).split(/[。！？!?；;\n]+/).map((x) => x.trim()).filter((x) => x.length >= 3))
  return out
}

export async function learnStyleFromBili(mind, { bvid = '', url = '', limit = 20, fetchImpl, alpha = 0.2 } = {}) {
  const adapter = createBiliAdapter({ fetchImpl })
  const r = await adapter.read({ kind: 'comments', bvid, url, limit, pageSize: Math.min(20, Math.max(1, Number(limit) || 20)) })
  if (!r.ok) return { ok: false, reason: r.reason ?? 'bili_read_failed' }
  const texts = biliTexts(r)
  const learned = learnStyle(mind, { texts, source: 'bili', alpha })
  const samples = (Array.isArray(r.items) ? r.items : []).map((x) => ({ text: x?.text ?? '', likes: x?.like ?? 0 })).filter((x) => x.text)
  return { ...learned, library: ingestStyleSamples(mind, { source: 'bili', samples }) }
}

export async function learnStyleFromTieba(mind, { url = '', limit = 8000, fetchImpl, alpha = 0.2 } = {}) {
  const adapter = createTiebaAdapter({ fetchImpl })
  const r = await adapter.read({ kind: 'url', url, limit })
  if (!r.ok) return { ok: false, reason: r.reason ?? 'tieba_read_failed' }
  const texts = String(r.text ?? '').split(/[。！？!?；;\n]+/).map((x) => x.trim()).filter((x) => x.length >= 3)
  return learnStyle(mind, { texts, source: 'tieba', alpha })
}
