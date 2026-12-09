#!/usr/bin/env node
/** §10.7-2/3：容量报告与 80%/100% 告警。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive } from '../../lib/archive/compat.js'
import { archiveHealth } from '../../lib/archive/health.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  appendArchive(m, { role: 'user', text: '容量测试', nowMs: Date.now() })
  const h = archiveHealth(m, { softBytes: 1, warnRatio: 0.8 })
  assert(h.capacity && h.capacity.bytes > 0, JSON.stringify(h.capacity))
  assert(h.features?.historicalSegments === false, JSON.stringify(h.features))
  assert(h.issues.some((x) => x.kind === 'capacity_full'), JSON.stringify(h.issues))
  assert(!h.ok, '超限不得 ok')
  pass += 1; console.log('- ✅ CAP-1 容量报告/告警')
} catch (e) { fail += 1; console.log('- ❌ CAP-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
