#!/usr/bin/env node
/** v54 定时任务。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addScheduledTask, listScheduledTasks, dueScheduledTasks, completeScheduledTask } from '../../lib/self/task-scheduler.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ST-1 添加/到期/完成', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  try {
    const r = addScheduledTask(m.db, { title: '提醒她带伞', dueAt: Date.now() - 1000 })
    assert(r.ok, JSON.stringify(r))
    assert(dueScheduledTasks(m.db, { nowMs: Date.now() }).length === 1, 'due')
    assert(completeScheduledTask(m.db, { id: r.id }).ok, 'done')
    assert(listScheduledTasks(m.db, { status: 'open' }).length === 0, 'open')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
