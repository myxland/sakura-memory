#!/usr/bin/env node
/** P2-01：工具调用/结果进 L0，只存摘要和哈希。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { extractToolEvents } from '../../lib/archive/ingest.js'
import { appendArchive, readArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const tools = extractToolEvents([
    { type: 'tool-call', id: 't1', name: 'read_file', arguments: { path: 'x' } },
    { type: 'tool-result', toolCallId: 't1', name: 'read_file', result: 'content' },
  ])
  assert(tools.length === 2 && tools[0].kind === 'tool' && tools[0].meta.argsHash, 'extract')
  for (const x of tools) assert(appendArchive(m, { role: 'assistant', kind: 'tool', text: x.text, meta: x.meta, sessionId: 's1', nowMs: Date.now() }).ok, 'append')
  const rows = readArchiveDay(m)
  assert(rows.length === 2 && rows.every((x) => x.kind === 'tool'), JSON.stringify(rows))
  assert(!rows.some((x) => String(x.text).includes('content')), '不得存工具结果正文')
  pass += 1; console.log('- ✅ TOOL-ARC-1 工具事件入 L0')
} catch (e) { fail += 1; console.log('- ❌ TOOL-ARC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
