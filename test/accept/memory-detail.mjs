#!/usr/bin/env node
/** v54 记忆详情/版本/时间线。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { editMemory } from '../../lib/sem/edit.js'
import { memoryDetail } from '../../lib/sem/versions.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MD-1 编辑前快照', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'md-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  try {
    const r = m.memory.remember({ text: '她喜欢在雨天读书', origin: 'imported', chapter: '第一章' })
    const id = r.data.id
    assert(editMemory(m.db, { id, gist: '她喜欢下雨天' }).ok, 'edit')
    const d = memoryDetail(m.db, id)
    assert(d.ok && d.versions.length === 1, JSON.stringify(d.versions))
    assert(d.versions[0].snapshot.gist !== d.memory.gist, 'old snapshot')
    assert(d.memory.gist === '她喜欢下雨天', 'new gist')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
