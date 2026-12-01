#!/usr/bin/env node
/**
 * v42 清单 26：PersonaGym 离线入口（不生成题目、不调用 judge）。
 *
 * 用法：
 *   node scripts/eval-personagym.mjs --questions <dir|bundle.json> [--persona NAME] \
 *     [--scores scores.jsonl] [--judge-runs 1] [--allow-zero] \
 *     [--expect-per-task 10] [--offset N --limit N] \
 *     [--inspect] [--export out/] [--out report.json] [--md report.md] [--allow-partial]
 *
 * 目录模式对应官方 `questions/benchmark-v1/`（一个角色一个 JSON 文件）。
 * 没有 --scores 时报告全部 unjudged，退出码 1；--allow-partial 可只生成未判定报告。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  loadPersonaGymDir,
  loadPersonaGymBundle,
  buildPersonaGymPrompt,
  scorePersonaGym,
  personaGymReportRows,
  personaGymMarkdown,
} from '../lib/eval/personagym.js'
import { selectWindow } from '../lib/eval/heartbench-batch.js'
import { makeArgv, readJsonOrJsonl, writeJson } from '../lib/eval/io.js'

const args = makeArgv()
const qPath = args.val('questions')
if (!qPath) {
  console.error('用法：node scripts/eval-personagym.mjs --questions <dir|bundle.json> [--scores ...] [--inspect|--export dir] [--out report.json]')
  process.exit(2)
}

let pack
try {
  const stat = fs.statSync(qPath)
  if (stat.isDirectory()) {
    pack = loadPersonaGymDir(qPath, { expectPerTask: args.int('expect-per-task', 0), expectPersonas: args.int('expect-personas', 0) })
  } else {
    pack = loadPersonaGymBundle(fs.readFileSync(qPath, 'utf8'), {
      personaName: args.val('persona', ''),
      expectPerTask: args.int('expect-per-task', 0),
      expectPersonas: args.int('expect-personas', 0),
    })
  }
} catch (error) {
  console.error(`读取失败：${error.message}`)
  process.exit(1)
}

if (args.has('inspect')) {
  console.log(JSON.stringify({
    ok: pack.ok,
    personas: pack.personas,
    total: pack.total,
    taskCounts: pack.taskCounts,
    badFiles: pack.badFiles?.length ?? 0,
    problems: pack.problems,
    fingerprint: pack.fingerprint,
  }, null, 2))
  process.exit(pack.ok ? 0 : 1)
}

const window = selectWindow(pack.items, { offset: args.int('offset', 0), limit: args.int('limit', 0) })

if (args.has('export')) {
  const outDir = args.val('export')
  fs.mkdirSync(outDir, { recursive: true })
  const lines = []
  for (const item of window.items) {
    const prompt = buildPersonaGymPrompt(item)
    lines.push(JSON.stringify({ id: item.id, persona: item.persona, task: item.task, ...prompt }))
  }
  fs.writeFileSync(path.join(outDir, 'personagym-prompts.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''))
  writeJson(path.join(outDir, 'manifest.json'), {
    dataset: 'personagym',
    source: path.resolve(qPath),
    personas: pack.personas,
    total: pack.total,
    exported: window.items.length,
    taskCounts: pack.taskCounts,
    window: { offset: window.offset, limit: window.limit, start: window.start, end: window.end },
    fingerprint: pack.fingerprint,
    note: '只导出 prompt，不调用生成模型或 judge。',
  })
  console.log(JSON.stringify({ ok: true, exported: window.items.length, dir: outDir }, null, 2))
  process.exit(0)
}

const scoresRes = args.val('scores') ? readJsonOrJsonl(args.val('scores')) : { ok: true, value: [] }
if (!scoresRes.ok) {
  console.error(`--scores 有坏行：${scoresRes.badLines ?? 0}`)
  process.exit(1)
}
const result = scorePersonaGym({
  items: window.items,
  scores: scoresRes.value,
  judgeRuns: args.int('judge-runs', 1),
  allowZero: args.has('allow-zero'),
})
const report = {
  ...result,
  meta: {
    dataset: 'personagym',
    source: path.resolve(qPath),
    scores: args.val('scores') ? path.resolve(args.val('scores')) : '',
    window: { offset: window.offset, limit: window.limit, start: window.start, end: window.end, total: window.total },
    fingerprint: pack.fingerprint,
    packProblems: pack.problems,
  },
  reportRows: personaGymReportRows(result),
}
if (args.val('out')) writeJson(args.val('out'), report)
if (args.val('md')) fs.writeFileSync(args.val('md'), personaGymMarkdown(result))
console.log(JSON.stringify(report, null, 2))
process.exit(!result.complete && !args.has('allow-partial') ? 1 : 0)
