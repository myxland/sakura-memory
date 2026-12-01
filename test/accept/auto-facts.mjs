#!/usr/bin/env node
/** P2-2 显式事实抽取：只抽第一人称明确句。 */
import { extractExplicitFacts } from '../../lib/self/auto-facts.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('AF-1 喜欢/不喜欢', () => {
  const r = extractExplicitFacts('我很喜欢旧书店，我不喜欢吵闹的地方。')
  assert(r.some((x) => x.factKey === 'preference.like' && x.value === '旧书店'), JSON.stringify(r))
  assert(r.some((x) => x.factKey === 'preference.dislike' && x.value === '吵闹的地方'), JSON.stringify(r))
})
check('AF-2 城市/生日/年龄', () => {
  const r = extractExplicitFacts('我住在杭州，我的生日是 4 月 1 日，我今年 16 岁。')
  assert(r.some((x) => x.factKey === 'profile.city'), JSON.stringify(r))
  assert(r.some((x) => x.factKey === 'profile.birthday'), JSON.stringify(r))
  assert(r.some((x) => x.factKey === 'profile.age'), JSON.stringify(r))
})
check('AF-3 不抽猜测句', () => {
  const r = extractExplicitFacts('她喜欢旧书店，我猜的。')
  assert(r.length === 0, JSON.stringify(r))
})
check('AF-4 最多 3 条', () => {
  const r = extractExplicitFacts('我喜欢 A，我不喜欢 B，我住在 C，我今年 20 岁，我在 D 工作。')
  assert(r.length <= 3, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
