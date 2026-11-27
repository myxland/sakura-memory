/** v35 记忆分层：当前想起 / 重要 / 记得但没说 / 日历热力。只读 + 未说标记。 */
function ensureUnspoken(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_unspoken (
    memory_id TEXT PRIMARY KEY,
    note TEXT,
    at TEXT NOT NULL
  )`)
}

const pick = (m) => ({ id: m.id, gist: m.gist, title: m.title, origin: m.origin, importance: m.importance, confidence: m.confidence, pinned: m.pinned, created_at: m.created_at, last_recalled_at: m.last_recalled_at, sensitivity: m.sensitivity })

export function memoryLayers(db, { limit = 8, nowMs } = {}) {
  const n = Math.max(1, Math.min(30, Number(limit) || 8))
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  ensureUnspoken(db)
  let current = []; let important = []; let unspoken = []; let heat = []; let total = 0
  try {
    current = db.prepare("SELECT * FROM memories WHERE lifecycle = 'active' ORDER BY COALESCE(last_recalled_at, created_at) DESC LIMIT ?").all(n).map(pick)
    important = db.prepare("SELECT * FROM memories WHERE lifecycle = 'active' AND (pinned = 1 OR importance >= 0.7) ORDER BY importance DESC, COALESCE(last_recalled_at, created_at) DESC LIMIT ?").all(n).map(pick)
    unspoken = db.prepare('SELECT u.memory_id, u.note, u.at, m.gist, m.title FROM memory_unspoken u LEFT JOIN memories m ON m.id = u.memory_id ORDER BY u.at DESC LIMIT ?').all(n)
    total = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active'").get()?.c ?? 0
    const rows = db.prepare("SELECT local_date, COUNT(*) AS c FROM memories WHERE lifecycle = 'active' AND local_date IS NOT NULL GROUP BY local_date ORDER BY local_date DESC LIMIT 60").all()
    heat = rows.reverse().map((x) => ({ date: x.local_date, value: Number(x.c) || 0 }))
  } catch { /* ignore */ }
  return { ok: true, at: new Date(now).toISOString(), total, current, important, unspoken, heatmap: heat }
}

export function markUnspoken(db, { memoryId, note = '', nowMs } = {}) {
  ensureUnspoken(db)
  const id = String(memoryId ?? '')
  if (!id) return { ok: false, reason: 'missing_memory' }
  try { db.prepare('INSERT INTO memory_unspoken(memory_id, note, at) VALUES(?,?,?) ON CONFLICT(memory_id) DO UPDATE SET note = excluded.note, at = excluded.at').run(id, String(note).slice(0, 200), new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}

export function unmarkUnspoken(db, { memoryId } = {}) {
  ensureUnspoken(db)
  try { db.prepare('DELETE FROM memory_unspoken WHERE memory_id = ?').run(String(memoryId)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}
