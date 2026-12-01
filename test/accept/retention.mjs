#!/usr/bin/env node
/** V35-12 记忆保留策略：只计划，不删事实。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getRetentionPolicy, setRetentionPolicy, planRetention } from '../../lib/self/retention.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('RET-1 默认/更新/事实不候选', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const d = getRetentionPolicy(m.db)
    assert(d.coldAfterDays === 90 && d.neverDeleteFacts === true, JSON.stringify(d))
    const s = setRetentionPolicy(m.db, { coldAfterDays: 30, neverDeleteFacts: true })
    assert(s.policy.coldAfterDays === 30, JSON.stringify(s))
    const a = m.memory.remember({ text: '事实', gist: '事实', title: '事实', salience: 0.9, sensitivity: 'normal' })
    m.db.prepare("UPDATE memories SET fact_key = 'profile.city', importance = 0.1, created_at = ? WHERE id = ?").run(new Date(Date.now() - 100 * 86400000).toISOString(), a.data.id)
    const p = planRetention(m.db, { nowMs: Date.now() })
    assert(p.keep.some((x) => x.id === a.data.id && x.reason === 'fact'), JSON.stringify(p))
    assert(!p.cold.some((x) => x.id === a.data.id), 'fact not cold')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
