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
import { getMeta, setMeta } from '../db/db.js'
import { getGrowthPolicy } from './growth-policy.js'
import { recordTraitVersion } from './self-change.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/**
 * 应用一次漂移（自动生效，不需要确认）。
 * @returns {{ok:boolean, from?:number, to?:number, code?:string, reason?:string, eventOk?:boolean}}
 */
export function applyDrift(db, { eventsFile, dim, delta, evidence, reason, nowMs, sessionId, writerEpoch } = {}) {
  const r = driftTrait(db, { dim, delta, reason, evidence, nowMs })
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
      ? db.prepare('SELECT id, dim, from_value, to_value, reason, evidence, at FROM trait_history WHERE dim = ? ORDER BY at DESC LIMIT ?').all(String(dim), n)
      : db.prepare('SELECT id, dim, from_value, to_value, reason, evidence, at FROM trait_history ORDER BY at DESC LIMIT ?').all(n)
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

/**
 * 从一条输入自动触发漂移（P4-2 触发源）。
 * 规则：关键词 → 维度 + 小步长；每 10 分钟最多触发一次，一次最多 2 个维度。
 * 漂移仍走 applyDrift（单次上限 + 30 天预算 + 留痕）。
 */
export function autoDriftOnInput(db, { text, nowMs, eventsFile, sessionId, writerEpoch, cooldownMs = 10 * 60 * 1000 } = {}) {
  if (getGrowthPolicy(db).autoMicroDrift === false) return { ok: false, reason: 'micro_drift_disabled', applied: [] }
  const q = String(text ?? '').trim()
  if (!q) return { ok: false, reason: 'empty' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const last = Number(getMeta(db, 'drift.auto.last', 0)) || 0
  if (last > 0 && now - last < cooldownMs) return { ok: false, reason: 'cooldown' }
  const rules = [
    { dim: 'warmth', delta: 0.02, why: '被夸/被谢', test: (s) => /谢谢|感谢|喜欢你|厉害|可爱|温柔|好棒/.test(s) },
    { dim: 'curiosity', delta: 0.02, why: '被追问', test: (s) => /[?？]/.test(s) && s.length > 8 },
    { dim: 'patience', delta: 0.02, why: '长文本', test: (s) => s.length > 120 },
    { dim: 'patience', delta: 0.02, why: '道歉/安抚', test: (s) => /对不起|抱歉|别生气/.test(s) },
    { dim: 'humor', delta: 0.02, why: '玩笑', test: (s) => /哈哈|笑死|逗/.test(s) },
    { dim: 'initiative', delta: 0.02, why: '被催', test: (s) => /快点|赶紧|快来/.test(s) },
  ]
  const applied = []
  for (const r of rules) {
    if (applied.length >= 2) break
    if (!r.test(q)) continue
    const res = applyDrift(db, { eventsFile, dim: r.dim, delta: r.delta, evidence: '对话输入', reason: '自动漂移：' + r.why, nowMs: now, sessionId, writerEpoch })
    if (res.ok) {
      const ver = recordTraitVersion(db, { dim: r.dim, from: res.from, to: res.to, reason: '自动漂移：' + r.why, evidence: ['对话输入'], actor: 'auto', source: 'auto_drift', nowMs: now })
      applied.push({ dim: r.dim, delta: r.delta, version: ver.ok ? ver.version : null })
    }
  }
  if (applied.length > 0) setMeta(db, 'drift.auto.last', now)
  return { ok: applied.length > 0, applied }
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
