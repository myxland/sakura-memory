/**
 * L0 月库：UTC 月份分片，事件 + FTS5。
 *
 * 复用 lib/db/db.js#openDatabase 的 WAL/foreign_keys/busy_timeout；
 * 正文明文；隐私交给整盘加密与目录权限。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { openDatabase } from '../db/db.js'
import { ulid, ulidTime } from '../util/ids.js'
import { matchExpression, tokenize } from '../util/text.js'
import { PORT } from '../constants.js'
import { ensureShard, bumpShard, getShard } from './catalog.js'
import { hardenArchivePaths } from './privacy.js'

export function utcMonth(nowMs = Date.now()) {
  return new Date(Number(nowMs)).toISOString().slice(0, 7)
}

export function shardFile(mind, month) {
  return path.join(String(mind?.dataDir ?? ''), 'archive', String(month) + '.db')
}

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    role TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'message',
    session_id TEXT,
    turn_id TEXT,
    channel TEXT,
    text TEXT NOT NULL,
    tokens TEXT NOT NULL DEFAULT '',
    hash TEXT,
    meta_json TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id, at)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_events_at ON events(at)')
  db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(tokens, content='events', content_rowid='rowid')`)
  db.exec(`CREATE TRIGGER IF NOT EXISTS events_ai AFTER INSERT ON events BEGIN
    INSERT INTO events_fts(rowid, tokens) VALUES (new.rowid, new.tokens);
  END`)
  db.exec(`CREATE TRIGGER IF NOT EXISTS events_ad AFTER DELETE ON events BEGIN
    INSERT INTO events_fts(events_fts, rowid, tokens) VALUES ('delete', old.rowid, old.tokens);
  END`)
}

export function openMonth(mind, month, { readOnly = false } = {}) {
  const file = shardFile(mind, month)
  if (readOnly && !fs.existsSync(file)) return null
  const db = openDatabase({ file, readOnly })
  if (!readOnly) { ensureSchema(db); try { hardenArchivePaths(mind) } catch { /* ignore */ } }
  return db
}

export function appendEvent(mind, { role = 'user', text = '', kind = 'message', sessionId = '', turnId = '', channel = 'chat', meta = null, nowMs = Date.now(), allowHistorical = false } = {}) {
  const body = String(text ?? '')
  if (!body.trim()) return { ok: false, reason: 'empty' }
  const at = new Date(Number(nowMs)).toISOString()
  const month = utcMonth(nowMs)
  if (!allowHistorical && month !== utcMonth()) return { ok: false, reason: 'history_read_only', month }
  const id = ulid(nowMs)
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 24)
  const db = openMonth(mind, month)
  try {
    const count = Number(db.prepare('SELECT COUNT(*) AS c FROM events').get()?.c ?? 0)
    let bytes = 0
    try { bytes = fs.statSync(shardFile(mind, month)).size } catch { /* ignore */ }
    if (count >= PORT.eventsHardCapCount || bytes >= PORT.eventsSoftCapBytes) return { ok: false, reason: 'capacity_full', month, count, bytes }
    db.prepare('INSERT INTO events(id, at, role, kind, session_id, turn_id, channel, text, tokens, hash, meta_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
      id, at, role, kind, String(sessionId ?? ''), String(turnId ?? ''), String(channel ?? ''), body, tokenize(body), hash, meta ? JSON.stringify(meta) : null,
    )
    ensureShard(mind, { period: month, firstAt: at, lastAt: at })
    bumpShard(mind, month, 1)
    return { ok: true, id, ref: 'arc:' + id, at, month, hash }
  } catch (error) { return { ok: false, reason: error.message } } finally { db.close() }
}

export function getEvent(mind, ref) {
  const id = String(ref ?? '').replace(/^arc:/, '')
  const t = ulidTime(id)
  if (!t) return null
  const month = utcMonth(t)
  const db = openMonth(mind, month, { readOnly: true })
  if (!db) return null
  try {
    const row = db.prepare('SELECT * FROM events WHERE id = ?').get(id)
    return row ? { ...row, month, ref: 'arc:' + row.id } : null
  } catch { return null } finally { db.close() }
}

function monthsBetween(from, to) {
  const start = String(from ?? utcMonth()).slice(0, 7)
  const end = String(to ?? utcMonth()).slice(0, 7)
  const out = []
  let [y, m] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  for (let i = 0; i < 240; i += 1) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (y === ey && m === em) break
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

export function queryEvents(mind, { from = '', to = '', sessionId = '', personId = '', q = '', limit = 50 } = {}) {
  const months = sessionId && !from && !to ? listShardsFromDisk(mind) : (from || to ? monthsBetween(from, to) : [utcMonth()])
  const out = []
  const expr = q ? matchExpression(String(q)) : ''
  for (const month of months) {
    const db = openMonth(mind, month, { readOnly: true })
    if (!db) continue
    try {
      let rows
      if (expr) {
        const where = ['events_fts MATCH ?']; const args = [expr]
        if (sessionId) { where.push('e.session_id = ?'); args.push(String(sessionId)) }
        if (personId) { where.push("json_extract(e.meta_json, '$.senderId') = ?"); args.push(String(personId)) }
        if (from) { where.push('e.at >= ?'); args.push(String(from) + 'T00:00:00.000Z') }
        if (to) { where.push('e.at <= ?'); args.push(String(to) + 'T23:59:59.999Z') }
        rows = db.prepare('SELECT e.* FROM events_fts f JOIN events e ON e.rowid = f.rowid WHERE ' + where.join(' AND ') + ' ORDER BY bm25(events_fts), e.at DESC LIMIT ?').all(...args, Math.max(1, Math.min(200, Number(limit) || 50)))
      } else {
        const where = []; const args = []
        if (sessionId) { where.push('session_id = ?'); args.push(String(sessionId)) }
        if (personId) { where.push("json_extract(meta_json, '$.senderId') = ?"); args.push(String(personId)) }
        if (from) { where.push('at >= ?'); args.push(String(from) + 'T00:00:00.000Z') }
        if (to) { where.push('at <= ?'); args.push(String(to) + 'T23:59:59.999Z') }
        rows = db.prepare('SELECT * FROM events' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY at DESC LIMIT ?').all(...args, Math.max(1, Math.min(200, Number(limit) || 50)))
      }
      out.push(...rows.map((r) => ({ ...r, month, ref: 'arc:' + r.id })))
    } catch { /* shard inaccessible */ } finally { db.close() }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.max(1, Math.min(200, Number(limit) || 50)))
}

export function listShardsFromDisk(mind) {
  const dir = path.join(String(mind?.dataDir ?? ''), 'archive')
  try { return fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}\.db$/.test(x)).map((x) => x.slice(0, 7)).sort() } catch { return [] }
}
