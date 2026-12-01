/** v37 发件箱：幂等、重试、可查。 */
import { ulid } from '../util/ids.js'
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channels_outbox (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    next_retry_at TEXT,
    idempotency_key TEXT,
    error TEXT,
    last_result_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_channels_outbox_idem ON channels_outbox(idempotency_key) WHERE idempotency_key IS NOT NULL') } catch { /* ignore */ }
  for (const [col, type] of [['max_attempts', 'INTEGER NOT NULL DEFAULT 3'], ['next_retry_at', 'TEXT'], ['last_result_json', 'TEXT']]) {
    try { const cols = db.prepare('PRAGMA table_info(channels_outbox)').all().map((c) => c.name); if (!cols.includes(col)) db.exec(`ALTER TABLE channels_outbox ADD COLUMN ${col} ${type}`) } catch { /* ignore */ }
  }
}

export function enqueueOutbox(db, { channel, conversationId = '', text = '', idempotencyKey = null, maxAttempts = 3, nowMs } = {}) {
  ensure(db)
  if (!channel || !String(text).trim()) return { ok: false, reason: 'missing_channel_or_text' }
  const now = nowIso(nowMs)
  try {
    const cur = idempotencyKey ? db.prepare('SELECT * FROM channels_outbox WHERE idempotency_key = ?').get(String(idempotencyKey)) : null
    if (cur) return { ok: true, id: cur.id, duplicate: true, item: cur }
    const id = `out_${ulid(Date.now())}`
    db.prepare('INSERT INTO channels_outbox(id, channel, conversation_id, text, status, attempts, max_attempts, idempotency_key, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, String(channel), String(conversationId), String(text).slice(0, 500), 'pending', 0, Math.max(1, Math.min(10, Number(maxAttempts) || 3)), idempotencyKey ? String(idempotencyKey) : null, now, now)
    return { ok: true, id, duplicate: false }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function markOutbox(db, { id, status, error = null, detail = null, nowMs } = {}) {
  ensure(db)
  try {
    const cur = db.prepare('SELECT attempts, max_attempts FROM channels_outbox WHERE id = ?').get(String(id))
    if (!cur) return { ok: false, reason: 'not_found' }
    const attempts = Number(cur.attempts ?? 0) + 1
    const max = Number(cur.max_attempts ?? 3)
    const failed = String(status) === 'failed' && attempts < max
    const next = failed ? new Date(Number.isFinite(nowMs) ? nowMs : Date.now() + Math.min(3600000, 30000 * 2 ** (attempts - 1))).toISOString() : null
    let detailJson = null
    try { detailJson = detail == null ? null : JSON.stringify(detail).slice(0, 2000) } catch { detailJson = null }
    db.prepare('UPDATE channels_outbox SET status = ?, attempts = ?, error = ?, last_result_json = ?, next_retry_at = ?, updated_at = ? WHERE id = ?').run(failed ? 'retry' : String(status), attempts, error ? String(error).slice(0, 200) : null, detailJson, next, nowIso(nowMs), String(id))
    return { ok: true, status: failed ? 'retry' : String(status), attempts, nextRetryAt: next }
  } catch (e) { return { ok: false, reason: e.message } }
}

export function listOutbox(db, { channel = null, limit = 20 } = {}) {
  ensure(db)
  try {
    return channel
      ? db.prepare('SELECT * FROM channels_outbox WHERE channel = ? ORDER BY created_at DESC LIMIT ?').all(String(channel), Math.max(1, Math.min(100, Number(limit) || 20)))
      : db.prepare('SELECT * FROM channels_outbox ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch { return [] }
}

export function dueOutbox(db, { nowMs, limit = 20 } = {}) {
  ensure(db)
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  try { return db.prepare("SELECT * FROM channels_outbox WHERE status IN ('pending','retry') AND (next_retry_at IS NULL OR next_retry_at <= ?) ORDER BY created_at ASC LIMIT ?").all(now, Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}

export function recentOutboundTexts(db, { channel, limit = 10 } = {}) {
  ensure(db)
  try { return db.prepare("SELECT text FROM channels_outbox WHERE channel = ? AND status IN ('sent','dry_run','retry','pending') ORDER BY created_at DESC LIMIT ?").all(String(channel), Math.max(1, Math.min(50, Number(limit) || 10))).map((x) => x.text) } catch { return [] }
}

export function sentToday(db, { channel, nowMs } = {}) {
  ensure(db)
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()); d.setHours(0, 0, 0, 0)
  try { return Number(db.prepare("SELECT COUNT(*) AS c FROM channels_outbox WHERE channel = ? AND status = 'sent' AND created_at >= ?").get(String(channel), d.toISOString())?.c ?? 0) } catch { return 0 }
}

export function recentSentTexts(db, { channel, limit = 10 } = {}) {
  ensure(db)
  try { return db.prepare("SELECT text FROM channels_outbox WHERE channel = ? AND status = 'sent' ORDER BY created_at DESC LIMIT ?").all(String(channel), Math.max(1, Math.min(50, Number(limit) || 10))).map((x) => x.text) } catch { return [] }
}
