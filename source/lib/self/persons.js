/**
 * 人物骨架（P0-5）：owner 建档、person.fact、记忆关联、按人召回。
 *
 * 设计取舍（P0 骨架）：
 * - 只做最小实体与关联，不做印象/经历（P1 再扩）；
 * - 事实写入**过 G-Write 的 fact_key 冲突规则**：同键不同值 → supersede 旧条（保留历史，不删）；
 * - 人物档案正文（profile）不进事件流；事实带证据引用（quote/原话哈希由调用方给）。
 */

import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export const OWNER_ID = 'person_owner'

/**
 * 确保 owner 存在（启动时调用，幂等）。
 * @returns {{ok:boolean, id:string, created:boolean}}
 */
export function ensureOwner(db, { name = '你', nowMs } = {}) {
  const now = nowIso(nowMs)
  try {
    const row = db.prepare("SELECT id FROM persons WHERE role = 'owner' LIMIT 1").get()
    if (row) return { ok: true, id: row.id, created: false }
    db.prepare(
      `INSERT INTO persons(id, name, profile_json, updated_at, role, aliases_json, first_seen, last_seen, status)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    ).run(OWNER_ID, name, JSON.stringify({}), now, 'owner', JSON.stringify(['你', '我']), now, now, 'active')
    return { ok: true, id: OWNER_ID, created: true }
  } catch (error) {
    return { ok: false, id: null, created: false, reason: error.message }
  }
}

/**
 * 按 id / 名字 / 别名解析人物；找不到且 create=true 则建档。
 * @returns {{ok:boolean, id?:string, created?:boolean, reason?:string}}
 */
export function resolvePerson(db, ref, { role = 'friend', create = true, nowMs } = {}) {
  const key = String(ref ?? '').trim()
  if (!key) return { ok: false, reason: 'empty_person' }
  const now = nowIso(nowMs)
  try {
    const byId = db.prepare('SELECT id FROM persons WHERE id = ?').get(key)
    if (byId) {
      db.prepare('UPDATE persons SET last_seen = ? WHERE id = ?').run(now, byId.id)
      return { ok: true, id: byId.id, created: false }
    }
    const byName = db.prepare('SELECT id FROM persons WHERE name = ?').get(key)
    if (byName) {
      db.prepare('UPDATE persons SET last_seen = ? WHERE id = ?').run(now, byName.id)
      return { ok: true, id: byName.id, created: false }
    }
    // 别名精确匹配（JSON 数组里逐条比较；P0 不做模糊匹配）
    const rows = db.prepare("SELECT id, aliases_json FROM persons WHERE aliases_json IS NOT NULL AND aliases_json != '[]'").all()
    for (const row of rows) {
      let aliases = []
      try {
        aliases = JSON.parse(row.aliases_json)
      } catch {
        aliases = []
      }
      if (Array.isArray(aliases) && aliases.includes(key)) {
        db.prepare('UPDATE persons SET last_seen = ? WHERE id = ?').run(now, row.id)
        return { ok: true, id: row.id, created: false }
      }
    }
    if (!create) return { ok: false, reason: 'person_not_found' }
    const id = `person_${ulid(nowMs)}`
    db.prepare(
      `INSERT INTO persons(id, name, profile_json, updated_at, role, aliases_json, first_seen, last_seen, status)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    ).run(id, key, JSON.stringify({}), now, role, '[]', now, now, 'active')
    return { ok: true, id, created: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/**
 * 写一条人物事实（同键不同值 → 旧条 superseded，保留历史）。
 * @returns {{ok:boolean, id?:string, superseded?:string|null, reason?:string}}
 */
export function addFact(db, { personId, factKey, value, quote = null, nowMs, evidenceRefs = [] } = {}) {
  const pid = String(personId ?? '')
  const key = String(factKey ?? '').trim()
  const val = value == null ? null : String(value)
  if (!pid || !key) return { ok: false, reason: 'missing_person_or_key' }
  if (key.length > 24 || /[，。；、！？\s]/.test(key)) return { ok: false, reason: 'invalid_fact_key' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const id = `pf_${ulid(now)}`
    let superseded = null
    db.exec('BEGIN IMMEDIATE')
    try {
      const old = db.prepare("SELECT id, value FROM person_facts WHERE person_id = ? AND fact_key = ? AND status = 'current'").get(pid, key)
      if (old && old.value !== val) {
        db.prepare("UPDATE person_facts SET status = 'superseded', last_seen = ? WHERE id = ?").run(nowIso(now), old.id)
        superseded = old.id
      }
      if (old && old.value === val) {
        db.prepare('UPDATE person_facts SET last_seen = ? WHERE id = ?').run(nowIso(now), old.id)
        db.exec('COMMIT')
        return { ok: true, id: old.id, superseded: null, unchanged: true }
      }
      db.prepare(
        `INSERT INTO person_facts(id, person_id, fact_key, value, confidence, evidence_refs, first_seen, last_seen, status, quote)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, pid, key, val, 0.6, JSON.stringify(evidenceRefs), nowIso(now), nowIso(now), 'current', quote == null ? null : String(quote).slice(0, 200))
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* ignore */
      }
      throw error
    }
    return { ok: true, id, superseded }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 人物列表（带事实条数） */
export function listPersons(db) {
  try {
    return db
      .prepare(
        `SELECT p.id, p.name, p.role, p.status, p.first_seen, p.last_seen,
                (SELECT COUNT(*) FROM person_facts f WHERE f.person_id = p.id AND f.status = 'current') AS facts
         FROM persons p ORDER BY CASE WHEN p.role = 'owner' THEN 0 ELSE 1 END, p.last_seen DESC`,
      )
      .all()
  } catch {
    return []
  }
}

/** 单个人物 + 事实 */
export function getPerson(db, ref) {
  const r = resolvePerson(db, ref, { create: false })
  if (!r.ok) return null
  try {
    const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(r.id)
    const facts = db.prepare("SELECT id, fact_key, value, status, quote, first_seen, last_seen FROM person_facts WHERE person_id = ? AND status = 'current' ORDER BY fact_key").all(r.id)
    return { ...person, facts }
  } catch {
    return null
  }
}

/** 把记忆挂到人身上（幂等） */
export function linkMemory(db, personId, memoryId, relation = 'about') {
  try {
    db.prepare('INSERT INTO person_memories(person_id, memory_id, relation) VALUES(?,?,?) ON CONFLICT(person_id, memory_id) DO NOTHING').run(personId, memoryId, relation)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
