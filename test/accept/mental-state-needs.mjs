#!/usr/bin/env node
/** MS-03：用户当前需要带行为提示，不只复述事实。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { rebuildMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'need-state-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_facts(id,person_id,fact_key,value,confidence,sensitivity,evidence_refs,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)').run('f1', 'p1', 'need', '最近失眠，想有人说说话', 0.8, 'normal', JSON.stringify(['arc:a1']), String(now), String(now), 'active')
  rebuildMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now })
  const s = listMentalStates(m.db, { nowMs: now }).find((x) => x.slotKey === 'user.current_needs')
  assert(s && s.summary.includes('先接住情绪'), JSON.stringify(s))
  assert(s.epistemic === 'inferred' && s.sourceRefs.includes('arc:a1'), JSON.stringify(s))
  pass += 1; console.log('- ✅ MS-03 用户需要行为化')
} catch (e) { fail += 1; console.log('- ❌ MS-03：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
