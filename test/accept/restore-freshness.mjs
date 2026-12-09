#!/usr/bin/env node
/** §16.5-2/2b：L1 锚点后恢复旧包不复活已删；无账本/无锚点阻断。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createMind } from '../../lib/api.js'
import { createBackup } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'
import { appendAnchor } from '../../lib/freshness/sources.js'
import { readLedger, ledgerHeads } from '../../lib/self/ledger.js'
import { layout } from '../../lib/sys/paths.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const made = m.memory.remember({ text: '备份后会被删除', gist: '删除目标', salience: 0.9, sensitivity: 'normal' })
  assert(made.ok, JSON.stringify(made))
  const id = made.data?.id ?? made.data?.data?.id
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b'), freshnessTier: 'L1' })
  assert(b.ok, JSON.stringify(b))
  const del = m.memory.forget({ id, hard: true, reason: 'test' })
  assert(del.ok, JSON.stringify(del))
  const anchor = path.join(root, 'anchor.jsonl')
  appendAnchor(anchor, ledgerHeads(readLedger(layout(m.dataDir).ledger).entries))
  const target = path.join(root, 'target')
  const r = restore({ backupDir: b.dir, targetDir: target, keystore: m.keystore, tier: 'L1', anchorPath: anchor, localLedgerPath: layout(m.dataDir).ledger })
  assert(r.status === 'restored' && r.a_level === true, JSON.stringify(r))
  const db = new DatabaseSync(layout(target).db, { readOnly: true })
  const row = db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(id)
  db.close()
  assert(!row || row.lifecycle === 'deleted', '旧包不得复活：' + JSON.stringify(row))

  const noAnchor = restore({ backupDir: b.dir, targetDir: path.join(root, 'target2'), keystore: m.keystore, tier: 'L1' })
  assert(noAnchor.status === 'blocked' && String(noAnchor.error).includes('no-freshness-anchor'), JSON.stringify(noAnchor))
  pass += 1; console.log('- ✅ FRESH-1 L1 不复活 / 无锚点阻断')
} catch (e) { fail += 1; console.log('- ❌ FRESH-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
