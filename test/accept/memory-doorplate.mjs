#!/usr/bin/env node
/** v70 原话门牌：remember 接受 sourceRef 并可回读。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { decField } from '../../lib/crypto/fields.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'door-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  m.memory.remember({ text: '她说喜欢雨天', quote: '喜欢雨天', sourceRef: 'turn:42', importance: 0.8 })
  const row = m.db.prepare('SELECT quote, source_ref FROM memories LIMIT 1').get()
  assert(row?.source_ref === 'turn:42', JSON.stringify(row))
  assert(decField(row.quote, m.kek) === '喜欢雨天', JSON.stringify(row))
  pass += 1; console.log('- ✅ DOOR-1 原话/门牌')
} catch (e) { fail += 1; console.log('- ❌ DOOR-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
