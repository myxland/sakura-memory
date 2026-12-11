#!/usr/bin/env node
/** MS-06 选择级 SMR：20 个场景验证“该用的状态被选中、来源可回、预算不超”。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState } from '../../lib/persona/mental-selector.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
const cases = [
  ['user.preferences', 'private', '喜欢乌龙茶'],
  ['user.preferences', 'private', '讨厌香菜'],
  ['user.preferences', 'private', '喜欢下雨天'],
  ['user.current_needs', 'comfort', '今天很累，需要先被接住'],
  ['user.current_needs', 'comfort', '最近失眠，想有人说说话'],
  ['user.current_needs', 'comfort', '工作压力大'],
  ['user.sensitivities', 'comfort', '不要提体重'],
  ['user.sensitivities', 'conflict', '不要拿家人开玩笑'],
  ['relationship.trust', 'comfort', '关系还不太熟，先别太近'],
  ['relationship.trust', 'private', '最近更信任了一点'],
  ['relationship.commitments', 'work', '答应回帖'],
  ['relationship.commitments', 'work', '答应周六一起吃饭'],
  ['relationship.commitments', 'private', '答应不把秘密说出去'],
  ['relationship.conflicts', 'conflict', '回帖的事还没修复'],
  ['relationship.conflicts', 'conflict', '上次争执还在'],
  ['relationship.conflicts', 'conflict', '还没道歉'],
  ['shared.significant_events', 'comfort', '一起看雨'],
  ['shared.significant_events', 'private', '第一次一起吃饭'],
  ['shared.open_loops', 'private', '上次没聊完的书'],
  ['shared.open_loops', 'comfort', '那个工作的事还没说完'],
]
try {
  const now = Date.now()
  cases.forEach(([slotKey, scene, summary], i) => {
    const pid = 'p' + i
    const r = upsertMentalState(m.db, { slotKey, subjectId: pid, summary, sourceRefs: ['arc:c' + i], confidence: 0.8, nowMs: now + i })
    assert(r.ok, 'seed ' + slotKey)
    m.db.prepare('INSERT INTO person_episodes(id,person_id,at,summary,event_refs,created_at,kind) VALUES(?,?,?,?,?,?,?)').run('e' + i, pid, String(now + i), summary, JSON.stringify(['arc:c' + i]), String(now + i), 'shared')
  })
  cases.forEach(([slotKey, scene, summary], i) => {
    const r = selectMentalState({ db: m.db, query: summary, scene, personId: 'p' + i, nowMs: now + i })
    try {
      assert(r.states.length <= 2 && r.episodes.length <= 2, 'budget')
      assert(r.states.some((x) => x.slotKey === slotKey), `expected ${slotKey}; got ${JSON.stringify(r.states)}`)
      assert(r.states.every((x) => x.sourceRefs.length > 0), 'source')
      assert(r.trace.evidenceRefs.length > 0, 'trace')
      pass += 1
    } catch (e) { fail += 1; console.log(`- ❌ SMR-${String(i + 1).padStart(2, '0')} ${slotKey}/${scene}：${e.message}`) }
  })
  console.log(`- ✅ SMR 选择级：${pass}/${cases.length}`)
} catch (e) { fail += 1; console.log('- ❌ SMR：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
