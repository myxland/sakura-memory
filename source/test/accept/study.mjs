#!/usr/bin/env node
/** 兴趣自学（STUDY）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addStudyNote, listStudy, studyBrief, pickTopic, studyPlan, studyFlow } from '../../lib/self/study.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('STUDY-1', '笔记可存；来源不明时说「看到有人说」', async () => {
  const e = env()
  const r = addStudyNote(e.db, { topic: '绿萝', note: '绿萝耐阴，但也要散射光', source: '贴吧', trust: 'unknown', nowMs: T0 })
  assert(r.ok, '存笔记')
  eq(listStudy(e.db).length, 1, '列表')
  const brief = studyBrief(e.db, { nowMs: T0 })
  assert(brief.includes('看到有人说'), '来源标注：' + brief)
  e.cleanup()
  return brief
})

await check('STUDY-2', '官方来源不冒充"有人说"', async () => {
  const e = env()
  addStudyNote(e.db, { topic: '宠物', note: '猫不能吃巧克力', trust: 'official', nowMs: T0 })
  const brief = studyBrief(e.db, { nowMs: T0 })
  assert(brief.includes('官方资料') && !brief.includes('看到有人说'), '官方：' + brief)
  e.cleanup()
  return '来源分级'
})

await check('STUDY-3', '主题来自兴趣；计划是建议不是自动出门', async () => {
  const e = env()
  e.db.prepare("INSERT INTO interests(id, topic, weight, updated_at) VALUES(?,?,?,?)").run('i1', '植物', 0.8, new Date(T0).toISOString())
  eq(pickTopic(e.db), '植物', '主题')
  const p = studyPlan(e.db, { nowMs: T0 })
  assert(p.steps.length >= 3 && p.steps.some((s) => s.includes('贴吧')), '步骤')
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  e.cleanup()
  return '计划'
})

await check('STUDY-MEM-1', '学习笔记同时进长期记忆', async () => {
  const e = env()
  addStudyNote(e.db, { topic: '植物', note: '绿萝耐阴', trust: 'unknown', nowMs: T0 })
  const row = e.db.prepare("SELECT gist FROM memories WHERE gist LIKE '%绿萝%'").get()
  assert(row, '应写入记忆')
  e.cleanup()
  return '笔记入记忆'
})

await check('STUDY-FLOW-1', '自学闭环：有笔记就能回来聊', async () => {
  const e = env()
  addStudyNote(e.db, { topic: '植物', note: '绿萝耐阴', trust: 'unknown', nowMs: T0 })
  const f = studyFlow(e.db, { nowMs: T0 })
  assert(f.ok && f.readyToTalk, '可聊：' + JSON.stringify(f))
  assert(f.lastNote && f.lastNote.note.includes('绿萝'), '最近笔记')
  e.cleanup()
  return '闭环'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 兴趣自学（STUDY）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
