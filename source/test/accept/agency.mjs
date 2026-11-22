#!/usr/bin/env node
/** 记忆温度、主动性预算、短期目标（AGENCY）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { temperatureOf, temperatureReport, archiveCold, warmMemory } from '../../lib/sem/temperature.js'
import { shouldReachOut, noteReachOut, addGoal, listGoals, completeGoal, dueGoals } from '../../lib/self/goals.js'
import { listReminders, dueReminders } from '../../lib/self/reminders.js'
import { makePromise } from '../../lib/self/promises.js'
import { listNotices } from '../../lib/self/notices.js'
import { addDraft, listDrafts, decideDraft } from '../../lib/self/drafts.js'
import { listVisibleNotices, snoozeNotice, dismissNotice } from '../../lib/self/notice-actions.js'
import { setQuietPrefs, inQuietHours } from '../../lib/self/notice-prefs.js'
import { addCapsule } from '../../lib/self/capsule.js'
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agency-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}
function seed(db, id, createdAt) {
  db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, 'owner', 'user', 'episodic', 'g' + id, 'heard', 'observed', 'active', 'none', new Date(createdAt).toISOString())
}

await check('TEMP-1', '温度：7 天内热、30 天内温、更久冷', async () => {
  assert(temperatureOf({ created_at: new Date(T0).toISOString() }, { nowMs: T0 }) === 'hot', '热')
  assert(temperatureOf({ created_at: new Date(T0 - 10 * 86400000).toISOString() }, { nowMs: T0 }) === 'warm', '温')
  assert(temperatureOf({ created_at: new Date(T0 - 90 * 86400000).toISOString() }, { nowMs: T0 }) === 'cold', '冷')
  return '温度'
})

await check('TEMP-2', '可归档冷记忆，也可重新加热', async () => {
  const e = env()
  seed(e.db, 'cold1', T0 - 90 * 86400000)
  const r = temperatureReport(e.db, { nowMs: T0 })
  assert(r.cold >= 1 && r.coldest.length >= 1, '应有冷记忆')
  const a = archiveCold(e.db, 'cold1')
  eq(a.changed, 1, '归档')
  const w = warmMemory(e.db, 'cold1', { nowMs: T0 })
  assert(w.ok, '加热')
  e.cleanup()
  return '归档/加热'
})

await check('INIT-1', '主动预算：一天最多两次、间隔 4 小时', async () => {
  const e = env()
  eq(shouldReachOut(e.db, { nowMs: T0 }).ok, true, '第一次可以')
  noteReachOut(e.db, { nowMs: T0 })
  eq(shouldReachOut(e.db, { nowMs: T0 + 1000 }).reason, 'too_soon', '太快')
  eq(shouldReachOut(e.db, { nowMs: T0 + 5 * 3600000 }).ok, true, '隔 5 小时可以')
  noteReachOut(e.db, { nowMs: T0 + 5 * 3600000 })
  eq(shouldReachOut(e.db, { nowMs: T0 + 10 * 3600000 }).reason, 'daily_budget_used', '一天两次用完')
  e.cleanup()
  return '预算'
})

await check('GOAL-1', '短期目标：加、列、完成', async () => {
  const e = env()
  const r = addGoal(e.db, { text: '这周学会做松饼', nowMs: T0 })
  assert(r.ok, '加目标')
  eq(listGoals(e.db).length, 1, '列表')
  const d = completeGoal(e.db, { id: r.goal.id })
  assert(d.ok && d.goal.done, '完成')
  e.cleanup()
  return '目标'
})

await check('GOAL-2', '目标进注入；过期的要承认', async () => {
  const e = env()
  addGoal(e.db, { text: '这周学会做松饼', dueAt: new Date(T0 + 30 * 86400000).toISOString(), nowMs: T0 })
  let inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  assert((String(inj.tail) + String(inj.state)).includes('【她想做的】'), '进行中')
  addGoal(e.db, { text: '周一给他带书', dueAt: new Date(T0 - 86400000).toISOString(), nowMs: T0 + 1000 })
  inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  assert((String(inj.tail) + String(inj.state)).includes('没做到要承认'), '过期承认')
  e.cleanup()
  return '注入'
})

await check('TEMP-3', '冷记忆默认不进注入；被线索点到可捞回', async () => {
  const old = new Date(T0 - 90 * 86400000).toISOString()
  eq(renderMemorySection([{ gist: '很久以前的小事', created_at: old }], { nowMs: T0 }), '', '冷记忆不注入')
  const cue = renderMemorySection([{ gist: '很久以前的小事', created_at: old, cue: true }], { nowMs: T0 })
  assert(cue.includes('很久以前'), '线索可捞：' + cue)
  return '冷过滤'
})

await check('GOAL-DUE-1', '到点未完成的目标可列出', async () => {
  const e = env()
  addGoal(e.db, { text: '周一给他带书', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  addGoal(e.db, { text: '以后再说', dueAt: new Date(T0 + 86400000).toISOString(), nowMs: T0 })
  const due = dueGoals(e.db, { nowMs: T0 })
  eq(due.length, 1, '一条到点')
  assert(due[0].text.includes('带书'), '内容')
  e.cleanup()
  return '到点'
})

await check('REMIND-1', '提醒清单：到点承诺/目标排前面', async () => {
  const e = env()
  makePromise({ db: e.db, text: '提醒他吃药', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  addGoal(e.db, { text: '交周报', dueAt: new Date(T0 - 2000).toISOString(), nowMs: T0 })
  const all = listReminders(e.db, { nowMs: T0 })
  assert(all.length >= 2 && all[0].due, '清单：' + JSON.stringify(all))
  assert(dueReminders(e.db, { nowMs: T0 }).length >= 2, '到点')
  e.cleanup()
  return '提醒'
})

await check('NOTICE-1', '通知中心聚合提醒与胶囊', async () => {
  const e = env()
  makePromise({ db: e.db, text: '提醒他吃药', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  addCapsule(e.db, { text: '到时间了', openAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  const r = listNotices(e.db, { nowMs: T0 })
  assert(r.items.some((x) => x.kind === '提醒') && r.items.some((x) => x.kind === '胶囊'), '聚合：' + JSON.stringify(r))
  assert(r.due >= 2, '到期计数')
  e.cleanup()
  return '通知'
})

await check('NOTICE-2', '通知可稍后/忽略', async () => {
  const e = env()
  makePromise({ db: e.db, text: '提醒他吃药', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  const first = listVisibleNotices(e.db, { nowMs: T0 })
  assert(first.items.length === 1 && first.items[0].key, '通知：' + JSON.stringify(first))
  const key = first.items[0].key
  assert(snoozeNotice(e.db, { key, hours: 1, nowMs: T0 }).ok, '稍后')
  assert(listVisibleNotices(e.db, { nowMs: T0 }).items.length === 0, '稍后隐藏')
  assert(listVisibleNotices(e.db, { nowMs: T0 + 2 * 3600 * 1000 }).items.length === 1, '到点恢复')
  assert(dismissNotice(e.db, { key, nowMs: T0 }).ok, '忽略')
  assert(listVisibleNotices(e.db, { nowMs: T0 }).items.length === 0, '忽略隐藏')
  e.cleanup()
  return '稍后/忽略'
})

await check('QUIET-1', '免打扰只挡非紧急通知', async () => {
  const e = env()
  setQuietPrefs(e.db, { enabled: true, start: 23, end: 7 })
  const night = T0 - 11 * 3600 * 1000
  assert(inQuietHours(e.db, { nowMs: night }), '1 点应在免打扰')
  makePromise({ db: e.db, text: '不紧急的事', dueAt: new Date(night + 86400000).toISOString(), nowMs: night })
  makePromise({ db: e.db, text: '到点的事', dueAt: new Date(night - 1000).toISOString(), nowMs: night })
  const r = listVisibleNotices(e.db, { nowMs: night })
  assert(r.quiet === true, 'quiet 标记')
  assert(r.items.some((x) => x.text.includes('到点的事')), '紧急保留')
  assert(!r.items.some((x) => x.text.includes('不紧急的事')), '非紧急隐藏')
  setQuietPrefs(e.db, { enabled: false, start: 23, end: 7 })
  assert(listVisibleNotices(e.db, { nowMs: night }).items.some((x) => x.text.includes('不紧急的事')), '关闭后恢复')
  e.cleanup()
  return '免打扰'
})

await check('DRAFT-1', '主动消息草稿：可发/可丢', async () => {
  const e = env()
  const d = addDraft(e.db, { text: '今天想你了', reason: 'open_loop', nowMs: T0 })
  assert(d.ok, '草稿')
  eq(listDrafts(e.db).length, 1, '列表')
  assert(decideDraft(e.db, { id: d.item.id, action: 'approve', nowMs: T0 }).ok, '通过')
  eq(listDrafts(e.db)[0].status, 'approved', '状态')
  const d2 = addDraft(e.db, { text: '再一条', nowMs: T0 })
  assert(decideDraft(e.db, { id: d2.item.id, action: 'discard', nowMs: T0 }).ok, '丢弃')
  eq(listDrafts(e.db)[0].status, 'discarded', '丢弃状态')
  e.cleanup()
  return '草稿箱'
})

await check('NOTICE-3', '重复通知去重', async () => {
  const e = env()
  makePromise({ db: e.db, text: '同一件事', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 })
  makePromise({ db: e.db, text: '同一件事', dueAt: new Date(T0 - 1000).toISOString(), nowMs: T0 + 1 })
  const r = listNotices(e.db, { nowMs: T0 })
  eq(r.items.filter((x) => x.text === '同一件事').length, 1, '去重')
  e.cleanup()
  return '去重'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆温度/主动性/目标（AGENCY）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
