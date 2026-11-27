/** T17 内心独白：没说出口的念头；只作背景，不直接复述。 */
import { ulid } from '../util/ids.js'
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inner_monologue (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    text TEXT NOT NULL,
    person_id TEXT,
    spoken INTEGER NOT NULL DEFAULT 0
  )`)
}

export function addMonologue(db, { text, personId = null, spoken = false, nowMs } = {}) {
  ensure(db)
  const t = String(text ?? '').trim().slice(0, 300)
  if (!t) return { ok: false, reason: 'empty_text' }
  const id = `im_${ulid(Date.now())}`
  try { db.prepare('INSERT INTO inner_monologue(id, at, text, person_id, spoken) VALUES(?,?,?,?,?)').run(id, nowIso(nowMs), t, personId ? String(personId) : null, spoken ? 1 : 0); return { ok: true, id } } catch (error) { return { ok: false, reason: error.message } }
}

export function listMonologue(db, { limit = 10, unspokenOnly = false } = {}) {
  ensure(db)
  try {
    const sql = 'SELECT id, at, text, person_id, spoken FROM inner_monologue' + (unspokenOnly ? ' WHERE spoken = 0' : '') + ' ORDER BY at DESC LIMIT ?'
    return db.prepare(sql).all(Math.max(1, Math.min(50, Number(limit) || 10)))
  } catch { return [] }
}

export function monologueBrief(db, { limit = 1 } = {}) {
  const list = listMonologue(db, { limit, unspokenOnly: true })
  return list.length ? '【心里】' + list.map((x) => String(x.text).slice(0, 50)).join('；') + '（不一定说出口）' : ''
}
