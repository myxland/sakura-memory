#!/usr/bin/env node
/** v50 实体/别名召回。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, setPersonAliases, linkMemory } from '../../lib/self/persons.js'
import { findEntityMentions, entityQuery } from '../../lib/sem/entity.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ENT-1 别名匹配', () => {
  const p = [{ id: 'p1', name: '小樱', aliases: ['樱', '小樱酱'] }]
  assert(findEntityMentions('今天小樱酱来了', p).length === 1, 'alias')
  assert(entityQuery('小樱酱', p).terms.includes('小樱'), 'canonical')
})

check('ENT-2 实体扩展到召回', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const rp = resolvePerson(m.db, '小樱')
    setPersonAliases(m.db, '小樱', ['小樱酱'])
    const mem = m.memory.remember({ text: '她喜欢在雨天读书', origin: 'imported' })
    linkMemory(m.db, rp.id, mem.data.id, 'about')
    const r = m.memory.recall({ query: '小樱酱', k: 5, entityExpansion: true, hybrid: true })
    assert(r.data.hits.some((x) => x.id === mem.data.id), JSON.stringify(r.data.hits))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
