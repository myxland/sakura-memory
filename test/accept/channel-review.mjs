#!/usr/bin/env node
/** v68 通用外发审核 + AI 标注。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureReviewTable, enqueueReview, listReviews, decideReview, getReview, withAiLabel, listChannelAudit } from '../../lib/channels/review.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
try {
  ensureReviewTable(db)
  const a = withAiLabel('你好')
  if (!a.includes('（AI）')) throw new Error('ai label missing: ' + a)
  if (withAiLabel(a) !== a) throw new Error('double label')
  const q = enqueueReview(db, { channel: 'qq', conversationId: 'private:1', text: '在吗', source: 'test' })
  if (!q.ok || !q.text.includes('（AI）')) throw new Error(JSON.stringify(q))
  const q2 = enqueueReview(db, { channel: 'qq', conversationId: 'private:1', text: '在吗', source: 'test' })
  if (!q2.duplicate) throw new Error('duplicate not detected')
  if (listReviews(db, { status: 'pending' }).length !== 1) throw new Error('pending missing')
  if (!decideReview(db, { id: q.id, status: 'approved' }).ok) throw new Error('approve failed')
  if (getReview(db, q.id).status !== 'approved') throw new Error('status')
  if (listChannelAudit(db).length < 2) throw new Error('audit missing')
  pass += 1; console.log('- ✅ REV-1 审核队列 + AI 标注')
} catch (e) { fail += 1; console.log('- ❌ REV-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
