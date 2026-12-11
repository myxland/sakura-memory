#!/usr/bin/env node
/** MS-03/05：卡内懒投影；已有状态不重复重建。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-ensure-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  const first = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱', oneLine: '短句' }, nowMs: now })
  assert(first.ok && first.created.includes('character.identity') && first.created.includes('user.profile'), JSON.stringify(first))
  const second = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, nowMs: now + 1 })
  assert(second.ok && second.skipped === true, JSON.stringify(second))
  assert(listMentalStates(m.db, { nowMs: now }).length >= 2, 'states')
  pass += 1; console.log('- ✅ MS-03/05 卡内懒投影/不重复')
} catch (e) { fail += 1; console.log('- ❌ MS-03/05：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
