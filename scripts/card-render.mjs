#!/usr/bin/env node
/**
 * 把人物卡渲染成"注入提示词时的样子"，并写到 preview/ 下供人眼检查。
 *
 * 用法：
 *   node scripts/card-render.mjs                          # 渲染 backup/content 下的卡
 *   node scripts/card-render.mjs --card <某张卡.md>        # 只渲染一张
 *   node scripts/card-render.mjs --max 1800 --out preview  # 改预算/输出目录
 *
 * 输出文件格式：先给统计头（字数/截断/字段命中），再给渲染正文——正文就是
 * 真正会进系统提示词的那段文本（能进多少，就显示多少）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCard, renderCardBrief } from '../lib/cards/card.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const arg = (n, d) => {
  const i = process.argv.indexOf(n)
  return i >= 0 ? process.argv[i + 1] : d
}

const maxChars = Number(arg('--max', '1400'))
const outDir = path.resolve(repo, arg('--out', 'preview'))
const one = arg('--card', '')

const contentDir = path.resolve(repo, arg('--dir', 'cards'))
// 默认只渲染"在用的三张"（用户 2026-11-18 决定：只保留小樱 v2.0 / 知世 v1.3 / 小澄测试）
const DEFAULT_CARDS = ['小樱.md', '知世.md', '小澄.md']
const files = one
  ? [path.resolve(one)]
  : process.argv.includes('--all')
    ? fs.readdirSync(contentDir).filter((f) => f.endsWith('.md')).map((f) => path.join(contentDir, f))
    : DEFAULT_CARDS.map((f) => path.join(contentDir, f)).filter((f) => fs.existsSync(f))

fs.mkdirSync(outDir, { recursive: true })

const rows = []
for (const file of files) {
  const markdown = fs.readFileSync(file, 'utf8')
  const card = parseCard(markdown)
  const brief = renderCardBrief(card, { maxChars })
  const base = path.basename(file).replace(/\.md$/, '')
  const outFile = path.join(outDir, `${base}.rendered.md`)

  const header = [
    `<!-- 由 scripts/card-render.mjs 生成，可随时重跑 -->`,
    ``,
    `# ${card.name ?? base} · 渲染预览`,
    ``,
    `| 项 | 值 |`,
    `|---|---|`,
    `| 源文件 | \`${path.relative(repo, file)}\` |`,
    `| 整卡字数 | ${[...markdown].length} |`,
    `| 注入字数 | **${brief.chars}**（预算 ${maxChars}） |`,
    `| 是否截断 | ${brief.truncated ? '是' : '否'} |`,
    `| 六维 | ${Object.keys(card.traits).length ? Object.entries(card.traits).map(([k, v]) => `${k}:${v}`).join('，') : '（这张卡没有数值维度）'} |`,
    `| 行为规则 | ${card.rules.length} 条 |`,
    `| 禁用词 | ${card.banned.length ? card.banned.join('、') : '（无）'} |`,
    `| 喜欢/讨厌 | ${card.likes.length} / ${card.dislikes.length} |`,
    ``,
    `## 真正会进系统提示词的文本`,
    ``,
    '````text',
    brief.text,
    '````',
    ``,
  ].join('\n')

  fs.writeFileSync(outFile, header)
  rows.push({
    name: card.name ?? base,
    file: path.basename(file),
    chars: brief.chars,
    truncated: brief.truncated,
    traits: Object.keys(card.traits).length,
    rules: card.rules.length,
    out: path.relative(repo, outFile),
  })
}

console.log('| 卡 | 源文件 | 注入字数 | 截断 | 六维 | 规则 | 预览文件 |')
console.log('|---|---|---|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.name} | ${r.file} | ${r.chars} | ${r.truncated ? '是' : '否'} | ${r.traits} | ${r.rules} | ${r.out} |`)
}
console.log('')
console.log(`已写入 ${outDir}`)
