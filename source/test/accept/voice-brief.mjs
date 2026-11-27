#!/usr/bin/env node
/** T13 说话方式 brief。 */
import { voiceBrief } from '../../lib/self/expression-style.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('VOICE-1 称呼/句长/语气/例句', () => {
  const s = voiceBrief({ address: '你', length: '短句', tone: '口语', examples: '也没有啦。' })
  assert(s.includes('称呼你') && s.includes('短句') && s.includes('例句') && s.includes('也没有啦'), s)
})
check('VOICE-2 空 voice 不注入', () => {
  assert(voiceBrief({}) === '', 'empty')
  assert(voiceBrief(null) === '', 'null')
})
check('VOICE-3 不认识的字段不硬塞', () => {
  const s = voiceBrief({ foo: 'bar', address: '你' })
  assert(s.includes('称呼你') && !s.includes('bar'), s)
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
