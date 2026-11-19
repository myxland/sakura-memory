#!/usr/bin/env node
/** 路由契约：客户端用到的 op，Host 必须有对应处理。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const serverFiles = []
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    if (fs.statSync(p).isDirectory()) walk(p)
    else if (name.endsWith('.js')) serverFiles.push(p)
  }
}
walk(path.join(root, 'lib'))
const server = serverFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n')

const ops = new Set([...client.matchAll(/op:\s*'([a-z][a-zA-Z0-9_]*)'/g)].map((m) => m[1]))
const handled = new Set([...server.matchAll(/===\s*'([a-z][a-zA-Z0-9_]*)'/g)].map((m) => m[1]))
const missing = [...ops].filter((op) => !handled.has(op)).sort()

console.log('# 路由契约')
console.log(`客户端 op：${ops.size} 个；Host 处理：${handled.size} 个`)
for (const op of missing) console.log(`- ❌ 缺少处理：${op}`)
console.log(`\n合计 1 项：pass ${missing.length ? 0 : 1} / fail ${missing.length ? 1 : 0}`)
process.exit(missing.length ? 1 : 0)
