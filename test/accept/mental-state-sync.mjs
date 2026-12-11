#!/usr/bin/env node
/** MS-13：增量 consolidation；源变只更新变化状态，不删其他状态。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-sync-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_facts(id,person_id,fact_key,value,confidence,sensitivity,evidence_refs,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)').run('f1', 'p1', 'like', '乌龙茶', 0.9, 'normal', JSON.stringify(['arc:a1']), String(now), String(now), 'active')
  const first = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now })
  assert(first.ok && first.count === 0, JSON.stringify(first))
  const before = listMentalStates(m.db, { nowMs: now })
  assert(before.length >= 2, JSON.stringify(before.map((x) => x.slotKey)))
  const same = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now + 1 })
  assert(same.skipped === true, JSON.stringify(same))
  m.db.prepare('INSERT INTO person_facts(id,person_id,fact_key,value,confidence,sensitivity,evidence_refs,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)').run('f2', 'p1', 'need', '想休息', 0.8, 'normal', JSON.stringify(['arc:a2']), String(now), String(now + 2), 'active')
  const sync = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now + 2 })
  assert(sync.ok && sync.sync === true, JSON.stringify(sync))
  assert(sync.changed.includes('user.profile') || sync.changed.includes('user.current_needs'), JSON.stringify(sync.changed))
  const after = listMentalStates(m.db, { nowMs: now + 2 })
  assert(after.some((x) => x.slotKey === 'character.identity'), 'identity preserved')
  assert(after.some((x) => x.slotKey === 'user.current_needs'), 'new state')
  pass += 1; console.log('- ✅ MS-13 增量 consolidation/保留旧状态')
} catch (e) { fail += 1; console.log('- ❌ MS-13：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
