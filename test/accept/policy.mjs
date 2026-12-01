#!/usr/bin/env node
/**
 * 双记录验收（PV 系列，D-050）。
 *
 * §13.6：创建/批准策略或参数版本，必须**同时**写 `policy_versions`（内容）与 `audit_logs`（流水）。
 * 判据：
 *   ① 从审计流水能取回对应的 policy_versions 行与内容哈希；
 *   ② 任一 policy_versions 至少有一条审计流水引用它；
 *   ③ 同内容重复提交必须命中同一 hash（幂等）。
 *
 * 用法：node test/accept/policy.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordPolicyVersion, latestPolicyVersion, versionOfAudit, hasAuditReference, contentHashOf } from '../../lib/sys/policy.js'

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

const T0 = Date.parse('2026-11-18T16:00:00+08:00')

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pv-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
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

const count = (db, table) => Number(db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c ?? 0)

await check('PV-1', '首次记录：两张表都写，且流水指回版本', async () => {
  const env = freshEnv('1')
  const vBefore = count(env.mind.db, 'policy_versions')
  const aBefore = count(env.mind.db, 'audit_logs')
  const r = recordPolicyVersion(env.mind.db, { key: 'params', value: { threshold: 0.3 }, reason: 'test', nowMs: T0 })
  eq(r.ok, true, '应成功')
  eq(count(env.mind.db, 'policy_versions'), vBefore + 1, 'policy_versions 应 +1')
  eq(count(env.mind.db, 'audit_logs'), aBefore + 1, 'audit_logs 应 +1')
  const { audit, version } = versionOfAudit(env.mind.db, r.auditId)
  assert(audit && version, '从审计应能取回版本行')
  eq(audit.policy_version_id, r.id, '流水应引用版本 id')
  eq(version.content_hash, r.contentHash, '内容哈希应一致')
  env.cleanup()
  return `版本 ${r.id} / 审计 ${r.auditId}`
})

await check('PV-2', '幂等：同内容再提交不建新版本，但仍留一条确认流水', async () => {
  const env = freshEnv('2')
  const first = recordPolicyVersion(env.mind.db, { key: 'params', value: { threshold: 0.3, w: [0.6, 0.2, 0.2] }, nowMs: T0 })
  const vCount = count(env.mind.db, 'policy_versions')
  const aCount = count(env.mind.db, 'audit_logs')
  const second = recordPolicyVersion(env.mind.db, { key: 'params', value: { w: [0.6, 0.2, 0.2], threshold: 0.3 }, nowMs: T0 + 1000 })
  eq(second.existing, true, '应命中已有版本')
  eq(second.id, first.id, '应是同一版本 id')
  eq(second.contentHash, first.contentHash, '内容哈希应相同（键顺序不影响）')
  eq(count(env.mind.db, 'policy_versions'), vCount, '不新建版本')
  eq(count(env.mind.db, 'audit_logs'), aCount + 1, '应多一条确认流水')
  env.cleanup()
  return '同内容 → 同一版本；流水 +1'
})

await check('PV-3', '内容变化 → 新版本', async () => {
  const env = freshEnv('3')
  const a = recordPolicyVersion(env.mind.db, { key: 'params', value: { threshold: 0.3 }, nowMs: T0 })
  const b = recordPolicyVersion(env.mind.db, { key: 'params', value: { threshold: 0.4 }, nowMs: T0 + 1000 })
  eq(b.existing, false, '内容变了应是新版本')
  assert(b.id !== a.id, 'id 应不同')
  assert(b.contentHash !== a.contentHash, 'hash 应不同')
  eq(count(env.mind.db, 'policy_versions'), 2, '应有两个版本')
  const latest = latestPolicyVersion(env.mind.db, 'params')
  eq(latest.id, b.id, '最新版本应是新的那个')
  env.cleanup()
  return '0.3 → 0.4 生成新版本'
})

await check('PV-4', '判据②：每个版本都至少有一条审计引用', async () => {
  const env = freshEnv('4')
  recordPolicyVersion(env.mind.db, { key: 'params', value: { x: 1 }, nowMs: T0 })
  recordPolicyVersion(env.mind.db, { key: 'params', value: { x: 2 }, nowMs: T0 + 1000 })
  const versions = env.mind.db.prepare('SELECT id FROM policy_versions').all()
  const missing = versions.filter((v) => !hasAuditReference(env.mind.db, v.id))
  eq(missing.length, 0, `不应有孤立版本：${missing.map((m) => m.id).join(',')}`)
  env.cleanup()
  return `${versions.length} 个版本都有审计引用`
})

await check('PV-5', '内容哈希对键顺序不敏感', async () => {
  const a = contentHashOf({ b: 2, a: 1 })
  const b = contentHashOf({ a: 1, b: 2 })
  eq(a, b, '键顺序不应影响哈希')
  assert(contentHashOf({ a: 1 }) !== contentHashOf({ a: 2 }), '内容不同哈希应不同')
  return a.slice(0, 12)
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 双记录验收（D-050）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
