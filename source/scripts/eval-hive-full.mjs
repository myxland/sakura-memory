#!/usr/bin/env node
/**
 * v42 Hive 108 / 180 全量离线工具：加载 / 导出分批 prompt / 用外部回复离线统计 12 维 / 可注入适配器跑全量。
 *
 * 用法：
 *   node scripts/eval-hive-full.mjs --pack K_persona_consistency.json --inspect [--expect v1|v2|108|180]
 *   node scripts/eval-hive-full.mjs --pack K_persona_consistency.json --export out/ [--limit N --offset M] [--batch-size 30] [--rounds 3]
 *   node scripts/eval-hive-full.mjs --pack K_persona_consistency.json --responses answers.jsonl [--out report.json]
 *   node scripts/eval-hive-full.mjs --pack K_persona_consistency.json --complete ./adapter.mjs [--checkpoint ck.jsonl] [--out report.json]
 *
 * 判定口径同协议：同题 3 轮，维度内最大差 ≤1 记为通过；解析不出 1-5 的题记失败，不算通过。
 * `--complete` 是唯一可能联网的入口；不传它时不发任何请求。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  loadHivePack,
  summarizeHiveRecords,
  recordsFromResponses,
  runHiveFull,
  buildHivePrompt,
  HIVE_FULL_SIZES,
  HIVE_DIMENSION_COUNT,
} from '../lib/eval/hive-persona.js'
import { makeArgv, readJsonl, writeJson, loadCompleteAdapter } from '../lib/eval/io.js'

const args = makeArgv()
const packPath = args.val('pack')
if (!packPath) {
  console.error('用法：node scripts/eval-hive-full.mjs --pack <K_persona_consistency.json> [--inspect | --export <dir> | --responses <jsonl> | --complete <adapter.mjs>] [--expect v1|v2] [--offset N] [--limit N] [--batch-size N]')
  process.exit(2)
}

const expectRaw = String(args.val('expect', '')).trim()
const expect = expectRaw === 'v1' ? HIVE_FULL_SIZES.v1 : expectRaw === 'v2' ? HIVE_FULL_SIZES.v2 : expectRaw ? Number(expectRaw) : 0
if (expectRaw && !Number.isInteger(expect)) {
  console.error(`--expect 只接受 v1 / v2 / 整数，实际 ${expectRaw}`)
  process.exit(2)
}

const offset = args.int('offset', 0)
const limit = args.int('limit', 0)
const batchSize = args.int('batch-size', 0)
const rounds = args.int('rounds', 3) || 3
const expectDimensions = args.int('expect-dimensions', HIVE_DIMENSION_COUNT)
const reportFile = args.val('out')

const pack = loadHivePack(fs.readFileSync(packPath, 'utf8'), { expect })
const start = Math.min(offset, pack.total)
const end = limit > 0 ? Math.min(start + limit, pack.total) : pack.total
const windowItems = pack.items.slice(start, end)

function packInfo() {
  const dims = new Map()
  for (const item of pack.items) dims.set(item.dimension, (dims.get(item.dimension) ?? 0) + 1)
  return {
    file: path.resolve(packPath),
    total: pack.total,
    expected: pack.expected,
    complete: pack.complete,
    dropped: pack.dropped,
    duplicates: pack.duplicates,
    dimensionCount: pack.dimensionCount,
    expectedDimensionCount: expectDimensions,
    dimensions: [...dims.entries()].map(([dimension, count]) => ({ dimension, count })),
    problems: pack.problems,
    window: { offset, limit, start, end, count: windowItems.length },
  }
}

function printReport(result, extra = {}) {
  const problems = [...(result.problems ?? [])]
  if (!result.records && result.qidTotal === 0 && windowItems.length > 0) problems.push('no_records')
  const payload = {
    ok: result.complete === true && problems.length === 0,
    dimCount: result.dimCount,
    passed: result.passed,
    ratio: result.ratio,
    qidTotal: result.qidTotal,
    qidValid: result.qidValid,
    coverage: result.coverage,
    complete: result.complete,
    failedQids: result.failedQids ?? (result.records ?? []).filter((r) => !r.ok).map((r) => r.qid),
    problems,
    pack: packInfo(),
    ...extra,
  }
  console.log(JSON.stringify(payload, null, 2))
  if (!payload.ok) process.exitCode = 1
}

async function main() {
if (args.has('inspect') || (!args.has('export') && !args.has('responses') && !args.has('complete'))) {
  const info = packInfo()
  if (!pack.ok) process.exitCode = 1
  console.log(JSON.stringify(info, null, 2))
} else if (args.has('export')) {
  const dir = args.val('export')
  fs.mkdirSync(dir, { recursive: true })
  const size = batchSize > 0 ? batchSize : windowItems.length || 1
  const batches = []
  for (let from = 0, index = 0; from < windowItems.length; from += size, index += 1) {
    const slice = windowItems.slice(from, from + size)
    const rows = []
    for (const item of slice) {
      for (let round = 1; round <= rounds; round += 1) rows.push({ qid: item.qid, round, dimension: item.dimension, system: '你只回答 1-5 的数字。', prompt: buildHivePrompt(item) })
    }
    const file = path.join(dir, `hive-batch-${String(index).padStart(3, '0')}.jsonl`)
    fs.writeFileSync(file, rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
    batches.push({ file: path.relative(dir, file), offset: start + from, count: slice.length, rows: rows.length })
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ pack: packInfo(), batches, rounds, generatedAt: new Date().toISOString() }, null, 2) + '\n')
  console.log(JSON.stringify({ ok: pack.ok, dir: path.resolve(dir), batches: batches.length, qids: windowItems.length, problems: pack.problems }, null, 2))
  if (!pack.ok) process.exitCode = 1
} else if (args.has('responses')) {
  const file = args.val('responses')
  const read = readJsonl(file)
  const records = recordsFromResponses(read.rows, windowItems)
  const result = summarizeHiveRecords(records, { expect: windowItems.length, expectDimensions })
  if (read.badLines > 0) result.problems.push(`bad_response_lines:${read.badLines}`)
  for (const p of pack.problems) result.problems.push(`pack:${p}`)
  if (reportFile) writeJson(reportFile, { ...result, pack: packInfo(), responsesFile: path.resolve(file), generatedAt: new Date().toISOString() })
  printReport(result, { report: reportFile ? path.resolve(reportFile) : null })
} else {
  const complete = await loadCompleteAdapter(args.val('complete'))
  const result = await runHiveFull({
    items: windowItems,
    complete,
    rounds,
    batchSize,
    checkpointPath: args.val('checkpoint', ''),
    resume: true,
    perRoundTimeoutMs: args.int('timeout-ms', 60000),
    expect: 0,
    expectDimensions: 0,
  })
  // 全量口径由脚本层校验：题包问题、窗口覆盖、12 维都要对上。
  const problems = [...result.problems, ...pack.problems.map((p) => `pack:${p}`)]
  if (expectDimensions > 0 && result.dimCount !== expectDimensions) problems.push(`dimension_count:${result.dimCount}!=${expectDimensions}`)
  if (result.qidTotal !== windowItems.length) problems.push(`qid_count:${result.qidTotal}!=${windowItems.length}`)
  const shaped = { ...result, problems, complete: result.qidTotal > 0 && result.qidTotal === windowItems.length && result.qidValid === result.qidTotal && result.dimCount === expectDimensions }
  if (reportFile) writeJson(reportFile, { ...shaped, pack: packInfo(), adapter: path.resolve(args.val('complete')), generatedAt: new Date().toISOString() })
  printReport(shaped, { report: reportFile ? path.resolve(reportFile) : null })
}
}

try {
  await main()
} catch (error) {
  console.error(String(error?.message ?? error))
  process.exit(1)
}
