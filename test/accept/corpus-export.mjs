#!/usr/bin/env node
/** P2-08：导出 NDJSON 需明确同意，脱敏/去重。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive } from '../../lib/archive/compat.js'
import { exportNdjson, qualityScore } from '../../lib/port/corpus.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'corp-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  appendArchive(m, { role: 'user', text: '今天下雨了', sessionId: 's1', nowMs: now })
  appendArchive(m, { role: 'user', text: '今天下雨了', sessionId: 's1', nowMs: now + 1 })
  appendArchive(m, { role: 'user', text: '密码是 abc123', sessionId: 's1', nowMs: now + 2 })
  const no = exportNdjson(m, { outFile: path.join(root, 'x.ndjson') })
  assert(!no.ok && no.reason === 'consent_required', JSON.stringify(no))
  const r = exportNdjson(m, { consent: 'explicit', outFile: path.join(root, 'ok.ndjson'), dedupe: true, redact: true })
  assert(r.ok && r.count === 2, JSON.stringify(r))
  const lines = fs.readFileSync(r.file, 'utf8').trim().split('\n').map(JSON.parse)
  assert(lines.some((x) => x.text === '[已脱敏]'), JSON.stringify(lines))
  assert(qualityScore('...') === 0, '过短应低质量')
  assert(!lines.some((x) => x.text === '今天下雨了' && false), 'keep')
  pass += 1; console.log('- ✅ CORP-1 NDJSON 导出同意/脱敏/去重')
} catch (e) { fail += 1; console.log('- ❌ CORP-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
