#!/usr/bin/env node
/** v50 三路融合 + 句子重排。 */
import { fuseHits, rrf } from '../../lib/sem/hybrid.js'
import { rerankSentences, diverseSelect } from '../../lib/sem/rerank.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('HY-1 RRF 融合', () => {
  const r = rrf([['a', 'b'], ['b', 'c']])
  assert(r[0].id === 'b', JSON.stringify(r))
  const f = fuseHits({ lexical: [{ id: 'x' }], entity: [{ id: 'y' }], semantic: [{ id: 'z' }] })
  assert(f.length === 3, JSON.stringify(f))
})
check('HY-2 句子重排', () => {
  const r = rerankSentences('信用点', '今天天气很好。陈默的信用点是0。信用点可以消费。')
  assert(r[0].sentence.includes('信用点'), JSON.stringify(r))
})
check('HY-3 多样性', () => {
  const r = diverseSelect([{ group: 'a' }, { group: 'a' }, { group: 'a' }, { group: 'b' }], { limit: 3, maxPerGroup: 2 })
  assert(r.length === 3 && r.filter((x) => x.group === 'a').length === 2, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
