#!/usr/bin/env node
/** 由 mc-failure-diff.json 生成失败用例对照文档 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const src = path.join(os.tmpdir(), 'mc-failure-diff.json')
const data = JSON.parse(fs.readFileSync(src, 'utf8'))

const lines = []
lines.push('# Mind Core 首版 · 失败用例标识对照')
lines.push('')
lines.push(`**基线**：\`${data.base}\`（独立 worktree，与本候选同批文件逐条对比）`)
lines.push(`**采集**：\`scripts/failure-diff.mjs\`，${data.generatedAt}`)
lines.push('')
lines.push('> 本文件记录**失败用例标识**而非仅数量。裁决要求：不得以"失败数量相同"代替"同一组失败"。')
lines.push('')
lines.push('## 一、按套件汇总')
lines.push('')
lines.push('| 套件 | 当前失败用例数 | 基线失败用例数 | 标识完全一致 |')
lines.push('| --- | --- | --- | --- |')
for (const r of data.rows) {
  lines.push(`| \`${r.file}\` | ${r.nowCount} | ${r.baseCount} | ${r.identical ? '是' : '否（见下）'} |`)
}
lines.push('')
const totalNow = data.rows.reduce((a, r) => a + r.nowCount, 0)
lines.push(`**当前失败用例合计**：${totalNow} 条（分布在 ${data.rows.length} 个套件）`)
lines.push('')
lines.push('## 二、逐套件失败用例标识')
lines.push('')
for (const r of data.rows) {
  lines.push(`### \`${r.file}\`（${r.nowCount} 条）`)
  lines.push('')
  if (r.identical) {
    lines.push(`与基线完全一致（同一组用例，非仅数量相同）。`)
    lines.push('')
  }
  for (const id of r.nowIds) lines.push(`- \`${id}\``)
  lines.push('')
  if (!r.identical) {
    const extraNow = r.nowIds.filter((x) => !r.baseIds.includes(x))
    const goneBase = r.baseIds.filter((x) => !r.nowIds.includes(x))
    lines.push(`**当前新增（基线没有）**：${extraNow.length ? extraNow.map((x) => `\`${x}\``).join('、') : '无'}`)
    lines.push('')
    lines.push(`**基线有、当前已消失**：${goneBase.length ? goneBase.map((x) => `\`${x}\``).join('、') : '无'}`)
    lines.push('')
  }
}
lines.push('## 三、套件级差异')
lines.push('')
lines.push(`- 仅当前有失败的套件：${data.onlyNow.length ? data.onlyNow.join('、') : '无'}`)
lines.push(`- 仅基线有失败的套件：${data.onlyBase.length ? data.onlyBase.join('、') : '无'}`)
lines.push('')
lines.push('## 四、口径说明')
lines.push('')
lines.push('- 上表仅覆盖 `test/independent/**`。根目录 7 个套件与 `test/mindcore/**` 11 个套件在同一候选上退出码均为 0。')
lines.push('- `cross-rule-*.test.mjs` 不输出标准"结果："行，因此在 `run-all` 汇总里被记为**未统计**；本文件把它们的失败用例逐条列出，**不计入通过**。')
lines.push('- `mutation-check.test.mjs` 为长时变异任务，单文件超过 180 秒预算，记为未统计，同样不计入通过。')

fs.writeFileSync(path.join(process.cwd(), 'docs', 'mindcore-v1-失败用例对照.md'), lines.join('\n'), 'utf8')
console.log(`已写入 docs/mindcore-v1-失败用例对照.md（${data.rows.length} 个套件，${totalNow} 条失败用例）`)
