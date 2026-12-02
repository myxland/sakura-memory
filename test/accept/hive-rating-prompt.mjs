#!/usr/bin/env node
/** v52 Hive 评分口径：只输出 1-5，不写角色台词。 */
import { buildHivePrompt, parseRating, HIVE_SYSTEM } from '../../lib/eval/hive-persona.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('HV-1 prompt 只要求数字', () => {
  const p = buildHivePrompt({ item: '你愿意靠近吗？', scale: { 1: '完全不同意', 5: '完全同意' } }, { persona: '她占有欲强' })
  assert(p.includes('只给 1-5 的数字'), p)
  assert(p.includes('只回答一个数字'), p)
  assert(HIVE_SYSTEM.includes('1-5'), HIVE_SYSTEM)
})
check('HV-2 解析数字', () => {
  assert(parseRating('4') === 4, '4')
  assert(parseRating('3（有点）') === 3, 'roleplay')
  assert(parseRating('不知道') === null, 'none')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
