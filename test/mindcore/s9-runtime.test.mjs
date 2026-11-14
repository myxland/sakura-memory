#!/usr/bin/env node
/** S9 首版运行时分片：初始化 / 迁移 / 启动编排 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../../core/mindcore/dal.js'
import { startCore, prepareDatabase, hostBootId, pidAlive, SCHEMA_VERSION } from '../../core/mindcore/runtime.js'

const cases = []
let currentCase = String.fromCharCode(40)
const T = (n, fn) => cases.push({ n, fn })
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mc-rt-'))
// D-8：启动时回收陈旧目录（句柄延迟释放会导致当次删不掉，但不应跨运行累积）
const reapStale = () => {
  let reaped = 0
  try {
    const base = os.tmpdir()
    const now = Date.now()
    for (const name of fs.readdirSync(base)) {
      if (!name.startsWith('mc-rt-')) continue
      const full = path.join(base, name)
      try {
        if (now - fs.statSync(full).mtimeMs < 60000) continue
        fs.rmSync(full, { recursive: true, force: true })
        reaped += 1
      } catch { /* 占用中 */ }
    }
  } catch { /* ignore */ }
  return reaped
}
let cleanupFailures = 0
const cleanup = (dir) => {
  // D-8：与 s12 一致——重试多次并告警，避免 Windows 句柄未释放时静默泄漏临时目录
  for (let i = 0; i < 10; i += 1) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return true } catch {
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) } catch { /* ignore */ }
    }
  }
  // D-3：清理失败必须让套件变红（不能只 warn）
  cleanupFailures += 1
  console.warn('清理临时目录失败:', currentCase, dir)
  return false
}

T('S9-1 新库初始化：建库、写入 schema 版本、无备份', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const r = prepareDatabase({ dbPath })
    r.db.close()
    return { version: r.schemaVersion, migratedFrom: r.migratedFrom, backup: r.backupPath, exists: fs.existsSync(dbPath),
      ok: r.schemaVersion === SCHEMA_VERSION && r.migratedFrom === 0 && r.backupPath === null && fs.existsSync(dbPath) }
  } finally { cleanup(dir) }
})

T('S9-2 已是最新版本：不重复迁移、不产生新备份', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const first = prepareDatabase({ dbPath })
    first.db.close()
    const r = prepareDatabase({ dbPath })
    r.db.close()
    const backups = fs.readdirSync(dir).filter((f) => f.includes('.bak-'))
    return { migratedFrom: r.migratedFrom, backup: r.backupPath, backups: backups.length,
      ok: r.migratedFrom === SCHEMA_VERSION && r.backupPath === null && backups.length === 0 }
  } finally { cleanup(dir) }
})

T('S9-3 旧库升级会先备份', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const seed = prepareDatabase({ dbPath })
    seed.db.close()
    const db = openDatabase(dbPath)
    db.exec('PRAGMA user_version = 0')
    db.close()
    const r = prepareDatabase({ dbPath })
    r.db.close()
    const backups = fs.readdirSync(dir).filter((f) => f.includes('.bak-'))
    return { migratedFrom: r.migratedFrom, backup: r.backupPath !== null, backups: backups.length,
      ok: r.migratedFrom === 0 && r.backupPath !== null && backups.length === 1 }
  } finally { cleanup(dir) }
})

T('S9-4 数据库版本高于程序支持 → 阻断启动', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const seed = prepareDatabase({ dbPath })
    seed.db.close()
    const db = openDatabase(dbPath)
    db.exec('PRAGMA user_version = 99')
    db.close()
    let code = null
    try { prepareDatabase({ dbPath }) } catch (e) { code = e.code }
    return { code, ok: code === 'E_SCHEMA_TOO_NEW' }
  } finally { cleanup(dir) }
})

T('S9-5 启动编排：身份持久、取锁、恢复、关闭释放锁', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const a = startCore({ dbPath })
    const identityId = a.identity.instanceId
    const st = a.close()
    const b = startCore({ dbPath })
    const id = b.identity.instanceId
    const ready = b.lock.acquired
    b.close()
    return { identityCreatedA: a.identityCreated, sameIdentity: id === identityId, released: st.released, lockAcquired: ready,
      ok: a.identityCreated === true && id === identityId && st.released === true && ready === true }
  } finally { cleanup(dir) }
})

T('S9-6 第二实例：已被持锁时必须拒绝启动', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const a = startCore({ dbPath })
    let code = null
    try { startCore({ dbPath, instanceId: 'other-instance' }) } catch (e) { code = e.code }
    a.close()
    return { code, ok: code === 'E_LOCK_HELD' }
  } finally { cleanup(dir) }
})

T('S9-7 boot id：同一次启动内稳定', () => {
  const now = Date.now()
  const a = hostBootId(now)
  const b = hostBootId(now + 5)
  return { stable: a === b, len: a.length, ok: a === b && typeof a === 'string' && a.length > 0 }
})

T('S9-8 pidAlive：当前进程为 true，非法 pid 为 unknown', () => {
  const self = pidAlive(process.pid)
  const bad = pidAlive(-1)
  return { self, bad, ok: self === true && bad === 'unknown' }
})

T('S9-9 恢复只在取得锁之后执行（第二实例被拒时不产生恢复）', () => {
  const dir = tmp()
  try {
    const dbPath = path.join(dir, 'core.db')
    const a = startCore({ dbPath })
    // 造一条逾期 pending
    a.db.prepare(`INSERT INTO operation_keys (scope_type,scope_id,operation_id,status,created_at,updated_at)
      VALUES ('global','__global__','op-old','pending','2000-01-01T00:00:00Z','2000-01-01T00:00:00Z')`).run()
    let code = null
    try { startCore({ dbPath, instanceId: 'other' }) } catch (e) { code = e.code }
    const row = a.db.prepare("SELECT status FROM operation_keys WHERE operation_id='op-old'").get()
    a.close()
    return { refused: code, status: row.status, ok: code === 'E_LOCK_HELD' && row.status === 'pending' }
  } finally { cleanup(dir) }
})

let failed = 0
console.log('\nS9 首版运行时（初始化/迁移/启动）\n')
const reapedRt = reapStale()
if (reapedRt > 0) console.log(`（已回收 ${reapedRt} 个陈旧临时目录）`)
for (const c of cases) {
  currentCase = c.n
  let r
  try { r = c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 120) } }
  const ok = r.ok === true
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
if (cleanupFailures > 0) {
  failed += 1
  console.log(`❌ CLEANUP 临时目录未清理（${cleanupFailures} 次）`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
