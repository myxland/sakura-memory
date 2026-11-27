#!/usr/bin/env node
/** V35-6 记忆分层：当前想起/重要/记得但没说/热力。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { memoryLayers, markUnspoken } from '../../lib/self/memory-layers.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('LAYER-1 分层与未说标记', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'layer-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const a = m.memory.remember({ text: '她说喜欢旧书', gist: '喜欢旧书', title: '旧书', salience: 0.9, sensitivity: 'normal' })
    m.db.prepare('UPDATE memories SET importance = 0.9 WHERE id = ?').run(a.data.id)
    m.memory.remember({ text: '今天下雨', gist: '下雨', title: '天气', salience: 0.2, sensitivity: 'normal' })
    const layers = memoryLayers(m.db, { limit: 5 })
    assert(layers.current.length >= 2, JSON.stringify(layers.current))
    assert(layers.important.some((x) => x.gist === '喜欢旧书'), JSON.stringify(layers.important))
    const id = a.data?.id ?? a.id
    assert(id, JSON.stringify(a))
    assert(markUnspoken(m.db, { memoryId: id, note: '不想说出口' }).ok, 'mark')
    const after = memoryLayers(m.db, { limit: 5 })
    assert(after.unspoken.some((x) => x.memory_id === id), JSON.stringify(after.unspoken))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
