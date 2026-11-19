#!/usr/bin/env node
/** 教学开关与转教（TEACH）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setMeta } from '../../lib/db/db.js'
import { readSettings, writeSettings, teachExperiences, taughtBrief, listTaught } from '../../lib/cards/teaching.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')

function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'teach-'))
  const mind = createMind({ dataDir: path.join(root, 'src'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const toDir = path.join(root, 'dst')
  fs.mkdirSync(toDir, { recursive: true })
  return { mind, db: mind.db, toDir, root, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('TEACH-1', '默认都关，开关可写', async () => {
  const e = env()
  eq(readSettings(e.toDir).allowTeach, false, '默认关')
  const w = writeSettings(e.toDir, { allowTeach: true, acceptTeach: false })
  assert(w.ok && w.allowTeach === true && w.acceptTeach === false, '写入')
  e.cleanup()
  return '默认关闭'
})

await check('TEACH-2', '源没开 allow → 拒绝；目标没开 accept → 拒绝', async () => {
  const e = env()
  setMeta(e.db, 'experience.v1', JSON.stringify({ experiences: [{ id: 'x1', trigger: '被冷落', action: '先问', outcome: '好了' }] }))
  eq(teachExperiences({ sourceDb: e.db, toDataDir: e.toDir, fromName: 'A', allow: false, accept: true }).reason, 'source_not_allow', '源拒绝')
  eq(teachExperiences({ sourceDb: e.db, toDataDir: e.toDir, fromName: 'A', allow: true, accept: false }).reason, 'target_not_accept', '目标拒绝')
  e.cleanup()
  return '双开关'
})

await check('TEACH-3', '转教：写入目标、标注来源、进注入', async () => {
  const e = env()
  setMeta(e.db, 'experience.v1', JSON.stringify({ experiences: [{ id: 'x1', trigger: '被冷落', action: '先问一句', outcome: '气消了', outcome_score: 0.6 }] }))
  const r = teachExperiences({ sourceDb: e.db, toDataDir: e.toDir, fromName: '阿澄', ids: ['x1'], allow: true, accept: true })
  assert(r.ok && r.taught === 1, '转教成功：' + JSON.stringify(r))
  const items = listTaught(e.toDir)
  eq(items[0].taught_by, '阿澄', '来源')
  const brief = taughtBrief(e.toDir)
  assert(brief.includes('阿澄教的'), '注入带来源：' + brief)
  e.cleanup()
  return '转教成功'
})

await check('TEACH-4', '空源：nothing_to_teach 不报错', async () => {
  const e = env()
  const r = teachExperiences({ sourceDb: e.db, toDataDir: e.toDir, fromName: 'A', allow: true, accept: true })
  eq(r.reason, 'nothing_to_teach', '空源')
  e.cleanup()
  return '空源'
})

await check('TEACH-5', '私密经验不参与转教', async () => {
  const e = env()
  setMeta(e.db, 'experience.v1', JSON.stringify({ experiences: [{ id: 'p1', trigger: '私事', action: '别提', outcome: '保密', private: true }] }))
  const r = teachExperiences({ sourceDb: e.db, toDataDir: e.toDir, fromName: 'A', allow: true, accept: true })
  eq(r.reason, 'nothing_to_teach', '私密不教')
  e.cleanup()
  return '私密过滤'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 教学开关（TEACH）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
