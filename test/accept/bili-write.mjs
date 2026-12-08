#!/usr/bin/env node
/** v69 B站登录/回复协议（离线桩）。 */
import { biliLoginStatus, postBiliReply } from '../../lib/channels/bili-write.js'

const cookie = 'SESSDATA=x; bili_jct=csrf123'
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }

try {
  const fetchLogin = async () => ({ ok: true, json: async () => ({ code: 0, data: { isLogin: 1, uname: 'tester', mid: 1 } }) })
  const login = await biliLoginStatus({ cookie, fetchImpl: fetchLogin })
  assert(login.ok && login.loggedIn && login.uname === 'tester', JSON.stringify(login))
  pass += 1; console.log('- ✅ BW-1 B站登录态')

  const calls = []
  const fetchReply = async (url, opts = {}) => {
    calls.push({ url, opts })
    if (url.includes('/view?')) return { ok: true, json: async () => ({ code: 0, data: { aid: 42 } }) }
    return { ok: true, json: async () => ({ code: 0, data: { rpid: 9 } }) }
  }
  const r = await postBiliReply({ bvid: 'BV1xx', message: '好耶（AI）', cookie, root: '100', parent: '101', fetchImpl: fetchReply })
  assert(r.ok && r.aid === 42, JSON.stringify(r))
  const call = calls.find((c) => c.url.includes('/x/v2/reply/add'))
  assert(call, 'no reply call')
  const body = call.opts.body.toString()
  assert(body.includes('csrf=csrf123') && body.includes('oid=42') && body.includes('root=100') && body.includes('parent=101'), body)
  pass += 1; console.log('- ✅ BW-2 B站回复')
} catch (e) { fail += 1; console.log('- ❌ ' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
