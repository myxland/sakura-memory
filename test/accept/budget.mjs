#!/usr/bin/env node
/** 注入预算（BUDGET）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { packBlocks } from '../../lib/prompt/budget.js'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('BUDGET-1', '超预算按优先级丢低优先级，并报告 dropped', async () => {
  const r = packBlocks([
    { id: 'low', text: '低优先级内容', priority: 10 },
    { id: 'high', text: '高优先级内容', priority: 90 },
    { id: 'mid', text: '中优先级内容', priority: 50 },
  ], { maxChars: 12 })
  assert(r.text.includes('高优先级'), '应保留高优先级：' + r.text)
  assert(r.dropped.includes('low') || r.dropped.includes('mid'), '应丢低优先级：' + JSON.stringify(r.dropped))
  return r.dropped.join(',')
})

await check('BUDGET-2', '注入返回 stateDropped，承诺优先于时间感', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const inj = buildInjection(mind, { identity: { name: '她' }, query: '在吗？' })
  assert(Array.isArray(inj.stateDropped), '应有 stateDropped')
  const r = packBlocks([
    { id: 'time', text: '【时间感】很久没说话', priority: 40 },
    { id: 'promise', text: '【答应过】明天提醒你', priority: 95 },
  ], { maxChars: 10 })
  assert(r.kept[0] === 'promise', '承诺先保留：' + JSON.stringify(r))
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return '优先级'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 注入预算（BUDGET）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
