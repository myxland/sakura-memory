/**
 * 共同回忆合集：按人物把记忆/经历归堆。
 * 只读；没有人物关联的记忆不强行归类。
 */
export function memoryCollections(db, { limit = 5 } = {}) {
  const cap = Math.max(1, Math.min(20, Number(limit) || 5))
  const out = []
  let persons = []
  try { persons = db.prepare('SELECT id, name FROM persons ORDER BY name LIMIT 20').all() } catch { return [] }
  for (const p of persons) {
    const memories = []
    const episodes = []
    try {
      memories.push(...db.prepare("SELECT m.id, m.gist, m.created_at FROM person_memories pm JOIN memories m ON m.id = pm.memory_id WHERE pm.person_id = ? AND m.lifecycle != 'deleted' ORDER BY m.created_at DESC LIMIT 5").all(p.id).map((x) => ({ id: x.id, gist: String(x.gist ?? '').slice(0, 80), at: x.created_at })))
    } catch { /* ignore */ }
    try {
      episodes.push(...db.prepare('SELECT id, summary, at, kind FROM person_episodes WHERE person_id = ? ORDER BY at DESC LIMIT 5').all(p.id).map((x) => ({ id: x.id, text: String(x.summary ?? '').slice(0, 80), at: x.at, kind: x.kind })))
    } catch { /* ignore */ }
    if (memories.length || episodes.length) out.push({ person: p.name, personId: p.id, memories, episodes })
  }
  return out.slice(0, cap)
}
