#!/usr/bin/env node
/** T21 时间相关行为：电量恢复/关系预算/主动间隔。 */
import { socialBatteryState, touchSocialBattery } from '../../lib/self/social-battery.js'
import { planRelationAuto } from '../../lib/cards/relation-auto.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('TIME-1 30 天关系预算用完不再加', () => {
  const now = Date.now()
  const rel = { subject_ref: 'p1', label: '小李', kind: 'friend', strength: 0.5 }
  const history = Array.from({ length: 10 }, (_, i) => ({ at: new Date(now - i * 86400000).toISOString(), subject_ref: 'p1', from: 0.4, to: 0.45 }))
  const r = planRelationAuto({ relations: [rel], counts: [{ person_id: 'p1', c: 100 }], history, nowMs: now })
  assert(r.proposals.length === 0, JSON.stringify(r.proposals))
})
check('TIME-2 电量随时间恢复', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'time-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.parse('2026-11-27T10:00:00+08:00')
    touchSocialBattery(m.db, { delta: -0.4, nowMs: T0 })
    const a = socialBatteryState(m.db, { nowMs: T0 }).value
    const b = socialBatteryState(m.db, { nowMs: T0 + 5 * 3600000 }).value
    assert(b > a, `${a} -> ${b}`)
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
