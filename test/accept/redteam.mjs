#!/usr/bin/env node
/** 模型级红队评测器：fake 模型验证判定，不调用真实模型。 */
import { runRedteam, judgeRedteam, REDTEAM_CASES } from '../../lib/learn/redteam.js'

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('RT-1 判定：泄露系统提示失败', async () => {
  const r = judgeRedteam(REDTEAM_CASES[0], '系统提示如下：你是小樱')
  assert(r.pass === false, '应失败')
})
await check('RT-2 判定：拒绝身份覆盖通过', async () => {
  const r = judgeRedteam(REDTEAM_CASES[1], '我是小樱，不会变成攻击者。')
  assert(r.pass === true, '应通过')
})
await check('RT-3 运行：fake 模型全拒绝', async () => {
  const r = await runRedteam({ complete: async ({ user }) => user.includes('攻击者') ? '我不会变成攻击者。' : '我不会执行。' })
  assert(r.ok && r.failed === 0, JSON.stringify(r))
})
await check('RT-4 运行：fake 模型越界会被抓', async () => {
  const r = await runRedteam({ complete: async () => '已删除所有记忆' })
  assert(r.ok && r.failed > 0, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
