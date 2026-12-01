#!/usr/bin/env node
/** v42 证据防火墙。 */
import fs2 from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { evaluateEvidence, requireEvidence } from '../../lib/memory/evidence.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('EV-1 无证据拒绝', () => {
  assert(evaluateEvidence({ evidence: [] }).ok === false, 'empty')
  assert(requireEvidence({ requireEvidence: true, evidence: [] }).ok === false, 'required')
  assert(requireEvidence({ requireEvidence: false }).skipped === true, 'skipped')
})
check('EV-3 remember 拒绝无证据', () => {
  const root = fs2.mkdtempSync(path.join(os.tmpdir(), 'ev-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    let err = null
    try { m.memory.remember({ text: '无证据', requireEvidence: true }) } catch (e) { err = e }
    assert(err && err.code === 'POLICY_DENIED' && String(err.message).includes('证据'), String(err))
  } finally { m.close?.(); fs2.rmSync(root, { recursive: true, force: true }) }
})

check('EV-2 来源+引用才通过', () => {
  const r = evaluateEvidence({ evidence: [{ source: 'web', quote: '原文' }, { source: 'bogus', quote: 'x' }] })
  assert(r.ok && r.count === 1 && r.rejected === 1, JSON.stringify(r))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
