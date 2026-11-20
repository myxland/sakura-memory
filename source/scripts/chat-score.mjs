#!/usr/bin/env node
/** A2 对话评分（启发式，不替代人工）：长度/问句/文档腔/开头重复。 */
import fs from 'node:fs'
import path from 'node:path'

const files = { baseline: 'test-report/chat-baseline.json', learned: 'test-report/chat-learned.json' }
const report = []
for (const [name, f] of Object.entries(files)) {
  if (!fs.existsSync(f)) { console.log('缺少 ' + f); continue }
  const j = JSON.parse(fs.readFileSync(f, 'utf8'))
  const list = j.body?.transcript ?? []
  const texts = list.map((t) => String(t.assistant ?? ''))
  const avg = texts.length ? Math.round(texts.reduce((n, s) => n + s.length, 0) / texts.length) : 0
  const questions = texts.reduce((n, s) => n + (s.match(/[？?]/g) ?? []).length, 0)
  const doc = texts.reduce((n, s) => n + (s.match(/(文档|定义|参考|教程|列表|模块|API|章节)/g) ?? []).length, 0)
  const openings = texts.map((s) => s.slice(0, 6))
  const dup = new Set(openings).size !== openings.length
  report.push({ name, ok: j.body?.ok, turns: list.length, avgChars: avg, questions, docWords: doc, duplicateOpenings: dup })
}
console.log('# A2 对话评分')
for (const r of report) console.log(`- ${r.name}: ok=${r.ok} 轮=${r.turns} 平均字数=${r.avgChars} 问句=${r.questions} 文档词=${r.docWords} 开头重复=${r.duplicateOpenings}`)
fs.writeFileSync('test-report/chat-score.md', ['# A2 对话评分', '', ...report.map((r) => `- ${r.name}: ok=${r.ok} 轮=${r.turns} 平均字数=${r.avgChars} 问句=${r.questions} 文档词=${r.docWords} 开头重复=${r.duplicateOpenings}`), ''].join('\n'))
