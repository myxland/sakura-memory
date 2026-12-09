#!/usr/bin/env node
/** L0 原话归档：按天追加、加密、可读回。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createMind } from '../../lib/api.js'
import { appendArchive, readArchiveDay, archiveStats, findArchive, listArchiveSessions, readArchiveSession } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  assert(appendArchive(m, { role: 'user', text: '今天下雨了', sessionId: 's1', nowMs: now }).ok, 'append user')
  assert(appendArchive(m, { role: 'assistant', text: '嗯，记得带伞', sessionId: 's1', nowMs: now }).ok, 'append assistant')
  const rows = readArchiveDay(m)
  assert(rows.length === 2, 'count ' + rows.length)
  assert(rows[0].text === '今天下雨了' && rows[1].role === 'assistant', JSON.stringify(rows))
  const file = path.join(m.dataDir, 'archive', rows[0].month + '.db')
  assert(fs.existsSync(file), '月库应存在')
  const rawDb = new DatabaseSync(file)
  const stored = rawDb.prepare('SELECT text FROM events ORDER BY at ASC LIMIT 1').get()
  rawDb.close()
  assert(stored?.text === '今天下雨了', '月库明文')
  assert(!String(stored?.text).includes('enc:v1:'), '不应字段加密')
  assert(archiveStats(m, { days: 1 })[0].count === 2, 'stats')
  assert(findArchive(m, { sourceRef: 'session:s1', days: 1 }).length === 2, 'find by source')
  assert(findArchive(m, { quote: '带伞', days: 1 }).length === 1, 'find by quote')
  assert(listArchiveSessions(m, { days: 1 })[0].count === 2, 'sessions')
  assert(readArchiveSession(m, 's1', { days: 1 }).length === 2, 'read session')
  pass += 1; console.log('- ✅ ARC-1 L0 原话归档')
} catch (e) { fail += 1; console.log('- ❌ ARC-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
