#!/usr/bin/env node
/** v34 单线程注意力：一个活动、切换 checkpoint、队列。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getFocus, isBusy, beginActivity, endActivity, enqueueActivity, takeNextActivity, listCheckpoints, updateLatestCheckpoint } from '../../lib/self/activity-focus.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('FOCUS-1 一次只做一件 + 忙时拒绝', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.now()
    assert(beginActivity(m.db, { kind: 'chat', ref: 's1', note: '和主人聊天', nowMs: T0 }).ok, 'chat')
    const b = beginActivity(m.db, { kind: 'learn', ref: 'u1', note: '去看帖子', nowMs: T0 + 1000 })
    assert(!b.ok && b.busy, JSON.stringify(b))
    const forced = beginActivity(m.db, { kind: 'learn', ref: 'u1', note: '用户要求切', force: true, nowMs: T0 + 2000 })
    assert(forced.ok && forced.current.kind === 'learn', JSON.stringify(forced))
    const f = getFocus(m.db)
    assert(f.current.kind === 'learn', JSON.stringify(f))
    assert(listCheckpoints(m.db).some((x) => x.kind === 'chat'), 'checkpoint')
    endActivity(m.db, { note: '看完', nowMs: T0 + 3000 })
    assert(!isBusy(m.db, { nowMs: T0 + 4000 }), 'idle')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})
check('FOCUS-2 队列按序取', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    enqueueActivity(m.db, { kind: 'learn', ref: 'a' })
    enqueueActivity(m.db, { kind: 'outing', ref: 'b' })
    const n = takeNextActivity(m.db)
    assert(n.next?.kind === 'learn', JSON.stringify(n))
    assert(getFocus(m.db).queue.length === 1, 'left')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('FOCUS-3 切换后可回填自动摘要', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const T0 = Date.now()
    beginActivity(m.db, { kind: 'learn', ref: 'u1', note: '机械摘要', nowMs: T0 })
    beginActivity(m.db, { kind: 'chat', ref: 's1', note: '切换', force: true, nowMs: T0 + 1000 })
    const up = updateLatestCheckpoint(m.db, { kind: 'learn', note: '模型摘要：刚看了一半' })
    assert(up.ok, JSON.stringify(up))
    assert(listCheckpoints(m.db).some((x) => x.kind === 'learn' && x.note.includes('一半')), 'note')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
