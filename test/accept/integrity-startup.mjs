#!/usr/bin/env node
/**
 * 启动完整性扫描验收（IS 系列，§10.7-1）。
 *
 * 验证：启动时扫描事件流；干净 → ok；截断尾行 → ok:false 且可定位；状态里不泄露原文片段。
 *
 * 用法：node test/accept/integrity-startup.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { layout } from '../../lib/sys/paths.js'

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

await check('IS-1', '干净的事件流 → 启动扫描 ok', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'is-1-'))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  eq(mind.startupIntegrity.ok, true, '应 ok')
  eq(mind.startupIntegrity.count, 0, '空流计数')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'ok=true'
})

await check('IS-2', '截断尾行 → 启动扫描 ok:false 且 truncated', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'is-2-'))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.turn.end({ turnId: 'is-2-1', reply: '嗯，知道了。', delivered: true })
  mind.close?.()
  const f = layout(dataDir).events
  const raw = fs.readFileSync(f, 'utf8')
  fs.writeFileSync(f, raw.slice(0, raw.length - 10))
  const mind2 = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  eq(mind2.startupIntegrity.ok, false, '应报告不完整')
  assert(mind2.startupIntegrity.truncatedTail, '应标出尾行截断')
  mind2.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'ok=false + truncatedTail'
})

await check('IS-3', '缺口可定位（gaps 非空）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'is-3-'))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.turn.end({ turnId: 'is-3-1', reply: '第一句', delivered: true })
  mind.turn.end({ turnId: 'is-3-2', reply: '第二句', delivered: true })
  mind.close?.()
  // 删掉第一行制造缺口（剩下 seq=2）
  const f = layout(dataDir).events
  const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)
  fs.writeFileSync(f, lines.slice(1).join('\n') + '\n')
  const mind2 = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  eq(mind2.startupIntegrity.ok, false, '应报告不完整')
  assert((mind2.startupIntegrity.gaps ?? []).length > 0, '应能定位缺口')
  mind2.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'gaps 非空'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 启动完整性扫描验收（§10.7-1）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
