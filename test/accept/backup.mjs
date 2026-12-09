#!/usr/bin/env node
/**
 * 备份/恢复验收（BK 系列，§10.1 / §10.2）。
 *
 * 验证：清单五字段 + 清单哈希；事件流先封存；自动备份间隔；排除项；重置；恢复演练。
 *
 * 用法：node test/accept/backup.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createBackup, verifyBackup, listBackups, ensureAutoBackup, resetDataDir } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'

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

const T0 = Date.parse('2026-11-18T12:00:00+08:00')
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `bk-${label}-`))
  const dataDir = path.join(root, 'd')
  const keystore = path.join(root, 'k')
  const mind = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong' })
  mind.memory.remember({ text: '备份测试：她喜欢樱花', gist: '樱花', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  mind.turn.end({ turnId: 'bk-turn-1', reply: '嗯，知道了。', delivered: true })
  return {
    root,
    dataDir,
    keystore,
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

await check('BK-1', '清单五字段 + 清单哈希 + 事件封存边界', async () => {
  const e = env('1')
  const b = createBackup({ dataDir: e.dataDir, freshnessTier: 'L0', nowMs: T0 })
  assert(b.ok, `备份应成功：${b.error ?? ''}`)
  const m = b.manifest
  eq(m.list_version, 1, 'list_version')
  assert(m.manifest_hash, '应有 manifest_hash')
  assert(typeof m.cut?.events_last_sequence === 'number', 'events_last_sequence')
  assert(typeof m.cut?.events_bytes === 'number', 'events_bytes')
  assert(m.cut.events_bytes > 0, '事件应有内容')
  const verify = verifyBackup(b.dir)
  assert(verify.ok, `校验应通过：${verify.errors.join('; ')}`)
  const eventsCopy = path.join(b.dir, 'events.jsonl')
  eq(fs.statSync(eventsCopy).size, m.cut.events_bytes, '备份里的事件文件应恰好是封存长度')
  assert(listBackups(path.join(e.dataDir, 'backups')).length === 1, '应列出 1 份')
  e.cleanup()
  return `events_bytes=${m.cut.events_bytes}`
})

await check('BK-2', '清单被改动 → 校验失败', async () => {
  const e = env('2')
  const b = createBackup({ dataDir: e.dataDir, freshnessTier: 'L0', nowMs: T0 })
  assert(b.ok, '备份应成功')
  const mp = path.join(b.dir, 'manifest.json')
  const m = JSON.parse(fs.readFileSync(mp, 'utf8'))
  m.counts.events = Number(m.counts.events) + 100
  fs.writeFileSync(mp, JSON.stringify(m, null, 2))
  const v = verifyBackup(b.dir)
  eq(v.ok, false, '应失败')
  assert(v.errors.some((x) => x.includes('清单哈希')), `错误应是哈希不符：${v.errors.join('; ')}`)
  e.cleanup()
  return '篡改被检出'
})

await check('BK-3', '自动备份：24h 内不重复，过期再备', async () => {
  const e = env('3')
  const first = ensureAutoBackup({ dataDir: e.dataDir, nowMs: T0 })
  eq(first.created, true, '首次应创建')
  const second = ensureAutoBackup({ dataDir: e.dataDir, nowMs: T0 + 3600 * 1000 })
  eq(second.created, false, '1 小时内不应重复')
  eq(second.reason, 'fresh', '原因')
  const third = ensureAutoBackup({ dataDir: e.dataDir, nowMs: T0 + 25 * 3600 * 1000 })
  eq(third.created, true, '25 小时后应再备')
  eq(listBackups(path.join(e.dataDir, 'backups')).length, 2, '应有 2 份')
  e.cleanup()
  return '1h 跳过 / 25h 新建'
})

await check('BK-4', '排除项：载荷与锁文件不进备份，KEK 不进清单', async () => {
  const e = env('4')
  fs.mkdirSync(path.join(e.dataDir, 'payloads'), { recursive: true })
  fs.writeFileSync(path.join(e.dataDir, 'payloads', 'x.bin'), 'plaintext-payload')
  fs.writeFileSync(path.join(e.dataDir, '.writer.lock'), 'lock')
  const b = createBackup({ dataDir: e.dataDir, freshnessTier: 'L0', nowMs: T0 })
  assert(b.ok, '备份应成功')
  assert(!fs.existsSync(path.join(b.dir, 'payloads', 'x.bin')), '载荷不得进备份')
  assert(!fs.existsSync(path.join(b.dir, '.writer.lock')), '锁文件不得进备份')
  eq(b.manifest.credentials.kek_included, false, 'KEK 不得进清单')
  assert(b.manifest.skipped.some((s) => s.path.startsWith('payloads/')), '应记录跳过原因')
  e.cleanup()
  return `跳过 ${b.manifest.skipped.length} 项`
})

await check('BK-5', '重置：必须显式确认，数据目录整体移走', async () => {
  const e = env('5')
  const bad = resetDataDir({ dataDir: e.dataDir, confirm: 'yes', nowMs: T0 })
  eq(bad.ok, false, '未确认应拒绝')
  eq(bad.reason, 'confirm_required', '原因')
  assert(fs.existsSync(e.dataDir), '拒绝时不应动目录')
  e.mind.close?.()
  const ok = resetDataDir({ dataDir: e.dataDir, confirm: e.dataDir, nowMs: T0 })
  assert(ok.ok, `重置应成功：${ok.reason ?? ''}`)
  assert(!fs.existsSync(e.dataDir), '原目录应被移走')
  assert(fs.existsSync(ok.movedTo), '移到的目录应存在')
  e.cleanup()
  return `移到 ${path.basename(ok.movedTo)}`
})

await check('BK-6', '恢复演练：L0 显式降级，dry-run 不切换', async () => {
  const e = env('6')
  const b = createBackup({ dataDir: e.dataDir, freshnessTier: 'L0', nowMs: T0 })
  assert(b.ok, '备份应成功')
  const target = path.join(e.root, 'restored')
  const r = restore({ backupDir: b.dir, targetDir: target, keystore: e.keystore, tier: 'L0', allowDegrade: true, confirmDegrade: true, dryRun: true, nowMs: T0 + 1000 })
  assert(r.status === 'restored', `应进入 restored，实际 ${r.status}：${r.error ?? ''}`)
  assert(['pass', 'pass_with_quarantine'].includes(r.overall), `overall=${r.overall}`)
  eq(fs.existsSync(path.join(target, 'mind.db')), false, 'dry-run 不应切换目标')
  e.cleanup()
  return `overall=${r.overall}，dry-run 未切换`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 备份/恢复验收（§10）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
