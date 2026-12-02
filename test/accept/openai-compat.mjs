#!/usr/bin/env node
/** v54 OpenAI 兼容接口最小验收。 */
import { openAiChat } from '../../lib/openai-compat.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('OA-1 chat/completions 形状', async () => {
  const r = await openAiChat({ model: 'x', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }] }, { complete: async ({ system, user }) => system + ':' + user })
  assert(r.object === 'chat.completion' && r.choices[0].message.content === 's:u', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
