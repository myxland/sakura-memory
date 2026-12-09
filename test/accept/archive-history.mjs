#!/usr/bin/env node
/** P1：历史月只读，只有显式 allowHistorical 才可补写。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendEvent } from '../../lib/archive/month.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const old = Date.UTC(2020, 0, 1, 12)
  const blocked = appendEvent(m, { role: 'user', text: '旧月写入', nowMs: old })
  assert(!blocked.ok && blocked.reason === 'history_read_only', JSON.stringify(blocked))
  const allowed = appendEvent(m, { role: 'user', text: '显式补写', nowMs: old, allowHistorical: true })
  assert(allowed.ok && allowed.month === '2020-01', JSON.stringify(allowed))
  const now = appendEvent(m, { role: 'user', text: '当前月', nowMs: Date.now() })
  assert(now.ok, JSON.stringify(now))
  pass += 1; console.log('- ✅ HIST-1 历史月只读')
} catch (e) { fail += 1; console.log('- ❌ HIST-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
