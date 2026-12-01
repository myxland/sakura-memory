#!/usr/bin/env node
/** v38 内部 100 题 fixture：校验格式/答案/可评分。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { importGenericJsonl } from '../../lib/eval/importers.js'
import { scorePredictions } from '../../lib/eval/persona-eval.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const raw = fs.readFileSync(path.join(root, 'docs/evals/internal-persona-100.jsonl'), 'utf8')

check('INT-1 100 题格式', () => {
  const r = importGenericJsonl(raw)
  assert(r.ok && r.total === 100, JSON.stringify(r))
  assert(new Set(r.questions.map((q) => q.id)).size === 100, 'ids')
  assert(r.questions.every((q) => q.options.length === 4 && ['A', 'B', 'C', 'D'].includes(q.answer)), 'options')
})
check('INT-2 全对/全错可评分', () => {
  const qs = importGenericJsonl(raw).questions
  const all = Object.fromEntries(qs.map((q) => [q.id, q.answer]))
  const a = scorePredictions({ questions: qs, predictions: all })
  assert(a.accuracy === 1 && a.total === 100, JSON.stringify(a))
  const b = scorePredictions({ questions: qs, predictions: {} })
  assert(b.accuracy === 0, JSON.stringify(b))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
