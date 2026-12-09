#!/usr/bin/env node
/** §16.5-20/P0：密钥不可用时加密记忆隔离，不返回占位当可用。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keyiso-'))
const dataDir = path.join(root, 'd')
const ks = path.join(root, 'k')
let m = createMind({ dataDir, keystore: ks, tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const r = m.memory.remember({ text: '密钥不可用时的记忆', gist: '密钥', sensitivity: 'personal' })
  assert(r.ok, JSON.stringify(r))
  m.close?.()
  fs.rmSync(ks, { recursive: true, force: true })
  m = createMind({ dataDir, keystore: ks, tz: 'Asia/Hong_Kong', initKeys: false })
  assert(!m.kek, 'KEK 应不可用')
  const q = m.memory.recall({ query: '密钥不可用时的记忆' })
  assert(q.ok === false && String(q.error?.message ?? '').includes('no-integrity-key'), JSON.stringify(q))
  assert(!q.data, '不得返回占位命中')
  pass += 1; console.log('- ✅ KEYISO-1 密钥缺失隔离')
} catch (e) { fail += 1; console.log('- ❌ KEYISO-1：' + e.message) } finally { try { m.close?.() } catch { /* ignore */ }; fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
