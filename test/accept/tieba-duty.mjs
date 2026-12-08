#!/usr/bin/env node
/** v70 贴吧日报：生成/落盘，不联网。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildTiebaReport, saveTiebaReport } from '../../lib/channels/tieba-duty.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const r = buildTiebaReport({ forum: '测试吧', threads: [{ title: '今天吃什么', replies: 12, views: 100 }, { title: '求助', replies: 3, views: 30 }], nowMs: Date.now() })
  assert(r.ok && r.text.includes('贴吧日报') && r.text.includes('今天吃什么'), r.text)
  const s = saveTiebaReport({ dir, date: r.date, text: r.text })
  assert(s.ok && fs.existsSync(s.file), JSON.stringify(s))
  pass += 1; console.log('- ✅ TIEBA-DUTY-1 日报生成/落盘')
} catch (e) { fail += 1; console.log('- ❌ TIEBA-DUTY-1：' + e.message) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
