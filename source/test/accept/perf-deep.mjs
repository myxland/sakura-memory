#!/usr/bin/env node
/** C 性能深入：10000 记忆注入/搜索 + 1000 条房间消息。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'
import { createRoom, postMessage, getRoom } from '../../lib/world/rooms.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-deep-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const T0 = Date.parse('2026-11-21T09:00:00+08:00')

await check('PERF-4', '10000 条记忆：写入/注入/搜索', async () => {
  const start = Date.now()
  for (let i = 0; i < 10000; i += 1) {
    const r = mind.memory.remember({ text: `第 ${i} 条性能记忆，内容足够长，用于压力测试。`, gist: `性能${i}`, title: '性能', salience: 0.5, sensitivity: 'normal', nowMs: T0 + i })
    assert(r.ok, '写入失败 ' + i)
  }
  const writeMs = Date.now() - start
  const t1 = Date.now()
  const inj = buildInjection(mind, { identity: { name: '她' }, query: '性能' })
  const injMs = Date.now() - t1
  const t2 = Date.now()
  const rec = mind.memory.recall({ query: '性能9999', k: 5 })
  const recMs = Date.now() - t2
  assert(inj.tail || inj.state, '注入为空')
  assert(rec.ok && (rec.data.hits ?? []).length > 0, '搜索无结果')
  assert(injMs < 5000, '注入超时 ' + injMs)
  assert(recMs < 3000, '搜索超时 ' + recMs)
  return `写 ${writeMs}ms / 注入 ${injMs}ms / 搜 ${recMs}ms`
})

await check('PERF-5', '1000 条房间消息：追加/读取', async () => {
  const dir = path.join(root, 'room')
  const made = createRoom(dir, { name: '性能房', participants: ['c1'], nowMs: T0 })
  const t1 = Date.now()
  for (let i = 0; i < 1000; i += 1) {
    const r = postMessage(dir, { roomId: made.room.id, sender: { kind: 'user', id: 'u' }, text: '消息 ' + i, nowMs: T0 + i })
    assert(r.ok, '消息失败 ' + i)
  }
  const writeMs = Date.now() - t1
  const t2 = Date.now()
  const room = getRoom(dir, made.room.id)
  const readMs = Date.now() - t2
  assert(room.messages.length === 1000, '消息数 ' + room.messages.length)
  assert(writeMs < 15000, '写入超时 ' + writeMs)
  assert(readMs < 3000, '读取超时 ' + readMs)
  return `写 ${writeMs}ms / 读 ${readMs}ms`
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 性能深入（PERF-DEEP）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
