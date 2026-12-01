#!/usr/bin/env node
/** v37.4 QQ OneBot 适配：fixture，不联网。 */
import { createQqAdapter, normalizeOneBot } from '../../lib/channels/qq.js'
import { ChannelRegistry } from '../../lib/channels/registry.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('QQ-1 私聊/群聊归一', async () => {
  const a = normalizeOneBot({ message_type: 'private', user_id: 123, raw_message: '在吗', sender: { nickname: '小李' } })
  assert(a.conversationId === 'private:123' && a.text === '在吗', JSON.stringify(a))
  const b = normalizeOneBot({ message_type: 'group', group_id: 9, user_id: 2, raw_message: '大家好', sender: { card: '阿明' } })
  assert(b.conversationId === 'group:9' && b.sender.name === '阿明', JSON.stringify(b))
})
await check('QQ-2 发送走 send_private/group', async () => {
  const calls = []
  const q = createQqAdapter({ sendFn: async (action, params) => { calls.push([action, params]); return { status: 'ok' } } })
  assert((await q.send({ conversationId: 'private:123', text: '在' })).status === 'ok', 'private')
  await q.send({ conversationId: 'group:9', text: '好' })
  assert(calls[0][0] === 'send_private_msg' && calls[1][0] === 'send_group_msg', JSON.stringify(calls))
})
await check('QQ-3 没配置不假装成功', async () => {
  const reg = new ChannelRegistry(); reg.register(createQqAdapter())
  const r = await reg.send('qq', { conversationId: 'private:1', text: 'x' })
  assert(!r.ok && r.error === 'send_failed', JSON.stringify(r))
  const s = await reg.read('qq', { kind: 'status' })
  assert(s.ok && s.result.configured === false, JSON.stringify(s))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
