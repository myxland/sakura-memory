#!/usr/bin/env node
/** v70 QQ 硬规则：禁自动加人，只允许白名单会话。 */
import { guardQqAction, qqConversationAllowed } from '../../lib/channels/qq-guard.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  for (const a of ['add_friend', 'add_group', 'join_group', '加好友', '拉群']) assert(!guardQqAction(a).ok, a)
  assert(guardQqAction('send_msg').ok, 'send')
  assert(qqConversationAllowed({ conversationId: 'group:1', allowlist: ['group:1'] }).ok, 'allowed')
  assert(!qqConversationAllowed({ conversationId: 'group:2', allowlist: ['group:1'] }).ok, 'not allowed')
  assert(!qqConversationAllowed({ conversationId: 'group:1', allowlist: [] }).ok, 'empty list')
  pass += 1; console.log('- ✅ QQ-GUARD-1 禁自动加人/白名单')
} catch (e) { fail += 1; console.log('- ❌ QQ-GUARD-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
