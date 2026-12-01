/** 相处特征：场景反应 / 习惯 / 边界 / 冲突。只存短文本与证据，不存秘密正文。 */
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
export const TRAIT_KINDS = Object.freeze(['reaction', 'habit', 'boundary'])

export function ensurePersonTraitTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS person_traits (
    person_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.5,
    evidence_refs TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    PRIMARY KEY(person_id, kind, key)
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS person_conflicts (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    note TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    repaired_at TEXT
  )`)
}

export function setPersonTrait(db, { personId, kind, key, value, confidence = 0.5, evidenceRefs = [], nowMs } = {}) {
  ensurePersonTraitTables(db)
  if (!personId || !TRAIT_KINDS.includes(String(kind))) return { ok: false, reason: 'bad_kind' }
  const k = String(key ?? '').trim().slice(0, 60)
  const v = String(value ?? '').trim().slice(0, 300)
  if (!k || !v) return { ok: false, reason: 'missing_key_or_value' }
  try {
    db.prepare('INSERT INTO person_traits(person_id, kind, key, value, confidence, evidence_refs, updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(person_id, kind, key) DO UPDATE SET value = excluded.value, confidence = excluded.confidence, evidence_refs = excluded.evidence_refs, updated_at = excluded.updated_at').run(personId, kind, k, v, Math.max(0, Math.min(1, Number(confidence))), JSON.stringify(evidenceRefs ?? []), nowIso(nowMs))
    return { ok: true }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listPersonTraits(db, personId, { kind } = {}) {
  ensurePersonTraitTables(db)
  try {
    if (kind) return db.prepare('SELECT * FROM person_traits WHERE person_id = ? AND kind = ? ORDER BY updated_at DESC').all(String(personId), String(kind))
    return db.prepare('SELECT * FROM person_traits WHERE person_id = ? ORDER BY kind, updated_at DESC').all(String(personId))
  } catch { return [] }
}

export function addConflict(db, { personId, note, nowMs } = {}) {
  ensurePersonTraitTables(db)
  const n = String(note ?? '').trim().slice(0, 300)
  if (!personId || !n) return { ok: false, reason: 'missing_person_or_note' }
  const id = `pc_${ulid(Date.now())}`
  try { db.prepare('INSERT INTO person_conflicts(id, person_id, note, status, created_at) VALUES(?,?,?,?,?)').run(id, personId, n, 'open', nowIso(nowMs)); return { ok: true, id } } catch (error) { return { ok: false, reason: error.message } }
}

export function repairConflict(db, { id, nowMs } = {}) {
  ensurePersonTraitTables(db)
  try { db.prepare("UPDATE person_conflicts SET status = 'repaired', repaired_at = ? WHERE id = ?").run(nowIso(nowMs), String(id)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}

export function listConflicts(db, personId, { limit = 20 } = {}) {
  ensurePersonTraitTables(db)
  try { return db.prepare('SELECT * FROM person_conflicts WHERE person_id = ? ORDER BY created_at DESC LIMIT ?').all(String(personId), Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}
