/** v69 风格反馈：用户说“太客服/短一点/像你”，记成慢更新信号。 */
const LABELS = Object.freeze({
  too_long: '短一点，别展开',
  too_short: '可以多说一句',
  too_service: '别客服腔，像平时说话',
  too_many_lists: '别列清单',
  too_cold: '语气暖一点',
  too_warm: '别太黏',
  like: '这次像她，保持',
})

export function ensureStyleFeedback(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS style_feedback (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    text TEXT,
    source TEXT,
    created_at TEXT NOT NULL
  )`)
}

export function addStyleFeedback(mind, { label = 'too_service', text = '', source = 'user', nowMs } = {}) {
  try {
    ensureStyleFeedback(mind.db)
    const id = 'sf_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)
    const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    mind.db.prepare('INSERT INTO style_feedback(id, label, text, source, created_at) VALUES(?,?,?,?,?)').run(id, String(label), String(text).slice(0, 300), String(source), at)
    return { ok: true, id, label, directive: LABELS[label] ?? '' }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listStyleFeedback(mind, { limit = 20 } = {}) {
  try {
    ensureStyleFeedback(mind.db)
    return mind.db.prepare('SELECT id, label, text, source, created_at FROM style_feedback ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch { return [] }
}

export function feedbackBrief(mind) {
  const rows = listStyleFeedback(mind, { limit: 3 })
  const directives = rows.map((r) => LABELS[r.label]).filter(Boolean)
  const unique = [...new Set(directives)].slice(0, 3)
  return unique.length ? '【最近的调整】' + unique.join('；') + '。' : ''
}
