#!/usr/bin/env node
/** P-12：只收小而可核对的事，重大事件/无证据拒绝。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addLifeMoment, listLifeMoments } from '../../lib/persona/life-feel.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'life-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  assert(!addLifeMoment(m.db, { text: '今天买到草莓', evidence: [] }).ok, '无证据应拒')
  assert(!addLifeMoment(m.db, { text: '今天结婚了', evidence: ['e1'] }).ok, '重大事件应拒')
  const now = Date.now()
  const ok = addLifeMoment(m.db, { text: '傍晚买了草莓', evidence: ['e1'], nowMs: now })
  assert(ok.ok, JSON.stringify(ok))
  assert(!addLifeMoment(m.db, { text: '晚上又买了牛奶', evidence: ['e2'], nowMs: now + 1000 }).ok, '一天一条')
  const list = listLifeMoments(m.db)
  assert(list.length === 1 && list[0].text === '傍晚买了草莓', JSON.stringify(list))
  pass += 1; console.log('- ✅ LIFE-1 小事/证据/重大事件/日限')
} catch (e) { fail += 1; console.log('- ❌ LIFE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
