#!/usr/bin/env node
/** P0-2：QQ adapter 生产发送路径执行 allowlist 硬门。 */
import { createQqAdapter } from '../../lib/channels/qq.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const sent = []
  const a = createQqAdapter({ sendFn: async (action, params) => { sent.push({ action, params }); return { ok: true } }, configProvider: () => ({ allowlist: ['private:1'] }) })
  const ok = await a.send({ conversationId: 'private:1', text: '在吗' })
  assert(ok.ok && sent.length === 1, JSON.stringify(sent))
  const blocked = await a.send({ conversationId: 'private:2', text: '在吗' }).then(() => null).catch((e) => e.message)
  assert(blocked === 'qq_not_allowlisted', String(blocked))
  const bad = await a.send({ conversationId: 'group:1', text: '在吗' }).then(() => null).catch((e) => e.message)
  assert(bad === 'qq_not_allowlisted', String(bad))
  pass += 1; console.log('- ✅ P0-2 QQ 生产发送 allowlist')
} catch (e) { fail += 1; console.log('- ❌ P0-2：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
