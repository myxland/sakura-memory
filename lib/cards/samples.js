/**
 * 卡的真实回复样本：用于「使用后诊断」。
 * 只存 user/assistant 摘录，不存全量会话；每卡上限 200 条。
 */
export function ensureSamples(db) {
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS reply_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_text TEXT,
      assistant_text TEXT NOT NULL,
      at TEXT NOT NULL
    )`)
    return true
  } catch {
    return false
  }
}

export function recordSample(db, { userText = '', assistantText = '', nowMs } = {}) {
  const a = String(assistantText ?? '').trim()
  if (!a) return { ok: false, reason: 'empty' }
  ensureSamples(db)
  try {
    const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    db.prepare('INSERT INTO reply_samples(user_text, assistant_text, at) VALUES(?,?,?)').run(String(userText ?? '').slice(0, 500), a.slice(0, 2000), at)
    db.prepare('DELETE FROM reply_samples WHERE id NOT IN (SELECT id FROM reply_samples ORDER BY id DESC LIMIT 200)').run()
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listSamples(db, { limit = 50 } = {}) {
  ensureSamples(db)
  try {
    return db.prepare('SELECT user_text AS user, assistant_text AS assistant, at FROM reply_samples ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 50))).reverse()
  } catch {
    return []
  }
}
