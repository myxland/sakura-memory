#!/usr/bin/env node
/** 线索召回（CUE）验收：人物/地点/情绪/联想；允许空。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { cueRecall, cueBrief } from '../../lib/sem/cues.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}
function seed(db, gists) {
  for (const g of gists) {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('c_' + Math.random().toString(36).slice(2), 'owner', 'user', 'episodic', g, 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  }
}

await check('CUE-1', '人物线索优先', async () => {
  const e = env()
  seed(e.db, ['和阿蓝去书店', '今天天气不错'])
  const hits = cueRecall(e.db, { person: '阿蓝' })
  assert(hits.length === 1, '一条')
  assert(hits[0].why.includes('人物'), '人物线索')
  assert(hits[0].gist.includes('阿蓝'), '内容')
  e.cleanup()
  return '人物'
})

await check('CUE-2', '地点线索', async () => {
  const e = env()
  seed(e.db, ['在书店待了一下午', '在家看电影'])
  const hits = cueRecall(e.db, { place: '书店' })
  assert(hits.length === 1 && hits[0].why.includes('地点'), '地点：' + JSON.stringify(hits))
  e.cleanup()
  return '地点'
})

await check('CUE-3', '情绪一致：低落时先想起难过的事', async () => {
  const e = env()
  seed(e.db, ['那天吵架了很难过', '那天一起吃饭很开心'])
  const hits = cueRecall(e.db, { emotion: 'low', limit: 2 })
  assert(hits.length >= 1 && hits[0].gist.includes('吵架'), '低落优先：' + JSON.stringify(hits))
  e.cleanup()
  return '情绪一致'
})

await check('CUE-4', '无线索不硬塞', async () => {
  const e = env()
  seed(e.db, ['普通的一天'])
  eq(cueRecall(e.db, { query: '完全不相关的话题xyz' }).length, 0, '空')
  eq(cueBrief(e.db, { query: 'xyz' }), '', '空串')
  e.cleanup()
  return '允许空'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 线索召回（CUE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
