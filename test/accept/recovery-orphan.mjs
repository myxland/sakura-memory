#!/usr/bin/env node
/** §16.5-4：L-Sem 已提交、事件缺失 → orphan_pending，可修复，不得 dangling。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { prepareWrite } from '../../lib/self/capture.js'
import { getDigestKey } from '../../lib/crypto/keys.js'
import { scanOrphans, repairOrphans } from '../../lib/self/recovery.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const digestKey = getDigestKey({ ksDir: m.keystore })
  const p = prepareWrite({ dataDir: m.dataDir, db: m.db, kek: m.kek, digestKey, input: { type: 'utterance', text: '中断中的正文', refs: [] }, nowMs: Date.now() })
  assert(p.ok, JSON.stringify(p))
  const before = scanOrphans(m.db, m.dataDir)
  assert(before.orphans.length === 1 && before.orphans[0].receipt === 'orphan_pending', JSON.stringify(before))
  assert(before.dangling.length === 0, JSON.stringify(before))
  const fix = repairOrphans(m.db, m.dataDir, { nowMs: Date.now() })
  assert(fix.ok && fix.repaired.length === 1, JSON.stringify(fix))
  const after = scanOrphans(m.db, m.dataDir)
  assert(after.orphans.length === 0 && after.dangling.length === 0, JSON.stringify(after))
  const op = m.db.prepare('SELECT state FROM ops WHERE op_id = ?').get(p.token.opId)
  assert(op?.state === 'persisted', JSON.stringify(op))
  const again = repairOrphans(m.db, m.dataDir, { nowMs: Date.now() })
  assert(again.repaired.length === 0, '重试不得重复补事件')
  pass += 1; console.log('- ✅ REC-1 orphan_pending 可修复且不重复')
} catch (e) { fail += 1; console.log('- ❌ REC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
