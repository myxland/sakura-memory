#!/usr/bin/env node
/** §16.5-5：仅投影失败可降级；交付不确定不得冒充已送达。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt2-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const p = m.turn.end({ turnId: 't-proj', reply: '投影会失败的一条', failProjection: true })
  assert(p.ok && p.data.receipt.state === 'persisted' && p.data.receipt.projection === 'pending', JSON.stringify(p))
  const u = m.turn.end({ turnId: 't-unknown', reply: '交付不确定的一条', delivered: false })
  assert(u.ok && u.data.receipt.delivery === 'unknown_delivery', JSON.stringify(u))
  const d = m.turn.end({ turnId: 't-proj', reply: '重复收尾' })
  assert(d.ok && d.data.duplicate === true, JSON.stringify(d))
  pass += 1; console.log('- ✅ RECEIPT-2 投影降级/交付未知/重复收尾')
} catch (e) { fail += 1; console.log('- ❌ RECEIPT-2：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
