#!/usr/bin/env node
/** v63 卡级备份校验。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { backupCard, verifyCardBackup } from '../../lib/port/card-backup.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-'))
const dataDir = path.join(root, 'data')
const dest = path.join(root, 'backups')
fs.mkdirSync(dataDir, { recursive: true })
const db = new DatabaseSync(path.join(dataDir, 'mind.db'))
db.exec('CREATE TABLE t(x)')
db.exec("INSERT INTO t VALUES ('ok')")
db.close()
let pass = 0; let fail = 0
try {
  const b = backupCard({ cardId: 'card_test', dataDir, cardMarkdown: '# 测试卡', destRoot: dest })
  if (!b.ok) throw new Error('backup failed')
  const v = verifyCardBackup(b.dir)
  if (!v.ok) throw new Error('verify failed: ' + v.error)
  pass += 1; console.log('- ✅ CB-1 卡级备份可校验')
  const manifestFile = path.join(b.dir, 'manifest.json')
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  m.files[0].sha256 = '0'.repeat(64)
  fs.writeFileSync(manifestFile, JSON.stringify(m))
  const bad = verifyCardBackup(b.dir)
  if (bad.ok) throw new Error('tamper should fail')
  pass += 1; console.log('- ✅ CB-2 篡改可发现')
} catch (e) { fail += 1; console.log('- ❌ ' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
