#!/usr/bin/env node
/** P2-01：系统事件进 L0，正文不含聊天内容。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendSystemEvent } from '../../lib/archive/system-events.js'
import { readArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sysev-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(!appendSystemEvent(m, { kind: 'chat' }).ok, '非法系统事件应拒')
  const r = appendSystemEvent(m, { kind: 'backup', detail: '自动备份完成', ref: 'mind-backup-1', nowMs: Date.now() })
  assert(r.ok && r.ref?.startsWith('arc:'), JSON.stringify(r))
  const rows = readArchiveDay(m)
  const row = rows.find((x) => x.kind === 'system')
  assert(row && row.text === 'system:backup' && row.role === 'system', JSON.stringify(row))
  assert(!String(row.text).includes('自动备份完成'), '正文不应塞细节')
  assert(String(row.meta_json).includes('自动备份完成'), '细节应在 meta')
  pass += 1; console.log('- ✅ SYS-1 系统事件/摘要分离')
} catch (e) { fail += 1; console.log('- ❌ SYS-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
