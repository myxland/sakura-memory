#!/usr/bin/env node
/** v65 记忆门：问句/假设/引用/角色扮演过滤。 */
import { classifyUtterance } from '../../lib/self/memory-gate.js'
import fsx from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { captureAutoFacts } from '../../lib/index.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MG-1 问句不记', () => {
  assert(!classifyUtterance('你记得昨天吗？').capture, 'question')
  assert(!classifyUtterance('你吃了吗').capture, 'question2')
})
check('MG-2 假设/引用/角色扮演不记', () => {
  assert(!classifyUtterance('如果我有钱就买岛').capture, 'hypothetical')
  assert(!classifyUtterance('他说他喜欢草莓').capture, 'quote')
  assert(!classifyUtterance('我们玩角色扮演吧').capture, 'roleplay')
})
check('MG-3 临时/长期分层', () => {
  assert(classifyUtterance('我今天很累').durability === 'temporary', 'temporary')
  assert(classifyUtterance('我下周三要搬家').durability === 'scheduled', 'scheduled')
  assert(classifyUtterance('我从小住在友枝町').durability === 'durable', 'durable')
})
check('MG-4 普通陈述可候选', () => {
  assert(classifyUtterance('我妈最近住院了').capture, 'event candidate')
})


check('MG-5 事件候选进入隔离区', () => {
  const root = fsx.mkdtempSync(path.join(os.tmpdir(), 'mg-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const f = captureAutoFacts(m, '我妈最近住院了。')[0]
    assert(f && f.salience === 0.3, 'candidate=' + JSON.stringify(f))
    const r = m.memory.remember(f)
    assert(r.ok && r.data?.accepted === false, 'should quarantine')
    const q = m.db.prepare('SELECT COUNT(*) AS c FROM quarantine').get()
    assert(Number(q.c) === 1, 'quarantine=' + JSON.stringify(q))
  } finally { m.close?.(); fsx.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
