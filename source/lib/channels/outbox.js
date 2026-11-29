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
    idempotency_key TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_channels_outbox_idem ON channels_outbox(idempotency_key) WHERE idempotency_key IS NOT NULL') } catch { /* ignore */ }
}

export function enqueueOutbox(db, { channel, conversationId = '', text = '', idempotencyKey = null, nowMs } = {}) {
  ensure(db)
  if (!channel || !String(text).trim()) return { ok: false, reason: 'missing_channel_or_text' }
  const now = nowIso(nowMs)
  try {
    const cur = idempotencyKey ? db.prepare('SELECT * FROM channels_outbox WHERE idempotency_key = ?').get(String(idempotencyKey)) : null
    if (cur) return { ok: true, id: cur.id, duplicate: true, item: cur }
    const id = `out_${ulid(Date.now())}`
    db.prepare('INSERT INTO channels_outbox(id, channel, conversation_id, text, status, attempts, idempotency_key, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, String(channel), String(conversationId), String(text).slice(0, 500), 'pending', 0, idempotencyKey ? String(idempotencyKey) : null, now, now)
    return { ok: true, id, duplicate: false }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function markOutbox(db, { id, status, error = null, nowMs } = {}) {
  ensure(db)
  try {
    const cur = db.prepare('SELECT attempts FROM channels_outbox WHERE id = ?').get(String(id))
    if (!cur) return { ok: false, reason: 'not_found' }
    db.prepare('UPDATE channels_outbox SET status = ?, attempts = ?, error = ?, updated_at = ? WHERE id = ?').run(String(status), Number(cur.attempts ?? 0) + 1, error ? String(error).slice(0, 200) : null, nowIso(nowMs), String(id))
    return { ok: true }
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

export function sentToday(db, { channel, nowMs } = {}) {
  ensure(db)
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()); d.setHours(0, 0, 0, 0)
  try { return Number(db.prepare("SELECT COUNT(*) AS c FROM channels_outbox WHERE channel = ? AND status = 'sent' AND created_at >= ?").get(String(channel), d.toISOString())?.c ?? 0) } catch { return 0 }
}

export function recentSentTexts(db, { channel, limit = 10 } = {}) {
  ensure(db)
  try { return db.prepare("SELECT text FROM channels_outbox WHERE channel = ? AND status = 'sent' ORDER BY created_at DESC LIMIT ?").all(String(channel), Math.max(1, Math.min(50, Number(limit) || 10))).map((x) => x.text) } catch { return [] }
}
