#!/usr/bin/env node
/** v39 记忆层门禁/committed/保护/显式遗忘。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { checkWriteGate } from '../../lib/memory/level-gate.js'
import { isProtected, protectionAudit } from '../../lib/memory/protection.js'
import { forgetMemory } from '../../lib/port/export.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('VG-1 按层复核', () => {
  assert(checkWriteGate({ level: 'contextual' }).ok, 'contextual')
  assert(!checkWriteGate({ level: 'knowledge' }).ok, 'knowledge')
  assert(checkWriteGate({ level: 'knowledge', reviews: ['reflect'] }).ok, 'reflect')
  assert(!checkWriteGate({ level: 'structural', reviews: ['reflect'] }).ok, 'structural')
  assert(checkWriteGate({ level: 'structural', reviews: ['reflect', 'verify'] }).ok, 'verify')
  assert(!checkWriteGate({ level: 'self', reviews: ['reflect', 'verify'] }).ok, 'self')
  assert(checkWriteGate({ level: 'self', reviews: ['reflect', 'verify', 'human'] }).ok, 'human')
})

await check('VG-2 未复核拒写 / committed / 保护 / 遗忘', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    let err = null
    try { m.memory.remember({ text: '知识层内容', gist: '知识', memoryLevel: 'knowledge' }) } catch (e) { err = e }
    assert(err && err.code === 'POLICY_DENIED' && String(err.message).includes('复核'), String(err))
    const r = m.memory.remember({ text: '知识层内容', gist: '知识', memoryLevel: 'knowledge', reviews: ['reflect'], importance: 0.8 })
    assert(r.ok && r.data.committed === true && r.data.state === 'committed', JSON.stringify(r.data))
    assert(isProtected(m.db, r.data.id), 'protected')
    assert(protectionAudit(m.db, { memoryId: r.data.id }).some((x) => x.action === 'protect'), 'audit protect')
    const no = forgetMemory(m.db, { id: r.data.id })
    assert(!no.ok && no.reason === 'protected', JSON.stringify(no))
    const yes = forgetMemory(m.db, { id: r.data.id, override: true, reason: 'test' })
    assert(yes.ok && yes.hard === false, JSON.stringify(yes))
    const row = m.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(r.data.id)
    assert(row.lifecycle === 'deleted', JSON.stringify(row))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

await check('VG-3 async 门槛', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = await m.memory.rememberAsync({ text: 'x', gist: 'x', memoryLevel: 'structural' }, { timeoutMs: 10 })
    assert(!r.ok && r.reason === 'REVIEW_REQUIRED', JSON.stringify(r))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
