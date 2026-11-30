#!/usr/bin/env node
/**
 * v42-24 验收：Hive 108 / 180 全量加载、分批、断点续跑、12 维统计。
 * 全部 fake complete，不联网；失败题记失败，不伪造通过。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  loadHivePack,
  runHiveFull,
  summarizeHiveRecords,
  recordsFromResponses,
  buildHivePrompt,
  readHiveCheckpoint,
  HIVE_FULL_SIZES,
  HIVE_DIMENSION_COUNT,
} from '../../lib/eval/hive-persona.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-hive-'))

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try {
    await fn()
    pass += 1
    console.log(`- ✅ ${name}`)
  } catch (error) {
    fail += 1
    console.log(`- ❌ ${name}：${error.message}`)
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

const hivePack = (n, dims = 12) => JSON.stringify(Array.from({ length: n }, (_, i) => ({
  qid: 'q' + i,
  subface: 'D' + (i % dims),
  dim_name: '维度' + (i % dims),
  item: '题目' + i,
  scale: { 1: '完全不同意', 5: '完全同意' },
  persona: { 设定: '傲娇' },
  pair_key: 'k' + i,
})))
const num = (user) => Number((/题目(\d+)/.exec(String(user ?? '')) ?? [])[1])
const run = (args) => {
  try { return { code: 0, out: String(execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 120_000 })) } } catch (error) { return { code: error.status ?? 1, out: String(error.stdout ?? ''), err: String(error.stderr ?? '') } }
}

await check('HV42-1 加载 108 / 180：题数、12 维、指纹', () => {
  assert(HIVE_FULL_SIZES.v1 === 108 && HIVE_FULL_SIZES.v2 === 180, JSON.stringify(HIVE_FULL_SIZES))
  const p108 = loadHivePack(hivePack(108), { expect: 108 })
  assert(p108.ok === true && p108.total === 108 && p108.complete === true, JSON.stringify(p108.problems))
  assert(p108.dimensionCount === 12 && p108.dropped === 0 && p108.duplicates.length === 0, JSON.stringify({ dims: p108.dimensionCount }))
  assert(/^[0-9a-f]{64}$/.test(p108.fingerprint), p108.fingerprint)
  const p180 = loadHivePack(hivePack(180), { expect: 180 })
  assert(p180.ok === true && p180.total === 180 && p180.dimensionCount === 12, JSON.stringify(p180.problems))
  assert(p180.fingerprint !== p108.fingerprint, '不同题包指纹应不同')
})

await check('HV42-2 加载异常：坏 JSON / 非数组 / 丢弃项 / 重复 qid / 维度不足', () => {
  const bad = loadHivePack('{oops', { expect: 108 })
  assert(bad.ok === false && bad.reason.startsWith('bad_json'), JSON.stringify(bad))
  const notArray = loadHivePack('{}', { expect: 108 })
  assert(notArray.ok === false && notArray.reason === 'not_array', JSON.stringify(notArray))
  const rows = JSON.parse(hivePack(3))
  const dropped = loadHivePack(JSON.stringify([...rows, { item: '没有 qid' }]), { expect: 0 })
  assert(dropped.total === 3 && dropped.dropped === 1 && dropped.problems.includes('dropped_items:1'), JSON.stringify(dropped.problems))
  const dup = loadHivePack(JSON.stringify([...rows, rows[0]]), { expect: 0 })
  assert(dup.duplicates.join(',') === 'q0' && dup.ok === false, JSON.stringify(dup.duplicates))
  const short = loadHivePack(hivePack(11, 11), { expect: 0 })
  assert(short.dimensionCount === 11 && short.problems.some((x) => x.startsWith('dimension_count:11!=12')), JSON.stringify(short.problems))
  const mismatch = loadHivePack(hivePack(108), { expect: 180 })
  assert(mismatch.ok === false && mismatch.problems.some((x) => x.startsWith('total_mismatch')), JSON.stringify(mismatch.problems))
})

await check('HV42-3 全量 108：12 维全过 + 分批回调', async () => {
  const p = loadHivePack(hivePack(108), { expect: 108 })
  const batches = []
  const r = await runHiveFull({ items: p.items, complete: async () => '3', rounds: 3, batchSize: 27, expect: 108, onBatch: (b) => batches.push(b) })
  assert(r.dimCount === 12 && r.passed === 12 && r.ratio === 1, JSON.stringify({ dims: r.dimCount, passed: r.passed }))
  assert(r.qidTotal === 108 && r.qidValid === 108 && r.coverage === 1 && r.complete === true, JSON.stringify({ total: r.qidTotal, valid: r.qidValid }))
  assert(batches.length === 4 && batches.map((b) => b.to).join(',') === '27,54,81,108', JSON.stringify(batches))
  const d0 = r.dimensions.find((d) => d.dimension === 'D0')
  assert(d0.total === 9 && d0.valid === 9 && d0.maxDiff === 0 && d0.pass === true, JSON.stringify(d0))
})

await check('HV42-4 全量 180：跨轮不一致与解析失败都不算通过', async () => {
  const p = loadHivePack(hivePack(180), { expect: 180 })
  const seen = new Map()
  const complete = async ({ user }) => {
    const n = num(user)
    const c = (seen.get(n) ?? 0) + 1
    seen.set(n, c)
    if (n === 0) return ['4', '4', '2'][c - 1] // D0 跨轮差 2 → 维度失败
    if (n === 1) return c === 1 ? '说不出' : '3' // 该题第 1 轮解析失败
    return '3'
  }
  const r = await runHiveFull({ items: p.items, complete, rounds: 3, batchSize: 60, expect: 180 })
  assert(r.qidTotal === 180 && r.qidValid === 179, JSON.stringify({ total: r.qidTotal, valid: r.qidValid }))
  assert(r.failedQids.join(',') === 'q1' && r.coverage === Number((179 / 180).toFixed(4)), JSON.stringify({ failed: r.failedQids, coverage: r.coverage }))
  const d0 = r.dimensions.find((d) => d.dimension === 'D0')
  assert(d0.maxDiff === 2 && d0.pass === false, JSON.stringify(d0))
  const d1 = r.dimensions.find((d) => d.dimension === 'D1')
  assert(d1.failed.join(',') === 'q1' && d1.pass === false, JSON.stringify(d1))
  assert(r.dimCount === 12 && r.passed === 10 && r.ratio === Number((10 / 12).toFixed(4)), JSON.stringify({ passed: r.passed, ratio: r.ratio }))
  assert(r.complete === false, '有失败题时不能算全量完成')
})

await check('HV42-5 单轮超时：记失败、不无限等', async () => {
  const p = loadHivePack(hivePack(2), { expect: 0 })
  const t0 = Date.now()
  const r = await runHiveFull({
    items: p.items,
    rounds: 3,
    perRoundTimeoutMs: 30,
    complete: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  })
  const elapsed = Date.now() - t0
  assert(elapsed < 3000, `耗时 ${elapsed}ms`)
  assert(r.qidValid === 0 && r.failedQids.length === 2 && r.coverage === 0, JSON.stringify({ valid: r.qidValid, failed: r.failedQids }))
  assert(r.complete === false && r.ratio < 1, JSON.stringify({ complete: r.complete, ratio: r.ratio }))
  assert(r.records[0].errors.filter((x) => x.endsWith(':timeout')).length === 3, JSON.stringify(r.records[0].errors))
})

await check('HV42-6 checkpoint 续跑：已完成 qid 不重跑', async () => {
  const p = loadHivePack(hivePack(3), { expect: 0 })
  const ck = path.join(tmp, 'hive.ck.jsonl')
  let calls = 0
  const complete = async () => { calls += 1; return '4' }
  const first = await runHiveFull({ items: p.items.slice(0, 1), complete, rounds: 3, checkpointPath: ck })
  assert(first.executed === 1 && calls === 3, JSON.stringify({ executed: first.executed, calls }))
  const second = await runHiveFull({ items: p.items, complete, rounds: 3, checkpointPath: ck })
  assert(second.reused === 1 && second.executed === 2 && calls === 9, JSON.stringify({ reused: second.reused, executed: second.executed, calls }))
  assert(readHiveCheckpoint(ck).records.length === 3, 'checkpoint 应有 3 条')
  const again = await runHiveFull({ items: p.items, complete, rounds: 3, checkpointPath: ck })
  assert(again.executed === 0 && again.reused === 3 && calls === 9, JSON.stringify({ executed: again.executed, calls }))
})

await check('HV42-7 离线回复：recordsFromResponses 只统计有数据的题', async () => {
  const p = loadHivePack(hivePack(4), { expect: 0 })
  const responses = p.items.slice(0, 3).flatMap((x) => [1, 2, 3].map((round) => ({ qid: x.qid, round, text: String(2 + (round % 2)) })))
  const records = recordsFromResponses(responses, p.items)
  const r = summarizeHiveRecords(records, { expect: 4, expectDimensions: 12 })
  assert(r.qidTotal === 3 && r.qidValid === 3 && r.coverage === 0.75, JSON.stringify({ total: r.qidTotal, coverage: r.coverage }))
  assert(r.complete === false, '缺 1 题不能算完成')
  const oneRound = summarizeHiveRecords(recordsFromResponses([{ qid: 'q0', texts: ['3'] }], p.items), { expect: 0, expectDimensions: 0 })
  assert(oneRound.qidValid === 1 && oneRound.dimensions[0].valid === 1, JSON.stringify(oneRound.dimensions[0]))
  assert(buildHivePrompt(p.items[0]).includes('只回答一个数字'), 'prompt 口径')
})

await check('HV42-8 续跑重试：checkpoint 里失败的 qid 会重跑', async () => {
  const p = loadHivePack(hivePack(2), { expect: 0 })
  const ck = path.join(tmp, 'retry.ck.jsonl')
  const first = await runHiveFull({ items: p.items, complete: async () => { throw new Error('down') }, rounds: 3, checkpointPath: ck, expectDimensions: 0 })
  assert(first.qidValid === 0 && first.failedQids.length === 2, JSON.stringify({ valid: first.qidValid }))
  let calls = 0
  const second = await runHiveFull({ items: p.items, complete: async () => { calls += 1; return '3' }, rounds: 3, checkpointPath: ck, expectDimensions: 0 })
  assert(second.executed === 2 && second.qidValid === 2 && calls === 6, JSON.stringify({ executed: second.executed, valid: second.qidValid, calls }))
  assert(second.failedQids.length === 0 && second.complete === true, JSON.stringify({ failed: second.failedQids, complete: second.complete }))
})

await check('HV42-9 CLI：导出分批 / 缺答案失败 / 适配器跑满 108', async () => {
  const packFile = path.join(tmp, 'hive108.json')
  fs.writeFileSync(packFile, hivePack(108))
  const outDir = path.join(tmp, 'export')
  const exported = run(['scripts/eval-hive-full.mjs', '--pack', packFile, '--expect', 'v1', '--export', outDir, '--batch-size', '40', '--rounds', '3'])
  assert(exported.code === 0, `导出应成功：${(exported.out + (exported.err ?? '')).slice(-300)}`)
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'))
  assert(manifest.batches.length === 3 && manifest.batches[0].rows === 120, JSON.stringify(manifest.batches))
  const firstLine = JSON.parse(fs.readFileSync(path.join(outDir, manifest.batches[0].file), 'utf8').trim().split('\n')[0])
  assert(firstLine.qid === 'q0' && firstLine.round === 1 && firstLine.prompt.includes('只回答一个数字'), JSON.stringify(firstLine))

  const partial = path.join(tmp, 'partial.jsonl')
  fs.writeFileSync(partial, Array.from({ length: 10 }, (_, i) => JSON.stringify({ qid: 'q' + i, texts: ['3', '3', '3'] })).join('\n') + '\n')
  const missing = run(['scripts/eval-hive-full.mjs', '--pack', packFile, '--expect', 'v1', '--responses', partial])
  assert(missing.code === 1, `缺答案应退出 1，实际 ${missing.code}`)
  const missingJson = JSON.parse(missing.out)
  assert(missingJson.qidTotal === 10 && missingJson.qidValid === 10, JSON.stringify({ total: missingJson.qidTotal }))
  assert(missingJson.coverage === Number((10 / 108).toFixed(4)), `coverage=${missingJson.coverage}`)
  assert(missingJson.complete === false && missingJson.passed < 12, JSON.stringify({ complete: missingJson.complete, passed: missingJson.passed }))

  const answers = path.join(tmp, 'full.jsonl')
  const rows = JSON.parse(hivePack(108)).flatMap((x) => [1, 2, 3].map((round) => JSON.stringify({ qid: x.qid, round, text: '3' })))
  fs.writeFileSync(answers, rows.join('\n') + '\n')
  const full = run(['scripts/eval-hive-full.mjs', '--pack', packFile, '--expect', 'v1', '--responses', answers, '--out', path.join(tmp, 'report.json')])
  assert(full.code === 0, `齐答案应退出 0：${(full.out + (full.err ?? '')).slice(-300)}`)
  const fullJson = JSON.parse(full.out)
  assert(fullJson.qidValid === 108 && fullJson.dimCount === 12 && fullJson.complete === true && fullJson.ratio === 1, JSON.stringify({ valid: fullJson.qidValid, complete: fullJson.complete }))

  const adapter = path.join(tmp, 'adapter.mjs')
  fs.writeFileSync(adapter, 'export default async function complete() { return "3" }\n')
  const ran = run(['scripts/eval-hive-full.mjs', '--pack', packFile, '--expect', 'v1', '--complete', adapter, '--batch-size', '54', '--out', path.join(tmp, 'run.json')])
  assert(ran.code === 0, `适配器跑全量应成功：${(ran.out + (ran.err ?? '')).slice(-300)}`)
  const runJson = JSON.parse(ran.out)
  assert(runJson.qidValid === 108 && runJson.dimCount === 12 && runJson.complete === true, JSON.stringify({ valid: runJson.qidValid, complete: runJson.complete }))
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
