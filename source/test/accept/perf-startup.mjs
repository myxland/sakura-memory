#!/usr/bin/env node
/** 启动/库体积：3000 条记忆后重开卡库，测冷启动与文件大小。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-start-'))
const dataDir = path.join(root, 'd')
const T0 = Date.parse('2026-11-21T09:00:00+08:00')

await check('PERF-6', '3000 条记忆重开：冷启动 < 2s，库体积可读', async () => {
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  for (let i = 0; i < 3000; i += 1) mind.memory.remember({ text: `启动测试记忆 ${i}，内容足够长。`, gist: `启动${i}`, salience: 0.5, sensitivity: 'normal', nowMs: T0 + i })
  mind.close?.()
  const dbFile = path.join(dataDir, 'mind.db')
  const size = fs.statSync(dbFile).size
  const t = Date.now()
  const m2 = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const openMs = Date.now() - t
  assert(m2, '重开失败')
  assert(openMs < 2000, '冷启动超时 ' + openMs)
  assert(size > 0, '库体积')
  const rec = m2.memory.recall({ query: '启动2999', k: 3 })
  assert(rec.ok && (rec.data.hits ?? []).length > 0, '重开后搜索')
  m2.close?.()
  return `冷启动 ${openMs}ms / 库 ${Math.round(size / 1024)}KB`
})

fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 启动性能（PERF-START）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
