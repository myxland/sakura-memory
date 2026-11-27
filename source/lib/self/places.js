/** T09 地点：常去的地方、和谁、喜欢/不喜欢。 */
import { ulid } from '../util/ids.js'
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS person_places (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'place',
    polarity TEXT NOT NULL DEFAULT 'like',
    intensity REAL NOT NULL DEFAULT 0.5,
    evidence_refs TEXT NOT NULL DEFAULT '[]',
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_person_places ON person_places(person_id, last_seen)')
}

export function addPlace(db, { personId, name, kind = 'place', polarity = 'like', intensity = 0.5, evidenceRefs = [], nowMs } = {}) {
  ensure(db)
  const pid = String(personId ?? '')
  const n = String(name ?? '').trim().slice(0, 60)
  if (!pid || !n) return { ok: false, reason: 'missing_person_or_name' }
  const pol = ['like', 'dislike', 'neutral'].includes(polarity) ? polarity : 'like'
  const now = nowIso(nowMs)
  try {
    const cur = db.prepare('SELECT id FROM person_places WHERE person_id = ? AND name = ?').get(pid, n)
    if (cur) {
      db.prepare('UPDATE person_places SET kind = ?, polarity = ?, intensity = ?, evidence_refs = ?, last_seen = ? WHERE id = ?').run(String(kind).slice(0, 20), pol, Math.max(0, Math.min(1, Number(intensity) || 0.5)), JSON.stringify(evidenceRefs ?? []), now, cur.id)
      return { ok: true, id: cur.id, updated: true }
    }
    const id = `pl_${ulid(Date.now())}`
    db.prepare('INSERT INTO person_places(id, person_id, name, kind, polarity, intensity, evidence_refs, first_seen, last_seen) VALUES(?,?,?,?,?,?,?,?,?)').run(id, pid, n, String(kind).slice(0, 20), pol, Math.max(0, Math.min(1, Number(intensity) || 0.5)), JSON.stringify(evidenceRefs ?? []), now, now)
    return { ok: true, id }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listPlaces(db, personId, { limit = 20 } = {}) {
  ensure(db)
  try { return db.prepare('SELECT * FROM person_places WHERE person_id = ? ORDER BY intensity DESC, last_seen DESC LIMIT ?').all(String(personId), Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}
