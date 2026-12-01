#!/usr/bin/env node
/**
 * v42 清单 26：InCharacter 离线入口（不跑面试/评委模型）。
 *
 * 用法：
 *   node scripts/eval-incharacter.mjs --characters data/characters.json \
 *     --questionnaire data/questionnaires/BFI.json \
 *     [--labels data/characters_labels.json] [--predictions predictions.json] \
 *     [--character Hermione-en] [--variant annotation] [--questionnaire-name BFI] \
 *     [--inspect] [--export out/] [--out report.json] [--md report.md] [--allow-partial]
 *
 * 没有 --predictions 时报告全部 unjudged；--allow-partial 可只生成未判定报告。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  loadInCharacterCharacters,
  loadInCharacterQuestionnaire,
  loadInCharacterLabels,
  loadInCharacterPredictions,
  buildInCharacterPrompt,
  scoreInCharacter,
  inCharacterReportRows,
  inCharacterMarkdown,
} from '../lib/eval/incharacter.js'
import { makeArgv, readJsonOrJsonl, writeJson } from '../lib/eval/io.js'

const args = makeArgv()
const charPath = args.val('characters')
const qnPath = args.val('questionnaire')
if (!charPath || !qnPath) {
  console.error('用法：node scripts/eval-incharacter.mjs --characters <characters.json> --questionnaire <BFI.json> [--labels ...] [--predictions ...] [--inspect|--export dir]')
  process.exit(2)
}

const readText = (file) => (file ? fs.readFileSync(file, 'utf8') : '')
let charactersRes
let questionnaireRes
let labelsRes
try {
  charactersRes = loadInCharacterCharacters(readText(charPath))
  questionnaireRes = loadInCharacterQuestionnaire(readText(qnPath))
  labelsRes = args.val('labels')
    ? loadInCharacterLabels(readText(args.val('labels')), { variant: args.val('variant', 'annotation'), questionnaire: args.val('questionnaire-name', 'BFI') })
    : { ok: true, labels: {}, total: 0 }
} catch (error) {
  console.error(`读取失败：${error.message}`)
  process.exit(1)
}
if (!charactersRes.ok || !questionnaireRes.ok || !labelsRes.ok) {
  console.error(JSON.stringify({ characters: charactersRes.reason, questionnaire: questionnaireRes.reason, labels: labelsRes.reason }, null, 2))
  process.exit(1)
}

let characters = charactersRes.characters
if (args.val('character')) {
  const want = String(args.val('character'))
  characters = characters.filter((c) => c.id === want || c.name === want)
  if (!characters.length) {
    console.error(`找不到角色：${want}`)
    process.exit(1)
  }
}

if (args.has('inspect')) {
  console.log(JSON.stringify({
    ok: true,
    characters: characters.length,
    characterIds: characters.map((c) => c.id),
    questionnaire: questionnaireRes.name,
    dimensions: questionnaireRes.dimensions,
    questions: questionnaireRes.questions.length,
    range: questionnaireRes.range,
    reverse: questionnaireRes.reverse.length,
    labels: labelsRes.total,
    labelsVariant: labelsRes.variant,
    fingerprint: questionnaireRes.fingerprint,
  }, null, 2))
  process.exit(0)
}

if (args.has('export')) {
  const outDir = args.val('export')
  fs.mkdirSync(outDir, { recursive: true })
  const lines = []
  const mode = args.val('mode', 'interview')
  for (const character of characters) {
    for (const item of questionnaireRes.questions) {
      const prompt = buildInCharacterPrompt(item, { character: character.id, mode })
      lines.push(JSON.stringify({ id: `${character.id}::${item.id}`, character: character.id, dimension: item.dimension, text: item.text, ...prompt }))
    }
  }
  fs.writeFileSync(path.join(outDir, 'incharacter-prompts.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''))
  writeJson(path.join(outDir, 'manifest.json'), {
    dataset: 'incharacter',
    characters: path.resolve(charPath),
    questionnaire: path.resolve(qnPath),
    exported: lines.length,
    mode,
    dimensions: questionnaireRes.dimensions,
    note: '只导出访谈/自评 prompt，不调用角色、面试官或评委模型。',
  })
  console.log(JSON.stringify({ ok: true, exported: lines.length, dir: outDir }, null, 2))
  process.exit(0)
}

let predictionsRes = { ok: true, map: new Map() }
if (args.val('predictions')) {
  const predRes = readJsonOrJsonl(args.val('predictions'))
  if (!predRes.ok) {
    console.error(`--predictions 有坏行：${predRes.badLines ?? 0}`)
    process.exit(1)
  }
  predictionsRes = loadInCharacterPredictions(JSON.stringify(predRes.value))
}
const result = scoreInCharacter({
  questionnaire: questionnaireRes,
  labels: labelsRes.labels,
  predictions: predictionsRes.map,
  characters,
})
const report = {
  ...result,
  meta: {
    dataset: 'incharacter',
    characters: path.resolve(charPath),
    questionnaire: path.resolve(qnPath),
    labels: args.val('labels') ? path.resolve(args.val('labels')) : '',
    predictions: args.val('predictions') ? path.resolve(args.val('predictions')) : '',
    character: args.val('character', ''),
    variant: labelsRes.variant ?? '',
    questionnaireName: args.val('questionnaire-name', 'BFI'),
  },
  reportRows: inCharacterReportRows(result),
}
if (args.val('out')) writeJson(args.val('out'), report)
if (args.val('md')) fs.writeFileSync(args.val('md'), inCharacterMarkdown(result))
console.log(JSON.stringify(report, null, 2))
process.exit(!result.complete && !args.has('allow-partial') ? 1 : 0)
