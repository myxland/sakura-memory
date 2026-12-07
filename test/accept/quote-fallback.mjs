#!/usr/bin/env node
/** v63 捕获 quote 不匹配时仍应落记忆。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qf-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const r = await m.memory.rememberAsync({ text: '她今天说喜欢草莓。', quote: '我最喜欢的水果是草莓', gist: '喜欢草莓', factKey: '喜欢.水果', value: '草莓', timeoutMs: 1000 })
  if (r.ok) { pass += 1; console.log('- ✅ QF-1 quote 不匹配不阻塞写入') } else { fail += 1; console.log('- ❌ QF-1：' + JSON.stringify(r)) }
} catch (e) { fail += 1; console.log('- ❌ QF-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
