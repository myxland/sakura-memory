#!/usr/bin/env node
/** MS-03：12 槽投影、来源必填、old→superseded、推断置信限制。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setMeta } from '../../lib/db/db.js'
import { rebuildMentalStates, listMentalStates, upsertMentalState } from '../../lib/persona/mental-state.js'
import { ensurePreferenceTable } from '../../lib/self/preferences.js'
import { ensurePromisePersonColumn } from '../../lib/self/promises.js'
import { ensurePersonTraitTables } from '../../lib/self/person-traits.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-build-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  ensurePreferenceTable(m.db)
  ensurePromisePersonColumn(m.db)
  ensurePersonTraitTables(m.db)
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', JSON.stringify({ relation: '朋友', city: '杭州' }), String(now), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_facts(id,person_id,fact_key,value,confidence,sensitivity,evidence_refs,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)').run('f1', 'p1', 'preference.like', '乌龙茶', 0.9, 'normal', JSON.stringify(['arc:a1']), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_facts(id,person_id,fact_key,value,confidence,sensitivity,evidence_refs,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,?,?,?)').run('f2', 'p1', 'boundary', '不要提体重', 0.9, 'normal', JSON.stringify(['arc:a2']), String(now), String(now), 'active')
  m.db.prepare('INSERT INTO person_preferences(id,person_id,item,polarity,intensity,confidence,evidence_refs,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('pr1', 'p1', '乌龙茶', 'like', 0.8, 0.8, JSON.stringify(['arc:a1']), 'current', String(now), String(now))
  m.db.prepare('INSERT INTO person_impressions(person_id,dim,value,evidence_refs,updated_at) VALUES(?,?,?,?,?)').run('p1', 'trust', 0.8, JSON.stringify(['arc:a3']), String(now))
  m.db.prepare('INSERT INTO promises(id,text,due_at,state,source_id,created_at,person_id) VALUES(?,?,?,?,?,?,?)').run('pm1', '答应回帖', new Date(now + 86400000).toISOString(), 'open', 'arc:a4', String(now), 'p1')
  m.db.prepare('INSERT INTO person_conflicts(id,person_id,note,status,created_at) VALUES(?,?,?,?,?)').run('cf1', 'p1', '回帖的事', 'active', String(now))
  m.db.prepare('INSERT INTO person_episodes(id,person_id,at,summary,event_refs,created_at,kind) VALUES(?,?,?,?,?,?,?)').run('ep1', 'p1', String(now), '一起看雨', JSON.stringify(['arc:a5']), String(now), 'shared')
  setMeta(m.db, 'openloops.v1', JSON.stringify([{ id: 'ol1', topic: '上次没聊完的书', status: 'open' }]))
  const r = rebuildMentalStates(m.db, { character: { id: 'card1', name: '小樱', oneLine: '想到什么说什么', rules: ['被夸会慌', '怕鬼'] }, personId: 'p1', nowMs: now })
  assert(r.ok && r.created.length >= 10, JSON.stringify(r))
  assert(r.created.includes('character.identity') && r.created.includes('user.preferences') && r.created.includes('relationship.commitments'), JSON.stringify(r.created))
  const states = listMentalStates(m.db, { nowMs: now })
  assert(states.every((x) => x.sourceRefs.length > 0), 'source refs')
  assert(states.every((x) => x.epistemic === 'observed' || x.confidence <= 0.8), 'inferred confidence')
  const old = states.find((x) => x.slotKey === 'user.preferences')
  const up = upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p1', value: { item: '咖啡' }, summary: '喜欢咖啡', sourceRefs: ['arc:a9'], nowMs: now + 1 })
  assert(up.ok && up.item.version === 2, JSON.stringify(up))
  const oldRow = m.db.prepare('SELECT status FROM mental_state_slots WHERE id = ?').get(old.id)
  assert(oldRow.status === 'superseded', 'old superseded')
  assert(!upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p1', summary: '猜的', sourceRefs: ['arc:x'], epistemic: 'inferred', confidence: 0.9 }).ok, 'inferred limit')
  assert(!upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p1', summary: '没来源' }).ok, 'source required')
  pass += 1; console.log('- ✅ MS-03 12 槽投影/来源/supersede')
} catch (e) { fail += 1; console.log('- ❌ MS-03：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
