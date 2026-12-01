#!/usr/bin/env node
/**
 * 学习入口验收（LB 系列，P3）。
 *
 * 验证：过滤（凭据/隐私）、抽取、隔离、巩固（≥3 次且 ≥2 来源）、兴趣、提升、确认/退役。
 *
 * 用法：node test/accept/learn.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ingest, listInterests, listCandidates, confirmInterest, promoteCandidate } from '../../lib/learn/ingest.js'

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
const TEXT = '她最喜欢在图书室看樱花。\n\n她喜欢旧书。'

function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `lb-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
    ingest: (args) => ingest(mind.db, { ...args, memory: mind.memory, nowMs: args.nowMs ?? T0 }),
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

await check('LB-1', '巩固：3 次、3 个来源才 stable 并生成兴趣', async () => {
  const e = env('1')
  const a = e.ingest({ text: TEXT, source: { kind: 'tieba', url: 'https://a/1' } })
  const b = e.ingest({ text: TEXT, source: { kind: 'zhihu', url: 'https://a/2' }, nowMs: T0 + 1000 })
  const c = e.ingest({ text: TEXT, source: { kind: 'bilibili', url: 'https://a/3' }, nowMs: T0 + 2000 })
  eq(a.report.stable.length, 0, '第 1 次不应 stable')
  eq(b.report.stable.length, 0, '第 2 次不应 stable')
  assert(c.report.stable.length >= 1, '第 3 次应 stable')
  const interests = listInterests(e.db)
  assert(interests.length >= 1, '应生成兴趣')
  eq(interests[0].status, 'candidate', '兴趣先是候选')
  assert(Number(interests[0].weight) > 0, '有权重')
  e.cleanup()
  return `stable ${c.report.stable.length}；兴趣 ${interests.length}`
})

await check('LB-2', '凭据内容 → 拒收', async () => {
  const e = env('2')
  const r = e.ingest({ text: 'sk-abcdefghijklmnop1234 这是密钥' })
  eq(r.ok, false, '应拒收')
  eq(r.reason, 'secret_rejected', '原因')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM learning_sources').get().c, 0, '不应落来源')
  e.cleanup()
  return 'secret_rejected'
})

await check('LB-3', '隐私内容 → 拒收', async () => {
  const e = env('3')
  const r = e.ingest({ text: '她的电话是 13812345678' })
  eq(r.ok, false, '应拒收')
  eq(r.reason, 'suspected_private', '原因')
  e.cleanup()
  return 'suspected_private'
})

await check('LB-4', '事实候选隔离：可提升为隔离记忆，不参与召回', async () => {
  const e = env('4')
  const r = e.ingest({ text: TEXT, source: { kind: 'tieba', url: 'https://a/1' } })
  assert(r.ok, '学习应成功')
  const facts = listCandidates(e.db, { status: 'quarantined' }).filter((c) => c.kind === 'fact')
  assert(facts.length >= 1, '应有事实候选')
  const promoted = promoteCandidate(e.db, { id: facts[0].id, memory: e.mind.memory, nowMs: T0 })
  assert(promoted.ok, `提升应成功：${JSON.stringify(promoted)}`)
  const rec = e.mind.memory.recall({ query: '旧书', k: 3, nowMs: T0 + 1000 })
  eq((rec.data?.hits ?? []).length, 0, '隔离态不应被召回')
  e.cleanup()
  return '候选 → 隔离记忆，召回 0'
})

await check('LB-5', '兴趣确认与退役', async () => {
  const e = env('5')
  for (let i = 0; i < 3; i += 1) e.ingest({ text: TEXT, source: { kind: 'tieba', url: `https://a/${i}` }, nowMs: T0 + i * 1000 })
  const topic = listInterests(e.db)[0].topic
  eq(confirmInterest(e.db, topic, { status: 'active', nowMs: T0 }).ok, true, '确认应成功')
  eq(listInterests(e.db, { status: 'active' }).length, 1, '应有 active')
  eq(confirmInterest(e.db, topic, { status: 'retired', nowMs: T0 }).ok, true, '退役应成功')
  eq(listInterests(e.db, { status: 'active' }).length, 0, 'active 应为 0')
  e.cleanup()
  return 'active → retired'
})

await check('LB-6', '候选与来源可查（只读报告）', async () => {
  const e = env('6')
  e.ingest({ text: TEXT, source: { kind: 'tieba', url: 'https://a/1' } })
  const candidates = listCandidates(e.db)
  assert(candidates.length >= 1, '应有候选')
  assert(candidates.every((c) => c.status === 'quarantined' || c.status === 'stable'), '候选默认隔离')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM learning_sources').get().c, 1, '应有来源记录')
  e.cleanup()
  return `${candidates.length} 个候选`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 学习入口验收（P3）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
