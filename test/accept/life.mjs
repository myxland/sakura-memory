#!/usr/bin/env node
/** 离线生活（LIFE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { dailyLife, lifeBrief, recordLife } from '../../lib/self/life.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'life-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('LIFE-1', '同一天稳定，不同天不同', async () => {
  const e = env()
  const a = dailyLife(e.db, { name: '小樱', nowMs: T0 })
  const b = dailyLife(e.db, { name: '小樱', nowMs: T0 + 60_000 })
  eq(a.text, b.text, '同一天')
  const c = dailyLife(e.db, { name: '小樱', nowMs: T0 + 86400_000 })
  assert(c.text !== a.text, '隔天换一条：' + a.text + ' / ' + c.text)
  e.cleanup()
  return '稳定/变化'
})

await check('LIFE-2', '注入是一句「今天」，不写重要事实', async () => {
  const e = env()
  const brief = lifeBrief(e.db, { name: '知世', nowMs: T0 })
  assert(brief.startsWith('【今天】') && brief.length < 40, '短句：' + brief)
  e.cleanup()
  return brief
})

await check('LIFE-3', '生活事件可入库，标 offscreen', async () => {
  const e = env()
  const r = recordLife(e.db, { text: '傍晚出去走了走', nowMs: T0 })
  assert(r.ok, '入库')
  const row = e.db.prepare('SELECT detail, origin FROM memories WHERE id = ?').get(r.id)
  eq(row.detail, 'offscreen', '标 offscreen')
  eq(row.origin, 'inferred', '来源')
  e.cleanup()
  return 'offscreen'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 离线生活（LIFE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
