#!/usr/bin/env node
/** P1-1 人物别名：精确匹配，不模糊。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, setPersonAliases } from '../../lib/self/persons.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ALIAS-1 真名与别名精确对上', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '张三', { create: true, role: 'friend' })
    assert(p.ok, 'create')
    const r = setPersonAliases(m.db, '张三', ['小张', '网名Z'])
    assert(r.ok && r.aliases.length === 2, JSON.stringify(r))
    const byAlias = resolvePerson(m.db, '小张', { create: false })
    assert(byAlias.ok && byAlias.id === p.id, JSON.stringify(byAlias))
    const typo = resolvePerson(m.db, '小 张', { create: false })
    assert(!typo.ok, '不做模糊匹配')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
