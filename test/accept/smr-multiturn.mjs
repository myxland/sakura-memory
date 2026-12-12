#!/usr/bin/env node
/** 多轮 SMR：状态跨轮保留，最后一轮独立 judge；CI 用 stub。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'
import { runSMRMulti, MULTI_CASES } from '../../lib/eval/smr-multiturn.js'
import { buildSMRJudgePrompt } from '../../lib/eval/smr.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-multi-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  MULTI_CASES.forEach((c, i) => upsertMentalState(m.db, { slotKey: c.slotKey, subjectId: 'm' + i, summary: c.summary, sourceRefs: ['arc:' + c.id], confidence: 0.8, nowMs: now + i }))
  const historySizes = []
  const result = await runSMRMulti({
    limit: 5,
    select: ({ case: c, turn }) => selectMentalState({ db: m.db, query: turn.query, scene: turn.scene, personId: 'm' + MULTI_CASES.findIndex((x) => x.id === c.id), nowMs: now }),
    generate: async ({ states, history }) => { historySizes.push(history.length); return (history.length ? '嗯，我记得。' : '') + (states[0]?.summary ?? '') },
    judge: async () => ({ pass: true, score: 4, reason: 'stub' }),
  })
  assert(result.total === 5 && result.pass === 5, JSON.stringify(result))
  assert(result.rows.every((x) => x.turns.length === 2), '每例两轮')
  assert(historySizes.slice(0, 2).join(',') === '0,2', JSON.stringify(historySizes.slice(0, 2)))
  assert(buildSMRJudgePrompt({ row: { query: '今天想跟你说件事', history: [{ role: 'user', text: '今天有点累' }], states: [], reply: '嗯，你说' } }).includes('今天有点累'), 'judge history')
  pass += 1; console.log('- ✅ MS-14 多轮 SMR/上下文/独立 judge 接口')
} catch (e) { fail += 1; console.log('- ❌ MS-14：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
