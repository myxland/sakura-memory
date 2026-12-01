#!/usr/bin/env node
/** T09 地点：写入/更新/图谱。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { addPlace, listPlaces } from '../../lib/self/places.js'
import { buildGraph } from '../../lib/world/graph.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PLACE-1 写入/更新/图谱', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'place-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    assert(addPlace(m.db, { personId: p.id, name: '城南旧书店', intensity: 0.8 }).ok, 'add')
    assert(addPlace(m.db, { personId: p.id, name: '城南旧书店', intensity: 0.9 }).updated === true, 'update')
    const list = listPlaces(m.db, p.id)
    assert(list.length === 1 && Number(list[0].intensity) === 0.9, JSON.stringify(list))
    const g = buildGraph(m.db, { cardId: 'card_a' })
    assert(g.nodes.some((n) => n.type === 'place' && n.label === '城南旧书店'), 'place node')
    assert(g.edges.some((e) => e.type === 'frequents'), 'place edge')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
