#!/usr/bin/env node
/** P2-04：归档/撤回同步删向量，覆盖率报告可见。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vecclean-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
const putVec = (id) => m.db.prepare("INSERT INTO memory_vectors(memory_id, dim, vec, model, created_at) VALUES(?,?,?,?,?)").run(id, 4, Buffer.alloc(16), 'test', new Date().toISOString())
const hasVec = (id) => Number(m.db.prepare('SELECT COUNT(*) AS c FROM memory_vectors WHERE memory_id = ?').get(id)?.c ?? 0)
try {
  const a = m.memory.remember({ text: '归档删向量', gist: 'a', sensitivity: 'normal' })
  const aid = a.data?.id ?? a.data?.data?.id
  putVec(aid)
  assert(hasVec(aid) === 1, 'seed vector')
  const ar = m.memory.forget({ id: aid, action: 'archive' })
  assert(ar.data?.ok !== false, JSON.stringify(ar))
  assert(hasVec(aid) === 0, '归档后向量应删')
  const b = m.memory.remember({ text: '撤回删向量', gist: 'b', sensitivity: 'normal' })
  const bid = b.data?.id ?? b.data?.data?.id
  putVec(bid)
  const w = m.memory.withdraw({ id: bid, reason: 'test' })
  assert(w.data?.ok === true, JSON.stringify(w))
  assert(hasVec(bid) === 0, '撤回后向量应删')
  const cov = m.store.vectorCoverage()
  assert(cov.total >= 2 && cov.withVectors === 0, JSON.stringify(cov))
  pass += 1; console.log('- ✅ VEC-CLEAN-1 归档/撤回同步删向量')
} catch (e) { fail += 1; console.log('- ❌ VEC-CLEAN-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
