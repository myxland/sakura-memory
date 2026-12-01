/**
 * 全局搜索：卡、宿主记忆、人物。
 * 只读；不搜卡内记忆（后续可按需扩展）。
 */
export function searchAll({ db, cards = [], q = '', limit = 8 } = {}) {
  const term = String(q ?? '').trim()
  if (!term) return { ok: true, q: '', cards: [], memories: [], persons: [] }
  const like = '%' + term + '%'
  const cap = Math.max(1, Math.min(20, Number(limit) || 8))
  const hits = (cards ?? []).filter((c) => String(c.name ?? '').includes(term) || String(c.oneLine ?? c.one_line ?? '').includes(term)).slice(0, cap)
    .map((c) => ({ id: c.id, name: c.name, oneLine: c.oneLine ?? c.one_line ?? '' }))
  let memories = []
  try {
    memories = db.prepare("SELECT id, gist, created_at FROM memories WHERE lifecycle != 'deleted' AND gist LIKE ? ORDER BY created_at DESC LIMIT ?").all(like, cap)
      .map((m) => ({ id: m.id, gist: String(m.gist ?? '').slice(0, 120), at: m.created_at }))
  } catch { memories = [] }
  let persons = []
  try {
    persons = db.prepare('SELECT id, name FROM persons WHERE name LIKE ? LIMIT ?').all(like, cap)
  } catch { persons = [] }
  return { ok: true, q: term, cards: hits, memories, persons }
}
