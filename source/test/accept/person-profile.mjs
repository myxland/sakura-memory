#!/usr/bin/env node
/** P0-1 人物档案分类：身份/家庭/朋友/边界。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, setPersonProfile, getPerson } from '../../lib/self/persons.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PROFILE-1 分类写入与合并', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    resolvePerson(m.db, '李明', { create: true })
    const a = setPersonProfile(m.db, '李明', { identity: { city: '杭州', job: '编辑' }, family: [{ name: '妈妈' }] })
    assert(a.ok && a.profile.identity.city === '杭州', JSON.stringify(a))
    const b = setPersonProfile(m.db, '李明', { boundaries: ['不谈收入'] })
    assert(b.ok && b.profile.identity.city === '杭州' && b.profile.boundaries.length === 1, JSON.stringify(b))
    const p = getPerson(m.db, '李明')
    const parsed = JSON.parse(p.profile_json)
    assert(parsed.identity.job === '编辑' && parsed.family.length === 1, JSON.stringify(parsed))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
