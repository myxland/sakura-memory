#!/usr/bin/env node
/** S5 专项测试：进程锁（并发/过期/接管/PID/实例标识/CAS/释放/恢复 pending）与身份持久化 */
import fs from 'node:fs'
import { openDatabase } from '../../core/mindcore/dal.js'
import { acquire, heartbeat, release, takeoverIfExpired, resumePending, inspectLock, DEFAULT_TTL_MS, LOCK_KEY } from '../../core/mindcore/lock.js'
import { ensureIdentity, getIdentity, assertIdentity } from '../../core/mindcore/identity.js'

const SCHEMA = fs.readFileSync('core/schema.sql', 'utf8')
const mk = () => { const db = openDatabase(':memory:', { schemaSql: SCHEMA }); return db }
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })
const t0 = Date.parse('2026-11-13T00:00:00Z')
const at = (ms) => () => t0 + ms

T('S5-1 空库申请成功，写入持有者信息', () => {
  const db = mk()
  const r = acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const cur = inspectLock(db)
  return { acquired: r.acquired, owner: cur?.instanceId, pid: cur?.pid, ok: r.acquired === true && cur.instanceId === 'A' && cur.pid === 111 }
})

T('S5-2 并发启动：第二个实例申请失败（held）', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const b = acquire(db, { instanceId: 'B', pid: 222, now: at(10) })
  return { acquired: b.acquired, reason: b.reason, owner: b.owner?.instanceId, ok: b.acquired === false && b.reason === 'held' }
})

T('S5-3 心跳过期后可 CAS 接管', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(2000), isPidAlive: () => false })
  const cur = inspectLock(db)
  return { acquired: r.acquired, tookOver: r.tookOver, previousOwner: r.previousOwner, now: cur.instanceId,
    ok: r.acquired === true && r.tookOver === true && r.previousOwner === 'A' && cur.instanceId === 'B' }
})

T('S5-4 旧实例仍存活（PID 活）→ 拒绝接管', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(5000), isPidAlive: (p) => p === 111 })
  return { acquired: r.acquired, reason: r.reason, pid: r.pid, ok: r.acquired === false && r.reason === 'pid_alive_unverifiable' }
})

T('S5-5 PID 复用/实例标识不可验证 → 拒绝接管', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  // PID 不存在（isPidAlive false）但持有者记录不可解析
  db.prepare('UPDATE state_kv SET v = ? WHERE k = ?').run('not-json', LOCK_KEY)
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(5000), isPidAlive: () => false })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'unverifiable_instance' }
})

T('S5-6 未过期时接管被拒（not_expired）', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(500), isPidAlive: () => true })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'not_expired' }
})

T('S5-7 仅当前实例可释放与心跳', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  let hbCode = null, relCode = null
  try { heartbeat(db, { instanceId: 'B', now: at(10) }) } catch (e) { hbCode = e.code }
  try { release(db, { instanceId: 'B', now: at(10) }) } catch (e) { relCode = e.code }
  const stillA = inspectLock(db)?.instanceId
  const hbOk = heartbeat(db, { instanceId: 'A', now: at(20) })
  const rel = release(db, { instanceId: 'A', now: at(30) })
  return { hbCode, relCode, stillA, hbOk: hbOk.ok, released: rel.released, after: inspectLock(db),
    ok: hbCode === 'E_LOCK_NOT_OWNER' && relCode === 'E_LOCK_NOT_OWNER' && stillA === 'A' && rel.released === true && inspectLock(db) === null }
})

T('S5-8 心跳续期后不会被误接管', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  heartbeat(db, { instanceId: 'A', now: at(900) })
  const r = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(1500), isPidAlive: () => true })
  return { acquired: r.acquired, reason: r.reason, ok: r.acquired === false && r.reason === 'not_expired' }
})

T('S5-9 只有接管后的当前实例能恢复 pending，且能读到 pending 操作', () => {
  const db = mk()
  acquire(db, { instanceId: 'A', pid: 111, now: at(0) })
  db.prepare(`INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at) VALUES ('global','__global__','op-1','pending','t','t')`).run()
  let beforeCode = null
  try { resumePending(db, { instanceId: 'B' }) } catch (e) { beforeCode = e.code }
  const take = takeoverIfExpired(db, { instanceId: 'B', pid: 222, ttlMs: 1000, now: at(2000), isPidAlive: () => false })
  const after = resumePending(db, { instanceId: 'B' })
  return { beforeCode, tookOver: take.tookOver, resumed: after.resumed, op: after.operations[0]?.operation_id,
    ok: beforeCode === 'E_LOCK_NOT_OWNER' && take.tookOver === true && after.resumed === 1 && after.operations[0].operation_id === 'op-1' }
})

T('S5-10 身份持久化：首次创建、再次读取不变、CAS 不覆盖', () => {
  const db = mk()
  const a = ensureIdentity(db, { now: at(0), generate: () => 'id-fixed' })
  const b = ensureIdentity(db, { now: at(100), generate: () => 'id-other' })
  const cur = getIdentity(db)
  return { createdFirst: a.created, createdSecond: b.created, id: cur.instanceId, same: a.identity.instanceId === b.identity.instanceId,
    ok: a.created === true && b.created === false && cur.instanceId === 'id-fixed' && b.identity.instanceId === 'id-fixed' }
})

T('S5-11 身份不一致/缺失时拒绝继续', () => {
  const db = mk()
  let missing = null
  try { assertIdentity(db, 'x') } catch (e) { missing = e.code }
  ensureIdentity(db, { now: at(0), generate: () => 'id-1' })
  let mismatch = null
  try { assertIdentity(db, 'id-2') } catch (e) { mismatch = e.code }
  const okSame = assertIdentity(db, 'id-1').instanceId
  return { missing, mismatch, okSame, ok: missing === 'E_IDENTITY_MISSING' && mismatch === 'E_IDENTITY_MISMATCH' && okSame === 'id-1' }
})

T('S5-12 常量：默认 TTL 为正', () => {
  return { ttl: DEFAULT_TTL_MS, ok: typeof DEFAULT_TTL_MS === 'number' && DEFAULT_TTL_MS > 0 }
})

let failed = 0
console.log('\nS5 专项测试：锁与身份\n')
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
