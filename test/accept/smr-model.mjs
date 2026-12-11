#!/usr/bin/env node
/** MS-06 真实模型 runner（异步接口）；CI 用 stub，不调用外部模型。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'
import { runSMRModel, buildSMRPrompt, buildSMRJudgePrompt } from '../../lib/eval/smr.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-model-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  upsertMentalState(m.db, { slotKey: 'user.preferences', subjectId: 'p0', summary: '喜欢乌龙茶', sourceRefs: ['arc:a1'], nowMs: now })
  upsertMentalState(m.db, { slotKey: 'user.current_needs', subjectId: 'p1', summary: '今天很累', sourceRefs: ['arc:a2'], nowMs: now })
  const result = await runSMRModel({
    limit: 1,
    select: (c) => selectMentalState({ db: m.db, query: c.query, scene: c.scene, personId: 'p0', nowMs: now }),
    generate: async ({ states, query }) => '你之前说过' + (states[0]?.summary ?? query),
    judge: async () => JSON.stringify({ score: 3, pass: true, reason: 'stub' }),
  })
  assert(result.total === 1 && result.pass === 1, JSON.stringify(result))
  const prompt = buildSMRPrompt({ query: '今天好累', scene: 'comfort', states: [{ summary: '今天很累', role: 'required' }], episodes: [] })
  assert(prompt.includes('今天很累') && prompt.includes('不要编造'), prompt.slice(0, 200))
  assert(buildSMRJudgePrompt({ row: { query: '今天好累', reply: '累就先歇会儿', states: [{ summary: '今天很累' }] } }).includes('累就先歇会儿'), 'judge prompt')
  pass += 1; console.log('- ✅ MS-06 异步 runner/prompt')
} catch (e) { fail += 1; console.log('- ❌ MS-06：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
