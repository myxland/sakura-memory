#!/usr/bin/env node
/** 性能基线（PERF-2）：300 条记忆下，注入/渲染不应卡死。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'
import { renderMemorySection } from '../../lib/sem/recall.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, cleanup() { try { mind.close?.() } catch {}; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('PERF-2', '300 条记忆：注入与渲染 < 3s', async () => {
  const e = env()
  const db = e.mind.db
  const stmt = db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
  for (let i = 0; i < 300; i += 1) stmt.run('p' + i, 'owner', 'user', 'episodic', '记忆 ' + i + ' 关于书店', 'heard', 'observed', 'active', 'none', new Date(T0 - i * 60000).toISOString())
  const t1 = Date.now()
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '书店' })
  const t2 = Date.now()
  assert(t2 - t1 < 3000, `buildInjection 太慢：${t2 - t1}ms`)
  const hits = []
  for (let i = 0; i < 20; i += 1) hits.push({ gist: '记忆 ' + i, created_at: new Date(T0).toISOString(), fade: { tier: 'gist' } })
  const t3 = Date.now()
  renderMemorySection(hits, { nowMs: T0 })
  assert(Date.now() - t3 < 200, 'renderMemorySection 太慢')
  eq(typeof inj.tail, 'string', 'tail')
  e.cleanup()
  return `${t2 - t1}ms`
})

await check('PERF-3', '3000 条记忆：注入 < 10s', async () => {
  const e = env()
  const db = e.mind.db
  const stmt = db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
  db.exec('BEGIN')
  for (let i = 0; i < 3000; i += 1) stmt.run('q' + i, 'owner', 'user', 'episodic', '长历史 ' + i + ' 关于' + (i % 10), 'heard', 'observed', 'active', 'none', new Date(T0 - i * 60000).toISOString())
  db.exec('COMMIT')
  const t1 = Date.now()
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '长历史' })
  const ms = Date.now() - t1
  assert(ms < 10000, '注入太慢：' + ms + 'ms')
  assert(typeof inj.tail === 'string', 'tail')
  e.cleanup()
  return ms + 'ms'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 性能（PERF）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
