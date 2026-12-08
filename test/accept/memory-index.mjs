#!/usr/bin/env node
/** v64 记忆索引注入。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { memoryIndexBrief } from '../../lib/self/memory-index.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  resolvePerson(m.db, '知世', { create: true, nowMs: Date.now() })
  const idx = memoryIndexBrief(m, { maxChars: 200 })
  if (!idx.includes('记忆索引') || !idx.includes('知世') || !idx.includes('mind_recall')) throw new Error(idx)
  m.contextConfig = { indexChars: 180, stateChars: 300, memoryK: 1 }
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '知世今天怎么样' })
  if (!inj.tail?.includes('记忆索引')) throw new Error('tail missing index: ' + String(inj.tail).slice(0, 200))
  pass += 1; console.log('- ✅ MI-1 记忆索引注入')
} catch (e) { fail += 1; console.log('- ❌ MI-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
