#!/usr/bin/env node
/** T17 内心独白。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addMonologue, listMonologue, monologueBrief } from '../../lib/self/inner-monologue.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MONO-1 写/列/brief', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(addMonologue(m.db, { text: '其实有点想他', spoken: false }).ok, 'add')
    assert(addMonologue(m.db, { text: '这句说出口了', spoken: true }).ok, 'add2')
    assert(listMonologue(m.db).length === 2, 'list')
    const brief = monologueBrief(m.db)
    assert(brief.includes('其实有点想他') && brief.includes('不一定说出口'), brief)
    assert(!brief.includes('这句说出口了'), brief)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
