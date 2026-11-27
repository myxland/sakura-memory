#!/usr/bin/env node
/** P1-9 按人主动联系：开关/间隔/每日上限。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { setPersonProactive, personProactiveStatus, notePersonContact } from '../../lib/self/person-proactive.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PROACT-1 开关/间隔/每日上限', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proact-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    const T0 = Date.parse('2026-11-27T10:00:00+08:00')
    assert(setPersonProactive(m.db, p.id, { enabled: true, minGapMs: 3600000, maxPerDay: 2 }).ok, 'enable')
    let st = personProactiveStatus(m.db, p.id, { nowMs: T0 })
    assert(st.enabled && st.should, JSON.stringify(st))
    notePersonContact(m.db, p.id, { nowMs: T0 })
    st = personProactiveStatus(m.db, p.id, { nowMs: T0 + 60000 })
    assert(!st.should && st.reason === 'min_gap', JSON.stringify(st))
    st = personProactiveStatus(m.db, p.id, { nowMs: T0 + 3600000 })
    assert(st.should, JSON.stringify(st))
    notePersonContact(m.db, p.id, { nowMs: T0 + 3600000 })
    st = personProactiveStatus(m.db, p.id, { nowMs: T0 + 7200000 })
    assert(!st.should && st.reason === 'daily_cap', JSON.stringify(st))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
