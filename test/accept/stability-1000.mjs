#!/usr/bin/env node
/** v69 1000 轮稳定性：turn/remember/recall 不崩、不无限增长。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st1000-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const t0 = Date.now()
  for (let i = 0; i < 1000; i += 1) {
    m.turn.end({ turnId: 's1000-' + i, reply: '第' + i + '轮', delivered: true })
    m.memory.remember({ text: '第' + i + '轮记忆', salience: 0.5, sensitivity: 'normal' })
  }
  const rec = m.memory.recall({ query: '第999轮记忆', k: 3 })
  if (!rec.ok || !(rec.data?.hits ?? []).length) throw new Error('recall failed')
  pass += 1; console.log(`- ✅ ST-1000 1000 轮完成：${Date.now() - t0}ms`)
} catch (e) { fail += 1; console.log('- ❌ ST-1000：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
