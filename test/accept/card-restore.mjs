#!/usr/bin/env node
/** v63 卡级备份恢复到新卡。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createCardLibrary } from '../../lib/cards/library.js'
import { backupCard, restoreCardBackupToNew } from '../../lib/port/card-backup.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-'))
let pass = 0; let fail = 0
try {
  const lib = createCardLibrary({ root })
  const md = '# 测试卡\n\n| 名字 | 测试卡 |\n|---|---|\n'
  const made = lib.create({ markdown: md })
  const dataDir = lib.dataDirOf(made.id)
  fs.mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(path.join(dataDir, 'mind.db'))
  db.exec('CREATE TABLE t(x)')
  db.exec("INSERT INTO t VALUES ('ok')")
  db.close()
  const b = backupCard({ cardId: made.id, dataDir, cardMarkdown: md, destRoot: path.join(root, 'card-backups') })
  const r = restoreCardBackupToNew({ dir: b.dir, library: lib })
  if (!r.ok) throw new Error(r.error)
  if (lib.list().length !== 2) throw new Error('restore did not create a new card')
  const db2 = new DatabaseSync(path.join(lib.dataDirOf(r.id), 'mind.db'), { readOnly: true })
  const row = db2.prepare('select x from t').get()
  db2.close()
  if (row?.x !== 'ok') throw new Error('db not restored')
  pass += 1; console.log('- ✅ CR-1 备份恢复到新卡')
} catch (e) { fail += 1; console.log('- ❌ CR-1：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
