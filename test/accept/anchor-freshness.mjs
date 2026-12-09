#!/usr/bin/env node
/** §16.5-17 基础：L1 锚点回滚/链头冲突阻断，后继可接受。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { l1Source, appendAnchor } from '../../lib/freshness/sources.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anchor-'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const p = path.join(root, 'a.jsonl')
  appendAnchor(p, [{ chain_id: 'c1', head_hash: 'h1', count: 1 }])
  const src = l1Source({ anchorPath: p })
  const ahead = await src.verify([{ chain_id: 'c1', head_hash: 'h2', count: 2 }])
  assert(ahead.ok, JSON.stringify(ahead))
  const behind = await src.verify([{ chain_id: 'c1', head_hash: 'h1', count: 1 }])
  assert(behind.ok, JSON.stringify(behind))
  const rollback = await src.verify([{ chain_id: 'c1', head_hash: 'h0', count: 0 }])
  assert(!rollback.ok && rollback.mismatches.some((m) => m.reason === 'local_behind_anchor'), JSON.stringify(rollback))
  const conflict = await src.verify([{ chain_id: 'c1', head_hash: 'x', count: 1 }])
  assert(!conflict.ok && conflict.mismatches.some((m) => m.reason === 'head_hash_conflict'), JSON.stringify(conflict))
  pass += 1; console.log('- ✅ ANCHOR-1 锚点回滚/冲突/后继')
} catch (e) { fail += 1; console.log('- ❌ ANCHOR-1：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
