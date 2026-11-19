#!/usr/bin/env node
/** 未闭环话题（LOOP）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { detectOpenLoop, listOpenLoops, addOpenLoop, closeOpenLoop, openLoopBrief } from '../../lib/self/openloops.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('LOOP-1', '识别「回头聊」，记话题', async () => {
  const e = env()
  const f = detectOpenLoop('那个工作的事回头聊吧')
  assert(f && f.topic.includes('工作'), '识别：' + JSON.stringify(f))
  e.mind.observeUserQuery('那个工作的事回头聊吧')
  const all = listOpenLoops(e.db)
  assert(all.length === 1 && all[0].status === 'open', '入库：' + JSON.stringify(all))
  e.cleanup()
  return all[0].topic
})

await check('LOOP-2', '同一话题不重复；聊完可关闭', async () => {
  const e = env()
  e.mind.observeUserQuery('工作的事回头聊')
  e.mind.observeUserQuery('工作的事回头聊')
  eq(listOpenLoops(e.db).filter((x) => x.status === 'open').length, 1, '不重复')
  const id = listOpenLoops(e.db)[0].id
  closeOpenLoop(e.db, { id, nowMs: T0 })
  eq(listOpenLoops(e.db)[0].status, 'closed', '已关闭')
  e.cleanup()
  return '关闭'
})

await check('LOOP-3', '超过 12 小时才提一次，进注入', async () => {
  const e = env()
  addOpenLoop(e.db, { topic: '上次说的那本书', trigger: '回头聊', nowMs: T0 - 13 * 3600_000 })
  const brief = openLoopBrief(e.db, { nowMs: T0 })
  assert(brief.includes('还没聊完') && brief.includes('那本书'), '提示：' + brief)
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  assert((String(inj.tail) + String(inj.state)).includes('还没聊完'), '注入：' + String(inj.tail).slice(0, 160))
  const fresh = openLoopBrief(e.db, { nowMs: T0 - 13 * 3600_000 + 1000 })
  eq(fresh, '', '太新不提')
  e.cleanup()
  return '时机'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 未闭环话题（LOOP）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
