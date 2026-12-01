#!/usr/bin/env node
/**
 * v42 HeartBench 296 离线工具：加载 / 导出分批 prompt / 用外部答案离线判分 / 可注入适配器跑批。
 *
 * 为什么分批：296 题逐题生成 + 逐 rubric 判分，一次进程跑完必然超时。
 * 这里用 `--offset` / `--limit` 切窗口、`--batch-size` 再切批次、checkpoint 断点续跑，
 * 单次请求另有 `--timeout-ms` 超时；失败题记失败，不写 0 分。
 *
 * 用法：
 *   node scripts/eval-heartbench.mjs --pack question_all.jsonl --inspect
 *   node scripts/eval-heartbench.mjs --pack question_all.jsonl --export out/ --batch-size 20 [--offset 0 --limit 296]
 *   node scripts/eval-heartbench.mjs --pack question_all.jsonl --responses answers.jsonl [--judge judge.jsonl] [--out report.json]
 *   node scripts/eval-heartbench.mjs --pack question_all.jsonl --complete ./adapter.mjs [--checkpoint ck.jsonl] [--out report.json]
 *
 * `--complete` 是唯一可能联网的入口；不传它时本脚本完全不发请求。
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadHeartPack, selectWindow, planBatches, runHeartBatch, mergeHeartReports, HEARTBENCH_FULL_SIZE } from '../lib/eval/heartbench-batch.js'
import { buildHeartPrompt, scoreHeartItemDetailed } from '../lib/eval/heartbench.js'
import { HEART_SYSTEM } from '../lib/eval/round.js'
import { makeArgv, readJsonl, writeJson, loadCompleteAdapter } from '../lib/eval/io.js'

const args = makeArgv()
const packPath = args.val('pack')
if (!packPath) {
  console.error('用法：node scripts/eval-heartbench.mjs --pack <question_all.jsonl> [--inspect | --export <dir> | --responses <jsonl> | --complete <adapter.mjs>] [--offset N] [--limit N] [--batch-size N]')
  process.exit(2)
}
const offset = args.int('offset', 0)
const limit = args.int('limit', 0)
const batchSize = args.int('batch-size', 0)
const expect = args.int('expect', HEARTBENCH_FULL_SIZE)
const reportFile = args.val('out')

let pack
try {
  pack = loadHeartPack(fs.readFileSync(packPath, 'utf8'), { expect })
} catch (error) {
  console.error(`读取题包失败：${error.message}`)
  process.exit(1)
}
const win = selectWindow(pack.items, { offset, limit })

function packInfo() {
  const rubricDims = new Set()
  for (const item of pack.items) for (const r of item.rubric ?? []) rubricDims.add(String(r.dimension ?? 'unknown'))
  return {
    file: path.resolve(packPath),
    total: pack.total,
    expected: pack.expected,
    complete: pack.complete,
    skipped: pack.skipped,
    duplicates: pack.duplicates,
    problems: pack.problems,
    fingerprint: pack.fingerprint,
    rubricDimensions: [...rubricDims],
    window: { offset: win.offset, limit: win.limit, start: win.start, end: win.end, count: win.items.length },
  }
}

async function modeInspect() {
  const info = packInfo()
  if (!pack.ok) process.exitCode = 1
  console.log(JSON.stringify(info, null, 2))
}

async function modeExport(dir) {
  const batches = planBatches({ total: pack.total, offset, limit, batchSize: batchSize || 20 })
  fs.mkdirSync(dir, { recursive: true })
  const written = []
  for (const b of batches) {
    const slice = pack.items.slice(b.offset, b.offset + b.count)
    const rows = slice.map((item) => ({
      id: item.id,
      system: HEART_SYSTEM,
      prompt: buildHeartPrompt(item, { persona: args.val('persona', '') }),
      rubricCount: (item.rubric ?? []).length,
    }))
    const file = path.join(dir, `heartbench-batch-${String(b.index).padStart(3, '0')}.jsonl`)
    fs.writeFileSync(file, rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
    written.push({ file, offset: b.offset, count: b.count, ids: rows.map((x) => x.id) })
  }
  const manifest = { pack: packInfo(), batches: written.map(({ file, offset: o, count, ids }) => ({ file: path.relative(dir, file), offset: o, count, ids })), generatedAt: new Date().toISOString() }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(JSON.stringify({ ok: pack.ok, batches: written.length, dir: path.resolve(dir), total: win.items.length, problems: pack.problems }, null, 2))
  if (!pack.ok) process.exitCode = 1
}

async function modeScore(responsesFile, judgeFile) {
  const read = readJsonl(responsesFile)
  const answers = new Map()
  for (const row of read.rows) {
    const id = String(row?.id ?? '')
    if (!id) continue
    answers.set(id, String(row.response ?? row.text ?? row.answer ?? row.content ?? ''))
  }
  let judgeRows = []
  if (judgeFile) judgeRows = readJsonl(judgeFile).rows
  const judgeByKey = new Map()
  for (const row of judgeRows) {
    const id = String(row?.id ?? '')
    if (!id) continue
    const list = Array.isArray(row.hits) ? row.hits : [{ rubricIndex: row.rubricIndex, hit: row.hit, quote: row.quote }]
    for (const h of list) if (h.rubricIndex !== undefined) judgeByKey.set(`${id}#${Number(h.rubricIndex)}`, { hit: Boolean(h.hit), quote: String(h.quote ?? '') })
  }
  const records = []
  for (const item of win.items) {
    const response = answers.get(String(item.id))
    if (response === undefined) { records.push({ id: item.id, ok: false, error: 'no_response' }); continue }
    const judge = judgeByKey.size ? async (rubric, _text, index) => {
      const entry = judgeByKey.get(`${item.id}#${index}`)
      if (!entry) throw new Error('no_judge_for_rubric')
      return entry
    } : null
    const scored = await scoreHeartItemDetailed({ item, response, judge })
    records.push({
      id: item.id,
      ok: true,
      score: scored.score,
      max: scored.max,
      maxAll: scored.maxAll,
      ratio: scored.ratio,
      fullyJudged: scored.complete,
      unjudged: scored.unjudged.map((x) => ({ dimension: x.dimension, reason: x.reason })),
      hits: scored.hits,
      response: String(response).slice(0, 500),
    })
  }
  const merged = mergeHeartReports([records], { expect: win.items.length })
  const report = { ...merged, overallOk: merged.ok && merged.complete && pack.ok, pack: packInfo(), responsesFile: path.resolve(responsesFile), judgeFile: judgeFile ? path.resolve(judgeFile) : null, badResponseLines: read.badLines, generatedAt: new Date().toISOString() }
  if (reportFile) writeJson(reportFile, report)
  console.log(JSON.stringify({ ok: report.overallOk, complete: merged.complete, requested: report.requested, scored: report.scored, failed: report.failed, notFullyJudged: report.notFullyJudged, unjudgedRubrics: report.unjudgedRubrics, score: report.score, max: report.max, ratio: report.ratio, coverage: report.coverage, partial: report.partial, failures: report.failures.slice(0, 10), packProblems: pack.problems, report: reportFile ? path.resolve(reportFile) : null }, null, 2))
  if (!report.overallOk || read.badLines > 0) process.exitCode = 1
}

async function modeRun(adapterSpec, checkpointPath, stylePolicy) {
  const complete = await loadCompleteAdapter(adapterSpec)
  // 即使不传 --batch-size，也按 20 题一档推进，避免一个进程连跑 296 题。
  const batches = planBatches({ total: pack.total, offset, limit, batchSize: batchSize || 20 })
  const parts = []
  for (const b of batches) {
    const slice = pack.items.slice(b.offset, b.offset + b.count)
    const r = await runHeartBatch({ items: slice, complete, stylePolicy, perItemTimeoutMs: args.int('timeout-ms', 90000), checkpointPath, resume: true })
    parts.push(r)
    process.stdout.write(`  batch ${b.index + 1}/${batches.length}：${r.scored}/${r.requested} 通过，失败 ${r.failed}\n`)
  }
  const merged = mergeHeartReports(parts, { expect: win.items.length })
  const report = { ...merged, overallOk: merged.ok && merged.complete && pack.ok, pack: packInfo(), adapter: path.resolve(adapterSpec), checkpoint: checkpointPath ? path.resolve(checkpointPath) : null, generatedAt: new Date().toISOString() }
  if (reportFile) writeJson(reportFile, report)
  console.log(JSON.stringify({ ok: report.overallOk, complete: merged.complete, requested: merged.requested, scored: merged.scored, failed: merged.failed, notFullyJudged: merged.notFullyJudged, unjudgedRubrics: merged.unjudgedRubrics, score: merged.score, max: merged.max, ratio: merged.ratio, coverage: merged.coverage, partial: merged.partial, failures: merged.failures.slice(0, 10), packProblems: pack.problems, report: reportFile ? path.resolve(reportFile) : null }, null, 2))
  if (!report.overallOk) process.exitCode = 1
}

try {
  if (args.has('inspect')) await modeInspect()
  else if (args.has('export')) await modeExport(args.val('export'))
  else if (args.has('responses')) await modeScore(args.val('responses'), args.val('judge'))
  else if (args.has('complete')) await modeRun(args.val('complete'), args.val('checkpoint', ''), args.val('style-policy', ''))
  else await modeInspect()
} catch (error) {
  console.error(String(error?.message ?? error))
  process.exit(1)
}
