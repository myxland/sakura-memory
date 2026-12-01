#!/usr/bin/env node
/** A2 对话评测 runner 的离线验收（不调真实模型）。 */
import { runChatEval } from '../../lib/learn/chat-eval.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('A2-1', '5 轮对话：保留上下文，返回 transcript', async () => {
  let calls = 0
  const r = await runChatEval({ system: '你是她', rounds: 5, complete: async ({ user }) => { calls += 1; return '回复 ' + calls + '，上下文 ' + String(user).split('用户：').length } })
  assert(r.ok && r.transcript.length === 5, '轮数')
  eq(calls, 5, '模型调用次数')
  assert(r.transcript[4].assistant.includes('上下文 6'), '历史应累积：' + r.transcript[4].assistant)
  return '5 轮'
})

await check('A2-2', '模型失败明确返回', async () => {
  const r = await runChatEval({ system: 'x', rounds: 3, complete: async () => { throw new Error('boom') } })
  assert(r.ok === false && r.reason.includes('model_failed'), '失败')
  return '失败'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# A2 对话 runner')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
