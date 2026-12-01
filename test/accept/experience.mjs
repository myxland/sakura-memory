#!/usr/bin/env node
/** 经验 L3 / 路子 L4 验收（EXP）：证据门槛、反证、套话闸门、注入挑一条。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addExperience, addDisposition, listExperiences, listDispositions, experienceBrief, isPlatitude } from '../../lib/persona/experience.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exp-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('EXP-1', 'L3 门槛：证据 <2 或反证 0 一律拒绝', async () => {
  const e = env()
  eq(addExperience(e.db, { trigger: '被冷落', action: '先问', outcome: '好了', evidence: ['a'], counter: ['b'], nowMs: T0 }).reason, 'no_evidence', '单证据拒绝')
  eq(addExperience(e.db, { trigger: '被冷落', action: '先问', outcome: '好了', evidence: ['a', 'b'], counter: [], nowMs: T0 }).reason, 'no_counter', '无反证拒绝')
  const ok = addExperience(e.db, { trigger: '被冷落', action: '先问一句', outcome: '气消了', evidence: ['上次', '上上次'], counter: ['有一次问了更烦'], nowMs: T0 })
  assert(ok.ok, '够证据应成功')
  eq(listExperiences(e.db).length, 1, '入表')
  e.cleanup()
  return '门槛生效'
})

await check('EXP-2', 'L4 门槛：3 证据 + because + limit + 非套话', async () => {
  const e = env()
  eq(addDisposition(e.db, { text: '先看人再看事，别急着给方案', because: '吃过多管闲事的亏', limit: '对方明确求助时', evidence: ['a', 'b'], nowMs: T0 }).reason, 'no_evidence', '证据不足')
  eq(addDisposition(e.db, { text: '要多理解别人', because: 'x', limit: 'y', evidence: ['a', 'b', 'c'], nowMs: T0 }).reason, 'platitude', '套话拒绝')
  const ok = addDisposition(e.db, { text: '先看人再看事，别急着给方案', because: '吃过多管闲事的亏', limit: '对方明确求助时', evidence: ['a', 'b', 'c'], nowMs: T0 })
  assert(ok.ok, '应成功')
  eq(listDispositions(e.db).length, 1, '入表')
  e.cleanup()
  return 'L4 门槛生效'
})

await check('EXP-3', '注入：经验最多一条（触发命中），路子带不适用范围', async () => {
  const e = env()
  addExperience(e.db, { trigger: '被冷落', action: '先问一句', outcome: '气消了', evidence: ['a', 'b'], counter: ['有时更烦'], nowMs: T0 })
  addDisposition(e.db, { text: '先看人再看事，别急着给方案', because: '吃过亏', limit: '对方明确求助时', evidence: ['a', 'b', 'c'], nowMs: T0 })
  const hit = experienceBrief(e.db, { text: '今天被冷落了' })
  assert(hit.includes('【经验】'), '命中应有经验')
  assert(hit.includes('【她看事的路子】'), '应带路子')
  assert(hit.includes('对方明确求助时'), '带不适用')
  eq(experienceBrief(e.db, { text: '天气' }).includes('【经验】'), false, '没命中不注入经验')
  e.cleanup()
  return '挑一条'
})

await check('EXP-4', '套话闸门独立可用', async () => {
  eq(isPlatitude('要多理解别人'), true, '短套话')
  eq(isPlatitude('先看人再看事，尤其在不确定的时候'), false, '具体说法')
  return '闸门'
})

await check('EXP-5', '后果账本：结果好坏进入注入语气', async () => {
  const e = env()
  const good = addExperience(e.db, { trigger: '被冷落', action: '先问一句', outcome: '气消了', outcomeScore: 0.8, evidence: ['a','b'], counter: ['c'], nowMs: T0 })
  assert(good.ok, '加经验')
  const brief = experienceBrief(e.db, { text: '今天被冷落了' })
  assert(brief.includes('结果不错'), '好结果语气：' + brief)
  const bad = addExperience(e.db, { trigger: '被催', action: '马上回', outcome: '更烦', outcomeScore: -0.7, evidence: ['a','b'], counter: ['c'], nowMs: T0 })
  assert(bad.ok, '加坏结果')
  e.cleanup()
  return '后果语气'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 经验验收（EXP）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
