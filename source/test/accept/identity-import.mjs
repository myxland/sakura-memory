#!/usr/bin/env node
/**
 * 身份导入审批验收（II 系列，§11.4-B）。
 *
 * 验证：导入只写候选、不生效；批准只写选中项；拒绝零写入；摘要篡改拒收。
 *
 * 用法：node test/accept/identity-import.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { importIdentity, approveIdentityImport, rejectIdentityImport, getIdentityImport, listIdentityImports } from '../../lib/persona/identity.js'
import { canonicalHash } from '../../lib/util/hash.js'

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

function makeBundle(over = {}) {
  const b = {
    format: 'dsh-mind-identity',
    version: 1,
    created_at: new Date(T0).toISOString(),
    identity: { name: '旧名', form: '你' },
    constitution: { body: '她不能撒谎，也不能假装记得没发生的事。' },
    rules: [{ text: '先听完再回答' }, { text: '不说「作为一个AI」' }],
    scars: [{ text: '被当众拆穿过一次' }],
    traits: { injectable: { warmth: { value: 70, baselineHuman: 60 } } },
    persona_doc: { text: '# 她\n\n这是导入的人格文档。' },
    ...over,
  }
  b.digest = canonicalHash({ ...b, digest: undefined })
  return b
}

function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ii-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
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

await check('II-1', '导入只落候选：待审、can_assemble=false、零生效', async () => {
  const e = env('1')
  const before = {
    cons: e.db.prepare('SELECT COUNT(*) AS c FROM constitution').get().c,
    rules: e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind IN ('rule','scar')").get().c,
  }
  const r = importIdentity({ db: e.db, bundle: makeBundle(), nowMs: T0 })
  assert(r.ok, `导入应成功：${JSON.stringify(r)}`)
  eq(r.can_assemble, false, '候选不得装配')
  eq(r.status, 'pending', '状态')
  assert(r.candidates.length >= 4, '候选数')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM constitution').get().c, before.cons, '宪法不得被写')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind IN ('rule','scar')").get().c, before.rules, '规矩/疤不得被写')
  const rec = getIdentityImport(e.db, r.importId)
  eq(rec.status, 'pending', '库里状态')
  e.cleanup()
  return `${r.candidates.length} 个候选，零生效`
})

await check('II-2', '冲突检测：已有同文规矩会列进 conflicts', async () => {
  const e = env('2')
  e.db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run('c_existing', '先听完再回答', 'rule', '[]', 0, 'active', new Date(T0).toISOString())
  const r = importIdentity({ db: e.db, bundle: makeBundle(), nowMs: T0 + 1000 })
  assert(r.ok, '导入应成功')
  assert(r.conflicts.some((c) => c.kind === 'rule'), `应有规矩冲突：${JSON.stringify(r.conflicts)}`)
  e.cleanup()
  return `${r.conflicts.length} 个冲突`
})

await check('II-3', '批准子集：只写选中的候选', async () => {
  const e = env('3')
  const r = importIdentity({ db: e.db, bundle: makeBundle(), nowMs: T0 })
  const ruleIdx = r.candidates.findIndex((c) => c.kind === 'rule')
  const approve = approveIdentityImport({ db: e.db, id: r.importId, accept: [ruleIdx], nowMs: T0 + 1000 })
  assert(approve.ok, `批准应成功：${JSON.stringify(approve)}`)
  eq(approve.approved, 1, '只批准 1 项')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind='rule'").get().c, 1, '只写一条规矩')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind='scar'").get().c, 0, '疤不应被写')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM constitution').get().c, 0, '宪法未批准不写')
  eq(getIdentityImport(e.db, r.importId).status, 'approved', '状态')
  e.cleanup()
  return '只写选中的 1 项'
})

await check('II-4', '批准全部：宪法/规矩/疤/特质都生效，特质不可注入', async () => {
  const e = env('4')
  const r = importIdentity({ db: e.db, bundle: makeBundle(), nowMs: T0 })
  const approve = approveIdentityImport({ db: e.db, id: r.importId, nowMs: T0 + 1000 })
  assert(approve.ok, `批准应成功：${JSON.stringify(approve)}`)
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM constitution').get().c, 1, '宪法 1 版')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind='rule'").get().c, 2, '规矩 2 条')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind='scar'").get().c, 1, '疤 1 条')
  const trait = e.db.prepare("SELECT injection_enabled FROM traits WHERE dim='warmth'").get()
  eq(Number(trait.injection_enabled), 0, '导入特质默认不可注入')
  e.cleanup()
  return '全部生效；特质不可注入'
})

await check('II-5', '拒绝：零写入，状态 rejected', async () => {
  const e = env('5')
  const r = importIdentity({ db: e.db, bundle: makeBundle(), nowMs: T0 })
  const rej = rejectIdentityImport({ db: e.db, id: r.importId, nowMs: T0 + 1000 })
  assert(rej.ok, '拒绝应成功')
  eq(rej.status, 'rejected', '状态')
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM self_claims WHERE kind IN ('rule','scar')").get().c, 0, '零写入')
  eq(e.db.prepare('SELECT COUNT(*) AS c FROM constitution').get().c, 0, '零写入')
  e.cleanup()
  return 'rejected，零写入'
})

await check('II-6', '摘要被改动 → 拒收，不落库', async () => {
  const e = env('6')
  const b = makeBundle()
  b.rules[0].text = '被改过的规矩'
  const r = importIdentity({ db: e.db, bundle: b, nowMs: T0 })
  eq(r.ok, false, '应拒收')
  assert(String(r.error).includes('摘要'), `错误信息：${r.error}`)
  eq(listIdentityImports(e.db).length, 0, '不应落库')
  e.cleanup()
  return '摘要不符拒收'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 身份导入审批验收（§11.4-B）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
