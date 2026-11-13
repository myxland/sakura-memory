#!/usr/bin/env node
/** S3 专项测试：DAL 事务令牌 / 毒化 / thenable / async / 忙等预算 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, withTx, DalError, BUSY_TIMEOUT_MS, BUSY_BUDGET_MS } from '../../core/mindcore/dal.js'

const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const mk = () => {
  const db = openDatabase(':memory:')
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
  return db
}
const count = (db) => db.prepare('SELECT COUNT(*) AS n FROM t').get().n

T('S3-1 正常提交：数据可见、令牌失效、记录 attempts/elapsedMs', () => {
  const db = mk()
  let inner = null
  const r = withTx(db, (tx) => { inner = tx; tx.run('INSERT INTO t (v) VALUES (?)', 'a'); return 'ok' })
  let afterClosed = null
  try { inner.run('INSERT INTO t (v) VALUES (?)', 'b') } catch (e) { afterClosed = e.code }
  return { value: r.value, attempts: r.attempts, n: count(db), afterClosed,
    ok: r.value === 'ok' && count(db) === 1 && afterClosed === 'E_TX_CLOSED' && r.attempts === 1 }
})

T('S3-2 回调抛错 → 回滚、无数据、令牌失效', () => {
  const db = mk()
  let inner = null
  let code = null
  try { withTx(db, (tx) => { inner = tx; tx.run('INSERT INTO t (v) VALUES (?)', 'a'); throw new Error('boom') }) } catch (e) { code = e.message }
  let afterClosed = null
  try { inner.run('INSERT INTO t (v) VALUES (?)', 'b') } catch (e) { afterClosed = e.code }
  return { n: count(db), code, afterClosed, ok: count(db) === 0 && code === 'boom' && afterClosed === 'E_TX_CLOSED' }
})

T('S3-3 回调吞掉 DAL 异常 → 仍回滚，禁止提交', () => {
  const db = mk()
  let thrown = null
  try {
    withTx(db, (tx) => {
      tx.run('INSERT INTO t (v) VALUES (?)', 'a')
      try { tx.run('INSERT INTO no_such_table (x) VALUES (1)') } catch { /* 故意吞掉 */ }
      return 'swallowed'
    })
  } catch (e) { thrown = e.code }
  return { n: count(db), thrown, ok: count(db) === 0 && thrown === 'E_TX_POISONED' }
})

T('S3-4 async 回调在开始事务前被拒（表内无写入）', () => {
  const db = mk()
  let thrown = null
  try { withTx(db, async (tx) => { tx.run('INSERT INTO t (v) VALUES (?)', 'a') }) } catch (e) { thrown = e.code }
  return { n: count(db), thrown, ok: thrown === 'E_TX_ASYNC_NOT_ALLOWED' && count(db) === 0 }
})

T('S3-5 返回 thenable → 回滚并拒绝', () => {
  const db = mk()
  let thrown = null
  try {
    withTx(db, (tx) => {
      tx.run('INSERT INTO t (v) VALUES (?)', 'a')
      return { then() {} }
    })
  } catch (e) { thrown = e.code }
  return { n: count(db), thrown, ok: thrown === 'E_TX_THENABLE' && count(db) === 0 }
})

T('S3-6 异步续体使用已失效令牌写入 → E_TX_CLOSED', () => {
  const db = mk()
  let inner = null
  withTx(db, (tx) => { inner = tx; tx.run('INSERT INTO t (v) VALUES (?)', 'a') })
  let code = null
  try { inner.run('INSERT INTO t (v) VALUES (?)', 'later') } catch (e) { code = e.code }
  return { n: count(db), code, ok: code === 'E_TX_CLOSED' && count(db) === 1 }
})

T('S3-7 忙等预算：锁被占用时到截止即失败，记录 attempts 与 elapsedMs', () => {
  const db1 = mk()
  const db2 = openDatabase(':memory:')
  // 用同一文件库才能真锁；内存库各自独立，故改用文件库
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's3-'))
  const file = path.join(dir, 'x.db')
  const a = openDatabase(file); a.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
  const b = openDatabase(file)
  a.exec('BEGIN IMMEDIATE')
  let elapsed = 0
  const fakeNow = () => { elapsed += 20; return elapsed }   // 每次调用推进 20ms
  let thrown = null, info = null
  try { withTx(b, (tx) => tx.run('INSERT INTO t (v) VALUES (?)', 'x'), { budgetMs: 100, now: fakeNow }) }
  catch (e) { thrown = e.code; info = { attempts: e.attempts, elapsedMs: e.elapsedMs } }
  a.exec('ROLLBACK')
  try { a.close() } catch {}
  try { b.close() } catch {}
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* 清理失败不掩盖结果 */ }
  return { code: thrown, attempts: info?.attempts, elapsedMs: info?.elapsedMs,
    ok: thrown === 'E_TX_BUSY_BUDGET' && info.attempts >= 1 && info.elapsedMs >= 100 }
})

T('S3-9 打开带 schema 的连接后 busy_timeout 仍为 0（N-3 回归）', () => {
  const db = openDatabase(':memory:', { schemaSql: 'PRAGMA busy_timeout = 5000;' })
  const got = db.prepare('PRAGMA busy_timeout').get().timeout
  return { got, ok: got === BUSY_TIMEOUT_MS }
})

T('S3-8 常量：busy_timeout=0、预算 3000ms', () => {
  return { busyTimeout: BUSY_TIMEOUT_MS, budget: BUSY_BUDGET_MS, ok: BUSY_TIMEOUT_MS === 0 && BUSY_BUDGET_MS === 3000 }
})

let failed = 0
console.log('\nS3 专项测试：DAL\n')
for (const c of cases) {
  let r
  try { r = c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 80) } }
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
