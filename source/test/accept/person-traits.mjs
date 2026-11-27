#!/usr/bin/env node
/** P1-6/7/8/10：相处特征与冲突。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { setPersonTrait, listPersonTraits, addConflict, repairConflict, listConflicts } from '../../lib/self/person-traits.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('TRAIT-1 场景反应/习惯/边界', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trait-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    assert(setPersonTrait(m.db, { personId: p.id, kind: 'reaction', key: '被夸', value: '先轻推再回应' }).ok, 'reaction')
    assert(setPersonTrait(m.db, { personId: p.id, kind: 'habit', key: '压力大', value: '整理书架' }).ok, 'habit')
    assert(setPersonTrait(m.db, { personId: p.id, kind: 'boundary', key: '收入', value: '不主动问' }).ok, 'boundary')
    const all = listPersonTraits(m.db, p.id)
    assert(all.length === 3 && all.some((x) => x.kind === 'boundary'), JSON.stringify(all))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('TRAIT-2 冲突记录与修复', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'conf-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    const c = addConflict(m.db, { personId: p.id, note: '忘记约定' })
    assert(c.ok, JSON.stringify(c))
    assert(listConflicts(m.db, p.id).some((x) => x.status === 'open'), 'open')
    assert(repairConflict(m.db, { id: c.id }).ok, 'repair')
    assert(listConflicts(m.db, p.id).find((x) => x.id === c.id).status === 'repaired', 'repaired')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
