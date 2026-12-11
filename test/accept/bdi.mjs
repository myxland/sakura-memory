#!/usr/bin/env node
/** MS-11：BDI 摘要只读推断、有来源、不进入事实层。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setPersonBelief } from '../../lib/self/beliefs.js'
import { ensurePromisePersonColumn } from '../../lib/self/promises.js'
import { bdiBrief } from '../../lib/persona/bdi.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bdi-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  assert(setPersonBelief(m.db, { personId: 'p1', topic: '周末', belief: '他可能想休息', confidence: 0.6, evidenceRefs: ['arc:a1'], nowMs: now }).ok, 'belief')
  ensurePromisePersonColumn(m.db)
  m.db.prepare('INSERT INTO promises(id,text,due_at,state,source_id,created_at,person_id) VALUES(?,?,?,?,?,?,?)').run('pm1', '答应回帖', null, 'open', 'arc:a2', String(now), 'p1')
  const b = bdiBrief(m.db, { personId: 'p1', nowMs: now })
  assert(b.ok && b.text.includes('他可能想休息'), JSON.stringify(b))
  assert(b.beliefs[0].refs.includes('arc:a1'), JSON.stringify(b.beliefs))
  assert(b.intentions.some((x) => x.text === '答应回帖'), JSON.stringify(b.intentions))
  assert(b.epistemic === 'inferred', 'must be inferred')
  pass += 1; console.log('- ✅ MS-11 BDI 摘要/来源/推断标记')
} catch (e) { fail += 1; console.log('- ❌ MS-11：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
