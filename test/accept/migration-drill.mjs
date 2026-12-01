#!/usr/bin/env node
/** 迁移回滚演练（Q2）：缺迁移条目时事务回滚、版本不动、备份可打开。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createMind } from '../../lib/api.js'
import { runMigrationSteps } from '../../lib/db/migrations.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('MIGRATE-DRILL-1', '迁移失败回滚，版本不动，备份可打开', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const db = mind.db
  const before = db.prepare('PRAGMA user_version').get().user_version
  assert(before >= 18, '初始版本：' + before)
  db.exec('PRAGMA user_version = 17')
  const r = runMigrationSteps(db, { from: 17, to: 18, dataDir, registry: [] })
  assert(r.applied === false && r.error, '应失败：' + JSON.stringify(r))
  eq(db.prepare('PRAGMA user_version').get().user_version, 17, '失败后版本不变')
  const backups = fs.readdirSync(path.join(dataDir, 'migration-backups')).filter((f) => f.endsWith('.db'))
  assert(backups.length >= 1, '应有迁移备份')
  const bdb = new DatabaseSync(path.join(dataDir, 'migration-backups', backups[0]), { readOnly: true })
  assert(Number(bdb.prepare('PRAGMA user_version').get().user_version) >= 0, '备份可打开')
  bdb.close()
  const ok = runMigrationSteps(db, { from: 17, to: 18, dataDir })
  assert(ok.applied === true, '真实迁移应成功：' + JSON.stringify(ok))
  eq(db.prepare('PRAGMA user_version').get().user_version, 18, '迁移后版本')
  try { mind.close?.() } catch { /* ignore */ }
  fs.rmSync(root, { recursive: true, force: true })
  return '回滚/重跑'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 迁移演练（MIGRATE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
