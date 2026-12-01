#!/usr/bin/env node
/** T12 房间投递带在场关系。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRoom, postMessage, relayMessage } from '../../lib/world/rooms.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ROOM-CTX-1 followup 带【在场】前缀', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roomctx-'))
  try {
    const dir = path.join(root, 'd'); fs.mkdirSync(dir, { recursive: true })
    const room = createRoom(dir, { name: '测试房', participants: ['card_a', 'card_b'] }).room
    const msg = postMessage(dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '你们好' })
    assert(msg.ok, JSON.stringify(msg))
    let got = ''
    const agents = { get: (id) => id === 'card_b' ? { followup: (m) => { got = m.text } } : null }
    const r = relayMessage(dir, room.id, msg.message, { agents, contextFor: (cid) => cid === 'card_b' ? '小李（朋友，0.70）' : '' })
    assert(r.ok && r.delivered.includes('card_b'), JSON.stringify(r))
    assert(got.startsWith('【在场】小李') && got.includes('你们好'), got)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
