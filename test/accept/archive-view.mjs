#!/usr/bin/env node
/** L1 每日视图：从 L0 生成，带门牌。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive } from '../../lib/archive/compat.js'
import { buildDayView, writeDayView } from '../../lib/self/archive-view.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'view-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now(); const day = new Date(now).toISOString().slice(0, 10)
  appendArchive(m, { role: 'user', text: '别急，明天也行', sessionId: 's1', nowMs: now })
  appendArchive(m, { role: 'assistant', text: '好，那我明天再弄', sessionId: 's1', nowMs: now })
  const v = buildDayView(m, day)
  assert(v.rows === 2 && v.markdown.includes('别急，明天也行') && v.markdown.includes('session:s1'), 'view')
  const w = writeDayView(m, day)
  assert(fs.existsSync(w.file) && fs.readFileSync(w.file, 'utf8').includes('不是摘要'), 'write')
  pass += 1; console.log('- ✅ VIEW-1 L1 每日视图')
} catch (e) { fail += 1; console.log('- ❌ VIEW-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
