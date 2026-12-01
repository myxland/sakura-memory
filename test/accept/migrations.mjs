#!/usr/bin/env node
/**
 * 迁移注册表验收（MG 系列，D-016 / 附录 H.2 五步）。
 *
 * 用法：node test/accept/migrations.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDatabase, openAndMigrate, migrate, schemaVersion } from '../../lib/db/db.js'
import { runMigrationSteps, MIGRATIONS } from '../../lib/db/migrations.js'
import { VERSIONS } from '../../lib/constants.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

function freshDir(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `mg-${label}-`))
  const dataDir = path.join(root, 'd')
  fs.mkdirSync(dataDir, { recursive: true })
  return { root, dataDir, file: path.join(dataDir, 'mind.db') }
}

const hasTable = (db, name) => Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name))
const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)

await check('MG-1', '全新库：bootstrap 到 4，记录与审计都写，备份留下', async () => {
  const env = freshDir('1')
  const db = openAndMigrate({ file: env.file, dataDir: env.dataDir })
  eq(schemaVersion(db), VERSIONS.DB_SCHEMA_VERSION, '版本')
  const key = `db.migration.v${VERSIONS.DB_SCHEMA_VERSION}`
  const rec = db.prepare('SELECT v FROM meta WHERE k = ?').get(key)
  assert(rec, `应有 ${key} 记录`)
  const r = JSON.parse(rec.v)
  eq(r.bootstrap, true, '应标 bootstrap')
  eq(r.verify.recallDiff, 'not_measured', 'recall 差异必须如实标未测')
  const audit = db.prepare("SELECT target FROM audit_logs WHERE action='db_migration'").all()
  eq(audit.length, 1, '应有一条迁移审计')
  eq(audit[0].target, `v0→v${VERSIONS.DB_SCHEMA_VERSION}`, '审计目标')
  const backups = fs.readdirSync(path.join(env.dataDir, 'migration-backups'))
  assert(backups.some((f) => f.includes('mind-v0-')), `应有主库备份：${backups.join(',')}`)
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return `v0→v${VERSIONS.DB_SCHEMA_VERSION}，备份 ${backups.length} 个文件`
})

await check('MG-2', '老库 v1 → v4：表与列补回，审计记 v1→v4', async () => {
  const env = freshDir('2')
  // 先造一个 v4 库，再降级成「v1 的样子」
  const db0 = openAndMigrate({ file: env.file, dataDir: env.dataDir })
  db0.exec('DROP TABLE if EXISTS promises')
  db0.exec('DROP TABLE if EXISTS side_effect_ops')
  try {
    db0.exec('ALTER TABLE memories DROP COLUMN lifecycle_before')
  } catch {
    /* 某些 SQLite 不支持 DROP COLUMN：退化为只测表 */
  }
  db0.exec("DELETE FROM meta WHERE k LIKE 'db.migration.%'")
  db0.exec('DELETE FROM audit_logs')
  db0.exec('PRAGMA user_version = 1')
  eq(schemaVersion(db0), 1, '应已降级到 v1')
  db0.close?.()

  const db = openAndMigrate({ file: env.file, dataDir: env.dataDir })
  eq(schemaVersion(db), VERSIONS.DB_SCHEMA_VERSION, '应升到 4')
  assert(hasTable(db, 'promises'), '应重建 promises 表')
  assert(hasTable(db, 'side_effect_ops'), '应重建 side_effect_ops 表')
  assert(hasColumn(db, 'memories', 'lifecycle_before'), '应补回 lifecycle_before 列')
  const audit = db.prepare("SELECT target FROM audit_logs WHERE action='db_migration'").all()
  assert(audit.some((a) => a.target === `v1→v${VERSIONS.DB_SCHEMA_VERSION}`), `审计应含 v1→v4：${JSON.stringify(audit)}`)
  const backups = fs.readdirSync(path.join(env.dataDir, 'migration-backups'))
  assert(backups.some((f) => f.includes('mind-v1-')), '应留 v1 备份')
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return '表与列都补回，审计 v1→v4'
})

await check('MG-3', '幂等：再跑不重复迁移、不多写审计', async () => {
  const env = freshDir('3')
  const db = openAndMigrate({ file: env.file, dataDir: env.dataDir })
  const auditsBefore = db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action='db_migration'").get().c
  const again = migrate(db, { dataDir: env.dataDir })
  eq(again.applied, false, '第二次应 applied=false')
  const auditsAfter = db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action='db_migration'").get().c
  eq(auditsAfter, auditsBefore, '审计不应增加')
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return 'applied=false，审计不增'
})

await check('MG-4', '降级保护：库版本高于实现 → 拒绝', async () => {
  const env = freshDir('4')
  const db = openAndMigrate({ file: env.file, dataDir: env.dataDir })
  db.exec('PRAGMA user_version = 99')
  let threw = null
  try {
    migrate(db, { dataDir: env.dataDir })
  } catch (error) {
    threw = error
  }
  assert(threw, '应抛错')
  assert(String(threw.code ?? '').includes('VERSION_CONFLICT'), `错误码：${threw.code}`)
  eq(schemaVersion(db), 99, '版本不应被改动')
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return 'VERSION_CONFLICT'
})

await check('MG-5', '失败回滚：注册表某步抛错 → 不进半迁移状态', async () => {
  const env = freshDir('5')
  const db = openDatabase({ file: env.file })
  db.exec('PRAGMA user_version = 1')
  const bad = [
    { version: 2, name: 'ok', up: () => {} },
    {
      version: 3,
      name: 'boom',
      up: (d) => {
        d.exec("CREATE TABLE boom_probe(x TEXT)")
        throw new Error('synthetic_migration_failure')
      },
    },
  ]
  const r = runMigrationSteps(db, { from: 1, to: 3, registry: bad, dataDir: env.dataDir })
  eq(r.applied, false, '应失败')
  eq(r.rolledBack, true, '应回滚')
  eq(schemaVersion(db), 1, '版本应保持 1')
  assert(!hasTable(db, 'boom_probe'), '失败步骤的表不得留下')
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return 'rolledBack，版本与表都干净'
})

await check('MG-6', '注册表缺条目 → 拒绝并保持原版本', async () => {
  const env = freshDir('6')
  const db = openDatabase({ file: env.file })
  db.exec('PRAGMA user_version = 2')
  const partial = MIGRATIONS.filter((m) => m.version !== 3)
  const r = runMigrationSteps(db, { from: 2, to: 4, registry: partial, dataDir: env.dataDir })
  eq(r.applied, false, '应失败')
  assert(String(r.error).includes('缺少迁移条目 v3'), `错误信息：${r.error}`)
  eq(schemaVersion(db), 2, '版本应保持 2')
  db.close?.()
  fs.rmSync(env.root, { recursive: true, force: true })
  return '缺 v3 条目被拒'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 迁移注册表验收（D-016 / 附录 H.2）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
