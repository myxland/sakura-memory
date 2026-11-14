#!/usr/bin/env node
/** 逐文件运行 test/independent/**，每个文件带超时，输出真实结果。 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'independent')
const files = fs.readdirSync(HERE).filter((f) => f.endsWith('.test.mjs')).sort()
const timeout = Number(process.env.MC_IND_TIMEOUT_MS ?? 120000)

let pass = 0, fail = 0
const crashed = []
for (const f of files) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [path.join(HERE, f)], { encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const m = /结果：(\d+) 通过 \/ (\d+) 失败/.exec(out)
  const ms = Date.now() - t0
  if (m) {
    pass += Number(m[1]); fail += Number(m[2])
    console.log(`${f.padEnd(34)} ${m[1]}通过/${m[2]}失败  ${ms}ms`)
  } else {
    const why = r.error?.code === 'ETIMEDOUT' ? `超时>${timeout}ms` : `无结果行(exit=${r.status})`
    crashed.push(`${f}:${why}`)
    console.log(`${f.padEnd(34)} ${why}  ${ms}ms`)
  }
}
console.log(`\nA 级合计：${pass} 通过 / ${fail} 失败 ｜ 未完成：${crashed.length}`)
if (crashed.length) console.log('未完成清单：', crashed.join(' | '))
