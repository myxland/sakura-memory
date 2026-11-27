/** 人物偏好：喜欢/不喜欢/中性 + 强度 + 证据。 */
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensurePreferenceTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS person_preferences (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    item TEXT NOT NULL,
    polarity TEXT NOT NULL DEFAULT 'like',
    intensity REAL NOT NULL DEFAULT 0.5,
    confidence REAL NOT NULL DEFAULT 0.5,
    evidence_refs TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'current',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_person_pref ON person_preferences(person_id, status)') } catch { /* ignore */ }
}

export function addPreference(db, { personId, item, polarity = 'like', intensity = 0.5, confidence = 0.5, evidenceRefs = [], nowMs } = {}) {
  ensurePreferenceTable(db)
  const pid = String(personId ?? '')
  const text = String(item ?? '').trim().slice(0, 80)
  if (!pid || !text) return { ok: false, reason: 'missing_person_or_item' }
  const pol = ['like', 'dislike', 'neutral'].includes(polarity) ? polarity : 'like'
  const now = nowIso(nowMs)
  try {
    const cur = db.prepare("SELECT id FROM person_preferences WHERE person_id = ? AND item = ? AND status = 'current'").get(pid, text)
    if (cur) {
      db.prepare('UPDATE person_preferences SET polarity = ?, intensity = ?, confidence = ?, evidence_refs = ?, updated_at = ? WHERE id = ?').run(pol, Math.max(0, Math.min(1, Number(intensity))), Math.max(0, Math.min(1, Number(confidence))), JSON.stringify(evidenceRefs ?? []), now, cur.id)
      return { ok: true, id: cur.id, updated: true }
    }
    const id = `pp_${ulid(Date.now())}`
    db.prepare('INSERT INTO person_preferences(id, person_id, item, polarity, intensity, confidence, evidence_refs, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, pid, text, pol, Math.max(0, Math.min(1, Number(intensity))), Math.max(0, Math.min(1, Number(confidence))), JSON.stringify(evidenceRefs ?? []), now, now)
    return { ok: true, id, updated: false }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listPreferences(db, personId, { limit = 50 } = {}) {
  ensurePreferenceTable(db)
  try { return db.prepare("SELECT * FROM person_preferences WHERE person_id = ? AND status = 'current' ORDER BY intensity DESC, updated_at DESC LIMIT ?").all(String(personId), Math.max(1, Math.min(200, Number(limit) || 50))) } catch { return [] }
}
