#!/usr/bin/env node
/** P-03：频道自动回复按群聊/私聊注入关系语气。 */
import { channelReplySystem } from '../../lib/channels/auto-reply.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const group = channelReplySystem({ conversation_id: 'group:42' })
  const stranger = channelReplySystem({ conversation_id: 'dm:42' })
  assert(group.includes('群聊先让位') && group.includes('不刷屏'), group)
  assert(stranger.includes('称呼：您') && stranger.includes('不调侃'), stranger)
  assert(group.includes('你在回复一条外部消息'), group)
  pass += 1; console.log('- ✅ CH-REGISTER-1 频道群聊/私聊语气')
} catch (e) { fail += 1; console.log('- ❌ CH-REGISTER-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
