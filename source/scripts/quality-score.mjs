#!/usr/bin/env node
/**
 * A1 结果评分：读取 quality-raw.json，统计低质/文档腔/来源失败。
 * 用法：node scripts/quality-score.mjs [test-report/quality-raw.json]
 */
import fs from 'node:fs'
import path from 'node:path'
import { screenCandidate } from '../lib/learn/guard.js'
import { isKnowledgeSite } from '../lib/learn/sources.js'

const file = process.argv[2] ?? path.join('test-report', 'quality-raw.json')
if (!fs.existsSync(file)) {
  console.error('找不到 ' + file + '，先跑 quality-run.mjs')
  process.exit(1)
}
const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
const rows = []
let total = 0
let bad = 0
const byReason = new Map()
const topics = new Map()

for (const r of raw.results ?? []) {
  const body = r.body ?? {}
  if (!body.ok) { rows.push({ url: r.url, status: 'error', error: body.error ?? r.error ?? r.timeout ? 'timeout' : 'unknown', candidates: 0, low: 0 }); continue }
  const list = [...(body.interests ?? []), ...(isKnowledgeSite(r.url) ? [] : (body.styles ?? []))]
  let low = 0
  const reasons = []
  for (const x of list) {
    total += 1
    const c = screenCandidate(x)
    if (!c.ok) { low += 1; bad += 1; byReason.set(c.reason, (byReason.get(c.reason) ?? 0) + 1); reasons.push(c.reason) }
    const key = x.topic ?? x.pattern
    if (key) topics.set(key, (topics.get(key) ?? 0) + 1)
  }
  rows.push({ url: r.url, status: 'ok', candidates: list.length, low, reasons: [...new Set(reasons)] })
}
const dup = [...topics.entries()].filter(([, n]) => n > 1)
const ok = rows.filter((r) => r.status === 'ok').length
const errors = rows.filter((r) => r.status === 'error').length
console.log('# A1 抽取质量')
for (const r of rows) console.log(`- ${r.status === 'ok' ? '✅' : '❌'} ${r.url}：候选 ${r.candidates}，低质 ${r.low}${r.error ? '，' + r.error : ''}`)
console.log(`\n成功 ${ok} / 失败 ${errors} / 候选 ${total} / 低质 ${bad}${total ? '（' + Math.round((bad / total) * 100) + '%）' : ''}`)
console.log('低质原因：' + JSON.stringify(Object.fromEntries(byReason)))
console.log('重复主题：' + (dup.length ? JSON.stringify(dup) : '无'))
fs.writeFileSync(path.join(path.dirname(file), 'quality-score.md'), [
  '# A1 抽取质量', '',
  ...rows.map((r) => `- ${r.status === 'ok' ? '✅' : '❌'} ${r.url}：候选 ${r.candidates}，低质 ${r.low}${r.error ? '，' + r.error : ''}`),
  '', `成功 ${ok} / 失败 ${errors} / 候选 ${total} / 低质 ${bad}`, '',
  '低质原因：' + JSON.stringify(Object.fromEntries(byReason)), '',
  '重复主题：' + (dup.length ? JSON.stringify(dup) : '无'), '',
].join('\n'))
