#!/usr/bin/env node
/** v48 人格状态持久化。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordPersonaAnswer, personaPrior, personaAnchorText, summarizePersonaState } from '../../lib/persona/consistency-state.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PS-1 记录/读回/锚定', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(recordPersonaAnswer(m.db, { dim: 'K01', qid: 'P1', polarity: 'pos', score: 4, round: 'round1' }).ok, 'record')
    assert(recordPersonaAnswer(m.db, { dim: 'K01', qid: 'P1', polarity: 'neg', score: 2, round: 'round2' }).ok, 'record2')
    assert(personaPrior(m.db, { dim: 'K01', qid: 'P1' }).score === 2, 'prior')
    assert(personaAnchorText(m.db).includes('K01'), 'anchor')
    const s = summarizePersonaState(m.db)
    assert(s.ok && s.count === 2, JSON.stringify(s))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('PS-2 非法分拒绝', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  try { assert(recordPersonaAnswer(m.db, { score: 9 }).ok === false, 'bad') } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
