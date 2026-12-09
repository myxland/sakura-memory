#!/usr/bin/env node
/** P-01：人格因果链能追到证据，缺证据单独计数。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { personaCausality } from '../../lib/persona/causality.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cause-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = new Date().toISOString()
  m.db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run('c1', '不想被催', 'rule', JSON.stringify(['e1', 'e2']), 2, 'active', now)
  m.db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run('c2', '没证据的疤', 'scar', '[]', 0, 'active', now)
  m.db.prepare("INSERT INTO trait_history(id, dim, from_value, to_value, reason, evidence, at) VALUES(?,?,?,?,?,?,?)").run('h1', 'warmth', 50, 52, '被谢', JSON.stringify(['e3']), now)
  const r = personaCausality(m.db)
  assert(r.ok && r.items.length === 3, JSON.stringify(r))
  const rule = r.items.find((x) => x.id === 'c1')
  assert(rule.evidence_count === 2 && rule.evidence.length === 2, JSON.stringify(rule))
  assert(r.coverage.missing === 1, JSON.stringify(r.coverage))
  pass += 1; console.log('- ✅ CAUSE-1 人格因果链/缺证据计数')
} catch (e) { fail += 1; console.log('- ❌ CAUSE-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
