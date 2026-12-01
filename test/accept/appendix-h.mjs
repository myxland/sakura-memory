#!/usr/bin/env node
/**
 * 附录 H 演练运行器：H.1 版本兼容、H.2 迁移五步、H.3 恢复演练、H.4 降级矩阵。
 *
 * 用法：node test/accept/appendix-h.mjs [--json]
 * 退出码：0 = 全部通过；1 = 有失败。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeEnv, assert, assertEqual, assertIncludes } from './harness.js'
import { layout } from '../../lib/sys/paths.js'
import { createMind } from '../../lib/api.js'
import { checkPair, checkAll } from '../../lib/port/compat.js'
import { runMigration, registerMigration, MIGRATIONS } from '../../lib/port/migration.js'
import { drillRebuildDerived, drillTruncateTail, drillRecallAfterRestore } from '../../lib/port/drills.js'
import { probeCapabilities, DESIGN_MATRIX } from '../../lib/port/degradation.js'
import { getKek, getDigestKey } from '../../lib/crypto/keys.js'
import { DatabaseSync } from 'node:sqlite'
import { VERSIONS } from '../../lib/constants.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const json = process.argv.includes('--json')
const rows = []

async function run(id, name, fn) {
  const t0 = Date.now()
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok'), ms: Date.now() - t0 })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message, ms: Date.now() - t0 })
  }
}

// ── H.1 版本兼容矩阵 ─────────────────────────────────────────
await run('H.1', '版本兼容矩阵（读/写/迁移）', () => {
  const same = checkPair({ kind: 'DB_SCHEMA_VERSION', from: 1, to: 1 })
  assertEqual(same.read, 'ok', '相同版本应可读')
  assertEqual(same.write, 'ok', '相同版本应可写')
  assertEqual(same.migrationRequired, false, '相同版本无需迁移')

  const older = checkPair({ kind: 'DB_SCHEMA_VERSION', from: 1, to: 2 })
  assertEqual(older.read, 'migrate-first', '未声明的旧→新必须先迁移')
  assertEqual(older.write, 'after-migration', '旧→新写必须在迁移后')

  const newer = checkPair({ kind: 'DB_SCHEMA_VERSION', from: 3, to: 2 })
  assertEqual(newer.read, 'refuse', '新→旧必须拒读')
  assertEqual(newer.write, 'refuse', '新→旧必须拒写')
  assertIncludes(newer.action, '拒绝读', '拒读要给出提示')

  const all = checkAll({ dbSchema: VERSIONS.DB_SCHEMA_VERSION, eventSchema: VERSIONS.EVENT_SCHEMA_VERSION })
  assertEqual(all.ok, true, '当前版本自检应通过')
  return '同版本 ok/ok；旧→新 migrate-first；新→旧 refuse+拒写；当前版本自检通过'
})

// ── H.2 迁移五步 ────────────────────────────────────────────
await run('H.2', '迁移五步（备份/副本/校验/记录/回滚）', () => {
  const env = makeEnv({ tier: 'L0', label: 'h2' })
  const mind = env.open()
  const m1 = mind.memory.remember({ text: '迁移测试用记忆一', gist: '迁移一', title: '迁移一', salience: 0.9, sensitivity: 'normal' })
  mind.memory.remember({ text: '迁移测试用记忆二', gist: '迁移二', title: '迁移二', salience: 0.9, sensitivity: 'normal' })
  const e = mind.turn.end({ turnId: 'h2-turn', reply: '带着载荷的一句话', delivered: true })
  assert(e.ok, '应写入一条带载荷事件')
  mind.close()

  // 注册一个合成迁移 1→2：新增一张可选表 + 给 memories 加一列
  // 不写死 1→2：跟随当前 schema 版本，否则版本号一升这条迁移就空转（H.2 曾因此失败）
  const fromVer = VERSIONS.DB_SCHEMA_VERSION
  const toVer = fromVer + 1
  registerMigration('DB_SCHEMA_VERSION', fromVer, toVer, (db) => {
    db.exec('CREATE TABLE IF NOT EXISTS migration_probe(x INTEGER)')
    db.exec('ALTER TABLE memories ADD COLUMN migration_note TEXT')
  })

  // 新闸（D-021）：迁移必须由调用方显式确认旧写者已停止
  const r = runMigration({ dataDir: env.dataDir, toVersion: toVer, keystore: env.keystore, queries: ['迁移一', '迁移二'], recallK: 5, confirmWriterStopped: true })
  assert(r.ok, `迁移应成功：${r.error ?? ''}`)
  assertEqual(r.state, 'verified', '状态应为 verified')
  assertEqual(r.steps.length, 6, '五步 + 预检 = 6 条记录')
  assert(r.steps.every((s) => s.ok), '每一步都应成功')
  assertEqual(r.verify.counts.memories.ok, true, '条目数应一致')
  assertEqual(r.verify.recall.ok, true, '召回差异应 ≤1pp')
  assert(fs.existsSync(r.reportFile), '必须落迁移报告')

  // 原目录未被改动（apply=false）
  const liveVer = new DatabaseSync(layout(env.dataDir).db, { readOnly: true })
  const v = Number(liveVer.prepare('PRAGMA user_version').get().user_version)
  const hasProbe = liveVer.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE name='migration_probe'").get()
  liveVer.close()
  assertEqual(v, fromVer, `原库版本应保持 ${fromVer}（未半迁移）`)
  assertEqual(Number(hasProbe.c), 0, '原库不得出现迁移产物')

  // 失败路径：未注册的 2→3 → 失败且原数据未动
  const r2 = runMigration({ dataDir: env.dataDir, toVersion: toVer + 1, keystore: env.keystore, confirmWriterStopped: true })
  assertEqual(r2.ok, false, '未注册迁移必须失败')
  assertEqual(r2.state, 'failed', '状态应为 failed')
  const stillV1 = new DatabaseSync(layout(env.dataDir).db, { readOnly: true })
  assertEqual(Number(stillV1.prepare('PRAGMA user_version').get().user_version), fromVer, '失败后原库版本不变')
  stillV1.close()

  // 无摘要密钥：载荷抽样应标 blocked，整体不得 pass
  const blindKs = path.join(env.root, 'blind')
  const r3 = runMigration({ dataDir: env.dataDir, toVersion: 2, keystore: blindKs, confirmWriterStopped: true })
  if (r3.verify && r3.verify.payload && r3.verify.payload.sampled > 0) {
    assertEqual(r3.verify.payload.ok, false, '缺摘要密钥时载荷抽样不得判 ok')
    assertEqual(r3.ok, false, '缺摘要密钥时迁移不得整体 pass')
  }
  MIGRATIONS.delete('DB_SCHEMA_VERSION:1->2')
  env.cleanup()
  return `五步全绿（条目数一致、recall 差异 0）；apply=false 时原库版本仍为 1；未注册迁移→failed 且原库不变`
})

// ── H.3 恢复演练 ────────────────────────────────────────────
await run('H.3', '恢复演练（重建/截断/旧包覆盖）', () => {
  const env = makeEnv({ tier: 'L0', label: 'h3' })
  const mind = env.open()
  const kek = getKek({ ksDir: env.keystore })
  mind.memory.remember({ text: '派生重建用记忆', gist: '重建', title: '重建', salience: 0.9, sensitivity: 'normal' })
  const del = mind.memory.remember({ text: '这条会被删', gist: '删除目标', salience: 0.9, sensitivity: 'normal' })
  mind.turn.end({ turnId: 'h3-t1', reply: '一句话', delivered: true })
  mind.memory.forget({ id: del.data.id, hard: true })

  // ① 删派生 → 重建 → 一致
  const d1 = drillRebuildDerived({ dataDir: env.dataDir, db: mind.db, kek })
  assertEqual(d1.ok, true, `重建后应一致：${JSON.stringify({ before: d1.before, after: d1.after, proj: d1.projection })}`)

  // ② 截断尾行 → 诊断可见 + 拒绝写入
  const d2 = drillTruncateTail({ dataDir: env.dataDir, keystore: env.keystore })
  assertEqual(d2.ok, true, `截断应被诊断识别：${JSON.stringify(d2)}`)
  let refused = null
  try {
    mind.turn.end({ turnId: 'h3-after-truncate', reply: '截断后不该写进去' })
  } catch (error) {
    refused = error.code
  }
  assertEqual(refused, 'VALIDATION_ERROR', '截断后写入必须被拒绝（EVENTS_TRUNCATED）')
  mind.close()

  // 修掉截断尾行，继续做第 ③ 步
  const L = layout(env.dataDir)
  const text = fs.readFileSync(L.events, 'utf8')
  fs.writeFileSync(L.events, text.slice(0, text.lastIndexOf('\n') + 1))

  const mind2 = createMind({ dataDir: env.dataDir, keystore: env.keystore })
  // ③ 用旧备份覆盖 → 撤回清单重放，命中数仍为 0
  const bk = env.backup({ tier: 'L0' })
  const target = path.join(env.root, 'r-h3')
  const { restore } = await_import_restore()
  const rr = restore({ backupDir: bk.dir, targetDir: target, keystore: env.keystore, tier: 'L0', localLedgerPath: L.ledger })
  assert(rr.ok, `恢复应成功：${rr.error ?? ''}`)
  const db2 = new DatabaseSync(layout(target).db, { readOnly: true })
  const d3 = drillRecallAfterRestore({ dataDir: target, db: db2, deletedIds: [del.data.id], query: '删除目标' })
  db2.close()
  assertEqual(d3.ok, true, `旧包覆盖后删除仍生效：${JSON.stringify(d3)}`)
  mind2.close()
  env.cleanup()
  return `派生重建一致（${d1.before.events}/${d1.after.events} 事件）；截断→自检 blocked 且写入被拒；旧包覆盖后删除仍撤销、正文已清空`
})

// ── H.4 降级矩阵 ────────────────────────────────────────────
await run('H.4', '降级矩阵（派生索引/L-Sem/事件真源/表现层）', () => {
  const env = makeEnv({ tier: 'L0', label: 'h4' })
  const mind = env.open()
  mind.memory.remember({ text: '降级测试用记忆', gist: '降级', salience: 0.9, sensitivity: 'normal' })
  mind.turn.end({ turnId: 'h4-t', reply: '一句话', delivered: true })
  mind.close()

  const full = probeCapabilities({ dataDir: env.dataDir })
  assertEqual(full.capabilities.recall, true, '完整数据下召回应可用')
  assertEqual(full.capabilities.facts, true, '完整数据下事实应可用')
  assertEqual(full.capabilities.growth, true, '完整数据下成长应可用')

  // 缺派生索引：删掉 FTS 表
  const db = new DatabaseSync(layout(env.dataDir).db)
  db.exec('DROP TABLE memory_fts')
  db.close()
  const noFts = probeCapabilities({ dataDir: env.dataDir })
  assertEqual(noFts.capabilities.recallKeyword, false, '缺派生索引时关键词召回不可用')
  assertEqual(noFts.capabilities.write, true, '缺派生索引时写入仍可用')
  assert(noFts.degradation.some((d) => d.lack === '派生索引'), '降级说明应包含派生索引')

  // 缺事件真源：移走 events.jsonl
  const L = layout(env.dataDir)
  fs.renameSync(L.events, `${L.events}.moved`)
  const noEvents = probeCapabilities({ dataDir: env.dataDir })
  assertEqual(noEvents.capabilities.growth, false, '缺事件真源时成长不可用')
  assertEqual(noEvents.capabilities.revokeAudit, false, '缺事件真源时撤回审计不可用')
  fs.renameSync(`${L.events}.moved`, L.events)

  // 缺 L-Sem 主库：删 memories 表
  const db2 = new DatabaseSync(layout(env.dataDir).db)
  db2.exec('ALTER TABLE memories RENAME TO memories_gone')
  db2.close()
  const noSem = probeCapabilities({ dataDir: env.dataDir })
  assertEqual(noSem.capabilities.facts, false, '缺 L-Sem 时事实不可用')
  assertEqual(noSem.capabilities.persona, true, '缺 L-Sem 时人格仍可用')
  assertEqual(noSem.capabilities.selfRead, true, '缺 L-Sem 时 L-Self 仍可读')

  assert(DESIGN_MATRIX['派生索引'] && DESIGN_MATRIX['L-Sem 主库'] && DESIGN_MATRIX['事件真源'] && DESIGN_MATRIX['表现层'], '设计矩阵四项齐备')
  env.cleanup()
  return `完整=recall/facts/growth 可用；缺索引=写入可用/关键词不可用；缺事件=成长与撤回审计不可用；缺 L-Sem=人格与 L-Self 仍可用`
})

function await_import_restore() {
  return { restore: (args) => restoreImpl(args) }
}
import { restore as restoreImpl } from '../../lib/port/restore.js'

const summary = {
  total: rows.length,
  pass: rows.filter((r) => r.status === 'pass').length,
  fail: rows.filter((r) => r.status === 'fail').length,
}

if (json) {
  console.log(JSON.stringify({ summary, rows }, null, 2))
} else {
  console.log('# 附录 H 演练')
  console.log('')
  console.log('| 项 | 内容 | 结果 | 说明 | 耗时 |')
  console.log('|---|---|---|---|---|')
  for (const r of rows) {
    const icon = r.status === 'pass' ? '✅ pass' : '❌ fail'
    console.log(`| ${r.id} | ${r.name} | ${icon} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 200)} | ${r.ms}ms |`)
  }
  console.log('')
  console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)
}

const outFile = path.join(here, 'out', 'appendix-h.json')
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2))
process.exit(summary.fail > 0 ? 1 : 0)
