#!/usr/bin/env node
/** MS-08：房间 6 群槽、公开投影、私密不进入群体状态。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createRoom, postMessage } from '../../lib/world/rooms.js'
import { rebuildGroupStates, listMentalStates } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'group-state-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const cr = createRoom(m.dataDir, { name: '群测', participants: ['a', 'b'], stopWords: ['别吵'], nowMs: now })
  const room = cr.room
  const pub = postMessage(m.dataDir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '大家一起看雨', nowMs: now })
  const priv = postMessage(m.dataDir, { roomId: room.id, sender: { kind: 'card', id: 'a' }, text: '只给 b 的秘密', visibility: 'private_between', to: ['b'], nowMs: now + 1 })
  assert(pub.ok && priv.ok, 'messages')
  room.messages = [pub.message, priv.message]
  const r = rebuildGroupStates(m.db, { room, nowMs: now })
  assert(r.ok && r.created.includes('group.roles') && r.created.includes('group.shared_events') && r.created.includes('group.rules'), JSON.stringify(r))
  const states = listMentalStates(m.db, { nowMs: now })
  assert(states.every((x) => !x.summary.includes('只给 b 的秘密')), 'private leaked')
  assert(states.filter((x) => x.subjectKind === 'group').every((x) => x.visibility === 'group'), 'visibility')
  const roles = states.find((x) => x.slotKey === 'group.roles')
  assert(roles && roles.summary.includes('说'), JSON.stringify(roles))
  const alliances = states.find((x) => x.slotKey === 'group.alliances')
  assert(alliances && alliances.summary.includes('私下'), JSON.stringify(alliances))
  const sel = selectMentalState({ db: m.db, query: '大家看雨', scene: 'group', roomId: room.id, audience: 'owner', nowMs: now })
  assert(sel.states.some((x) => x.slotKey === 'group.roles'), JSON.stringify(sel.states))
  const privSel = selectMentalState({ db: m.db, query: '秘密', scene: 'group', roomId: room.id, audience: 'friend', nowMs: now })
  assert(!privSel.states.some((x) => x.summary.includes('秘密')), 'private selector')
  pass += 1; console.log('- ✅ MS-08 群槽/公开投影/私密隔离')
} catch (e) { fail += 1; console.log('- ❌ MS-08：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
