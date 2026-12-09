#!/usr/bin/env node
/** 声音与节奏（VOICE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { rhythmBrief, planReply } from '../../lib/self/rhythm.js'
import { expressionChoice, expressionBrief } from '../../lib/self/expression.js'
import { typingPlan } from '../../lib/self/typing.js'
import { evaluateReplies } from '../../lib/self/eval.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }

await check('VOICE-1', '短输入要求短回；深夜要求别长篇', async () => {
  assert(rhythmBrief({ query: '嗯', hour: 15 }).includes('回短一点'), '短输入')
  assert(rhythmBrief({ query: '今天怎么样', hour: 1 }).includes('别长篇'), '深夜')
  eq(rhythmBrief({ query: '今天过得怎么样，有没有发生什么有趣的事情？', hour: 15, band: 'mid' }), '', '普通不打扰')
  return '建议'
})

await check('VOICE-2', '长回复可拆两条；深夜延迟更长', async () => {
  const text = '今天去书店转了一圈，看到一本讲植物的书。想起你上次说想养绿萝。要不要一起去看看？'
  const day = planReply(text, { hour: 15 })
  const night = planReply(text, { hour: 2 })
  assert(day.chunks.length >= 1 && day.chunks.length <= 2, '分条上限')
  assert(night.delayMs > day.delayMs, `深夜更慢：${night.delayMs} / ${day.delayMs}`)
  return `延迟 ${day.delayMs}→${night.delayMs}`
})

await check('VOICE-3', '节奏进注入', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const inj = buildInjection(mind, { identity: { name: '她' }, query: '嗯', context: { nowMs: new Date(2026, 11, 9, 12, 0, 0, 0).getTime() } })
  const blob = String(inj.tail) + String(inj.state)
  assert(blob.includes('【节奏】'), '注入：' + blob.slice(0, 160))
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return '注入'
})

await check('EXP-SILENT-1', '短接/表情：短句与深夜给短回提示', async () => {
  assert(expressionChoice({ query: '嗯' }) === 'short', '短句')
  assert(expressionChoice({ query: '在吗？', mood: 'low' }) === 'short', '低落')
  assert(expressionBrief({ query: '哦', hour: 15 }).includes('很短'), '提示')
  assert(expressionBrief({ query: '今天过得怎么样，有没有什么想说的？', hour: 15 }) === '', '普通不提示')
  return '表达取舍'
})

await check('EXP-TYPING-1', '打字分段：长回复拆条，深夜更慢', async () => {
  const text = '今天去书店了。看到一本讲植物的书。想起你说想养绿萝。要不要一起去看看？'
  const day = typingPlan(text, { hour: 15 })
  const night = typingPlan(text, { hour: 2 })
  assert(day.ok && day.chunks.length >= 2 && day.chunks.length <= 3, '分段：' + day.chunks.length)
  assert(night.chunks[0].delayMs >= day.chunks[0].delayMs, '深夜不更快')
  eq(typingPlan('').reason, 'empty_text', '空')
  return '分段'
})

await check('EVAL-1', '轻量评测：重复/追问/长度扣分', async () => {
  const bad = evaluateReplies(['真的吗？', '真的吗？', '真的吗？'])
  assert(bad.repeatRate > 0.3 && bad.score < 100, '重复扣分：' + JSON.stringify(bad))
  const good = evaluateReplies(['嗯，我在。', '刚看完书。'])
  assert(good.score >= 90, '正常分：' + JSON.stringify(good))
  return '评测'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 声音与节奏（VOICE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
