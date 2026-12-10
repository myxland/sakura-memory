#!/usr/bin/env node
/** QQ/NapCat：配置地址/token 优先于环境变量；token 脱敏。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createQqAdapter } from '../../lib/channels/qq.js'
import { setChannelConfig, getChannelConfig, redactChannelConfig } from '../../lib/channels/policy.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qqcfg-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  setChannelConfig(m.db, { channels: { qq: { enabled: true, baseUrl: 'http://127.0.0.1:3000', napcatToken: 'api-token-123', webhookToken: 'in-token' } } })
  const raw = getChannelConfig(m.db)
  const red = redactChannelConfig(raw)
  assert(red.channels.qq.napcatTokenSet === true, JSON.stringify(red.channels.qq))
  assert(red.channels.qq.webhookTokenSet === true, JSON.stringify(red.channels.qq))
  assert(red.channels.qq.napcatToken === undefined && red.channels.qq.webhookToken === undefined, JSON.stringify(red.channels.qq))
  let seen = null
  const a = createQqAdapter({ configProvider: () => getChannelConfig(m.db).channels.qq, fetchImpl: async (url, opts) => { seen = { url, auth: opts.headers.authorization, body: JSON.parse(opts.body) }; return { ok: true, json: async () => ({ status: 'ok' }) } } })
  const r = await a.send({ conversationId: 'private:123', text: '在吗' })
  assert(r.status === 'ok' && seen.url === 'http://127.0.0.1:3000/send_private_msg', JSON.stringify(seen))
  assert(seen.auth === 'Bearer api-token-123' && seen.body.user_id === 123, JSON.stringify(seen))
  pass += 1; console.log('- ✅ QQ-CFG-1 配置优先/token 脱敏')
} catch (e) { fail += 1; console.log('- ❌ QQ-CFG-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
