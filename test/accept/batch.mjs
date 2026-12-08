#!/usr/bin/env node
/** v70 对话攒批：同会话等安静再回。 */
import { planBatches } from '../../lib/channels/batch.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const now = Date.now()
  const items = [
    { channel: 'qq', conversation_id: 'private:1', text: '在吗', at: new Date(now - 1000).toISOString() },
    { channel: 'qq', conversation_id: 'private:1', text: '今天好累', at: new Date(now - 500).toISOString() },
    { channel: 'qq', conversation_id: 'private:2', text: '你好', at: new Date(now - 10000).toISOString() },
  ]
  const plan = planBatches(items, { nowMs: now, quietMs: 3000, maxWaitMs: 45000 })
  const p1 = plan.find((x) => x.conversationId === 'private:1')
  const p2 = plan.find((x) => x.conversationId === 'private:2')
  assert(p1.skip && p1.reason === 'quiet', JSON.stringify(p1))
  assert(!p2.skip && p2.text === '你好', JSON.stringify(p2))
  const later = planBatches(items, { nowMs: now + 5000, quietMs: 3000 })
  assert(!later.find((x) => x.conversationId === 'private:1').skip, 'after quiet')
  assert(later.find((x) => x.conversationId === 'private:1').text.includes('今天好累'), 'combined')
  assert(planBatches(items, { nowMs: now, quietMs: 0 })[0].reason === 'disabled', 'disabled')
  pass += 1; console.log('- ✅ BATCH-1 对话攒批')
} catch (e) { fail += 1; console.log('- ❌ BATCH-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
