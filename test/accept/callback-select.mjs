#!/usr/bin/env node
/** P-07：一次只回扣一条，到期承诺优先。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addOpenLoop } from '../../lib/self/openloops.js'
import { makePromise } from '../../lib/self/promises.js'
import { selectCallback, callbackBrief } from '../../lib/persona/callback.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'callback-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  addOpenLoop(m.db, { topic: '上次没聊完的书', trigger: '回头聊', nowMs: now - 13 * 3600 * 1000 })
  const loop = selectCallback(m.db, { nowMs: now })
  assert(loop.item?.kind === 'open_loop', JSON.stringify(loop))
  makePromise({ db: m.db, dataDir: m.dataDir, text: '答应回帖', dueAt: now - 1000, nowMs: now })
  const due = selectCallback(m.db, { nowMs: now })
  assert(due.item?.kind === 'promise_due' && due.alternatives === 2, JSON.stringify(due))
  const brief = callbackBrief(m.db, { nowMs: now })
  assert(brief.includes('答应过、到期了') && brief.includes('答应回帖'), brief)
  pass += 1; console.log('- ✅ CALLBACK-1 单条回扣/承诺优先')
} catch (e) { fail += 1; console.log('- ❌ CALLBACK-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
