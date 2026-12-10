#!/usr/bin/env node
/** v70 贴吧 protobuf 读取层：参数解析（不联网）。 */
import { parseTid, loadBduss, hasBduss, checkLogin } from '../../lib/channels/tieba-read/api.mjs'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  assert(parseTid('https://tieba.baidu.com/p/10568858008') === '10568858008', 'url')
  assert(parseTid('10568858008') === '10568858008', 'number')
  assert(parseTid('bad') === '', 'bad')
  assert(typeof loadBduss() === 'string', 'bduss')
  assert(typeof hasBduss() === 'boolean', 'has')
  pass += 1; console.log('- ✅ TIEBA-READ-1 贴吧 tid/凭证')
} catch (e) { fail += 1; console.log('- ❌ TIEBA-READ-1：' + e.message) }
try {
  const oldEnv = process.env.TIEBA_BDUSS; const oldFetch = globalThis.fetch
  process.env.TIEBA_BDUSS = 'test-bduss'
  let seen = ''
  globalThis.fetch = async (url) => { seen = String(url); return { json: async () => ({ data: { is_login: true, name_show: 'sakura41' } }) } }
  const r = await checkLogin()
  assert(r.isLogin === true && r.user?.name === 'sakura41', JSON.stringify(r))
  assert(seen.includes('/mo/q/newmoindex'), seen)
  process.env.TIEBA_BDUSS = oldEnv; globalThis.fetch = oldFetch
  pass += 1; console.log('- ✅ TIEBA-READ-2 登录态以 newmoindex 为准')
} catch (e) { fail += 1; console.log('- ❌ TIEBA-READ-2：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
