#!/usr/bin/env node
/** MS-09：状态关联与合并；旧状态 superseded，来源并入目标。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState, listMentalStates, linkMentalStates, listMentalStateLinks, mergeMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-link-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const a = upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p1', summary: '喜欢乌龙茶', sourceRefs: ['arc:a1'], nowMs: now })
  const b = upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p1', summary: '喜欢咖啡', sourceRefs: ['arc:a2'], nowMs: now + 1 })
  assert(a.ok && b.ok, 'states')
  assert(linkMentalStates(m.db, { fromId: a.item.id, toId: b.item.id, relation: 'same_topic', sourceRefs: ['arc:a1', 'arc:a2'], nowMs: now + 2 }).ok, 'link')
  assert(listMentalStateLinks(m.db, { id: a.item.id }).length >= 1, 'list link')
  const merged = mergeMentalStates(m.db, { sourceId: a.item.id, targetId: b.item.id, nowMs: now + 3 })
  assert(merged.ok, JSON.stringify(merged))
  const old = m.db.prepare('SELECT status FROM mental_state_slots WHERE id = ?').get(a.item.id)
  assert(old.status === 'superseded', 'source superseded')
  const target = listMentalStates(m.db, { nowMs: now + 4 }).find((x) => x.id === b.item.id)
  assert(target?.sourceRefs.includes('arc:a1') && target.sourceRefs.includes('arc:a2'), JSON.stringify(target))
  assert(listMentalStateLinks(m.db, { id: a.item.id }).some((x) => x.relation === 'merged_into'), 'merge link')
  pass += 1; console.log('- ✅ MS-09 关联/合并/supersede')
} catch (e) { fail += 1; console.log('- ❌ MS-09：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
