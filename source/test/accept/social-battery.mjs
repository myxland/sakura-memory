#!/usr/bin/env node
/** V35 社交电量：消耗/恢复/日志。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { socialBatteryState, touchSocialBattery } from '../../lib/self/social-battery.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SOCIAL-1 消耗/恢复/下限', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'social-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.parse('2026-11-27T10:00:00+08:00')
    const a = socialBatteryState(m.db, { nowMs: T0 })
    assert(a.value >= 0.8 && a.value <= 1, JSON.stringify(a))
    const b = touchSocialBattery(m.db, { delta: -0.2, nowMs: T0 + 1000 })
    assert(b.ok && b.value < a.value, JSON.stringify(b))
    const c = socialBatteryState(m.db, { nowMs: T0 + 3600000 })
    assert(c.value > b.value, JSON.stringify(c))
    const d = touchSocialBattery(m.db, { delta: -2, nowMs: T0 + 3600100 })
    assert(d.value === 0, JSON.stringify(d))
    assert(c.log.length >= 1, JSON.stringify(c.log))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
