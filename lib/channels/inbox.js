/** v37 入站收件箱：先落盘，不阻塞、不自动回。 */
import { ulid } from '../util/ids.js'
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channels_inbox (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    sender_id TEXT,
    sender_name TEXT,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    dedupe_key TEXT,
    at TEXT NOT NULL,
    raw TEXT
  )`)
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_channels_inbox_dedupe ON channels_inbox(dedupe_key) WHERE dedupe_key IS NOT NULL') } catch { /* ignore */ }
}

export function acceptInbound(db, event, { nowMs } = {}) {
  ensure(db)
  const channel = String(event?.channel ?? '')
  const conversationId = String(event?.conversationId ?? '')
  if (!channel || !conversationId) return { ok: false, reason: 'bad_event' }
  const dedupeKey = channel + '|' + conversationId + '|' + String(event?.raw?.message_id ?? event?.raw?.msgId ?? '') + '|' + String(event?.text ?? '').slice(0, 80)
  try {
    const cur = db.prepare('SELECT id FROM channels_inbox WHERE dedupe_key = ?').get(dedupeKey)
    if (cur) return { ok: true, id: cur.id, duplicate: true }
    const id = `in_${ulid(Date.now())}`
    db.prepare('INSERT INTO channels_inbox(id, channel, conversation_id, sender_id, sender_name, text, status, dedupe_key, at, raw) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, channel, conversationId, String(event?.sender?.id ?? ''), String(event?.sender?.name ?? ''), String(event?.text ?? '').slice(0, 2000), 'new', dedupeKey, nowIso(nowMs), JSON.stringify(event?.raw ?? {}))
    return { ok: true, id, duplicate: false }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listInbox(db, { channel = null, status = null, limit = 20 } = {}) {
  ensure(db)
  const where = []; const args = []
  if (channel) { where.push('channel = ?'); args.push(channel) }
  if (status) { where.push('status = ?'); args.push(status) }
  try { return db.prepare('SELECT * FROM channels_inbox' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY at DESC LIMIT ?').all(...args, Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}

export function getInbox(db, id) {
  ensure(db)
  try { return db.prepare('SELECT * FROM channels_inbox WHERE id = ?').get(String(id)) ?? null } catch { return null }
}

export function markInbox(db, { id, status, nowMs } = {}) {
  ensure(db)
  try { db.prepare('UPDATE channels_inbox SET status = ? WHERE id = ?').run(String(status), String(id)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}
