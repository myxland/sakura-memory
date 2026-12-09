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
    .map((e) => ({ ...e, summary: looksSensitive(e.summary ?? '') ? '[已脱敏]' : e.summary }))
  const lessons = pick("SELECT person_id, text, created_at FROM person_lessons WHERE status = 'active'")
    .map((l) => ({ ...l, text: looksSensitive(l.text ?? '') ? '[已脱敏]' : l.text }))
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

export function forgetMemory(db, { id, hard = false, override = false } = {}) {
  const mid = String(id ?? '')
  if (!mid) return { ok: false, reason: 'missing_id' }
  try {
    let prot = 0
    try { prot = Number(db.prepare('SELECT protected FROM memories WHERE id = ?').get(mid)?.protected ?? 0) } catch { prot = 0 }
    if (prot === 1 && override !== true) return { ok: false, reason: 'protected', needsOverride: true }
    try { db.prepare('INSERT INTO memory_protection_audit(id, memory_id, action, at, detail) VALUES(?,?,?,?,?)').run('mpa_' + mid + '_' + Date.now(), mid, hard ? 'hard_delete' : 'forget', new Date().toISOString(), override ? 'override' : '') } catch { /* ignore */ }
    if (hard) {
      db.prepare('DELETE FROM memory_links WHERE parent_id = ? OR child_id = ?').run(mid, mid)
      const r = db.prepare('DELETE FROM memories WHERE id = ?').run(mid)
      return { ok: true, changed: Number(r.changes ?? 0), hard: true }
    }
    const r = db.prepare("UPDATE memories SET lifecycle = 'deleted' WHERE id = ? AND lifecycle != 'deleted'").run(mid)
    return { ok: true, changed: Number(r.changes ?? 0), hard: false }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 导入导出包：只恢复摘要与关系；不覆盖已有 id。 */
export function importBundle(db, { bundle } = {}) {
  if (!bundle || Number(bundle.version) !== 1) return { ok: false, reason: 'bad_bundle' }
  const at = new Date().toISOString()
  const counts = { memories: 0, persons: 0, facts: 0, lessons: 0 }
  try {
    for (const p of bundle.persons ?? []) {
      const r = db.prepare('INSERT OR IGNORE INTO persons(id, name, role, created_at) VALUES(?,?,?,?)').run(String(p.id), String(p.name ?? ''), String(p.role ?? 'other'), p.created_at ?? at)
      if (Number(r.changes ?? 0)) counts.persons += 1
    }
    for (const f of bundle.facts ?? []) {
      const r = db.prepare("INSERT OR IGNORE INTO person_facts(id, person_id, fact_key, value, confidence, status, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?)").run(
        'im_' + Math.random().toString(36).slice(2), String(f.person_id), String(f.fact_key), String(f.value ?? ''), Number(f.confidence ?? 0.5), 'current', at, at,
      )
      if (Number(r.changes ?? 0)) counts.facts += 1
    }
    for (const l of bundle.lessons ?? []) {
      const r = db.prepare("INSERT OR IGNORE INTO person_lessons(id, person_id, text, status, source, created_at, updated_at) VALUES(?,?,?,?,?,?,?)").run(
        'il_' + Math.random().toString(36).slice(2), String(l.person_id), String(l.text ?? ''), 'active', 'imported', at, at,
      )
      if (Number(r.changes ?? 0)) counts.lessons += 1
    }
    for (const m of bundle.memories ?? []) {
      const r = db.prepare("INSERT OR IGNORE INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
        String(m.id), 'owner', 'user', String(m.memory_type ?? 'semantic'), String(m.gist ?? ''), String(m.origin ?? 'imported'), 'inferred', Number(m.confidence ?? 0.5), Number(m.importance ?? 0.5), 'active', 'none', m.created_at ?? at,
      )
      if (Number(r.changes ?? 0)) counts.memories += 1
    }
    return { ok: true, counts }
  } catch (error) {
    return { ok: false, reason: error.message, counts }
  }
}
