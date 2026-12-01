#!/usr/bin/env node
/** v41 QQ 健康/掉线降级。 */
import { createQqAdapter } from '../../lib/channels/qq.js'
import { ChannelRegistry } from '../../lib/channels/registry.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('QQH-1 失败降级 / 成功恢复', async () => {
  let failNow = true
  const a = createQqAdapter({ sendFn: async () => { if (failNow) throw new Error('napcat_down'); return { ok: true, message_id: 1 } } })
  assert(a.health().ok === true, 'initial')
  const bad = await a.send({ conversationId: 'private:1', text: 'x' }).catch((e) => ({ error: e.message }))
  assert(bad.error === 'napcat_down', JSON.stringify(bad))
  const h1 = a.health()
  assert(h1.ok === false && h1.degraded === true && h1.lastError === 'napcat_down', JSON.stringify(h1))
  failNow = false
  const ok = await a.send({ conversationId: 'private:1', text: 'x' })
  assert(ok.ok === true, JSON.stringify(ok))
  const h2 = a.health()
  assert(h2.ok === true && h2.degraded === false && h2.lastError === null, JSON.stringify(h2))
})
await check('QQH-2 status 返回健康', async () => {
  const a = createQqAdapter({ sendFn: async () => ({ ok: true }) })
  const r = await a.read({ kind: 'status' })
  assert(r.ok === true && r.mode === 'onebot11', JSON.stringify(r))
})

await check('QQH-3 registry 健康查询', async () => {
  const reg = new ChannelRegistry()
  reg.register({ id: 'x', health: () => ({ ok: false, degraded: true }) })
  assert(reg.healthOf('x').ok === false, 'healthOf')
  assert(reg.healthOf('missing') === null, 'missing')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
