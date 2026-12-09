/** L0 catalog：月库清单、片段、墓碑、提取记录。 */
import fs from 'node:fs'
import path from 'node:path'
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
