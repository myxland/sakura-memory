#!/usr/bin/env node
/** v51 人格评分 prompt：必须是 1-5 数字，不是角色台词。 */
import { buildPersonaRatingPrompt } from '../../lib/eval/heartbench.js'
import { runHeartBench } from '../../lib/eval/round.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PR-1 prompt 只要求数字', () => {
  const p = buildPersonaRatingPrompt({ dialogue: [{ role: 'A', content: '你愿意直接说吗？' }] }, { persona: '她占有欲强' })
  assert(p.includes('只输出一个 1-5 的整数'), p)
  assert(p.includes('不要写角色台词'), p)
  assert(p.includes('她占有欲强'), p)
})

check('PR-2 rating 模式使用数字 prompt', async () => {
  const r = await runHeartBench({ items: [{ id: 'q', dialogue: [{ role: 'A', content: '题' }], rubric: [] }], persona: '设定', rating: true, limit: 1, complete: async () => '4' })
  assert(r.ok && r.items[0].response === '4', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
