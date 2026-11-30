#!/usr/bin/env node
/**
 * v42 清单 25：CharacterEval 离线入口（不联网、不跑 CharacterRM）。
 *
 * 用法：
 *   node scripts/eval-character-eval.mjs --data data/test_data.jsonl \
 *     [--profiles data/character_profiles.json] [--metrics data/id2metric.jsonl] \
 *     [--scores scores.jsonl] [--mbti mbti.json] [--offset N --limit N] \
 *     [--inspect] [--export out/] [--out report.json] [--md report.md] [--allow-partial]
 *
 * 没有 --scores 时仍可解析/导出 prompt，但报告里所有指标都是 unjudged，退出码 1；
 * 加 --allow-partial 可只生成“未判定”报告。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  loadCharacterEvalPack,
  buildCharacterEvalPrompt,
  scoreCharacterEval,
  characterEvalReportRows,
  characterEvalMarkdown,
} from '../lib/eval/character-eval.js'
import { selectWindow } from '../lib/eval/heartbench-batch.js'
import { makeArgv, readJsonOrJsonl, writeJson } from '../lib/eval/io.js'

const args = makeArgv()
const dataPath = args.val('data')
if (!dataPath) {
  console.error('用法：node scripts/eval-character-eval.mjs --data <test_data.jsonl> [--profiles ...] [--metrics ...] [--scores ...] [--inspect|--export dir] [--out report.json] [--md report.md]')
  process.exit(2)
}

const readText = (file) => (file ? fs.readFileSync(file, 'utf8') : '')
let pack
try {
  pack = loadCharacterEvalPack({
    dataText: readText(dataPath),
    profilesText: readText(args.val('profiles')),
    metricText: readText(args.val('metrics')),
    expect: args.int('expect', 0),
  })
} catch (error) {
  console.error(`读取失败：${error.message}`)
  process.exit(1)
}

if (args.has('inspect')) {
  const summary = {
    ok: pack.ok,
    total: pack.total,
    complete: pack.complete,
    skipped: pack.skipped,
    duplicates: pack.duplicates,
    roles: pack.roles.length,
    profileCoverage: pack.profileCoverage,
    missingProfiles: pack.missingProfiles,
    metricAssignment: pack.metricAssignment,
    problems: pack.problems,
    fingerprint: pack.fingerprint,
  }
  console.log(JSON.stringify(summary, null, 2))
  process.exit(pack.ok ? 0 : 1)
}

const window = selectWindow(pack.items, { offset: args.int('offset', 0), limit: args.int('limit', 0) })

if (args.has('export')) {
  const outDir = args.val('export')
  fs.mkdirSync(outDir, { recursive: true })
  const lines = []
  for (const item of window.items) {
    const prompt = buildCharacterEvalPrompt(item)
    lines.push(JSON.stringify({ id: item.id, role: item.role, ...prompt }))
  }
  fs.writeFileSync(path.join(outDir, 'character-eval-prompts.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''))
  writeJson(path.join(outDir, 'manifest.json'), {
    dataset: 'character-eval',
    data: path.resolve(dataPath),
    total: pack.total,
    exported: window.items.length,
    window: { offset: window.offset, limit: window.limit, start: window.start, end: window.end },
    metrics: pack.metricAssignment,
    fingerprint: pack.fingerprint,
    note: '只导出 prompt，不调用模型。',
  })
  console.log(JSON.stringify({ ok: true, exported: window.items.length, dir: outDir }, null, 2))
  process.exit(0)
}

const scoresRes = args.val('scores') ? readJsonOrJsonl(args.val('scores')) : { ok: true, value: [] }
if (!scoresRes.ok) {
  console.error(`--scores 有坏行：${scoresRes.badLines ?? 0}`)
  process.exit(1)
}
const mbtiRes = args.val('mbti') ? readJsonOrJsonl(args.val('mbti')) : { ok: true, value: [] }
if (!mbtiRes.ok) {
  console.error(`--mbti 有坏行：${mbtiRes.badLines ?? 0}`)
  process.exit(1)
}
const mbtiRows = Array.isArray(mbtiRes.value) ? mbtiRes.value : (mbtiRes.value?.rows ?? mbtiRes.value?.items ?? [])
const result = scoreCharacterEval({ items: window.items, scores: scoresRes.value, mbti: mbtiRows })
const report = {
  ...result,
  meta: {
    dataset: 'character-eval',
    data: path.resolve(dataPath),
    profiles: args.val('profiles') ? path.resolve(args.val('profiles')) : '',
    metrics: args.val('metrics') ? path.resolve(args.val('metrics')) : '',
    scores: args.val('scores') ? path.resolve(args.val('scores')) : '',
    expect: args.int('expect', 0),
    window: { offset: window.offset, limit: window.limit, start: window.start, end: window.end, total: window.total },
    fingerprint: pack.fingerprint,
    packProblems: pack.problems,
  },
  reportRows: characterEvalReportRows(result),
}
if (args.val('out')) writeJson(args.val('out'), report)
if (args.val('md')) fs.writeFileSync(args.val('md'), characterEvalMarkdown(result))
console.log(JSON.stringify(report, null, 2))
const incomplete = !result.complete || result.unjudged.total > 0
process.exit(incomplete && !args.has('allow-partial') ? 1 : 0)
