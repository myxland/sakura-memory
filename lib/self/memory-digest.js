/**
 * v70 每日记忆摘要：把已有 memories 压成一段按天稳定的文字。
 *
 * 单一真源：memories 表；这里只做投影与当天缓存，不写新记忆。
 * 当天缓存优先，保证前缀稳定；跨天或手动重建才重算。
 */
import { getMeta, setMeta } from '../db/db.js'
import { decField } from '../crypto/fields.js'

const MAX_CHARS = 1200
const TOP_K = 24

function dayKey(nowMs) { return new Date(nowMs).toISOString().slice(0, 10) }
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t }

export function buildMemoryDigest(db, { nowMs = Date.now(), maxChars = MAX_CHARS, topK = TOP_K, rebuild = false, kek = null } = {}) {
  const key = 'memory.digest.' + dayKey(nowMs)
  if (!rebuild) {
    try {
      const cached = getMeta(db, key, null)
      if (cached) return { ok: true, cached: true, text: String(cached), at: dayKey(nowMs) }
    } catch { /* ignore */ }
  }
  let rows = []
  try {
    rows = db.prepare("SELECT title, gist, importance, created_at FROM memories WHERE gist IS NOT NULL AND gist != '' AND (lifecycle IS NULL OR lifecycle = 'active') ORDER BY COALESCE(importance, 0) DESC, created_at DESC LIMIT ?").all(Math.max(1, Math.min(100, Number(topK) || TOP_K)))
  } catch { rows = [] }
  const seen = new Set()
  const parts = []
  for (const r of rows) {
    const raw = r.gist || r.title
    const decoded = String(raw ?? '').startsWith('enc:v1:') ? (kek ? decField(raw, kek) : '') : raw
    const text = clip(decoded, 80)
    if (!text || seen.has(text)) continue
    seen.add(text)
    parts.push('· ' + text)
    if (parts.join('\n').length >= Math.max(200, Math.min(4000, Number(maxChars) || MAX_CHARS))) break
  }
  const body = parts.join('\n').slice(0, Math.max(200, Math.min(4000, Number(maxChars) || MAX_CHARS)))
  const text = body ? '【今天记得】\n' + body : ''
  try { setMeta(db, key, text) } catch { /* cache best-effort */ }
  return { ok: true, cached: false, text, count: parts.length, at: dayKey(nowMs) }
}

export function memoryDigestBrief(db, opts = {}) {
  return buildMemoryDigest(db, opts).text
}
