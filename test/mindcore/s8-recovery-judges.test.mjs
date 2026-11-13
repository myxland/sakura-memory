#!/usr/bin/env node
/**
 * S8：崩溃恢复的判别式判据（每条都对应一个"撤销修复后必须变红"的变异）
 * 目的：让 M-D1 / M-N2 / M-N4 / M-N5 / M-N6 / M-D5 / M-D3a 这类变异无法再存活。
 */
import fs from 'node:fs'
import { openDatabase, withTx } from '../../core/mindcore/dal.js'
import { beginOperation, recoverPending, listNeedsReview } from '../../core/mindcore/idempotency.js'
import * as audit from '../../core/mindcore/audit.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const mk = () => openDatabase(':memory:', { schemaSql: SCHEMA })
const T0 = Date.parse('2026-11-13T00:00:00Z')
const at = (ms) => new Date(T0 + ms).toISOString()

const cases = []
const T = (n, fn) => cases.push({ n, fn })

// ── D1：stillPending 必须等于库内实际 pending（并发删行/改终态/新增行） ──
T('D1 stillPending 与库内实际 pending 严格相等（删行）', () => {
  const db = mk()
  beginOperation(db, { operationId: 'a', at: at(0) })
  beginOperation(db, { operationId: 'b', at: at(1) })
  let seen = 0
  const r = recoverPending(db, {
    olderThanMs: 1, now: () => T0 + 10000, audit,
    hasBusinessResult: (k) => {
      seen += 1
      if (seen === 1) db.prepare('DELETE FROM operation_keys WHERE operation_id = ?').run('b')
      return false
    },
  })
  const actual = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  return { stillPending: r.stillPending, actual, ok: r.stillPending === actual }
})

T('D1 stillPending 与库内实际 pending 严格相等（新增行）', () => {
  const db = mk()
  beginOperation(db, { operationId: 'a', at: at(0) })
  let done = false
  const r = recoverPending(db, {
    olderThanMs: 1, now: () => T0 + 10000, audit,
    hasBusinessResult: () => {
      if (!done) { done = true; beginOperation(db, { operationId: 'late', at: at(5000) }) }
      return false
    },
  })
  const actual = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  return { stillPending: r.stillPending, actual, ok: r.stillPending === actual }
})

// ── N2：hasBusinessResult 的编程错误必须上抛，不得吞成 failures ──
T('N2 hasBusinessResult 抛 TypeError 必须上抛', () => {
  const db = mk()
  beginOperation(db, { operationId: 'x', at: at(0) })
  let thrown = null
  try {
    recoverPending(db, { olderThanMs: 1, now: () => T0 + 10000, audit, hasBusinessResult: () => { throw new TypeError('cb_boom') } })
  } catch (e) { thrown = { name: e.name, message: e.message } }
  return { thrown, ok: thrown !== null && thrown.message === 'cb_boom' }
})

// ── N4：limit 必须为正整数 ──
T('N4 limit 非法值必须报 E_IDEMPOTENCY_LIMIT', () => {
  const db = mk()
  beginOperation(db, { operationId: 'x', at: at(0) })
  const codes = [0, NaN, -5, 1.9, '2', Infinity].map((v) => {
    try { recoverPending(db, { olderThanMs: 1, limit: v, now: () => T0 + 10000, audit }); return 'ok' } catch (e) { return e.code }
  })
  return { codes, ok: codes.every((c) => c === 'E_IDEMPOTENCY_LIMIT') }
})

// ── N5：显式 windowMs 必须优先于 olderThanMs ──
T('N5 windowMs 显式给出时优先于 olderThanMs', () => {
  const db = mk()
  beginOperation(db, { operationId: 'p1', at: at(0) })
  beginOperation(db, { operationId: 'p2', at: at(0) })
  // 行龄 10s；olderThanMs=1h 不应恢复任何行，windowMs=10ms 应恢复两者 → 以 windowMs 为准时 markedFailed=2
  const r = recoverPending(db, { olderThanMs: 3600000, windowMs: 10, now: () => T0 + 10000, audit })
  return { markedFailed: r.markedFailed, ok: r.markedFailed === 2 }
})

// ── N6：BUSY 时必须被预算拦住并上抛（不是吞成 failures） ──
T('N6 BUSY 持续占用时预算生效并上抛 E_TX_BUSY_BUDGET', () => {
  const db = mk()
  for (let i = 0; i < 2; i += 1) beginOperation(db, { operationId: `r${i}`, at: at(0) })
  // 代理：BEGIN IMMEDIATE 一律抛 SQLITE_BUSY（模拟持续锁竞争）
  const busyDb = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') return (sql) => { if (String(sql).trim().toUpperCase().startsWith('BEGIN')) throw new Error('SQLITE_BUSY: database is locked'); return t.exec(sql) }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const started = Date.now()
  let thrown = null
  try { recoverPending(busyDb, { olderThanMs: 1, now: () => T0 + 10000, audit, budgetMs: 200 }) } catch (e) { thrown = e.code }
  const wall = Date.now() - started
  const pending = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  return { thrown, wallMs: wall, pending, ok: thrown === 'E_TX_BUSY_BUDGET' && pending === 2 }
})

// ── M-D5：按数值时间选最旧，而非文本序 ──
T('M-D5 limit=1 时必须按数值时间选最旧行（混用时区偏移）', () => {
  const db = mk()
  // 文本序：'2026-11-13T10:00:00+09:00' < '2026-11-13T09:00:00Z'（按字符串）；数值序则 09:00Z 更旧
  beginOperation(db, { operationId: 'offset', at: '2026-11-13T18:00:00+09:00' })  // = 09:00Z
  beginOperation(db, { operationId: 'z', at: '2026-11-13T10:00:00Z' })            // = 10:00Z
  recoverPending(db, { olderThanMs: 1, limit: 1, now: () => T0 + 86400000, audit })
  const rows = db.prepare('SELECT operation_id, status FROM operation_keys ORDER BY operation_id').all()
  const byId = Object.fromEntries(rows.map((x) => [x.operation_id, x.status]))
  return { picked: byId.offset === 'failed' ? 'offset' : (byId.z === 'failed' ? 'z' : 'none'), byId, ok: byId.offset === 'failed' && byId.z === 'pending' }
})

// ── M-D3a：审计写失败时，状态与审计必须同生共死（逐行事务） ──
T('M-D3a 审计追加失败时该行必须留在 pending（无审计不得标终态）', () => {
  const db = mk()
  beginOperation(db, { operationId: 't1', at: at(0) })
  const badAudit = { append() { throw new Error('audit down') } }
  let thrown = null
  try {
    recoverPending(db, { olderThanMs: 1, now: () => T0 + 10000, audit: badAudit, hasBusinessResult: () => true })
  } catch (e) { thrown = e.code ?? e.message }
  const row = db.prepare("SELECT status, error_code FROM operation_keys WHERE operation_id='t1'").get()
  const auditRows = db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n
  return { thrown, status: row.status, errorCode: row.error_code, auditRows,
    ok: row.status === 'pending' && row.error_code === null && auditRows === 0 }
})

// ── N6b：整批共享一份墙钟预算（3 行不得各得 300ms） ──
T('N6b BUSY 下 3 行整批耗时必须受单一预算约束（< 2×budget）', () => {
  const db = mk()
  for (let i = 0; i < 3; i += 1) beginOperation(db, { operationId: `w${i}`, at: at(0) })
  const busyDb = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') return (sql) => { if (String(sql).trim().toUpperCase().startsWith('BEGIN')) throw new Error('SQLITE_BUSY: database is locked'); return t.exec(sql) }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const started = Date.now()
  let thrown = null
  try { recoverPending(busyDb, { olderThanMs: 1, audit, budgetMs: 300 }) } catch (e) { thrown = e.code }
  const wallMs = Date.now() - started
  return { thrown, wallMs, ok: thrown === 'E_TX_BUSY_BUDGET' && wallMs < 600 }
})

// ── ②-a：审计缺失只影响该行，不得中断整批 ──
T('②-a 某行缺 audit 不得中断整批，其余行照常恢复', () => {
  const db = mk()
  for (const id of ['a', 'b', 'c']) beginOperation(db, { operationId: id, at: at(0) })
  const r = recoverPending(db, {
    olderThanMs: 1, now: () => T0 + 10000,
    // 只有 a 有业务结果但没有 audit
    hasBusinessResult: (k) => k.operationId === 'a',
  })
  const rows = db.prepare('SELECT operation_id, status, error_code FROM operation_keys ORDER BY operation_id').all()
  const byId = Object.fromEntries(rows.map((x) => [x.operation_id, x.status]))
  return { markedFailed: r.markedFailed, failures: r.failures.map((f) => f.operationId), byId,
    ok: byId.a === 'pending' && byId.b === 'failed' && byId.c === 'failed' && r.failures.length === 1 && r.failures[0].operationId === 'a' }
})

// ── ②-b：返回值必须带 scope，且人工核查可从库里查回 ──
T('②-b failures/needsReview 带 scope，且 listNeedsReview 能查回落库行', () => {
  const db = mk()
  beginOperation(db, { scopeType: 'project', scopeId: 'P1', operationId: 'same', at: at(0) })
  beginOperation(db, { scopeType: 'project', scopeId: 'P2', operationId: 'same', at: at(0) })
  let first = true
  const r = recoverPending(db, {
    olderThanMs: 1, now: () => T0 + 10000, audit,
    hasBusinessResult: (k) => {
      if (first) { first = false; db.prepare("DELETE FROM operation_keys WHERE scope_id='P2'").run() }
      return k.scopeId === 'P1'
    },
  })
  const [f] = r.failures
  const persisted = listNeedsReview(db)
  return { markedFailed: r.markedFailed, failureScope: f && `${f.scopeType}/${f.scopeId}/${f.operationId}`, failureCode: f?.code,
    needsReviewScopes: r.needsReview.map((n) => `${n.scopeType}/${n.scopeId}/${n.operationId}`),
    persisted: persisted.map((p) => `${p.scopeType}/${p.scopeId}/${p.operationId}`),
    ok: f !== undefined && f.scopeId === 'P2' && r.needsReview.length === 1 && r.needsReview[0].scopeId === 'P1'
      && persisted.length === 1 && persisted[0].scopeId === 'P1' && persisted[0].errorCode === 'atomicity_violation' }
})

// ── X1：listNeedsReview 必须只回人工核查项（crash_recovery 不得混入） ──
T('X1 listNeedsReview 只返回需人工核查的行：含 atomicity_violation 与缺审计 pending，排除 crash_recovery', () => {
  const db = mk()
  beginOperation(db, { operationId: 'crash', at: at(0) })
  beginOperation(db, { operationId: 'atomic', at: at(0) })
  // 第一批：crash 无业务结果 → crash_recovery；atomic 有业务结果 → atomicity_violation
  recoverPending(db, { olderThanMs: 1, now: () => T0 + 10000, audit, hasBusinessResult: (k) => k.operationId === 'atomic' })
  // 第二批：noaudit 有业务结果但不传 audit → 记 E_IDEMPOTENCY_AUDIT_REQUIRED 并留 pending
  beginOperation(db, { operationId: 'noaudit', at: at(0) })
  recoverPending(db, { olderThanMs: 1, now: () => T0 + 20000, hasBusinessResult: (k) => k.operationId === 'noaudit' })
  const rows = listNeedsReview(db).map((r) => `${r.operationId}:${r.errorCode}`).sort()
  return { rows, ok: rows.length === 2 && rows.includes('atomic:atomicity_violation') && rows.includes('noaudit:E_IDEMPOTENCY_AUDIT_REQUIRED') && !rows.some((r) => r.startsWith('crash:')) }
})

// ── J-3.2：慢回调不得侵蚀后续行的重试额度（契约 §3.2） —— 必须注入真实 BUSY ──
T('J-3.2 前一行回调很慢时，后一行遇锁竞争仍不得误报 E_TX_BUSY_BUDGET', () => {
  const db = mk()
  beginOperation(db, { operationId: 'slow', at: at(0) })
  beginOperation(db, { operationId: 'second', at: at(0) })
  let calls = 0
  let busyUntil = 0
  // 第一行回调烧 300ms，之后打开 80ms 的 BUSY 窗口，让第二行的 BEGIN 真的失败
  const slowDb = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') {
        return (sql) => {
          if (String(sql).trim().toUpperCase().startsWith('BEGIN') && Date.now() < busyUntil) {
            throw new Error('SQLITE_BUSY: database is locked')
          }
          return t.exec(sql)
        }
      }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const r = recoverPending(slowDb, {
    olderThanMs: 1, now: () => T0 + 10000, audit, budgetMs: 200,
    hasBusinessResult: () => {
      calls += 1
      if (calls === 1) {
        const t = Date.now()
        while (Date.now() - t < 300) { /* 模拟慢回调 */ }
      }
      // 关键：BUSY 必须在**第二行自己的 BEGIN** 之前打开（calls>=2 时）
      if (calls >= 2 && Number.isFinite(busyUntil) && busyUntil === 0) busyUntil = Date.now() + 80
      return false
    },
  })
  return { markedFailed: r.markedFailed, failures: r.failures.length, ok: r.markedFailed === 2 && r.failures.length === 0 }
})

// ── R2/R4：listNeedsReview 必须按数值时间排序、且不泄漏内部排序键 ──
T('R2 listNeedsReview 按数值时间排序（混时区偏移），且返回值不含内部 ts 字段', () => {
  const db = mk()
  // 直接构造行：recoverPending 会把 updated_at 覆盖为当前时间，无法用于验证排序
  const ins = (id, updatedAt) => db.prepare(
    `INSERT INTO operation_keys (scope_type, scope_id, operation_id, status, result_ref, error_code, created_at, updated_at)
     VALUES ('global','__global__',?,'failed',NULL,'atomicity_violation',?,?)`,
  ).run(id, updatedAt, updatedAt)
  ins('off', '2026-11-13T18:00:00+09:00')   // = 09:00Z，数值更旧
  ins('z', '2026-11-13T10:00:00Z')          // 10:00Z，数值更新
  const rows = listNeedsReview(db, { limit: 2 })
  const ids = rows.map((r) => r.operationId)
  const hasTs = rows.some((r) => 'ts' in r)
  return { ids, hasTs, ok: ids[0] === 'off' && ids[1] === 'z' && hasTs === false }
})

// ── R3：listNeedsReview 的 limit 必须校验 ──
T('R3 listNeedsReview limit 非法值必须报 E_IDEMPOTENCY_LIMIT', () => {
  const db = mk()
  const codes = [0, -1, 1.5, NaN, Infinity].map((v) => {
    try { listNeedsReview(db, { limit: v }); return 'ok' } catch (e) { return e.code }
  })
  return { codes, ok: codes.every((c) => c === 'E_IDEMPOTENCY_LIMIT') }
})

// ── R7：budgetMs 必须校验 ──
T('R7 budgetMs 非法值必须报 E_IDEMPOTENCY_BUDGET', () => {
  const db = mk()
  beginOperation(db, { operationId: 'x', at: at(0) })
  const codes = [NaN, Infinity, 0, -1, '3000'].map((v) => {
    try { recoverPending(db, { olderThanMs: 1, budgetMs: v, now: () => T0 + 10000, audit }); return 'ok' } catch (e) { return e.code }
  })
  return { codes, ok: codes.every((c) => c === 'E_IDEMPOTENCY_BUDGET') }
})

// ── N-F：卡住行推进 updated_at 后不再饿死 limit 之后的行 ──
T('N-F 卡住行推进 updated_at 后不再饿死 limit 之后的行', () => {
  const db = mk()
  beginOperation(db, { operationId: 'stuck', at: at(0) })
  beginOperation(db, { operationId: 'healthy', at: at(1) })
  // 第一次 limit=1：stuck 被标记并推进 updated_at
  recoverPending(db, { olderThanMs: 1, limit: 1, now: () => T0 + 10000, hasBusinessResult: (k) => k.operationId === 'stuck' })
  // 第二次 limit=1：healthy 必须被处理（不再被 stuck 占位）
  const r2 = recoverPending(db, { olderThanMs: 1, limit: 1, now: () => T0 + 20000, audit, hasBusinessResult: () => false })
  const healthy = db.prepare("SELECT status FROM operation_keys WHERE operation_id='healthy'").get().status
  return { r2Marked: r2.markedFailed, healthy, ok: r2.markedFailed === 1 && healthy === 'failed' }
})

// ── N-B：不可解析的时间戳必须记入 failures，不得静默跳过 ──
T('N-B 不可解析的 updated_at 必须出现在 failures 中（不得静默跳过）', () => {
  const db = mk()
  beginOperation(db, { operationId: 'good', at: at(0) })
  beginOperation(db, { operationId: 'bogus', at: at(0) })
  db.prepare("UPDATE operation_keys SET updated_at='20261113T000000Z' WHERE operation_id='bogus'").run()
  const r = recoverPending(db, { olderThanMs: 1, now: () => T0 + 10000, audit })
  const codes = r.failures.map((f) => `${f.operationId}:${f.code}`)
  const bogusRow = db.prepare("SELECT status FROM operation_keys WHERE operation_id='bogus'").get().status
  return { codes, bogusRow, ok: codes.includes('bogus:E_IDEMPOTENCY_TIMESTAMP_INVALID') && bogusRow === 'pending' }
})

// ── N-C：批内致命 BUSY 时，异常必须携带已完成进度 ──
T('N-C 批内出现致命 BUSY 时，抛出的错误必须携带 partial 进度', () => {
  const db = mk()
  beginOperation(db, { operationId: 'r0', at: at(0) })
  beginOperation(db, { operationId: 'r1', at: at(0) })
  let calls = 0
  let busyFrom = Infinity
  const busyDb = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') {
        return (sql) => {
          if (String(sql).trim().toUpperCase().startsWith('BEGIN') && Date.now() >= busyFrom) {
            throw new Error('SQLITE_BUSY: database is locked')
          }
          return t.exec(sql)
        }
      }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  let thrown = null
  try {
    recoverPending(busyDb, {
      olderThanMs: 1, now: () => T0 + 10000, audit, budgetMs: 120,
      hasBusinessResult: () => { calls += 1; if (calls === 2) busyFrom = Date.now(); return false },
    })
  } catch (e) { thrown = { code: e.code, partial: e.partial } }
  return { code: thrown?.code, partialMarked: thrown?.partial?.markedFailed, completed: thrown?.partial?.completed?.length,
    ok: thrown?.code === 'E_TX_BUSY_BUDGET' && thrown?.partial?.markedFailed === 1 && thrown?.partial?.completed?.length === 1 }
})

// ── N-C2：冻结对象抛错时，原始错误不得被取代 ──
T('N-C2 抛出冻结对象时原始错误必须原样保留（不得被 partial 赋值取代）', () => {
  const db = mk()
  beginOperation(db, { operationId: 'r0', at: at(0) })
  beginOperation(db, { operationId: 'r1', at: at(0) })
  const frozen = Object.freeze({ code: 'E_TX_SOMETHING_FROZEN', message: 'frozen error' })
  let thrown = null
  try {
    recoverPending(db, {
      olderThanMs: 1, now: () => T0 + 10000, audit,
      hasBusinessResult: () => { throw frozen },
    })
  } catch (e) { thrown = e }
  return { same: thrown === frozen, code: thrown?.code, ok: thrown === frozen && thrown?.code === 'E_TX_SOMETHING_FROZEN' }
})

// ── N-B2：listNeedsReview 必须包含不可解析时间戳的行 ──
T('N-B2 listNeedsReview 必须返回不可解析时间戳的 pending 行', () => {
  const db = mk()
  beginOperation(db, { operationId: 'bogus', at: at(0) })
  db.prepare("UPDATE operation_keys SET updated_at='20261113T000000Z' WHERE operation_id='bogus'").run()
  recoverPending(db, { olderThanMs: 1, now: () => T0 + 10000, audit })
  const ids = listNeedsReview(db).map((r) => `${r.operationId}:${r.errorCode}`)
  return { ids, ok: ids.includes('bogus:E_IDEMPOTENCY_TIMESTAMP_INVALID') }
})

let failed = 0
console.log('\nS8 崩溃恢复判别式判据\n')
for (const c of cases) {
  let r
  try { r = c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 90) } }
  const ok = r.ok === true
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
