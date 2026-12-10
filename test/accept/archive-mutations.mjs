#!/usr/bin/env node
/** P2-01：编辑/删除只追加事件 + 墓碑，不改原话。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, readArchiveDay } from '../../lib/archive/compat.js'
import { editArchiveEvent, deleteArchiveEvent, isTombstoned } from '../../lib/archive/mutations.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mut-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0)
  const a = appendArchive(m, { role: 'user', text: '原话', sessionId: 's1', nowMs: now })
  const e = editArchiveEvent(m, { targetRef: a.ref, text: '改后的话', sessionId: 's1', nowMs: now + 1000 })
  assert(e.ok && e.ref !== a.ref, JSON.stringify(e))
  const d = deleteArchiveEvent(m, { targetRef: a.ref, reason: 'test', nowMs: now + 2000 })
  assert(d.ok && isTombstoned(m, a.ref), JSON.stringify(d))
  const rows = readArchiveDay(m, '2026-12-09')
  assert(rows.length === 3, 'append-only ' + rows.length)
  assert(rows.some((x) => x.kind === 'edit' && x.text === '改后的话'), 'edit row')
  assert(rows.some((x) => x.kind === 'delete'), 'delete row')
  assert(rows.some((x) => x.id === a.id && x.text === '原话'), 'original remains')
  pass += 1; console.log('- ✅ MUT-1 编辑/删除只追加')
} catch (e) { fail += 1; console.log('- ❌ MUT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
