/** v42 回复级解释：保存每轮用户/助手文本与可选注入摘要。 */
import { ulid } from '../util/ids.js'

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS reply_traces (
    id TEXT PRIMARY KEY,
    user_text TEXT NOT NULL,
    assistant_text TEXT NOT NULL,
    injection_json TEXT,
    at TEXT NOT NULL
  )`)
}

export function recordReplyTrace(db, { userText = '', assistantText = '', injection = null, nowMs } = {}) {
  ensure(db)
  try {
    db.prepare('INSERT INTO reply_traces(id, user_text, assistant_text, injection_json, at) VALUES(?,?,?,?,?)').run(
      'rt_' + ulid(Date.now()), String(userText).slice(0, 2000), String(assistantText).slice(0, 4000), injection ? JSON.stringify(injection).slice(0, 4000) : null, new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(),
    )
    db.prepare('DELETE FROM reply_traces WHERE id NOT IN (SELECT id FROM reply_traces ORDER BY at DESC LIMIT 50)').run()
    return { ok: true }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listReplyTraces(db, { limit = 10 } = {}) {
  ensure(db)
  try { return db.prepare('SELECT * FROM reply_traces ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(50, Number(limit) || 10))) } catch { return [] }
}
