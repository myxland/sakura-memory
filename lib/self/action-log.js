/**
 * v70 改动流水：一行一件事，能回答“改了什么、为什么、怎么退”。
 * 只追加，不修改历史；不是记忆本体，不替代原话。
 */
import { ulid } from '../util/ids.js'

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS action_log (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    target TEXT,
    note TEXT,
    rollback TEXT
  )`)
}

export function recordAction(db, { kind = 'change', target = '', note = '', rollback = '', nowMs } = {}) {
  try {
    ensure(db)
    const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    const id = 'act_' + ulid(nowMs)
    db.prepare('INSERT INTO action_log(id, at, kind, target, note, rollback) VALUES(?,?,?,?,?,?)').run(id, at, String(kind).slice(0, 40), String(target).slice(0, 300), String(note).slice(0, 500), String(rollback).slice(0, 500))
    return { ok: true, id, at }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function recentActions(db, { limit = 20 } = {}) {
  try { ensure(db); return db.prepare('SELECT * FROM action_log ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20))) } catch { return [] }
}
