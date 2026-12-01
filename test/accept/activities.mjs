#!/usr/bin/env node
/** 共同活动与边界（ACT/BOUND）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addActivity, updateActivity, listActivities, activityBrief } from '../../lib/self/activities.js'
import { addBoundary, removeBoundary, listBoundaries, boundaryBrief } from '../../lib/self/boundaries.js'
import { addEvent, completeEvent, listEvents, upcomingEvents, calendarBrief } from '../../lib/self/calendar.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'act-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('ACT-1', '一起做的事：不重复、可推进度', async () => {
  const e = env()
  const r = addActivity(e.db, { title: '一起看《魔卡少女樱》', kind: 'anime', nowMs: T0 })
  assert(r.ok, '加活动')
  addActivity(e.db, { title: '一起看《魔卡少女樱》', kind: 'anime', nowMs: T0 })
  eq(listActivities(e.db).length, 1, '不重复')
  updateActivity(e.db, { id: r.id, status: 'doing', progress: 40, nowMs: T0 })
  assert(activityBrief(e.db).includes('40%'), '进度：' + activityBrief(e.db))
  e.cleanup()
  return '活动'
})

await check('BOUND-1', '边界：加、去重、撤销后不再提', async () => {
  const e = env()
  const r = addBoundary(e.db, { text: '别问体重', kind: 'topic', nowMs: T0 })
  assert(r.ok, '加边界')
  addBoundary(e.db, { text: '别问体重', kind: 'topic', nowMs: T0 })
  eq(listBoundaries(e.db).filter((x) => x.active).length, 1, '去重')
  assert(boundaryBrief(e.db).includes('别问体重'), '注入串')
  removeBoundary(e.db, { id: r.id })
  eq(boundaryBrief(e.db), '', '撤销后不提')
  e.cleanup()
  return '边界'
})

await check('BOUND-2', '边界与活动都进注入', async () => {
  const e = env()
  addBoundary(e.db, { text: '别叫我宝宝', kind: 'call', nowMs: T0 })
  addActivity(e.db, { title: '一起听一张专辑', kind: 'music', nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗？' })
  const blob = String(inj.tail) + String(inj.state)
  assert(blob.includes('【边界】'), '边界注入：' + blob.slice(0, 160))
  assert(blob.includes('【一起在做】'), '活动注入：' + blob.slice(0, 200))
  e.cleanup()
  return '注入'
})

await check('CAL-1', '共享日历：今天/明天可见，完成即消失', async () => {
  const e = env()
  const today = new Date(T0).toISOString().slice(0, 10)
  const r1 = addEvent(e.db, { title: '一起吃饭', date: today, time: '19:00', nowMs: T0 })
  const r2 = addEvent(e.db, { title: '下周的事', date: '2026-12-01', nowMs: T0 })
  assert(r1.ok && r2.ok, '加事件')
  const up = upcomingEvents(e.db, { nowMs: T0, days: 1 })
  assert(up.some((x) => x.title === '一起吃饭'), '今天可见')
  assert(!up.some((x) => x.title === '下周的事'), '下周不出现')
  assert(calendarBrief(e.db, { nowMs: T0 }).includes('一起吃饭'), '注入')
  completeEvent(e.db, { id: r1.item.id })
  assert(!upcomingEvents(e.db, { nowMs: T0 }).some((x) => x.title === '一起吃饭'), '完成消失')
  e.cleanup()
  return '日历'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 共同活动/边界（ACT/BOUND）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
