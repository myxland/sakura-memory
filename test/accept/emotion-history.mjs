#!/usr/bin/env node
/** v70 情绪状态版本/回滚：只保留历史，不另建状态。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { emptyState, saveEmotion, loadEmotion, emotionHistory, rollbackEmotion } from '../../lib/persona/state.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const at = Date.now()
  const s1 = emptyState(at); s1.layers.primary.pleasure = 40
  saveEmotion(m.db, s1)
  const s2 = emptyState(at + 1000); s2.layers.primary.pleasure = -30
  saveEmotion(m.db, s2)
  const hist = emotionHistory(m.db)
  assert(hist.length >= 1, 'history empty')
  const r = rollbackEmotion(m.db, { at: hist[hist.length - 1].at })
  assert(r.ok, JSON.stringify(r))
  assert(loadEmotion(m.db).layers.primary.pleasure === 40, 'rollback value')
  pass += 1; console.log('- ✅ EMO-3 情绪状态历史/回滚')
} catch (e) { fail += 1; console.log('- ❌ EMO-3：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
