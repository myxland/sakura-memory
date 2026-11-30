#!/usr/bin/env node
/**
 * v42 清单 27：评测报告页后端入口（离线聚合，不跑模型）。
 *
 * 用法：
 *   node scripts/eval-report.mjs --source heart=report-heart.json --source character=report-ce.json \
 *     [--baseline base.json] [--routed routed.json] [--title 标题] \
 *     [--out report.json] [--md report.md] [--json] [--strict]
 *
 * 输入可以是 `{rows:[...]}`、`{items:[...]}`、`{reportRows:[...]}` 或 JSON 数组；
 * 每行至少要有 `id` 与 `dimension`，分数行用 `{score,max,judged}`。
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildEvalReport, evalReportMarkdown } from '../lib/eval/report.js'
import { makeArgv, readJsonOrJsonl, writeJson } from '../lib/eval/io.js'

const args = makeArgv()

function collectSources() {
  const out = []
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== '--source') continue
    const spec = argv[i + 1]
    if (!spec) continue
    const eq = spec.indexOf('=')
    const kind = eq >= 0 ? spec.slice(0, eq) : path.basename(spec).replace(/\.(json|jsonl)$/i, '')
    const file = eq >= 0 ? spec.slice(eq + 1) : spec
    out.push({ kind, file })
  }
  return out
}

function readRows(file, label) {
  const res = readJsonOrJsonl(file)
  if (!res.ok) throw new Error(`${label} 有 ${res.badLines ?? 0} 行无法解析：${file}`)
  return res.value
}

const sources = []
try {
  for (const { kind, file } of collectSources()) {
    const value = readRows(file, `--source ${kind}`)
    sources.push({ kind, label: kind, rows: value?.rows ?? value?.reportRows ?? value?.items ?? value, meta: { file: path.resolve(file) } })
  }
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

let baseline = null
let routed = null
try {
  if (args.val('baseline')) baseline = readRows(args.val('baseline'), '--baseline')
  if (args.val('routed')) routed = readRows(args.val('routed'), '--routed')
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

// 兼容 `eval-router-holdout.mjs` 的明细分：{items:[{id,baseline,routed}]}
if (baseline && routed && Array.isArray(baseline.items) && baseline.items.every((x) => x && 'baseline' in x && 'routed' in x)) {
  const rows = baseline.items
  baseline = rows.map((x) => ({ id: x.id, dimension: x.dimension ?? 'holdout', score: x.baseline, max: x.max ?? null, judged: Number.isFinite(Number(x.baseline)) }))
  routed = rows.map((x) => ({ id: x.id, dimension: x.dimension ?? 'holdout', score: x.routed, max: x.max ?? null, judged: Number.isFinite(Number(x.routed)) }))
}

const report = buildEvalReport({
  title: args.val('title', '评测报告'),
  sources,
  baseline,
  routed,
  meta: {
    provenance: args.val('provenance', 'offline_fixture'),
    realModelRun: args.has('real-model-run'),
    files: { sources: sources.map((s) => s.meta.file), baseline: args.val('baseline') ?? '', routed: args.val('routed') ?? '' },
  },
})

if (args.val('out')) writeJson(args.val('out'), report)
if (args.val('md')) fs.writeFileSync(args.val('md'), evalReportMarkdown(report))
if (args.has('json')) console.log(JSON.stringify(report, null, 2))
else console.log(evalReportMarkdown(report))

if (args.has('strict') && (!report.summary.complete || report.summary.unjudged > 0)) process.exit(1)
process.exit(0)
