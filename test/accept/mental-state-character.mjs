#!/usr/bin/env node
/** MS-03：角色当前状态从情绪摘要投影，不再依赖调用方单独写。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'char-state-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  const first = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱', state: { summary: '有点累，但还想聊' } }, personId: 'p1', nowMs: now })
  assert(first.ok && first.created.includes('character.current_state'), JSON.stringify(first))
  const s = listMentalStates(m.db, { nowMs: now }).find((x) => x.slotKey === 'character.current_state')
  assert(s && s.summary.includes('有点累') && s.sourceRefs.length, JSON.stringify(s))
  const again = ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱', state: { summary: '有点累，但还想聊' } }, personId: 'p1', nowMs: now + 1 })
  assert(again.skipped === true, JSON.stringify(again))
  pass += 1; console.log('- ✅ MS-03 角色当前状态投影')
} catch (e) { fail += 1; console.log('- ❌ MS-03：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
