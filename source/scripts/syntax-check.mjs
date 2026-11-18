#!/usr/bin/env node
/**
 * 语法自检：对 source/lib 与 source/test 下所有 .js/.mjs 跑 `node --check`。
 *
 * 这是**语法层**检查，不等于测试通过（AGENTS R1）。
 * 退出码：0 = 全部通过；1 = 有不通过的（逐条打印 stderr）。
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targets = ['lib', 'test', 'scripts']

function walk(dir, out = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(js|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

const files = targets.flatMap((t) => walk(path.join(root, t))).sort()
if (files.length === 0) {
  console.error('syntax-check: 没有找到任何 .js/.mjs')
  process.exit(1)
}

let failed = 0
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
    console.log(`ok    ${path.relative(root, file)}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL  ${path.relative(root, file)}`)
    const err = error.stderr?.toString?.() ?? String(error)
    console.error(err.trim())
  }
}

console.log(`\n合计 ${files.length} 个文件，失败 ${failed} 个`)
process.exit(failed === 0 ? 0 : 1)
