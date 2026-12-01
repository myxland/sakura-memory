#!/usr/bin/env node
/** T20 主动投递：假 controller 覆盖成功/失败。 */
import { deliverToSession } from '../../lib/self/proactive-delivery.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('DELIVER-1 成功只调一次 followup', async () => {
  let got = null
  const controller = { resolveAgent: async () => ({ agent: { followup: (m) => { got = m } } }) }
  const r = await deliverToSession({ controller, sessionId: 's1', text: '在吗' })
  assert(r.ok && r.delivered === 1 && got?.content?.[0]?.text === '在吗', JSON.stringify(r))
})
await check('DELIVER-2 resolve 失败', async () => {
  const r = await deliverToSession({ controller: { resolveAgent: async () => ({ error: 'nope' }) }, sessionId: 's1', text: 'x' })
  assert(!r.ok && r.error === 'resolve_failed' && r.detail === 'nope', JSON.stringify(r))
})
await check('DELIVER-3 followup 抛错', async () => {
  const controller = { resolveAgent: async () => ({ agent: { followup: () => { throw new Error('boom') } } }) }
  const r = await deliverToSession({ controller, sessionId: 's1', text: 'x' })
  assert(!r.ok && r.error === 'followup_failed' && r.detail.includes('boom'), JSON.stringify(r))
})
await check('DELIVER-4 没 controller / 没 session', async () => {
  assert(!(await deliverToSession({ sessionId: 's1' })).ok, 'controller')
  assert(!(await deliverToSession({ controller: { resolveAgent: async () => ({}) }, sessionId: '' })).ok, 'session')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
