/** v68 外发审核：所有频道先草稿，人工通过后发送。 */
import { ulid } from '../util/ids.js'

const AI_MARK = /(（AI）|\[AI\]|\(AI\))/i

export function ensureChannelAudit(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channel_audit (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    review_id TEXT,
    channel TEXT,
    detail TEXT,
    at TEXT NOT NULL
  )`)
}

function audit(db, { action, reviewId = '', channel = '', detail = '', nowMs } = {}) {
  try {
    ensureChannelAudit(db)
    db.prepare('INSERT INTO channel_audit(id, action, review_id, channel, detail, at) VALUES(?,?,?,?,?,?)').run('ca_' + ulid(nowMs), String(action), String(reviewId), String(channel), String(detail).slice(0, 500), new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString())
  } catch { /* audit is best-effort */ }
}

export function listChannelAudit(db, { limit = 50 } = {}) {
  try { ensureChannelAudit(db); return db.prepare('SELECT * FROM channel_audit ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 50))) } catch { return [] }
}

export function ensureReviewTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS channel_reviews (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    conversation_id TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    source TEXT,
    meta_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT,
    sent_at TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_channel_reviews_status ON channel_reviews(status, created_at)')
}

export function withAiLabel(text = '', { label = '（AI）' } = {}) {
  const s = String(text ?? '').trim()
  if (!s) return s
  if (AI_MARK.test(s)) return s
  return s + (s.endsWith('。') || s.endsWith('！') || s.endsWith('？') ? '' : '。') + label
}

export function enqueueReview(db, { channel, conversationId = '', text, source = '', meta = null, nowMs } = {}) {
  ensureReviewTable(db)
  const c = String(channel ?? '').trim()
  const t = withAiLabel(text)
  if (!c || !t) return { ok: false, reason: 'missing_channel_or_text' }
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  const id = 'rev_' + ulid(nowMs)
  try {
    const dup = db.prepare("SELECT id, text FROM channel_reviews WHERE channel = ? AND conversation_id = ? AND text = ? AND status = 'pending' LIMIT 1").get(c, String(conversationId ?? ''), t.slice(0, 2000))
    if (dup) return { ok: true, id: dup.id, text: dup.text, duplicate: true }
    db.prepare('INSERT INTO channel_reviews(id, channel, conversation_id, text, source, meta_json, status, created_at) VALUES(?,?,?,?,?,?,?,?)').run(id, c, String(conversationId ?? ''), t.slice(0, 2000), String(source ?? '').slice(0, 200), meta == null ? null : JSON.stringify(meta).slice(0, 2000), 'pending', now)
    audit(db, { action: 'enqueue', reviewId: id, channel: c, detail: String(source ?? ''), nowMs })
    return { ok: true, id, text: t }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function getReview(db, id) {
  ensureReviewTable(db)
  try { return db.prepare('SELECT * FROM channel_reviews WHERE id = ?').get(String(id)) ?? null } catch { return null }
}

export function listReviews(db, { status = 'pending', channel = null, limit = 30 } = {}) {
  ensureReviewTable(db)
  const lim = Math.max(1, Math.min(100, Number(limit) || 30))
  try {
    return channel
      ? db.prepare('SELECT * FROM channel_reviews WHERE status = ? AND channel = ? ORDER BY created_at DESC LIMIT ?').all(String(status), String(channel), lim)
      : db.prepare('SELECT * FROM channel_reviews WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(String(status), lim)
  } catch { return [] }
}

export function decideReview(db, { id, status = 'approved', note = '', nowMs } = {}) {
  if (!['approved', 'rejected'].includes(String(status))) return { ok: false, reason: 'invalid_status' }
  ensureReviewTable(db)
  try {
    const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    const r = db.prepare('UPDATE channel_reviews SET status = ?, note = ?, decided_at = ? WHERE id = ? AND status = ?').run(String(status), String(note ?? '').slice(0, 300), now, String(id), 'pending')
    if (Number(r.changes) > 0) audit(db, { action: 'decide:' + status, reviewId: id, detail: note, nowMs })
    return Number(r.changes) > 0 ? { ok: true, status } : { ok: false, reason: 'not_found_or_decided' }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function markReviewSent(db, { id, ok = true, note = '', nowMs } = {}) {
  ensureReviewTable(db)
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  try {
    db.prepare('UPDATE channel_reviews SET status = ?, note = ?, sent_at = ? WHERE id = ? AND status = ?').run(ok ? 'sent' : 'failed', String(note ?? '').slice(0, 300), now, String(id), 'approved')
    audit(db, { action: ok ? 'sent' : 'failed', reviewId: id, detail: note, nowMs })
    return { ok: true }
  } catch (error) { return { ok: false, reason: error.message } }
}
