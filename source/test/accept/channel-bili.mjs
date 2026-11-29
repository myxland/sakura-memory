#!/usr/bin/env node
/** v37.3 B站只读 adapter：fixture，不联网。 */
import { createBiliAdapter } from '../../lib/channels/bili.js'
import { ChannelRegistry } from '../../lib/channels/registry.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const fakeFetch = async (url) => {
  if (String(url).includes('/view')) return { ok: true, json: async () => ({ data: { aid: 123 } }) }
  return { ok: true, json: async () => ({ data: { replies: [{ content: { message: '第一条热评' } }, { content: { message: '<b>第二条</b>' } }] } }) }
}

await check('BILI-1 只读评论', async () => {
  const a = createBiliAdapter({ fetchImpl: fakeFetch })
  assert(a.capabilities.read && !a.capabilities.send, 'caps')
  const r = await a.read({ kind: 'comments', url: 'https://www.bilibili.com/video/BV1xx411c7mD', limit: 5 })
  assert(r.ok && r.bvid === 'BV1xx411c7mD' && r.items.length === 2, JSON.stringify(r))
  assert(r.items[0] === '第一条热评' && r.items[1] === '第二条', JSON.stringify(r.items))
})
await check('BILI-2 无 bvid / 不支持 kind', async () => {
  const a = createBiliAdapter({ fetchImpl: fakeFetch })
  assert((await a.read({ kind: 'comments', url: 'https://example.com' })).reason === 'no_bvid', 'bvid')
  assert((await a.read({ kind: 'video', url: 'https://www.bilibili.com/video/BV1xx411c7mD' })).reason === 'unsupported_kind', 'kind')
})
await check('BILI-3 registry read + send 明确拒绝', async () => {
  const reg = new ChannelRegistry(); const a = createBiliAdapter({ fetchImpl: fakeFetch }); reg.register(a)
  const r = await reg.read('bili', { kind: 'comments', url: 'https://www.bilibili.com/video/BV1xx411c7mD' })
  assert(r.ok && r.result.items.length === 2, JSON.stringify(r))
  const s = await reg.send('bili', { text: 'x' })
  assert(!s.ok && s.error === 'send_not_supported', JSON.stringify(s))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
