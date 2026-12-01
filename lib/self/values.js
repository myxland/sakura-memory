/** 自我叙事里的价值观：她看重什么，权重与证据。 */
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensureValueTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS self_values (
    id TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 0.5,
    evidence_refs TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
}

export function addValue(db, { value, weight = 0.5, evidenceRefs = [], nowMs } = {}) {
  ensureValueTable(db)
  const v = String(value ?? '').trim().slice(0, 80)
  if (!v) return { ok: false, reason: 'empty_value' }
  const now = nowIso(nowMs)
  try {
    const cur = db.prepare('SELECT id FROM self_values WHERE value = ? AND active = 1').get(v)
    if (cur) {
      db.prepare('UPDATE self_values SET weight = ?, evidence_refs = ?, updated_at = ? WHERE id = ?').run(Math.max(0, Math.min(1, Number(weight))), JSON.stringify(evidenceRefs ?? []), now, cur.id)
      return { ok: true, id: cur.id, updated: true }
    }
    const id = `sv_${ulid(Date.now())}`
    db.prepare('INSERT INTO self_values(id, value, weight, evidence_refs, created_at, updated_at) VALUES(?,?,?,?,?,?)').run(id, v, Math.max(0, Math.min(1, Number(weight))), JSON.stringify(evidenceRefs ?? []), now, now)
    return { ok: true, id }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listValues(db, { limit = 20 } = {}) {
  ensureValueTable(db)
  try { return db.prepare('SELECT * FROM self_values WHERE active = 1 ORDER BY weight DESC, updated_at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}

export function valueBrief(db) {
  const list = listValues(db, { limit: 3 })
  return list.length ? '【她看重的】' + list.map((x) => x.value).join('、') : ''
}
