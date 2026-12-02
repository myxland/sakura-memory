#!/usr/bin/env node
/** v54 多 profile 只读检查。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { listProfiles, profileSummary } from '../../lib/port/profiles.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PF-1 列出 profile', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'))
  try {
    fs.mkdirSync(path.join(home, '.dsh', 'profiles', 'desktop', 'node_modules'), { recursive: true })
    const s = profileSummary({ home })
    assert(s.total === 1 && s.linked === 0, JSON.stringify(s))
    assert(listProfiles({ home })[0].name === 'desktop', 'name')
  } finally { fs.rmSync(home, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
