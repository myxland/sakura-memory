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
    const entry = audit.append(tx, {
      action: opts.action ?? `mc:${opts.operationId}`, payload: opts.payload ?? '', at: opts.at ?? new Date().toISOString(),
      // F-07：把审计目标与操作者透传给审计层
      targetType: opts.targetType ?? null, targetId: opts.targetId ?? null, actor: opts.actor ?? null,
    })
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
    olderThanMs = null, windowMs = null, now = () => Date.now(), hasBusinessResult = () => false,
    audit = null, limit = 100, at = undefined, budgetMs = 3000,
  } = options
  // N5：显式传 windowMs 时以它为准（此前 windowMs 被静默忽略）
  const windowValue = windowMs !== null && windowMs !== undefined ? windowMs : (olderThanMs ?? 30000)
  if (typeof windowValue !== 'number' || !Number.isFinite(windowValue) || windowValue < 0) {
    throw new IdempotencyError('E_IDEMPOTENCY_WINDOW', `窗口必须是有限非负数，收到 ${String(windowValue)}`)
  }
  // N4：limit 必须为正整数（此前 0/NaN/-5 静默空转、负数丢掉最新行）
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {
    throw new IdempotencyError('E_IDEMPOTENCY_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)
  }
  // 复核缺陷 7：budgetMs 必须是有限正数（NaN/Infinity 会让重试永不超时）
  if (typeof budgetMs !== 'number' || !Number.isFinite(budgetMs) || budgetMs <= 0) {
    throw new IdempotencyError('E_IDEMPOTENCY_BUDGET', `budgetMs 必须是有限正数，收到 ${String(budgetMs)}`)
  }
  if (db && (db.isTransaction === true || typeof db.prepare !== 'function')) {
    throw new IdempotencyError('E_IDEMPOTENCY_IN_TX', '不得在已开启的事务内调用 recoverPending')
  }

  const cutoff = now() - windowValue
  const rows = q(db).all(
    `SELECT scope_type, scope_id, operation_id, updated_at FROM operation_keys WHERE status = 'pending'`,
  )
  // D5：按解析后的数值排序（TEXT 排序在混用时区偏移时会让"最旧优先"失效）
  const parsedAll = rows.map((r) => ({ r, ts: Date.parse(r.updated_at) }))
  const parsed = parsedAll.filter((x) => Number.isFinite(x.ts)).sort((a, b) => a.ts - b.ts)
  const due = parsed.filter((x) => x.ts < cutoff).map((x) => x.r)   // 严格 <
  const batch = due.slice(0, limit)
  // N-B：不可解析的时间戳不得静默跳过 —— 记入 failures 并打标记，使 listNeedsReview 可查
  const badTimestamps = parsedAll.filter((x) => !Number.isFinite(x.ts)).map((x) => x.r)
  for (const r of badTimestamps) {
    try {
      q(db).run(
        `UPDATE operation_keys SET error_code = ? WHERE scope_type=? AND scope_id=? AND operation_id=? AND status='pending'`,
        'E_IDEMPOTENCY_TIMESTAMP_INVALID', r.scope_type, r.scope_id, r.operation_id,
      )
    } catch { /* 标记失败不得掩盖原始问题 */ }
  }

  const markedFailed = []
  const needsReview = []
  const failures = badTimestamps.map((r) => ({
    scopeType: r.scope_type, scopeId: r.scope_id, operationId: r.operation_id,
    code: 'E_IDEMPOTENCY_TIMESTAMP_INVALID', message: `updated_at 不可解析：${String(r.updated_at)}`,
  }))
  for (const r of batch) {
    const key = { scopeType: r.scope_type, scopeId: r.scope_id, operationId: r.operation_id }
    // 契约 §3.2：计时起点是**每行首次发起事务时**，T 只约束重试阶段。
    // 因此不得把前一行（或回调本身）的耗时从本行额度里扣除——每行拿完整预算。
    const remaining = budgetMs
    try {
      // 裁决：非布尔返回必须显式报错，不得按"无业务结果"处理
      const probe = hasBusinessResult(key)
      if (typeof probe !== 'boolean') {
        throw new IdempotencyError('E_IDEMPOTENCY_RESULT_NOT_BOOLEAN',
          `hasBusinessResult 必须返回布尔，收到 ${typeof probe}（${String(probe)}）`)
      }
      const hasResult = probe === true
      if (hasResult && (!audit || typeof audit.append !== 'function')) {
        throw new IdempotencyError('E_IDEMPOTENCY_AUDIT_REQUIRED',
          `operation ${r.operation_id} 有业务结果但没有传 audit，拒绝静默标记失败`)
      }
      const errorCode = hasResult ? 'atomicity_violation' : 'crash_recovery'
      // 裁决 N7：两种情形都要写审计，事件名按裁决固定
      const action = hasResult ? 'mc:integrity_violation' : 'mc:crash_recovery'
      withTx(db, (tx) => {
        completeOperation(tx, { ...key, status: 'failed', errorCode, at })
        if (audit && typeof audit.append === 'function') {
          audit.append(tx, { action, payload: `operation=${r.operation_id};error_code=${errorCode}`, at: at ?? new Date().toISOString() })
        }
      }, { budgetMs: remaining })
      markedFailed.push({ scopeType: key.scopeType, scopeId: key.scopeId, operationId: r.operation_id })
      if (hasResult) needsReview.push({ scopeType: key.scopeType, scopeId: key.scopeId, operationId: r.operation_id })
    } catch (e) {
      const code = e && e.code
      // 行级失败（含"有业务结果但缺 audit"）只影响本行，逐行隔离；其余一律上抛（N2）
      const rowLevel = code === 'E_IDEMPOTENCY_NOT_FOUND' || code === 'E_IDEMPOTENCY_TERMINAL'
        || code === 'E_IDEMPOTENCY_AUDIT_REQUIRED'
      if (!rowLevel) {
        // N-C：致命错误之前，把**已完成**的进度挂到异常上。
        // 冻结对象/只读对象/Proxy set 陷阱都可能让赋值抛错，绝不能因此取代原始错误。
        try {
          if (e && typeof e === 'object') {
            e.partial = {
              resumed: markedFailed.length,
              markedFailed: markedFailed.length,
              needsReview: needsReview.slice(),
              failures: failures.slice(),
              completed: markedFailed.slice(),
            }
          }
        } catch { /* 挂不上 partial 也要抛出原始错误 */ }
        throw e
      }
      // N3：行级失败保留 message，便于定位；②-b：带上 scope
      failures.push({ scopeType: key.scopeType, scopeId: key.scopeId, operationId: r.operation_id, code, message: String(e && e.message).slice(0, 200) })
      // 复核缺陷 3：缺审计而卡住的行必须可被 listNeedsReview 查回，否则人工核查无从下手
      if (code === 'E_IDEMPOTENCY_AUDIT_REQUIRED') {
        try {
          // 同时推进 updated_at（用注入的 now，保证时间源可控）：否则该行永远最旧、占住 limit 前排
          q(db).run(
            `UPDATE operation_keys SET error_code = ?, updated_at = ? WHERE scope_type=? AND scope_id=? AND operation_id=? AND status='pending'`,
            'E_IDEMPOTENCY_AUDIT_REQUIRED', new Date(now()).toISOString(), key.scopeType, key.scopeId, key.operationId,
          )
        } catch { /* 标记失败不得掩盖原始失败 */ }
      }
    }
  }

  // D1：完成后再从库里取真实 pending 数，避免扫描期间删行/改终态导致谎报
  const stillPending = q(db).get(`SELECT COUNT(*) AS n FROM operation_keys WHERE status = 'pending'`)?.n ?? 0
  return {
    resumed: markedFailed.length,
    markedFailed: markedFailed.length,
    stillPending,
    needsReview,
    failures,
  }
}

/** ②-b：人工核查的可查询依据（落库在 operation_keys.error_code）
 *  返回两类：已判 atomicity_violation 的终态行，以及因缺审计而卡住待核查的 pending 行。
 *  排序按解析后的数值时间（不再用 TEXT 序）；limit 严格校验。 */
export function listNeedsReview(db, options = {}) {
  const { limit = 100 } = options
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {
    throw new IdempotencyError('E_IDEMPOTENCY_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)
  }
  const rows = q(db).all(
    `SELECT scope_type, scope_id, operation_id, error_code, updated_at FROM operation_keys
      WHERE (status = 'failed' AND error_code = 'atomicity_violation')
         OR (status = 'pending' AND error_code IN ('E_IDEMPOTENCY_AUDIT_REQUIRED', 'E_IDEMPOTENCY_TIMESTAMP_INVALID'))`,
  )
  return rows
    .map((r) => ({ scopeType: r.scope_type, scopeId: r.scope_id, operationId: r.operation_id, errorCode: r.error_code, updatedAt: r.updated_at, ts: Date.parse(r.updated_at) }))
    .sort((a, b) => (Number.isFinite(a.ts) ? a.ts : Infinity) - (Number.isFinite(b.ts) ? b.ts : Infinity))
    .slice(0, limit)
    .map(({ ts, ...rest }) => rest)
}

export default Object.freeze({ beginOperation, completeOperation, runIdempotent, recoverPending, listNeedsReview, pendingWithResultNeedsReview, inspect, IdempotencyError, STATUSES, TERMINAL, GLOBAL_SCOPE })
