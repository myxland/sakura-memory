#!/usr/bin/env node
/** 建卡校对（LINT）：错误/警告分级、具体建议、评分。 */
import { lintCard, autoFixHints } from '../../lib/cards/lint.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

const good = {
  name: '阿澄',
  oneLine: '话少，只说自己确定的事',
  traits: { warmth: 60, rationality: 70, initiative: 40, humor: 30, patience: 55, verbosity: 40 },
  voice: { address: '你', examples: '嗯。/ 不确定，要去查一下。' },
  rules: ['不问今天怎么样，直接说事', '被夸会愣一下，然后转移话题', '不确定就说要去查'],
  reactions: [
    { scene: '被夸', reaction: '愣一下，然后嗯一声' },
    { scene: '被冷落', reaction: '话更短，只说事实' },
    { scene: '被误解', reaction: '先沉默，再解释一句' },
  ],
  dialogues: [
    { user: '你是不是生气了', reply: '没有。只是不想说。' },
    { user: '今天好累', reply: '几点到家的。' },
  ],
  world: '老城区的旧书店，下午安静',
  routine: [{ from: '09:00', to: '17:00', doing: '在书店整理书' }],
}

await check('LINT-1', '完整卡：高分、无 error', async () => {
  const r = lintCard(good)
  assert(r.score >= 80, `分数应高：${r.score}`)
  eq(r.issues.filter((i) => i.level === 'error').length, 0, '无错误')
  return `score ${r.score}，issues ${r.issues.length}`
})

await check('LINT-2', '缺字段：名字/一句话是 error，建议具体', async () => {
  const r = lintCard({})
  assert(r.issues.some((i) => i.id === 'name.missing' && i.level === 'error'), '缺名字')
  assert(r.issues.some((i) => i.id === 'oneLine.missing' && i.fix.length > 5), '缺一句话且有建议')
  return '缺字段被拦'
})

await check('LINT-3', '写法问题：泛形容词、禁词规则、名单过长', async () => {
  const r = lintCard({
    ...good,
    oneLine: '温柔可爱',
    rules: [...good.rules, '不要说吃饭', '不许提成绩'],
    banned: ['a', 'b', 'c', 'd', 'e', 'f'],
    reactions: [{ scene: '被夸', reaction: '可爱' }],
  })
  assert(r.issues.some((i) => i.id === 'oneLine.generic'), '泛形容词')
  assert(r.issues.some((i) => i.id === 'rules.negative'), '禁词规则')
  assert(r.issues.some((i) => i.id === 'banned.long'), '名单过长')
  assert(r.issues.some((i) => i.id === 'reactions.generic'), '反应空泛')
  return '写法问题被指出'
})

await check('LINT-4', '可自动修提示只包含低风险项', async () => {
  const hints = autoFixHints({ ...good, oneLine: '温柔可爱', rules: [...good.rules, '不要说吃饭'] })
  assert(hints.length >= 1, '应有提示')
  assert(hints.every((h) => ['oneLine.generic', 'rules.negative', 'banned.long', 'reactions.generic'].includes(h.id)), '只含低风险')
  return `${hints.length} 条可自动修`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 建卡校对（LINT）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
