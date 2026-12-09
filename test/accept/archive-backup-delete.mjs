#!/usr/bin/env node
/** P2-05：备份清单带 archive 墓碑；恢复不复活已删 shard。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, deleteArchiveDay } from '../../lib/archive/compat.js'
import { createBackup, restoreBackup } from '../../lib/port/backup.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bak-arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  appendArchive(m, { role: 'user', text: '会被删', nowMs: Date.UTC(2026, 11, 9, 12) })
  deleteArchiveDay(m, '2026-12', { confirm: 'DELETE' })
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b') })
  assert(b.ok, JSON.stringify(b))
  assert(b.manifest.archive && !b.manifest.archive.shards.includes('2026-12'), JSON.stringify(b.manifest.archive))
  assert(b.manifest.archive.tombstones.some((x) => x.target === 'shard:2026-12'), 'tombstone in manifest')
  const out = path.join(root, 'out')
  const r = restoreBackup({ dir: b.dir, destDir: out })
  assert(r.ok, JSON.stringify(r))
  assert(!fs.existsSync(path.join(out, 'archive', '2026-12.db')), '恢复不得复活已删 shard')
  pass += 1; console.log('- ✅ BAK-ARC-1 备份/恢复不复活已删 shard')
} catch (e) { fail += 1; console.log('- ❌ BAK-ARC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
