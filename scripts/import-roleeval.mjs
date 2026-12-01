#!/usr/bin/env node
/** v38 把 RoleEval CSV 转成通用 JSONL。 */
import fs from 'node:fs'
import { importRoleEvalCsv } from '../lib/eval/importers.js'

const args = process.argv.slice(2)
const get = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const input = get('in')
const output = get('out')
const dimension = get('dimension', 'roleval')
const limit = Number(get('limit', 0)) || 0
if (!input) { console.error('usage: node scripts/import-roleeval.mjs --in <csv> --out <jsonl> [--dimension roleval] [--limit 200]'); process.exit(2) }
const r = importRoleEvalCsv(fs.readFileSync(input, 'utf8'), { dimension })
if (!r.ok) { console.error('import failed:', r.reason); process.exit(1) }
const list = (limit > 0 ? r.questions.slice(0, limit) : r.questions).filter((q) => q.answer)
if (output) fs.writeFileSync(output, list.map((q) => JSON.stringify(q)).join('\n') + (list.length ? '\n' : ''))
console.log(`imported ${list.length}/${r.total} (only with answer)${output ? ' -> ' + output : ''}`)
