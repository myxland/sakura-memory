#!/usr/bin/env node
/** P0-4 偏好模型：喜欢/不喜欢/强度/证据。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { addPreference, listPreferences } from '../../lib/self/preferences.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PREF-1 喜欢/不喜欢与强度', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pref-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    assert(addPreference(m.db, { personId: p.id, item: '旧书', polarity: 'like', intensity: 0.8 }).ok, 'like')
    assert(addPreference(m.db, { personId: p.id, item: '吵闹', polarity: 'dislike', intensity: 0.7 }).ok, 'dislike')
    const list = listPreferences(m.db, p.id)
    assert(list.length === 2 && list[0].item === '旧书', JSON.stringify(list))
    assert(addPreference(m.db, { personId: p.id, item: '旧书', polarity: 'dislike', intensity: 0.9 }).updated === true, 'update')
    assert(listPreferences(m.db, p.id).find((x) => x.item === '旧书').polarity === 'dislike', 'updated polarity')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
