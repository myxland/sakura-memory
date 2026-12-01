/** v50 实体/别名查询扩展。纯函数 + 可选的记忆关联。 */
export function normalizeEntityKey(value = '') {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

export function findEntityMentions(text = '', persons = []) {
  const hay = normalizeEntityKey(text)
  if (!hay) return []
  const out = []
  for (const p of persons) {
    const names = [p.name, ...(Array.isArray(p.aliases) ? p.aliases : [])].map(normalizeEntityKey).filter(Boolean)
    if (names.some((n) => n.length >= 2 && hay.includes(n))) out.push({ id: p.id, name: p.name, matched: names.filter((n) => hay.includes(n)) })
  }
  return out
}

export function entityQuery(text = '', persons = []) {
  const hits = findEntityMentions(text, persons)
  return { hits, terms: [...new Set(hits.flatMap((x) => [x.name, ...(x.matched ?? [])]).filter(Boolean))] }
}

export function entityMemoryRows(db, text, persons, { limit = 20 } = {}) {
  const hits = findEntityMentions(text, persons)
  if (!hits.length) return []
  const ids = hits.map((x) => x.id)
  const marks = ids.map(() => '?').join(',')
  try {
    return db.prepare(`SELECT m.* FROM memories m JOIN person_memories pm ON pm.memory_id = m.id WHERE pm.person_id IN (${marks}) AND m.lifecycle != 'deleted' AND m.review NOT IN ('quarantined','rejected') ORDER BY m.created_at DESC LIMIT ?`).all(...ids, Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch { return [] }
}
