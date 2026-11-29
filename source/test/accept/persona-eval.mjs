#!/usr/bin/env node
/** v38 角色评测 harness：mock 模型，不联网。 */
import { parseChoice, runEval, reportMarkdown, normalizeQuestion, scorePredictions } from '../../lib/eval/persona-eval.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('EVAL-1 选项解析', () => {
  assert(parseChoice('A') === 'A', 'A')
  assert(parseChoice('答案：C') === 'C', 'C')
  assert(parseChoice('我觉得是 B，因为') === 'B', 'B')
  assert(parseChoice('不知道') === '', 'empty')
})
await check('EVAL-2 逐题评分/分维度', async () => {
  const qs = [
    { id: '1', dimension: 'knowledge', question: '1+1', options: ['1', '2'], answer: 'B' },
    { id: '2', dimension: 'knowledge', question: '2+2', options: ['4', '5'], answer: 'A' },
    { id: '3', dimension: 'style', question: '她会怎么说话', options: ['短句', '长文'], answer: 'A' },
  ]
  const complete = async ({ user }) => user.includes('2+2') ? 'B' : user.includes('1+1') ? 'B' : 'A'
  const r = await runEval({ questions: qs, complete })
  assert(r.ok && r.total === 3 && r.correct === 2, JSON.stringify(r))
  assert(r.byDimension.knowledge.total === 2 && r.byDimension.knowledge.correct === 1, JSON.stringify(r.byDimension))
  assert(r.byDimension.style.accuracy === 1, JSON.stringify(r.byDimension))
  assert(reportMarkdown(r).includes('66.7%'), reportMarkdown(r))
})
await check('EVAL-3 空题/异常输出', async () => {
  const r = await runEval({ questions: [], complete: async () => 'A' })
  assert(r.ok && r.total === 0 && r.accuracy === 0, JSON.stringify(r))
  const q = normalizeQuestion({ question: 'x', options: { A: 'a', B: 'b' }, answer: 'a' })
  assert(q.options.length === 2 && q.answer === 'A', JSON.stringify(q))
})

await check('EVAL-4 离线预测评分', async () => {
  const qs = [{ id: 'a', dimension: 'x', question: 'q', options: ['1', '2'], answer: 'B' }, { id: 'b', dimension: 'x', question: 'q', options: ['1', '2'], answer: 'A' }]
  const r = scorePredictions({ questions: qs, predictions: { a: 'B', b: 'B' } })
  assert(r.total === 2 && r.correct === 1 && r.accuracy === 0.5, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
