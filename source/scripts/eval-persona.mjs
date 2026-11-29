#!/usr/bin/env node
/** v38 离线评分：已有模型答案 → 逐题/分维度报告，不调用模型。 */
import fs from 'node:fs'
import path from 'node:path'
import { importGenericJsonl, importRoleEvalCsv } from '../lib/eval/importers.js'
import { scorePredictions, reportMarkdown } from '../lib/eval/persona-eval.js'

const args = process.argv.slice(2)
const get = (name, fallback = '') => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback }
const qPath = get('questions')
const pPath = get('predictions')
const out = get('out')
if (!qPath) { console.error('usage: node scripts/eval-persona.mjs --questions <csv|jsonl> --predictions <jsonl> [--out report.md]'); process.exit(2) }

const raw = fs.readFileSync(qPath, 'utf8')
const parsed = path.extname(qPath).toLowerCase() === '.csv' ? importRoleEvalCsv(raw, { dimension: get('dimension', 'roleval') }) : importGenericJsonl(raw, { dimension: get('dimension', 'default') })
if (!parsed.ok) { console.error('import failed:', parsed.reason); process.exit(1) }
const questions = parsed.questions.filter((q) => q.answer)

let predictions = {}
if (pPath) {
  for (const line of fs.readFileSync(pPath, 'utf8').split(/\r?\n/)) {
    const s = line.trim(); if (!s) continue
    try { const x = JSON.parse(s); predictions[String(x.id)] = String(x.choice ?? x.answer ?? x.picked ?? '').toUpperCase() } catch { /* skip */ }
  }
}
const result = scorePredictions({ questions, predictions })
const md = reportMarkdown(result)
if (out) fs.writeFileSync(out, md)
console.log(md)
console.log(`\n评分题数：${questions.length}；有预测：${Object.keys(predictions).length}`)
