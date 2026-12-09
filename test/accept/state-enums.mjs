#!/usr/bin/env node
/** P0-2：已知状态域审计。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { auditStateValues, STATE_ENUMS } from '../../lib/db/state-enums.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'enum-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(Object.keys(STATE_ENUMS).length >= 10, 'domains')
  assert(auditStateValues(m.db).ok, 'empty db should pass')
  m.db.prepare("UPDATE memories SET lifecycle = 'bogus' WHERE 1=0").run()
  // 直接造一行非法值，验证审计能抓到
  m.memory.remember({ text: '测试状态审计' })
  m.db.prepare("UPDATE memories SET lifecycle = 'bogus'").run()
  const bad = auditStateValues(m.db)
  assert(!bad.ok && bad.unknown.some((x) => x.table === 'memories' && x.column === 'lifecycle'), JSON.stringify(bad))
  pass += 1; console.log('- ✅ ENUM-1 状态域审计')
} catch (e) { fail += 1; console.log('- ❌ ENUM-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
