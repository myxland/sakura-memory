#!/usr/bin/env node
/** MS-05：选中的心智状态进入装配，并留下 trace。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildInjection } from '../../lib/index.js'
import { setMeta, getMeta } from '../../lib/db/db.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-prompt-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  setMeta(m.db, 'last.person', 'p1')
  assert(upsertMentalState(m.db, { slotKey: 'user.current_needs', subjectId: 'p1', summary: '今天很累，需要先被接住', sourceRefs: ['arc:a1'], confidence: 0.8, nowMs: now }).ok, 'state')
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '今天好累，想哭', audienceRole: 'owner' })
  const text = String(inj.state ?? '') + String(inj.tail ?? '')
  assert(text.includes('【心智状态】') && text.includes('今天很累'), text.slice(0, 900))
  assert(text.includes('【还缺】'), 'missing slots hint: ' + text.slice(0, 900))
  const trace = JSON.parse(getMeta(m.db, 'last.mental', '{}') || '{}')
  assert(trace.states?.includes('user.current_needs'), JSON.stringify(trace))
  assert(trace.trace?.evidenceRefs?.includes('arc:a1'), JSON.stringify(trace.trace))
  pass += 1; console.log('- ✅ MS-05 状态进装配/可追溯')
} catch (e) { fail += 1; console.log('- ❌ MS-05：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
