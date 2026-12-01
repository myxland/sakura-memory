#!/usr/bin/env node
/** v45 RoleEval 选项打乱，消除位置偏差。 */
import { normalizeQuestion, shuffleQuestionOptions, buildPrompt } from '../../lib/eval/persona-eval.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SHUF-1 答案随选项重映射', () => {
  const q = normalizeQuestion({ id: 'x', question: 'q', options: ['甲', '乙', '丙', '丁'], answer: 'A' })
  const s = shuffleQuestionOptions(q)
  const text = s.options.find((o) => o.key === s.answer)?.text
  assert(text === '甲', `answer=${s.answer} text=${text}`)
  assert(buildPrompt(s).includes('甲'), 'prompt')
})
check('SHUF-2 确定性', () => {
  const q = normalizeQuestion({ id: 'y', question: 'q', options: ['甲', '乙', '丙', '丁'], answer: 'C' })
  const a = shuffleQuestionOptions(q); const b = shuffleQuestionOptions(q)
  assert(JSON.stringify(a) === JSON.stringify(b), 'nondeterministic')
  assert(a.options.find((o) => o.key === a.answer)?.text === '丙', 'map')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
