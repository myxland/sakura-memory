/**
 * Mind Core 1A · DAL（S3）
 *
 * 已裁定契约：
 * - `busy_timeout = 0`，忙等预算 3000ms，从**首次事务尝试**开始计时；到截止后不再发起新重试
 * - 实际耗时必须记录；调度/IO/GC 导致的总耗时超预算**不**判实现违约
 * - 事务令牌在提交或回滚后**永久失效**
 * - 可观测的 DAL 操作失败会**毒化**当前事务；即使业务回调吞掉异常也**不得提交**
 * - async 回调在**开始事务前**拒绝；同步返回 thenable 时回滚并拒绝
 * - 异步续体使用已失效令牌写入必须失败
 */
import { DatabaseSync } from 'node:sqlite'

export const BUSY_TIMEOUT_MS = 0
export const BUSY_BUDGET_MS = 3000

export class DalError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'DalError'
    this.code = code
    Object.assign(this, extra)
  }
}

/** 打开连接：自持、显式设置 busy_timeout，可选执行 schema */
export function openDatabase(path = ':memory:', { schemaSql = null } = {}) {
  const db = new DatabaseSync(path)
  if (schemaSql) db.exec(schemaSql)
  // 必须在 schema 之后设置：schema.sql 自带 PRAGMA busy_timeout=5000，会覆盖先设的值
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
  return db
}

const isBusy = (err) => /SQLITE_BUSY|database is locked/i.test(String(err && err.message))

/** D-4：回滚失败后连接可能仍停在事务里，标记为不可用，拒绝后续复用 */
const UNUSABLE = new WeakSet()

export function isUnusable(db) {
  return UNUSABLE.has(db)
}

/** 同步退避（不引入依赖）：Atomics.wait 在共享内存上阻塞当前线程 ms 毫秒 */
function sleepSync(ms) {
  if (!(ms > 0)) return
  try {
    const sab = new SharedArrayBuffer(4)
    Atomics.wait(new Int32Array(sab), 0, 0, Math.min(ms, 1000))
  } catch {
    // 环境不支持时退化为空转
    const end = Date.now() + ms
    while (Date.now() < end) { /* spin */ }
  }
}

/**
 * 同步事务。返回 fn 的返回值；任何失败都会回滚。
 * @param {object} db
 * @param {(tx: {run:Function,get:Function,all:Function}) => any} fn
 */
export function withTx(db, fn, options = {}) {
  const { budgetMs = BUSY_BUDGET_MS, now = () => Date.now(), onRetry = null, backoff = true, maxAttempts = 20000 } = options

  if (typeof fn !== 'function') throw new DalError('E_TX_NOT_FUNCTION', 'withTx 需要同步回调')
  if (UNUSABLE.has(db)) {
    throw new DalError('E_CONNECTION_UNUSABLE', '该连接此前回滚失败，已被标记为不可用；请重建连接')
  }
  if (fn.constructor && fn.constructor.name === 'AsyncFunction') {
    throw new DalError('E_TX_ASYNC_NOT_ALLOWED', 'async 回调不允许：事务必须在开始前拒绝')
  }

  // ── 忙等预算：从首次尝试起算，截止后不再重试 ──
  const startedAt = now()
  let attempts = 0
  for (;;) {
    attempts += 1
    // 嵌套调用：连接上已有事务时**不替调用方回滚**，直接以明确错误拒绝（外层事务保持原状）
    if (db && db.isTransaction === true) {
      throw new DalError('E_TX_NESTED', '检测到嵌套事务：该连接已有未结束的事务，拒绝再次开启（外层事务保持原状）', { attempts })
    }
    try {
      db.exec('BEGIN IMMEDIATE')
      break
    } catch (e) {
      const elapsedMs = now() - startedAt
      if (/within a transaction/i.test(String(e.message))) {
        throw new DalError('E_TX_NESTED', '检测到嵌套事务：该连接已有未结束的事务，拒绝再次开启（外层事务保持原状）', { cause: e, attempts })
      }
      if (!isBusy(e)) {
        // D-8：非 BUSY 的 BEGIN 失败不得报成"取不到写锁"（掩盖参数类型错等）
        throw new DalError('E_TX_BEGIN_FAILED', `BEGIN 失败：${String(e.message)}`, { cause: e, attempts })
      }
      if (elapsedMs >= budgetMs) {
        throw new DalError('E_TX_BUSY_BUDGET',
          `无法在预算内取得写锁：${String(e.message)}（attempts=${attempts}, elapsedMs=${Math.round(elapsedMs)}）`,
          { attempts, elapsedMs })
      }
      // D-4：调用方注入的 now 可能永不前进（冻结时钟），此时时间预算失效，必须有尝试次数上限兜底
      if (attempts >= maxAttempts) {
        throw new DalError('E_TX_BUSY_BUDGET',
          `无法在预算内取得写锁：${String(e.message)}（attempts=${attempts} 达上限，elapsedMs=${Math.round(elapsedMs)}）`,
          { attempts, elapsedMs })
      }
      if (typeof onRetry === 'function') onRetry({ attempts, elapsedMs })
      // 契约 §3.2「3000ms（含退避）」：有界指数退避 1/2/4/8ms，且不得越过剩余预算
      if (backoff) {
        const remain = budgetMs - elapsedMs
        const delay = Math.min(8, 1 << Math.min(3, attempts - 1), Math.max(0, remain))
        if (delay > 0) sleepSync(delay)
      }
    }
  }

  const token = { closed: false, poisoned: false, cause: null }
  const assertUsable = () => {
    if (token.closed) throw new DalError('E_TX_CLOSED', '事务令牌已失效')
    if (token.poisoned) throw new DalError('E_TX_POISONED', '事务已被毒化', { cause: token.cause })
  }
  const poison = (e) => { token.poisoned = true; token.cause = e }

  const tx = {
    run(sql, ...params) {
      assertUsable()
      try { return db.prepare(sql).run(...params) } catch (e) { poison(e); throw e }
    },
    get(sql, ...params) {
      assertUsable()
      try { return db.prepare(sql).get(...params) } catch (e) { poison(e); throw e }
    },
    all(sql, ...params) {
      assertUsable()
      try { return db.prepare(sql).all(...params) } catch (e) { poison(e); throw e }
    },
  }

  const finish = (action) => {
    try { db.exec(action) } catch (e) { return e } finally { token.closed = true }
    return null
  }
  // 回滚失败不得静默：必须让调用方知道事务可能仍未结束
  const rollback = () => {
    try { db.exec('ROLLBACK'); return null } catch (e) { return e }
  }
  const rollbackOrThrow = (originalCode, originalCause) => {
    const rb = rollback()
    token.closed = true
    if (rb) {
      // SQLite 自行回滚后再 ROLLBACK 会报 "no transaction is active"：这不是真失败，连接仍可用
      const benign = /no transaction is active/i.test(String(rb.message))
      if (benign) return
      UNUSABLE.add(db)
      throw new DalError('E_TX_ROLLBACK_FAILED',
        `回滚失败，事务可能仍打开，连接已标记不可用：${String(rb.message)}（原始错误：${String(originalCause && originalCause.message ? originalCause.message : originalCause)}）`,
        { cause: rb, original: originalCause, connectionUnusable: true })
    }
  }

  let result
  try {
    result = fn(tx)
  } catch (e) {
    rollbackOrThrow('WORK_FAILED', e)
    throw e
  }

  // thenable 检查本身可能抛（getter）：也必须回滚并关闭令牌
  let isThenable = false
  try {
    isThenable = !!result && typeof result.then === 'function'
  } catch (e) {
    rollbackOrThrow('THENABLE_GETTER', e)
    throw new DalError('E_TX_THENABLE_GETTER', '读取返回值的 then 属性时抛错：已回滚', { cause: e })
  }
  if (isThenable) {
    rollbackOrThrow('THENABLE', null)
    throw new DalError('E_TX_THENABLE', '回调返回 thenable：已回滚，拒绝提交')
  }
  if (token.poisoned) {
    rollbackOrThrow('POISONED', token.cause)
    throw new DalError('E_TX_POISONED', '事务中的 DAL 操作失败，已回滚（即使回调吞掉了异常）', { cause: token.cause })
  }

  // 提交失败同样必须回滚并关闭令牌（例如延迟触发的外键约束）。
  // 但 COMMIT 也可能因并发写者返回 BUSY：在剩余预算内退避重试，不能一律当作毒化。
  let commitErr = finish('COMMIT')
  let commitAttempts = 1
  while (commitErr && isBusy(commitErr) && now() - startedAt < budgetMs) {
    const remain = budgetMs - (now() - startedAt)
    if (remain <= 0) break
    sleepSync(Math.min(8, 1 << Math.min(3, commitAttempts - 1), remain))
    commitAttempts += 1
    commitErr = finish('COMMIT')
  }
  if (commitErr) {
    rollbackOrThrow('COMMIT_FAILED', commitErr)
    throw new DalError('E_TX_COMMIT', `COMMIT 失败：${String(commitErr.message)}`, { cause: commitErr })
  }
  return { value: result, attempts, elapsedMs: now() - startedAt }
}

export default Object.freeze({ openDatabase, withTx, DalError, BUSY_TIMEOUT_MS, BUSY_BUDGET_MS })
