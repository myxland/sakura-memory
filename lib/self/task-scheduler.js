/** v54 定时任务：最小持久队列，不做后台常驻线程。 */
import { ulid } from '../util/ids.js'

export function ensureScheduleTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS scheduled_tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    due_at TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    payload_json TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_tasks(status, due_at)')
}

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function addScheduledTask(db, { title, dueAt = null, payload = null, nowMs } = {}) {
  const text = String(title ?? '').trim()
  if (!text) return { ok: false, reason: 'empty_title' }
  ensureScheduleTable(db)
  let due = null
  if (dueAt !== null && dueAt !== undefined && dueAt !== '') {
    const t = typeof dueAt === 'number' ? dueAt : Date.parse(String(dueAt))
    if (!Number.isFinite(t)) return { ok: false, reason: 'invalid_due_at' }
    due = new Date(t).toISOString()
  }
  const id = 'st_' + ulid(Date.now())
  db.prepare('INSERT INTO scheduled_tasks(id, title, due_at, status, payload_json, created_at, completed_at) VALUES(?,?,?,?,?,?,?)').run(id, text.slice(0, 300), due, 'open', payload == null ? null : JSON.stringify(payload).slice(0, 4000), nowIso(nowMs), null)
  return { ok: true, id }
}

export function listScheduledTasks(db, { status = null, limit = 50 } = {}) {
  ensureScheduleTable(db)
  const sql = 'SELECT id, title, due_at, status, payload_json, created_at, completed_at FROM scheduled_tasks' + (status ? ' WHERE status = ?' : '') + ' ORDER BY due_at IS NULL, due_at, created_at LIMIT ?'
  const args = status ? [String(status), Math.max(1, Math.min(200, Number(limit) || 50))] : [Math.max(1, Math.min(200, Number(limit) || 50))]
  return db.prepare(sql).all(...args)
}

export function dueScheduledTasks(db, { nowMs, limit = 20 } = {}) {
  ensureScheduleTable(db)
  return db.prepare("SELECT id, title, due_at FROM scheduled_tasks WHERE status = 'open' AND due_at IS NOT NULL AND due_at <= ? ORDER BY due_at LIMIT ?").all(nowIso(nowMs), Math.max(1, Math.min(100, Number(limit) || 20)))
}

export function completeScheduledTask(db, { id, nowMs } = {}) {
  ensureScheduleTable(db)
  const r = db.prepare("UPDATE scheduled_tasks SET status = 'done', completed_at = ? WHERE id = ? AND status = 'open'").run(nowIso(nowMs), String(id ?? ''))
  return { ok: r.changes > 0 }
}
