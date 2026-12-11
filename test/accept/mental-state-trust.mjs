#!/usr/bin/env node
/** MS-03：信任状态必须行为化，不能只输出“更信任了一点”。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { rebuildMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trust-state-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_impressions(person_id,dim,value,evidence_refs,updated_at) VALUES(?,?,?,?,?)').run('p1', 'trust', 0.8, JSON.stringify(['arc:a1']), String(now))
  rebuildMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now })
  const s = listMentalStates(m.db, { nowMs: now }).find((x) => x.slotKey === 'relationship.trust')
  assert(s, 'trust state')
  assert(s.summary.includes('愿意接住更私密的内容'), s.summary)
  assert(!/^信任\s*[\d.]+$/.test(s.summary), '不能只输出数字')
  assert(s.epistemic === 'inferred' && s.sourceRefs.includes('person_impression:p1'), JSON.stringify(s))
  pass += 1; console.log('- ✅ MS-03 信任状态行为化')
} catch (e) { fail += 1; console.log('- ❌ MS-03：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
