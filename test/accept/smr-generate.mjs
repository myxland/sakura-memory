#!/usr/bin/env node
/** MS-06 生成级 SMR（离线模板 responder）：选择 → 回复 → 判分 20 例。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'
import { SMR_CASES, runSMR, scoreSMR } from '../../lib/eval/smr.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-gen-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const owners = new Map()
  SMR_CASES.forEach((c, i) => {
    const pid = 'p' + i
    owners.set(c.id, pid)
    const r = upsertMentalState(m.db, { slotKey: c.slotKey, subjectId: pid, summary: c.summary, sourceRefs: ['arc:' + c.id], confidence: 0.8, nowMs: now + i })
    assert(r.ok, c.id + ' seed')
  })
  const result = runSMR({ select: (c) => selectMentalState({ db: m.db, query: c.query, scene: c.scene, personId: owners.get(c.id), nowMs: now }) })
  assert(result.total === 20, '20 例')
  for (const row of result.rows.filter((x) => !x.score.ok)) console.log('- ❌ ' + row.id + '：' + row.score.reasons.join(','))
  assert(result.pass === 20, `${result.pass}/20`)
  assert(scoreSMR({ reply: '我不知道。', expected: '喜欢乌龙茶' }).ok === false, 'negative')
  pass += 1; console.log('- ✅ MS-06 生成级 SMR（模板 responder）20/20')
} catch (e) { fail += 1; console.log('- ❌ MS-06：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
