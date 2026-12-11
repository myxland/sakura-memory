#!/usr/bin/env node
/** MS-10：选择后自检；无来源/推断过置信不得进入装配。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState, verifyMentalSelection } from '../../lib/persona/mental-selector.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-check-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  assert(upsertMentalState(m.db, { slotKey: 'user.current_needs', subjectId: 'p1', summary: '今天很累', sourceRefs: ['arc:a1'], nowMs: now }).ok, 'seed')
  const sel = selectMentalState({ db: m.db, query: '今天很累', scene: 'comfort', personId: 'p1', nowMs: now })
  assert(verifyMentalSelection(sel).ok, JSON.stringify(sel.checks))
  assert(sel.checks.every((x) => x.sourceRefs > 0), JSON.stringify(sel.checks))
  const bad = { ...sel, states: sel.states.map((s) => ({ ...s, sourceRefs: [] })) }
  assert(!verifyMentalSelection(bad).ok, 'missing source must fail')
  assert(verifyMentalSelection({ ...sel, states: [{ ...sel.states[0], epistemic: 'inferred', confidence: 0.95 }] }).ok, 'selector already limits inferred at write')
  pass += 1; console.log('- ✅ MS-10 选择自检/来源阻断')
} catch (e) { fail += 1; console.log('- ❌ MS-10：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
