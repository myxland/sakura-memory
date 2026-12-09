#!/usr/bin/env node
/** P-10：旧信念 vs 新事实、规矩 vs 用户要求。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addBelief } from '../../lib/persona/beliefs.js'
import { findPersonaConflicts } from '../../lib/persona/conflict.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'conf-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  addBelief(m.db, { text: '我不喜欢被催', confidence: 0.8, evidence: 'e1' })
  m.db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run('r1', '别提考试', 'rule', '[]', 0, 'active', new Date().toISOString())
  const belief = findPersonaConflicts(m.db, { text: '我喜欢被催' })
  assert(belief.ok && belief.conflicts.some((x) => x.kind === 'belief'), JSON.stringify(belief))
  const boundary = findPersonaConflicts(m.db, { text: '考试很重要' })
  assert(boundary.ok && boundary.conflicts.some((x) => x.kind === 'boundary' && x.id === 'r1'), JSON.stringify(boundary))
  const none = findPersonaConflicts(m.db, { text: '今天吃什么' })
  assert(none.ok && none.conflicts.length === 0, JSON.stringify(none))
  pass += 1; console.log('- ✅ CONFLICT-1 旧信念/底线冲突识别')
} catch (e) { fail += 1; console.log('- ❌ CONFLICT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
