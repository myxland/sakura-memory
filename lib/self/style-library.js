/**
 * v70 风格库：按来源保留少量高赞/高质量样本，回帖/聊天前检索参考。
 *
 * 只学口气，不照抄；样本不扩写、不复制到 prompt 全文。
 * 与 style_profiles 同一个风格系统：profile 是统计，library 是参考样本。
 */
const MAX_PER_SOURCE = 40
const WATER = /^(?:\+?3|6|哈+|啊+|dd|cy|顶|好|赞|草|乐|典|难绷|插眼|mark|留名)[。！？!?~～]*$/i
const AD = /(加群|广告|代练|私信|链接|https?:\/\/|微信|qq群|扫码|淘宝|拼多多)/i

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS style_library (
    source TEXT NOT NULL,
    text TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL,
    PRIMARY KEY(source, text)
  )`)
}

export function ingestStyleSamples(mind, { source = '', samples = [], nowMs = Date.now() } = {}) {
  const src = String(source ?? '').trim().slice(0, 80)
  if (!src) return { ok: false, reason: 'missing_source' }
  ensure(mind.db)
  const at = new Date(nowMs).toISOString()
  let added = 0
  const stmt = mind.db.prepare('INSERT OR IGNORE INTO style_library(source, text, likes, at) VALUES(?,?,?,?)')
  for (const s of Array.isArray(samples) ? samples : []) {
    const text = String(typeof s === 'string' ? s : s?.text ?? '').replace(/\s+/g, ' ').trim()
    if (text.length < 4 || text.length > 160) continue
    if (WATER.test(text) || AD.test(text)) continue
    const likes = Number(typeof s === 'object' ? s.likes : 0) || 0
    const r = stmt.run(src, text, likes, at)
    if (Number(r.changes) > 0) added += 1
  }
  // 每来源只留赞数最高的 40 条；同赞按新到旧。
  const keep = mind.db.prepare('SELECT text FROM style_library WHERE source = ? ORDER BY likes DESC, at DESC LIMIT ?').all(src, MAX_PER_SOURCE).map((x) => x.text)
  if (keep.length) {
    const placeholders = keep.map(() => '?').join(',')
    mind.db.prepare(`DELETE FROM style_library WHERE source = ? AND text NOT IN (${placeholders})`).run(src, ...keep)
  }
  return { ok: true, source: src, added, total: keep.length }
}

function bigrams(s) {
  const chars = String(s ?? '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
  const out = new Set()
  for (let i = 0; i + 2 <= chars.length; i += 1) out.add(chars.slice(i, i + 2))
  return out
}

export function retrieveStyleSamples(mind, { source = '', query = '', n = 4 } = {}) {
  try {
    ensure(mind.db)
    const src = String(source ?? '').trim()
    if (!src) return { ok: true, refs: [], empty: true }
    const rows = mind.db.prepare('SELECT text, likes FROM style_library WHERE source = ? LIMIT ?').all(src, MAX_PER_SOURCE)
    if (!rows.length) return { ok: true, refs: [], empty: true }
    const avg = rows.reduce((a, r) => a + String(r.text).length, 0) / rows.length
    const tb = bigrams(query)
    const refs = rows.map((r) => {
      const sb = bigrams(r.text)
      let overlap = 0
      for (const g of tb) if (sb.has(g)) overlap += 1
      const lenScore = 1 - Math.min(1, Math.abs(String(r.text).length - avg) / Math.max(avg, 1))
      return { text: r.text, likes: Number(r.likes) || 0, score: Number((overlap * 2 + lenScore + Math.log10((Number(r.likes) || 0) + 1)).toFixed(2)) }
    }).sort((a, b) => b.score - a.score)
    return { ok: true, source: src, refs: refs.slice(0, Math.max(1, Math.min(10, Number(n) || 4))), total: rows.length }
  } catch { return { ok: false, refs: [] } }
}

export function listStyleSources(mind) {
  try {
    ensure(mind.db)
    return mind.db.prepare('SELECT source, COUNT(*) AS count, MAX(likes) AS maxLikes, MAX(at) AS at FROM style_library GROUP BY source ORDER BY count DESC').all()
  } catch { return [] }
}
