/** v50 关键句 / 话题索引。 */
import { ulid } from '../util/ids.js'

export function ensureKeySentenceTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_key_sentences (
    id TEXT PRIMARY KEY,
    memory_id TEXT NOT NULL,
    topic TEXT,
    sentence TEXT NOT NULL,
    rank INTEGER NOT NULL,
    at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_key_sent_memory ON memory_key_sentences(memory_id, rank)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_key_sent_topic ON memory_key_sentences(topic)')
}

export function splitSentences(text = '') {
  return String(text ?? '').split(/(?<=[。！？!?；;])\s*|\n+/u).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x.length >= 6)
}

function scoreSentence(s, index) {
  const len = s.length
  const lengthScore = len >= 10 && len <= 80 ? 1 : len < 10 ? 0.4 : 0.7
  const punct = /[。！？!?；;]/.test(s) ? 0.2 : 0
  const early = index < 3 ? 0.15 : 0
  return Number((lengthScore + punct + early).toFixed(4))
}

export function keySentences(text = '', { limit = 5 } = {}) {
  return splitSentences(text).map((sentence, index) => ({ sentence, index, rank: scoreSentence(sentence, index) })).sort((a, b) => b.rank - a.rank).slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
}

export function indexKeySentences(db, { memoryId, text, topic = '', limit = 5, nowMs } = {}) {
  if (!memoryId || !text) return { ok: false, reason: 'missing' }
  ensureKeySentenceTable(db)
  const top = keySentences(text, { limit })
  db.prepare('DELETE FROM memory_key_sentences WHERE memory_id = ?').run(String(memoryId))
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  const stmt = db.prepare('INSERT INTO memory_key_sentences(id, memory_id, topic, sentence, rank, at) VALUES(?,?,?,?,?,?)')
  for (const x of top) stmt.run('ks_' + ulid(Date.now()), String(memoryId), String(topic || '').slice(0, 120), x.sentence.slice(0, 500), x.rank, at)
  return { ok: true, count: top.length }
}

export function searchKeySentences(db, query = '', { limit = 8 } = {}) {
  ensureKeySentenceTable(db)
  const q = String(query ?? '').trim()
  if (!q) return []
  try {
    const like = '%' + q.replace(/[%_]/g, '') + '%'
    return db.prepare('SELECT * FROM memory_key_sentences WHERE sentence LIKE ? ORDER BY rank DESC LIMIT ?').all(like, Math.max(1, Math.min(50, Number(limit) || 8)))
  } catch { return [] }
}

export function topics(db, { limit = 20 } = {}) {
  ensureKeySentenceTable(db)
  try {
    return db.prepare("SELECT COALESCE(NULLIF(topic,''),'(未分类)') AS topic, COUNT(*) AS n FROM memory_key_sentences GROUP BY topic ORDER BY n DESC LIMIT ?").all(Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch { return [] }
}
