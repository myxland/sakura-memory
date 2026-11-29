#!/usr/bin/env node
/** v37.6 微信隔离 / 抖音只读。 */
import { createWechatAdapter, normalizeWechat } from '../../lib/channels/wechat.js'
import { createDouyinAdapter } from '../../lib/channels/douyin.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('WX-1 按联系人隔离 + 发送', async () => {
  const got = []
  const a = createWechatAdapter({ sendFn: async (x) => { got.push(x); return { ok: true } } })
  assert(a.memoryPolicy === 'isolated', a.memoryPolicy)
  const n = normalizeWechat({ wxid: 'wx_1', sender: '小李', text: '在吗' })
  assert(n.conversationId === 'wechat:wx_1' && n.sender.name === '小李', JSON.stringify(n))
  await a.send({ conversationId: 'wechat:wx_1', text: '在' })
  assert(got[0].wxid === 'wx_1' && got[0].text === '在', JSON.stringify(got))
})
await check('WX-2 没配置不假装成功', async () => {
  let err = null
  try { await createWechatAdapter().send({ conversationId: 'wechat:wx_1', text: 'x' }) } catch (e) { err = e }
  assert(err && err.message === 'wechat_not_configured', String(err))
})
await check('DY-1 抖音只读', async () => {
  const a = createDouyinAdapter({ readFn: async () => ({ text: '评论一' }) })
  assert(a.capabilities.read && !a.capabilities.send, 'caps')
  const r = await a.read({ url: 'https://www.douyin.com/video/1' })
  assert(r.ok && r.text === '评论一', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
