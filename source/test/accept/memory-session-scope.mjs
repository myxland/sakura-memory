#!/usr/bin/env node
/** v42 会话内/跨会话隔离。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SESS-1 会话记忆隔离', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sess-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    m.memory.remember({ text: '苹果在会话一', sessionId: 's1' })
    m.memory.remember({ text: '香蕉在会话二', sessionId: 's2' })
    m.memory.remember({ text: '梨是全局记忆' })
    const r1 = m.memory.recall({ query: '香蕉', sessionId: 's1' })
    const r2 = m.memory.recall({ query: '香蕉', sessionId: 's2' })
    assert(r1.data.hits.length === 0, JSON.stringify(r1.data?.hits))
    assert(r2.data.hits.length > 0, JSON.stringify(r2.data?.hits))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
