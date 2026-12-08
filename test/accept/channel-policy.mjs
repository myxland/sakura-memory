#!/usr/bin/env node
/** v69 QQ/微信必须白名单，且不提供加人/加群。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getChannelConfig, setChannelConfig, checkOutbound, redactChannelConfig } from '../../lib/channels/policy.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pol-'))
const noon = new Date(); noon.setHours(12, 0, 0, 0); const nowMs = noon.getTime()
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
try {
  db.exec('CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)')
  setChannelConfig(db, { enabled: true, channels: { qq: { enabled: true, dryRun: false, allowlist: [] } } })
  const cfg = getChannelConfig(db)
  const no = checkOutbound({ db, channel: 'qq', conversationId: 'private:1', text: '你好', nowMs })
  if (no.ok || no.reason !== 'allowlist_required') throw new Error(JSON.stringify(no))
  setChannelConfig(db, { channels: { qq: { allowlist: ['private:1'] } } })
  const ok = checkOutbound({ db, channel: 'qq', conversationId: 'private:1', text: '你好', nowMs })
  if (!ok.ok) throw new Error(JSON.stringify(ok))
  if (!cfg.channels.qq) throw new Error('config')
  const red = redactChannelConfig({ channels: { bili: { cookie: 'SESSDATA=x' } } })
  if (red.channels.bili.cookie !== undefined) throw new Error('cookie leaked')
  pass += 1; console.log('- ✅ POL-1 QQ/微信必须白名单')
} catch (e) { fail += 1; console.log('- ❌ POL-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
