/** v66 事实精确查询：按 fact_key/value 直接命中，不走向量。 */
import { decryptField } from '../sem/store.js'

export function lookupFact(mind, { factKey, value, limit = 8 } = {}) {
  const key = String(factKey ?? '').trim()
  if (!key) return { ok: false, error: 'missing_fact_key' }
  try {
    const args = [key]
    let sql = "SELECT id, fact_key, value, gist, title, importance, confidence, created_at, occurred_at, pinned, protected FROM memories WHERE lifecycle = 'active' AND review NOT IN ('quarantined','rejected') AND fact_key = ?"
    if (value !== undefined && value !== null && String(value).trim()) { sql += ' AND value = ?'; args.push(String(value).trim()) }
    sql += ' ORDER BY COALESCE(occurred_at, created_at) DESC LIMIT ?'
    args.push(Math.max(1, Math.min(30, Number(limit) || 8)))
    const rows = mind.db.prepare(sql).all(...args)
    return {
      ok: true,
      items: rows.map((r) => ({
        id: r.id,
        factKey: r.fact_key,
        value: r.value,
        gist: decryptField(r.gist, mind.kek) ?? '',
        title: decryptField(r.title, mind.kek) ?? '',
        importance: Number(r.importance ?? 0),
        confidence: Number(r.confidence ?? 0),
        at: r.occurred_at ?? r.created_at,
        pinned: Number(r.pinned) === 1,
      })),
    }
  } catch (error) { return { ok: false, error: error.message } }
}
