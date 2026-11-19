#!/usr/bin/env node
/** 核心/边缘与漂移证据（CORE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getTraits, setCore } from '../../lib/persona/traits.js'
import { applyDrift, traitHistory } from '../../lib/persona/drift.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'core-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('CORE-1', '核心维度拒绝漂移，边缘可漂', async () => {
  const e = env()
  const r = setCore(e.db, 'warmth', true)
  assert(r.ok && r.core === true, '设为核心')
  const blocked = applyDrift(e.db, { dim: 'warmth', delta: 0.02, reason: '测试', nowMs: T0 })
  eq(blocked.code, 'POLICY_DENIED', '核心应拒绝')
  const ok = applyDrift(e.db, { dim: 'humor', delta: 0.02, reason: '测试', nowMs: T0 })
  assert(ok.ok, '边缘可漂：' + JSON.stringify(ok))
  e.cleanup()
  return '核心拒绝'
})

await check('CORE-2', '取消核心后可漂，且带证据', async () => {
  const e = env()
  setCore(e.db, 'warmth', true)
  setCore(e.db, 'warmth', false)
  const r = applyDrift(e.db, { dim: 'warmth', delta: 0.02, reason: '被夸', evidence: '今天她说谢谢', nowMs: T0 })
  assert(r.ok, '取消后应可漂')
  const h = traitHistory(e.db, { dim: 'warmth', limit: 5 })
  assert(h.length >= 1 && h[0].evidence === '今天她说谢谢', '历史带证据：' + JSON.stringify(h[0]))
  e.cleanup()
  return '证据留痕'
})

await check('CORE-3', 'getTraits 暴露 core', async () => {
  const e = env()
  setCore(e.db, 'rationality', true)
  const t = getTraits(e.db)
  eq(t.rationality.core, true, 'core=true')
  eq(t.warmth.core, false, '默认 false')
  e.cleanup()
  return 'core 标记'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 核心/边缘（CORE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
