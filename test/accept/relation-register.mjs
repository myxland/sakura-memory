#!/usr/bin/env node
/** P-03：主人/朋友/陌生人/群聊四套语气，且可被卡覆盖。 */
import { resolveRegister, registerBrief, REGISTERS } from '../../lib/persona/register.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(Object.keys(REGISTERS).length === 4, 'four registers')
  const owner = resolveRegister({ kind: 'owner', card: { addressOwner: '老公' } })
  const friend = resolveRegister({ kind: 'friend', card: { addressFriend: '阿明' } })
  const stranger = resolveRegister({ kind: 'stranger', card: { relationStranger: '不熟，先客气' } })
  const group = resolveRegister({ kind: 'group' })
  assert(owner.address === '老公' && owner.allowTease === true, JSON.stringify(owner))
  assert(friend.address === '阿明', JSON.stringify(friend))
  assert(stranger.address === '您' && stranger.allowTease === false, JSON.stringify(stranger))
  assert(group.groupWait === true && group.maxSentences === 2, JSON.stringify(group))
  const brief = registerBrief({ kind: 'group' })
  assert(brief.includes('群聊先让位') && brief.includes('不刷屏'), brief)
  assert(owner.maxSentences !== stranger.maxSentences, '长度应不同')
  pass += 1; console.log('- ✅ REGISTER-1 四套关系语气')
} catch (e) { fail += 1; console.log('- ❌ REGISTER-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
