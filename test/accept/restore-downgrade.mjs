#!/usr/bin/env node
/** §16.5-19：L1 锚点不可用默认阻断；显式 allowDegrade 才降级并标 anchor_unverified。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { createBackup } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deg-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  m.memory.remember({ text: '降级恢复测试', gist: '降级' })
  const b = createBackup({ dataDir: m.dataDir, destRoot: path.join(root, 'b'), freshnessTier: 'L1' })
  assert(b.ok, JSON.stringify(b))
  const target = path.join(root, 'target')
  const blocked = restore({ backupDir: b.dir, targetDir: target, keystore: m.keystore, tier: 'L1', allowDegrade: false })
  assert(blocked.status === 'blocked' && /no-freshness-anchor|锚点|freshness/i.test(String(blocked.error ?? '')), JSON.stringify(blocked))
  const noConfirm = restore({ backupDir: b.dir, targetDir: target + 'x', keystore: m.keystore, tier: 'L1', allowDegrade: true })
  assert(noConfirm.status === 'blocked' && String(noConfirm.error).includes('degrade_confirmation_required'), JSON.stringify(noConfirm))
  const ok = restore({ backupDir: b.dir, targetDir: target + '2', keystore: m.keystore, tier: 'L1', allowDegrade: true, confirmDegrade: true })
  assert(ok.status === 'restored' && ok.anchor_unverified === true && ok.a_level === false, JSON.stringify(ok))
  assert(ok.warnings.some((w) => String(w).includes('降级')), JSON.stringify(ok.warnings))
  pass += 1; console.log('- ✅ DEGRADE-1 显式降级标记 anchor_unverified')
} catch (e) { fail += 1; console.log('- ❌ DEGRADE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
