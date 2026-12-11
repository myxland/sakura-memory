#!/usr/bin/env node
/** MS-12：30 轮多人群聊顺序、归档、私密遮蔽、群体状态。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createRoom, postMessage, viewForUser } from '../../lib/world/rooms.js'
import { archiveRoomMessage } from '../../lib/world/room-archive.js'
import { readArchiveDay } from '../../lib/archive/compat.js'
import { rebuildGroupStates } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'group-long-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const cr = createRoom(m.dataDir, { name: '长程群', participants: ['a', 'b', 'c'], nowMs: now })
  const room = cr.room
  for (let i = 0; i < 30; i += 1) {
    const priv = i % 7 === 3
    const r = postMessage(m.dataDir, { roomId: room.id, sender: { kind: i % 3 === 0 ? 'card' : 'user', id: i % 3 === 0 ? 'a' : 'user' }, text: `第${i}轮消息`, visibility: priv ? 'private_between' : 'public', to: priv ? ['b'] : [], nowMs: now + i })
    assert(r.ok, JSON.stringify(r))
    room.messages.push(r.message)
    assert(archiveRoomMessage(m, room.id, r.message)?.ok, 'archive ' + i)
  }
  const view = viewForUser(room)
  assert(view.messages.length === 30, 'room count')
  assert(view.messages.filter((x) => x.masked).length === 4, 'private count')
  assert(view.messages[3].text === '***', 'mask')
  const rows = readArchiveDay(m)
  const roomRows = rows.filter((x) => x.kind === 'room')
  assert(roomRows.length === 30, 'archive count ' + roomRows.length)
  assert(roomRows.every((x, i) => String(x.text) === `第${i}轮消息`), 'order')
  const rs = rebuildGroupStates(m.db, { room, nowMs: now + 100 })
  assert(rs.ok && rs.created.includes('group.roles'), JSON.stringify(rs))
  const sel = selectMentalState({ db: m.db, query: '第20轮', scene: 'group', roomId: room.id, nowMs: now + 100 })
  assert(sel.states.length <= 2 && sel.states.every((x) => x.sourceRefs.length), JSON.stringify(sel.states))
  pass += 1; console.log('- ✅ MS-12 30 轮群聊/顺序/遮蔽/群体状态')
} catch (e) { fail += 1; console.log('- ❌ MS-12：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
