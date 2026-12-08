#!/usr/bin/env node
/** v70 B站请求层：缓存/熔断。 */
import { createBiliClient } from '../../lib/channels/bili-api.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  let calls = 0
  const client = createBiliClient({ minGap: 0, fetchImpl: async () => { calls += 1; return { ok: true, json: async () => ({ code: 0, data: { aid: 1 } }) } } })
  const url = 'https://api.bilibili.com/x/web-interface/view?bvid=BV1'
  const a = await client.getJson(url)
  const b = await client.getJson(url)
  assert(a.ok && b.ok && b.cached === true, 'cache')
  assert(calls === 1, 'one network call: ' + calls)
  calls = 0
  const banned = createBiliClient({ minGap: 0, fetchImpl: async () => { calls += 1; return { ok: true, json: async () => ({ code: -412 }) } } })
  const x = await banned.getJson('https://api.bilibili.com/x/v2/reply/add')
  const y = await banned.getJson('https://api.bilibili.com/x/v2/reply/add')
  assert(!x.ok && x.reason.includes('412'), JSON.stringify(x))
  assert(!y.ok && y.reason === 'banned', JSON.stringify(y))
  assert(calls === 1, 'ban avoids network: ' + calls)
  pass += 1; console.log('- ✅ BAPI-1 B站缓存/熔断')
} catch (e) { fail += 1; console.log('- ❌ BAPI-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
