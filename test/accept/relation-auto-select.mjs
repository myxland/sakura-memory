#!/usr/bin/env node
/** P-03：按真实关系/群聊自动选语气。 */
import { resolveRelationKind, registerBrief } from '../../lib/persona/register.js'
import { groupContext } from '../../lib/world/group.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const owner = resolveRelationKind({ card: { ownerId: 'u1' }, sender: { id: 'u1' } })
  const friend = resolveRelationKind({ card: { relations: [{ subject_ref: 'u2', kind: 'friend' }] }, sender: { id: 'u2' } })
  const stranger = resolveRelationKind({ card: {}, sender: { id: 'u9' } })
  const group = resolveRelationKind({ participants: ['a', 'b', 'c'] })
  assert(owner === 'owner', owner)
  assert(friend === 'friend', friend)
  assert(stranger === 'stranger', stranger)
  assert(group === 'group', group)
  const ctx = groupContext({ room: { participants: ['a', 'b', 'c'] }, card: { id: 'a' }, relations: [] })
  assert(ctx.text.includes('群聊先让位') && ctx.text.includes('不刷屏'), ctx.text)
  assert(registerBrief({ kind: group }).includes('群聊先让位'), 'brief')
  pass += 1; console.log('- ✅ RELAUTO-1 自动关系/群聊语气')
} catch (e) { fail += 1; console.log('- ❌ RELAUTO-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
