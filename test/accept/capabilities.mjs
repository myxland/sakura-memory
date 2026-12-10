#!/usr/bin/env node
/** 能力中心：只读检测、分组、状态、密钥不泄漏。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildCapabilities } from '../../lib/capabilities.js'
import { setChannelConfig } from '../../lib/channels/policy.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  setChannelConfig(m.db, { channels: { qq: { enabled: true, baseUrl: 'http://127.0.0.1:3000', napcatToken: 'secret-token', allowlist: ['private:1'] } } })
  const r = await buildCapabilities({ mind: m, config: {} })
  assert(r.ok && Array.isArray(r.groups) && r.groups.length >= 5, JSON.stringify(r.summary))
  assert(r.groups.some((x) => x.id === 'node' && x.status === 'ready'), 'node')
  assert(r.groups.some((x) => x.id === 'local-model' && ['ready', 'degraded', 'missing'].includes(x.status)), 'model')
  assert(r.groups.some((x) => x.id === 'qq' && x.status === 'ready'), 'qq')
  assert(!JSON.stringify(r).includes('secret-token'), 'token leaked')
  assert(!JSON.stringify(r).includes('napcatToken'), 'token field leaked')
  assert(r.summary.total === r.groups.length, 'summary')
  pass += 1; console.log('- ✅ CAP-1 能力检测/分组/脱敏')
} catch (e) { fail += 1; console.log('- ❌ CAP-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
