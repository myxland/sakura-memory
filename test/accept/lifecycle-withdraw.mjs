#!/usr/bin/env node
/**
 * D-033 验收：撤回前的生命周期必须被持久化，再授权回到「撤回前」而不是一律 active。
 *
 * 设计依据（§5.9）：
 * - 「须持久保存撤回前的生命周期及各用途约束，不能只存一个 `withdrawn` 标记」
 * - 「再授权仅解除引用的约束，**不自动恢复为 `active`**」
 *
 * 用法：node test/accept/lifecycle-withdraw.mjs
 * 退出码：0 全过；1 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { openDatabase, openAndMigrate, schemaVersion } from '../../lib/db/db.js'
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

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `lw-${label}-`))
  const dir = path.join(root, 'd')
  const keystore = path.join(root, 'k')
  const mind = createMind({ dataDir: dir, keystore })
  return {
    root,
    dir,
    mind,
    cleanup() {
      try {
        mind.close?.()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

const rowOf = (db, id) => db.prepare('SELECT lifecycle, lifecycle_before FROM memories WHERE id = ?').get(id)

await check('LW-1', '撤回时持久化「撤回前生命周期」', async () => {
  const env = freshEnv('1')
  const m = env.mind.memory.remember({ text: '撤回前是 active 的一条', gist: 'LW1', salience: 0.9, sensitivity: 'normal' })
  const w = env.mind.memory.withdraw({ id: m.data.id, reason: '暂时别提' })
  eq(w.data.outcome, 'withdrawn', '撤回应成功')
  const row = rowOf(env.mind.db, m.data.id)
  eq(row.lifecycle, 'withdrawn', 'L 轴')
  eq(row.lifecycle_before, 'active', '应记住撤回前是 active')
  env.cleanup()
  return 'withdrawn ← active（lifecycle_before=active）'
})

await check('LW-2', '从 active 撤回后再授权 → 回到 active，并清空记录', async () => {
  const env = freshEnv('2')
  const m = env.mind.memory.remember({ text: '再授权回到 active', gist: 'LW2', salience: 0.9, sensitivity: 'normal' })
  const w = env.mind.memory.withdraw({ id: m.data.id, reason: 'r' })
  const ok = env.mind.memory.reauthorize({ id: m.data.id, revokeEventIds: [w.data.eventId] })
  eq(ok.data.ok, true, '再授权应成功')
  const row = rowOf(env.mind.db, m.data.id)
  eq(row.lifecycle, 'active', '应回到 active')
  eq(row.lifecycle_before, null, '记录应被消费掉')
  env.cleanup()
  return 'withdrawn → active；lifecycle_before 已清空'
})

await check('LW-3', '从 archived 撤回：再授权回到 archived，而不是 active（§5.9 关键规则）', async () => {
  const env = freshEnv('3')
  const m = env.mind.memory.remember({ text: '先归档再撤回', gist: 'LW3', salience: 0.9, sensitivity: 'normal' })
  const a = env.mind.memory.forget({ id: m.data.id, action: 'archive' })
  assert(a.data?.ok !== false, `归档应成功：${JSON.stringify(a.data ?? a)}`)
  eq(rowOf(env.mind.db, m.data.id).lifecycle, 'archived', '归档后 L 轴')
  const w = env.mind.memory.withdraw({ id: m.data.id, reason: 'r' })
  eq(rowOf(env.mind.db, m.data.id).lifecycle_before, 'archived', '应记住撤回前是 archived')
  const ok = env.mind.memory.reauthorize({ id: m.data.id, revokeEventIds: [w.data.eventId] })
  eq(ok.data.ok, true, '再授权应成功')
  const row = rowOf(env.mind.db, m.data.id)
  eq(row.lifecycle, 'archived', '应回到 archived（不得被抬成 active）')
  env.cleanup()
  return 'archived → withdrawn → archived（未被抬成 active）'
})

await check('LW-4', '老库（版本 1、无该列）迁移后自动补列', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-mig-'))
  const file = path.join(root, 'mind.db')
  // 先按当前 schema 建库，再退回「旧库」形态
  const db1 = openAndMigrate({ file })
  const v = schemaVersion(db1)
  eq(v, VERSIONS.DB_SCHEMA_VERSION, `当前 schema 版本应为 ${VERSIONS.DB_SCHEMA_VERSION}`)
  try {
    db1.exec('ALTER TABLE memories DROP COLUMN lifecycle_before')
  } catch (error) {
    db1.close()
    throw new Error(`无法模拟旧库（DROP COLUMN 失败）：${error.message}`)
  }
  db1.exec('PRAGMA user_version = 1')
  db1.close()
  // 重新打开：迁移应把列补回来
  const db2 = openAndMigrate({ file })
  const cols = db2.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
  assert(cols.includes('lifecycle_before'), `迁移后应有 lifecycle_before，实际列：${cols.join(',')}`)
  eq(schemaVersion(db2), VERSIONS.DB_SCHEMA_VERSION, '迁移后版本应与常量一致')
  db2.close()
  fs.rmSync(root, { recursive: true, force: true })
  return 'v1（无列）→ v2（补上 lifecycle_before）'
})

await check('LW-5', 'restore 不负责撤回：撤回中的条目被跳过，L 轴不变', async () => {
  const env = freshEnv('5')
  const m = env.mind.memory.remember({ text: 'restore 不该处理撤回', gist: 'LW5', salience: 0.9, sensitivity: 'normal' })
  env.mind.memory.withdraw({ id: m.data.id, reason: 'r' })
  const r = env.mind.memory.restore({ ids: [m.data.id] })
  eq(r.data.restored.length, 0, '不应恢复成功')
  assert(r.data.skipped.length === 1, '应有一条被跳过')
  eq(rowOf(env.mind.db, m.data.id).lifecycle, 'withdrawn', 'L 轴应仍是 withdrawn')
  env.cleanup()
  return `restore 跳过撤回条目（原因：${r.data.skipped[0].reason}）`
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# D-033 撤回前生命周期验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
process.exit(summary.fail > 0 ? 1 : 0)
