#!/usr/bin/env node
/** 建卡模板 + 场景反推（SCN）验收。 */
import { CARD_TEMPLATES, templateSpec, getTemplate } from '../../lib/cards/templates.js'
import { inferFromScenes, guessTone, behaviorAxes } from '../../lib/cards/scene-infer.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('SCN-1', '模板：6 个、字段完整、可转 spec', async () => {
  eq(CARD_TEMPLATES.length, 6, '模板数')
  for (const t of CARD_TEMPLATES) {
    assert(t.id && t.name && t.oneLine, `${t.id} 字段`)
    assert(Array.isArray(t.rules) && t.rules.length >= 3, `${t.id} 规则`)
    assert(Array.isArray(t.reactions) && t.reactions.length >= 3, `${t.id} 反应`)
    const spec = templateSpec(t.id)
    assert(spec && spec.rules.length === t.rules.length, `${t.id} spec`)
  }
  eq(getTemplate('nope'), null, '未知模板')
  return '6 模板'
})

await check('SCN-2', '场景反推：短回答/嘴硬/会拒绝', async () => {
  const r = inferFromScenes({ scenes: { praise: '哼，才没有很开心。', cold: '行，你忙。', wrong: '不是这样的。' }, axes: { verbosity: 'short', boundary: 'refuse' } })
  assert(r.traits.verbosity <= 35, '话量低')
  assert(r.axes.emotion === 'tsundere', '嘴硬')
  assert(r.traits.boundary === undefined || r.axes.boundary === 'refuse', '边界')
  assert(r.oneLine.length > 4 && r.rules.length === 4, '生成一句话与规则')
  assert(r.reactions.length === 3, '反应表')
  assert(r.notes.length > 0, '有推断说明')
  return r.oneLine
})

await check('SCN-3', '长回答/直说 → 话量高', async () => {
  const long = '谢谢，我其实挺开心的，今天发生了很多事，想慢慢跟你说。'
  const r = inferFromScenes({ scenes: { praise: long, cold: '我去找你', wrong: '我解释一下' } })
  assert(r.traits.verbosity >= 60, '话量高')
  eq(r.axes.emotion, 'direct', '直说')
  assert(r.dialogues[0].reply.length > 8, '对话更长')
  return '长回答'
})

await check('SCN-4', '轴定义与语气猜测', async () => {
  eq(behaviorAxes().length, 4, '四轴')
  eq(guessTone('哼，才不是'), 'tsundere', '嘴硬识别')
  eq(guessTone('谢谢你，我很开心'), 'direct', '直说识别')
  return '轴/语气'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 建卡模板与场景反推（SCN）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
