#!/usr/bin/env node
/** P1-3：同一来源的记忆自动关联，可查邻居。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { autoLinkBySource, memoryNeighbors } from '../../lib/sem/graph.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-graph-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const a = m.memory.remember({ text: '一起看雨', gist: '看雨', type: 'episodic', sourceRef: 'arc:same', nowMs: now })
  const b = m.memory.remember({ text: '雨里走回家', gist: '走回家', type: 'episodic', sourceRef: 'arc:same', nowMs: now + 1 })
  assert(a.ok && b.ok, JSON.stringify({ a, b }))
  const aid = a.data?.id ?? a.id
  const bid = b.data?.id ?? b.id
  const r = autoLinkBySource(m.db, { nowMs: now + 2 })
  assert(r.ok && r.links >= 1, JSON.stringify(r))
  assert(memoryNeighbors(m.db, aid).length >= 1, 'neighbors')
  pass += 1; console.log('- ✅ P1-3 记忆关联图')
} catch (e) { fail += 1; console.log('- ❌ P1-3：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
