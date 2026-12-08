#!/usr/bin/env node
/** v70 贴吧回帖四道限制。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureReviewTable } from '../../lib/channels/review.js'
import { checkTiebaReply, setTiebaLimits, readTiebaLimits } from '../../lib/channels/tieba-limits.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  db.exec('CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)')
  ensureReviewTable(db)
  const now = Date.now()
  setTiebaLimits(db, { perRound: 1, perDay: 2, gapSec: 45, dedupeDays: 7 })
  const a = checkTiebaReply(db, { text: '第一次回复', nowMs: now })
  assert(a.ok, JSON.stringify(a))
  db.prepare("INSERT INTO channel_reviews(id,channel,conversation_id,text,source,status,created_at,sent_at) VALUES(?,?,?,?,?,?,?,?)").run('r1', 'tieba', 'p/1', '第一次回复', 'test', 'sent', new Date(now - 1000).toISOString(), new Date(now - 1000).toISOString())
  const b = checkTiebaReply(db, { text: '第二次回复', nowMs: now })
  assert(!b.ok && ['per_round', 'gap'].includes(b.reason), JSON.stringify(b))
  const c = checkTiebaReply(db, { text: '第一次回复', nowMs: now + 11 * 60_000 })
  assert(!c.ok && c.reason === 'duplicate', JSON.stringify(c))
  assert(readTiebaLimits(db).perDay === 2, 'limits')
  pass += 1; console.log('- ✅ TIEBA-LIMIT-1 四道限制')
} catch (e) { fail += 1; console.log('- ❌ TIEBA-LIMIT-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
