#!/usr/bin/env node
/** v63 100 轮稳定性：turn 结束 + 记忆写入/召回。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const t0 = Date.now()
  for (let i = 0; i < 100; i += 1) {
    m.turn.end({ turnId: 'st-' + i, reply: '第' + i + '轮回复', delivered: true })
    m.memory.remember({ text: '第' + i + '轮记忆：她喜欢第' + i + '种花。', salience: 0.6, sensitivity: 'normal' })
  }
  const rec = m.memory.recall({ query: '第99轮记忆 花', k: 5 })
  const ok = rec.ok && (rec.data?.hits ?? []).length > 0
  const ms = Date.now() - t0
  if (!ok) throw new Error('recall failed: ' + JSON.stringify(rec).slice(0, 200))
  pass += 1; console.log(`- ✅ ST-100 100 轮完成：${ms}ms，命中 ${rec.data.hits.length}`)
} catch (e) { fail += 1; console.log('- ❌ ST-100：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
