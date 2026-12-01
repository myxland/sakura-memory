#!/usr/bin/env node
/**
 * 事件流容量上限验收（CP 系列，§10.7-3）。
 *
 * 验证：80% 告警、100% 拒绝写入；字节与事件数两条线都生效。
 *
 * 用法：node test/accept/capacity.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eventCapacity, appendEvent } from '../../lib/self/eventlog.js'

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

function tmp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-'))
  return { root, file: path.join(root, 'events.jsonl') }
}
const validEvent = (ref) => ({ type: 'utterance', source: 'agent', payload_ref: ref, payload_kind: 'enc', payload_commit_seq: 1, refs: [] })

await check('CP-1', '空文件 → ok', async () => {
  const { root, file } = tmp()
  const c = eventCapacity(file)
  eq(c.ok, true, 'ok')
  eq(c.level, 'ok', '档位')
  eq(c.bytes, 0, '字节')
  fs.rmSync(root, { recursive: true, force: true })
  return '空文件 ok'
})

await check('CP-2', '正常追加 → ok 且返回容量快照', async () => {
  const { root, file } = tmp()
  const r = appendEvent(file, validEvent('p_1'))
  eq(r.ok, true, '追加成功')
  eq(r.capacity.level, 'ok', '档位')
  assert(r.capacity.bytes >= 0, '应有字节数')
  fs.rmSync(root, { recursive: true, force: true })
  return '追加成功 + capacity'
})

await check('CP-3', '字节到 100% → 拒绝写入（capacity_full）', async () => {
  const { root, file } = tmp()
  appendEvent(file, validEvent('p_1'))
  const r = appendEvent(file, validEvent('p_2'), { capBytes: 1 })
  eq(r.ok, false, '应拒绝')
  eq(r.reason, 'capacity_full', '原因')
  fs.rmSync(root, { recursive: true, force: true })
  return 'capacity_full'
})

await check('CP-4', '字节到 80% → 告警档（warn）', async () => {
  const { root, file } = tmp()
  appendEvent(file, validEvent('p_1'))
  const size = fs.statSync(file).size
  const c = eventCapacity(file, { capBytes: Math.ceil(size / 0.85) })
  eq(c.ok, true, '仍可写')
  eq(c.level, 'warn', '档位应是 warn')
  fs.rmSync(root, { recursive: true, force: true })
  return `ratio=${c.ratio}`
})

await check('CP-5', '事件数到 100% → 拒绝', async () => {
  const { root, file } = tmp()
  appendEvent(file, validEvent('p_1'))
  const c = eventCapacity(file, { count: 2, hardCount: 1 })
  eq(c.ok, false, '应拒绝')
  eq(c.level, 'full', '档位')
  fs.rmSync(root, { recursive: true, force: true })
  return 'full'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 事件流容量上限验收（§10.7-3）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
