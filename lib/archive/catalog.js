/** L0 catalog：月库清单、片段、墓碑、提取记录。 */
import fs from 'node:fs'
import path from 'node:path'
import { ulidTime } from '../util/ids.js'
import { openDatabase } from '../db/db.js'

export function catalogFile(mind) {
  return path.join(String(mind?.dataDir ?? ''), 'archive', 'catalog.db')
}

export function openCatalog(mind, { readOnly = false } = {}) {
  const file = catalogFile(mind)
  if (readOnly && !fs.existsSync(file)) return null
  const db = openDatabase({ file, readOnly })
  if (!readOnly) {
    db.exec(`CREATE TABLE IF NOT EXISTS shards (
      period TEXT PRIMARY KEY,
      path TEXT NOT NULL,
      first_at TEXT,
      last_at TEXT,
      count INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'active',
      schema_version INTEGER NOT NULL DEFAULT 1
    )`)
    db.exec(`CREATE TABLE IF NOT EXISTS segments (
      id TEXT PRIMARY KEY,
      start_id TEXT NOT NULL,
      end_id TEXT NOT NULL,
      session_id TEXT,
      day TEXT,
      topic TEXT,
      people_json TEXT,
      kind TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    )`)
    db.exec('CREATE INDEX IF NOT EXISTS idx_segments_session ON segments(session_id, created_at)')
    db.exec(`CREATE TABLE IF NOT EXISTS tombstones (
      target TEXT NOT NULL,
      at TEXT NOT NULL,
      reason TEXT
    )`)
    db.exec('CREATE INDEX IF NOT EXISTS idx_tombstones_target ON tombstones(target)')
    db.exec(`CREATE TABLE IF NOT EXISTS extractions (
      id TEXT PRIMARY KEY,
      stage TEXT NOT NULL,
      from_ref TEXT,
      to_ref TEXT,
      model TEXT,
      prompt_version TEXT,
      status TEXT NOT NULL,
      at TEXT NOT NULL,
      meta_json TEXT
    )`)
  }
  return db
}

export function ensureShard(mind, { period, firstAt = null, lastAt = null } = {}) {
  const db = openCatalog(mind)
  try {
    db.prepare(`INSERT INTO shards(period, path, first_at, last_at, count, state)
      VALUES(?,?,?,?,0,'active')
      ON CONFLICT(period) DO UPDATE SET
        first_at = COALESCE(shards.first_at, excluded.first_at),
        last_at = COALESCE(excluded.last_at, shards.last_at)`).run(String(period), String(period) + '.db', firstAt, lastAt)
    return true
  } catch { return false } finally { db.close() }
}

export function bumpShard(mind, period, delta = 1) {
  const db = openCatalog(mind)
  try {
    db.prepare('UPDATE shards SET count = count + ?, last_at = COALESCE(?, last_at) WHERE period = ?').run(Number(delta) || 0, null, String(period))
    return true
  } catch { return false } finally { db.close() }
}

export function getShard(mind, period) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return null
  try { return db.prepare('SELECT * FROM shards WHERE period = ?').get(String(period)) ?? null } catch { return null } finally { db.close() }
}

export function listShards(mind) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return []
  try { return db.prepare('SELECT * FROM shards ORDER BY period ASC').all() } catch { return [] } finally { db.close() }
}

export function addTombstone(mind, { target, reason = '', nowMs = Date.now() } = {}) {
  const db = openCatalog(mind)
  try { db.prepare('INSERT INTO tombstones(target, at, reason) VALUES(?,?,?)').run(String(target), new Date(Number(nowMs)).toISOString(), String(reason)); return true } catch { return false } finally { db.close() }
}

export function listTombstones(mind) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return []
  try { return db.prepare('SELECT * FROM tombstones ORDER BY at DESC').all() } catch { return [] } finally { db.close() }
}

export function markShardDeleted(mind, period) {
  const db = openCatalog(mind)
  try { db.prepare("UPDATE shards SET state = 'deleted' WHERE period = ?").run(String(period)); return true } catch { return false } finally { db.close() }
}

export function addSegment(mind, { id, startId, endId, sessionId = '', day = '', topic = null, people = [], kind = 'chat', createdAt = new Date().toISOString() } = {}) {
  const db = openCatalog(mind)
  try {
    db.prepare('INSERT OR IGNORE INTO segments(id, start_id, end_id, session_id, day, topic, people_json, kind, status, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(String(id), String(startId), String(endId), String(sessionId), String(day), topic == null ? null : String(topic), JSON.stringify(people ?? []), String(kind), 'active', String(createdAt))
    return true
  } catch { return false } finally { db.close() }
}

export function listSegments(mind, { sessionId = '', day = '', kind = '', limit = 100 } = {}) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return []
  try {
    const where = ["status = 'active'"]; const args = []
    if (sessionId) { where.push('session_id = ?'); args.push(String(sessionId)) }
    if (day) { where.push('day = ?'); args.push(String(day)) }
    if (kind) { where.push('kind = ?'); args.push(String(kind)) }
    return db.prepare('SELECT * FROM segments WHERE ' + where.join(' AND ') + ' ORDER BY start_id ASC LIMIT ?').all(...args, Math.max(1, Math.min(500, Number(limit) || 100)))
  } catch { return [] } finally { db.close() }
}

export function getSegment(mind, id) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return null
  try { return db.prepare('SELECT * FROM segments WHERE id = ?').get(String(id)) ?? null } catch { return null } finally { db.close() }
}

export function invalidateSegmentsForShard(mind, period) {
  const db = openCatalog(mind)
  if (!db) return 0
  try {
    const rows = db.prepare("SELECT id, start_id, end_id FROM segments WHERE status = 'active'").all()
    let n = 0
    for (const r of rows) {
      const months = [ulidTime(r.start_id), ulidTime(r.end_id)].map((ms) => ms ? new Date(ms).toISOString().slice(0, 7) : '')
      if (months.includes(String(period))) { db.prepare("UPDATE segments SET status = 'invalid' WHERE id = ?").run(r.id); n += 1 }
    }
    return n
  } catch { return 0 } finally { db.close() }
}

export function addExtraction(mind, { id, stage, fromRef = '', toRef = '', model = '', promptVersion = '', status = 'ok', meta = null, nowMs = Date.now() } = {}) {
  const db = openCatalog(mind)
  try {
    db.prepare('INSERT INTO extractions(id, stage, from_ref, to_ref, model, prompt_version, status, at, meta_json) VALUES(?,?,?,?,?,?,?,?,?)').run(String(id), String(stage), String(fromRef), String(toRef), String(model), String(promptVersion), String(status), new Date(Number(nowMs)).toISOString(), meta ? JSON.stringify(meta) : null)
    return true
  } catch { return false } finally { db.close() }
}

export function listExtractions(mind, { stage = '', limit = 50 } = {}) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return []
  try {
    const where = stage ? ' WHERE stage = ?' : ''
    const args = stage ? [String(stage)] : []
    return db.prepare('SELECT * FROM extractions' + where + ' ORDER BY at DESC LIMIT ?').all(...args, Math.max(1, Math.min(200, Number(limit) || 50)))
  } catch { return [] } finally { db.close() }
}

export function getExtraction(mind, id) {
  const db = openCatalog(mind, { readOnly: true })
  if (!db) return null
  try { return db.prepare('SELECT * FROM extractions WHERE id = ?').get(String(id)) ?? null } catch { return null } finally { db.close() }
}
