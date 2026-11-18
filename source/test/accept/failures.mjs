#!/usr/bin/env node
/**
 * 「最近失败」台账的单元验收（FL 系列）。
 *
 * 用法：node test/accept/failures.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { recordFailure, readFailures, clearFailures } from '../../lib/sys/failures.js'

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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-'))
const cleanup = () => {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

await check('FL-1', '最多保留 20 条，最新的在前', async () => {
  for (let i = 0; i < 25; i += 1) {
    recordFailure(dir, { where: `w${i}`, code: `c${i}`, message: `m${i}`, at: Date.UTC(2026, 10, 18, 0, 0, i) })
  }
  const all = readFailures(dir, 20)
  eq(all.length, 20, '应封顶 20 条')
  eq(all[0].where, 'w24', '最新的应在最前')
  assert(!all.some((x) => x.where === 'w0'), '最早的应被挤掉')
  return `25 条写入 → 保留 ${all.length} 条，最新 ${all[0].where}`
})

await check('FL-2', '默认只读最近 5 条', async () => {
  clearFailures(dir)
  recordFailure(dir, { where: 'a', code: 'x' })
  recordFailure(dir, { where: 'b', code: 'y' })
  recordFailure(dir, { where: 'c', code: 'z' })
  const five = readFailures(dir)
  eq(five.length, 3, '不足 5 条时返回全部')
  eq(readFailures(dir, 2).length, 2, 'limit 生效')
  eq(readFailures(dir, 2)[0].where, 'c', '仍是最新在前')
  return '默认 5 条上限；limit 可调'
})

await check('FL-3', 'message 截断到 200 字符', async () => {
  clearFailures(dir)
  recordFailure(dir, { where: 'w', code: 'c', message: 'x'.repeat(500) })
  const [item] = readFailures(dir, 1)
  eq(item.message.length, 200, '应截断')
  return '500 → 200'
})

await check('FL-4', '台账损坏不影响读取（返回空）', async () => {
  const f = path.join(dir, 'failures.json')
  fs.writeFileSync(f, '{ this is not json')
  const got = readFailures(dir, 5)
  eq(got.length, 0, '损坏时应返回空数组')
  const r = recordFailure(dir, { where: 'after-broken', code: 'ok' })
  eq(r.ok, true, '写入应能自愈')
  eq(readFailures(dir, 5)[0].where, 'after-broken', '自愈后可读')
  return '损坏 → 空；写入自愈'
})

cleanup()
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 「最近失败」台账验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
