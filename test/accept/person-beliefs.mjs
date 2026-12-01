#!/usr/bin/env node
/** P2-12 理论心智：她对某人的推测，带置信度与证据。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { setPersonBelief, listPersonBeliefs, personBeliefsBrief } from '../../lib/self/beliefs.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('BELIEF-1 写入/更新/只属该人', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'belief-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const a = resolvePerson(m.db, '李明', { create: true })
    const b = resolvePerson(m.db, '王芳', { create: true })
    assert(setPersonBelief(m.db, { personId: a.id, topic: '工作', belief: '他最近压力大', confidence: 0.7 }).ok, 'set')
    assert(setPersonBelief(m.db, { personId: a.id, topic: '工作', belief: '他其实想休息', confidence: 0.8 }).updated === true, 'update')
    const list = listPersonBeliefs(m.db, a.id)
    assert(list.length === 1 && list[0].belief === '他其实想休息', JSON.stringify(list))
    assert(listPersonBeliefs(m.db, b.id).length === 0, 'not b')
    const brief = personBeliefsBrief(m.db)
    assert(brief.includes('李明') && brief.includes('未确认'), brief)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
