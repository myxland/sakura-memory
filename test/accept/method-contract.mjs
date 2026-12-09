#!/usr/bin/env node
/** P0-1 入口级核对：21 个 METHODS 是否真的挂在 createMind 上。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind, METHODS } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'methods-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const missing = []
try {
  for (const name of METHODS) {
    const [ns, fn] = String(name).split('.')
    const impl = fn ? mind?.[ns]?.[fn] : mind?.[ns]
    if (typeof impl !== 'function' && !(impl && typeof impl.check === 'function')) missing.push(name)
  }
  if (missing.length) throw new Error('缺少入口：' + missing.join(', '))
  pass += 1
  console.log(`- ✅ API-1 ${METHODS.length} 个方法入口存在`)

  const raw = []
  for (const name of METHODS) {
    const [ns, fn] = String(name).split('.')
    const impl = ns === 'health' ? mind.health.check : fn ? mind?.[ns]?.[fn] : mind?.[ns]
    try { await impl({}) } catch (e) {
      const code = String(e?.code ?? '')
      if (code === 'ERR_INVALID_ARG_TYPE' || code === 'ERR_INVALID_STATE') raw.push(name + ':' + code)
      if (e?.name && e.name !== 'MindError' && code === '') raw.push(name + ':' + e.name)
    }
  }
  if (raw.length) throw new Error('裸异常：' + raw.join(', '))
  pass += 1
  console.log('- ✅ API-2 空参数不抛裸异常')

  const a = await mind.memory.remember({ text: '幂等测试', idempotencyKey: 'method-contract-1' })
  const b = await mind.memory.remember({ text: '幂等测试', idempotencyKey: 'method-contract-1' })
  const idA = a?.data?.id ?? a?.data?.data?.id ?? a?.id
  const idB = b?.data?.id ?? b?.data?.data?.id ?? b?.id
  if (!a?.ok || !b?.ok || !idA || idA !== idB) throw new Error('memory.remember 幂等失败：' + JSON.stringify({ a, b }))
  pass += 1
  console.log('- ✅ API-3 memory.remember 幂等键')

  const ro = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong', readOnly: true, acquireLock: false })
  const writes = ['memory.remember', 'memory.import', 'memory.onboard', 'memory.correct', 'memory.forget', 'memory.restore', 'memory.withdraw', 'memory.reauthorize', 'memory.consolidate', 'memory.maintain', 'persona.refresh', 'presence.set', 'self.promise', 'self.settlePromise']
  const leaks = []
  for (const name of writes) {
    const [ns, fn] = name.split('.')
    try { await ro[ns][fn]({ text: 'x', id: 'x', state: 'kept' }) } catch (e) { if (e?.code !== 'POLICY_DENIED') leaks.push(name + ':' + (e?.code ?? e?.name)) }
  }
  ro.close?.()
  if (leaks.length) throw new Error('只读模式未拒绝：' + leaks.join(', '))
  pass += 1
  console.log('- ✅ API-4 只读模式拒绝写方法')
} catch (e) { fail += 1; console.log('- ❌ API-1：' + e.message) } finally { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
