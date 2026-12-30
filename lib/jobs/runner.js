/**
 * 持久化后台任务队列与调度器。
 *
 * 目标：把插件里的后台定时工作统一成可重启恢复、可重试、可观测的任务。
 * 约束：
 * - 任务元数据存 SQLite（job_queue），payload 只放短参数/引用，不放正文；
 * - 认领使用租约（lease），崩溃/超时后由下一次认领回收；
 * - 一次性任务失败指数退避，超过 max_attempts 进入 failed；
 * - 周期任务（repeat_ms > 0）成功或失败后回到 pending 并按周期再次运行；
 * - 同 kind + dedupe_key 在 pending/running 时只保留一个任务（部分唯一索引）。
 */

import { withTx } from '../db/db.js'
import { ulid } from '../util/ids.js'
import { startObservedInterval } from '../ops/timer-status.js'

export const JOB_STATUSES = Object.freeze(['pending', 'running', 'succeeded', 'failed', 'cancelled'])
export const JOB_DEFAULTS = Object.freeze({
  maxAttempts: 3,
  leaseMs: 60_000,
  timeoutMs: 30_000,
  backoffBaseMs: 1_000,
  backoffMaxMs: 3_600_000,
  pollMs: 5_000,
  maxPayloadBytes: 64 * 1024,
  maxResultBytes: 16 * 1024,
})

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
const errText = (error) => {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : String(error?.message ?? error ?? 'error')
  return raw.replace(/\s+/g, ' ').trim().slice(0, 300) || 'error'
}

export function ensureJobTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS job_queue (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    dedupe_key TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    priority INTEGER NOT NULL DEFAULT 0,
    run_at INTEGER NOT NULL,
    repeat_ms INTEGER NOT NULL DEFAULT 0,
    lease_until INTEGER,
    locked_by TEXT,
    locked_at INTEGER,
    last_error TEXT,
    result_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_job_due ON job_queue(status, run_at, priority DESC, id)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_job_kind ON job_queue(kind, status)')
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_job_dedupe ON job_queue(kind, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending','running')")
}

function parseJson(raw, fallback) {
  try {
    const v = JSON.parse(raw)
    return v == null ? fallback : v
  } catch {
    return fallback
  }
}

function rowToJob(row, { includePayload = false } = {}) {
  if (!row) return null
  const job = {
    id: row.id,
    kind: row.kind,
    dedupeKey: row.dedupe_key ?? null,
    status: row.status,
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    priority: Number(row.priority ?? 0),
    runAt: Number(row.run_at ?? 0),
    runAtIso: Number.isFinite(Number(row.run_at)) ? nowIso(Number(row.run_at)) : null,
    repeatMs: Number(row.repeat_ms ?? 0),
    leaseUntil: row.lease_until == null ? null : Number(row.lease_until),
    lockedBy: row.locked_by ?? null,
    lockedAt: row.locked_at == null ? null : Number(row.locked_at),
    lastError: row.last_error ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at ?? null,
    result: parseJson(row.result_json, null),
  }
  if (includePayload) job.payload = parseJson(row.payload_json, {})
  return job
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function backoffMs(attempts, baseMs = JOB_DEFAULTS.backoffBaseMs, maxMs = JOB_DEFAULTS.backoffMaxMs) {
  const n = Math.max(0, Number(attempts) - 1)
  return Math.min(maxMs, Math.max(0, baseMs) * 2 ** Math.min(20, n))
}

/** 入队（幂等：同 kind + dedupeKey 在 pending/running 时返回已有任务） */
export function enqueueJob(db, args = {}) {
  ensureJobTable(db)
  const kind = String(args.kind ?? '').trim()
  if (!kind || !/^[a-zA-Z0-9_.-]{1,80}$/.test(kind)) return { ok: false, reason: 'invalid_kind' }
  const now = Number.isFinite(args.nowMs) ? Number(args.nowMs) : Date.now()
  let payloadJson
  try {
    payloadJson = JSON.stringify(args.payload ?? {})
  } catch {
    return { ok: false, reason: 'payload_not_json' }
  }
  if (Buffer.byteLength(payloadJson) > JOB_DEFAULTS.maxPayloadBytes) return { ok: false, reason: 'payload_too_large' }
  const repeatMs = Math.max(0, Number(args.repeatMs) || 0)
  const dedupeKey = args.dedupeKey == null || args.dedupeKey === ''
    ? (repeatMs > 0 ? 'recurring' : null)
    : String(args.dedupeKey).slice(0, 200)
  const runAt = Number.isFinite(args.runAt) ? Number(args.runAt) : now
  const maxAttempts = clampInt(args.maxAttempts, 1, 100, JOB_DEFAULTS.maxAttempts)
  const priority = Number.isFinite(Number(args.priority)) ? Number(args.priority) : 0
  const at = nowIso(now)

  try {
    return withTx(db, () => {
      if (dedupeKey) {
        const existing = db.prepare("SELECT * FROM job_queue WHERE kind = ? AND dedupe_key = ? AND status IN ('pending','running') LIMIT 1").get(kind, dedupeKey)
        if (existing) return { ok: true, duplicate: true, id: existing.id, status: existing.status, job: rowToJob(existing) }
      }
      const id = 'job_' + ulid(now)
      db.prepare(
        `INSERT INTO job_queue(
          id, kind, dedupe_key, payload_json, status, attempts, max_attempts, priority, run_at, repeat_ms,
          created_at, updated_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, kind, dedupeKey, payloadJson, 'pending', 0, maxAttempts, priority, runAt, repeatMs, at, at)
      const row = db.prepare('SELECT * FROM job_queue WHERE id = ?').get(id)
      return { ok: true, duplicate: false, id, status: 'pending', job: rowToJob(row) }
    })
  } catch (error) {
    // 并发入队撞唯一索引：返回已有任务
    if (dedupeKey) {
      try {
        const existing = db.prepare("SELECT * FROM job_queue WHERE kind = ? AND dedupe_key = ? AND status IN ('pending','running') LIMIT 1").get(kind, dedupeKey)
        if (existing) return { ok: true, duplicate: true, id: existing.id, status: existing.status, job: rowToJob(existing) }
      } catch {
        /* ignore */
      }
    }
    return { ok: false, reason: `enqueue_failed:${errText(error)}` }
  }
}

/** 回收过期租约（进程崩溃/任务超时后由下一次调度调用） */
export function recoverExpiredJobs(db, { nowMs = Date.now(), backoffBaseMs = JOB_DEFAULTS.backoffBaseMs } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const at = nowIso(now)
  let recovered = 0
  let failed = 0
  const rows = db.prepare("SELECT * FROM job_queue WHERE status = 'running' AND lease_until IS NOT NULL AND lease_until <= ?").all(now)
  if (!rows.length) return { recovered: 0, failed: 0 }
  withTx(db, () => {
    for (const row of rows) {
      const attempts = Number(row.attempts ?? 0)
      const repeat = Number(row.repeat_ms ?? 0)
      if (repeat > 0) {
        db.prepare(
          "UPDATE job_queue SET status = 'pending', run_at = ?, attempts = 0, locked_by = NULL, locked_at = NULL, lease_until = NULL, last_error = ?, updated_at = ? WHERE id = ? AND status = 'running'",
        ).run(now + repeat, 'lease_expired', at, row.id)
        recovered += 1
      } else if (attempts >= Number(row.max_attempts ?? 3)) {
        db.prepare(
          "UPDATE job_queue SET status = 'failed', locked_by = NULL, locked_at = NULL, lease_until = NULL, last_error = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'",
        ).run('lease_expired', at, at, row.id)
        failed += 1
      } else {
        db.prepare(
          "UPDATE job_queue SET status = 'pending', run_at = ?, locked_by = NULL, locked_at = NULL, lease_until = NULL, last_error = ?, updated_at = ? WHERE id = ? AND status = 'running'",
        ).run(now + backoffMs(attempts, backoffBaseMs), 'lease_expired', at, row.id)
        recovered += 1
      }
    }
  })
  return { recovered, failed }
}

/** 认领到期任务（原子地把 pending → running，并递增 attempts） */
export function claimDueJobs(db, { nowMs = Date.now(), owner = 'local', limit = 1, leaseMs = JOB_DEFAULTS.leaseMs } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const max = clampInt(limit, 1, 100, 1)
  const lease = clampInt(leaseMs, 1000, 24 * 3600 * 1000, JOB_DEFAULTS.leaseMs)
  recoverExpiredJobs(db, { nowMs: now })
  const claimed = []
  withTx(db, () => {
    const rows = db.prepare(
      "SELECT * FROM job_queue WHERE status = 'pending' AND run_at <= ? ORDER BY priority DESC, run_at ASC, created_at ASC, id ASC LIMIT ?",
    ).all(now, max)
    const at = nowIso(now)
    for (const row of rows) {
      const r = db.prepare(
        "UPDATE job_queue SET status = 'running', attempts = attempts + 1, locked_by = ?, locked_at = ?, lease_until = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
      ).run(String(owner).slice(0, 80), now, now + lease, at, row.id)
      if (Number(r.changes ?? 0) !== 1) continue
      const next = db.prepare('SELECT * FROM job_queue WHERE id = ?').get(row.id)
      claimed.push(rowToJob(next, { includePayload: true }))
    }
  })
  return claimed
}

function capResult(result) {
  try {
    const raw = JSON.stringify(result ?? null)
    if (raw == null) return { json: null, truncated: false }
    if (Buffer.byteLength(raw) <= JOB_DEFAULTS.maxResultBytes) return { json: raw, truncated: false }
    return { json: JSON.stringify({ truncated: true, preview: raw.slice(0, 500) }), truncated: true }
  } catch {
    return { json: JSON.stringify({ unserializable: true }), truncated: true }
  }
}

/** 标记任务成功；周期任务回到 pending 等待下一周期 */
export function completeJob(db, { id, owner = 'local', result = null, nowMs = Date.now() } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const at = nowIso(now)
  const row = db.prepare('SELECT * FROM job_queue WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, reason: 'not_found' }
  if (row.status !== 'running' || (row.locked_by && row.locked_by !== String(owner).slice(0, 80))) return { ok: false, reason: 'not_owner' }
  const capped = capResult(result)
  const repeat = Number(row.repeat_ms ?? 0)
  if (repeat > 0) {
    db.prepare(
      "UPDATE job_queue SET status = 'pending', attempts = 0, run_at = ?, result_json = ?, last_error = NULL, locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ?, finished_at = NULL WHERE id = ?",
    ).run(now + repeat, capped.json, at, row.id)
    return { ok: true, status: 'pending', nextRunAt: now + repeat }
  }
  db.prepare(
    "UPDATE job_queue SET status = 'succeeded', result_json = ?, last_error = NULL, locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ?, finished_at = ? WHERE id = ?",
  ).run(capped.json, at, at, row.id)
  return { ok: true, status: 'succeeded' }
}

/** 标记任务失败：一次性任务退避重试/最终 failed；周期任务等下一周期 */
export function failJob(db, { id, owner = 'local', error = 'error', retryable = true, nowMs = Date.now(), backoffBaseMs = JOB_DEFAULTS.backoffBaseMs } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const at = nowIso(now)
  const row = db.prepare('SELECT * FROM job_queue WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, reason: 'not_found' }
  if (row.status !== 'running' || (row.locked_by && row.locked_by !== String(owner).slice(0, 80))) return { ok: false, reason: 'not_owner' }
  const msg = errText(error)
  const repeat = Number(row.repeat_ms ?? 0)
  const attempts = Number(row.attempts ?? 0)
  const maxAttempts = Number(row.max_attempts ?? JOB_DEFAULTS.maxAttempts)
  if (repeat > 0) {
    db.prepare(
      "UPDATE job_queue SET status = 'pending', attempts = 0, run_at = ?, last_error = ?, locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
    ).run(now + repeat, msg, at, row.id)
    return { ok: true, status: 'pending', nextRunAt: now + repeat, error: msg }
  }
  if (retryable && attempts < maxAttempts) {
    const next = now + backoffMs(attempts, backoffBaseMs)
    db.prepare(
      "UPDATE job_queue SET status = 'pending', run_at = ?, last_error = ?, locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
    ).run(next, msg, at, row.id)
    return { ok: true, status: 'pending', nextRunAt: next, error: msg }
  }
  db.prepare(
    "UPDATE job_queue SET status = 'failed', last_error = ?, locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ?, finished_at = ? WHERE id = ?",
  ).run(msg, at, at, row.id)
  return { ok: true, status: 'failed', error: msg }
}

export function cancelJob(db, { id, nowMs = Date.now() } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const row = db.prepare('SELECT * FROM job_queue WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, reason: 'not_found' }
  if (!['pending', 'running'].includes(row.status)) return { ok: false, reason: `cannot_cancel_${row.status}` }
  db.prepare(
    "UPDATE job_queue SET status = 'cancelled', locked_by = NULL, locked_at = NULL, lease_until = NULL, updated_at = ?, finished_at = ? WHERE id = ?",
  ).run(nowIso(now), nowIso(now), row.id)
  return { ok: true, status: 'cancelled' }
}

export function listJobs(db, { status = null, kind = null, limit = 50, includePayload = false } = {}) {
  ensureJobTable(db)
  const n = clampInt(limit, 1, 200, 50)
  const where = []
  const args = []
  if (status) { where.push('status = ?'); args.push(String(status)) }
  if (kind) { where.push('kind = ?'); args.push(String(kind)) }
  const sql = `SELECT * FROM job_queue${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC, id DESC LIMIT ?`
  args.push(n)
  return db.prepare(sql).all(...args).map((r) => rowToJob(r, { includePayload }))
}

export function jobStats(db, { nowMs = Date.now() } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const counts = { pending: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 }
  for (const r of db.prepare('SELECT status, COUNT(*) AS c FROM job_queue GROUP BY status').all()) {
    if (r.status in counts) counts[r.status] = Number(r.c ?? 0)
  }
  const due = Number(db.prepare("SELECT COUNT(*) AS c FROM job_queue WHERE status = 'pending' AND run_at <= ?").get(now)?.c ?? 0)
  const leaseExpired = Number(db.prepare("SELECT COUNT(*) AS c FROM job_queue WHERE status = 'running' AND lease_until IS NOT NULL AND lease_until <= ?").get(now)?.c ?? 0)
  const kinds = db.prepare('SELECT kind, status, COUNT(*) AS c FROM job_queue GROUP BY kind, status ORDER BY kind, status').all()
    .map((r) => ({ kind: r.kind, status: r.status, count: Number(r.c ?? 0) }))
  const oldestPending = db.prepare("SELECT MIN(run_at) AS t FROM job_queue WHERE status = 'pending'").get()?.t ?? null
  const recentFailures = db.prepare("SELECT id, kind, attempts, last_error, updated_at FROM job_queue WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 5").all()
    .map((r) => ({ id: r.id, kind: r.kind, attempts: Number(r.attempts), error: r.last_error, at: r.updated_at }))
  return {
    at: nowIso(now),
    counts,
    due,
    leaseExpired,
    oldestPendingAt: oldestPending == null ? null : Number(oldestPending),
    kinds,
    recentFailures,
  }
}

/** 清理终态任务：删除超过保留期的 succeeded/failed/cancelled，并限制终态总量。 */
export function pruneJobs(db, { nowMs = Date.now(), finishedMs = 7 * 24 * 3600 * 1000, maxFinished = 1000 } = {}) {
  ensureJobTable(db)
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now()
  const cutoff = nowIso(now - Math.max(0, Number(finishedMs) || 0))
  let deleted = 0
  withTx(db, () => {
    const old = db.prepare(
      "DELETE FROM job_queue WHERE status IN ('succeeded','failed','cancelled') AND COALESCE(NULLIF(finished_at,''), updated_at) < ?",
    ).run(cutoff)
    deleted += Number(old.changes ?? 0)
    const cap = Math.max(0, Math.round(Number(maxFinished) || 0))
    const finished = Number(db.prepare("SELECT COUNT(*) AS c FROM job_queue WHERE status IN ('succeeded','failed','cancelled')").get()?.c ?? 0)
    if (finished > cap) {
      const extra = db.prepare(
        "DELETE FROM job_queue WHERE id IN (SELECT id FROM job_queue WHERE status IN ('succeeded','failed','cancelled') ORDER BY COALESCE(finished_at, updated_at) DESC, id DESC LIMIT -1 OFFSET ?)",
      ).run(cap)
      deleted += Number(extra.changes ?? 0)
    }
  })
  return { ok: true, deleted }
}

/**
 * 创建运行器：注册 handler，轮询/手动 runDue。
 */
export function createJobRunner({ db, owner = 'mind', now = () => Date.now(), metrics = null, leaseMs = JOB_DEFAULTS.leaseMs, pollMs = JOB_DEFAULTS.pollMs, backoffBaseMs = JOB_DEFAULTS.backoffBaseMs } = {}) {
  ensureJobTable(db)
  const handlers = new Map()
  let timerEntry = null
  const ownerId = String(owner).slice(0, 80) || 'mind'

  function register(kind, fn, opts = {}) {
    if (typeof fn !== 'function') throw new TypeError('register: handler 必须是函数')
    handlers.set(String(kind), {
      fn,
      timeoutMs: clampInt(opts.timeoutMs, 100, 10 * 60 * 1000, JOB_DEFAULTS.timeoutMs),
    })
    return () => handlers.delete(String(kind))
  }

  function enqueue(args = {}) {
    const clock = Number.isFinite(args.nowMs) ? Number(args.nowMs) : Number(now()) || Date.now()
    const r = enqueueJob(db, { ...args, nowMs: clock })
    if (metrics) metrics.inc('jobs.enqueue', 1, { kind: String(args.kind ?? 'unknown'), result: r.ok ? (r.duplicate ? 'duplicate' : 'new') : 'error' })
    return r
  }

  async function executeOne(job, opts = {}) {
    const handler = handlers.get(job.kind)
    const clockNow = () => (Number.isFinite(opts.nowMs) ? opts.nowMs : Number(now()) || Date.now())
    if (!handler) {
      const r = failJob(db, { id: job.id, owner: ownerId, error: 'unknown_job_kind', retryable: false, nowMs: clockNow(), backoffBaseMs })
      if (metrics) metrics.inc('jobs.run', 1, { kind: job.kind, result: 'unknown_kind' })
      return { id: job.id, kind: job.kind, status: r.status, error: 'unknown_job_kind' }
    }
    const timeoutMs = Number.isFinite(opts.timeoutMs) ? Number(opts.timeoutMs) : handler.timeoutMs
    const startedAt = Number(now()) || Date.now()
    let result
    try {
      const promise = Promise.resolve().then(() => handler.fn(job.payload ?? {}, { id: job.id, kind: job.kind, attempts: job.attempts, owner: ownerId }))
      result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('job_timeout')), timeoutMs)
        timer.unref?.()
        promise.then((v) => { clearTimeout(timer); resolve(v) }, (e) => { clearTimeout(timer); reject(e) })
      })
      const done = completeJob(db, { id: job.id, owner: ownerId, result, nowMs: clockNow() })
      if (metrics) {
        metrics.inc('jobs.run', 1, { kind: job.kind, result: 'ok' })
        metrics.observe('jobs.duration_ms', Math.max(0, (Number(now()) || Date.now()) - startedAt), { kind: job.kind })
      }
      return { id: job.id, kind: job.kind, status: done.status, nextRunAt: done.nextRunAt ?? null }
    } catch (error) {
      const failed = failJob(db, { id: job.id, owner: ownerId, error, retryable: true, nowMs: clockNow(), backoffBaseMs })
      if (metrics) metrics.inc('jobs.run', 1, { kind: job.kind, result: 'error' })
      return { id: job.id, kind: job.kind, status: failed.status, nextRunAt: failed.nextRunAt ?? null, error: errText(error) }
    }
  }

  async function runDue(opts = {}) {
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Number(now()) || Date.now()
    const max = clampInt(opts.limit, 1, 100, 1)
    const jobs = claimDueJobs(db, { nowMs, owner: ownerId, limit: max, leaseMs: opts.leaseMs ?? leaseMs })
    const results = []
    for (const job of jobs) results.push(await executeOne(job, opts))
    return { ok: true, ran: results.length, results }
  }

  const api = {
    owner: ownerId,
    register,
    enqueue,
    unregister(kind) { return handlers.delete(String(kind)) },
    runDue,
    async schedule(args = {}) {
      return enqueue(args)
    },
    list(opts = {}) { return listJobs(db, opts) },
    stats() { return jobStats(db, { nowMs: Number(now()) || Date.now() }) },
    cancel(id) { return cancelJob(db, { id, nowMs: Number(now()) || Date.now() }) },
    recoverExpired(opts = {}) { return recoverExpiredJobs(db, { nowMs: Number(now()) || Date.now(), ...opts }) },
    prune(opts = {}) { return pruneJobs(db, { nowMs: Number(now()) || Date.now(), ...opts }) },
    start({ intervalMs = pollMs, timers = null, immediate = false } = {}) {
      if (timerEntry) return { ok: true, already: true, intervalMs: timerEntry.intervalMs }
      try { pruneJobs(db, { nowMs: Number(now()) || Date.now() }) } catch { /* 清理失败不阻断启动 */ }
      timerEntry = startObservedInterval({
        name: `jobs:${ownerId}`,
        intervalMs,
        now,
        timers,
        immediate,
        run: async () => {
          const r = await runDue({ limit: 10 })
          return r
        },
        onError: (error) => { if (metrics) metrics.inc('jobs.timer.error', 1, { owner: ownerId }) },
      })
      return { ok: true, intervalMs: timerEntry.intervalMs }
    },
    stop() {
      if (!timerEntry) return { ok: true, alreadyStopped: true }
      const r = timerEntry.stop()
      timerEntry = null
      return r
    },
    get running() { return Boolean(timerEntry) && !timerEntry.status.stopped },
    snapshot() {
      return {
        owner: ownerId,
        running: api.running,
        intervalMs: timerEntry?.intervalMs ?? pollMs,
        timer: timerEntry?.snapshot() ?? null,
        stats: api.stats(),
        handlers: [...handlers.keys()].sort(),
      }
    },
  }
  return api
}

export const __internals = { backoffMs, rowToJob, capResult }
