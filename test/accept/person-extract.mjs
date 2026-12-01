#!/usr/bin/env node
/** P1-4 明确自我介绍的人名抽取。 */
import { extractSelfIntroductions } from '../../lib/self/person-extract.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('EXTRACT-1 真名/网名/叫我', () => {
  const r = extractSelfIntroductions('我叫李明，我的网名是小李，叫我阿明就行。')
  assert(r.includes('李明') && r.includes('小李') && r.includes('阿明'), JSON.stringify(r))
})
check('EXTRACT-2 不猜模糊句子', () => {
  const r = extractSelfIntroductions('我是谁？我也不知道。')
  assert(!r.includes('谁'), JSON.stringify(r))
})
check('EXTRACT-3 限长去重', () => {
  const r = extractSelfIntroductions('我叫小明，我叫小明，我是' + '很长'.repeat(20))
  assert(r.length <= 5 && r.filter((x) => x === '小明').length === 1, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
