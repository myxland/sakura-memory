#!/usr/bin/env node
/** 醒来自检只注入一次，不每轮重复。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setMeta } from '../../lib/db/db.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wakeinj-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  setMeta(m.db, 'wake.last', JSON.stringify({ text: '【醒来自检】\n结论：我还是我，可以开始' }))
  setMeta(m.db, 'wake.pending', '1')
  const one = buildInjection(m, { identity: { name: '她' }, query: '在吗' })
  assert(String(one.tail + one.state).includes('【醒来自检】'), '第一次应注入')
  const two = buildInjection(m, { identity: { name: '她' }, query: '在吗' })
  assert(!String(two.tail + two.state).includes('【醒来自检】'), '第二次不应重复')
  pass += 1; console.log('- ✅ WAKE-INJ-1 自检只注入一次')
} catch (e) { fail += 1; console.log('- ❌ WAKE-INJ-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
