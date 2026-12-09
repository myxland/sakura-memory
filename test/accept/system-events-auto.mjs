#!/usr/bin/env node
/** P2-01：备份/删除完成自动写系统事件。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, readArchiveDay, deleteArchiveDay } from '../../lib/archive/compat.js'
import { createBackup } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sysev2-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  appendArchive(m, { role: 'user', text: '备份前的一条', nowMs: Date.now() })
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b') })
  assert(b.ok, JSON.stringify(b))
  const afterBackup = readArchiveDay(m)
  assert(afterBackup.some((x) => x.kind === 'system' && x.text === 'system:backup'), JSON.stringify(afterBackup.map((x) => x.text)))
  appendArchive(m, { role: 'user', text: '旧月事件', nowMs: Date.UTC(2020, 0, 1, 12), allowHistorical: true })
  deleteArchiveDay(m, '2020-01', { confirm: 'DELETE' })
  const afterDelete = readArchiveDay(m)
  assert(afterDelete.some((x) => x.kind === 'system' && x.text === 'system:delete_done'), JSON.stringify(afterDelete.map((x) => x.text)))
  const target = path.join(root, 'restored')
  const rr = restore({ backupDir: b.dir, targetDir: target, keystore: m.keystore, tier: 'L0' })
  assert(rr.status === 'restored', JSON.stringify(rr))
  const restoredRows = readArchiveDay({ dataDir: target })
  assert(restoredRows.some((x) => x.kind === 'system' && x.text === 'system:restore'), JSON.stringify(restoredRows.map((x) => x.text)))
  pass += 1; console.log('- ✅ SYS-2 备份/删除/恢复自动系统事件')
} catch (e) { fail += 1; console.log('- ❌ SYS-2：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
