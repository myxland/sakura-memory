#!/usr/bin/env node
/** V35-12 图谱性能：500+ 节点只读构建。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildGraph, egoGraph } from '../../lib/world/graph.js'
import { ensurePreferenceTable } from '../../lib/self/preferences.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PERF-1 500+ 节点构建 < 1500ms', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensurePreferenceTable(m.db)
    const now = new Date().toISOString()
    const insP = m.db.prepare("INSERT INTO persons(id, name, profile_json, updated_at, role, aliases_json, first_seen, last_seen, status) VALUES(?,?,?,?,?,?,?,?,?)")
    const insPref = m.db.prepare("INSERT INTO person_preferences(id, person_id, item, polarity, intensity, confidence, evidence_refs, status, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    for (let i = 0; i < 200; i += 1) {
      const id = 'person_p' + i
      insP.run(id, '人物' + i, '{}', now, 'friend', '[]', now, now, 'active')
      for (let j = 0; j < 2; j += 1) insPref.run('pp_' + i + '_' + j, id, '兴趣' + i + '_' + j, 'like', 0.5 + (j % 3) * 0.1, 0.5, '[]', 'current', now, now)
    }
    const t0 = performance.now()
    const g = buildGraph(m.db, { cardId: 'card_perf', relations: [] })
    const ms = performance.now() - t0
    assert(g.nodes.length >= 400, 'nodes=' + g.nodes.length)
    assert(ms < 1500, 'too slow ' + ms.toFixed(0) + 'ms')
    const ego = egoGraph(g, { depth: 1 })
    assert(ego.nodes.length <= g.nodes.length, 'ego')
    console.log(`  （${g.nodes.length} 节点 / ${g.edges.length} 边 / ${ms.toFixed(0)}ms）`)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
