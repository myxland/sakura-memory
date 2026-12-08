#!/usr/bin/env node
/** v70 微信 webhook 发送：仍需审核，不自动加人。 */
import { createWechatAdapter } from '../../lib/channels/wechat.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  let called = null
  const a = createWechatAdapter({ webhookUrl: 'http://local/hook', fetchImpl: async (url, opts) => { called = { url, body: JSON.parse(opts.body) }; return { ok: true, json: async () => ({ ok: true, id: 'm1' }) } } })
  assert(a.health().configured === true, 'configured')
  const r = await a.send({ conversationId: 'wechat:wx1', text: '你好' })
  assert(r.ok && called.url === 'http://local/hook' && called.body.wxid === 'wx1' && called.body.text === '你好', JSON.stringify({ r, called }))
  pass += 1; console.log('- ✅ WECHAT-1 webhook 发送')
} catch (e) { fail += 1; console.log('- ❌ WECHAT-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
