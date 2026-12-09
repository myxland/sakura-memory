#!/usr/bin/env node
/** P2-01：频道入站同步到 L0。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { archiveInboundEvent } from '../../lib/archive/ingest.js'
import { readArchiveDay, readArchiveSession } from '../../lib/archive/compat.js'
import { queryEvents } from '../../lib/archive/month.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const r = archiveInboundEvent(m, { channel: 'qq', conversationId: 'group:1', sender: { id: 'u1', name: '阿明' }, text: '在吗', attachments: [{ type: 'image', url: 'file:///a.png' }] }, { nowMs: Date.now() })
  assert(r.ok && r.count === 2, JSON.stringify(r))
  const rows = readArchiveSession(m, r.sessionId)
  assert(rows.length === 2 && rows.some((x) => x.kind === 'attachment'), JSON.stringify(rows))
  assert(rows[0].session_id === r.sessionId && rows[0].channel === 'qq', 'session/channel')
  assert(queryEvents(m, { q: '在吗', personId: 'u1', from: '2026-12-01', to: '2026-12-31', limit: 10 }).length === 1, 'person filter')
  assert(queryEvents(m, { q: '在吗', personId: 'u2', from: '2026-12-01', to: '2026-12-31', limit: 10 }).length === 0, 'person filter negative')
  pass += 1; console.log('- ✅ CH-ARC-1 频道入站入 L0')
} catch (e) { fail += 1; console.log('- ❌ CH-ARC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
