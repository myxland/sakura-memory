#!/usr/bin/env node
/** T08 人物承诺：按人记录/结算。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { makePromise, listPromises, settlePromise } from '../../lib/self/promises.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PROMISE-P-1 只列这个人的承诺', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-p-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const a = resolvePerson(m.db, '李明', { create: true })
    const b = resolvePerson(m.db, '王芳', { create: true })
    const r = makePromise({ db: m.db, dataDir: path.join(root, 'd'), text: '周六陪你看书', personId: a.id, nowMs: Date.now() })
    assert(r.ok, JSON.stringify(r))
    makePromise({ db: m.db, dataDir: path.join(root, 'd'), text: '给王芳带伞', personId: b.id, nowMs: Date.now() })
    const list = listPromises(m.db, { personId: a.id })
    assert(list.length === 1 && list[0].person_id === a.id, JSON.stringify(list))
    assert(settlePromise({ db: m.db, dataDir: path.join(root, 'd'), id: r.id, state: 'kept' }).ok, 'settle')
    const after = listPromises(m.db, { personId: a.id, state: 'kept' })
    assert(after.length === 1, JSON.stringify(after))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
