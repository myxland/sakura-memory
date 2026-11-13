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
  const at = options.at ?? new Date(0).toISOString()

  const existing = getRow(db, key)
  if (existing) {
    const outcome = TERMINAL.includes(existing.status) ? 'duplicate' : 'in_progress'
    return { outcome, row: existing }
  }
  try {
    db.prepare(
      `INSERT INTO operation_keys (scope_type, scope_id, operation_id, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?)`,
    ).run(key.scopeType, key.scopeId, key.operationId, 'pending', at, at)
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
  const at = options.at ?? new Date(0).toISOString()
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

  db.prepare(
    `UPDATE operation_keys SET status=?, result_ref=?, error_code=?, updated_at=?
      WHERE scope_type=? AND scope_id=? AND operation_id=? AND status='pending'`,
  ).run(status, resultRef, errorCode, at, key.scopeType, key.scopeId, key.operationId)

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

export default Object.freeze({ beginOperation, completeOperation, pendingWithResultNeedsReview, inspect, STATUSES, TERMINAL, GLOBAL_SCOPE })
