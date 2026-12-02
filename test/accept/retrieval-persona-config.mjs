#!/usr/bin/env node
/** v51 检索开关 + 人格逐维提示。 */
import { resolveRetrieval, retrievalFlags } from '../../lib/sem/retrieval-config.js'
import { hintForDimension, hintedQuestion } from '../../lib/eval/persona-hints.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('RC-1 默认保守', () => {
  const r = resolveRetrieval({ hybrid: true })
  assert(r.hybrid && !r.entity && !r.keyRerank, JSON.stringify(r))
  const f = retrievalFlags({ entity: true, keyRerank: true })
  assert(f.entityExpansion && f.keyRerank && !f.hybrid, JSON.stringify(f))
})
check('PH-1 逐维提示', () => {
  assert(hintForDimension('K01-亲密需求').includes('镜像'), 'k01')
  assert(hintForDimension('K17-金钱态度').includes('镜像'), 'k17')
  assert(hintForDimension('K99').length === 0, 'unknown')
  assert(hintedQuestion('K06-冲突处理', '题').startsWith('冲突处理'), 'prefix')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
