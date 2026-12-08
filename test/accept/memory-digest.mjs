#!/usr/bin/env node
/** v70 每日记忆摘要：按天缓存、稳定。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildMemoryDigest } from '../../lib/self/memory-digest.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'md-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  m.memory.remember({ text: '她喜欢在雨天听歌', importance: 0.9 })
  m.memory.remember({ text: '她怕打雷', importance: 0.8 })
  const a = buildMemoryDigest(m.db, { rebuild: true, kek: m.kek })
  assert(a.ok && a.text.includes('【今天记得】'), JSON.stringify(a))
  assert(a.text.includes('雨天') || a.text.includes('打雷'), a.text)
  const b = buildMemoryDigest(m.db, { kek: m.kek })
  assert(b.cached === true && b.text === a.text, 'cache stable')
  pass += 1; console.log('- ✅ DIGEST-1 每日记忆摘要')
} catch (e) { fail += 1; console.log('- ❌ DIGEST-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
