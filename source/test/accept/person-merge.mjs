#!/usr/bin/env node
/** P1-2 人物合并：迁移事实/别名并留痕。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, setPersonAliases, mergePersons, addFact } from '../../lib/self/persons.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MERGE-1 合并后别名/事实指向目标', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const a = resolvePerson(m.db, '张三', { create: true })
    const b = resolvePerson(m.db, '小张', { create: true })
    assert(a.ok && b.ok && a.id !== b.id, 'two persons')
    setPersonAliases(m.db, '张三', ['网名Z'])
    addFact(m.db, { personId: a.id, factKey: 'likes', value: '旧书' })
    const r = mergePersons(m.db, '张三', '小张')
    assert(r.ok, JSON.stringify(r))
    const byAlias = resolvePerson(m.db, '网名Z', { create: false })
    assert(byAlias.ok && byAlias.id === b.id, JSON.stringify(byAlias))
    const f = m.db.prepare('SELECT person_id FROM person_facts WHERE fact_key = ?').get('likes')
    assert(f?.person_id === b.id, JSON.stringify(f))
    const from = m.db.prepare('SELECT status, profile_json FROM persons WHERE id = ?').get(a.id)
    assert(from?.status === 'merged', JSON.stringify(from))
    const log = m.db.prepare('SELECT COUNT(*) c FROM person_merges').get()
    assert(Number(log.c) === 1, JSON.stringify(log))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
