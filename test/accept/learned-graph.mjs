#!/usr/bin/env node
/** T10 学习兴趣进图谱。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureLearnTables } from '../../lib/learn/autonomous.js'
import { buildGraph } from '../../lib/world/graph.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('LEARN-GRAPH-1 兴趣节点与边', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lgraph-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensureLearnTables(m.db)
    const now = new Date().toISOString()
    m.db.prepare('INSERT INTO learned_interests(topic, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)').run('旧书', 0.8, '[]', now, now)
    const g = buildGraph(m.db, { cardId: 'card_a' })
    assert(g.nodes.some((n) => n.type === 'interest' && n.label === '旧书' && n.meta.learned === true), 'node')
    assert(g.edges.some((e) => e.type === 'learned_about'), 'edge')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
