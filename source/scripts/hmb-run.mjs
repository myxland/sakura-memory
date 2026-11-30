#!/usr/bin/env node
/** v47 统一 HMB runner：按套件调用已接入 dsh-mind 的脚本。 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const suites = {
  simple: ['hmb_simple_neighbor.mjs'],
  'simple-dialogue': ['hmb_dialogue.mjs'],
  reason: ['hmb_reason_neighbor.mjs'],
  'reason-chapter': ['hmb_reason_chapter.mjs'],
  multihop: ['hmb_multihop_points.mjs'],
  persona108: ['hmb_persona.mjs'],
  persona180: ['hmb_persona180.mjs'],
}
const args = process.argv.slice(2)
const hmbArg = args.find((x) => x.startsWith('--hmb='))
if (hmbArg) process.env.HMB_DIR = hmbArg.slice('--hmb='.length)
const filtered = args.filter((x) => !x.startsWith('--hmb='))
if (filtered.length !== args.length) args.splice(0, args.length, ...filtered)
if (!args.length || args[0] === '--list') {
  console.log(JSON.stringify({ version: 1, suites: Object.keys(suites) }, null, 2))
  process.exit(0)
}
const name = args[0]
if (!suites[name]) { console.error(`unknown suite: ${name}`); process.exit(2) }
const r = spawnSync(process.execPath, [path.join(here, ...suites[name]), ...args.slice(1)], { cwd: path.join(here, '..'), stdio: 'inherit' })
process.exit(r.status ?? 1)
