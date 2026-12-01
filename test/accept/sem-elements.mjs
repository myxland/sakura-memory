#!/usr/bin/env node
/** v47 六元素结构化检索。 */
import { parseSixElements, buildSixElementQuery, scoreElementOverlap } from '../../lib/sem/elements.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SIX-1 解析六元素', () => {
  const e = parseSixElements('第2章「巧合还是阴谋」 · 陈默 · 求知园 · 老人称巨子与他同名 · 震惊 · 《工程控制论》')
  assert(e.complete && e.chapter.startsWith('第2章') && e.person === '陈默' && e.place === '求知园', JSON.stringify(e))
})
check('SIX-2 查询不含情绪/物品', () => {
  const q = buildSixElementQuery('第2章 · 陈默 · 求知园 · 老人称巨子与他同名 · 震惊 · 《工程控制论》')
  assert(q.includes('陈默') && q.includes('求知园') && !q.includes('震惊') && !q.includes('工程控制论'), q)
})
check('SIX-3 元素重叠', () => {
  const e = parseSixElements('第2章 · 陈默 · 求知园 · 老人称巨子与他同名 · 震惊 · 《工程控制论》')
  assert(scoreElementOverlap(e, '第2章 陈默 在求知园 老人称巨子与他同名').ok, 'should match')
  assert(!scoreElementOverlap(e, '第2章 陈默 在别处').ok, 'should not match')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
