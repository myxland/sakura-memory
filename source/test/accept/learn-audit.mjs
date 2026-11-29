#!/usr/bin/env node
/** v41 学习层审计/回滚：traits 快照、persona_audit、按 audit 回滚。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureLearnTables, nudgeTraitsForLearning, listPersonaAudit, rollbackToAudit, rollbackLearned, snapshotTraits, recordPersonaAudit, promoteStance, decayLearned } from '../../lib/learn/autonomous.js'
import { initTraits, getTraits } from '../../lib/persona/traits.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('LA-1 traits 快照 + nudge 审计', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'la-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensureLearnTables(m.db); initTraits(m.db)
    const beforeSnapshot = snapshotTraits(m.db)
    const r = nudgeTraitsForLearning(m.db, { delta: 0.1, reason: 'test', nowMs: Date.now() })
    assert(r.ok && r.applied.length > 0, JSON.stringify(r))
    const after = snapshotTraits(m.db)
    const audits = listPersonaAudit(m.db)
    const a = audits.find((x) => x.action === 'trait_nudge')
    assert(a, 'missing audit')
    const bj = JSON.parse(a.before_json); const aj = JSON.parse(a.after_json)
    assert(bj.traits && aj.traits, JSON.stringify({ bj: bj.traits, aj: aj.traits }))
    assert(Object.values(bj.traits).some((v, i) => v !== Object.values(aj.traits)[i]), 'traits unchanged')
    assert(beforeSnapshot && Object.keys(beforeSnapshot).length > 0, 'snapshot')
    const rb = rollbackToAudit(m.db, a.id, Date.now())
    assert(rb.ok && rb.traits > 0, JSON.stringify(rb))
    const restored = snapshotTraits(m.db)
    assert(Object.keys(restored).every((k) => restored[k] === beforeSnapshot[k]), JSON.stringify({ before: beforeSnapshot, restored }))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('LA-2 rollbackLearned audit 入口', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'la-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensureLearnTables(m.db); initTraits(m.db)
    recordPersonaAudit(m.db, { action: 'test', before: { interests: [], styles: [], stances: [], traits: snapshotTraits(m.db) }, after: { interests: [], styles: [], stances: [], traits: snapshotTraits(m.db) }, source: 't' })
    const id = listPersonaAudit(m.db)[0].id
    const r = rollbackLearned(m.db, { kind: 'audit', key: id, nowMs: Date.now() })
    assert(r.ok, JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('LA-3 stance 审计', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'la-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensureLearnTables(m.db); initTraits(m.db)
    const r = promoteStance(m.db, { topic: '自由', view: '重要', force: true, nowMs: Date.now() })
    assert(r.ok, JSON.stringify(r))
    assert(listPersonaAudit(m.db).some((x) => x.action === 'promote_stance'), 'audit')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('LA-4 decay 审计', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'la-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    ensureLearnTables(m.db); initTraits(m.db)
    const r = decayLearned(m.db, { nowMs: Date.now(), days: 30 })
    assert(r.ok, JSON.stringify(r))
    assert(listPersonaAudit(m.db).some((x) => x.action === 'decay'), 'audit')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
