#!/usr/bin/env node
/** 记忆探针（PROBE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addFact } from '../../lib/self/persons.js'
import { generateProbes, runProbes } from '../../lib/self/probe.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('PROBE-1', '生成探针：来自事实/记忆，最多 10 条', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '喜欢的食物', value: '草莓', nowMs: T0 })
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('m1', 'owner', 'user', 'episodic', '上周一起看樱花', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const probes = generateProbes(e.db)
  assert(probes.length >= 2 && probes.length <= 10, '条数：' + probes.length)
  assert(probes.some((x) => x.expect.includes('草莓')), '含事实')
  e.cleanup()
  return `${probes.length} 条`
})

await check('PROBE-2', '跑探针：命中/缺失/分数', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '喜欢的食物', value: '草莓', nowMs: T0 })
  const probes = [{ id: 'p1', question: '草莓？', expect: '草莓', confidence: 0.9, source: 'fact' }, { id: 'p2', question: '西瓜？', expect: '西瓜', confidence: 0.5, source: 'fact' }]
  const r = runProbes(e.db, { probes })
  eq(r.total, 2, '两题')
  eq(r.hit, 1, '命中一题')
  eq(r.missing, 1, '缺一题')
  eq(r.score, 50, '分数')
  e.cleanup()
  return `score ${r.score}`
})

await check('PROBE-3', '空库：不炸、0 分', async () => {
  const e = env()
  const r = runProbes(e.db, {})
  eq(r.total, 0, '无题')
  eq(r.score, 0, '0 分')
  e.cleanup()
  return '空态'
})

await check('PROBE-4', '召回式探针：看注入里有没有，而不是查库', async () => {
  const e = env()
  const probes = [{ id: 'p', question: '草莓？', expect: '草莓', confidence: 0.9, source: 'fact' }]
  const good = runProbes(e.db, { probes, recall: () => ({ data: { injected: '他说的：喜欢草莓' } }) })
  eq(good.hit, 1, '召回命中')
  assert(good.recallBased, '标记召回式')
  const bad = runProbes(e.db, { probes, recall: () => ({ data: { injected: '只记得别的事' } }) })
  eq(bad.hit, 0, '没召回不算记得')
  e.cleanup()
  return '召回式'
})

await check('PROBE-5', '来源混淆：把猜的说成他说的要计数', async () => {
  const e = env()
  const probes = [{ id: 'p', question: '西瓜？', expect: '西瓜', confidence: 0.6, source: 'fact' }]
  const r = runProbes(e.db, { probes, recall: () => ({ data: { injected: '她自己猜的：可能喜欢西瓜' } }) })
  eq(r.hit, 1, '命中')
  eq(r.sourceConfusion, 1, '来源混淆')
  e.cleanup()
  return '混淆计数'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆探针（PROBE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
