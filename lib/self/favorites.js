/**
 * v70 收藏：只问“我喜欢”，不问“有没有用”。
 * 与知识库/学习候选分开；不参与召回评分，也不要求理由。
 */
import { ulid } from '../util/ids.js'

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS favorites (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'thing',
    title TEXT,
    url TEXT,
    note TEXT,
    at TEXT NOT NULL
  )`)
}

export function addFavorite(db, { kind = 'thing', title = '', url = '', note = '', nowMs } = {}) {
  try {
    ensure(db)
    const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    const id = 'fav_' + ulid(nowMs)
    db.prepare('INSERT INTO favorites(id, kind, title, url, note, at) VALUES(?,?,?,?,?,?)').run(id, String(kind).slice(0, 30), String(title).slice(0, 200), String(url).slice(0, 500), String(note).slice(0, 500), at)
    return { ok: true, id, at }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listFavorites(db, { limit = 50 } = {}) {
  try { ensure(db); return db.prepare('SELECT * FROM favorites ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 50))) } catch { return [] }
}

export function removeFavorite(db, id) {
  try { ensure(db); const r = db.prepare('DELETE FROM favorites WHERE id = ?').run(String(id)); return { ok: Number(r.changes) > 0 } } catch (error) { return { ok: false, reason: error.message } }
}
