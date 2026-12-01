#!/usr/bin/env node
/** T07 owner 兴趣在 ego 图里可达。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureOwner } from '../../lib/self/persons.js'
import { addPreference } from '../../lib/self/preferences.js'
import { buildGraph, egoGraph } from '../../lib/world/graph.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('EGO-OWNER-1 深度2 能到 owner 的兴趣', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ego-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const o = ensureOwner(m.db, { name: '你' })
    addPreference(m.db, { personId: o.id, item: '旧书', polarity: 'like', intensity: 0.9 })
    const g = buildGraph(m.db, { cardId: 'card_a' })
    const ego = egoGraph(g, { depth: 2 })
    assert(ego.nodes.some((n) => n.type === 'person' && n.id === o.id), 'owner in ego')
    assert(ego.nodes.some((n) => n.type === 'interest' && n.label === '旧书'), 'interest in ego')
    assert(ego.edges.some((e) => e.type === 'owner'), 'owner edge')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
