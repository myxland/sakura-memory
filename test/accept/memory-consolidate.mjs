#!/usr/bin/env node
/** P0-3：同内容记忆合并，保留一条并写关联。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { consolidateMemories } from '../../lib/sem/consolidate.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-merge-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const a = m.memory.remember({ text: '她喜欢乌龙茶', gist: '喜欢乌龙茶', type: 'semantic', nowMs: now })
  const b = m.memory.remember({ text: '她爱喝乌龙茶', gist: '喜欢乌龙茶', type: 'semantic', nowMs: now + 1 })
  assert(a.ok && b.ok, JSON.stringify({ a, b }))
  // 两条 gist 相同、正文不同；用 KEK 解密后按 gist 合并

  const r = consolidateMemories(m.db, { nowMs: now + 2, kek: m.kek })
  assert(r.ok && r.merged >= 1, JSON.stringify(r))
  const rows = m.db.prepare('SELECT id,lifecycle,epistemic_axis FROM memories').all()
  const archived = rows.find((x) => x.lifecycle === 'archived')
  const active = rows.find((x) => x.lifecycle === 'active')
  assert(archived && archived.epistemic_axis === 'superseded', JSON.stringify(rows))
  assert(active && m.db.prepare('SELECT COUNT(*) c FROM memory_links WHERE parent_id = ?').get(active.id).c >= 1, 'link')
  pass += 1; console.log('- ✅ P0-3 记忆合并/关联')
} catch (e) { fail += 1; console.log('- ❌ P0-3：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
