#!/usr/bin/env node
/** 关系时间线与自我章节（STORY）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addEpisode, episodesFor } from '../../lib/self/persons.js'
import { addChapter, listChapters, chapterBrief } from '../../lib/self/selfstory.js'
import { generateJournal, listJournals } from '../../lib/self/journal.js'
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
  assert(r.ok && r.entry.text.includes('记下了 1 件事'), '日记：' + JSON.stringify(r))
  eq(listJournals(e.db).length, 1, '列表')
  e.cleanup()
  return r.entry.text
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 关系/自我章节（STORY）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
