#!/usr/bin/env node
/**
 * 回合 trace 落盘验收（TR 系列，§13.4）。
 *
 * 验证：每轮一条；不存原文；可读；可导出；可清理；幂等回合不重复写。
 *
 * 用法：node test/accept/traces.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recentTraces, readTrace, traceStats, purgeTraces, exportTraces } from '../../lib/sys/traces.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `tr-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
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

await check('TR-1', '每轮一条：两轮 → 两条，字段齐全', async () => {
  const e = env('1')
  e.mind.memory.remember({ text: '她喜欢樱花', gist: '樱花', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  e.mind.turn.begin({ text: '樱花', nowMs: T0 + 1000 })
  e.mind.turn.begin({ text: '嗯', nowMs: T0 + 2000 })
  eq(e.mind.db.prepare('SELECT COUNT(*) AS c FROM traces').get().c, 2, '应两条')
  const items = recentTraces(e.mind.db, { limit: 5 })
  const search = items.find((i) => i.gate === 'search')
  assert(search, '应有 search 轮的 trace')
  assert(Number(search.injected_chars) > 0, '应有注入字符数')
  e.cleanup()
  return '两轮两条，字段齐全'
})

await check('TR-2', '不存原文：query 只落哈希', async () => {
  const e = env('2')
  e.mind.turn.begin({ text: '樱花 的 秘密', nowMs: T0 })
  const row = e.mind.db.prepare('SELECT query_hash FROM traces LIMIT 1').get()
  assert(row?.query_hash, '应有哈希')
  assert(!String(row.query_hash).includes('樱花'), '不得含原文')
  e.cleanup()
  return row.query_hash.slice(0, 12)
})

await check('TR-3', '可按 id 读回：rejects 与 egress 都是结构化', async () => {
  const e = env('3')
  const t = e.mind.turn.begin({ text: '今天下午去图书室吗', nowMs: T0 })
  const trace = readTrace(e.mind.db, t.data.turnId)
  assert(trace, '应能读回')
  assert(Array.isArray(trace.rejects), 'rejects 应是数组')
  assert(trace.egress && Array.isArray(trace.egress.allowed), 'egress 应结构化')
  eq(trace.snapshot_id !== undefined, true, '应有 snapshot 字段')
  e.cleanup()
  return '读回成功'
})

await check('TR-4', '可清理：按时间删除', async () => {
  const e = env('4')
  e.mind.turn.begin({ text: '今天怎么样', nowMs: T0 })
  e.mind.turn.begin({ text: '还好吗', nowMs: T0 + 1000 })
  const r = purgeTraces(e.mind.db, { beforeMs: T0 + 5000 })
  eq(r.removed, 2, '应删两条')
  eq(traceStats(e.mind.db).count, 0, '应清零')
  e.cleanup()
  return `removed ${r.removed}`
})

await check('TR-5', '可导出：不含原文', async () => {
  const e = env('5')
  e.mind.turn.begin({ text: '樱花秘密', nowMs: T0 })
  const items = exportTraces(e.mind.db, { limit: 10 })
  assert(items.length === 1, '应一条')
  const text = JSON.stringify(items)
  assert(!text.includes('樱花秘密'), '导出不得含原文')
  e.cleanup()
  return '导出 1 条，无原文'
})

await check('TR-6', '幂等回合不重复写 trace', async () => {
  const e = env('6')
  e.mind.turn.begin({ text: '同一轮', idempotencyKey: 'tr-idem-1', nowMs: T0 })
  e.mind.turn.begin({ text: '同一轮', idempotencyKey: 'tr-idem-1', nowMs: T0 })
  eq(traceStats(e.mind.db).count, 1, '应只有一条')
  e.cleanup()
  return '幂等 → 1 条'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 回合 trace 验收（§13.4）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
