#!/usr/bin/env node
/** v57 卡关系同步到 persons。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { parseCard } from '../../lib/cards/card.js'
import { syncCardPersons } from '../../lib/cards/person-sync.js'
import { listPersons, getPerson, setPersonAliases } from '../../lib/self/persons.js'
import { buildInjection } from '../../lib/index.js'
import { setMeta } from '../../lib/db/db.js'
import { sampleCardMarkdown } from './fixtures/seed-cards.mjs'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PS-1 卡关系写入人物库', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  try {
    const card = parseCard(sampleCardMarkdown('小樱'))
    const r = syncCardPersons(m.db, { card, cardId: 'card_x' })
    assert(r.ok && r.linked >= 3, JSON.stringify(r))
    const names = listPersons(m.db).map((p) => p.name)
    assert(names.includes('知世') && names.includes('妈妈'), JSON.stringify(names))
    const z = listPersons(m.db).find((p) => p.name === '知世')
    const full = getPerson(m.db, z.id)
    assert((full.facts ?? []).some((f) => f.fact_key === '关系'), JSON.stringify(full.facts))
    assert(JSON.parse(full.profile_json || '{}').relation, full.profile_json)
    setPersonAliases(m.db, z.id, ['知世', '知世姐'])
    const inj = buildInjection(m, { identity: { name: '小樱' }, query: '知世姐今天来吗' })
    assert(inj.tail.includes('【关于知世】') && inj.tail.includes('关系：'), inj.tail)
    const resolved = buildInjection(m, { identity: { name: '小樱' }, query: '她今天来吗' })
    assert(resolved.tail.includes('【关于知世】'), resolved.tail)
    setMeta(m.db, 'last.person', '')
    const amb = buildInjection(m, { identity: { name: '小樱' }, query: '她今天来吗' })
    assert(amb.tail.includes('【指代】'), amb.tail)
    m.card = card
    const on = buildInjection(m, { identity: { name: '小樱' }, query: '现在几点了，你在干嘛' })
    assert(on.tail.includes('【资料】') && on.tail.includes('起床'), on.tail)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
