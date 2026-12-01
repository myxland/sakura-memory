#!/usr/bin/env node
/** S5 通知与时间：到期、免打扰、稍后/忽略、去重。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { makePromise } from '../../lib/self/promises.js'
import { addCapsule } from '../../lib/self/capsule.js'
import { listVisibleNotices, snoozeNotice, dismissNotice } from '../../lib/self/notice-actions.js'
import { setQuietPrefs, inQuietHours } from '../../lib/self/notice-prefs.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-20T10:00:00+08:00')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-sim-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const db = mind.db

await check('SIM-5A', '到期提醒+胶囊进入通知，未到期不紧急', async () => {
  makePromise({ db, text: '到点吃药', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  makePromise({ db, text: '以后再说', dueAt: new Date(T0 + 86400000).toISOString(), nowMs: T0 })
  addCapsule(db, { text: '到时间的胶囊', openAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  const r = listVisibleNotices(db, { nowMs: T0 })
  assert(r.due >= 2, '应有 2 条到期：' + JSON.stringify(r.items))
  assert(r.items.some((x) => x.text.includes('到点吃药') && x.urgent), '提醒')
  assert(r.items.some((x) => x.kind === '胶囊'), '胶囊')
  return '到期聚合'
})

await check('SIM-5B', '免打扰只挡非紧急', async () => {
  setQuietPrefs(db, { enabled: true, start: 23, end: 7 })
  const night = T0 - 11 * 3600 * 1000
  assert(inQuietHours(db, { nowMs: night }), '1 点免打扰')
  makePromise({ db, text: '夜间到点', dueAt: new Date(night - 1000).toISOString(), nowMs: night })
  addCapsule(db, { text: '夜间胶囊', openAt: new Date(night - 1000).toISOString(), nowMs: night })
  const r = listVisibleNotices(db, { nowMs: night })
  assert(r.quiet === true, 'quiet 标记')
  assert(r.items.some((x) => x.urgent), '紧急保留')
  assert(!r.items.some((x) => x.text.includes('以后再说')), '非紧急隐藏')
  setQuietPrefs(db, { enabled: false, start: 23, end: 7 })
  assert(listVisibleNotices(db, { nowMs: night }).items.some((x) => x.text.includes('以后再说')), '关闭恢复')
  return '免打扰'
})

await check('SIM-5C', '稍后/忽略/去重', async () => {
  const before = listVisibleNotices(db, { nowMs: T0 })
  const item = before.items.find((x) => x.text.includes('到点吃药'))
  assert(item?.key, '通知 key')
  assert(snoozeNotice(db, { key: item.key, hours: 1, nowMs: T0 }).ok, '稍后')
  assert(!listVisibleNotices(db, { nowMs: T0 + 1000 }).items.some((x) => x.text.includes('到点吃药')), '稍后隐藏')
  assert(listVisibleNotices(db, { nowMs: T0 + 2 * 3600 * 1000 }).items.some((x) => x.text.includes('到点吃药')), '到点恢复')
  assert(dismissNotice(db, { key: item.key, nowMs: T0 }).ok, '忽略')
  assert(!listVisibleNotices(db, { nowMs: T0 }).items.some((x) => x.text.includes('到点吃药')), '忽略隐藏')
  makePromise({ db, text: '重复通知', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  makePromise({ db, text: '重复通知', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 + 1 })
  const dup = listVisibleNotices(db, { nowMs: T0 + 2 }).items.filter((x) => x.text === '重复通知')
  eq(dup.length, 1, '去重')
  return '稍后/忽略/去重'
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 通知与时间（S5）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
