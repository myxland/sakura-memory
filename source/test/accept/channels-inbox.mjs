#!/usr/bin/env node
/** v37 入站收件箱。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { acceptInbound, listInbox, markInbox } from '../../lib/channels/inbox.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('INBOX-1 落盘/去重/标记', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const e = { channel: 'qq', conversationId: 'private:1', sender: { id: '1', name: 'A' }, text: '在吗', raw: { message_id: 9 } }
    const a = acceptInbound(m.db, e)
    const b = acceptInbound(m.db, e)
    assert(a.ok && !a.duplicate && b.duplicate, JSON.stringify({ a, b }))
    assert(listInbox(m.db, { channel: 'qq' }).length === 1, 'list')
    assert(markInbox(m.db, { id: a.id, status: 'handled' }).ok, 'mark')
    assert(listInbox(m.db, { status: 'handled' }).some((x) => x.id === a.id), 'handled')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('INBOX-2 坏事件拒绝', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(!acceptInbound(m.db, { channel: 'qq' }).ok, 'bad')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
