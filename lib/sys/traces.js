/**
 * 回合 trace 的落盘与查询（§9.2 / §12.4 / §13.4）。
 *
 * 设计：
 * - 每轮一条，主键 id，`turn_id` 唯一；
 * - **不存原文**：query 只存哈希；rejects 只存 id + 原因码；
 * - 可查询、可导出、可按时间清理（保留期由调用方给）。
 */

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/**
 * 写一条 trace（同一 turn 重复写会被忽略）。
 * @returns {{ok:boolean, id?:string, reason?:string}}
 */
export function recordTrace(db, trace = {}) {
  const turnId = String(trace.turnId ?? '')
  if (!turnId) return { ok: false, reason: 'missing_turn_id' }
  try {
    const id = `tr_${turnId}`
    db.prepare(
      `INSERT INTO traces(id, turn_id, at, query_hash, gate, candidates, eligible, quota, max_c, injected_chars, rejects_json, egress_json, snapshot_id, params_json)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(turn_id) DO NOTHING`,
    ).run(
      id,
      turnId,
      String(trace.at ?? nowIso()),
      String(trace.queryHash ?? '').slice(0, 80),
      String(trace.gate ?? 'search').slice(0, 20),
      Math.max(0, Number(trace.candidates ?? 0)),
      Math.max(0, Number(trace.eligible ?? 0)),
      Math.max(0, Number(trace.quota ?? 0)),
      Number.isFinite(Number(trace.maxC)) ? Number(trace.maxC) : 0,
      Math.max(0, Number(trace.injectedChars ?? 0)),
      JSON.stringify(Array.isArray(trace.rejects) ? trace.rejects.slice(0, 50) : []),
      JSON.stringify(trace.egress ?? null),
      String(trace.snapshotId ?? '').slice(0, 60),
      JSON.stringify(trace.params ?? null),
    )
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 最近 N 条（给观测台） */
export function recentTraces(db, { limit = 20 } = {}) {
  try {
    const n = Math.max(1, Math.min(100, Number(limit) || 20))
    return db
      .prepare('SELECT id, turn_id, at, gate, candidates, eligible, quota, max_c, injected_chars, snapshot_id FROM traces ORDER BY at DESC LIMIT ?')
      .all(n)
  } catch {
    return []
  }
}

/** 单条完整 trace（含 rejects / egress） */
export function readTrace(db, idOrTurnId) {
  try {
    const row = db.prepare('SELECT * FROM traces WHERE id = ? OR turn_id = ?').get(idOrTurnId, idOrTurnId)
    if (!row) return null
    return {
      ...row,
      rejects: safeParse(row.rejects_json, []),
      egress: safeParse(row.egress_json, null),
      params: safeParse(row.params_json, null),
    }
  } catch {
    return null
  }
}

/** 计数与最后时间（status 用） */
export function traceStats(db) {
  try {
    const row = db.prepare('SELECT COUNT(*) AS c, MAX(at) AS last FROM traces').get()
    return { count: Number(row?.c ?? 0), lastAt: row?.last ?? null }
  } catch {
    return { count: 0, lastAt: null }
  }
}

/** 按时间清理（beforeMs 之前的全删）；返回删除条数 */
export function purgeTraces(db, { beforeMs } = {}) {
  const cutoff = nowIso(beforeMs)
  try {
    const r = db.prepare('DELETE FROM traces WHERE at < ?').run(cutoff)
    return { ok: true, removed: Number(r.changes ?? 0) }
  } catch (error) {
    return { ok: false, removed: 0, reason: error.message }
  }
}

/** 导出（不含原文） */
export function exportTraces(db, { limit = 200 } = {}) {
  try {
    const n = Math.max(1, Math.min(1000, Number(limit) || 200))
    const rows = db.prepare('SELECT * FROM traces ORDER BY at DESC LIMIT ?').all(n)
    return rows.map((r) => ({
      ...r,
      rejects: safeParse(r.rejects_json, []),
      egress: safeParse(r.egress_json, null),
      params: safeParse(r.params_json, null),
    }))
  } catch {
    return []
  }
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}
