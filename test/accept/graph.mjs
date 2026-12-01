#!/usr/bin/env node
/** V35-1/2 统一图谱：节点/边/过滤/ego。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addEpisode } from '../../lib/self/persons.js'
import { addPreference } from '../../lib/self/preferences.js'
import { addValue } from '../../lib/self/values.js'
import { addConflict } from '../../lib/self/person-traits.js'
import { buildGraph, egoGraph } from '../../lib/world/graph.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('GRAPH-1 人物/兴趣/事件/价值/冲突连起来', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    addPreference(m.db, { personId: p.id, item: '旧书', polarity: 'like', intensity: 0.8 })
    addEpisode(m.db, { personId: p.id, summary: '一起逛旧书店' })
    addValue(m.db, { value: '诚实', weight: 0.9 })
    addConflict(m.db, { personId: p.id, note: '忘记约定' })
    const g = buildGraph(m.db, { cardId: 'card_a', relations: [{ subject_ref: p.id, label: '李明', kind: 'friend', strength: 0.7 }] })
    assert(g.nodes.some((n) => n.type === 'person' && n.label === '李明'), 'person node')
    assert(g.nodes.some((n) => n.type === 'interest' && n.label === '旧书'), 'interest')
    assert(g.nodes.some((n) => n.type === 'event'), 'event')
    assert(g.nodes.some((n) => n.type === 'value' && n.label === '诚实'), 'value')
    assert(g.edges.some((e) => e.type === 'like'), 'like edge')
    assert(g.edges.some((e) => e.type === 'conflict'), 'conflict edge')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('GRAPH-2 类型过滤 + ego depth', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    addPreference(m.db, { personId: p.id, item: '旧书' })
    const g = buildGraph(m.db, { cardId: 'card_a', relations: [{ subject_ref: p.id, label: '李明', kind: 'friend', strength: 0.7 }], types: ['person'] })
    assert(!g.nodes.some((n) => n.type === 'interest'), JSON.stringify(g.stats))
    const e1 = egoGraph(g, { depth: 1 })
    assert(e1.nodes.some((n) => n.type === 'card'), 'card kept')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
