#!/usr/bin/env node
/** v58 指代消解。 */
import { resolveReference } from '../../lib/self/coref.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const persons = [{ id: 'p1', name: '知世', role: 'friend' }, { id: 'p2', name: '小樱', role: 'friend' }]
check('CF-1 最近人物', () => {
  const r = resolveReference({ query: '她今天来吗', persons, lastPersonId: 'p1' })
  assert(r.ok && r.person.name === '知世', JSON.stringify(r))
})
check('CF-2 唯一候选', () => {
  const r = resolveReference({ query: '她今天来吗', persons: [persons[0]] })
  assert(r.ok && r.reason === 'single_person', JSON.stringify(r))
})
check('CF-3 多候选', () => {
  const r = resolveReference({ query: '她今天来吗', persons })
  assert(!r.ok && r.reason === 'ambiguous', JSON.stringify(r))
})
check('CF-4 无代词', () => {
  assert(!resolveReference({ query: '知世今天来吗', persons }).ok, 'no pronoun')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
