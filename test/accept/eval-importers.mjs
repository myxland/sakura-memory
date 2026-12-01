#!/usr/bin/env node
/** v38 导入器：RoleEval CSV / JSONL。 */
import { importRoleEvalCsv, importGenericJsonl, parseCsvLine } from '../../lib/eval/importers.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('IMP-1 CSV 解析', () => {
  assert(parseCsvLine('a,"b,c",d').join('|') === 'a|b,c|d', 'csv')
  const r = importRoleEvalCsv('id,question,A,B,C,D,answer\n1,她喜欢什么,旧书,商场,网吧,车站,A\n', { dimension: 'knowledge' })
  assert(r.ok && r.total === 1 && r.questions[0].options.length === 4, JSON.stringify(r))
  assert(r.questions[0].answer === 'A' && r.questions[0].dimension === 'knowledge', JSON.stringify(r.questions[0]))
})
check('IMP-2 CSV 无 answer 保留空', () => {
  const r = importRoleEvalCsv('id,question,A,B,C,D\n1,题,一,二,三,四\n')
  assert(r.ok && r.questions[0].answer === '', JSON.stringify(r))
})
check('IMP-3 JSONL', () => {
  const r = importGenericJsonl('{"id":"a","question":"q","options":["1","2"],"answer":"B"}\n{"id":"b","question":"q2","options":{"A":"x","B":"y"},"answer":"a"}')
  assert(r.ok && r.total === 2 && r.questions[1].answer === 'A', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
