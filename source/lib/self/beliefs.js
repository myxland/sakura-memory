/** 理论心智：她认为对方怎么想/怎么感受。只存短句、置信度与证据。 */
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensureBeliefTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS person_beliefs (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    belief TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.5,
    evidence_refs TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
}

export function setPersonBelief(db, { personId, topic, belief, confidence = 0.5, evidenceRefs = [], nowMs } = {}) {
  ensureBeliefTable(db)
  const pid = String(personId ?? '')
  const t = String(topic ?? '').trim().slice(0, 40)
  const b = String(belief ?? '').trim().slice(0, 300)
  if (!pid || !t || !b) return { ok: false, reason: 'missing_person_topic_or_belief' }
  const now = nowIso(nowMs)
  try {
    const cur = db.prepare('SELECT id FROM person_beliefs WHERE person_id = ? AND topic = ?').get(pid, t)
    if (cur) {
      db.prepare('UPDATE person_beliefs SET belief = ?, confidence = ?, evidence_refs = ?, updated_at = ? WHERE id = ?').run(b, Math.max(0, Math.min(1, Number(confidence))), JSON.stringify(evidenceRefs ?? []), now, cur.id)
      return { ok: true, id: cur.id, updated: true }
    }
    const id = `pb_${ulid(Date.now())}`
    db.prepare('INSERT INTO person_beliefs(id, person_id, topic, belief, confidence, evidence_refs, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)').run(id, pid, t, b, Math.max(0, Math.min(1, Number(confidence))), JSON.stringify(evidenceRefs ?? []), now, now)
    return { ok: true, id }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listPersonBeliefs(db, personId, { limit = 20 } = {}) {
  ensureBeliefTable(db)
  try { return db.prepare('SELECT * FROM person_beliefs WHERE person_id = ? ORDER BY confidence DESC, updated_at DESC LIMIT ?').all(String(personId), Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}

export function personBeliefsBrief(db, { limit = 2, minConfidence = 0.5 } = {}) {
  try {
    const rows = db.prepare("SELECT b.topic, b.belief, b.confidence, p.name AS person_name FROM person_beliefs b LEFT JOIN persons p ON p.id = b.person_id WHERE b.confidence >= ? ORDER BY b.confidence DESC, b.updated_at DESC LIMIT ?").all(Number(minConfidence) || 0.5, Math.max(1, Math.min(5, Number(limit) || 2)))
    if (!rows.length) return ''
    return '【她猜别人怎么想】' + rows.map((x) => (x.person_name ? x.person_name + '：' : '') + String(x.topic) + '——' + String(x.belief).slice(0, 40) + '（' + Number(x.confidence).toFixed(2) + '，未确认）').join('；')
  } catch { return '' }
}
