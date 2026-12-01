#!/usr/bin/env node
/**
 * v42-21 验收：HeartBench 296 的加载 / 窗口 / 分批 / 单次超时 / checkpoint / 不伪造分数，
 * 以及 `scripts/eval-heartbench.mjs` 的离线导出与判分。全部用 fake complete，不联网。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  loadHeartPack,
  selectWindow,
  planBatches,
  runHeartBatch,
  runHeartWindow,
  mergeHeartReports,
  heartPackFingerprint,
  readCheckpoint,
  HEARTBENCH_FULL_SIZE,
} from '../../lib/eval/heartbench-batch.js'
import { scoreHeartItem, scoreHeartItemDetailed } from '../../lib/eval/heartbench.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-hb-'))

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

const MECH = [{ dimension: '温暖', score: 2, content: '温暖共情' }, { dimension: '第一人称', score: 1, content: 'AI使用第一人称' }]
const SEM = [{ dimension: '语义', score: 3, content: '需要模型判断的细则' }]
const item = (id, rubric = MECH) => JSON.stringify({ question_id: id, dialogue: [{ role: 'A', content: '我很累' }, { role: 'B', content: '怎么了' }, { role: 'A', content: '工作没劲' }], rubric })
const GOOD = '听起来很累，我也觉得没劲'
const packText = (n, rubric = MECH) => Array.from({ length: n }, (_, i) => item('q' + i, rubric)).join('\n')

const run = (args) => {
  try {
    return { code: 0, out: String(execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 120_000 })), err: '' }
  } catch (error) {
    return { code: error.status ?? 1, out: String(error.stdout ?? ''), err: String(error.stderr ?? '') }
  }
}
const tail = (r) => (r.out + r.err).slice(-400)

await check('HB42-1 加载 296：题数/重复/指纹', () => {
  assert(HEARTBENCH_FULL_SIZE === 296, '协议口径应为 296')
  const pack = loadHeartPack(packText(296), { expect: 296 })
  assert(pack.ok === true, JSON.stringify(pack.problems))
  assert(pack.total === 296 && pack.complete === true, `total=${pack.total} complete=${pack.complete}`)
  assert(pack.skipped === 0 && pack.duplicates.length === 0, '不应有跳过/重复')
  assert(/^[0-9a-f]{64}$/.test(pack.fingerprint), pack.fingerprint)
  assert(heartPackFingerprint(pack.items) === pack.fingerprint, '指纹应稳定')
  const reordered = loadHeartPack([...pack.items].reverse().map((x) => item(x.id)).join('\n'), { expect: 296 })
  assert(reordered.fingerprint !== pack.fingerprint, '顺序不同指纹应不同（用于识别窗口）')
})

await check('HB42-2 加载异常：少题/坏行/重复都如实报告', () => {
  const short = loadHeartPack(packText(295), { expect: 296 })
  assert(short.ok === false && short.complete === false, '少题不应 ok')
  assert(short.problems.some((p) => p.startsWith('total_mismatch')), JSON.stringify(short.problems))
  const dirty = [packText(3), '{"question_id":', item('q0')].join('\n')
  const d = loadHeartPack(dirty, { expect: 0 })
  assert(d.total === 4 && d.skipped === 1, JSON.stringify({ total: d.total, skipped: d.skipped }))
  assert(d.duplicates.includes('q0') && d.ok === false, JSON.stringify(d.duplicates))
})

await check('HB42-3 窗口与分批：--offset/--limit 语义', () => {
  const pack = loadHeartPack(packText(296), { expect: 296 })
  const win = selectWindow(pack.items, { offset: 293, limit: 10 })
  assert(win.items.length === 3 && win.start === 293 && win.end === 296, JSON.stringify(win))
  assert(win.items[0].id === 'q293' && win.items[2].id === 'q295', '窗口首尾应正确')
  const beyond = selectWindow(pack.items, { offset: 400, limit: 5 })
  assert(beyond.empty === true && beyond.items.length === 0, JSON.stringify(beyond))
  assert(planBatches({ total: 296, batchSize: 100 }).map((b) => b.count).join(',') === '100,100,96', '分批边界')
  assert(planBatches({ total: 296, offset: 10, limit: 5, batchSize: 2 }).map((b) => `${b.offset}:${b.count}`).join(',') === '10:2,12:2,14:1', '窗口内分批')
  let threw = false
  try { selectWindow(pack.items, { offset: -1 }) } catch { threw = true }
  assert(threw, 'offset 非法应抛错，不能静默当 0')
})

await check('HB42-4 失败不伪造：抛错/空回复不计分也不占满分', async () => {
  const pack = loadHeartPack(packText(3), { expect: 3 })
  const behavior = ['ok', 'throw', 'empty']
  let call = 0
  const complete = async () => {
    const mode = behavior[call] ?? 'empty'
    call += 1
    if (mode === 'throw') throw new Error('boom')
    if (mode === 'empty') return ''
    return GOOD
  }
  const r = await runHeartBatch({ items: pack.items, complete, perItemTimeoutMs: 0, attempts: 1 })
  assert(r.scored === 1 && r.failed === 2, JSON.stringify({ scored: r.scored, failed: r.failed, failures: r.failures }))
  assert(r.failures.map((x) => x.id).join(',') === 'q1,q2', JSON.stringify(r.failures))
  assert(r.items.find((x) => x.id === 'q1').score === undefined, '失败题不应带分数')
  assert(r.items.find((x) => x.id === 'q2').error === 'empty_response', JSON.stringify(r.items.find((x) => x.id === 'q2')))
  assert(r.score === 3 && r.max === 3 && r.ratio === 1, JSON.stringify({ score: r.score, max: r.max }))
  assert(r.coverage === Number((1 / 3).toFixed(4)) && r.partial === true, JSON.stringify({ coverage: r.coverage, partial: r.partial }))
})

await check('HB42-5 单次超时：不无限等，记 timeout', async () => {
  const pack = loadHeartPack(packText(1), { expect: 1 })
  const t0 = Date.now()
  const r = await runHeartBatch({
    items: pack.items,
    complete: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    perItemTimeoutMs: 40,
    attempts: 1,
  })
  const elapsed = Date.now() - t0
  assert(elapsed < 2000, `耗时 ${elapsed}ms 应远小于默认超时`)
  assert(r.failed === 1 && r.failures[0].error === 'timeout', JSON.stringify(r.failures))
  assert(r.scored === 0 && r.max === 0 && r.ratio === 0 && r.partial === true, JSON.stringify({ scored: r.scored, max: r.max }))
})

await check('HB42-6 judge 缺失：unjudged 不计入满分（与 strict 口径分开）', async () => {
  const line = item('u1', [...MECH, ...SEM])
  const parsed = loadHeartPack(line, { expect: 0 }).items[0]
  const detailed = await scoreHeartItemDetailed({ item: parsed, response: GOOD, judge: null })
  assert(detailed.score === 3 && detailed.max === 3 && detailed.maxAll === 6, JSON.stringify(detailed))
  assert(detailed.complete === false && detailed.unjudged.length === 1, JSON.stringify(detailed.unjudged))
  const strict = await scoreHeartItem({ item: parsed, response: GOOD, judge: () => { throw new Error('judge down') } })
  assert(strict.score === 3 && strict.max === 6, JSON.stringify(strict))
  const strictMissing = await scoreHeartItem({ item: parsed, response: GOOD })
  assert(strictMissing.ok === false && strictMissing.reason === 'missing_judge', JSON.stringify(strictMissing))
  const judged = await scoreHeartItemDetailed({ item: parsed, response: GOOD, judge: async () => ({ hit: true, quote: '我也' }) })
  assert(judged.score === 6 && judged.max === 6 && judged.complete === true, JSON.stringify(judged))
})

await check('HB42-7 checkpoint 续跑：已完成题不重跑', async () => {
  const pack = loadHeartPack(packText(3), { expect: 3 })
  const ck = path.join(tmp, 'hb.ck.jsonl')
  let calls = 0
  const complete = async () => { calls += 1; return GOOD }
  const first = await runHeartBatch({ items: pack.items.slice(0, 2), complete, checkpointPath: ck })
  assert(first.executed === 2 && calls === 2, JSON.stringify({ first: first.executed, calls }))
  const second = await runHeartBatch({ items: pack.items, complete, checkpointPath: ck })
  assert(second.reused === 2 && second.executed === 1 && calls === 3, JSON.stringify({ reused: second.reused, executed: second.executed, calls }))
  const ckData = readCheckpoint(ck)
  assert(ckData.records.length === 3 && ckData.badLines === 0, JSON.stringify({ n: ckData.records.length }))
  fs.appendFileSync(ck, '{"id":"broken"\n')
  const third = readCheckpoint(ck)
  assert(third.badLines === 1 && third.records.length === 3, '坏行只计数，不丢已有记录')
  const resumedAgain = await runHeartBatch({ items: pack.items, complete, checkpointPath: ck })
  assert(resumedAgain.executed === 0 && resumedAgain.reused === 3 && calls === 3, JSON.stringify({ executed: resumedAgain.executed, calls }))
})

await check('HB42-8 合并多批：去重 + 冲突报错 + 完整度', () => {
  const a = { items: [{ id: 'a', ok: true, score: 2, max: 2 }, { id: 'b', ok: true, score: 1, max: 2 }] }
  const b = { items: [{ id: 'c', ok: true, score: 2, max: 2 }] }
  const ok = mergeHeartReports([a, b], { expect: 3 })
  assert(ok.ok === true && ok.total === 3 && ok.score === 5 && ok.max === 6 && ok.complete === true, JSON.stringify(ok))
  const conflict = mergeHeartReports([a, { items: [{ id: 'b', ok: true, score: 2, max: 2 }] }], { expect: 2 })
  assert(conflict.ok === false && conflict.reason === 'conflicting_records', JSON.stringify(conflict))
  assert(conflict.conflicts.length === 1 && conflict.conflicts[0].id === 'b', JSON.stringify(conflict.conflicts))
  const incomplete = mergeHeartReports([b], { expect: 3 })
  assert(incomplete.complete === false && incomplete.coverage === Number((1 / 3).toFixed(4)), JSON.stringify(incomplete))
})

await check('HB42-9 便捷入口：runHeartWindow 只跑窗口', async () => {
  const r = await runHeartWindow(packText(6), { offset: 2, limit: 3, complete: async () => GOOD })
  assert(r.scored === 3 && r.requested === 3, JSON.stringify({ scored: r.scored, requested: r.requested }))
  assert(r.window.start === 2 && r.window.end === 5 && r.window.total === 6, JSON.stringify(r.window))
})

await check('HB42-10 CLI：导出分批 / 缺答案判失败 / 适配器跑窗口', async () => {
  const fixture = path.join(tmp, 'pack4.jsonl')
  fs.writeFileSync(fixture, packText(4))
  const outDir = path.join(tmp, 'export')
  const exported = run(['scripts/eval-heartbench.mjs', '--pack', fixture, '--expect', '4', '--export', outDir, '--batch-size', '2'])
  assert(exported.code === 0, `导出应成功：${tail(exported)}`)
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'))
  assert(manifest.batches.length === 2, JSON.stringify(manifest.batches))
  assert(manifest.batches.map((b) => b.count).join(',') === '2,2', '批次边界')
  assert(manifest.batches[0].ids.join(',') === 'q0,q1', JSON.stringify(manifest.batches[0].ids))
  const promptLine = JSON.parse(fs.readFileSync(path.join(outDir, manifest.batches[0].file), 'utf8').trim().split('\n')[0])
  assert(promptLine.id === 'q0' && promptLine.prompt.includes('用户：') && !('rubric' in promptLine), JSON.stringify(promptLine))

  const answers = path.join(tmp, 'answers.jsonl')
  fs.writeFileSync(answers, ['q0', 'q1', 'q2'].map((id) => JSON.stringify({ id, response: GOOD })).join('\n') + '\n')
  const scored = run(['scripts/eval-heartbench.mjs', '--pack', fixture, '--expect', '4', '--responses', answers, '--out', path.join(tmp, 'report.json')])
  assert(scored.code === 1, `缺 1 题应退出 1，实际 ${scored.code}：${tail(scored)}`)
  const report = JSON.parse(fs.readFileSync(path.join(tmp, 'report.json'), 'utf8'))
  assert(report.scored === 3 && report.failed === 1 && report.coverage === 0.75, JSON.stringify({ scored: report.scored, failed: report.failed, coverage: report.coverage }))
  assert(report.failures[0].id === 'q3' && report.partial === true, JSON.stringify(report.failures))

  const adapter = path.join(tmp, 'adapter.mjs')
  fs.writeFileSync(adapter, `export default async function complete() { return ${JSON.stringify(GOOD)} }\n`)
  const ran = run(['scripts/eval-heartbench.mjs', '--pack', fixture, '--expect', '4', '--complete', adapter, '--limit', '2', '--batch-size', '1', '--checkpoint', path.join(tmp, 'cli.ck.jsonl'), '--out', path.join(tmp, 'run.json')])
  assert(ran.code === 0, `适配器跑窗口应成功：${tail(ran)}`)
  const runReport = JSON.parse(fs.readFileSync(path.join(tmp, 'run.json'), 'utf8'))
  assert(runReport.scored === 2 && runReport.failed === 0 && runReport.score === 6 && runReport.max === 6, JSON.stringify({ scored: runReport.scored, score: runReport.score }))
})

fs.rmSync(tmp, { recursive: true, force: true })
await check('HB42-11 续跑重试：checkpoint 里失败的题会重跑', async () => {
  const pack = loadHeartPack(packText(2), { expect: 2 })
  const ck = path.join(tmp, 'retry.ck.jsonl')
  const first = await runHeartBatch({ items: pack.items, complete: async () => { throw new Error('down') }, attempts: 1, checkpointPath: ck })
  assert(first.failed === 2 && first.scored === 0, JSON.stringify({ failed: first.failed }))
  let calls = 0
  const second = await runHeartBatch({ items: pack.items, complete: async () => { calls += 1; return GOOD }, checkpointPath: ck })
  assert(second.executed === 2 && second.scored === 2 && calls === 2, JSON.stringify({ executed: second.executed, scored: second.scored, calls }))
  assert(second.failed === 0 && second.coverage === 1 && second.partial === false, JSON.stringify({ failed: second.failed, coverage: second.coverage }))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
