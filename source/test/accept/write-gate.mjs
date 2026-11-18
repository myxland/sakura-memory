#!/usr/bin/env node
/**
 * G-Write 写入闸验收（WG 系列，§12.1）。
 *
 * 验证：
 *   WG-1 正常写入通过，并记录幂等键
 *   WG-2 同内容重复写入 → 幂等，不新增条目
 *   WG-3 敏感写入无审批 → APPROVAL_REQUIRED，且不落库、留审计
 *   WG-4 敏感写入带审批 → 通过，cloud_policy=redact
 *   WG-5 fact_key 冲突 → MEMORY_CONFLICT，不产生第二条 current
 *   WG-6 导入来源（origin=imported）→ 通过且 review=quarantined、召回不可见
 *   WG-7 同幂等键不同内容 → VERSION_CONFLICT
 *
 * 用法：node test/accept/write-gate.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `wg-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    count: (sql, ...a) => Number(mind.db.prepare(sql).get(...a)?.c ?? 0),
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

await check('WG-1', '正常写入通过，并记录幂等键', async () => {
  const e = env('1')
  const r = e.mind.memory.remember({ text: '她喜欢草莓', gist: '草莓', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  assert(r.ok, '应写入成功')
  eq(e.count('SELECT COUNT(*) AS c FROM memories'), 1, '应一条')
  eq(e.count('SELECT COUNT(*) AS c FROM write_idempotency'), 1, '应记幂等键')
  e.cleanup()
  return '写入 1 条 + 幂等 1 条'
})

await check('WG-2', '同内容重复写入 → 幂等，不新增条目', async () => {
  const e = env('2')
  const a = e.mind.memory.remember({ text: '她喜欢草莓', gist: '草莓', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  const b = e.mind.memory.remember({ text: '她喜欢草莓', gist: '草莓', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  eq(a.data.id, b.data.id, '应返回同一条 id')
  eq(e.count('SELECT COUNT(*) AS c FROM memories'), 1, '不应新增')
  e.cleanup()
  return `同 id ${a.data.id}`
})

await check('WG-3', '敏感写入无审批 → APPROVAL_REQUIRED，不落库并留审计', async () => {
  const e = env('3')
  let threw = null
  try {
    e.mind.memory.remember({ text: '银行卡号 6222 1234 5678 9012', gist: '卡号', salience: 0.9, sensitivity: 'sensitive', nowMs: T0 })
  } catch (error) {
    threw = error
  }
  assert(threw, '应拒绝')
  assert(String(threw.code).includes('APPROVAL_REQUIRED'), `错误码：${threw.code}`)
  eq(e.count('SELECT COUNT(*) AS c FROM memories'), 0, '不应落库')
  assert(e.count("SELECT COUNT(*) AS c FROM audit_logs WHERE action='deny:memory.write'") >= 1, '应留审计')
  e.cleanup()
  return '拒绝 + 审计 + 零写入'
})

await check('WG-4', '敏感写入带审批 → 通过，cloud_policy=redact', async () => {
  const e = env('4')
  const r = e.mind.memory.remember({
    text: '银行卡号 6222 1234 5678 9012',
    gist: '卡号',
    salience: 0.9,
    sensitivity: 'sensitive',
    approved: true,
    nowMs: T0,
  })
  assert(r.ok, '带审批应通过')
  const row = e.mind.db.prepare('SELECT sensitivity, cloud_policy FROM memories WHERE id = ?').get(r.data.id)
  eq(row.sensitivity, 'sensitive', 'sensitivity')
  eq(row.cloud_policy, 'redact', 'cloud_policy')
  e.cleanup()
  return '通过，外发标记 redact'
})

await check('WG-5', 'fact_key 冲突 → MEMORY_CONFLICT，不产生第二条 current', async () => {
  const e = env('5')
  e.mind.memory.remember({ text: '她住在杭州', gist: '住址', salience: 0.9, sensitivity: 'normal', factKey: 'person.me.city', value: '杭州', nowMs: T0 })
  let threw = null
  try {
    e.mind.memory.remember({ text: '她住在上海', gist: '住址', salience: 0.9, sensitivity: 'normal', factKey: 'person.me.city', value: '上海', nowMs: T0 + 1000 })
  } catch (error) {
    threw = error
  }
  assert(threw, '应拒绝直接覆盖')
  assert(String(threw.code).includes('MEMORY_CONFLICT'), `错误码：${threw.code}`)
  eq(e.count("SELECT COUNT(*) AS c FROM memories WHERE fact_key='person.me.city' AND epistemic_axis='current'"), 1, '只应一条 current')
  e.cleanup()
  return '冲突被拒，仍只有一条 current'
})

await check('WG-6', '导入来源通过且隔离；召回不可见', async () => {
  const e = env('6')
  const r = e.mind.memory.remember({
    text: '听说她喜欢旧书',
    gist: '旧书',
    salience: 0.9,
    sensitivity: 'normal',
    origin: 'imported',
    review: 'quarantined',
    nowMs: T0,
  })
  assert(r.ok, '导入来源应通过')
  const rec = e.mind.memory.recall({ query: '旧书', k: 3, nowMs: T0 + 1000 })
  eq((rec.data?.hits ?? []).length, 0, '隔离候选不应被召回')
  e.cleanup()
  return '写入成功但召回为 0'
})

await check('WG-7', '同幂等键不同内容 → VERSION_CONFLICT', async () => {
  const e = env('7')
  e.mind.memory.remember({ text: '第一条', gist: 'a', salience: 0.9, sensitivity: 'normal', idempotencyKey: 'k1', nowMs: T0 })
  let threw = null
  try {
    e.mind.memory.remember({ text: '第二条', gist: 'b', salience: 0.9, sensitivity: 'normal', idempotencyKey: 'k1', nowMs: T0 })
  } catch (error) {
    threw = error
  }
  assert(threw, '应拒绝')
  assert(String(threw.code).includes('VERSION_CONFLICT'), `错误码：${threw.code}`)
  eq(e.count('SELECT COUNT(*) AS c FROM memories'), 1, '不应写入第二条')
  e.cleanup()
  return 'VERSION_CONFLICT'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# G-Write 写入闸验收（§12.1）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
