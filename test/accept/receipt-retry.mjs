#!/usr/bin/env node
/** §16.5-5 完整：无回复/退出后重试，不得产生重复完成态。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt3-'))
let pass = 0; let fail = 0
let m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const noReply = m.turn.end({ turnId: 't-model', reply: '' })
  assert(noReply.ok && noReply.data.receipt.state === 'accepted', JSON.stringify(noReply))
  const pending = m.turn.end({ turnId: 't-exit', reply: '退出前一条', failProjection: true })
  assert(pending.ok && pending.data.receipt.projection === 'pending', JSON.stringify(pending))
  m.close?.()
  m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const retry = m.turn.end({ turnId: 't-exit', reply: '重试不应重复' })
  assert(retry.ok && retry.data.duplicate === true, JSON.stringify(retry))
  const n = Number(m.db.prepare('SELECT COUNT(*) AS c FROM ops WHERE op_id = ?').get('t-exit')?.c ?? 0)
  assert(n === 1, 'ops 不应重复：' + n)
  pass += 1; console.log('- ✅ RECEIPT-3 无回复/退出重试')
} catch (e) { fail += 1; console.log('- ❌ RECEIPT-3：' + e.message) } finally { try { m.close?.() } catch { /* ignore */ }; fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
