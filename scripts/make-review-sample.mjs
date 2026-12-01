#!/usr/bin/env node
/** v45 人工抽查抽样：固定取 20 题，输出空白复核表。 */
import fs from 'node:fs'
import path from 'node:path'

const input = process.argv[2]
const out = process.argv[3] ?? path.join('docs', 'evals', 'V45-MANUAL-REVIEW.md')
if (!input) { console.error('usage: node scripts/make-review-sample.mjs <heartbench.jsonl> [out.md]'); process.exit(1) }
const lines = fs.readFileSync(input, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l))
const sample = lines.slice(0, 20)
const md = ['# v45 人工抽查 20 条', '', '评分：0/1/2；理由必填。', '', '| # | 用户 | 回答 | 0/1/2 | 理由 |', '|---|---|---|---|---|']
for (const [i, j] of sample.entries()) {
  const u = (j.dialogue ?? []).filter((x) => x.role === 'A').map((x) => x.content).join(' / ').replace(/\|/g, '\\|').slice(0, 120)
  md.push(`| ${i + 1} | ${u} |  |  |  |`)
}
fs.writeFileSync(out, md.join('\n') + '\n')
console.log(out, sample.length)
