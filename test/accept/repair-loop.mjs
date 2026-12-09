#!/usr/bin/env node
/** P-06：具体行为、下一步、阶段日志、修复后不再提。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { startConflict, advanceRepair, repairBrief, repairState } from '../../lib/self/repair.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair2-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const s = startConflict(m.db, { note: '回帖的事', behavior: '答应回帖却忘了', next: '今晚先回三条', emotion: '委屈', withPerson: '阿明', nowMs: now })
  assert(s.ok && s.state.behavior === '答应回帖却忘了', JSON.stringify(s))
  advanceRepair(m.db, { stage: 'thaw', nowMs: now + 1 })
  advanceRepair(m.db, { stage: 'repair', behavior: '我答应回帖却忘了', next: '今晚先回三条', nowMs: now + 2 })
  const brief = repairBrief(m.db)
  assert(brief.includes('我答应回帖却忘了') && brief.includes('今晚先回三条'), brief)
  const st = repairState(m.db)
  assert(st.log.length >= 3 && st.stage === 'repair', JSON.stringify(st))
  advanceRepair(m.db, { stage: 'resolved', nowMs: now + 3 })
  assert(repairBrief(m.db) === '', '修复后不再提')
  pass += 1; console.log('- ✅ REPAIR-4 行为/下一步/记账')
} catch (e) { fail += 1; console.log('- ❌ REPAIR-4：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
