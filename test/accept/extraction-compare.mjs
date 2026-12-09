#!/usr/bin/env node
/** P2-03：重跑切段只追加 extraction，可对比两次。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendEvent } from '../../lib/archive/month.js'
import { buildSegments } from '../../lib/archive/segments.js'
import { listExtractions } from '../../lib/archive/catalog.js'
import { compareExtractions } from '../../lib/archive/extractions.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'extcmp-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const base = Date.now()
  appendEvent(m, { role: 'user', text: '第一次', sessionId: 's1', nowMs: base })
  const a = buildSegments(m, { sessionId: 's1', nowMs: base + 1000 })
  assert(a.ok && a.extraction, JSON.stringify(a))
  appendEvent(m, { role: 'user', text: '第二次', sessionId: 's1', nowMs: base + 30 * 60 * 1000 })
  const b = buildSegments(m, { sessionId: 's1', nowMs: base + 31 * 60 * 1000 })
  assert(b.ok && b.extraction && b.extraction !== a.extraction, JSON.stringify(b))
  const rows = listExtractions(m, { stage: 'segment' })
  assert(rows.length === 2, JSON.stringify(rows.map((x) => x.id)))
  const cmp = compareExtractions(m, a.extraction, b.extraction)
  assert(cmp.ok && !cmp.same && cmp.diff.from_ref && cmp.diff.at, JSON.stringify(cmp))
  pass += 1; console.log('- ✅ EXTCMP-1 提取只追加/可对比')
} catch (e) { fail += 1; console.log('- ❌ EXTCMP-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
