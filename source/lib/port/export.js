import { looksSensitive } from '../util/text.js'

/**
 * 数据导出与遗忘。
 * 导出：只带可读摘要与关系，不带敏感正文/原话。
 * 忘记某人：事实、共同经历、关联记忆一起标记删除（不物理抹除，便于审计）。
 */
export function exportBundle(db, { cards = [] } = {}) {
  const pick = (sql, ...args) => {
    try { return db.prepare(sql).all(...args) } catch { return [] }
  }
  const memories = pick("SELECT id, memory_type, gist, origin, confidence, importance, created_at FROM memories WHERE lifecycle != 'deleted' ORDER BY created_at DESC LIMIT 1000")
    .map((m) => ({ ...m, gist: looksSensitive(m.gist ?? '') ? '[已脱敏]' : m.gist }))
  const persons = pick('SELECT id, name, role, created_at FROM persons')
  const facts = pick("SELECT person_id, fact_key, value, confidence FROM person_facts WHERE status = 'current'")
    .map((f) => ({ ...f, value: looksSensitive(f.value ?? '') ? '[已脱敏]' : f.value }))
  const episodes = pick('SELECT person_id, at, summary, kind FROM person_episodes ORDER BY at DESC LIMIT 500')
  const lessons = pick("SELECT person_id, text, created_at FROM person_lessons WHERE status = 'active'")
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: (cards ?? []).map((c) => ({ id: c.id, name: c.name })),
    counts: { memories: memories.length, persons: persons.length, facts: facts.length, episodes: episodes.length, lessons: lessons.length },
    memories,
    persons,
    facts,
    episodes,
    lessons,
  }
}

export function forgetPerson(db, { personId } = {}) {
  const pid = String(personId ?? '')
  if (!pid) return { ok: false, reason: 'missing_person' }
  let memoryIds = []
  try {
    memoryIds = db.prepare('SELECT memory_id FROM person_memories WHERE person_id = ?').all(pid).map((r) => r.memory_id)
  } catch {
    memoryIds = []
  }
  try {
    db.prepare("UPDATE person_facts SET status = 'deleted' WHERE person_id = ?").run(pid)
    db.prepare("UPDATE person_lessons SET status = 'retired' WHERE person_id = ?").run(pid)
    for (const mid of memoryIds) db.prepare("UPDATE memories SET lifecycle = 'deleted' WHERE id = ?").run(mid)
    return { ok: true, memories: memoryIds.length }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function forgetMemory(db, { id } = {}) {
  const mid = String(id ?? '')
  if (!mid) return { ok: false, reason: 'missing_id' }
  try {
    const r = db.prepare("UPDATE memories SET lifecycle = 'deleted' WHERE id = ? AND lifecycle != 'deleted'").run(mid)
    return { ok: true, changed: Number(r.changes ?? 0) }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
