/** v50 记忆星图 / 承诺卡。 */
export function buildMemoryGraph(db, { limit = 300 } = {}) {
  const cap = Math.max(1, Math.min(500, Number(limit) || 300))
  let rows = []
  try { rows = db.prepare("SELECT id, gist, title, importance, confidence, pinned, protected, memory_type, created_at FROM memories WHERE lifecycle = 'active' AND review NOT IN ('quarantined','rejected')").all() } catch { rows = [] }
  const scored = rows.map((r) => ({ ...r, score: Number((Number(r.importance ?? 0) * 0.5 + Number(r.confidence ?? 0) * 0.2 + (r.pinned ? 0.2 : 0) + (r.protected ? 0.1 : 0)).toFixed(4)) })).sort((a, b) => b.score - a.score).slice(0, cap)
  const nodes = scored.map((r) => ({ id: r.id, kind: 'memory', label: String(r.gist ?? r.title ?? '').slice(0, 60), score: r.score, type: r.memory_type, created_at: r.created_at }))
  const edges = []
  try {
    const ids = nodes.map((n) => n.id)
    if (ids.length) {
      const marks = ids.map(() => '?').join(',')
      const links = db.prepare(`SELECT pm.person_id, pm.memory_id, p.name FROM person_memories pm JOIN persons p ON p.id = pm.person_id WHERE pm.memory_id IN (${marks})`).all(...ids)
      const people = new Map()
      for (const l of links) {
        if (!people.has(l.person_id)) { people.set(l.person_id, { id: l.person_id, kind: 'person', label: l.name, score: 1 }); nodes.push(people.get(l.person_id)) }
        edges.push({ from: l.person_id, to: l.memory_id, kind: 'about' })
      }
    }
  } catch { /* graph is optional */ }
  try {
    const ids = nodes.filter((n) => n.kind === 'memory').map((n) => n.id)
    if (ids.length) {
      const marks = ids.map(() => '?').join(',')
      const links = db.prepare(`SELECT parent_id, child_id FROM memory_links WHERE parent_id IN (${marks}) AND child_id IN (${marks})`).all(...ids, ...ids)
      for (const l of links) edges.push({ from: l.parent_id, to: l.child_id, kind: 'link' })
    }
  } catch { /* links optional */ }
  return { ok: true, nodes, edges, total: rows.length, shown: nodes.length }
}

export function promiseCards(db, { limit = 20 } = {}) {
  try {
    return { ok: true, items: db.prepare('SELECT id, text, due_at, state, person_id, created_at, settled_at FROM promises ORDER BY CASE state WHEN \'open\' THEN 0 ELSE 1 END, due_at IS NULL, due_at LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20))) }
  } catch { return { ok: true, items: [] } }
}
