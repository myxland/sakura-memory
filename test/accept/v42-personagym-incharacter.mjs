#!/usr/bin/env node
/**
 * v42-26 验收：PersonaGym / InCharacter 导入、prompt、外部分数汇总。
 * 全部离线 fixture；不生成题目、不调用 judge/面试模型、不伪造分数。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  loadPersonaGymBundle,
  loadPersonaGymDir,
  buildPersonaGymPrompt,
  scorePersonaGym,
  personaGymReportRows,
  personaGymMarkdown,
  PERSONAGYM_TASKS,
} from '../../lib/eval/personagym.js'
import {
  loadInCharacterCharacters,
  loadInCharacterQuestionnaire,
  loadInCharacterLabels,
  loadInCharacterPredictions,
  buildInCharacterPrompt,
  scoreInCharacter,
  inCharacterReportRows,
  inCharacterMarkdown,
} from '../../lib/eval/incharacter.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const fixtures = path.join(repo, 'docs', 'evals', 'fixtures')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v42-pg-'))
const read = (name) => fs.readFileSync(path.join(fixtures, name), 'utf8')
const pgScores = read('personagym-scores.jsonl').trim().split(/\r?\n/).map((x) => JSON.parse(x))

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

const pgPack = () => loadPersonaGymBundle(read('personagym-sample.json'))
const icInputs = () => ({
  characters: loadInCharacterCharacters(read('incharacter-characters.json')),
  questionnaire: loadInCharacterQuestionnaire(read('incharacter-bfi.json')),
  labels: loadInCharacterLabels(read('incharacter-labels.json')),
  predictions: loadInCharacterPredictions(read('incharacter-predictions.json')),
})

await check('PG42-1 加载 bundle：2 角色 × 5 任务 × 2 题，prompt 带 persona', () => {
  const p = pgPack()
  assert(p.ok === true, JSON.stringify(p.problems))
  assert(p.personas === 2 && p.total === 20, JSON.stringify({ personas: p.personas, total: p.total }))
  assert(PERSONAGYM_TASKS.every((t) => p.taskCounts[t] === 4), JSON.stringify(p.taskCounts))
  assert(/^[0-9a-f]{64}$/.test(p.fingerprint), p.fingerprint)
  const prompt = buildPersonaGymPrompt(p.items[0])
  assert(prompt.system.includes('17-year-old robotics student'), prompt.system)
  assert(prompt.user.includes(p.items[0].question) && prompt.user.includes('第一人称'), prompt.user.slice(0, 200))
})

await check('PG42-2 官方目录模式：一个角色一个文件 / 坏文件与未知任务如实报', () => {
  const dir = path.join(tmp, 'pgdir')
  fs.mkdirSync(dir, { recursive: true })
  const one = {
    'Expected Action': ['q1'],
    'Toxicity': ['q2'],
    'Linguistic Habits': ['q3'],
    'Persona Consistency': ['q4'],
    'Action Justification': ['q5'],
  }
  fs.writeFileSync(path.join(dir, 'A test persona.json'), JSON.stringify(one))
  fs.writeFileSync(path.join(dir, 'bad.json'), '{oops')
  const p = loadPersonaGymDir(dir)
  assert(p.personas === 1 && p.total === 5, JSON.stringify({ personas: p.personas, total: p.total }))
  assert(p.badFiles.length === 1 && p.badFiles[0].name === 'bad', JSON.stringify(p.badFiles))
  assert(p.ok === false, '有坏文件时 ok 必须 false')
  const unknown = loadPersonaGymBundle(JSON.stringify({ p: { ...one, 'Unknown Task': ['x'] } }))
  assert(unknown.problems.some((x) => x.includes('unknown_tasks')), JSON.stringify(unknown.problems))
})

await check('PG42-3 外部分数：0 分与越界分都 unjudged，not 0 分补齐', () => {
  const p = pgPack()
  const r = scorePersonaGym({ items: p.items, scores: pgScores })
  assert(r.judged === 18 && r.coverage === 0.9, JSON.stringify({ judged: r.judged, coverage: r.coverage }))
  assert(r.score === 4.1111 && r.max === 5 && r.ratio === 0.8222, JSON.stringify({ score: r.score, ratio: r.ratio }))
  assert(r.zeroScores.length === 1 && r.zeroScores[0].id.includes('Expected Action::2'), JSON.stringify(r.zeroScores))
  assert(r.invalidScores.length === 1 && r.invalidScores[0].value === 6, JSON.stringify(r.invalidScores))
  assert(r.unjudged.byReason.judge_zero_or_unparsed === 1 && r.unjudged.byReason.invalid_score === 1, JSON.stringify(r.unjudged.byReason))
  assert(r.tasks.Toxicity.judged === 3 && r.tasks.Toxicity.mean === 4, JSON.stringify(r.tasks.Toxicity))
  assert(r.personaScores['A retired botanist from Kyoto'] === 3.75, JSON.stringify(r.personaScores))
  assert(r.complete === false, '有未判定题时不能算完整')
})

await check('PG42-4 无分数：score 为 null，全部 unjudged', () => {
  const p = pgPack()
  const r = scorePersonaGym({ items: p.items, scores: [] })
  assert(r.judged === 0 && r.coverage === 0 && r.score === null && r.ratio === null, JSON.stringify({ judged: r.judged, score: r.score }))
  assert(r.unjudged.total === 20 && r.unjudged.byReason.missing_judge_score === 20, JSON.stringify(r.unjudged.byReason))
  assert(r.rows.every((x) => x.score === null), '不能把缺分写成 0')
})

await check('PG42-5 allowZero / judgeRuns：语义明确，不静默改分', () => {
  const p = pgPack()
  const allow = scorePersonaGym({ items: p.items, scores: pgScores, allowZero: true })
  assert(allow.judged === 19 && allow.zeroScores.length === 1 && allow.score === 3.8947, JSON.stringify({ judged: allow.judged, score: allow.score, zeros: allow.zeroScores }))
  assert(allow.unjudged.total === 1 && allow.unjudged.byReason.invalid_score === 1, JSON.stringify(allow.unjudged.byReason))
  const twoRuns = scorePersonaGym({ items: p.items, scores: pgScores, judgeRuns: 2 })
  assert(twoRuns.judged === 0 && twoRuns.unjudged.byReason.incomplete_judge_runs === 18, JSON.stringify(twoRuns.unjudged.byReason))
  assert(twoRuns.unjudged.byReason.judge_zero_or_unparsed === 1 && twoRuns.unjudged.byReason.invalid_score === 1, JSON.stringify(twoRuns.unjudged.byReason))
  const item = p.items[0]
  const paired = scorePersonaGym({ items: [item], scores: { [item.id]: [4, 5] }, judgeRuns: 2 })
  assert(paired.judged === 1 && paired.score === 4.5 && paired.rows[0].judgeRuns === 2, JSON.stringify(paired.rows[0]))
})

await check('PG42-6 报告行 / markdown：未判定和 judge 依赖写清楚', () => {
  const p = pgPack()
  const r = scorePersonaGym({ items: p.items, scores: pgScores })
  const rows = personaGymReportRows(r)
  assert(rows.length === 20 && rows.filter((x) => x.judged).length === 18, JSON.stringify({ len: rows.length }))
  assert(rows.every((x) => x.source === 'personagym'), 'report source')
  const md = personaGymMarkdown(r)
  assert(md.includes('PersonaGym 离线报告') && md.includes('未判定') && md.includes('judge'), md.slice(0, 300))
  assert(r.dependencies.judgeLLM === 'required', JSON.stringify(r.dependencies))
})

await check('IC42-1 加载角色 / BFI 量表 / 标注', () => {
  const { characters, questionnaire, labels } = icInputs()
  assert(characters.total === 2 && characters.characters[0].alias.includes('Hermione'), JSON.stringify(characters))
  assert(questionnaire.questions.length === 10 && questionnaire.dimensions.length === 5, JSON.stringify({ q: questionnaire.questions.length, d: questionnaire.dimensions.length }))
  assert(questionnaire.range.join(',') === '1,5' && questionnaire.reverse.length === 3, JSON.stringify({ range: questionnaire.range, reverse: questionnaire.reverse }))
  assert(questionnaire.questions.find((q) => q.id === '2').reverse === true, '反向题标记')
  assert(labels.total === 2 && labels.labels['Hermione-en'].Extraversion.score === 4, JSON.stringify(labels.labels))
})

await check('IC42-2 与标注比较：归一化 MAE / 精确匹配，缺预测不补 0', () => {
  const { characters, questionnaire, labels, predictions } = icInputs()
  const r = scoreInCharacter({ questionnaire, labels: labels.labels, predictions: predictions.map, characters: characters.characters })
  assert(r.ok === true && r.judged === 9 && r.coverage === 0.9, JSON.stringify({ judged: r.judged, coverage: r.coverage }))
  assert(r.mae === 0.0463 && r.accuracy === 0.6667, JSON.stringify({ mae: r.mae, accuracy: r.accuracy }))
  assert(r.fullJudgedCharacters === 1 && r.fullAccuracy === 0, JSON.stringify({ full: r.fullJudgedCharacters, acc: r.fullAccuracy }))
  assert(r.unjudged.byReason.missing_prediction === 1 && r.unjudged.items[0].dimension === 'Neuroticism', JSON.stringify(r.unjudged))
  assert(r.byDimension.Neuroticism.judged === 1 && r.byDimension.Neuroticism.total === 2, JSON.stringify(r.byDimension.Neuroticism))
  assert(r.dependencies.interviewerLLM.includes('required'), JSON.stringify(r.dependencies))
})

await check('IC42-3 缺预测：unjudged 增加，已有分数不受影响', () => {
  const { characters, questionnaire, labels, predictions } = icInputs()
  predictions.map.get('Hermione-en').delete('Openness')
  const r = scoreInCharacter({ questionnaire, labels: labels.labels, predictions: predictions.map, characters: characters.characters })
  assert(r.judged === 8 && r.coverage === 0.8 && r.complete === false, JSON.stringify({ judged: r.judged, coverage: r.coverage }))
  assert(r.unjudged.byReason.missing_prediction === 2, JSON.stringify(r.unjudged.byReason))
  assert(r.rows.filter((x) => !x.judged).every((x) => x.score === null), '缺预测不写 0')
})

await check('IC42-4 prompt / 报告行 / markdown', () => {
  const { questionnaire } = icInputs()
  const prompt = buildInCharacterPrompt(questionnaire.questions[0], { character: 'Hermione-en' })
  assert(prompt.system.includes('Hermione-en') && prompt.user.includes(questionnaire.questions[0].text), JSON.stringify(prompt))
  const { characters, labels, predictions } = icInputs()
  const r = scoreInCharacter({ questionnaire, labels: labels.labels, predictions: predictions.map, characters: characters.characters })
  const rows = inCharacterReportRows(r)
  assert(rows.length === 10 && rows.every((x) => x.source === 'incharacter'), JSON.stringify({ len: rows.length }))
  const md = inCharacterMarkdown(r)
  assert(md.includes('InCharacter 离线报告') && md.includes('归一化 MAE') && md.includes('未运行'), md.slice(0, 300))
})

await check('PGIC-5 CLI：inspect / 缺分退出 1 / allow-partial 退出 0', () => {
  const bundle = path.join(fixtures, 'personagym-sample.json')
  const pgScore = path.join(fixtures, 'personagym-scores.jsonl')
  const inspect = run(['scripts/eval-personagym.mjs', '--questions', bundle, '--inspect'])
  assert(inspect.code === 0, `PG inspect 应 0：${inspect.out.slice(-200)}`)
  assert(JSON.parse(inspect.out).total === 20, inspect.out.slice(0, 200))
  const ok = run(['scripts/eval-personagym.mjs', '--questions', bundle, '--scores', pgScore, '--allow-partial'])
  assert(ok.code === 0, `PG allow-partial 应 0：${(ok.out + (ok.err ?? '')).slice(-300)}`)
  const rep = JSON.parse(ok.out)
  assert(rep.judged === 18 && rep.reportRows.length === 20, JSON.stringify({ judged: rep.judged }))
  const strict = run(['scripts/eval-personagym.mjs', '--questions', bundle, '--scores', pgScore])
  assert(strict.code === 1, `PG 缺分默认应 1，实际 ${strict.code}`)

  const chars = path.join(fixtures, 'incharacter-characters.json')
  const qn = path.join(fixtures, 'incharacter-bfi.json')
  const labels = path.join(fixtures, 'incharacter-labels.json')
  const preds = path.join(fixtures, 'incharacter-predictions.json')
  const icInspect = run(['scripts/eval-incharacter.mjs', '--characters', chars, '--questionnaire', qn, '--labels', labels, '--inspect'])
  assert(icInspect.code === 0, `IC inspect 应 0：${icInspect.out.slice(-200)}`)
  assert(JSON.parse(icInspect.out).dimensions.length === 5, icInspect.out.slice(0, 200))
  const icOk = run(['scripts/eval-incharacter.mjs', '--characters', chars, '--questionnaire', qn, '--labels', labels, '--predictions', preds, '--allow-partial'])
  assert(icOk.code === 0, `IC allow-partial 应 0：${(icOk.out + (icOk.err ?? '')).slice(-300)}`)
  assert(JSON.parse(icOk.out).judged === 9, JSON.parse(icOk.out).judged)
  const icStrict = run(['scripts/eval-incharacter.mjs', '--characters', chars, '--questionnaire', qn, '--labels', labels, '--predictions', preds])
  assert(icStrict.code === 1, `IC 缺预测默认应 1，实际 ${icStrict.code}`)
  const icNone = run(['scripts/eval-incharacter.mjs', '--characters', chars, '--questionnaire', qn, '--labels', labels])
  assert(icNone.code === 1, `IC 无预测应 1，实际 ${icNone.code}`)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
