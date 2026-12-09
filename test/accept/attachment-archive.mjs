#!/usr/bin/env node
/** P2-01：附件只存引用/哈希，不进正文。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { extractAttachmentEvents } from '../../lib/archive/ingest.js'
import { appendArchive, readArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'att-arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const items = extractAttachmentEvents([
    { type: 'image', name: 'a.png', mimeType: 'image/png', size: 12, url: 'file:///a.png', data: 'BASE64_SECRET' },
    { type: 'file', name: 'doc.pdf', fileId: 'f1', size: 99 },
  ])
  assert(items.length === 2 && items[0].kind === 'attachment', 'extract')
  assert(items[0].meta.dataHash && !JSON.stringify(items[0].meta).includes('BASE64_SECRET'), '不得存 base64')
  for (const x of items) assert(appendArchive(m, { role: 'user', kind: 'attachment', text: x.text, meta: x.meta, sessionId: 's1', nowMs: Date.now() }).ok, 'append')
  const rows = readArchiveDay(m)
  assert(rows.length === 2 && rows.every((x) => x.kind === 'attachment'), JSON.stringify(rows))
  assert(rows[0].meta_json && !String(rows[0].meta_json).includes('BASE64_SECRET'), '正文不得含 base64')
  pass += 1; console.log('- ✅ ATT-ARC-1 附件引用入 L0')
} catch (e) { fail += 1; console.log('- ❌ ATT-ARC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
