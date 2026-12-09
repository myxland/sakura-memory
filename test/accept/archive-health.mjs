#!/usr/bin/env node
/** P2-06：L0 健康检查只报告。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive } from '../../lib/archive/compat.js'
import { archiveHealth, rebuildArchiveFts } from '../../lib/archive/health.js'
import { shardFile } from '../../lib/archive/month.js'
import { DatabaseSync } from 'node:sqlite'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ahl-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0)
  appendArchive(m, { role: 'user', text: '健康检查', nowMs: now })
  const ok = archiveHealth(m)
  assert(ok.ok && ok.issues.length === 0, JSON.stringify(ok))
  const rawDb = new DatabaseSync(shardFile(m, '2026-12'))
  rawDb.exec('DELETE FROM events_fts')
  rawDb.close()
  const badFts = archiveHealth(m)
  assert(!badFts.ok && badFts.issues.some((x) => x.kind === 'fts_index_missing'), JSON.stringify(badFts))
  assert(rebuildArchiveFts(m, { period: '2026-12' }).ok, 'rebuild')
  assert(archiveHealth(m).ok, 'health after rebuild')
  fs.unlinkSync(shardFile(m, '2026-12'))
  const bad = archiveHealth(m)
  assert(!bad.ok && bad.issues.some((x) => x.kind === 'shard_file_missing'), JSON.stringify(bad))
  pass += 1; console.log('- ✅ HEALTH-1 健康检查报告')
} catch (e) { fail += 1; console.log('- ❌ HEALTH-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
