/**
 * 持久候选队列（§3.2 第 15 步 / §16.5-4）。
 *
 * 语义：
 * - **先入队再回话**：第 15 步（入队落盘）必须先于第 16 步（回话）。队列没落盘就不许回话。
 * - **幂等键**：`<turnId>:<kind>` 唯一；重复入队返回已有行，不新建。
 * - **状态机**：pending → committed / failed / rejected；终态幂等，不重复提交。
 * - **重启不丢、不自动重发**：队列是「可恢复的待处理状态」，不是真源；恢复后只统计、不自动续跑
 *   （自动续跑会把外部副作用重放一遍，§16.5-4 恢复条款明确禁止）。
 * - **备份**：队列在 SQLite 主库里，随 `VACUUM INTO` 一起备份。
 *
 * 保留字段 \`payload_json\` 只放**摘要**（哈希/长度/投递状态），不放正文：
 * 队列按敏感数据对待，正文留在载荷仓。
 */

import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export const QUEUE_STATES = Object.freeze(['pending', 'committed', 'failed', 'rejected'])

/**
 * 入队（幂等）。
 * @returns {{ok:boolean, id?:string, existing?:boolean, reason?:string}}
 */
export function enqueue(db, args = {}) {
  const turnId = String(args.turnId ?? '')
  const kind = String(args.kind ?? '')
  if (!turnId || !kind) return { ok: false, reason: 'missing_turn_or_kind' }
  const idemKey = `${turnId}:${kind}:${String(args.scope ?? 'default')}`
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  try {
    const existing = db.prepare('SELECT id, state FROM candidate_queue WHERE idem_key = ?').get(idemKey)
    if (existing) return { ok: true, id: existing.id, existing: true }
    const id = `cq_${ulid(now)}`
    db.prepare(
      `INSERT INTO candidate_queue(id, idem_key, session_id, turn_id, kind, payload_json, state, attempts, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
    ).run(id, idemKey, String(args.sessionId ?? 'sess_default').slice(0, 80), turnId, kind, JSON.stringify(args.payload ?? {}), 'pending', 0, nowIso(now), nowIso(now))
    return { ok: true, id, existing: false }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 提交（终态幂等） */
export function commit(db, id, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const row = db.prepare('SELECT id, state FROM candidate_queue WHERE id = ?').get(id)
    if (!row) return { ok: false, reason: 'not_found' }
    if (row.state === 'committed') return { ok: true, already: true }
    if (row.state !== 'pending') return { ok: false, reason: `already_${row.state}` }
    db.prepare("UPDATE candidate_queue SET state='committed', updated_at=? WHERE id=?").run(nowIso(now), id)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 失败：可重试则保持 pending 并记退避；超过 maxAttempts 转 failed */
export function fail(db, id, { reason = 'unknown', nowMs, retryAtMs = null, maxAttempts = 3 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const row = db.prepare('SELECT id, state, attempts FROM candidate_queue WHERE id = ?').get(id)
    if (!row) return { ok: false, reason: 'not_found' }
    if (row.state !== 'pending') return { ok: false, reason: `already_${row.state}` }
    const attempts = Number(row.attempts ?? 0) + 1
    const nextState = attempts >= maxAttempts ? 'failed' : 'pending'
    db.prepare('UPDATE candidate_queue SET state=?, attempts=?, last_error=?, next_attempt_at=?, updated_at=? WHERE id=?').run(
      nextState,
      attempts,
      String(reason).slice(0, 200),
      retryAtMs ? nowIso(retryAtMs) : null,
      nowIso(now),
      id,
    )
    return { ok: true, attempts, state: nextState }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 拒绝（不入库，留痕） */
export function reject(db, id, { reason = 'rejected', nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const row = db.prepare('SELECT state FROM candidate_queue WHERE id = ?').get(id)
    if (!row) return { ok: false, reason: 'not_found' }
    if (row.state !== 'pending') return { ok: false, reason: `already_${row.state}` }
    db.prepare("UPDATE candidate_queue SET state='rejected', last_error=?, updated_at=? WHERE id=?").run(String(reason).slice(0, 200), nowIso(now), id)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 到期可续跑的 pending（按 next_attempt_at 排序；只读取，不自动执行） */
export function duePending(db, { nowMs, limit = 20 } = {}) {
  const now = nowIso(nowMs)
  try {
    return db
      .prepare(
        `SELECT id, idem_key, turn_id, kind, payload_json, attempts, next_attempt_at, created_at
         FROM candidate_queue WHERE state='pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
         ORDER BY created_at ASC LIMIT ?`,
      )
      .all(now, Math.max(1, Math.min(100, Number(limit) || 20)))
  } catch {
    return []
  }
}

/** 计数（给 /state 与观测台） */
export function queueCounts(db) {
  const out = { pending: 0, committed: 0, failed: 0, rejected: 0, total: 0 }
  try {
    for (const row of db.prepare('SELECT state, COUNT(*) AS c FROM candidate_queue GROUP BY state').all()) {
      const n = Number(row.c) || 0
      if (Object.hasOwn(out, row.state)) out[row.state] = n
      out.total += n
    }
  } catch {
    /* 表不存在时返回 0 */
  }
  return out
}

/**
 * 重启扫描：**只统计，不自动续跑**（避免重放外部副作用）。
 * 超期（默认 7 天）的 pending 标 failed('expired')，仍然可查。
 */
export function scanAfterRestart(db, { nowMs, ttlMs = 7 * 24 * 3600 * 1000 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    const rows = db.prepare("SELECT id, created_at FROM candidate_queue WHERE state='pending'").all()
    let expired = 0
    for (const row of rows) {
      const age = now - Date.parse(row.created_at)
      if (Number.isFinite(age) && age > ttlMs) {
        db.prepare("UPDATE candidate_queue SET state='failed', last_error=?, updated_at=? WHERE id=?").run('expired', nowIso(now), row.id)
        expired += 1
      }
    }
    return { ok: true, recovered: rows.length, expired, counts: queueCounts(db) }
  } catch (error) {
    return { ok: false, reason: error.message, recovered: 0, expired: 0 }
  }
}
