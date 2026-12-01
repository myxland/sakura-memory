#!/usr/bin/env node
/** v50 记忆星图/承诺卡。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { buildMemoryGraph, promiseCards } from '../../lib/self/memory-graph.js'
import { makePromise } from '../../lib/self/promises.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MG-1 星图节点/边', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    m.memory.remember({ text: '她喜欢下雨天', origin: 'imported' })
    const g = buildMemoryGraph(m.db)
    assert(g.ok && g.nodes.length >= 1, JSON.stringify(g))
    const p = makePromise({ db: m.db, text: '周末给她带书' })
    assert(p.ok, JSON.stringify(p))
    const c = promiseCards(m.db)
    assert(c.items.some((x) => x.id === p.id), JSON.stringify(c))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
