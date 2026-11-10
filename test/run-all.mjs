#!/usr/bin/env node
/** 第 1 批的测试入口：node next/test/run-all.mjs（等价于逐文件跑） */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NODE = process.execPath
const FILES = ['constants', 'errors', 'params', 'schema', 'structure', 'behaviour', 'guards']

let totalPass = 0, totalFail = 0, crashed = []
for (const f of FILES) {
  const p = spawnSync(NODE, [path.join(HERE, `${f}.test.mjs`)], { encoding: 'utf8' })
  const out = p.stdout || ''
  const m = /结果：(\d+) 通过 \/ (\d+) 失败/.exec(out)
  if (m) { totalPass += Number(m[1]); totalFail += Number(m[2]) }
  else crashed.push(f)
  const line = out.split('\n').filter((l) => l.startsWith('结果'))[0] || '(无结果行)'
  console.log(`${f.padEnd(10)} ${line}`)
  for (const l of out.split('\n').filter((x) => x.trim().startsWith('✗'))) console.log('   ', l.trim())
  if (p.status !== 0 && totalFail === 0) console.log('   (exit', p.status, ')')
}
console.log(`\n合计：${totalPass} 通过 / ${totalFail} 失败` + (crashed.length ? ` ｜ 崩溃：${crashed.join(',')}` : ''))
process.exit(totalFail || crashed.length ? 1 : 0)
