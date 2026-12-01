#!/usr/bin/env node
/** C 外部通道：目标登记 + 适配器路由（不实现 QQ/微信）。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setChannelTarget, listChannelTargets, channelSend } from '../../lib/world/channel-target.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CH-1 目标登记/去重', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chan-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(setChannelTarget(m.db, { channel: 'qq', conversationId: 'group:1', cardId: 'card_a', personId: 'p1' }).ok, 'set')
    assert(setChannelTarget(m.db, { channel: 'qq', conversationId: 'group:1', cardId: 'card_a', personId: 'p1' }).ok, 'dup')
    assert(listChannelTargets(m.db).length === 1, JSON.stringify(listChannelTargets(m.db)))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('CH-2 没适配器明确报错', () => {
  const r = channelSend({ target: { channel: 'wechat', conversationId: 'u1' }, text: 'hi' })
  assert(!r.ok && r.reason === 'adapter_unavailable', JSON.stringify(r))
})
check('CH-3 有适配器可路由', () => {
  let got = null
  const r = channelSend({ target: { channel: 'qq', conversationId: 'u1' }, text: 'hi', adapters: { qq: (x) => { got = x; return { id: 1 } } } })
  assert(r.ok && got.text === 'hi', JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
