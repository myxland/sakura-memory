#!/usr/bin/env node
/** S7 数据演练：备份、篡改检测、恢复、诊断包、限流。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createBackup, verifyBackup, restoreBackup } from '../../lib/port/backup.js'
import { buildDiagnosticsPack, dataCheck } from '../../lib/port/diag-pack.js'
import { take, resetRateLimits } from '../../lib/sys/rate-limit.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-20T10:00:00+08:00')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drill-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const dataDir = mind.dataDir

await check('SIM-7A', '备份→篡改→校验失败→恢复新目录', async () => {
  mind.memory.remember({ text: '备份演练记忆', gist: '备份演练记忆', salience: 0.8, sensitivity: 'normal' })
  const made = createBackup({ dataDir, destRoot: path.join(dataDir, 'backups'), nowMs: T0 })
  assert(made.ok, '备份：' + JSON.stringify(made).slice(0, 160))
  assert(verifyBackup(made.dir).ok, '初始校验应通过')
  const target = (verifyBackup(made.dir).manifest.files ?? []).find((f) => f.path !== 'mind.db')
  if (target) fs.appendFileSync(path.join(made.dir, target.path), '\nTAMPER')
  assert(verifyBackup(made.dir).ok === false, '篡改后应失败')
  // 用未篡改的备份恢复：重新做一份
  const good = createBackup({ dataDir, destRoot: path.join(dataDir, 'backups'), nowMs: T0 + 1000 })
  const dest = path.join(root, 'restored')
  const r = restoreBackup({ dir: good.dir, destDir: dest, nowMs: T0 })
  assert(r.ok && r.restored.length > 0, '恢复：' + JSON.stringify(r))
  assert(fs.existsSync(path.join(dest, 'mind.db')), '恢复后应有 mind.db')
  return '备份/篡改/恢复'
})

await check('SIM-7B', '诊断包不含正文，数据自检给版本', async () => {
  const pack = buildDiagnosticsPack({ dataDir, cards: [], nowMs: T0 })
  assert(pack.ok && pack.app && !JSON.stringify(pack).includes('备份演练记忆'), '诊断包泄露正文')
  const check = dataCheck({ dataDir, cards: [], expectedVersion: 18 })
  assert(check.actual >= 18, '版本：' + JSON.stringify(check))
  return '诊断/自检'
})

await check('SIM-7C', '限流窗口拒绝与恢复', async () => {
  resetRateLimits()
  assert(take('drill', { limit: 2, windowMs: 1000, nowMs: 0 }).ok, '1')
  assert(take('drill', { limit: 2, windowMs: 1000, nowMs: 1 }).ok, '2')
  assert(take('drill', { limit: 2, windowMs: 1000, nowMs: 2 }).ok === false, '超限')
  assert(take('drill', { limit: 2, windowMs: 1000, nowMs: 1002 }).ok, '过期')
  resetRateLimits()
  return '限流'
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 数据演练（S7）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
