#!/usr/bin/env node
/**
 * 人物层验收（PL 系列，P1）。
 *
 * 验证：印象（预算/证据/范围）、共同经历、人物简报、删除（owner 保护）。
 *
 * 用法：node test/accept/person-layer.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, applyImpression, impressionOf, addEpisode, episodesFor, personBrief, deletePerson } from '../../lib/self/persons.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

const T0 = Date.parse('2026-11-18T12:00:00+08:00')
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pl-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
    cleanup() {
      try {
        mind.close?.()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

await check('PL-1', '印象：单次更新带证据，单次幅度有上限', async () => {
  const e = env('1')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const ok = applyImpression(e.db, { personId: p.id, dim: 'trust', delta: 0.1, evidenceRef: 'ev1', nowMs: T0 })
  assert(ok.ok, `应成功：${JSON.stringify(ok)}`)
  eq(Number(ok.value.toFixed(2)), 0.1, '值')
  const imp = impressionOf(e.db, p.id)
  assert(imp.trust.evidence.includes('ev1'), '应带证据')
  const tooBig = applyImpression(e.db, { personId: p.id, dim: 'trust', delta: 0.5, evidenceRef: 'ev2', nowMs: T0 })
  eq(tooBig.ok, false, '单次过大应拒绝')
  eq(tooBig.reason, 'delta_too_large', '原因')
  e.cleanup()
  return '0.1 生效；0.5 被拒'
})

await check('PL-2', '印象：30 天预算（trust 0.3）第四次被拒', async () => {
  const e = env('2')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const results = []
  for (let i = 0; i < 4; i += 1) {
    results.push(applyImpression(e.db, { personId: p.id, dim: 'trust', delta: 0.1, evidenceRef: `ev${i}`, nowMs: T0 + i * 1000 }))
  }
  eq(results.slice(0, 3).every((r) => r.ok), true, '前三次应成功')
  eq(results[3].ok, false, '第四次应超预算')
  eq(results[3].reason, 'impression_budget_exceeded', '原因')
  e.cleanup()
  return '三次通过，第四次超预算'
})

await check('PL-3', '共同经历：可记录可读，带事件引用', async () => {
  const e = env('3')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  const r = addEpisode(e.db, { personId: p.id, summary: '一起在图书室待到关门', refs: ['ev-1', 'ev-2'], nowMs: T0 })
  assert(r.ok, '应成功')
  const list = episodesFor(e.db, p.id)
  eq(list.length, 1, '应 1 条')
  assert(list[0].summary.includes('图书室'), '摘要')
  assert(JSON.parse(list[0].event_refs).length === 2, '应带 2 个引用')
  e.cleanup()
  return '1 条经历'
})

await check('PL-4', '人物简报：名字 + 事实 + 印象，一行', async () => {
  const e = env('4')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  e.db.prepare("INSERT INTO person_facts(id, person_id, fact_key, value, confidence, evidence_refs, quote, first_seen, last_seen, status) VALUES(?,?,?,?,?,?,?,?,?,?)").run(
    'f1', p.id, 'person.sakura.city', '杭州', 0.6, '[]', '我住杭州', new Date(T0).toISOString(), new Date(T0).toISOString(), 'current',
  )
  applyImpression(e.db, { personId: p.id, dim: 'closeness', delta: 0.1, evidenceRef: 'ev', nowMs: T0 })
  const brief = personBrief(e.db, p.id)
  assert(brief.startsWith('关于小樱'), `开头：${brief}`)
  assert(brief.includes('杭州'), '应含事实')
  assert(brief.includes('亲近'), '应含印象')
  e.cleanup()
  return brief
})

await check('PL-5', '删除人物：关联全清，owner 不可删', async () => {
  const e = env('5')
  const p = resolvePerson(e.db, '小樱', { create: true, nowMs: T0 })
  e.db.prepare("INSERT INTO person_facts(id, person_id, fact_key, value, confidence, evidence_refs, quote, first_seen, last_seen, status) VALUES(?,?,?,?,?,?,?,?,?,?)").run(
    'f1', p.id, 'person.sakura.city', '杭州', 0.6, '[]', null, new Date(T0).toISOString(), new Date(T0).toISOString(), 'current',
  )
  addEpisode(e.db, { personId: p.id, summary: '一起看书', nowMs: T0 })
  const owner = deletePerson(e.db, { personId: 'person_owner' })
  eq(owner.ok, false, 'owner 应拒绝')
  eq(owner.reason, 'owner_cannot_be_deleted', '原因')
  const del = deletePerson(e.db, { personId: p.id })
  assert(del.ok, '删除应成功')
  eq(del.removed.person, 1, 'person 行')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM person_facts WHERE person_id = ?').get(p.id).c, 0, '事实清空')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM person_episodes WHERE person_id = ?').get(p.id).c, 0, '经历清空')
  e.cleanup()
  return '删除干净；owner 受保护'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人物层验收（P1）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
