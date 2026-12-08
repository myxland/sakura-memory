#!/usr/bin/env node
/** v70 抖音草稿：只入审核，不直接发。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureReviewTable, enqueueReview, getReview } from '../../lib/channels/review.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dy-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  ensureReviewTable(db)
  const r = enqueueReview(db, { channel: 'douyin', conversationId: 'video:1', text: '这条不错', source: 'douyin', meta: { videoId: '1' } })
  assert(r.ok, JSON.stringify(r))
  assert(getReview(db, r.id).status === 'pending', 'pending')
  assert(getReview(db, r.id).channel === 'douyin', 'channel')
  pass += 1; console.log('- ✅ DOUYIN-1 草稿入审核')
} catch (e) { fail += 1; console.log('- ❌ DOUYIN-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
