#!/usr/bin/env node
/** 看法验收（BEL）：只注入有底气的、去重、增改删。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { listBeliefs, addBelief, updateBelief, deleteBelief, beliefsBrief } from '../../lib/persona/beliefs.js'

const rows = []
async function check(id, name, fn) {
  try {
    const d = await fn()
    rows.push({ id, name, status: 'pass', detail: String(d ?? 'ok') })
  } catch (e) {
    rows.push({ id, name, status: 'fail', detail: e.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bel-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, root, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('BEL-1', '加看法：去重、空文本拒绝', async () => {
  const e = env()
  eq(addBelief(e.db, { text: '  ', nowMs: T0 }).ok, false, '空拒绝')
  const a = addBelief(e.db, { text: '早起更好', confidence: 0.8, nowMs: T0 })
  assert(a.ok, '加成功')
  eq(addBelief(e.db, { text: '早起更好', nowMs: T0 }).reason, 'duplicate', '重复拒绝')
  eq(listBeliefs(e.db).length, 1, '只有一条')
  e.cleanup()
  return '去重'
})

await check('BEL-2', '注入只取 ≥0.5 的前三条', async () => {
  const e = env()
  addBelief(e.db, { text: '强1', confidence: 0.9, nowMs: T0 })
  addBelief(e.db, { text: '强2', confidence: 0.7, nowMs: T0 })
  addBelief(e.db, { text: '弱', confidence: 0.2, nowMs: T0 })
  const brief = beliefsBrief(e.db)
  assert(brief.includes('强1') && brief.includes('强2'), '强看法应注入')
  assert(!brief.includes('弱'), '弱看法不应注入')
  e.cleanup()
  return '阈值过滤'
})

await check('BEL-3', '改 / 删', async () => {
  const e = env()
  const a = addBelief(e.db, { text: '旧', confidence: 0.5, nowMs: T0 })
  assert(updateBelief(e.db, { id: a.id, text: '新', confidence: 0.9 }).ok, '改成功')
  assert(beliefsBrief(e.db).includes('新'), '改后注入新文本')
  assert(deleteBelief(e.db, { id: a.id }).ok, '删成功')
  eq(listBeliefs(e.db).length, 0, '删后为空')
  e.cleanup()
  return '改删'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 看法验收（BEL）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
