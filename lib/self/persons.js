/**
 * 人物骨架（P0-5）：owner 建档、person.fact、记忆关联、按人召回。
 *
 * 设计取舍（P0 骨架）：
 * - 只做最小实体与关联，不做印象/经历（P1 再扩）；
 * - 事实写入**过 G-Write 的 fact_key 冲突规则**：同键不同值 → supersede 旧条（保留历史，不删）；
 * - 人物档案正文（profile）不进事件流；事实带证据引用（quote/原话哈希由调用方给）。
 */

import { ulid } from '../util/ids.js'
import { encField, decField } from '../crypto/fields.js'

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
export function addFact(db, { personId, factKey, value, quote = null, nowMs, evidenceRefs = [], sensitivity = 'normal', kek = null } = {}) {
  const pid = String(personId ?? '')
  const key = String(factKey ?? '').trim()
  const val = value == null ? null : String(value)
  if (!pid || !key) return { ok: false, reason: 'missing_person_or_key' }
  if (key.length > 24 || /[，。；、！？\s]/.test(key)) return { ok: false, reason: 'invalid_fact_key' }
  const SENS = new Set(['personal', 'sensitive', 'restricted'])
  const sens = SENS.has(sensitivity) ? sensitivity : 'normal'
  const sealed = sens !== 'normal' && kek && kek.keyHex
  const seal = (v) => (v == null ? null : sealed ? encField(v, kek) : v)
  const open = (v) => (v == null ? null : sealed ? decField(v, kek) : v)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const id = `pf_${ulid(now)}`
    let superseded = null
    db.exec('BEGIN IMMEDIATE')
    try {
      const old = db.prepare("SELECT id, value FROM person_facts WHERE person_id = ? AND fact_key = ? AND status = 'current'").get(pid, key)
      const oldPlain = old ? (sealed ? decField(old.value, kek) : old.value) : null
      if (old && oldPlain !== val) {
        db.prepare("UPDATE person_facts SET status = 'superseded', last_seen = ? WHERE id = ?").run(nowIso(now), old.id)
        superseded = old.id
      }
      if (old && oldPlain === val) {
        db.prepare('UPDATE person_facts SET last_seen = ? WHERE id = ?').run(nowIso(now), old.id)
        db.exec('COMMIT')
        return { ok: true, id: old.id, superseded: null, unchanged: true }
      }
      db.prepare(
        `INSERT INTO person_facts(id, person_id, fact_key, value, confidence, evidence_refs, first_seen, last_seen, status, quote, sensitivity)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
          id,
          pid,
          key,
          seal(val),
          0.6,
          JSON.stringify(evidenceRefs),
          nowIso(now),
          nowIso(now),
          'current',
          quote == null ? null : seal(String(quote).slice(0, 200)),
          sens,
        )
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

/** 某个人关联的记忆（按时间倒序；敏感字段用 KEK 解） */
export function memoriesOf(db, personId, { limit = 20, kek = null } = {}) {
  try {
    const rows = db
      .prepare(
        `SELECT m.id, m.gist, m.title, m.quote, m.origin, m.review, m.created_at, m.sensitivity
         FROM person_memories pm JOIN memories m ON m.id = pm.memory_id
         WHERE pm.person_id = ? AND m.lifecycle != 'deleted'
         ORDER BY m.created_at DESC LIMIT ?`,
      )
      .all(String(personId), Math.max(1, Math.min(100, Number(limit) || 20)))
    return rows.map((r) => ({
      id: r.id,
      gist: r.gist == null ? null : decField(r.gist, kek),
      title: r.title == null ? null : decField(r.title, kek),
      quote: r.quote == null ? null : decField(r.quote, kek),
      origin: r.origin,
      review: r.review,
      sensitivity: r.sensitivity,
      at: r.created_at,
    }))
  } catch {
    return []
  }
}

/** 人物列表（带事实条数） */
export function listPersons(db) {
  try {
    return db
      .prepare(
        `SELECT p.id, p.name, p.role, p.status, p.first_seen, p.last_seen, p.aliases_json, p.profile_json,
                (SELECT COUNT(*) FROM person_facts f WHERE f.person_id = p.id AND f.status = 'current') AS facts
         FROM persons p ORDER BY CASE WHEN p.role = 'owner' THEN 0 ELSE 1 END, p.last_seen DESC`,
      )
      .all()
  } catch {
    return []
  }
}

/** 单个人物 + 事实 */
export function setPersonAliases(db, ref, aliases, { nowMs } = {}) {
  const r = resolvePerson(db, ref, { create: false })
  if (!r.ok) return { ok: false, reason: r.reason }
  const list = [...new Set((Array.isArray(aliases) ? aliases : []).map((x) => String(x).trim()).filter((x) => x && x.length <= 40))].slice(0, 20)
  try {
    db.prepare('UPDATE persons SET aliases_json = ?, last_seen = ? WHERE id = ?').run(JSON.stringify(list), nowIso(nowMs), r.id)
    return { ok: true, id: r.id, aliases: list }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function mergePersons(db, fromRef, toRef, { nowMs } = {}) {
  const a = resolvePerson(db, fromRef, { create: false })
  const b = resolvePerson(db, toRef, { create: false })
  if (!a.ok || !b.ok) return { ok: false, reason: 'person_not_found' }
  if (a.id === b.id) return { ok: false, reason: 'same_person' }
  const now = nowIso(nowMs)
  try {
    db.exec('CREATE TABLE IF NOT EXISTS person_merges(id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, at TEXT NOT NULL)')
    db.exec('BEGIN IMMEDIATE')
    const from = db.prepare('SELECT * FROM persons WHERE id = ?').get(a.id)
    const to = db.prepare('SELECT * FROM persons WHERE id = ?').get(b.id)
    const fromAliases = (() => { try { return JSON.parse(from.aliases_json || '[]') } catch { return [] } })()
    const toAliases = (() => { try { return JSON.parse(to.aliases_json || '[]') } catch { return [] } })()
    const aliases = [...new Set([...toAliases, from.name, ...fromAliases].filter((x) => x && x !== to.name))].slice(0, 20)
    db.prepare('UPDATE persons SET aliases_json = ?, last_seen = ? WHERE id = ?').run(JSON.stringify(aliases), now, b.id)
    // 事实：同键冲突时旧源转 superseded，不破坏目标 current
    const facts = db.prepare("SELECT id, fact_key FROM person_facts WHERE person_id = ? AND status = 'current'").all(a.id)
    for (const f of facts) {
      const clash = db.prepare("SELECT id FROM person_facts WHERE person_id = ? AND fact_key = ? AND status = 'current'").get(b.id, f.fact_key)
      if (clash) db.prepare("UPDATE person_facts SET status = 'superseded', last_seen = ? WHERE id = ?").run(now, f.id)
      else db.prepare('UPDATE person_facts SET person_id = ?, last_seen = ? WHERE id = ?').run(b.id, now, f.id)
    }
    // 其他附属表
    for (const table of ['person_episodes', 'person_memories', 'person_lessons', 'person_impression_log']) {
      try { db.prepare('UPDATE ' + table + ' SET person_id = ? WHERE person_id = ?').run(b.id, a.id) } catch { /* ignore */ }
    }
    const imps = db.prepare('SELECT dim, value, evidence_refs FROM person_impressions WHERE person_id = ?').all(a.id)
    for (const x of imps) {
      const cur = db.prepare('SELECT value FROM person_impressions WHERE person_id = ? AND dim = ?').get(b.id, x.dim)
      if (cur) db.prepare('UPDATE person_impressions SET value = MAX(value, ?), updated_at = ? WHERE person_id = ? AND dim = ?').run(Number(x.value) || 0, now, b.id, x.dim)
      else db.prepare('INSERT INTO person_impressions(person_id, dim, value, evidence_refs, updated_at) VALUES(?,?,?,?,?)').run(b.id, x.dim, Number(x.value) || 0, x.evidence_refs ?? '[]', now)
      db.prepare('DELETE FROM person_impressions WHERE person_id = ? AND dim = ?').run(a.id, x.dim)
    }
    db.prepare("UPDATE persons SET status = 'merged', aliases_json = '[]', profile_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify({ merged_into: b.id }), now, a.id)
    try { db.prepare('INSERT INTO person_merges(id, from_id, to_id, at) VALUES(?,?,?,?)').run('pm_' + a.id, a.id, b.id, now) } catch { /* ignore */ }
    db.exec('COMMIT')
    return { ok: true, from: a.id, to: b.id, aliases }
  } catch (error) { try { db.exec('ROLLBACK') } catch { /* ignore */ } return { ok: false, reason: error.message } }
}

export function setPersonProfile(db, ref, profile, { merge = true, nowMs } = {}) {
  const r = resolvePerson(db, ref, { create: false })
  if (!r.ok) return { ok: false, reason: r.reason }
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return { ok: false, reason: 'bad_profile' }
  try {
    const cur = db.prepare('SELECT profile_json FROM persons WHERE id = ?').get(r.id)
    let prev = {}
    try { prev = JSON.parse(cur?.profile_json || '{}') } catch { prev = {} }
    const next = merge ? { ...prev, ...profile } : profile
    db.prepare('UPDATE persons SET profile_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(next), nowIso(nowMs), r.id)
    return { ok: true, id: r.id, profile: next }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function getPerson(db, ref, { kek = null } = {}) {
  const r = resolvePerson(db, ref, { create: false })
  if (!r.ok) return null
  try {
    const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(r.id)
    const facts = db.prepare("SELECT id, fact_key, value, status, quote, sensitivity, first_seen, last_seen FROM person_facts WHERE person_id = ? AND status = 'current' ORDER BY fact_key").all(r.id).map((f) => ({ ...f, value: f.value == null ? null : decField(f.value, kek), quote: f.quote == null ? null : decField(f.quote, kek) }))
    const factHistory = db.prepare("SELECT id, fact_key, value, status, quote, first_seen, last_seen FROM person_facts WHERE person_id = ? AND status != 'current' ORDER BY last_seen DESC LIMIT 20").all(r.id).map((f) => ({ ...f, value: f.value == null ? null : decField(f.value, kek), quote: f.quote == null ? null : decField(f.quote, kek) }))
    return { ...person, facts, factHistory }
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

﻿// ── 印象与经历（P1）──────────────────────────────────────────

export const IMPRESSION_DIMS = Object.freeze(['trust', 'closeness', 'respect', 'attraction', 'resentment'])
export const IMPRESSION_BUDGET = Object.freeze({ trust: 0.3, closeness: 0.3, respect: 0.2, attraction: 0.2, resentment: 0.3 })
const DIM_LABEL = Object.freeze({ trust: '信任', closeness: '亲近', respect: '敬重', attraction: '心动', resentment: '怨气' })

const clamp11 = (v) => Math.max(-1, Math.min(1, v))

/** 当前印象（{dim: {value, evidence, updatedAt}}） */
export function impressionOf(db, personId) {
  const out = {}
  try {
    for (const row of db.prepare('SELECT dim, value, evidence_refs, updated_at FROM person_impressions WHERE person_id = ?').all(String(personId))) {
      out[row.dim] = { value: Number(row.value), evidence: safeParse(row.evidence_refs, []), updatedAt: row.updated_at }
    }
  } catch {
    /* ignore */
  }
  return out
}

/**
 * 更新一个印象维度：带 30 天预算与证据。
 * @returns {{ok:boolean, value?:number, reason?:string}}
 */
export function applyImpression(db, { personId, dim, delta, evidenceRef = null, nowMs, windowMs } = {}) {
  const pid = String(personId ?? '')
  if (!pid || !IMPRESSION_DIMS.includes(dim)) return { ok: false, reason: 'invalid_dim' }
  const d = clamp11(Number(delta ?? 0))
  if (!Number.isFinite(d) || d === 0) return { ok: false, reason: 'invalid_delta' }
  if (Math.abs(d) > 0.2) return { ok: false, reason: 'delta_too_large' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const win = Number.isFinite(windowMs) ? windowMs : 30 * 24 * 3600 * 1000
  const cutoff = new Date(now - win).toISOString()
  try {
    const used = Number(
      db.prepare('SELECT COALESCE(SUM(ABS(delta)),0) AS s FROM person_impression_log WHERE person_id = ? AND dim = ? AND at >= ?').get(pid, dim, cutoff)?.s ?? 0,
    )
    const budget = IMPRESSION_BUDGET[dim] ?? 0.2
    if (used + Math.abs(d) > budget + 1e-9) return { ok: false, reason: 'impression_budget_exceeded' }
    const cur = db.prepare('SELECT value, evidence_refs FROM person_impressions WHERE person_id = ? AND dim = ?').get(pid, dim)
    const next = clamp11((cur ? Number(cur.value) : 0) + d)
    const evidence = [...safeParse(cur?.evidence_refs, []), evidenceRef].filter(Boolean).slice(-20)
    db.prepare(
      `INSERT INTO person_impressions(person_id, dim, value, evidence_refs, updated_at)
       VALUES(?,?,?,?,?)
       ON CONFLICT(person_id, dim) DO UPDATE SET value=excluded.value, evidence_refs=excluded.evidence_refs, updated_at=excluded.updated_at`,
    ).run(pid, dim, next, JSON.stringify(evidence), new Date(now).toISOString())
    db.prepare('INSERT INTO person_impression_log(id, person_id, dim, delta, evidence_ref, at) VALUES(?,?,?,?,?,?)').run(
      `il_${ulid(now)}`, pid, dim, d, evidenceRef == null ? null : String(evidenceRef).slice(0, 120), new Date(now).toISOString(),
    )
    return { ok: true, value: next }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 记一段共同经历 */
export function addEpisode(db, { personId, summary, at, refs = [], kind = 'event', nowMs } = {}) {
  const pid = String(personId ?? '')
  const text = String(summary ?? '').trim()
  if (!pid || !text) return { ok: false, reason: 'missing_person_or_summary' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const id = `pe_${ulid(now)}`
  try {
db.prepare('INSERT INTO person_episodes(id, person_id, at, summary, event_refs, kind, created_at) VALUES(?,?,?,?,?,?,?)').run(
    id, pid, String(at ?? new Date(now).toISOString()), text.slice(0, 300), JSON.stringify(refs.slice(0, 20)), String(kind ?? 'event').slice(0, 20), new Date(now).toISOString(),
    )
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 删除一条"当前"事实（状态置 deleted，保留历史；需要 archive.allowEdit 放行） */
export function deleteFact(db, { personId, factKey, nowMs } = {}) {
  const pid = String(personId ?? '')
  const key = String(factKey ?? '').trim()
  if (!pid || !key) return { ok: false, reason: 'missing_person_or_key' }
  try {
    const r = db.prepare("UPDATE person_facts SET status='deleted', last_seen=? WHERE person_id=? AND fact_key=? AND status='current'").run(new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), pid, key)
    return Number(r.changes) > 0 ? { ok: true } : { ok: false, reason: 'fact_not_found' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 把某个维度的印象设为绝对值（不是增量），并记一条日志 */
export function setImpression(db, { personId, dim, value, evidenceRef = null, nowMs } = {}) {
  const pid = String(personId ?? '')
  if (!pid || !IMPRESSION_DIMS.includes(dim)) return { ok: false, reason: 'invalid_dim' }
  const v = clamp11(Number(value ?? 0))
  if (!Number.isFinite(v)) return { ok: false, reason: 'invalid_value' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const cur = db.prepare('SELECT value FROM person_impressions WHERE person_id=? AND dim=?').get(pid, dim)
    const old = cur ? Number(cur.value) : 0
    db.prepare(
      `INSERT INTO person_impressions(person_id, dim, value, evidence_refs, updated_at)
       VALUES(?,?,?,?,?)
       ON CONFLICT(person_id, dim) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    ).run(pid, dim, v, JSON.stringify([evidenceRef].filter(Boolean).slice(-20)), new Date(now).toISOString())
    db.prepare('INSERT INTO person_impression_log(id, person_id, dim, delta, evidence_ref, at) VALUES(?,?,?,?,?,?)').run(
      `il_${ulid(now)}`, pid, dim, v - old, evidenceRef == null ? null : String(evidenceRef).slice(0, 120), new Date(now).toISOString(),
    )
    return { ok: true, value: v }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 改一条共同经历 */
export function updateEpisode(db, { personId, id, summary } = {}) {
  const pid = String(personId ?? '')
  const text = String(summary ?? '').trim()
  if (!pid || !id || !text) return { ok: false, reason: 'missing_fields' }
  try {
    const r = db.prepare('UPDATE person_episodes SET summary=? WHERE id=? AND person_id=?').run(text.slice(0, 300), String(id), pid)
    return Number(r.changes) > 0 ? { ok: true } : { ok: false, reason: 'episode_not_found' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 删一条共同经历 */
export function deleteEpisode(db, { personId, id } = {}) {
  const pid = String(personId ?? '')
  if (!pid || !id) return { ok: false, reason: 'missing_fields' }
  try {
    const r = db.prepare('DELETE FROM person_episodes WHERE id=? AND person_id=?').run(String(id), pid)
    return Number(r.changes) > 0 ? { ok: true } : { ok: false, reason: 'episode_not_found' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 某人的经历（最近 N 条） */
export function episodesFor(db, personId, { limit = 10, kind = null } = {}) {
  try {
    return kind
    ? db.prepare('SELECT id, at, summary, event_refs, kind FROM person_episodes WHERE person_id = ? AND kind = ? ORDER BY at DESC LIMIT ?').all(String(personId), String(kind), Math.max(1, Math.min(50, Number(limit) || 10)))
    : db.prepare('SELECT id, at, summary, event_refs, kind FROM person_episodes WHERE person_id = ? ORDER BY at DESC LIMIT ?').all(String(personId), Math.max(1, Math.min(50, Number(limit) || 10)))
  } catch {
    return []
  }
}

/** 注入用的一行（≤120 字）：称呼 + 3 条事实 + 一句印象 */
export function personBrief(db, personId, { kek = null } = {}) {
  try {
    const person = db.prepare('SELECT name, role FROM persons WHERE id = ?').get(String(personId))
    if (!person) return ''
    const facts = db.prepare("SELECT fact_key, value FROM person_facts WHERE person_id = ? AND status = 'current' ORDER BY last_seen DESC LIMIT 3").all(String(personId)).map((f) => ({ ...f, value: f.value == null ? null : decField(f.value, kek) }))
    const imp = impressionOf(db, String(personId))
    const parts = []
    if (facts.length) parts.push(facts.map((f) => f.value).join('、'))
    const top = Object.entries(imp).sort((a, b) => Math.abs(b[1].value) - Math.abs(a[1].value))[0]
    if (top) {
      const [dim, v] = top
      parts.push(`${DIM_LABEL[dim] ?? dim}${v.value >= 0 ? '偏高' : '偏低'}`)
    }
    if (!parts.length) return ''
    return `关于${person.name ?? '他'}：${parts.join('；')}`
  } catch {
    return ''
  }
}

/**
 * 删除一个人（owner 不可删）；默认硬删，返回各表删除条数。
 * @returns {{ok:boolean, removed?:object, reason?:string}}
 */
export function deletePerson(db, { personId, nowMs } = {}) {
  const pid = String(personId ?? '')
  try {
    const person = db.prepare('SELECT id, role FROM persons WHERE id = ?').get(pid)
    if (!person) return { ok: false, reason: 'person_not_found' }
    if (person.role === 'owner') return { ok: false, reason: 'owner_cannot_be_deleted' }
    const removed = {}
    db.exec('BEGIN IMMEDIATE')
    try {
      removed.facts = Number(db.prepare('DELETE FROM person_facts WHERE person_id = ?').run(pid).changes ?? 0)
      removed.impressions = Number(db.prepare('DELETE FROM person_impressions WHERE person_id = ?').run(pid).changes ?? 0)
      removed.episodes = Number(db.prepare('DELETE FROM person_episodes WHERE person_id = ?').run(pid).changes ?? 0)
      removed.memories = Number(db.prepare('DELETE FROM person_memories WHERE person_id = ?').run(pid).changes ?? 0)
      removed.person = Number(db.prepare('DELETE FROM persons WHERE id = ?').run(pid).changes ?? 0)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* ignore */
      }
      throw error
    }
    try {
      db.prepare('INSERT INTO audit_logs(id, at, actor, action, target, payload_hash) VALUES(?,?,?,?,?,?)').run(
        `au_${ulid(nowMs)}`, new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), 'user', 'person_delete', pid, null,
      )
    } catch {
      /* ignore */
    }
    return { ok: true, removed }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

/** 自省课程：加一条（她自己的口吻，2–4 句） */
export function addLesson(db, { personId, text, source = 'manual', nowMs } = {}) {
  const pid = String(personId ?? '')
  const body = String(text ?? '').trim()
  if (!pid || !body) return { ok: false, reason: 'missing_fields' }
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  const id = `pl_${ulid(Number.isFinite(nowMs) ? nowMs : Date.now())}`
  try {
    db.prepare('INSERT INTO person_lessons(id, person_id, text, source, status, created_at, updated_at) VALUES(?,?,?,?,?,?,?)').run(id, pid, body.slice(0, 400), String(source), 'active', now, now)
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listLessons(db, personId, { limit = 20 } = {}) {
  try {
    return db.prepare('SELECT id, text, source, status, created_at, updated_at FROM person_lessons WHERE person_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').all(String(personId), 'active', Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch {
    return []
  }
}

export function updateLesson(db, { personId, id, text, nowMs } = {}) {
  const body = String(text ?? '').trim()
  if (!personId || !id || !body) return { ok: false, reason: 'missing_fields' }
  try {
    const r = db.prepare('UPDATE person_lessons SET text=?, updated_at=? WHERE id=? AND person_id=?').run(body.slice(0, 400), new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), String(id), String(personId))
    return Number(r.changes) > 0 ? { ok: true } : { ok: false, reason: 'lesson_not_found' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function deleteLesson(db, { personId, id } = {}) {
  try {
    const r = db.prepare('DELETE FROM person_lessons WHERE id=? AND person_id=?').run(String(id), String(personId))
    return Number(r.changes) > 0 ? { ok: true } : { ok: false, reason: 'lesson_not_found' }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
