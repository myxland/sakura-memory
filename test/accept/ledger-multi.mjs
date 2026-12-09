#!/usr/bin/env node
/** §16.5-10a/10b/15：多链并集、同链冲突、输入顺序无关。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { appendLedgerEntry, readLedger, verifyLedger, reduceLedger, recordHash, GENESIS_PREV } from '../../lib/self/ledger.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-multi-'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const a = path.join(root, 'a.jsonl')
  const b = path.join(root, 'b.jsonl')
  appendLedgerEntry(a, { chainId: 'A', action: 'delete', id: 'm1', domain: 'sem' })
  appendLedgerEntry(b, { chainId: 'B', action: 'revoke', id: 'm2', domain: 'sem', scope: ['recall'] })
  const merged = [...readLedger(a).entries, ...readLedger(b).entries]
  const v = verifyLedger(merged)
  assert(v.ok && v.chains.length === 2, JSON.stringify(v))
  const r1 = reduceLedger(merged)
  assert(r1.get('m1')?.deleted === true && r1.get('m2')?.revoked.has('recall'), 'union')
  appendLedgerEntry(a, { chainId: 'A', action: 'revoke', id: 'm3', domain: 'sem', scope: ['export'] })
  assert(verifyLedger(readLedger(a).entries).ok, 'append after merge')
  const r2 = reduceLedger([...merged].reverse())
  const shape = (r) => [...r.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([id, x]) => [id, x.deleted, [...x.revoked].sort(), [...x.authorized].sort()])
  assert(JSON.stringify(shape(r1)) === JSON.stringify(shape(r2)), 'order independence')

  const bad = path.join(root, 'bad.jsonl')
  const e1 = { chain_id: 'C', seq: 1, prev_hash: GENESIS_PREV, event_id: 'e1', action: 'delete', id: 'm4', domain: 'sem', at: '2026-01-01T00:00:00.000Z', protocol: 1 }
  e1.hash = recordHash(e1)
  const e2 = { ...e1, event_id: 'e2', at: '2026-01-01T00:00:01.000Z' }
  e2.hash = recordHash(e2)
  fs.writeFileSync(bad, [e1, e2].map((x) => JSON.stringify(x)).join('\n') + '\n')
  const bv = verifyLedger(readLedger(bad).entries)
  assert(!bv.ok && bv.errors.some((x) => x.includes('同链同序冲突')), JSON.stringify(bv))
  const conflict = reduceLedger([
    { id: 'm9', action: 'delete', domain: 'sem', chain_id: 'D', seq: 1, event_id: 'd1', payload_hash: 'h1' },
    { id: 'm9', action: 'delete', domain: 'self', chain_id: 'E', seq: 1, event_id: 'd2', payload_hash: 'h2' },
  ])
  assert(conflict.get('m9')?.conflicts.length >= 2, JSON.stringify(conflict.get('m9')))
  assert(conflict.get('m9')?.revoked.has('all'), '冲突应禁用全部用途')
  pass += 1; console.log('- ✅ LEDGER-MULTI-1 多链并集/同链冲突/顺序无关/身份冲突')
} catch (e) { fail += 1; console.log('- ❌ LEDGER-MULTI-1：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
