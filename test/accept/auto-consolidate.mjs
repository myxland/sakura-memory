#!/usr/bin/env node
/** P0-1：聊天抽取的事实/偏好/事件进入人物层，并被状态投影看到。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setMeta } from '../../lib/db/db.js'
import { consolidateAutoFacts } from '../../lib/persona/auto-consolidate.js'
import { ensureMentalStates, listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-cons-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  m.db.prepare('INSERT INTO persons(id,name,role,profile_json,first_seen,last_seen,updated_at,status) VALUES(?,?,?,?,?,?,?,?)').run('p1', '阿明', 'friend', '{}', String(now), String(now), String(now), 'active')
  setMeta(m.db, 'last.person', 'p1')
  const r = consolidateAutoFacts(m, { facts: [
    { factKey: 'preference.like', value: '乌龙茶', text: '我喜欢乌龙茶', type: 'semantic' },
    { factKey: 'city', value: '杭州', text: '我在杭州', type: 'semantic' },
    { text: '一起看雨', type: 'episodic' },
  ], personId: 'p1', arcRef: 'arc:a1', nowMs: now })
  assert(r.ok && r.preferences === 1 && r.facts === 1 && r.episodes === 1, JSON.stringify(r))
  const fact = m.db.prepare("SELECT status FROM person_facts WHERE person_id='p1' AND fact_key='city'").get()
  assert(fact?.status === 'current', JSON.stringify(fact))
  const pref = m.db.prepare("SELECT status FROM person_preferences WHERE person_id='p1'").get()
  assert(pref?.status === 'current', JSON.stringify(pref))
  ensureMentalStates(m.db, { character: { id: 'card1', name: '小樱' }, personId: 'p1', nowMs: now + 1 })
  const states = listMentalStates(m.db, { nowMs: now + 1 })
  assert(states.some((x) => x.slotKey === 'user.preferences' && x.summary.includes('乌龙茶')), JSON.stringify(states))
  assert(states.some((x) => x.slotKey === 'shared.significant_events' && x.summary.includes('看雨')), JSON.stringify(states))
  pass += 1; console.log('- ✅ P0-1 自动 consolidation 到状态')
} catch (e) { fail += 1; console.log('- ❌ P0-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
