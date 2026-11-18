#!/usr/bin/env node
/**
 * 卡片时间锚点与【我的样子】去重验收（CA 系列）。
 *
 * 验证：时间锚点能被解析并进入注入文本；卡模式前缀里【我的样子】只出现一次。
 *
 * 用法：node test/accept/card-anchor.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseCard, renderCardBrief, composeCardPrefix } from '../../lib/cards/card.js'
import { createCardLibrary } from '../../lib/cards/library.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}
const count = (text, needle) => text.split(needle).length - 1

const SAMPLE = `# 小樱 · 人物卡

## 1. 身份卡

| 项 | 值 |
|---|---|
| 名字 | 小樱 |
| 年龄 | 16 岁 |
| 学校 | 友枝高中 高二 |

## 2. 时间锚点

| 项 | 值 |
|---|---|
| 故事"现在" | 2026 年 11 月 |
| 出生 | 2010-04-01 |

## 3. 性格

**一句话**：想到什么说什么。

| 特质 | 值 |
|---|---:|
| 温度 warmth | 0.95 |
| 理性 rationality | 0.45 |

## 4. 行为规则

1. 先听完再回答
`

await check('CA-1', '解析时间锚点：故事现在与出生', async () => {
  const card = parseCard(SAMPLE)
  assert(card.timeAnchor, '应有 timeAnchor')
  eq(card.timeAnchor['故事"现在"'], '2026 年 11 月', '故事现在')
  eq(card.timeAnchor['出生'], '2010-04-01', '出生')
  return '2 项'
})

await check('CA-2', '简介注入【时间锚点】', async () => {
  const brief = renderCardBrief(parseCard(SAMPLE), { maxChars: 1400 })
  assert(brief.text.includes('【时间锚点】'), `应含时间锚点：${brief.text.slice(0, 120)}`)
  assert(brief.text.includes('2026 年 11 月'), '应含现在时间')
  return `${brief.text.length} 字符`
})

await check('CA-3', '前缀组合：【我的样子】只保留一份', async () => {
  const brief = renderCardBrief(parseCard(SAMPLE), { maxChars: 1400 })
  eq(count(brief.text, '【我的样子】'), 1, '简介里本来有一份')
  const composed = composeCardPrefix('【我的样子】warmth:72，rationality:50', brief.text)
  eq(count(composed, '【我的样子】'), 1, '组合后仍只有一份')
  assert(composed.includes('warmth:72'), '保留 persona 前缀那份')
  assert(composed.includes('【时间锚点】'), '时间锚点仍在')
  return '1 份'
})

await check('CA-4', '真实卡库：建卡 → 简介含锚点 → 组合无重复', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-'))
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: SAMPLE })
  const brief = lib.brief(made.id)
  assert(brief.text.includes('【时间锚点】'), '卡库简介应含时间锚点')
  const composed = composeCardPrefix('【我的样子】warmth:72', brief.text)
  eq(count(composed, '【我的样子】'), 1, '组合后只有一份')
  fs.rmSync(root, { recursive: true, force: true })
  return `${made.name}：简介 ${brief.text.length} 字符`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 卡时间锚点与去重验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
