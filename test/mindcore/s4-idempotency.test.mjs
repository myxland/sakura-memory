#!/usr/bin/env node
/** S4 专项测试：幂等状态机 / 终态保护 / 原子性 / 人工核查 */
import fs from 'node:fs'
import { openDatabase, withTx } from '../../core/mindcore/dal.js'
import { beginOperation, completeOperation, pendingWithResultNeedsReview, inspect, STATUSES, TERMINAL } from '../../core/mindcore/idempotency.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const mk = () => { const db = openDatabase(':memory:', { schemaSql: SCHEMA }); db.exec('CREATE TABLE IF NOT EXISTS biz (id INTEGER PRIMARY KEY, op TEXT)'); return db }
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const OP = 'op-1'
const rows = (db) => db.prepare('SELECT COUNT(*) AS n FROM operation_keys').get().n

T('S4-1 首次 begin → created/pending', () => {
  const db = mk()
  const r = beginOperation(db, { operationId: OP })
  return { outcome: r.outcome, status: r.row.status, n: rows(db), ok: r.outcome === 'created' && r.row.status === 'pending' && rows(db) === 1 }
})

T('S4-2 重复 begin（未完成）→ in_progress，不新增行', () => {
  const db = mk()
  beginOperation(db, { operationId: OP })
  const r2 = beginOperation(db, { operationId: OP })
  return { outcome: r2.outcome, n: rows(db), ok: r2.outcome === 'in_progress' && rows(db) === 1 }
})

T('S4-3 终态 begin → duplicate，返回原 result_ref，不重放', () => {
  const db = mk()
  beginOperation(db, { operationId: OP })
  completeOperation(db, { operationId: OP, status: 'succeeded', resultRef: 'mem:1' })
  const r2 = beginOperation(db, { operationId: OP })
  return { outcome: r2.outcome, resultRef: r2.row.result_ref, n: rows(db),
    ok: r2.outcome === 'duplicate' && r2.row.result_ref === 'mem:1' && rows(db) === 1 }
})

T('S4-4 终态不可覆盖（succeeded → failed 被拒）', () => {
  const db = mk()
  beginOperation(db, { operationId: OP })
  completeOperation(db, { operationId: OP, status: 'succeeded', resultRef: 'mem:1' })
  let code = null
  try { completeOperation(db, { operationId: OP, status: 'failed', errorCode: 'E' }) } catch (e) { code = e.code }
  const after = inspect(db, { operationId: OP })
  return { code, status: after.status, resultRef: after.result_ref, ok: code === 'E_IDEMPOTENCY_TERMINAL' && after.status === 'succeeded' }
})

T('S4-5 succeeded 缺 result_ref → 应用层先拒（E_IDEMPOTENCY_RESULT_REF）', () => {
  const db = mk()
  beginOperation(db, { operationId: OP })
  let code = null
  try { completeOperation(db, { operationId: OP, status: 'succeeded', resultRef: '' }) } catch (e) { code = e.code }
  const after = inspect(db, { operationId: OP })
  return { code, status: after.status, ok: code === 'E_IDEMPOTENCY_RESULT_REF' && after.status === 'pending' }
})

T('S4-6 回滚不留虚假成功（业务与状态同生共死）', () => {
  const db = mk()
  let thrown = null
  try {
    withTx(db, (tx) => {
      tx.run(`INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at) VALUES ('global','__global__',?,'pending','t','t')`, OP)
      tx.run('INSERT INTO biz (op) VALUES (?)', OP)
      tx.run(`UPDATE operation_keys SET status='succeeded', result_ref='mem:1' WHERE operation_id=?`, OP)
      throw new Error('业务失败')
    })
  } catch (e) { thrown = e.message }
  const op = inspect(db, { operationId: OP })
  const biz = db.prepare('SELECT COUNT(*) AS n FROM biz').get().n
  return { thrown, op, biz, ok: thrown === '业务失败' && op === null && biz === 0 }
})

T('S4-7 并发竞争：两次 begin 只有一行，第二次为 in_progress', () => {
  const db = mk()
  const a = beginOperation(db, { operationId: OP })
  const b = beginOperation(db, { operationId: OP })
  return { a: a.outcome, b: b.outcome, n: rows(db), ok: a.outcome === 'created' && b.outcome === 'in_progress' && rows(db) === 1 }
})

T('S4-8 pending 与业务结果并存 → 人工核查', () => {
  const db = mk()
  beginOperation(db, { operationId: OP })
  const noResult = pendingWithResultNeedsReview(db, { operationId: OP }, () => false)
  const withResult = pendingWithResultNeedsReview(db, { operationId: OP }, () => true)
  const afterDone = (() => {
    completeOperation(db, { operationId: OP, status: 'rejected', errorCode: 'E_X' })
    return pendingWithResultNeedsReview(db, { operationId: OP }, () => true)
  })()
  return { noResult: noResult.reason, withResult: withResult.reason, needsReview: withResult.needsReview, afterDone: afterDone.reason,
    ok: noResult.needsReview === false && withResult.needsReview === true && withResult.reason === 'pending_with_business_result' && afterDone.needsReview === false }
})

T('S4-9 常量：四态与终态定义', () => {
  return { statuses: STATUSES.join(','), terminal: TERMINAL.join(','),
    ok: STATUSES.length === 4 && STATUSES.join(',') === 'pending,succeeded,rejected,failed' && TERMINAL.length === 3 }
})

let failed = 0
console.log('\nS4 专项测试：幂等\n')
for (const c of cases) {
  let r
  try { r = c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 90) } }
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
