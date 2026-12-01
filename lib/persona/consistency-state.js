/** v48 人格状态持久化：跨会话记录量表立场，供锚定/诊断使用。 */
import { ulid } from '../util/ids.js'

export function ensurePersonaState(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS persona_state (
    id TEXT PRIMARY KEY,
    dim TEXT NOT NULL,
    qid TEXT NOT NULL,
    polarity TEXT NOT NULL DEFAULT 'pos',
    score INTEGER NOT NULL,
    round TEXT NOT NULL,
    at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_persona_state_dim ON persona_state(dim, qid)')
}

export function recordPersonaAnswer(db, { dim = 'default', qid, polarity = 'pos', score, round = 'round1', nowMs } = {}) {
  ensurePersonaState(db)
  const n = Number(score)
  if (!Number.isInteger(n) || n < 1 || n > 5) return { ok: false, reason: 'bad_score' }
  db.prepare('INSERT INTO persona_state(id, dim, qid, polarity, score, round, at) VALUES(?,?,?,?,?,?,?)').run(
    'ps_' + ulid(Date.now()), String(dim), String(qid), polarity === 'neg' ? 'neg' : 'pos', n, String(round), new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(),
  )
  return { ok: true }
}

export function personaPrior(db, { dim, qid } = {}) {
  ensurePersonaState(db)
  try {
    return db.prepare('SELECT * FROM persona_state WHERE dim = ? AND qid = ? ORDER BY at DESC, rowid DESC LIMIT 1').get(String(dim), String(qid)) ?? null
  } catch { return null }
}

/** 只做提示锚定：不把旧答案当唯一真值，仍要求重新回答。 */
export function personaAnchorText(db, { limit = 20 } = {}) {
  ensurePersonaState(db)
  try {
    const rows = db.prepare('SELECT dim, qid, polarity, score FROM persona_state ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)))
    if (!rows.length) return ''
    return '你之前对这些人格题的回答（仅作一致性参考，不要机械复制）：\n' + rows.map((x) => `- ${x.dim}/${x.qid} ${x.polarity}=${x.score}`).join('\n')
  } catch { return '' }
}

export function summarizePersonaState(db) {
  ensurePersonaState(db)
  try {
    const rows = db.prepare('SELECT dim, polarity, AVG(score) AS avg, COUNT(*) AS n FROM persona_state GROUP BY dim, polarity').all()
    return { ok: true, rows, count: rows.reduce((n, x) => n + Number(x.n), 0) }
  } catch { return { ok: false, rows: [], count: 0 } }
}
