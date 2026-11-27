/** v34 单线程注意力：一张卡同一时间只做一件事；切换前写 checkpoint。 */
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
const KEY = 'activity.focus.v1'

function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS activity_focus (
    k TEXT PRIMARY KEY,
    current_json TEXT,
    queue_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS activity_checkpoints (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    kind TEXT,
    ref TEXT,
    note TEXT,
    commitments TEXT,
    unfinished TEXT,
    privacy TEXT NOT NULL DEFAULT 'private'
  )`)
}

export function getFocus(db) {
  ensureTables(db)
  try {
    const row = db.prepare('SELECT * FROM activity_focus WHERE k = ?').get(KEY)
    if (!row) return { current: null, queue: [], updatedAt: null }
    let current = null; let queue = []
    try { current = row.current_json ? JSON.parse(row.current_json) : null } catch { current = null }
    try { queue = JSON.parse(row.queue_json || '[]') } catch { queue = [] }
    return { current, queue, updatedAt: row.updated_at }
  } catch { return { current: null, queue: [], updatedAt: null } }
}

function save(db, { current, queue, nowMs }) {
  ensureTables(db)
  db.prepare('INSERT INTO activity_focus(k, current_json, queue_json, updated_at) VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET current_json = excluded.current_json, queue_json = excluded.queue_json, updated_at = excluded.updated_at')
    .run(KEY, current ? JSON.stringify(current) : null, JSON.stringify(queue ?? []), nowIso(nowMs))
}

export function isBusy(db, { nowMs, idleMs = 10 * 60 * 1000 } = {}) {
  const f = getFocus(db)
  if (!f.current || f.current.kind === 'idle') return false
  const at = Date.parse(f.updatedAt || '') || 0
  return !at || (Number.isFinite(nowMs) ? nowMs : Date.now()) - at < idleMs
}

export function checkpoint(db, { kind, ref = null, note = '', commitments = '', unfinished = '', privacy = 'private', nowMs } = {}) {
  ensureTables(db)
  const id = `cp_${ulid(Date.now())}`
  const text = String(note ?? '').slice(0, 800)
  if (!text.trim() && !kind) return { ok: false, reason: 'empty_checkpoint' }
  try {
    db.prepare('INSERT INTO activity_checkpoints(id, at, kind, ref, note, commitments, unfinished, privacy) VALUES(?,?,?,?,?,?,?,?)').run(id, nowIso(nowMs), String(kind ?? '').slice(0, 30), ref == null ? null : String(ref).slice(0, 120), text, String(commitments ?? '').slice(0, 400), String(unfinished ?? '').slice(0, 400), ['private', 'shareable', 'secret'].includes(privacy) ? privacy : 'private')
    return { ok: true, id }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listCheckpoints(db, { limit = 20 } = {}) {
  ensureTables(db)
  try { return db.prepare('SELECT * FROM activity_checkpoints ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}

export function beginActivity(db, { kind, ref = null, note = '', force = false, nowMs } = {}) {
  const k = String(kind ?? '').trim()
  if (!k) return { ok: false, reason: 'missing_kind' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const f = getFocus(db)
  if (isBusy(db, { nowMs: now }) && f.current?.kind !== k && !force) {
    return { ok: false, busy: true, current: f.current, reason: 'busy' }
  }
  if (f.current && f.current.kind !== k) {
    checkpoint(db, { kind: f.current.kind, ref: f.current.ref ?? null, note: note || '切换活动', nowMs: now })
  }
  const current = { kind: k, ref: ref == null ? null : String(ref).slice(0, 120), startedAt: nowIso(now) }
  save(db, { current, queue: f.queue ?? [], nowMs: now })
  return { ok: true, current }
}

export function endActivity(db, { note = '', nowMs } = {}) {
  const f = getFocus(db)
  if (f.current) checkpoint(db, { kind: f.current.kind, ref: f.current.ref ?? null, note: note || '结束活动', nowMs })
  save(db, { current: null, queue: f.queue ?? [], nowMs })
  return { ok: true }
}

export function enqueueActivity(db, { kind, ref = null, note = '', nowMs } = {}) {
  const f = getFocus(db)
  const item = { id: `aq_${ulid(Date.now())}`, kind: String(kind ?? ''), ref, note: String(note ?? '').slice(0, 200), at: nowIso(nowMs) }
  save(db, { current: f.current, queue: [...(f.queue ?? []), item].slice(-50), nowMs })
  return { ok: true, item }
}

export function takeNextActivity(db, { nowMs } = {}) {
  const f = getFocus(db)
  const [next, ...rest] = f.queue ?? []
  if (!next) return { ok: true, next: null }
  save(db, { current: next, queue: rest, nowMs })
  return { ok: true, next }
}

export function updateLatestCheckpoint(db, { kind, note } = {}) {
  ensureTables(db)
  try {
    const row = db.prepare('SELECT id FROM activity_checkpoints WHERE kind = ? ORDER BY at DESC LIMIT 1').get(String(kind ?? ''))
    if (!row) return { ok: false, reason: 'not_found' }
    db.prepare('UPDATE activity_checkpoints SET note = ? WHERE id = ?').run(String(note ?? '').slice(0, 800), row.id)
    return { ok: true, id: row.id }
  } catch (error) { return { ok: false, reason: error.message } }
}
