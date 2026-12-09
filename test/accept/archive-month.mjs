#!/usr/bin/env node
/** L0 月库：ULID、门牌、FTS、catalog。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendEvent, getEvent, queryEvents, listShardsFromDisk } from '../../lib/archive/month.js'
import { listShards, getShard } from '../../lib/archive/catalog.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arcm-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0)
  const a = appendEvent(m, { role: 'user', text: '今天下雨了', sessionId: 's1', nowMs: now })
  assert(a.ok && a.month === '2026-12' && a.ref.startsWith('arc:'), JSON.stringify(a))
  appendEvent(m, { role: 'assistant', text: '带伞了吗', sessionId: 's1', nowMs: now + 1000 })
  assert(listShardsFromDisk(m).includes('2026-12'), 'month file')
  const got = getEvent(m, a.ref)
  assert(got?.text === '今天下雨了' && got.ref === a.ref, JSON.stringify(got))
  const rows = queryEvents(m, { from: '2026-12-01', to: '2026-12-31', limit: 10 })
  assert(rows.length === 2, 'query ' + rows.length)
  const hit = queryEvents(m, { from: '2026-12-01', to: '2026-12-31', q: '下雨', limit: 10 })
  assert(hit.length === 1 && hit[0].text.includes('下雨'), 'fts ' + JSON.stringify(hit))
  assert(getShard(m, '2026-12')?.count === 2, JSON.stringify(listShards(m)))
  pass += 1; console.log('- ✅ L0-1 月库/门牌/FTS/catalog')
} catch (e) { fail += 1; console.log('- ❌ L0-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
