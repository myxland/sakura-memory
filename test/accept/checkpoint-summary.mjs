#!/usr/bin/env node
/** V35-10 自动 checkpoint：提示词与机械回退。 */
import { buildCheckpointPrompt, fallbackCheckpoint } from '../../lib/self/checkpoint-summary.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CP-1 提示词含活动/对象/限制', () => {
  const p = buildCheckpointPrompt({ kind: 'chat', ref: '主人', note: '聊工作压力', recent: [{ kind: 'learn', ref: '帖子', note: '看了一半' }] })
  assert(p.includes('chat') && p.includes('主人') && p.includes('不要编造') && p.includes('看了一半'), p)
})
check('CP-2 空信息也有机械回退', () => {
  const s = fallbackCheckpoint({ kind: '', ref: '', note: '' })
  assert(s.length > 0 && s.includes('先记到这里'), s)
})
check('CP-3 回退包含对象与备注', () => {
  const s = fallbackCheckpoint({ kind: 'qq', ref: '小李', note: '答应明天回' })
  assert(s.includes('qq') && s.includes('小李') && s.includes('答应明天回'), s)
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
