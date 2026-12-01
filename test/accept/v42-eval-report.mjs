#!/usr/bin/env node
/**
 * v42-27 验收：评测报告页后端（baseline/routed、分维度、覆盖率、未判定）。
 * 纯离线聚合；缺分/失败不按 0 分补齐。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  buildEvalReport,
  aggregateReportRows,
  normalizeReportRow,
  rowsFromItems,
  toReportPagePayload,
  evalReportMarkdown,
  EVAL_REPORT_SCHEMA_VERSION,
} from '../../lib/eval/report.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-report-'))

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
const run = (args) => {
  try { return { code: 0, out: String(execFileSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: 120_000 })) } } catch (error) { return { code: error.status ?? 1, out: String(error.stdout ?? ''), err: String(error.stderr ?? '') } }
}

const rows = [
  { id: 'a', dimension: 'd1', score: 2, max: 4 },
  { id: 'b', dimension: 'd1', score: 3, max: 4 },
  { id: 'c', dimension: 'd2', score: null, max: 5 },
  { id: 'd', dimension: 'd2', error: 'timeout' },
  { id: 'e', dimension: 'd2', score: 'oops', max: 5 },
]
const baseline = [
  { id: 'a', dimension: 'd1', score: 2, max: 4 },
  { id: 'b', dimension: 'd1', score: 1, max: 4 },
  { id: 'c', dimension: 'd2', score: 3, max: 5 },
  { id: 'd', dimension: 'd2', score: null, max: 5 },
]
const routed = [
  { id: 'a', dimension: 'd1', score: 3, max: 4 },
  { id: 'b', dimension: 'd1', score: 1, max: 4 },
  { id: 'c', dimension: 'd2', score: 4, max: 5 },
  { id: 'd', dimension: 'd2', score: 2, max: 5 },
]

await check('RP42-1 行归一化：null/失败/非法分都 unjudged，不写 0', () => {
  const norm = rows.map((r, i) => normalizeReportRow(r, i))
  assert(norm[2].judged === false && norm[2].reason === 'missing_score' && norm[2].score === null, JSON.stringify(norm[2]))
  assert(norm[3].judged === false && norm[3].reason === 'error:timeout', JSON.stringify(norm[3]))
  assert(norm[4].judged === false && norm[4].reason === 'invalid_score', JSON.stringify(norm[4]))
  assert(norm[0].judged === true && norm[0].score === 2, JSON.stringify(norm[0]))
})

await check('RP42-2 汇总：覆盖率 / 分数只算已判，缺分不补 0', () => {
  const a = aggregateReportRows(rows)
  assert(a.total === 5 && a.judged === 2 && a.unjudged === 3 && a.coverage === 0.4, JSON.stringify({ total: a.total, judged: a.judged, coverage: a.coverage }))
  assert(a.score === 5 && a.max === 8 && a.ratio === 0.625, JSON.stringify({ score: a.score, max: a.max, ratio: a.ratio }))
  assert(a.complete === false, '有未判定不能算完整')
  assert(a.byDimension.d1.judged === 2 && a.byDimension.d1.ratio === 0.625, JSON.stringify(a.byDimension.d1))
  assert(a.byDimension.d2.judged === 0 && a.byDimension.d2.score === null && a.byDimension.d2.coverage === 0, JSON.stringify(a.byDimension.d2))
  assert(a.unjudgedByReason.missing_score === 1 && a.unjudgedByReason['error:timeout'] === 1 && a.unjudgedByReason.invalid_score === 1, JSON.stringify(a.unjudgedByReason))
})

await check('RP42-3 没有已判分数：score / ratio 都是 null，不是 0', () => {
  const a = aggregateReportRows([
    { id: 'a', dimension: 'x', score: null, max: 5 },
    { id: 'b', dimension: 'x', error: 'timeout' },
  ])
  assert(a.total === 2 && a.judged === 0 && a.coverage === 0, JSON.stringify(a))
  assert(a.score === null && a.max === null && a.ratio === null, JSON.stringify({ score: a.score, max: a.max, ratio: a.ratio }))
  assert(a.complete === false, '空结果不能算完成')
})

await check('RP42-4 baseline / routed：成对比较，未判定对不参与 Δ', () => {
  const report = buildEvalReport({ title: 't', sources: [{ kind: 'demo', rows }], baseline, routed })
  assert(report.baseline.judged === 3 && report.baseline.coverage === 0.75, JSON.stringify(report.baseline))
  assert(report.routed.judged === 4 && report.routed.coverage === 1, JSON.stringify(report.routed))
  assert(report.delta.paired === 3 && report.delta.unpaired === 1, JSON.stringify(report.delta))
  assert(report.delta.baseline === 6 && report.delta.routed === 8 && report.delta.delta === 2, JSON.stringify(report.delta))
  assert(report.delta.deltaRatio === 0.1538 && report.delta.deltaPercent === 33.33, JSON.stringify(report.delta))
  assert(report.delta.improved === 2 && report.delta.worsened === 0, JSON.stringify(report.delta))
  assert(report.delta.comparable === false && report.delta.partial === true, JSON.stringify(report.delta))
  assert(report.delta.unjudgedPairs[0].id === 'd', JSON.stringify(report.delta.unjudgedPairs))
})

await check('RP42-5 分维度对比 / 覆盖率 / 未判定明细', () => {
  const report = buildEvalReport({ title: 't', sources: [{ kind: 'demo', rows }], baseline, routed })
  const d1 = report.dimensions.find((d) => d.key === 'd1')
  const d2 = report.dimensions.find((d) => d.key === 'd2')
  assert(d1.baseline.score === 3 && d1.routed.score === 4 && d1.delta.delta === 1, JSON.stringify(d1))
  assert(d2.baseline.score === 3 && d2.routed.score === 6 && d2.delta.delta === 1, JSON.stringify(d2))
  assert(report.coverage.overall.judged === 2 && report.coverage.overall.total === 5 && report.coverage.overall.ratio === 0.4, JSON.stringify(report.coverage.overall))
  assert(report.unjudged.total === 3 && report.unjudged.byReason.missing_score === 1, JSON.stringify(report.unjudged))
  assert(Array.isArray(report.unjudged.items) && report.unjudged.items.length === 3, JSON.stringify({ n: report.unjudged.items.length }))
})

await check('RP42-6 page payload：给后续 client 的稳定结构', () => {
  const report = buildEvalReport({ title: 't', sources: [{ kind: 'demo', label: '演示', rows }], baseline, routed, meta: { provenance: 'offline_fixture' } })
  const page = toReportPagePayload(report)
  assert(page.schemaVersion === EVAL_REPORT_SCHEMA_VERSION && page.hero.coverage.judged === 2, JSON.stringify(page.hero))
  assert(page.hero.delta.delta === 2 && page.hero.delta.comparable === false, JSON.stringify(page.hero.delta))
  assert(page.dimensions.length === 2 && page.dimensions.find((d) => d.key === 'd1').baseline.score === 3, JSON.stringify(page.dimensions))
  assert(page.coverageBars.length === 3, JSON.stringify(page.coverageBars))
  assert(page.unjudged.byReason.find((x) => x.reason === 'missing_score').count === 1, JSON.stringify(page.unjudged))
  assert(page.sources[0].label === '演示' && page.sources[0].total === 5, JSON.stringify(page.sources))
  assert(report.dataQuality.zeroFill === false && report.dataQuality.missingScorePolicy === 'unjudged', JSON.stringify(report.dataQuality))
  assert(report.notes.some((x) => x.includes('0 分')), JSON.stringify(report.notes))
})

await check('RP42-7 markdown：有 baseline/routed、分维度、未判定', () => {
  const md = evalReportMarkdown(buildEvalReport({ title: '测试报告', sources: [{ kind: 'demo', rows }], baseline, routed }))
  assert(md.startsWith('# 测试报告'), md.slice(0, 50))
  assert(md.includes('## baseline / routed') && md.includes('## 分维度') && md.includes('## 未判定'), md.slice(0, 400))
  assert(md.includes('覆盖率') && md.includes('Δ'), md.slice(0, 400))
  const empty = evalReportMarkdown(buildEvalReport({ title: '空报告' }))
  assert(empty.includes('n/a（没有已判分数）'), empty.slice(0, 200))
})

await check('RP42-8 items 转换：HeartBench 的失败/部分评分不冒充已判', () => {
  const converted = rowsFromItems([
    { id: 'h1', dimension: '共情', score: 3, max: 5, ok: true, fullyJudged: true },
    { id: 'h2', dimension: '共情', score: 1, max: 3, ok: true, fullyJudged: false, unjudged: [{ reason: 'missing_judge' }] },
    { id: 'h3', dimension: '共情', ok: false, error: 'timeout' },
  ], { source: 'heartbench' })
  assert(converted[0].judged === true, JSON.stringify(converted[0]))
  assert(converted[1].judged === false && converted[1].reason === 'partial_judged', JSON.stringify(converted[1]))
  assert(converted[2].judged === false && converted[2].reason === 'error:timeout', JSON.stringify(converted[2]))
})

await check('RP42-9 CLI：--source / baseline / routed / --json / --strict', () => {
  const sourceFile = path.join(tmp, 'source.json')
  const baselineFile = path.join(tmp, 'baseline.json')
  const routedFile = path.join(tmp, 'routed.json')
  const outFile = path.join(tmp, 'report.json')
  const mdFile = path.join(tmp, 'report.md')
  fs.writeFileSync(sourceFile, JSON.stringify({ rows }))
  fs.writeFileSync(baselineFile, JSON.stringify({ rows: baseline }))
  fs.writeFileSync(routedFile, JSON.stringify({ rows: routed }))
  const ok = run(['scripts/eval-report.mjs', '--source', `demo=${sourceFile}`, '--baseline', baselineFile, '--routed', routedFile, '--title', 'CLI 报告', '--json', '--out', outFile, '--md', mdFile])
  assert(ok.code === 0, `CLI 应 0：${(ok.out + (ok.err ?? '')).slice(-300)}`)
  const parsed = JSON.parse(ok.out)
  assert(parsed.summary.total === 5 && parsed.delta.delta === 2 && parsed.page.schemaVersion === 1, JSON.stringify({ summary: parsed.summary, delta: parsed.delta?.delta }))
  assert(fs.existsSync(outFile) && fs.existsSync(mdFile), '应写出 report.json 与 report.md')
  assert(fs.readFileSync(mdFile, 'utf8').includes('CLI 报告'), 'markdown 标题')

  const strict = run(['scripts/eval-report.mjs', '--source', `demo=${sourceFile}`, '--strict'])
  assert(strict.code === 1, `有未判定时 --strict 应 1，实际 ${strict.code}`)
  const malformed = path.join(tmp, 'bad.json')
  fs.writeFileSync(malformed, '{oops')
  const bad = run(['scripts/eval-report.mjs', '--source', `demo=${malformed}`, '--json'])
  assert(bad.code === 1, `坏输入应 1，实际 ${bad.code}`)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
