#!/usr/bin/env node
/** P-02：证据→候选→准入→小步漂移→复核。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setTraitAdmission } from '../../lib/persona/traits.js'
import { proposeTraitChange, commitTraitCandidate } from '../../lib/persona/trait-pipeline.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tpipe-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
const admission = {
  behavior: '被夸时先轻推回去', observation: '每轮用户明确夸奖计一次', unit: '次/轮',
  humanBaseline: { value: 0.42, ci: [0.38, 0.46] }, modelBaseline: { value: 0.51, ci: [0.47, 0.55] },
  mapping: 'z 分数映射到 0-100', driftBudget: { single: 3, monthly: 10 },
  rules: [{ name: 'r1', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't1' }, { name: 'r2', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't2' }, { name: 'r3', when: '被夸', input: 'text', logic: 'check', output: 'reply', conflict: 'none', test: 't3' }],
}
try {
  assert(setTraitAdmission(m.db, 'warmth', admission).ok, 'admission')
  const bad = proposeTraitChange(m.db, { dim: 'warmth', delta: 1, reason: '无证据', evidence: [] })
  assert(!bad.ok && bad.reason === 'no_evidence', JSON.stringify(bad))
  const p = proposeTraitChange(m.db, { dim: 'warmth', delta: 2, reason: '被真心感谢', evidence: ['e1', 'e2'] })
  assert(p.ok && p.candidate.status === 'pending', JSON.stringify(p))
  const before = Number(m.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value)
  const c = commitTraitCandidate(m.db, { id: p.id })
  assert(c.ok && c.to === before + 2, JSON.stringify(c))
  const again = commitTraitCandidate(m.db, { id: p.id })
  assert(!again.ok && String(again.reason).startsWith('already_'), JSON.stringify(again))
  pass += 1; console.log('- ✅ TPIPE-1 证据/候选/准入/漂移/复核')
} catch (e) { fail += 1; console.log('- ❌ TPIPE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
