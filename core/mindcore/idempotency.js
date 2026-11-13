/**
 * Mind Core 1A · 幂等（S4）
 *
 * 已裁定契约：
 * - 状态仅 `pending` / `succeeded` / `rejected` / `failed`
 * - 成功结果、业务数据与审计的**原子性**；终态**不可覆盖**
 * - `succeeded` 必须有非空 `result_ref`
 * - 回滚**不留虚假成功**（状态与业务同生共死）
 * - `pending` 与业务结果并存 → 进入**人工核查**
 */
import { withTx } from './dal.js'

export const STATUSES = Object.freeze(['pending', 'succeeded', 'rejected', 'failed'])
export const TERMINAL = Object.freeze(['succeeded', 'rejected', 'failed'])
export const GLOBAL_SCOPE = '__global__'

/**
 * 接受**裸连接**或 DAL 的受限事务对象 {run,get,all}（F-03：幂等必须能在事务内执行，
 * 才能与业务写入、审计追加同生共死）。
 */
const q = (h) => (h && typeof h.prepare === 'function'
  ? {
      get: (sql, ...args) => h.prepare(sql).get(...args),
      all: (sql, ...args) => h.prepare(sql).all(...args),
      run: (sql, ...args) => h.prepare(sql).run(...args),
    }
  : h)

export class IdempotencyError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'IdempotencyError'
    this.code = code
    Object.assign(this, extra)
  }
}

const scope = (o = {}) => ({
  scopeType: o.scopeType ?? 'global',
  scopeId: o.scopeId ?? GLOBAL_SCOPE,
  operationId: o.operationId,
})

function getRow(db, key) {
  return q(db).get(
    `SELECT scope_type, scope_id, operation_id, status, result_ref, error_code, created_at, updated_at
       FROM operation_keys WHERE scope_type=? AND scope_id=? AND operation_id=?`,
    key.scopeType, key.scopeId, key.operationId,
  ) ?? null
}

/**
 * 开始一次操作。
 * @returns {{outcome:'created'|'in_progress'|'duplicate', row:object}}
 *  - created      : 新建 pending
 *  - in_progress  : 已有 pending（并发或未完成）
 *  - duplicate    : 已有**终态**，调用方应返回缓存结果，不得重放业务
 */
export function beginOperation(db, options = {}) {
  const key = scope(options)
  if (!key.operationId) throw new IdempotencyError('E_IDEMPOTENCY_OPERATION_ID', 'operationId 必填')
  const at = options.at ?? new Date().toISOString()

  const existing = getRow(db, key)
  if (existing) {
    const outcome = TERMINAL.includes(existing.status) ? 'duplicate' : 'in_progress'
    return { outcome, row: existing }
  }
  try {
    q(db).run(
      `INSERT INTO operation_keys (scope_type, scope_id, operation_id, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?)`,
      key.scopeType, key.scopeId, key.operationId, 'pending', at, at,
    )
  } catch (e) {
    // 并发下的唯一约束冲突 → 读回既有行，不视为错误
    const row = getRow(db, key)
    if (!row) throw e
    return { outcome: TERMINAL.includes(row.status) ? 'duplicate' : 'in_progress', row }
  }
  return { outcome: 'created', row: getRow(db, key) }
}

/**
 * 结束一次操作。只能从 pending → 终态；终态不可覆盖。
 */
export function completeOperation(db, options = {}) {
  const key = scope(options)
  const status = options.status
  const at = options.at ?? new Date().toISOString()
  const resultRef = options.resultRef ?? null
  const errorCode = options.errorCode ?? null

  if (!TERMINAL.includes(status)) {
    throw new IdempotencyError('E_IDEMPOTENCY_STATUS', `status 必须是终态之一：${TERMINAL.join('/')}`)
  }
  if (status === 'succeeded' && (typeof resultRef !== 'string' || resultRef.length === 0)) {
    throw new IdempotencyError('E_IDEMPOTENCY_RESULT_REF', 'succeeded 必须带非空 result_ref')
  }

  const row = getRow(db, key)
  if (!row) throw new IdempotencyError('E_IDEMPOTENCY_NOT_FOUND', '没有对应的 pending 记录')
  if (TERMINAL.includes(row.status)) {
    throw new IdempotencyError('E_IDEMPOTENCY_TERMINAL', `终态不可覆盖（当前 ${row.status}）`, { current: row.status })
  }

  q(db).run(
    `UPDATE operation_keys SET status=?, result_ref=?, error_code=?, updated_at=?
      WHERE scope_type=? AND scope_id=? AND operation_id=? AND status='pending'`,
    status, resultRef, errorCode, at, key.scopeType, key.scopeId, key.operationId,
  )

  return getRow(db, key)
}

/**
 * pending 与业务结果并存 → 人工核查（不得自动改判为成功，也不得重放）。
 * @param {(key:object)=>boolean} hasBusinessResult
 */
export function pendingWithResultNeedsReview(db, options = {}, hasBusinessResult = () => false) {
  const key = scope(options)
  const row = getRow(db, key)
  if (!row) return { needsReview: false, reason: 'no_record' }
  if (row.status !== 'pending') return { needsReview: false, reason: 'terminal' }
  const hasResult = hasBusinessResult(key) === true
  return hasResult
    ? { needsReview: true, reason: 'pending_with_business_result', row }
    : { needsReview: false, reason: 'pending_only', row }
}

/** 只读快照，便于测试与人工核查 */
export function inspect(db, options = {}) {
  return getRow(db, scope(options))
}

/**
 * 两阶段幂等执行（F-03）：
 *   阶段 1：pending **独立提交**（自己的事务），崩溃后仍可见待恢复；
 *   阶段 2：业务写入 + 审计追加 + succeeded **同一事务**，任一失败整体回滚。
 * 审计失败必须中止（不得提交 succeeded）。
 * @param {object} db
 * @param {{operationId:string, scopeType?:string, scopeId?:string, at?:string, action?:string, payload?:string}} opts
 * @param {(tx:object) => any} work 业务写入（必须同步，使用传入的 tx）
 */
export function runIdempotent(db, opts = {}, work) {
  if (typeof work !== 'function') throw new IdempotencyError('E_IDEMPOTENCY_WORK', 'work 必须是同步函数')
  const audit = opts.audit
  if (!audit || typeof audit.append !== 'function') {
    throw new IdempotencyError('E_IDEMPOTENCY_AUDIT', 'runIdempotent 需要传入 audit 模块（审计与业务必须同事务）')
  }
  // D-2：已在外层事务内时，阶段 1 不可能独立提交 —— 明确拒绝，不要退化为 E_TX_BUSY_BUDGET
  if (db && (db.isTransaction === true || typeof db.prepare !== 'function')) {
    throw new IdempotencyError('E_IDEMPOTENCY_IN_TX', '不得在已开启的事务内调用 runIdempotent（阶段 1 必须独立提交）')
  }
  // 阶段 1：独立提交 pending
  const begun = beginOperation(db, opts)
  if (begun.outcome === 'duplicate') return { status: 'duplicate', row: begun.row }
  if (begun.outcome === 'in_progress') return { status: 'in_progress', row: begun.row }

  // 阶段 2：业务 + 审计 + succeeded 同事务
  const { value } = withTx(db, (tx) => {
    const result = work(tx)
    if (result && typeof result.then === 'function') {
      throw new IdempotencyError('E_IDEMPOTENCY_ASYNC_WORK', 'work 不得返回 thenable')
    }
    const entry = audit.append(tx, { action: opts.action ?? `mc:${opts.operationId}`, payload: opts.payload ?? '', at: opts.at ?? new Date().toISOString() })
    const row = completeOperation(tx, {
      scopeType: opts.scopeType, scopeId: opts.scopeId, operationId: opts.operationId,
      status: 'succeeded', resultRef: opts.resultRef ?? `audit:${entry.id}`, at: opts.at,
    })
    return { result, auditId: entry.id, row }
  })
  return { status: 'succeeded', ...value }
}

/**
 * D-3 · 崩溃恢复（T10 语义）：只处理**超过恢复窗口**的 pending，且必须先确认旧实例已退出
 * （由调用方保证——只在取得锁之后调用）。
 *   - 无业务结果 → failed(error_code='crash_recovery')
 *   - 有业务结果 → failed(error_code='atomicity_violation')，写完整性异常审计，进入人工核查
 * **不得**从审计反推成功。
 */
export function recoverPending(db, options = {}) {
  const {
    olderThanMs = 30000, windowMs = null, now = () => Date.now(), hasBusinessResult = () => false,
    audit = null, limit = 100, at = undefined,
  } = options
  const windowValue = olderThanMs ?? windowMs ?? 30000
  // D3：窗口必须是有限非负数（此前 -600000 会让刚建的 pending 立刻判 failed）
  if (typeof windowValue !== 'number' || !Number.isFinite(windowValue) || windowValue < 0) {
    throw new IdempotencyError('E_IDEMPOTENCY_WINDOW', `olderThanMs 必须是有限非负数，收到 ${String(windowValue)}`)
  }
  if (db && (db.isTransaction === true || typeof db.prepare !== 'function')) {
    throw new IdempotencyError('E_IDEMPOTENCY_IN_TX', '不得在已开启的事务内调用 recoverPending')
  }
  const cutoff = now() - windowValue
  const rows = q(db).all(
    `SELECT scope_type, scope_id, operation_id, updated_at FROM operation_keys WHERE status = 'pending'`,
  )
  // D5：按解析后的数值排序（TEXT 排序在混用时区偏移时会让"最旧优先"失效）
  const parsed = rows
    .map((r) => ({ r, ts: Date.parse(r.updated_at) }))
    .filter((x) => Number.isFinite(x.ts))
    .sort((a, b) => a.ts - b.ts)
  // 设计 v4 §R1：updated_at < now - olderThanMs（严格小于）
  const due = parsed.filter((x) => x.ts < cutoff).map((x) => x.r)
  const batch = due.slice(0, limit)

  const markedFailed = []
  const needsReview = []
  const failures = []
  // D4：逐行独立事务，单行失败不影响其余行（此前整批一个事务，一行冲突就全批回滚）
  for (const r of batch) {
    const key = { scopeType: r.scope_type, scopeId: r.scope_id, operationId: r.operation_id }
    try {
      const hasResult = hasBusinessResult(key) === true
      if (hasResult && (!audit || typeof audit.append !== 'function')) {
        // D2：有业务结果却没有审计通道 —— 不得静默丢掉人工核查信号
        throw new IdempotencyError('E_IDEMPOTENCY_AUDIT_REQUIRED',
          `operation ${r.operation_id} 有业务结果但没有传 audit，拒绝静默标记失败`)
      }
      const errorCode = hasResult ? 'atomicity_violation' : 'crash_recovery'
      withTx(db, (tx) => {
        completeOperation(tx, { ...key, status: 'failed', errorCode, at })
        if (hasResult) {
          audit.append(tx, { action: 'mc:integrity_violation', payload: `operation=${r.operation_id};error_code=atomicity_violation`, at: at ?? new Date().toISOString() })
        }
      })
      markedFailed.push(r.operation_id)
      if (hasResult) needsReview.push(r.operation_id)
    } catch (e) {
      failures.push({ operationId: r.operation_id, code: e.code ?? 'UNKNOWN' })
    }
  }

  const stillPending = rows.length - markedFailed.length
  return {
    resumed: markedFailed.length,          // 真正被处理（终结）的条数
    markedFailed: markedFailed.length,
    stillPending,                          // 未处理：未到期 / 不可解析 / 超出 limit / 单行失败
    needsReview,
    failures,
  }
}

export default Object.freeze({ beginOperation, completeOperation, runIdempotent, recoverPending, pendingWithResultNeedsReview, inspect, IdempotencyError, STATUSES, TERMINAL, GLOBAL_SCOPE })
