#!/usr/bin/env node
/** S7 复核回归：F-01…F-05 */
import fs from 'node:fs'
import { openDatabase, withTx, DalError } from '../../core/mindcore/dal.js'
import { acquire, takeoverIfExpired } from '../../core/mindcore/lock.js'
import { beginOperation, completeOperation, runIdempotent, inspect, recoverPending } from '../../core/mindcore/idempotency.js'
import * as auditMod from '../../core/mindcore/audit.js'
import idemDefault from '../../core/mindcore/idempotency.js'
import { append, verify, buildDetail, selfHash, GENESIS_HASH } from '../../core/mindcore/audit.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const mk = () => { const db = openDatabase(':memory:', { schemaSql: SCHEMA }); return db }
const t0 = Date.parse('2026-11-13T00:00:00Z')
const at = (ms) => () => t0 + ms

T('F-01a then-getter 抛错 → 回滚、令牌关闭、不残留事务', () => {
  const db = mk()
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY)')
  let escaped = null, code = null
  try {
    withTx(db, (tx) => {
      escaped = tx
      tx.run('INSERT INTO t DEFAULT VALUES')
      const r = {}
      Object.defineProperty(r, 'then', { get() { throw new Error('getter_boom') } })
      return r
    })
  } catch (e) { code = e.code }
  let tokenState = 'usable'
  try { escaped.run('INSERT INTO t DEFAULT VALUES') } catch (e) { tokenState = e.code }
  // 能再次 BEGIN 说明没有残留事务
  let canBegin = true
  try { db.exec('BEGIN IMMEDIATE'); db.exec('ROLLBACK') } catch { canBegin = false }
  return { code, tokenState, canBegin, rows: db.prepare('SELECT COUNT(*) AS n FROM t').get().n,
    ok: code === 'E_TX_THENABLE_GETTER' && tokenState === 'E_TX_CLOSED' && canBegin === true && db.prepare('SELECT COUNT(*) AS n FROM t').get().n === 0 }
})

T('F-01b COMMIT 失败 → 回滚、令牌关闭、不残留事务', () => {
  const db = mk()
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('CREATE TABLE p (id INTEGER PRIMARY KEY)')
  db.exec('CREATE TABLE c (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES p(id))')
  let code = null, escaped = null
  try {
    withTx(db, (tx) => {
      escaped = tx
      db.exec('PRAGMA defer_foreign_keys = ON')     // 约束推迟到 COMMIT
      tx.run('INSERT INTO c (pid) VALUES (999)')     // 父行不存在
      return 'ok'
    })
  } catch (e) { code = e.code }
  let tokenState = 'usable'
  try { escaped.run('INSERT INTO c (pid) VALUES (NULL)') } catch (e) { tokenState = e.code }
  let canBegin = true
  try { db.exec('BEGIN IMMEDIATE'); db.exec('ROLLBACK') } catch { canBegin = false }
  return { code, tokenState, canBegin, rows: db.prepare('SELECT COUNT(*) AS n FROM c').get().n,
    ok: code === 'E_TX_COMMIT' && tokenState === 'E_TX_CLOSED' && canBegin === true && db.prepare('SELECT COUNT(*) AS n FROM c').get().n === 0 }
})

T('F-02a acquire 遇到过期锁也拒绝（只能走 takeover）', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const r = acquire(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(5000) })
  const holder = db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer')
  return { acquired: r.acquired, reason: r.reason, holderIsA: JSON.parse(holder.v).instanceId === 'A',
    ok: r.acquired === false && r.reason === 'expired_requires_takeover' && JSON.parse(holder.v).instanceId === 'A' }
})

T('F-02b acquire 遇到损坏记录也拒绝', () => {
  const db = mk()
  db.prepare('INSERT INTO state_kv (k,v,updated_at) VALUES (?,?,?)').run('mc:lock:writer', 'not-json', 't')
  const r = acquire(db, { instanceId: 'B', pid: 222, now: at(0) })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'corrupt_holder_requires_takeover' }
})

T('F-02c takeover 未提供活性探测 → liveness_unverifiable', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(5000) })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v)
  return { acquired: r.acquired, reason: r.reason, holderIsA: holder.instanceId === 'A',
    ok: r.acquired === false && r.reason === 'liveness_unverifiable' && holder.instanceId === 'A' }
})

T('F-04 同一前驱两条子记录 → duplicate:true', () => {
  const db = mk()
  append(db, { action: 'a1' })
  const first = db.prepare('SELECT id, hash FROM audit_logs ORDER BY rowid DESC LIMIT 1').get()
  const mkChild = (payload) => {
    const detail = buildDetail({ prevId: first.id, payload })
    db.prepare('INSERT INTO audit_logs (at,action,detail,prev_hash,hash) VALUES (?,?,?,?,?)')
      .run('t', 'branch', detail, first.hash, selfHash(first.hash, 'branch', detail))
  }
  mkChild('x'); mkChild('y')
  const r = verify(db)
  return { ok_: r.ok, reason: r.reason, duplicate: r.duplicate, ok: r.ok === false && r.duplicate === true }
})

T('F-05 旧格式行存在时，首次追加的新链行仍能通过校验', () => {
  const db = mk()
  db.prepare('INSERT INTO audit_logs (at,action,detail,prev_hash,hash) VALUES (?,?,?,?,?)')
    .run('t', 'legacy', '{"action":"old-form"}', GENESIS_HASH, GENESIS_HASH)
  append(db, { action: 'first-chain-row' })
  const r = verify(db)
  return { ok_: r.ok, reason: r.reason, legacy: r.buckets.legacyRecordCount, ok: r.ok === true && r.buckets.legacyRecordCount === 1 && r.reason === null }
})

T('F-02d 活性未知（undefined）→ 拒绝接管，持有者不变', () => {
  const db = mk()
  acquire(db, { instanceId: 'old', pid: 123, now: at(0), hostBootId: 'boot-a', bootedAt: 'b-a', schemaVersion: 'v1' })
  const r = takeoverIfExpired(db, { instanceId: 'new', pid: 456, ttlMs: 1, now: at(20000), isPidAlive: () => undefined })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v)
  return { acquired: r.acquired, reason: r.reason, holderIsOld: holder.instanceId === 'old',
    ok: r.acquired === false && r.reason === 'liveness_unknown' && holder.instanceId === 'old' }
})

T('F-02e 接管后保留锁元数据（hostBootId/bootedAt/schemaVersion/tookOverFrom）', () => {
  const db = mk()
  acquire(db, { instanceId: 'old', pid: 123, now: at(0) })
  takeoverIfExpired(db, { instanceId: 'new', pid: 456, ttlMs: 1, now: at(20000), isPidAlive: () => false,
    hostBootId: 'boot-b', bootedAt: 'b-b', schemaVersion: 'v2' })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v)
  return { id: holder.instanceId, boot: holder.hostBootId, schema: holder.schemaVersion, from: holder.tookOverFrom,
    ok: holder.instanceId === 'new' && holder.hostBootId === 'boot-b' && holder.schemaVersion === 'v2' && holder.tookOverFrom === 'old' }
})

T('F-03 幂等可在 DAL 事务对象内执行（begin / complete 都走 {run,get,all}）', () => {
  const db = mk()
  let beginOk = false, completeOk = false, beginErr = null, completeErr = null
  try { withTx(db, (tx) => { beginOperation(tx, { operationId: 'x' }); beginOk = true }) } catch (e) { beginErr = e.message }
  try {
    beginOperation(db, { operationId: 'y' })
    withTx(db, (tx) => { completeOperation(tx, { operationId: 'y', status: 'succeeded', resultRef: 'r' }); completeOk = true })
  } catch (e) { completeErr = e.message }
  const row = db.prepare(`SELECT status, result_ref FROM operation_keys WHERE operation_id='y'`).get()
  return { beginOk, completeOk, beginErr, completeErr, status: row?.status, resultRef: row?.result_ref,
    ok: beginOk === true && completeOk === true && row?.status === 'succeeded' && row?.result_ref === 'r' }
})

T('F-06 回滚失败必须报告（不得静默）', () => {
  const db = mk()
  db.exec('CREATE TABLE t (x)')
  const proxy = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') return (sql) => { if (String(sql).trim().toUpperCase() === 'ROLLBACK') throw new Error('forced rollback failure'); return t.exec(sql) }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  let code = null
  try { withTx(proxy, (tx) => { tx.run('INSERT INTO t VALUES (1)'); throw new Error('work failed') }) } catch (e) { code = e.code }
  return { code, ok: code === 'E_TX_ROLLBACK_FAILED' }
})

T('N1 审计可在事务对象内 append/verify', () => {
  const db = mk()
  let appendErr = null, verifyOk = null
  try { withTx(db, (tx) => append(tx, { action: 'in-tx' })) } catch (e) { appendErr = e.message }
  try { verifyOk = withTx(db, (tx) => verify(tx)).value.ok } catch (e) { verifyOk = 'ERR ' + e.message }
  return { appendErr, verifyOk, ok: appendErr === null && verifyOk === true }
})

T('N2 重启（hostBootId 不同）可接管，即使 PID 仍被占用', () => {
  const db = mk()
  acquire(db, { instanceId: 'old', pid: 4242, now: at(0), hostBootId: 'boot-OLD' })
  const r = takeoverIfExpired(db, { instanceId: 'new', pid: 9, ttlMs: 1, now: at(20000), hostBootId: 'boot-NEW', isPidAlive: () => true })
  return { acquired: r.acquired, reason: r.reason, previousOwner: r.previousOwner,
    ok: r.acquired === true && r.reason === 'boot_id_changed' && r.previousOwner === 'old' }
})

T('F-03 两阶段：成功时业务+审计+succeeded 同事务；业务失败时三者都不留', () => {
  const db = mk()
  db.exec('CREATE TABLE biz (id INTEGER PRIMARY KEY, op TEXT)')
  const okRun = runIdempotent(db, { operationId: 'op-a', audit: auditMod, resultRef: 'biz:1' },
    (tx) => { tx.run('INSERT INTO biz (op) VALUES (?)', 'op-a'); return 'done' })
  let failErr = null
  try {
    runIdempotent(db, { operationId: 'op-b', audit: auditMod },
      (tx) => { tx.run('INSERT INTO biz (op) VALUES (?)', 'op-b'); throw new Error('work failed') })
  } catch (e) { failErr = e.message }
  const opB = inspect(db, { operationId: 'op-b' })
  const auditRows = db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n
  const bizRows = db.prepare('SELECT COUNT(*) AS n FROM biz').get().n
  return { okStatus: okRun.status, auditId: okRun.auditId, failErr, opB: opB.status, auditRows, bizRows,
    ok: okRun.status === 'succeeded' && Number.isInteger(okRun.auditId) && failErr === 'work failed'
      && opB.status === 'pending' && auditRows === 1 && bizRows === 1 }
})

T('D-1 空锁路径保留 boot 元数据 → 真重启可走 boot_id_changed', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 7, now: at(0), hostBootId: 'boot-A' })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v)
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 9, ttlMs: 1000, now: at(20000), hostBootId: 'boot-B', isPidAlive: () => true })
  return { bootKept: holder.hostBootId, reason: r.reason, ok: holder.hostBootId === 'boot-A' && r.acquired === true && r.reason === 'boot_id_changed' }
})

T('D-2 已在外层事务内调用 runIdempotent → E_IDEMPOTENCY_IN_TX', () => {
  const db = mk()
  db.exec('CREATE TABLE biz (id INTEGER PRIMARY KEY, op TEXT)')
  let code = null
  try { withTx(db, () => runIdempotent(db, { operationId: 'n1', audit: auditMod }, () => 1)) } catch (e) { code = e.code }
  return { code, ok: code === 'E_IDEMPOTENCY_IN_TX' }
})

T('D-3 崩溃恢复：无业务结果→crash_recovery；有业务结果→atomicity_violation+审计+人工核查', () => {
  const db = mk()
  beginOperation(db, { operationId: 'crash', at: '2026-11-13T00:00:00Z' })
  const r1 = recoverPending(db, { olderThanMs: 1000, now: () => Date.parse('2026-11-13T01:00:00Z'), audit: auditMod, hasBusinessResult: () => false })
  beginOperation(db, { operationId: 'half', at: '2026-11-13T00:00:00Z' })
  const r2 = recoverPending(db, { olderThanMs: 1000, now: () => Date.parse('2026-11-13T02:00:00Z'), audit: auditMod, hasBusinessResult: (k) => k.operationId === 'half' })
  const rows = db.prepare('SELECT operation_id, status, error_code FROM operation_keys ORDER BY operation_id').all()
  const auditRows = db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n
  return { r1, r2, rows, auditRows,
    // 裁决 N7：两种情形都写审计（crash_recovery + integrity_violation），故为 2 条
    ok: r1.markedFailed === 1 && r2.markedFailed === 1 && r2.needsReview.length === 1 && auditRows === 2 }
})

T('D-4 回滚失败 → 连接标记不可用，后续 withTx 拒绝', () => {
  const db = mk()
  db.exec('CREATE TABLE t (x)')
  const proxy = new Proxy(db, {
    get(t, k) {
      if (k === 'exec') return (sql) => { if (String(sql).trim().toUpperCase() === 'ROLLBACK') throw new Error('forced'); return t.exec(sql) }
      const v = Reflect.get(t, k, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  let first = null, second = null
  try { withTx(proxy, (tx) => { tx.run('INSERT INTO t VALUES (1)'); throw new Error('boom') }) } catch (e) { first = e.code }
  try { withTx(proxy, () => 1) } catch (e) { second = e.code }
  return { first, second, ok: first === 'E_TX_ROLLBACK_FAILED' && second === 'E_CONNECTION_UNUSABLE' }
})

T('D-5 ttlMs 非有限正数 → E_LOCK_TTL（不抢活锁）', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 7, now: at(0) })
  const codes = [-1, 0, NaN].map((ttl) => {
    try { takeoverIfExpired(db, { instanceId: 'B', pid: 9, ttlMs: ttl, now: at(10), isPidAlive: () => false }); return 'acquired' } catch (e) { return e.code }
  })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v).instanceId
  return { codes, holder, ok: codes.every((c) => c === 'E_LOCK_TTL') && holder === 'A' }
})

T('D-6 空串 boot id 视同未知（不因此接管）', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 7, now: at(0), hostBootId: 'boot-A' })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 9, ttlMs: 1000, now: at(20000), hostBootId: '', isPidAlive: () => true })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'pid_alive_unverifiable' }
})

T('D-7 默认导出包含 runIdempotent / recoverPending', () => {
  const d = idemDefault
  return { run: typeof d.runIdempotent, recover: typeof d.recoverPending, ok: typeof d.runIdempotent === 'function' && typeof d.recoverPending === 'function' }
})

T('D-8 非 BUSY 的 BEGIN 失败 → E_TX_BEGIN_FAILED（不报成取锁失败）', () => {
  const fake = { exec() { throw new Error('db.exec is not a function') }, prepare() { throw new Error('x') } }
  let code = null
  try { withTx(fake, () => 1) } catch (e) { code = e.code }
  return { code, ok: code === 'E_TX_BEGIN_FAILED' }
})

T('N-6a D-1 判别式：takeoverIfExpired 的空锁分支必须写入 boot 元数据', () => {
  const db = mk()
  // 不调用 acquire：直接走 takeoverIfExpired 的 !cur 分支（V-8 指出该分支从未被执行）
  const r = takeoverIfExpired(db, { instanceId: 'A', pid: 7, ttlMs: 1000, now: at(0), hostBootId: 'boot-A', isPidAlive: () => false })
  const holder = JSON.parse(db.prepare('SELECT v FROM state_kv WHERE k = ?').get('mc:lock:writer').v)
  return { acquired: r.acquired, boot: holder.hostBootId, ok: r.acquired === true && holder.hostBootId === 'boot-A' }
})

T('N-6b D-3b 判别式：严格小于边界 + 时区偏移 + 不可解析不动', () => {
  const db = mk()
  const cutoffAt = Date.parse('2026-11-13T10:00:00Z')
  beginOperation(db, { operationId: 'exact', at: new Date(cutoffAt).toISOString() })
  beginOperation(db, { operationId: 'before', at: new Date(cutoffAt - 1).toISOString() })
  beginOperation(db, { operationId: 'offset', at: '2026-11-13T18:00:00+09:00' })
  beginOperation(db, { operationId: 'junk', at: 'not-a-date' })
  const r = recoverPending(db, { olderThanMs: 0, now: () => cutoffAt, audit: auditMod, hasBusinessResult: () => false })
  const rows = db.prepare('SELECT operation_id, status FROM operation_keys ORDER BY operation_id').all()
  const byId = Object.fromEntries(rows.map((x) => [x.operation_id, x.status]))
  return { r, exact: byId.exact, before: byId.before, offset: byId.offset, junk: byId.junk,
    ok: byId.exact === 'pending' && byId.before === 'failed' && byId.offset === 'failed' && byId.junk === 'pending' && r.markedFailed === 2 }
})

T('N-6c N-3 判别式：带 schema 的连接 busy_timeout 必须是 0', () => {
  const db = openDatabase(':memory:', { schemaSql: fs.readFileSync('core/schema.sql', 'utf8') })
  const got = db.prepare('PRAGMA busy_timeout').get().timeout
  return { got, ok: got === 0 }
})

T('N-6d D1 判别式：resumed/markedFailed/stillPending 必须构成分区（limit 截断时不得谎报）', () => {
  const db = mk()
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) beginOperation(db, { operationId: id, at: '2026-11-13T00:00:00Z' })
  const r = recoverPending(db, { olderThanMs: 1000, limit: 2, now: () => Date.parse('2026-11-13T01:00:00Z'), audit: auditMod })
  const inDb = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  const partition = r.resumed === r.markedFailed && r.markedFailed + r.stillPending === 5
  return { r, inDb, partition, ok: partition && r.stillPending === inDb }
})

T('N-6e D2 判别式：有业务结果但无 audit → 该行记失败、保持 pending，其余行不受影响', () => {
  const db = mk()
  beginOperation(db, { operationId: 'x', at: '2026-11-13T00:00:00Z' })
  const r = recoverPending(db, { olderThanMs: 1000, now: () => Date.parse('2026-11-13T01:00:00Z'), hasBusinessResult: () => true })
  const row = db.prepare("SELECT status FROM operation_keys WHERE operation_id='x'").get()
  const f = r.failures[0]
  return { rowStatus: row.status, code: f?.code, scope: f?.scopeType, ok: row.status === 'pending' && f?.code === 'E_IDEMPOTENCY_AUDIT_REQUIRED' && f?.scopeType === 'global' }
})

T('N-6f D3 判别式：olderThanMs 负值/NaN 必须报 E_IDEMPOTENCY_WINDOW', () => {
  const db = mk()
  beginOperation(db, { operationId: 'x', at: new Date().toISOString() })
  const codes = [-600000, NaN].map((v) => { try { recoverPending(db, { olderThanMs: v }); return 'ok' } catch (e) { return e.code } })
  const row = db.prepare("SELECT status FROM operation_keys WHERE operation_id='x'").get()
  return { codes, rowStatus: row.status, ok: codes.every((c) => c === 'E_IDEMPOTENCY_WINDOW') && row.status === 'pending' }
})

T('N-6g D4 判别式：单行失败不影响其余行（逐行隔离）', () => {
  const db = mk()
  beginOperation(db, { operationId: 'a', at: '2026-11-13T00:00:00Z' })
  beginOperation(db, { operationId: 'b', at: '2026-11-13T00:00:01Z' })
  beginOperation(db, { operationId: 'c', at: '2026-11-13T00:00:02Z' })
  // 第二行在扫描后被并发删除 → 该行失败，其余仍应恢复
  let seen = 0
  const r = recoverPending(db, {
    olderThanMs: 1,
    now: () => Date.parse('2026-11-13T01:00:00Z'),
    audit: auditMod,
    hasBusinessResult: (k) => {
      seen += 1
      if (seen === 2) db.prepare('DELETE FROM operation_keys WHERE operation_id = ?').run(k.operationId)
      return false
    },
  })
  const left = db.prepare("SELECT COUNT(*) AS n FROM operation_keys WHERE status='pending'").get().n
  return { r, left, ok: r.markedFailed === 2 && r.failures.length === 1 && left === 0 }
})

T('N-6h M-D4 判别式：SQLite 自行回滚后连接必须仍可用', () => {
  const db = mk()
  db.exec('CREATE TABLE t (x INTEGER UNIQUE ON CONFLICT ROLLBACK)')
  let code = null
  try { withTx(db, (tx) => { tx.run('INSERT INTO t VALUES (1)'); tx.run('INSERT INTO t VALUES (1)') }) } catch (e) { code = e.code }
  let next = 'fail'
  try { withTx(db, () => { next = 'ok' }) } catch (e) { next = e.code }
  return { code, next, ok: next === 'ok' }
})

let failed = 0
console.log('\nS7 复核回归：F-01…F-05\n')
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
