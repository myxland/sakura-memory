#!/usr/bin/env node
/** S7 复核回归：F-01…F-05 */
import fs from 'node:fs'
import { openDatabase, withTx, DalError } from '../../core/mindcore/dal.js'
import { acquire, takeoverIfExpired } from '../../core/mindcore/lock.js'
import { append, verify, buildDetail, selfHash, GENESIS_HASH } from '../../core/mindcore/audit.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const mk = () => { const db = openDatabase(':memory:'); db.exec(SCHEMA); return db }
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
