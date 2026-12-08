#!/usr/bin/env node
/** v70 贴吧 protobuf 读取层：参数解析（不联网）。 */
import { parseTid, loadBduss, hasBduss } from '../../lib/channels/tieba-read/api.mjs'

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
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
