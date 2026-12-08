#!/usr/bin/env node
/** v70 风格演化：每日一次、单旋钮 ±1、暂停、漂移。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { learnStyle, getStyleProfile } from '../../lib/self/style-store.js'
import { evolveStyle, pauseStyleEvolution, resumeStyleEvolution, evolutionState, driftReport } from '../../lib/self/style-evolution.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  learnStyle(m, { texts: ['我才不要呢。', '你管我嘛。', '好啦好啦。'], source: 'test' })
  const before = getStyleProfile(m)
  const r = evolveStyle(m, { knob: 'talkative', step: 1, nowMs: Date.now() })
  assert(r.ok, JSON.stringify(r))
  assert(getStyleProfile(m).knobs.talkative === Number(before.knobs.talkative) + 1, 'knob +1')
  const again = evolveStyle(m, { knob: 'gentle', step: 1, nowMs: Date.now() })
  assert(!again.ok && again.reason === 'already_today', JSON.stringify(again))
  pauseStyleEvolution(m, 'test')
  const paused = evolveStyle(m, { knob: 'gentle', step: 1, nowMs: Date.now() + 2 * 86400_000 })
  assert(!paused.ok && paused.reason === 'paused', JSON.stringify(paused))
  resumeStyleEvolution(m)
  assert(evolutionState(m).canEvolve === false || evolutionState(m).paused === false, 'state')
  const d = driftReport(m)
  assert(d.ok && Number.isFinite(d.score), JSON.stringify(d))
  pass += 1; console.log('- ✅ EVO-1 风格演化/暂停/漂移')
} catch (e) { fail += 1; console.log('- ❌ EVO-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
