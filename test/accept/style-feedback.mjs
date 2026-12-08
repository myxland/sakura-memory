#!/usr/bin/env node
/** v69 风格反馈 → 注入。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addStyleFeedback, feedbackBrief } from '../../lib/self/style-feedback.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  addStyleFeedback(m, { label: 'too_service' })
  addStyleFeedback(m, { label: 'too_long' })
  const fb = feedbackBrief(m)
  if (!fb.includes('别客服腔') || !fb.includes('短一点')) throw new Error(fb)
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '在吗' })
  if (!String(inj.tail).includes('最近的调整')) throw new Error('inject')
  pass += 1; console.log('- ✅ SF-1 风格反馈注入')
} catch (e) { fail += 1; console.log('- ❌ SF-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
