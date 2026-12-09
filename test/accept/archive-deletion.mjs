#!/usr/bin/env node
/** §16.5-8/18：合法删除可渲染，物理删月库不冒充“损坏”。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, findArchive, deleteArchiveDay } from '../../lib/archive/compat.js'
import { deleteArchiveEvent, isTombstoned } from '../../lib/archive/mutations.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delacc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const a = appendArchive(m, { role: 'user', text: '要删的原话', nowMs: now })
  const d = deleteArchiveEvent(m, { targetRef: a.ref, reason: 'test', nowMs: now + 1 })
  assert(d.ok && isTombstoned(m, a.ref), JSON.stringify(d))
  const row = findArchive(m, { sourceRef: a.ref })[0]
  assert(row?.deleted === true, '删除标记应可渲染')
  deleteArchiveDay(m, '2026-12', { confirm: 'DELETE' })
  assert(findArchive(m, { sourceRef: a.ref }).length === 0, '删月库后不再冒充原话')
  pass += 1; console.log('- ✅ DEL-ACC-1 合法删除/物理删库')
} catch (e) { fail += 1; console.log('- ❌ DEL-ACC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
