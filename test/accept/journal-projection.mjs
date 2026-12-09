#!/usr/bin/env node
/** L3 日记投影：事件/选择/感受/refs。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordAction } from '../../lib/self/action-log.js'
import { generateJournal } from '../../lib/self/journal.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jrn-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  recordAction(m.db, { kind: 'style', target: 'card:1', note: '调了话痨+1', rollback: 'styleRollback', nowMs: Date.now() })
  m.memory.remember({ text: '她说喜欢雨天', quote: '喜欢雨天', sourceRef: 'session:s1' })
  const before = Number(m.db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
  const r = generateJournal(m.db, { nowMs: Date.now(), kek: m.kek, days: 1 })
  const after = Number(m.db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
  assert(before === after, '日记不得写回记忆：' + before + '→' + after)
  assert(r.ok && r.entry, JSON.stringify(r))
  assert(r.entry.text.includes('发生了什么') && r.entry.text.includes('我做了什么'), r.entry.text)
  assert(r.entry.refs.some((x) => x.startsWith('session:')), JSON.stringify(r.entry.refs))
  assert(r.entry.choices.length === 1, JSON.stringify(r.entry.choices))
  pass += 1; console.log('- ✅ JOURNAL-1 L3 日记投影')
} catch (e) { fail += 1; console.log('- ❌ JOURNAL-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
