#!/usr/bin/env node
/**
 * v42-22 验收：可注入 complete 的模型路由器分类器。
 * 覆盖 prompt / JSON 解析 / 三种标签映射 / 失败回退（缺 complete、抛错、超时、坏 JSON、标签越界）。
 * 全部 fake complete，不联网。
 */
import { buildClassifierPrompt, parseClassifierReply, classifyRoute, policyForLabel, normalizeLabel, makePolicyResolver, ROUTER_LABELS, LABEL_TO_POLICY } from '../../lib/eval/model-router.js'
import { loadHeartPack, runHeartBatch } from '../../lib/eval/heartbench-batch.js'

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try {
    await fn()
    pass += 1
    console.log(`- ✅ ${name}`)
  } catch (error) {
    fail += 1
    console.log(`- ❌ ${name}：${error.message}`)
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }

const SELF_DOUBT = '我很自卑，觉得自己不够好，没人喜欢'
const ASK_HELP = '我很自卑，觉得自己不够好，你说我该怎么办'

await check('RC42-1 标签与策略映射', () => {
  assert(ROUTER_LABELS.join(',') === 'emotion_naming,allow_advice,normal', ROUTER_LABELS.join(','))
  assert(LABEL_TO_POLICY.emotion_naming === 'emotion_naming', 'emotion_naming')
  assert(LABEL_TO_POLICY.allow_advice === 'emotion_naming_allow_advice', 'allow_advice')
  assert(LABEL_TO_POLICY.normal === 'normal', 'normal')
  assert(policyForLabel('allow_advice') === 'emotion_naming_allow_advice', 'policyForLabel')
  assert(policyForLabel('emotion_naming_allow_advice') === 'emotion_naming_allow_advice', '别名应归一')
  assert(policyForLabel('没这个标签') === 'normal', '未知标签应回到 normal，不猜')
  assert(normalizeLabel('情绪命名') === 'emotion_naming', '中文别名')
})

await check('RC42-2 分类 prompt：三标签 + 只输出 JSON + 最后一条单列', () => {
  const p = buildClassifierPrompt({ userText: SELF_DOUBT, lastText: '我该怎么办', persona: '小樱' })
  assert(p.system.includes('JSON'), p.system)
  assert(p.user.includes('emotion_naming') && p.user.includes('allow_advice') && p.user.includes('normal'), '三标签都应出现')
  assert(p.user.includes('只输出 JSON'), '应要求 JSON')
  assert(p.user.includes('用户最后一条发言：我该怎么办'), '最后一条应单列（是否问办法只看它）')
  assert(p.user.includes('小樱'), 'persona 应注入')
  const long = buildClassifierPrompt({ userText: 'x'.repeat(5000), lastText: 'y'.repeat(5000) })
  assert(long.user.length < 4000, `prompt 应截断，实际 ${long.user.length}`)
})

await check('RC42-3 JSON 解析：裸 JSON / 代码围栏 / 标签词', () => {
  const plain = parseClassifierReply('{"label":"emotion_naming","reason":"自我否定"}')
  assert(plain.ok && plain.label === 'emotion_naming' && plain.reason === '自我否定', JSON.stringify(plain))
  const fenced = parseClassifierReply('```json\n{"label":"allow_advice","reason":"在问办法"}\n```')
  assert(fenced.ok && fenced.label === 'allow_advice', JSON.stringify(fenced))
  const bare = parseClassifierReply('normal')
  assert(bare.ok && bare.label === 'normal', JSON.stringify(bare))
  const prefixed = parseClassifierReply('判断如下：{"policy":"emotion_naming"}')
  assert(prefixed.ok && prefixed.label === 'emotion_naming', JSON.stringify(prefixed))
})

await check('RC42-4 JSON 解析失败：如实报原因，不猜标签', () => {
  const empty = parseClassifierReply('')
  assert(empty.ok === false && empty.reason === 'empty_reply', JSON.stringify(empty))
  const noJson = parseClassifierReply('我觉得应该情绪命名吧')
  assert(noJson.ok === false && noJson.reason === 'no_json', JSON.stringify(noJson))
  const badJson = parseClassifierReply('{"label": "x",}')
  assert(badJson.ok === false && badJson.reason.startsWith('bad_json'), JSON.stringify(badJson))
  const badLabel = parseClassifierReply('{"label":"do_something"}')
  assert(badLabel.ok === false && badLabel.reason === 'invalid_label', JSON.stringify(badLabel))
  assert(badLabel.value === 'do_something', '应回带越界值供排查')
})

await check('RC42-5 模型成功：三标签 → 三种策略', async () => {
  for (const [label, policy] of Object.entries(LABEL_TO_POLICY)) {
    const out = await classifyRoute({ complete: async () => JSON.stringify({ label, reason: 'r' }), userText: SELF_DOUBT })
    assert(out.ok && out.source === 'model' && out.label === label && out.policy === policy && out.degraded === false, JSON.stringify(out))
  }
})

await check('RC42-6 回退：坏 JSON / 抛错 / 缺 complete', async () => {
  const badJson = await classifyRoute({ complete: async () => 'not json at all', userText: SELF_DOUBT })
  assert(badJson.ok && badJson.source === 'fallback_rules' && badJson.degraded === true, JSON.stringify(badJson))
  assert(badJson.label === 'emotion_naming' && badJson.policy === 'emotion_naming', JSON.stringify(badJson))
  assert(badJson.fallbackReason === 'no_json' && badJson.rulePolicy === 'emotion_naming', JSON.stringify(badJson))

  const thrown = await classifyRoute({ complete: async () => { throw new Error('502') }, userText: SELF_DOUBT })
  assert(thrown.source === 'fallback_rules' && thrown.fallbackReason.startsWith('complete_error'), JSON.stringify(thrown))

  const missing = await classifyRoute({ complete: null, userText: SELF_DOUBT })
  assert(missing.ok && missing.degraded === true && missing.fallbackReason === 'missing_complete', JSON.stringify(missing))
  assert(missing.policy === 'emotion_naming', '规则能识别时应保留规则结论')

  const normal = await classifyRoute({ complete: null, userText: '我最近滑雪还不错' })
  assert(normal.source === 'fallback_default' && normal.label === 'normal', JSON.stringify(normal))
})

await check('RC42-7 回退：规则路由器问办法时给 allow_advice', async () => {
  const out = await classifyRoute({ complete: async () => '', userText: ASK_HELP, lastText: '你说我该怎么办' })
  assert(out.degraded === true && out.label === 'allow_advice' && out.policy === 'emotion_naming_allow_advice', JSON.stringify(out))
})

await check('RC42-8 回退：超时不等满默认时长', async () => {
  const t0 = Date.now()
  const out = await classifyRoute({
    complete: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    userText: SELF_DOUBT,
    timeoutMs: 40,
  })
  const elapsed = Date.now() - t0
  assert(elapsed < 2000, `耗时 ${elapsed}ms`)
  assert(out.degraded === true && out.fallbackReason === 'timeout' && out.label === 'emotion_naming', JSON.stringify(out))
})

await check('RC42-9 接入 runner：stylePolicy 可返回 Promise，逐题只分类一次', async () => {
  const line = JSON.stringify({ question_id: 'm1', dialogue: [{ role: 'A', content: SELF_DOUBT }], rubric: [{ dimension: '温暖', score: 2, content: '温暖共情' }] })
  const pack = loadHeartPack(line, { expect: 0 })
  let classifyCalls = 0
  const seen = []
  const stylePolicy = makePolicyResolver({
    persona: '小樱',
    onResult: (r) => seen.push(r),
    complete: async ({ system }) => {
      if (system.includes('路由分类器')) { classifyCalls += 1; return '{"label":"emotion_naming"}' }
      return '听起来很累，我也觉得没劲'
    },
  })
  let runnerSystem = ''
  const r = await runHeartBatch({
    items: pack.items,
    stylePolicy,
    complete: async ({ system }) => { runnerSystem = system; return '听起来很累，我也觉得没劲' },
  })
  assert(classifyCalls === 1, `分类器应只调 1 次，实际 ${classifyCalls}`)
  assert(seen.length === 1 && seen[0].label === 'emotion_naming' && seen[0].source === 'model', JSON.stringify(seen))
  assert(runnerSystem.includes('情绪词'), `应注入情绪命名规则：${runnerSystem.slice(0, 120)}`)
  assert(r.items[0].policy === 'emotion_naming' && r.scored === 1, JSON.stringify({ policy: r.items[0].policy, scored: r.scored }))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
