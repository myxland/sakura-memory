#!/usr/bin/env node
/** T15 依恋：风格/沉默/修复。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { attachmentState, setAttachmentStyle, repairAttachment, attachmentBrief } from '../../lib/self/attachment.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ATTACH-1 焦虑/回避/修复', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'attach-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.parse('2026-11-27T10:00:00+08:00')
    assert(setAttachmentStyle(m.db, { style: 'anxious', lastContactAt: T0, nowMs: T0 }).ok, 'set')
    const miss = attachmentState(m.db, { nowMs: T0 + 30 * 3600000 })
    assert(miss.mood === 'miss', JSON.stringify(miss))
    const anx = attachmentState(m.db, { nowMs: T0 + 50 * 3600000 })
    assert(anx.mood === 'anxious', JSON.stringify(anx))
    assert(attachmentBrief(m.db, { nowMs: T0 + 50 * 3600000 }).includes('依恋'), 'brief')
    assert(repairAttachment(m.db, { nowMs: T0 + 51 * 3600000 }).ok, 'repair')
    assert(setAttachmentStyle(m.db, { style: 'avoidant', lastContactAt: T0, nowMs: T0 }).ok, 'avoidant')
    assert(attachmentState(m.db, { nowMs: T0 + 80 * 3600000 }).mood === 'withdraw', 'withdraw')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
