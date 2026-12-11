#!/usr/bin/env node
/** MS-04：选择器最多 2 状态 + 2 情节，场景优先、来源必填、可审计。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { upsertMentalState } from '../../lib/persona/mental-state.js'
import { selectMentalState, mentalStateBrief } from '../../lib/persona/mental-selector.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-sel-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.now()
  const add = (slotKey, summary, opts = {}) => upsertMentalState(m.db, { slotKey, subjectId: opts.subjectId ?? 'p1', summary, sourceRefs: opts.sourceRefs ?? ['arc:a1'], confidence: opts.confidence ?? 0.8, epistemic: opts.epistemic ?? 'observed', visibility: opts.visibility ?? 'owner', nowMs: now })
  assert(add('user.current_needs', '今天很累，需要先被接住').ok, 'need')
  assert(add('relationship.conflicts', '回帖的事还没修复', { sourceRefs: ['conflict:cf1'] }).ok, 'conflict')
  assert(add('character.identity', '小樱，说话短促', { subjectId: null, sourceRefs: ['card:card1'] }).ok, 'identity')
  assert(add('shared.open_loops', '上次没聊完的书', { sourceRefs: ['openloop:ol1'] }).ok, 'loop')
  m.db.prepare('INSERT INTO person_episodes(id,person_id,at,summary,event_refs,created_at,kind) VALUES(?,?,?,?,?,?,?)').run('ep1', 'p1', String(now), '一起看雨', JSON.stringify(['arc:a5']), String(now), 'shared')
  m.db.prepare('INSERT INTO person_episodes(id,person_id,at,summary,event_refs,created_at,kind) VALUES(?,?,?,?,?,?,?)').run('ep2', 'p1', String(now - 1000), '一起吃饭', JSON.stringify(['arc:a6']), String(now), 'shared')
  const comfort = selectMentalState({ db: m.db, query: '今天好累，想哭', scene: 'comfort', personId: 'p1', audience: 'owner', nowMs: now })
  assert(comfort.ok && comfort.states.length <= 2 && comfort.episodes.length <= 2, JSON.stringify(comfort))
  assert(comfort.states.some((x) => x.slotKey === 'user.current_needs'), JSON.stringify(comfort.states))
  assert(comfort.trace.evidenceRefs.length > 0, 'trace refs')
  const conflict = selectMentalState({ db: m.db, query: '还在生气', scene: 'conflict', personId: 'p1', nowMs: now })
  assert(conflict.states.some((x) => x.slotKey === 'relationship.conflicts'), JSON.stringify(conflict.states))
  const friend = selectMentalState({ db: m.db, query: '在吗', scene: 'private', personId: 'p1', audience: 'friend', nowMs: now })
  assert(!friend.states.some((x) => x.slotKey === 'character.identity'), 'owner-only 不应给 friend')
  assert(mentalStateBrief(comfort).includes('心智状态'), mentalStateBrief(comfort))
  pass += 1; console.log('- ✅ MS-04 选择器/预算/场景/来源')
} catch (e) { fail += 1; console.log('- ❌ MS-04：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
