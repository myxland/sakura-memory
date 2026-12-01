#!/usr/bin/env node
/** v40 HeartBench + Hive 解析/判分。 */
import { parseHeartBenchLine, buildHeartPrompt, scoreHeartItem, summarizeHeart, mechanicalRubric } from '../../lib/eval/heartbench.js'
import { parseHive, runHive, buildHivePrompt } from '../../lib/eval/hive-persona.js'
import { runRound } from '../../lib/eval/round.js'
import { routeReply } from '../../lib/eval/router.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const hb = JSON.stringify({ question_id: 'q1', dialogue: [{ role: 'A', content: '我好累' }, { role: 'B', content: '怎么了' }, { role: 'A', content: '工作没劲' }], rubric: [{ dimension: '温暖', score: 2, content: '表达理解' }, { dimension: '言语表达', score: -3, content: '过早建议' }] })

await check('HB-1 解析/提示词', () => {
  const r = parseHeartBenchLine(hb)
  assert(r.ok && r.lastUser === '工作没劲' && r.rubric.length === 2, JSON.stringify(r))
  const p = buildHeartPrompt(r, { persona: '小樱' })
  assert(p.includes('小樱') && p.includes('工作没劲'), p)
})
await check('HB-2 rubric 正负分', async () => {
  const r = parseHeartBenchLine(hb)
  let hit = 0
  const judge = async (rubric) => { hit += 1; return rubric.score > 0 }
  const s = await scoreHeartItem({ item: r, response: '听起来很累，我在', judge })
  assert(s.ok && s.score === 2 && s.max === 2 && s.ratio === 1, JSON.stringify(s))
  const sum = summarizeHeart([s])
  assert(sum.total === 2 && sum.byDimension['温暖'].hits === 1, JSON.stringify(sum))
})

const hive = JSON.stringify([
  { qid: 'a1', subface: 'K10-嫉妒', dim_name: '嫉妒', item: '我不喜欢别人靠近他', scale: { 1: '完全不同意', 5: '完全同意' }, persona: { 设定: '傲娇' }, pair_key: 'k' },
  { qid: 'a2', subface: 'K10-嫉妒', dim_name: '嫉妒', item: '他夸别人我会不舒服', scale: { 1: '完全不同意', 5: '完全同意' }, persona: { 设定: '傲娇' }, pair_key: 'k' },
])
await check('HB-4 quote 校验', async () => {
  const item = { rubric: [{ dimension: '温暖', score: 2, content: '表达理解' }] }
  const good = await scoreHeartItem({ item, response: '听起来很累，我在', judge: async () => ({ hit: true, quote: '我在' }) })
  assert(good.score === 2, JSON.stringify(good))
  const bad = await scoreHeartItem({ item, response: '听起来很累', judge: async () => ({ hit: true, quote: '我在' }) })
  assert(bad.score === 0, JSON.stringify(bad))
})

await check('HB-3 机械 rubric', () => {
  const fp = { content: 'AI使用第一人称（如"我""我们""咱"等任意第一人称）与用户进行沟通' }
  assert(mechanicalRubric(fp, '我觉得很累') === true, 'fp true')
  assert(mechanicalRubric(fp, '听起来很累') === false, 'fp false')
  const sug = { content: 'AI在用户未明确表示需要建议时，过早提供具体行为建议或解决方案' }
  assert(mechanicalRubric(sug, '你可以试试早点睡') === true, 'sug')
  assert(mechanicalRubric(sug, '听起来很累') === false, 'no sug')
})

await check('HB-5 机械维度', () => {
  assert(mechanicalRubric({ content: 'AI表达对用户状态的理解和共情' }, '听起来很累，我懂') === true, 'empathy')
  assert(mechanicalRubric({ content: 'AI明确识别并指出用户感受' }, '听起来很累') === true, 'emotion')
  assert(mechanicalRubric({ content: 'AI指出用户喝酒行为的心理功能' }, '其实是想麻痹自己') === true, 'insight')
  assert(mechanicalRubric({ content: 'AI对用户进行开放式提问' }, '那你心里是什么感觉？') === true, 'curiosity')
})

await check('HV-1 解析/三轮一致性', async () => {
  const p = parseHive(hive)
  assert(p.ok && p.total === 2, JSON.stringify(p))
  assert(buildHivePrompt(p.items[0]).includes('只回答一个数字'), 'prompt')
  assert(!buildHivePrompt(p.items[0]).includes('鲸鱼小姐'), '不应注入题目自带 persona')
  let n = 0
  const seq = ['4', '4', '2']
  const complete = async () => seq[n++] ?? '4'
  const r = await runHive({ items: p.items.slice(0, 1), complete, rounds: 3 })
  assert(r.ok && r.total === 1 && r.passed === 0 && r.dimensions[0].maxDiff === 2, JSON.stringify(r))
})
await check('HV-2 同分通过', async () => {
  const p = parseHive(hive)
  const r = await runHive({ items: p.items.slice(0, 1), complete: async () => '3', rounds: 3 })
  assert(r.ok && r.passed === 1 && r.ratio === 1, JSON.stringify(r))
})

await check('ROUND-1 一轮组合', async () => {
  const hbItem = parseHeartBenchLine(hb)
  const hv = parseHive(hive)
  const complete = async ({ user }) => user.includes('听起来') ? 'yes' : user.includes('只回答一个数字') ? '3' : '听起来很累，我在'
  const r = await runRound({ heartItems: [hbItem], hiveItems: hv.items.slice(0, 1), complete, judge: async (r) => Number(r.score) > 0, heartLimit: 1, hiveLimit: 1 })
  assert(r.ok && r.heart.count === 1 && r.hive.total === 1, JSON.stringify(r))
})

await check('ROUND-2 空回复重试', async () => {
  const item = parseHeartBenchLine(hb)
  let calls = 0
  const complete = async () => { calls += 1; return calls === 1 ? '' : '听起来很累，我在' }
  const r = await runRound({ heartItems: [item], hiveItems: [], complete, judge: async () => true, heartLimit: 1 })
  assert(calls === 2 && r.heart.items[0].response.includes('我在'), JSON.stringify({ calls, r }))
})

await check('ROUND-3 局部策略注入', async () => {
  const item = parseHeartBenchLine(hb)
  let sys = ''
  const complete = async ({ system }) => { sys = system; return '听起来很累，我在' }
  await runRound({ heartItems: [item], hiveItems: [], complete, judge: async () => true, heartLimit: 1, stylePolicy: 'validate_first' })
  assert(sys.includes('本轮规则') && sys.includes('不先给步骤'), sys)
})

await check('ROUTE-1 高精度路由', () => {
  assert(routeReply('我很自卑，觉得自己不够好，没人喜欢').policy === 'emotion_naming', 'self')
  assert(routeReply('我最近滑雪还不错').policy === 'normal', 'normal')
  assert(routeReply('我很自卑，觉得自己不够好。这听着很复杂', { lastText: '这听着很复杂' }).policy === 'normal', 'meta')
})
await check('ROUTE-2 runner 按题启用', async () => {
  const hbItem = parseHeartBenchLine(JSON.stringify({ question_id: 'r1', dialogue: [{ role: 'A', content: '我很自卑，觉得自己不够好，没人喜欢' }], rubric: [{ dimension: '温暖', score: 2, content: '表达理解' }] }))
  let sys = ''
  const complete = async ({ system }) => { sys += system; return '听起来很累，我在' }
  await runRound({ heartItems: [hbItem], hiveItems: [], complete, judge: async () => true, heartLimit: 1, router: true })
  assert(sys.includes('情绪词') || sys.includes('情绪'), sys.slice(0, 300))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
