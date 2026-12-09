#!/usr/bin/env node
/** P-05：回合级说/不说、长度、追问、收尾。 */
import { planTurn, turnPlanBrief } from '../../lib/persona/turn-plan.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const group = planTurn({ text: '在吗', isGroup: true, addressed: false })
  assert(group.reply === false && group.reasons.some((x) => x.includes('让位')), JSON.stringify(group))
  const groupAt = planTurn({ text: '在吗', isGroup: true, addressed: true })
  assert(groupAt.reply === true && groupAt.maxSentences === 2, JSON.stringify(groupAt))
  const spamming = planTurn({ text: '在吗', isGroup: true, addressed: true, lastAt: Date.now() - 1000 })
  assert(spamming.reply === false && spamming.reasons.some((x) => x.includes('刷屏')), JSON.stringify(spamming))
  const comfort = planTurn({ text: '今天好累想哭' })
  assert(comfort.scene === 'comfort' && comfort.ask === false && comfort.close === true, JSON.stringify(comfort))
  const low = planTurn({ text: '今天发生了很多事', energy: 0.1 })
  assert(low.maxSentences === 1 && low.ask === false, JSON.stringify(low))
  const short = planTurn({ text: '嗯' })
  assert(short.maxSentences === 1 && short.ask === false, JSON.stringify(short))
  assert(turnPlanBrief({ text: '在吗', isGroup: true, addressed: false }).includes('先不说'), turnPlanBrief({ text: '在吗', isGroup: true, addressed: false }))
  pass += 1; console.log('- ✅ TURN-1 说/不说/长度/追问/收尾')
} catch (e) { fail += 1; console.log('- ❌ TURN-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
