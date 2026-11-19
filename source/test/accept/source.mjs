#!/usr/bin/env node
/** 来源监控与不确定语气（SRC）验收。 */
import { factLine, sourceSuffix, confidencePhrase, SOURCE_LABEL } from '../../lib/self/source.js'
import { renderMemorySection } from '../../lib/sem/recall.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('SRC-1', '来源标签：听说的/猜的/梦到的', async () => {
  assert(SOURCE_LABEL.heard === '他说的', 'heard')
  assert(SOURCE_LABEL.inferred === '她自己猜的', 'inferred')
  assert(sourceSuffix({ origin: 'dreamed' }).includes('她梦到的'), 'dreamed')
  return '标签'
})

await check('SRC-2', '置信语气：高置信不说、低置信说记不清', async () => {
  eq(confidencePhrase(0.9), '', '高')
  eq(confidencePhrase(0.6), '（好像是）', '中')
  eq(confidencePhrase(0.2), '（记不太清了）', '低')
  return '语气'
})

await check('SRC-3', '记忆渲染带来源；事实行带来源', async () => {
  const text = renderMemorySection([{ gist: '他喜欢草莓', origin: 'heard', confidence: 0.5, fade: { tier: 'gist' } }])
  assert(text.includes('他说的') && text.includes('好像是'), '记忆来源：' + text)
  const line = factLine({ fact_key: '喜欢的食物', value: '草莓', confidence: 0.9 })
  assert(line.includes('喜欢的食物=草莓'), '事实值')
  return '渲染'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 来源监控（SRC）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
