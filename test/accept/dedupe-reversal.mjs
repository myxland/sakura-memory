#!/usr/bin/env node
/** v65 去重/反转。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { captureAutoFacts } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ded-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  for (const f of captureAutoFacts(m, '我喜欢草莓。')) m.memory.remember(f)
  const first = m.db.prepare("SELECT id, fact_key FROM memories WHERE value = '草莓' AND lifecycle != 'deleted'").all()
  assert(first.length === 1 && first[0].fact_key === 'preference.like', JSON.stringify(first))
  for (const f of captureAutoFacts(m, '我不喜欢草莓。')) m.memory.remember(f)
  const like = m.db.prepare("SELECT epistemic_axis FROM memories WHERE fact_key = 'preference.like' AND value = '草莓'").get()
  const dislike = m.db.prepare("SELECT epistemic_axis FROM memories WHERE fact_key = 'preference.dislike' AND value = '草莓'").get()
  assert(like?.epistemic_axis === 'superseded', JSON.stringify(like))
  assert(dislike?.epistemic_axis === 'current', JSON.stringify(dislike))
  pass += 1; console.log('- ✅ DED-1 偏好反转')
} catch (e) { fail += 1; console.log('- ❌ DED-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
