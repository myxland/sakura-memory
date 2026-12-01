#!/usr/bin/env node
/** v48 LLM temperature 透传。 */
import { createLlmComplete } from '../../lib/learn/llm.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('TEMP-1 透传 temperature', async () => {
  let seen = null
  const llm = {
    listProviders: () => [{ id: 'p' }],
    listModels: async () => [{ id: 'm' }],
    async *stream(opts) { seen = opts; yield { type: 'text-delta', text: '5' } },
  }
  const complete = createLlmComplete({ get: () => llm }, { temperature: 0 })
  const out = await complete({ system: 's', user: 'u' })
  assert(out === '5', out)
  assert(seen?.temperature === 0, JSON.stringify(seen))
})

await check('TEMP-2 指定 provider/model', async () => {
  let seen = null
  const llm = { listProviders: () => [{ id: 'deepseek-official' }], listModels: async () => [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }], async *stream(opts) { seen = opts; yield { type: 'text-delta', text: '5' } } }
  const complete = createLlmComplete({ get: () => llm }, { model: 'deepseek-v4-pro', provider: 'deepseek-official' })
  await complete({ system: 's', user: 'u' })
  assert(seen?.model === 'deepseek-v4-pro' && seen?.provider === 'deepseek-official', JSON.stringify(seen))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
