#!/usr/bin/env node
/**
 * v42-25 验收：CharacterEval 解析 / prompt / 外部分数汇总。
 * 全部离线 fixture；不运行 CharacterRM、不联网、不伪造分数。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  loadCharacterEvalPack,
  loadCharacterEvalMetricMap,
  buildCharacterEvalPrompt,
  scoreCharacterEval,
  scoreCharacterMbti,
  characterEvalReportRows,
  characterEvalMarkdown,
  CHARACTER_EVAL_METRICS,
  CHARACTER_EVAL_DIMENSIONS,
} from '../../lib/eval/character-eval.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const fixtures = path.join(repo, 'docs', 'evals', 'fixtures')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-ce-'))
const read = (name) => fs.readFileSync(path.join(fixtures, name), 'utf8')
const scores = read('character-eval-scores.jsonl').trim().split(/\r?\n/).map((x) => JSON.parse(x))
const mbti = JSON.parse(read('character-eval-mbti.json'))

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

const pack = () => loadCharacterEvalPack({
  dataText: read('character-eval-sample.json'),
  profilesText: read('character-eval-profiles.json'),
  metricText: read('character-eval-id2metric.json'),
})

await check('CE42-1 真实数据形状：数组 / context 拆行 / 稀疏指标 / 档案覆盖', () => {
  const p = pack()
  assert(p.ok === true, JSON.stringify(p.problems))
  assert(p.total === 3 && p.roles.length === 2, JSON.stringify({ total: p.total, roles: p.roles }))
  assert(p.items[0].turns.length === 4 && p.items[0].lastSpeaker === '林岸', JSON.stringify(p.items[0].turns))
  assert(p.items[0].metrics.length === 3 && p.items[1].metrics.length === 2, JSON.stringify(p.items.map((x) => x.metrics.map((m) => m.key))))
  assert(p.metricAssignment.items === 2 && p.metricAssignment.metrics === 5, JSON.stringify(p.metricAssignment))
  assert(p.metricAssignment.missingItems.join(',') === '1003', JSON.stringify(p.metricAssignment))
  assert(p.profileCoverage === 0.5 && p.missingProfiles.join(',') === '沈砚', JSON.stringify({ coverage: p.profileCoverage, missing: p.missingProfiles }))
  assert(CHARACTER_EVAL_METRICS.length === 13 && CHARACTER_EVAL_DIMENSIONS.length === 4, '指标口径')
})

await check('CE42-2 生成 prompt：带人物档案 / 全部对话 / 只要角色下一句', () => {
  const p = pack()
  const prompt = buildCharacterEvalPrompt(p.items[0])
  assert(prompt.system.includes('苏小满'), prompt.system)
  assert(prompt.user.includes('旧书店店员') && prompt.user.includes('嘴硬心软'), prompt.user.slice(0, 200))
  assert(prompt.user.includes('林岸：等一个总说自己不饿的人。'), '包含最后一条用户发言')
  assert(prompt.user.includes('只写「苏小满」的下一条回复'), '只要求角色自己的回复')
  const missing = buildCharacterEvalPrompt(p.items[1])
  assert(!missing.user.includes('人物档案'), '没有档案时不伪造档案')
})

await check('CE42-3 加载异常：坏 JSON / 非数组 / 坏行 / 重复 id / 指标未知', () => {
  const bad = loadCharacterEvalPack({ dataText: '{oops' })
  assert(bad.ok === false && bad.reason === 'bad_json', JSON.stringify(bad))
  const notArray = loadCharacterEvalPack({ dataText: '{}' })
  assert(notArray.ok === false && notArray.reason === 'not_array', JSON.stringify(notArray))
  const rows = JSON.parse(read('character-eval-sample.json'))
  const messy = loadCharacterEvalPack({ dataText: JSON.stringify([...rows, rows[0], { id: 'x' }, 'bad']) })
  assert(messy.total === 4 && messy.skipped === 2 && messy.duplicates.join(',') === '1001', JSON.stringify({ total: messy.total, skipped: messy.skipped, dup: messy.duplicates }))
  assert(messy.ok === false, '有重复/坏行时 ok 必须为 false')
  const mm = loadCharacterEvalMetricMap('{"1":[["Imaginary","不存在"]]}')
  assert(mm.unknown.includes('Imaginary') && mm.total === 0, JSON.stringify(mm))
  const mismatch = loadCharacterEvalPack({ dataText: read('character-eval-sample.json'), expect: 999 })
  assert(mismatch.problems.some((x) => x.startsWith('total_mismatch')), JSON.stringify(mismatch.problems))
})

await check('CE42-4 外部分数汇总：只统计已判，缺失不按 0 分', () => {
  const p = pack()
  const r = scoreCharacterEval({ items: p.items, scores, mbti })
  assert(r.judged === 4 && r.coverage === 0.6667, JSON.stringify({ judged: r.judged, coverage: r.coverage }))
  assert(r.score === 16 && r.max === 20 && r.ratio === 0.8, JSON.stringify({ score: r.score, max: r.max, ratio: r.ratio }))
  assert(r.complete === false, '有缺分时不能算完整')
  assert(r.unjudged.byReason.missing_score === 1 && r.unjudged.byReason.missing_metric_assignment === 1, JSON.stringify(r.unjudged.byReason))
  assert(r.dimensions.conversational_ability.judged === 2 && r.dimensions.conversational_ability.score === 9, JSON.stringify(r.dimensions.conversational_ability))
  assert(r.dimensions.character_consistency.judged === 1 && r.dimensions.character_consistency.total === 2, JSON.stringify(r.dimensions.character_consistency))
  assert(r.rows.find((x) => x.id === '1002' && x.metric === 'Utterance').score === null, '缺分不能写成 0')
  assert(r.unknownScores.includes('ImaginaryMetric'), JSON.stringify(r.unknownScores))
  assert(r.dependencies.characterRM.includes('required'), JSON.stringify(r.dependencies))
})

await check('CE42-5 无分数：score/ratio 为 null，不是 0 分', () => {
  const p = pack()
  const r = scoreCharacterEval({ items: p.items, scores: [] })
  assert(r.judged === 0 && r.coverage === 0 && r.complete === false, JSON.stringify({ judged: r.judged }))
  assert(r.score === null && r.max === null && r.ratio === null, JSON.stringify({ score: r.score, max: r.max, ratio: r.ratio }))
  assert(r.rows.every((x) => x.score === null), '所有行 score 都是 null')
  assert(r.unjudged.byReason.missing_score === 5 && r.unjudged.byReason.missing_metric_assignment === 1, JSON.stringify(r.unjudged.byReason))
})

await check('CE42-6 非法分 / 重复分：如实报，不猜', () => {
  const p = pack()
  const rows = [
    { id: '1001', metric: 'Fluency', score: 9 },
    { id: '1001', metric: 'Coherence', score: 'oops' },
    { id: '1001', metric: 'Empathy', score: 4 },
    { id: '1001', metric: 'Empathy', score: 5 },
  ]
  const r = scoreCharacterEval({ items: p.items, scores: rows })
  const fluency = r.rows.find((x) => x.id === '1001' && x.metric === 'Fluency')
  const coherence = r.rows.find((x) => x.id === '1001' && x.metric === 'Coherence')
  assert(fluency.judged === false && fluency.reason === 'invalid_score', JSON.stringify(fluency))
  assert(coherence.judged === false && coherence.reason === 'invalid_score', JSON.stringify(coherence))
  assert(r.duplicateScores.some((x) => x.metric === 'Empathy'), JSON.stringify(r.duplicateScores))
  assert(r.rows.find((x) => x.id === '1001' && x.metric === 'Empathy').judged === true, '最后一条有效分仍可用')
})

await check('CE42-7 MBTI 回测：只做精确匹配，缺 gold 记 unjudged', () => {
  const r = scoreCharacterMbti(mbti)
  assert(r.total === 3 && r.judged === 2 && r.correct === 1, JSON.stringify(r))
  assert(r.accuracy === 0.5 && r.complete === false, JSON.stringify({ acc: r.accuracy, complete: r.complete }))
  assert(r.detail.find((x) => x.id === '1003').reason === 'missing_mbti', JSON.stringify(r.detail))
})

await check('CE42-8 报告行 / markdown 带未判定说明', () => {
  const p = pack()
  const r = scoreCharacterEval({ items: p.items, scores, mbti })
  const rows = characterEvalReportRows(r)
  assert(rows.length === 6 && rows.filter((x) => x.judged).length === 4, JSON.stringify({ len: rows.length }))
  assert(rows.every((x) => x.source === 'character-eval'), 'report row source')
  const md = characterEvalMarkdown(r)
  assert(md.includes('CharacterEval 离线报告') && md.includes('未判定') && md.includes('CharacterRM'), md.slice(0, 300))
  assert(md.includes('n/a') || md.includes('否'), '缺分要显式 n/a / 否')
})

await check('CE42-9 CLI：inspect / export / 缺分退出 1 / allow-partial 退出 0', () => {
  const data = path.join(fixtures, 'character-eval-sample.json')
  const profiles = path.join(fixtures, 'character-eval-profiles.json')
  const metrics = path.join(fixtures, 'character-eval-id2metric.json')
  const scoreFile = path.join(fixtures, 'character-eval-scores.jsonl')
  const mbtiFile = path.join(fixtures, 'character-eval-mbti.json')
  const inspect = run(['scripts/eval-character-eval.mjs', '--data', data, '--profiles', profiles, '--metrics', metrics, '--inspect'])
  assert(inspect.code === 0, `inspect 应 0：${inspect.out.slice(-200)}`)
  const ins = JSON.parse(inspect.out)
  assert(ins.total === 3 && ins.metricAssignment.items === 2 && ins.profileCoverage === 0.5, JSON.stringify(ins))

  const outDir = path.join(tmp, 'export')
  const exported = run(['scripts/eval-character-eval.mjs', '--data', data, '--profiles', profiles, '--metrics', metrics, '--export', outDir])
  assert(exported.code === 0, `export 应 0：${(exported.out + (exported.err ?? '')).slice(-200)}`)
  const lines = fs.readFileSync(path.join(outDir, 'character-eval-prompts.jsonl'), 'utf8').trim().split('\n')
  assert(lines.length === 3 && JSON.parse(lines[0]).user.includes('苏小满'), `导出行数=${lines.length}`)

  const partial = run(['scripts/eval-character-eval.mjs', '--data', data, '--profiles', profiles, '--metrics', metrics, '--scores', scoreFile, '--mbti', mbtiFile, '--allow-partial'])
  assert(partial.code === 0, `allow-partial 应 0：${(partial.out + (partial.err ?? '')).slice(-300)}`)
  const report = JSON.parse(partial.out)
  assert(report.reportRows.length === 6 && report.judged === 4 && report.mbti.accuracy === 0.5, JSON.stringify({ rows: report.reportRows.length, judged: report.judged }))

  const strict = run(['scripts/eval-character-eval.mjs', '--data', data, '--profiles', profiles, '--metrics', metrics, '--scores', scoreFile, '--mbti', mbtiFile])
  assert(strict.code === 1, `缺分默认应 1，实际 ${strict.code}`)
  const noScores = run(['scripts/eval-character-eval.mjs', '--data', data, '--profiles', profiles, '--metrics', metrics])
  assert(noScores.code === 1, `没有分数应 1，实际 ${noScores.code}`)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
