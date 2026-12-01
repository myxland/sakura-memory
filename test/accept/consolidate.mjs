#!/usr/bin/env node
/** 记忆巩固（CON）验收：晚间合并、每周章节、幂等。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { consolidateNightly, consolidateWeekly, consolidateNightlyWithJudge, consolidationRefs, undoConsolidation } from '../../lib/self/consolidate.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T23:30:00+08:00')

function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'con-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

function seed(db, gists, at) {
  for (let i = 0; i < gists.length; i += 1) {
    db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, confidence, importance, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
      'm' + i + '_' + Date.now(), 'owner', 'user', 'episodic', gists[i], 'heard', 'observed', 0.7, 0.5, 'active', 'none', at,
    )
  }
}

await check('CON-1', '晚间：同主题 3 条合成语义，原条转 dormant', async () => {
  const e = env()
  seed(e.db, ['今天和他去了书店看樱花', '书店里他提到樱花', '回家路上又聊到书店和樱花'], T0)
  const r = consolidateNightly(e.db, { nowMs: T0 })
  eq(r.created, 1, '一条语义')
  eq(r.dormant, 3, '三条休眠')
  const semantic = e.db.prepare("SELECT COUNT(*) AS c FROM memories WHERE memory_type = 'semantic' AND origin = 'derived'").get()
  eq(Number(semantic.c), 1, '语义入库')
  e.cleanup()
  return '合并 3→1'
})

await check('CON-2', '晚间幂等：同一天只跑一次', async () => {
  const e = env()
  seed(e.db, ['一起吃饭', '一起吃饭聊天', '一起吃饭很开心'], T0)
  consolidateNightly(e.db, { nowMs: T0 })
  const r2 = consolidateNightly(e.db, { nowMs: T0 + 60_000 })
  eq(r2.reason, 'already_done', '第二次跳过')
  e.cleanup()
  return '幂等'
})

await check('CON-3', '每周章节：生成一条自传记忆', async () => {
  const e = env()
  seed(e.db, ['周一加班', '周三看电影'], new Date(T0).toISOString())
  const r = consolidateWeekly(e.db, { nowMs: T0 })
  eq(r.created, 1, '章节')
  const row = e.db.prepare("SELECT gist FROM memories WHERE title = '这周'").get()
  assert(row && row.gist.includes('这周记下了'), '章节内容：' + JSON.stringify(row))
  e.cleanup()
  return '周章节'
})

await check('CON-4', '没有素材时不硬写', async () => {
  const e = env()
  const r = consolidateWeekly(e.db, { nowMs: T0 })
  eq(r.created, 0, '不写')
  e.cleanup()
  return '空态'
})

await check('CON-5', '合并留证据链：语义指向原条', async () => {
  const e = env()
  seed(e.db, ['一起去书店看樱花', '书店里聊樱花', '回家路上说书店和樱花'], T0)
  consolidateNightly(e.db, { nowMs: T0 })
  const row = e.db.prepare("SELECT id FROM memories WHERE memory_type = 'semantic' AND origin = 'derived'").get()
  const refs = consolidationRefs(e.db, row.id)
  eq(refs.length, 3, '三条证据')
  e.cleanup()
  return '证据链'
})

await check('CON-6', '撤销合并：原条复活、语义删除', async () => {
  const e = env()
  seed(e.db, ['一起去书店看樱花', '书店里聊樱花', '回家路上说书店和樱花'], T0)
  consolidateNightly(e.db, { nowMs: T0 })
  const row = e.db.prepare("SELECT id FROM memories WHERE memory_type = 'semantic' AND origin = 'derived'").get()
  const r = undoConsolidation(e.db, row.id)
  assert(r.ok && r.restored === 3, '撤销：' + JSON.stringify(r))
  eq(Number(e.db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active'").get().c), 3, '三条复活')
  eq(Number(e.db.prepare("SELECT COUNT(*) AS c FROM memories WHERE memory_type = 'semantic' AND origin = 'derived'").get().c), 0, '语义删除')
  e.cleanup()
  return '可撤销'
})

await check('MEM-MERGE-1', '模型判断：可拒绝合并；失败回落规则', async () => {
  const e = env()
  seed(e.db, ['一起去书店看樱花', '书店里聊樱花', '回家路上说书店和樱花'], T0)
  const skipped = await consolidateNightlyWithJudge(e.db, { judge: async () => ({ merge: false }), nowMs: T0 })
  eq(skipped.created, 0, '模型拒绝')
  eq(skipped.skipped, 1, '跳过一组')
  const e2 = env()
  seed(e2.db, ['一起去书店看樱花', '书店里聊樱花', '回家路上说书店和樱花'], T0)
  const ok = await consolidateNightlyWithJudge(e2.db, { judge: async () => ({ gist: '书店与樱花' }), nowMs: T0 })
  eq(ok.created, 1, '模型给摘要')
  eq(e2.db.prepare("SELECT gist FROM memories WHERE memory_type = 'semantic'").get().gist, '书店与樱花', '用模型摘要')
  const e3 = env()
  seed(e3.db, ['一起去书店看樱花', '书店里聊樱花', '回家路上说书店和樱花'], T0)
  const fallback = await consolidateNightlyWithJudge(e3.db, { judge: async () => { throw new Error('model down') }, nowMs: T0 })
  eq(fallback.created, 1, '回落规则')
  e.cleanup(); e2.cleanup(); e3.cleanup()
  return '模型/回落'
})

await check('SELF-WEEK-1', '每周巩固同时写自我章节', async () => {
  const e = env()
  seed(e.db, ['周一加班', '周三看电影'], new Date(T0).toISOString())
  const r = consolidateWeekly(e.db, { nowMs: T0 })
  eq(r.created, 1, '周记')
  eq(Number(e.db.prepare('SELECT COUNT(*) AS c FROM self_chapters').get().c), 1, '章节')
  e.cleanup()
  return '章节自动'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆巩固（CON）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
