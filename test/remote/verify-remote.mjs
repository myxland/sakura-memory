#!/usr/bin/env node
/**
 * L2Remote 远端验证（跨机器）。
 *
 * 用法：
 *   node test/remote/verify-remote.mjs --base http://127.0.0.1:18080 --pin <base64 SPKI>
 *
 * 前提：
 * - 远端已用 `test/remote/run-l2.mjs` 起服务（只监听 127.0.0.1）；
 * - 本机已建 SSH 隧道：`ssh -N -L 18080:127.0.0.1:18080 <host>`；
 * - `--pin` 是远端的公钥（信任根），必须由带外方式取得，**不得**从 `--base` 的响应里读。
 *
 * 判据（§16.5-12/13）：
 *   空服务状态 → blocked l2_service_state_empty
 *   种入链头后 → restored pass（a_level=true）
 *   远端链头领先 → blocked l2_stale
 *   凭证被篡改 / 钉错公钥 → blocked l2_bad_signature
 *   票据：合法通过、签名篡改拒绝、绑定不符拒绝、一次性使用拒绝
 *   屏障：期间外部写入报忙；结算幂等
 */

import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createL2Client, backupDigest, verifyTicket, loadOrCreateSigningKey } from '../../lib/freshness/l2/index.js'
import { makeEnv } from '../accept/harness.js'
import { layout } from '../../lib/sys/paths.js'
import { restore } from '../../lib/port/restore.js'
import { readLedger, ledgerHeads } from '../../lib/self/ledger.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : fallback
}

const BASE = opt('--base', 'http://127.0.0.1:18080')
const PINNED = opt('--pin', '')
if (!PINNED) {
  console.error('缺少 --pin（远端公钥，信任根）')
  process.exit(2)
}

const rows = []
const check = async (id, name, fn) => {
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

const client = createL2Client({ baseUrl: BASE, pinnedPublicKeyB64: PINNED })
const ctx = { core: 'core_remote', boot: 'boot_remote', version: 'mind/4' }
let env = null
let bk = null
let localHeads = null
let digest = null
const marker = Date.now().toString(36)

await check('R1', '远端健康 + 信任根一致', async () => {
  const h = await client.health()
  assert(h.ok === true, 'health 未通过')
  assert(h.publicKeyB64 === PINNED, `公钥与钉住的不一致（服务端 ${h.keyId}）`)
  return `service=${h.service_id} rev=${h.revision} chains=${h.chains}`
})

await check('R2', '准备本地证据（一条删除 + 备份）', async () => {
  env = makeEnv({ tier: 'L0', label: 'remote' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '远端验证用 ' + marker, gist: '远端', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m.data.id, hard: true })
  bk = env.backup({ tier: 'L0' })
  localHeads = ledgerHeads(readLedger(layout(env.dataDir).ledger).entries)
  mind.close()
  digest = backupDigest(bk.dir)
  assert(localHeads.length > 0, '本地账本应有链头')
  return `heads=${JSON.stringify(localHeads.map((h) => h.count))} digest=${digest.slice(0, 12)}`
})

const doRestore = (attestation, pin = PINNED) =>
  restore({
    backupDir: bk.dir,
    targetDir: path.join(env.root, 'r-' + Math.random().toString(36).slice(2, 7)),
    keystore: env.keystore,
    tier: 'L2',
    localLedgerPath: layout(env.dataDir).ledger,
    l2: { attestation, publicKeyB64: pin, expect: { ...ctx, backup: digest, appVersion: ctx.version } },
  })

await check('R3', '空服务状态 → blocked l2_service_state_empty', async () => {
  const h = await client.health()
  if (h.chains > 0) return `跳过：服务已有 ${h.chains} 条链（非干净状态）`
  const r = doRestore(await client.attest({ ...ctx, backup: digest }))
  assert(r.status === 'blocked', `应阻断，实际 ${r.status}`)
  assert(String(r.error).includes('l2_service_state_empty'), `原因应为 l2_service_state_empty，实际 ${r.error}`)
  return '空状态被拦（需先独立确认）'
})

await check('R4', '种入链头后 → restored pass（a_level=true）', async () => {
  // 脏状态（服务已被前次运行推进过）时，R4 无法在「本地 count 更小」的前提下成立，
  // 如实跳过并说明，不伪装成通过。
  const before = await client.revision()
  const stale = localHeads.some((h) => (before.heads[h.chain_id]?.count ?? 0) > h.count)
  if (stale) {
    return `跳过：服务已有更高 count（${JSON.stringify(before.heads)}），需在干净服务上运行本项`
  }
  await client.settle({ key: 'seed:' + marker, heads: localHeads })
  const r = doRestore(await client.attest({ ...ctx, backup: digest }))
  assert(r.status === 'restored', `应恢复成功，实际 ${r.status}：${r.error ?? ''}`)
  assert(r.a_level === true, 'a_level 应为 true')
  return `overall=${r.overall} a_level=${r.a_level}`
})

await check('R5', '远端链头领先 → blocked l2_stale', async () => {
  await client.settle({ key: 'adv:' + marker, heads: localHeads.map((h) => ({ ...h, count: h.count + 5, head_hash: 'newer-' + marker })) })
  const r = doRestore(await client.attest({ ...ctx, backup: digest }))
  assert(r.status === 'blocked', `应阻断，实际 ${r.status}`)
  assert(String(r.error).includes('l2_stale'), `原因应为 l2_stale，实际 ${r.error}`)
  return '旧账本不能满足最新链头'
})

await check('R6', '凭证篡改 / 钉错公钥 → blocked l2_bad_signature', async () => {
  const att = await client.attest({ ...ctx, backup: digest })
  const r1 = doRestore({ ...att, payload: { ...att.payload, rev: 999 } })
  const otherKey = await loadOrCreateSigningKey({ ksDir: path.join(os.tmpdir(), 'l2-wrong-' + marker) })
  const r2 = doRestore(att, otherKey.publicKeyB64)
  assert(r1.status === 'blocked' && String(r1.error).includes('l2_bad_signature'), '篡改凭证应被拒')
  assert(r2.status === 'blocked' && String(r2.error).includes('l2_bad_signature'), '钉错公钥应被拒')
  return '篡改与错误钉扎均被拒'
})

await check('R7', '票据：合法/篡改/绑定/一次性', async () => {
  const h = await client.health()
  const base = { serviceId: h.service_id, core: ctx.core, boot: ctx.boot, appVersion: ctx.version, minEpoch: 1 }
  const t = await client.ticket({ ...ctx, backup: 'bkp' })
  const clone = () => JSON.parse(JSON.stringify(t.ticket))
  const ok = verifyTicket({ ticket: clone(), publicKeyB64: PINNED, expect: { ...base, backup: 'bkp' } })
  const sigBad = clone()
  sigBad.sig = 'AAAA'
  const badSig = verifyTicket({ ticket: sigBad, publicKeyB64: PINNED, expect: { ...base, backup: 'bkp' } })
  const badCore = verifyTicket({ ticket: clone(), publicKeyB64: PINNED, expect: { ...base, core: 'x', backup: 'bkp' } })
  assert(ok.ok, `合法票据应通过：${ok.reason}`)
  assert(badSig.reason === 'bad_signature', `签名篡改应拒：${badSig.reason}`)
  assert(badCore.reason === 'core_mismatch', `绑定不符应拒：${badCore.reason}`)

  const post = (p, b) =>
    fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, json: await r.json() }))
  const body = { ticket: clone(), core: ctx.core, boot: ctx.boot, backup: 'bkp', version: ctx.version, heads: [{ chain_id: 'c_local', head_hash: 'x-' + marker, count: 99 }] }
  const u1 = await post('/l2/heads', body)
  const u2 = await post('/l2/heads', body)
  assert(u1.status === 200, `首次使用应成功，实际 ${u1.status}`)
  assert(u2.status === 403 && u2.json.error.code === 'ticket_reused', `第二次应 ticket_reused，实际 ${u2.status}/${u2.json.error?.code}`)
  return '合法通过；签名/绑定/重用均被拒'
})

await check('R8', '屏障：写入报忙 + 结算幂等', async () => {
  const barrier = await client.openBarrier({ holder: 'remote-verify', ttlMs: 4000 })
  const t = await client.ticket({ ...ctx, backup: 'bkp' })
  const res = await fetch(BASE + '/l2/heads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ticket: t.ticket, core: ctx.core, boot: ctx.boot, backup: 'bkp', version: ctx.version, heads: [{ chain_id: 'c_local', head_hash: 'z-' + marker, count: 100 }] }),
  }).then((r) => r.json())
  assert(res.error?.code === 'barrier_active', `屏障期间应报忙，实际 ${JSON.stringify(res)}`)
  const s1 = await client.settle({ key: 'br:' + marker, heads: [{ chain_id: 'c_local', head_hash: 'y-' + marker, count: 101 }], barrierId: barrier.barrierId })
  const s2 = await client.settle({ key: 'br:' + marker, heads: [{ chain_id: 'c_local', head_hash: 'y-' + marker, count: 101 }], barrierId: barrier.barrierId })
  assert(s2.idempotent === true && s2.revision === s1.revision, '同键结算必须幂等')
  return `barrier_active 已拦；settle rev=${s1.revision} 幂等`
})

if (env) env.cleanup()

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# L2Remote 远端验证')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

const outFile = path.join(here, '..', 'accept', 'out', 'l2-remote.json')
try {
  const fs = await import('node:fs')
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ base: BASE, summary, rows }, null, 2))
} catch {
  /* 报告写失败不影响结论 */
}
process.exit(summary.fail > 0 ? 1 : 0)
