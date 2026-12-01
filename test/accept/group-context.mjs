#!/usr/bin/env node
/** P2-13 群体互动：房间参与者与关系。 */
import { groupContext } from '../../lib/world/group.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('GROUP-1 有关系的按关系，不认识的按陌生人', () => {
  const r = groupContext({
    room: { participants: ['card_a', 'card_b', 'card_c'] },
    card: { id: 'card_a' },
    relations: [{ subject_ref: 'card_b', label: '小李', kind: 'friend', strength: 0.7 }],
  })
  assert(r.attitudes.length === 2, JSON.stringify(r))
  assert(r.attitudes.find((x) => x.ref === 'card_b').kind === 'friend', 'friend')
  assert(r.attitudes.find((x) => x.ref === 'card_c').kind === 'stranger', 'stranger')
  assert(r.text.includes('小李') && r.text.includes('陌生人'), r.text)
})
check('GROUP-2 没房间/没参与者不硬编', () => {
  const r = groupContext({ room: null, card: { id: 'a' } })
  assert(r.attitudes.length === 0 && r.text === '', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
