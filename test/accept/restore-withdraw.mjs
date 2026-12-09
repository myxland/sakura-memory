#!/usr/bin/env node
/** §16.5-3：撤回 ≠ 删除；恢复后仍撤回，只有显式引用原撤回事件才可再授权。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createBackup } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'
import { appendAnchor } from '../../lib/freshness/sources.js'
import { readLedger, ledgerHeads } from '../../lib/self/ledger.js'
import { layout } from '../../lib/sys/paths.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'withdraw-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const made = m.memory.remember({ text: '撤回后恢复仍不可召回', gist: '撤回', salience: 0.9, sensitivity: 'normal' })
  assert(made.ok, JSON.stringify(made))
  const id = made.data?.id ?? made.data?.data?.id
  const w = m.memory.withdraw({ id, reason: '暂时别提' })
  assert(w.ok && w.data?.outcome === 'withdrawn' && w.data?.eventId, JSON.stringify(w))
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b'), freshnessTier: 'L1' })
  assert(b.ok, JSON.stringify(b))
  const anchor = path.join(root, 'anchor.jsonl')
  appendAnchor(anchor, ledgerHeads(readLedger(layout(m.dataDir).ledger).entries))
  const target = path.join(root, 'target')
  const r = restore({ backupDir: b.dir, targetDir: target, keystore: m.keystore, tier: 'L1', anchorPath: anchor, localLedgerPath: layout(m.dataDir).ledger })
  assert(r.status === 'restored' && r.a_level === true, JSON.stringify({ status: r.status, a: r.a_level, error: r.error }))
  m.close?.()
  const t = createMind({ dataDir: target, keystore: m.keystore, tz: 'Asia/Hong_Kong' })
  try {
    const row0 = t.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(id)
    assert(row0?.lifecycle === 'withdrawn', JSON.stringify(row0))
    const ok = t.memory.reauthorize({ id, revokeEventIds: [w.data.eventId] })
    assert(ok.ok && ok.data?.ok === true, JSON.stringify(ok))
    const row1 = t.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(id)
    assert(row1?.lifecycle === 'active', JSON.stringify(row1))
    const del = t.memory.forget({ id, hard: true, reason: 'delete' })
    assert(del.ok, JSON.stringify(del))
    const back = t.memory.restore({ ids: [id] })
    assert(back.ok && back.data?.skipped?.length === 1, JSON.stringify(back))
  } finally { t.close?.() }
  pass += 1; console.log('- ✅ WITHDRAW-1 撤回跨恢复保留/显式再授权/删除不可恢复')
} catch (e) { fail += 1; console.log('- ❌ WITHDRAW-1：' + e.message) } finally { try { m.close?.() } catch { /* ignore */ }; fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
