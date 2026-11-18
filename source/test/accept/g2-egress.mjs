#!/usr/bin/env node
/**
 * G2 外发策略验收（G2 系列，§12.1）。
 *
 * 验证：命中行的真实 sensitivity/cloud_policy 决定外发；
 *       blocked 不得进入装配；redact 保守不注入；判定不可用默认拒绝。
 *
 * 用法：node test/accept/g2-egress.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { g2 } from '../../lib/safety/privacy.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

const T0 = Date.parse('2026-11-18T12:00:00+08:00')
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `g2-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    cleanup() {
      try {
        mind.close?.()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}
const ctxOf = (turn) => JSON.stringify(turn.data?.context ?? {})

await check('G2-1', 'allow：正常记忆进入装配', async () => {
  const e = env('1')
  e.mind.memory.remember({ text: '她喜欢在放学后绕远路去看樱花', gist: '绕远路看樱花', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  const turn = e.mind.turn.begin({ text: '樱花', nowMs: T0 + 1000 })
  eq(turn.data.egress.reasons[0].decision, 'allow', '决策应是 allow')
  assert(ctxOf(turn).includes('樱花'), '装配应含该记忆')
  e.cleanup()
  return 'allow → 注入'
})

await check('G2-2', 'deny：命中被排除，装配里不出现', async () => {
  const e = env('2')
  const r = e.mind.memory.remember({ text: '她喜欢在放学后绕远路去看樱花', gist: '绕远路看樱花', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  e.mind.db.prepare("UPDATE memories SET cloud_policy='deny' WHERE id=?").run(r.data.id)
  const turn = e.mind.turn.begin({ text: '樱花', nowMs: T0 + 1000 })
  eq(turn.data.egress.blocked[0], r.data.id, '应被 deny')
  assert(!ctxOf(turn).includes('樱花'), '装配里不得出现')
  e.cleanup()
  return 'deny → 排除'
})

await check('G2-3', 'redact：敏感内容不外发（保守不注入）', async () => {
  const e = env('3')
  const r = e.mind.memory.remember({
    text: '她的银行卡号是 6222 1234 5678 9012',
    gist: '银行卡号',
    salience: 0.9,
    sensitivity: 'sensitive',
    approved: true,
    nowMs: T0,
  })
  const turn = e.mind.turn.begin({ text: '银行卡号', nowMs: T0 + 1000 })
  assert(turn.data.egress.redacted.includes(r.data.id), '应被标 redact')
  const all = ctxOf(turn)
  assert(!all.includes('6222'), '装配里不得出现原文')
  assert(!all.includes('银行卡号'), '保守起见连摘要也不注入')
  e.cleanup()
  return 'redact → 不注入'
})

await check('G2-4', '每条命中都有决策记录', async () => {
  const e = env('4')
  e.mind.memory.remember({ text: '她喜欢樱花', gist: '樱花', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  const turn = e.mind.turn.begin({ text: '樱花', nowMs: T0 + 1000 })
  const reasons = turn.data.egress.reasons ?? []
  assert(reasons.length >= 1, '应有决策记录')
  assert(reasons.every((r) => r.id && r.decision), '每条都要有 id 与 decision')
  const hitIds = (turn.data.memory.hits ?? []).map((h) => h.id)
  assert(hitIds.every((id) => reasons.some((r) => r.id === id)), '命中项都应有决策')
  e.cleanup()
  return `${reasons.length} 条决策`
})

await check('G2-5', '判定不可用 → 默认拒绝（fail-closed）', async () => {
  const d = g2({ id: 'x', sensitivity: 'normal', cloud_policy: 'allow' }, { policyAvailable: false })
  eq(d.decision, 'deny', '应拒绝')
  eq(d.reason, 'policy_unavailable', '原因')
  return 'policy_unavailable → deny'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# G2 外发策略验收（§12.1）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
