#!/usr/bin/env node
/**
 * F1/F2 文档完整性检查（§16.4-1 / §16.4-2）。
 *
 * 检查：
 *   1. F1 表覆盖 METHODS 里每个方法；
 *   2. F2 表覆盖 schema.sql 里每张表；
 *   3. 没有「未标注」占位（审计必须有结论，哪怕是"未见写入"）。
 *
 * 用法：node scripts/check-f1f2.mjs [--file <path>]
 * 退出码：0 全过；1 有缺口。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { METHODS } from '../lib/api.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const i = process.argv.indexOf('--file')
const file = i > 0 ? path.resolve(process.argv[i + 1]) : path.join(repo, 'F1-F2-契约与逐表审计.md')

if (!fs.existsSync(file)) {
  console.error(`找不到 ${file}（先跑 node scripts/gen-f1f2.mjs）`)
  process.exit(1)
}
const text = fs.readFileSync(file, 'utf8')
const schema = fs.readFileSync(path.join(repo, 'lib', 'db', 'schema.sql'), 'utf8')
const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1])

const f1Start = text.indexOf('## F1')
const f2Start = text.indexOf('## F2')
const diffStart = text.indexOf('## 差异与待办')
const f1Text = text.slice(f1Start, f2Start)
const f2Text = text.slice(f2Start, diffStart > 0 ? diffStart : undefined)
const rowNames = (section) => [...section.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((m) => m[1])

const rows = []
const add = (id, name, ok, detail) => rows.push({ id, name, ok: Boolean(ok), detail })

const f1 = new Set(rowNames(f1Text))
const f2 = new Set(rowNames(f2Text))
const missingF1 = METHODS.filter((m) => !f1.has(m))
const missingF2 = tables.filter((t) => !f2.has(t))
add('F1-1', `F1 覆盖 ${METHODS.length} 个方法`, missingF1.length === 0, missingF1.length ? `缺：${missingF1.join(', ')}` : `覆盖 ${f1.size} 行`)
add('F2-1', `F2 覆盖 ${tables.length} 张表`, missingF2.length === 0, missingF2.length ? `缺：${missingF2.join(', ')}` : `覆盖 ${f2.size} 行`)
add('F1-2', 'F1 无「未标注」占位', !/未标注/.test(f1Text), /未标注/.test(f1Text) ? '仍有未标注' : '无占位')
add('F2-2', 'F2 无「未标注」占位', !/未标注/.test(f2Text), /未标注/.test(f2Text) ? '仍有未标注' : '无占位')
add('F2-3', 'F2 有审计发现段', diffStart > 0, diffStart > 0 ? '含「差异与待办」' : '缺少审计发现段')

const failed = rows.filter((r) => !r.ok)
console.log('# F1/F2 文档完整性检查（§16.4）')
console.log('')
for (const r of rows) console.log(`- ${r.ok ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
