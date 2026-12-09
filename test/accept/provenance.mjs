#!/usr/bin/env node
/** P2-02：记忆门牌指向 arc，删月库后门牌找不到原话。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, getEvent, deleteArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prov-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0)
  const ev = appendArchive(m, { role: 'user', text: '她喜欢雨天', sessionId: 's1', nowMs: now })
  assert(ev.ok && ev.ref.startsWith('arc:'), JSON.stringify(ev))
  m.memory.remember({ text: '她喜欢雨天', quote: '喜欢雨天', sourceRef: ev.ref })
  const row = m.db.prepare('SELECT source_ref FROM memories LIMIT 1').get()
  assert(row?.source_ref === ev.ref, JSON.stringify(row))
  assert(getEvent(m, ev.ref)?.id === ev.id, '门牌可回原话')
  deleteArchiveDay(m, '2026-12', { confirm: 'DELETE' })
  assert(!getEvent(m, ev.ref), '删月库后门牌应找不到原话')
  pass += 1; console.log('- ✅ PROV-1 记忆门牌/删除失效')
} catch (e) { fail += 1; console.log('- ❌ PROV-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
