/**
 * 人格漂移（P4）：把 `driftTrait` 接成可触发的成长动作，并保留可回滚的历史。
 *
 * 依据：
 * - 裁决（2026-11-18）：**变了就是变了**，自动应用，不弹确认；
 * - §6.4：单次上限 + 30 天预算 + 成长弧线，由 `driftTrait` 内校验；
 * - 漂移必须留痕：trait_history（已有）+ 事件流 `drift`（note 只记 `dim:from->to`，不记正文）。
 */

import { appendEvent } from '../self/eventlog.js'
import { driftTrait } from './traits.js'
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/**
 * 应用一次漂移（自动生效，不需要确认）。
 * @returns {{ok:boolean, from?:number, to?:number, code?:string, reason?:string, eventOk?:boolean}}
 */
export function applyDrift(db, { eventsFile, dim, delta, evidence, reason, nowMs, sessionId, writerEpoch } = {}) {
  const r = driftTrait(db, { dim, delta, reason, nowMs })
  if (!r.ok) return r
  let eventOk = false
  if (eventsFile) {
    try {
      const ev = appendEvent(
        eventsFile,
        {
          type: 'drift',
          source: 'agent',
          refs: evidence ? [String(evidence)] : [],
          note: `${dim}:${Number(r.from).toFixed(1)}->${Number(r.to).toFixed(1)}`,
          session_id: sessionId ?? 'sess_local',
          writer_epoch: writerEpoch,
        },
        { sessionId, nowMs },
      )
      eventOk = ev.ok === true
    } catch {
      eventOk = false
    }
  }
  return { ok: true, from: r.from, to: r.to, eventOk }
}

/** 某维（或全部）的漂移历史 */
export function traitHistory(db, { dim = null, limit = 20 } = {}) {
  try {
    const n = Math.max(1, Math.min(100, Number(limit) || 20))
    return dim
      ? db.prepare('SELECT id, dim, from_value, to_value, reason, at FROM trait_history WHERE dim = ? ORDER BY at DESC LIMIT ?').all(String(dim), n)
      : db.prepare('SELECT id, dim, from_value, to_value, reason, at FROM trait_history ORDER BY at DESC LIMIT ?').all(n)
  } catch {
    return []
  }
}

/**
 * 回滚到某时刻之后的状态：反向重放 at 之后的每一条历史。
 * @returns {{ok:boolean, reverted?:number, reason?:string}}
 */
export function revertTo(db, { at, nowMs } = {}) {
  const target = at == null ? nowIso(nowMs) : String(at)
  try {
    const rows = db.prepare('SELECT id, dim, from_value, to_value, at FROM trait_history WHERE at > ? ORDER BY at ASC, rowid ASC').all(target)
    if (rows.length === 0) return { ok: true, reverted: 0 }
    db.exec('BEGIN IMMEDIATE')
    try {
      const atIso = nowIso(nowMs)
      for (const row of rows) {
        db.prepare('UPDATE traits SET value = ?, updated_at = ? WHERE dim = ?').run(Number(row.from_value), atIso, row.dim)
      }
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* ignore */
      }
      throw error
    }
    try {
      db.prepare("INSERT INTO audit_logs(id, at, actor, action, target, payload_hash) VALUES(?,?,?,?,?,?)").run(
        `au_${ulid(nowMs)}`, nowIso(nowMs), 'user', 'growth_revert', target, null,
      )
    } catch {
      /* ignore */
    }
    return { ok: true, reverted: rows.length }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 习惯：记一次（同一 kind+key 累计） */
export function recordHabit(db, { kind, key, nowMs } = {}) {
  const k = String(kind ?? '').trim()
  const v = String(key ?? '').trim()
  if (!k || !v) return { ok: false, reason: 'missing_kind_or_key' }
  const at = nowIso(nowMs)
  try {
    db.prepare(
      `INSERT INTO habits(id, kind, key, count, first_seen, last_seen) VALUES(?,?,?,?,?,?)
       ON CONFLICT(kind, key) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen`,
    ).run(`hb_${ulid(nowMs)}`, k, v.slice(0, 120), 1, at, at)
    return { ok: true, count: Number(db.prepare('SELECT count FROM habits WHERE kind = ? AND key = ?').get(k, v.slice(0, 120))?.count ?? 0) }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 习惯列表（按次数） */
export function listHabits(db, { limit = 20 } = {}) {
  try {
    return db.prepare('SELECT id, kind, key, count, first_seen, last_seen FROM habits ORDER BY count DESC, last_seen DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch {
    return []
  }
}
