#!/usr/bin/env node
/**
 * i18n 覆盖审计（T5）：统计 client.js 里的中文字符串字面量，以及有多少已用 L('中文','English') 包住。
 * 只报告，不自动改代码。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const text = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const cn = [...text.matchAll(/'([^'\n]*[\u4e00-\u9fff][^'\n]*)'/g)].map((m) => m[1])
const uniq = [...new Set(cn)]
const wrapped = new Set([...text.matchAll(/L\('([^']*)'/g)].map((m) => m[1]))
const covered = uniq.filter((s) => wrapped.has(s))
const missing = uniq.filter((s) => !wrapped.has(s))
const pct = uniq.length ? Math.round((covered.length / uniq.length) * 100) : 100
console.log('# i18n 覆盖（T5）')
console.log(`中文字面量 ${uniq.length} 个；已包 L() ${covered.length} 个；未包 ${missing.length} 个；覆盖 ${pct}%`)
console.log('\n未包（出现次数最多的前 20）：')
const freq = new Map()
for (const s of cn) freq.set(s, (freq.get(s) ?? 0) + 1)
missing.sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0)).slice(0, 20).forEach((s) => console.log(`- ${JSON.stringify(s)} ×${freq.get(s)}`))
process.exit(0)
