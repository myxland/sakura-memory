#!/usr/bin/env node
/** 关系时间线与自我章节（STORY）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addEpisode, episodesFor } from '../../lib/self/persons.js'
import { addChapter, listChapters, chapterBrief } from '../../lib/self/selfstory.js'
import { generateJournal, listJournals } from '../../lib/self/journal.js'
import { timelineFor, onThisDay } from '../../lib/self/timeline.js'
import { generateFeed, listFeed } from '../../lib/self/feed.js'
import { dailyQuestion, questionBrief } from '../../lib/self/question.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'story-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('STORY-1', '关系事件按 kind 归类', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addEpisode(e.db, { personId: p.id, summary: '第一次见面', kind: 'meet', nowMs: T0 })
  addEpisode(e.db, { personId: p.id, summary: '吵了一架', kind: 'conflict', nowMs: T0 + 1000 })
  addEpisode(e.db, { personId: p.id, summary: '和好了', kind: 'makeup', nowMs: T0 + 2000 })
  eq(episodesFor(e.db, p.id, { kind: 'conflict' }).length, 1, '冲突一条')
  eq(episodesFor(e.db, p.id).length, 3, '全部三条')
  e.cleanup()
  return 'kind 归类'
})

await check('STORY-2', '自我章节：可加可列', async () => {
  const e = env()
  const r = addChapter(e.db, { title: '这周', summary: '这周开始学着不急着给建议。', nowMs: T0 })
  assert(r.ok, '加章节')
  eq(listChapters(e.db).length, 1, '列表')
  const brief = chapterBrief(e.db)
  assert(brief.includes('【她自己的近况】') && brief.includes('不急着'), '注入串：' + brief)
  e.cleanup()
  return '章节'
})

await check('STORY-3', '章节进 buildInjection', async () => {
  const e = env()
  addChapter(e.db, { title: '这周', summary: '这周在练习先听完再说。', nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '今天怎么样' })
  assert(String(inj.tail).includes('她自己的近况'), '进注入：' + String(inj.tail).slice(0, 200))
  e.cleanup()
  return '注入'
})

await check('JOURNAL-1', '角色日记：统计最近的事，不编造', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('j1', 'owner', 'user', 'episodic', '一起去书店', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const r = generateJournal(e.db, { nowMs: T0, days: 7 })
  assert(r.ok && r.entry.text.includes('发生了什么') && r.entry.events.length === 1, '日记：' + JSON.stringify(r))
  eq(listJournals(e.db).length, 1, '列表')
  e.cleanup()
  return r.entry.text
})

await check('TIMELINE-1', '时间轴：事件与记忆按时间倒序', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addEpisode(e.db, { personId: p.id, summary: '第一次见面', kind: 'meet', nowMs: T0 - 3 * 86400000 })
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('t1', 'owner', 'user', 'episodic', '一起吃饭', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const list = timelineFor(e.db)
  assert(list.length >= 2 && list[0].text.includes('吃饭'), '最新在前：' + JSON.stringify(list))
  e.cleanup()
  return '时间轴'
})

await check('ONTHISDAY-1', '去年今天：同月同日、非今年', async () => {
  const e = env()
  const lastYear = new Date('2025-11-19T12:00:00+08:00').toISOString()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('y1', 'owner', 'user', 'episodic', '去年今天下雨', 'heard', 'observed', 'active', 'none', lastYear)
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('y2', 'owner', 'user', 'episodic', '今年今天晴天', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const list = onThisDay(e.db, { nowMs: T0, tz: 'Asia/Hong_Kong' })
  assert(list.some((x) => x.text.includes('去年今天下雨')), '应找到去年：' + JSON.stringify(list))
  assert(!list.some((x) => x.text.includes('今年今天')), '不包含今年')
  e.cleanup()
  return '去年今天'
})

await check('FEED-1', '私人动态：只给你看，标 private', async () => {
  const e = env()
  const r = generateFeed(e.db, { nowMs: T0, name: '小樱' })
  assert(r.ok && r.item.private === true, '动态：' + JSON.stringify(r))
  assert(r.item.text.length > 0, '有内容')
  eq(listFeed(e.db).length, 1, '列表')
  e.cleanup()
  return '动态'
})

await check('QUESTION-1', '每日一问：同天同题，隔天换', async () => {
  const e = env()
  const a = dailyQuestion({ nowMs: T0, tz: 'Asia/Hong_Kong' })
  const b = dailyQuestion({ nowMs: T0 + 1000, tz: 'Asia/Hong_Kong' })
  eq(a.question, b.question, '同一天')
  const c = dailyQuestion({ nowMs: T0 + 86400000, tz: 'Asia/Hong_Kong' })
  assert(c.question !== a.question, '隔天换题')
  const first = questionBrief(e.db, { nowMs: T0, tz: 'Asia/Hong_Kong' })
  const second = questionBrief(e.db, { nowMs: T0 + 1000, tz: 'Asia/Hong_Kong' })
  assert(first.includes('今天可以问') && second === '', '一天只提一次')
  e.cleanup()
  return '每日一问'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 关系/自我章节（STORY）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
