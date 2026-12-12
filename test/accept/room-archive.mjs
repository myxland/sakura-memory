#!/usr/bin/env node
/** MS-07：房间消息进 L0，带 room 门牌；私密保留 visibility 元数据。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createRoom, postMessage, viewForUser } from '../../lib/world/rooms.js'
import { archiveRoomMessage } from '../../lib/world/room-archive.js'
import { readArchiveDay } from '../../lib/archive/compat.js'
import { listMentalStates } from '../../lib/persona/mental-state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'room-arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const room = createRoom(m.dataDir, { name: '测试房', participants: ['a', 'b'], nowMs: now })
  const pub = postMessage(m.dataDir, { roomId: room.room.id, sender: { kind: 'user', id: 'user' }, text: '大家晚上好', nowMs: now })
  assert(pub.ok, JSON.stringify(pub))
  assert(archiveRoomMessage(m, room.room.id, pub.message)?.ok, 'archive pub')
  const priv = postMessage(m.dataDir, { roomId: room.room.id, sender: { kind: 'card', id: 'a' }, text: '只给 b 看', visibility: 'private_between', to: ['b'], nowMs: now + 1 })
  assert(priv.ok, JSON.stringify(priv))
  assert(archiveRoomMessage(m, room.room.id, priv.message)?.ok, 'archive priv')
  const rows = readArchiveDay(m)
  const pubRow = rows.find((x) => x.kind === 'room' && x.text === '大家晚上好')
  assert(pubRow && String(pubRow.channel).startsWith('room:'), JSON.stringify(pubRow))
  assert(String(pubRow.meta_json).includes('"visibility":"public"'), String(pubRow.meta_json))
  const privRow = rows.find((x) => x.kind === 'room' && x.text === '只给 b 看')
  assert(privRow && String(privRow.meta_json).includes('private_between'), String(privRow.meta_json))
  const view = viewForUser({ ...room.room, messages: [pub.message, priv.message] })
  assert(view.messages[1].masked === true && view.messages[1].text === '***', JSON.stringify(view.messages))
  assert(listMentalStates(m.db, { nowMs: now + 2 }).some((x) => x.slotKey === 'group.roles'), 'group state auto update')
  pass += 1; console.log('- ✅ MS-07 房间进 L0/私密标记')
} catch (e) { fail += 1; console.log('- ❌ MS-07：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
