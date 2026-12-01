#!/usr/bin/env node
/** S4 房间模拟：建房、加人、规则、发言、未读、清空。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRoom, getRoom, setParticipants, setRoomOptions, postMessage, clearMessages, attachRoom, roomOfSession } from '../../lib/world/rooms.js'
import { markRead, unreadByRoom } from '../../lib/world/room-read.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-20T10:00:00+08:00')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-sim-'))

await check('SIM-4A', '建房/加人/规则/会话绑定', async () => {
  const made = createRoom(dir, { name: '测试房', participants: ['c1', 'c2'], nowMs: T0 })
  assert(made.ok && made.room.id, '建房')
  const id = made.room.id
  assert(setParticipants(dir, id, ['c1', 'c2', 'c3', 'c3']).ok, '加人')
  eq(getRoom(dir, id).participants.length, 3, '去重')
  assert(setRoomOptions(dir, id, { auto: true, cap: 2, cooldownMs: 5000, stopWords: ['停'] }).ok, '规则')
  const r = getRoom(dir, id)
  assert(r.auto === true && r.cap === 2 && r.cooldown_ms === 5000, '规则回读')
  attachRoom(dir, { sessionId: 'sess-1', cardId: 'c1', name: '测试房', participants: ['c1', 'c2'] })
  assert(roomOfSession(dir, 'sess-1')?.id, '会话绑定')
  return '房间基础'
})

await check('SIM-4B', '发言/未读/清空', async () => {
  const made = createRoom(dir, { name: '未读房', participants: ['c1', 'c2'], nowMs: T0 })
  const id = made.room.id
  const p1 = postMessage(dir, { roomId: id, sender: { kind: 'user', id: 'user' }, text: '你好', nowMs: T0 })
  assert(p1.ok, '发言：' + JSON.stringify(p1))
  const p2 = postMessage(dir, { roomId: id, sender: { kind: 'card', id: 'c1' }, text: '在', nowMs: T0 + 1000 })
  assert(p2.ok, '卡发言')
  const room = getRoom(dir, id)
  eq(room.messages.length, 2, '消息数')
  const unread = unreadByRoom([room], {})
  eq(unread[0].unread, 2, '全未读')
  markRead({ roomId: id, nowMs: T0 + 1500 })
  const after = unreadByRoom([room], { [id]: new Date(T0 + 1500).toISOString() })
  eq(after[0].unread, 0, '已读')
  const cleared = clearMessages(dir, id)
  assert(cleared.ok && cleared.removed === 2, '清空')
  eq(getRoom(dir, id).messages.length, 0, '清空后')
  return '未读/清空'
})

await check('SIM-4C', '停用词/上限参数保存', async () => {
  const made = createRoom(dir, { name: '规则房', participants: ['c1'], nowMs: T0 })
  const id = made.room.id
  setRoomOptions(dir, id, { stopWords: ['广告', '加群'], cap: 0, aliases: { 小樱: '樱' } })
  const r = getRoom(dir, id)
  eq(r.stop_words.length, 2, '停用词')
  eq(r.cap, 0, '上限')
  assert(r.aliases && (r.aliases['小樱'] === '樱' || r.aliases['小樱']?.[0] === '樱'), '别名')
  return '规则保存'
})

fs.rmSync(dir, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 房间模拟（S4）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
