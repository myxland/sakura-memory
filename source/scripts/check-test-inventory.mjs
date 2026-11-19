#!/usr/bin/env node
/**
 * 测试清点：防止测试文件被误删/误覆盖。
 * 只数 `await check(` 数量，不执行测试。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'test', 'accept')
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'))
const counts = new Map()
let total = 0
for (const f of files) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8')
  const n = [...text.matchAll(/await check\(/g)].length
  counts.set(f, n)
  total += n
}
const client = counts.get('client-dataflow.mjs') ?? 0
const problems = []
if (total < 680) problems.push(`全量用例 ${total} < 680`)
if (client < 90) problems.push(`客户端用例 ${client} < 90`)
if (files.length < 40) problems.push(`测试文件 ${files.length} < 40`)

console.log('# 测试清点')
console.log(`文件 ${files.length}；用例 ${total}；client-dataflow ${client}`)
for (const p of problems) console.log('- ❌ ' + p)
console.log(`\n合计 1 项：pass ${problems.length ? 0 : 1} / fail ${problems.length ? 1 : 0}`)
process.exit(problems.length ? 1 : 0)
