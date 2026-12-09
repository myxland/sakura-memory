#!/usr/bin/env node
/** P2-07：权限加固报告 + 导出脱敏。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive } from '../../lib/archive/compat.js'
import { hardenArchivePaths, archivePrivacyReport } from '../../lib/archive/privacy.js'
import { exportBundle } from '../../lib/port/export.js'
import { addEpisode } from '../../lib/self/persons.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'priv-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  appendArchive(m, { role: 'user', text: '隐私测试', nowMs: Date.now() })
  const h = hardenArchivePaths(m)
  assert(!h.error, JSON.stringify(h))
  const rep = archivePrivacyReport(m)
  assert(rep.entries.some((x) => x.path.endsWith('.db')), JSON.stringify(rep))
  const owner = m.db.prepare("SELECT id FROM persons WHERE role = 'owner' LIMIT 1").get()
  const pid = owner?.id ?? 'p1'
  addEpisode(m.db, { personId: pid, summary: '密码是 abc123', kind: 'event', nowMs: Date.now() })
  const bundle = exportBundle(m.db, { cards: [] })
  assert(bundle.episodes.every((e) => !String(e.summary).includes('abc123')), 'episode redacted')
  pass += 1; console.log('- ✅ PRIV-1 权限加固/导出脱敏')
} catch (e) { fail += 1; console.log('- ❌ PRIV-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
