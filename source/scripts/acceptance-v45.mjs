#!/usr/bin/env node
/** v45 验收矩阵：--strict 时任何非 done 都失败。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const file = path.join(here, '..', 'docs', 'archive', 'reports', 'V45-ACCEPTANCE.json')
const data = JSON.parse(fs.readFileSync(file, 'utf8'))
const items = Array.isArray(data.items) ? data.items : []
const counts = {}
for (const x of items) counts[x.status] = (counts[x.status] ?? 0) + 1
const strict = process.argv.includes('--strict')
console.log(JSON.stringify({ total: items.length, counts, strict }, null, 2))
for (const x of items.filter((y) => y.status !== 'done')) console.log(`${x.id} ${x.status} ${x.title} — ${x.evidence || '无证据'}`)
const pending = items.filter((x) => x.status !== 'done')
if (strict && pending.length) {
  console.error(`未完成 ${pending.length} 项`)
  process.exit(1)
}
console.log(`通过：${counts.done ?? 0}/${items.length}`)
