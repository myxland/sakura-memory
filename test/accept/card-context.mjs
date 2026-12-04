#!/usr/bin/env node
/** v58 卡片资料查询。 */
import { cardContext, searchContext } from '../../lib/cards/card-context.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CC-1 按 section 查询', () => {
  const card = { world: '友枝町', routine: [{ from: '07:00', to: '08:00', doing: '起床' }], goals: ['在一起'], fears: ['被丢下'], boundaries: ['不骗人'] }
  assert(cardContext(card).world === '友枝町', 'world')
  assert(cardContext(card, { section: 'routine' }).routine.length === 1, 'routine')
  assert(cardContext(card, { section: 'world' }).goals.length === 0, 'section')
  const hit = searchContext({ ...card, world: '友枝町的商店街', routine: [{ from: '07:00', to: '08:00', doing: '起床' }] }, '起床')
  assert(hit.some((x) => x.section === 'routine'), JSON.stringify(hit))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
