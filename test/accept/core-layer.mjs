#!/usr/bin/env node
/** v70 核心层快照：自动流程不得改名字/自称/称呼/底线。 */
import { coreOf, sameCore, assertCoreUnchanged } from '../../lib/cards/core.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const a = { name: '小樱', identity: { 名字: '小樱', 自称: '我', 称呼: '你', 底线: '不骗人' } }
  const b = { name: '小樱', identity: { 名字: '小樱', 自称: '我', 称呼: '你', 底线: '不骗人' }, style: 'changed' }
  const c = { name: '小樱', identity: { 名字: '小樱', 自称: '咱', 称呼: '你', 底线: '不骗人' } }
  assert(coreOf(a).name === '小樱', 'core')
  assert(sameCore(a, b), 'same')
  assert(!sameCore(a, c), 'different')
  assert(assertCoreUnchanged(a, b).ok, 'unchanged')
  assert(!assertCoreUnchanged(a, c).ok, 'changed')
  pass += 1; console.log('- ✅ CORE-1 核心层快照/比较')
} catch (e) { fail += 1; console.log('- ❌ CORE-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
