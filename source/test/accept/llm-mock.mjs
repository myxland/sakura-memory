#!/usr/bin/env node
/** T19 LLM mock：正常/空/错误。 */
import { createLlmComplete } from '../../lib/learn/llm.js'

let pass = 0
let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const fakeCtx = (chunks) => ({
  get: (k) => k === 'llm' ? {
    listProviders: () => [{ id: 'p' }],
    listModels: async () => [{ id: 'm' }],
    async *stream() { for (const c of chunks) yield c },
  } : null,
})

await check('LLM-1 正常流式拼文本', async () => {
  const complete = createLlmComplete(fakeCtx([{ type: 'text-delta', text: '你' }, { type: 'text-delta', text: '好' }, { type: 'finish', reason: { kind: 'stop' } }]))
  assert(await complete({ system: 's', user: 'u' }) === '你好', 'text')
})
await check('LLM-2 空输出报错', async () => {
  const complete = createLlmComplete(fakeCtx([{ type: 'finish', reason: { kind: 'stop' } }]))
  let err = null
  try { await complete({ system: 's', user: 'u' }) } catch (e) { err = e }
  assert(err && err.message === 'empty_model', String(err))
})
await check('LLM-3 模型错误传播', async () => {
  const complete = createLlmComplete(fakeCtx([{ type: 'finish', reason: { kind: 'error', failure: { message: 'boom' } } }]))
  let err = null
  try { await complete({ system: 's', user: 'u' }) } catch (e) { err = e }
  assert(err && err.message.includes('boom'), String(err))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
