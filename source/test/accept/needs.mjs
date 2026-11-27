#!/usr/bin/env node
/** T14 需求/动机。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { needsState, touchNeed, needsBrief } from '../../lib/self/needs.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('NEED-1 状态/触碰/摘要', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'need-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.now()
    const s = needsState(m.db, { nowMs: T0 })
    assert(Object.keys(s.needs).length === 5, JSON.stringify(s))
    assert(touchNeed(m.db, { need: 'belonging', delta: 0.2, nowMs: T0 }).ok, 'touch')
    assert(touchNeed(m.db, { need: 'rest', delta: -0.4, nowMs: T0 }).ok, 'rest')
    const brief = needsBrief(m.db, { nowMs: T0 })
    assert(brief.includes('休息') && brief.includes('缺'), brief)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
