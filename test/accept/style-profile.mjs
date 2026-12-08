#!/usr/bin/env node
/** v69 风格画像：聚合、慢更新、回滚、注入。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { analyzeStyle, styleBrief } from '../../lib/self/style-profile.js'
import { learnStyle, getStyleProfile, rollbackStyle, setStyleKnobs } from '../../lib/self/style-store.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'style-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const samples = ['我才不要呢。', '你管我嘛。', '诶——真的假的！', '好啦好啦。']
  const a = analyzeStyle(samples, { source: 'test' })
  if (!a.samples || !a.avgChars) throw new Error('analyze')
  const b1 = styleBrief(a)
  if (!b1.includes('说话习惯')) throw new Error('brief: ' + b1)
  const r = learnStyle(m, { texts: samples, source: 'test' })
  if (!r.ok) throw new Error(JSON.stringify(r))
  const p = getStyleProfile(m)
  if (!p || p.samples !== 4) throw new Error('stored: ' + JSON.stringify(p))
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '今天怎么样' })
  if (!String(inj.tail).includes('说话习惯')) throw new Error('inject: ' + String(inj.tail).slice(0, 100))
  const drift = learnStyle(m, { texts: ['这是一个非常非常长的句子，用来测试风格漂移保护，不应该直接覆盖原来的短句风格，因为差异太大了。', '这又是一个非常非常长的句子，用来测试风格漂移保护，不应该直接覆盖原来的短句风格，因为差异太大了。', '第三个非常非常长的句子，用来测试风格漂移保护，不应该直接覆盖原来的短句风格。'], source: 'test-long' })
  if (drift.ok || drift.reason !== 'style_drift') throw new Error('drift guard: ' + JSON.stringify(drift).slice(0, 200))
  const rb = rollbackStyle(m, p.version)
  if (!rb.ok) throw new Error('rollback')
  const k = setStyleKnobs(m, { talkative: 8, imageBias: 3 })
  if (!k.ok || k.profile.knobs.talkative !== 8) throw new Error('knobs')
  pass += 1; console.log('- ✅ STY-1 风格画像/注入/回滚')
} catch (e) { fail += 1; console.log('- ❌ STY-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
