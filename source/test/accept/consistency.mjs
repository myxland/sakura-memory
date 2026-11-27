#!/usr/bin/env node
/** P2-16 一致性检查：只读找矛盾。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { checkConsistency } from '../../lib/self/consistency.js'
import { resolvePerson } from '../../lib/self/persons.js'
import { addPreference } from '../../lib/self/preferences.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('CONS-1 空库无矛盾', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cons-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = checkConsistency(m.db)
    assert(r.ok && r.issues.length === 0, JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('CONS-2 同一条既喜欢又不喜欢被抓', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cons-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const p = resolvePerson(m.db, '李明', { create: true })
    addPreference(m.db, { personId: p.id, item: '旧书', polarity: 'like' })
    // 绕过唯一 current 更新，直接插一条 dislike 模拟脏数据
    m.db.prepare("INSERT INTO person_preferences(id, person_id, item, polarity, intensity, confidence, evidence_refs, status, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('pp_dirty', p.id, '旧书', 'dislike', 0.5, 0.5, '[]', 'current', new Date().toISOString(), new Date().toISOString())
    const r = checkConsistency(m.db)
    assert(!r.ok && r.issues.some((x) => x.code === 'preference_conflict'), JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
