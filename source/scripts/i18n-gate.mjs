#!/usr/bin/env node
/** i18n 覆盖门禁：默认最低 22%，可选 --min N。 */
import { spawnSync } from 'node:child_process'

const i = process.argv.indexOf('--min')
const min = i >= 0 ? Number(process.argv[i + 1]) || 22 : 22
const r = spawnSync(process.execPath, ['scripts/i18n-coverage.mjs'], { encoding: 'utf8' })
const out = (r.stdout || '') + (r.stderr || '')
const m = out.match(/覆盖：\*\*?约?\s*(\d+)%/i) ?? out.match(/(\d+)%/)
const pct = m ? Number(m[1]) : 0
console.log(out.split('\n').slice(0, 4).join('\n'))
console.log(`- ${pct >= min ? '✅' : '❌'} i18n ${pct}% (min ${min}%)`)
process.exit(pct >= min ? 0 : 1)
