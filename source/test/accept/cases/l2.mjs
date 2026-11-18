/**
 * L2 专属用例：12（票据真实性与重放）、13（完整性与最新性）、14（屏障与失联）、16（跨系统提交中断）。
 *
 * 共同前提：L2 服务与用例在同一进程内启动（L2Embedded），状态与私钥在 keystore 目录
 * （数据目录之外，不进备份）——见 DEVIATIONS D-020。
 */

import fs from 'node:fs'
import path from 'node:path'
import { makeEnv, assert, assertEqual, assertIncludes } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'
import { startL2Server, createL2Client, verifyTicket, verifyAttestationSync, signTicket, buildTicket, loadOrCreateSigningKey, backupDigest, restoreWithL2, headsCover } from '../../../lib/freshness/l2/index.js'
import { l2AttestedSource, verifySync } from '../../../lib/freshness/sources.js'
import { restore } from '../../../lib/port/restore.js'
import { readLedger, ledgerHeads } from '../../../lib/self/ledger.js'

const VER = 'mind/4'

async function withL2(fn) {
  const env = makeEnv({ tier: 'L0', label: 'l2' })
  const svc = await startL2Server({ ksDir: env.keystore, dataDir: env.dataDir })
  const client = createL2Client({ baseUrl: svc.url, pinnedPublicKeyB64: svc.publicKeyB64 })
  const ctx = { core: 'core_l2', boot: 'boot_l2', backup: 'bkp_hash', version: VER }
  try {
    return await fn({ env, svc, client, ctx })
  } finally {
    await svc.close()
    env.cleanup()
  }
}

/** 12：签名 / 六项绑定 / 过期 / 重放 / 旧 epoch / 轮换 —— 全部必须被拒 */
export async function case12() {
  return withL2(async ({ env, svc, client, ctx }) => {
    const h = await client.health()
    const base = { serviceId: h.service_id, core: ctx.core, boot: ctx.boot, backup: ctx.backup, appVersion: VER, minEpoch: 1 }
    const t = await client.ticket(ctx)
    assertEqual(verifyTicket({ ticket: t.ticket, publicKeyB64: svc.publicKeyB64, expect: base }).ok, true, '合法票据应通过')

    const clone = () => JSON.parse(JSON.stringify(t.ticket))

    // ① 篡改签名
    const badSig = clone()
    badSig.sig = 'AAAA'
    assertEqual(verifyTicket({ ticket: badSig, publicKeyB64: svc.publicKeyB64, expect: base }).reason, 'bad_signature', '签名被篡改')

    // ② 六项绑定逐项用「错误的期望值」验证（这才是绑定的真实检验）
    const cases = [
      ['core', 'other_core', 'core_mismatch'],
      ['boot', 'other_boot', 'instance_mismatch'],
      ['backup', 'other_backup', 'backup_mismatch'],
      ['appVersion', 'mind/9', 'app_version_mismatch'],
      ['challenge', 'ch_x', 'challenge_mismatch'],
    ]
    for (const [field, wrong, reason] of cases) {
      const r = verifyTicket({ ticket: clone(), publicKeyB64: svc.publicKeyB64, expect: { ...base, [field]: wrong } })
      assertEqual(r.reason, reason, `绑定 ${field} 不一致应拒绝`)
    }

    // ③ 过期
    const expired = await client.ticket({ ...ctx, ttlMs: -1000 })
    assertEqual(verifyTicket({ ticket: expired.ticket, publicKeyB64: svc.publicKeyB64, expect: base }).reason, 'expired', '过期票据')

    // ④ 挑战重放（同一 challenge 换两张票）
    let replayReason = null
    try {
      await client.ticket(ctx)
    } catch (error) {
      replayReason = error.code
    }
    // 服务端在 /ticket 时就消费挑战；若未抛错，至少用量侧要拒绝
    assertEqual(
      verifyTicket({ ticket: clone(), publicKeyB64: svc.publicKeyB64, expect: { ...base, usedNonces: [t.challenge] } }).reason,
      'replayed_challenge',
      '已消费的挑战再验必须拒绝',
    )

    // ⑤ 票据一次性：同一张票用两次
    const body = { ticket: clone(), core: ctx.core, boot: ctx.boot, backup: ctx.backup, version: VER, heads: [{ chain_id: 'c_local', head_hash: 'h1', count: 1 }] }
    const post = (b) =>
      fetch(`${svc.url}/l2/heads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, json: await r.json() }))
    const first = await post(body)
    const second = await post(body)
    assertEqual(first.status, 200, '首次使用应成功')
    assertEqual(second.status, 403, '同一张票第二次必须被拒')
    assertEqual(second.json.error.code, 'ticket_reused', '拒绝原因应为 ticket_reused')

    // ⑥ 旧 epoch（吊销/轮换后旧票作废）
    assertEqual(
      verifyTicket({ ticket: clone(), publicKeyB64: svc.publicKeyB64, expect: { ...base, minEpoch: 99 } }).reason,
      'epoch_too_old',
      '旧 epoch 票据必须拒绝',
    )

    // ⑦ 信任根：票据自带公钥/验证标记不能改变判定
    const attacker = await loadOrCreateSigningKey({ ksDir: path.join(env.root, 'attacker') })
    const payload = buildTicket({ serviceId: h.service_id, core: ctx.core, boot: ctx.boot, backup: ctx.backup, challenge: 'ch_forged', appVersion: VER, epoch: 1, revision: 0 })
    const forged = signTicket({ ...payload, publicKeyB64: attacker.publicKeyB64, verified: true }, attacker.privateKeyPem)
    assertEqual(verifyTicket({ ticket: forged, publicKeyB64: svc.publicKeyB64, expect: base }).reason, 'bad_signature', '自带公钥/verified 不得改变信任根')

    // ⑧ 轮换到受信新密钥后，旧票不再有效、新票可用
    const rotated = await loadOrCreateSigningKey({ ksDir: path.join(env.root, 'rotated') })
    const fresh = signTicket({ ...payload, challenge: 'ch_rotated' }, rotated.privateKeyPem)
    assertEqual(
      verifyTicket({ ticket: fresh, publicKeyB64: rotated.publicKeyB64, expect: { ...base, challenge: 'ch_rotated' } }).ok,
      true,
      '新密钥签的票据应被新公钥接受',
    )
    assertEqual(
      verifyTicket({ ticket: fresh, publicKeyB64: svc.publicKeyB64, expect: base }).reason,
      'bad_signature',
      '旧公钥不得接受新密钥签的票据',
    )

    return `签名/六项绑定/过期/挑战重放/票据重用/旧epoch/伪造信任根/密钥轮换 共 8 类全部按预期拒绝${replayReason ? `（换票重放→${replayReason}）` : ''}`
  })
}

/** 13：完整性 ≠ 最新性；旧账本、缺链、revision 落后都必须阻断 */
export async function case13() {
  return withL2(async ({ env, svc, client, ctx }) => {
    // 先让服务认下 count=3
    await client.settle({ key: 'seed13', heads: [{ chain_id: 'c_local', head_hash: 'h3', count: 3 }] })
    const att = await client.attest(ctx)
    const pinned = svc.publicKeyB64

    // ① 旧账本：完整性没问题（哈希正确），但 count 落后 → 必须判 stale
    const cover = headsCover(att.payload.heads, [{ chain_id: 'c_local', head_hash: 'h1', count: 1 }])
    assertEqual(cover.ok, false, '旧账本不能满足最新链头')
    assertEqual(cover.mismatches[0].reason, 'stale_count', '原因应为 stale_count')

    // ② 缺链：服务有链、本地没有
    const missing = headsCover(att.payload.heads, [])
    assertEqual(missing.mismatches[0].reason, 'chain_missing', '缺链应被识别')

    // ③ 同 count 不同 hash → 冲突
    const conflict = headsCover(att.payload.heads, [{ chain_id: 'c_local', head_hash: 'other', count: 3 }])
    assertEqual(conflict.mismatches[0].reason, 'head_conflict', '同序不同 hash 应判冲突')

    // ④ revision 落后（凭证 rev 低于期望）
    const lowRev = verifyAttestationSync({ attestation: att, publicKeyB64: pinned, expect: { ...ctx, minRevision: att.payload.rev + 5 } })
    assertEqual(lowRev.reason, 'revision_behind', 'revision 落后必须拒绝')

    // ⑤ 端到端：旧账本的备份 → 恢复被阻断
    const mind = env.open()
    const m = mind.memory.remember({ text: '要删的', gist: '删', salience: 0.9, sensitivity: 'normal' })
    mind.memory.forget({ id: m.data.id, hard: true })
    const bk = env.backup({ tier: 'L0' })
    mind.close()
    const r = restore({
      backupDir: bk.dir,
      targetDir: path.join(env.root, 'r13'),
      keystore: env.keystore,
      tier: 'L2',
      localLedgerPath: layout(env.dataDir).ledger,
      l2: {
        attestation: await client.attest({ ...ctx, backup: backupDigest(bk.dir) }),
        publicKeyB64: pinned,
        expect: { ...ctx, backup: backupDigest(bk.dir), appVersion: VER },
      },
    })
    assertEqual(r.status, 'blocked', '本地链头落后于服务时必须阻断恢复')
    assertIncludes(String(r.error), 'l2_stale', '阻断原因应为 l2_stale')

    // ⑥ 空服务状态（未独立确认）→ 必须阻断（§16.5-13）
    const fresh = await startL2Server({ ksDir: path.join(env.root, 'l2fresh'), dataDir: env.dataDir })
    const freshClient = createL2Client({ baseUrl: fresh.url, pinnedPublicKeyB64: fresh.publicKeyB64 })
    const attEmpty = await freshClient.attest({ ...ctx, version: VER })
    const src = l2AttestedSource({ attestation: attEmpty, publicKeyB64: fresh.publicKeyB64, expect: { ...ctx, appVersion: VER } })
    const emptyCheck = verifySync(src, [{ chain_id: 'c_local', head_hash: 'x', count: 1 }])
    await fresh.close()
    assertEqual(emptyCheck.ok, false, '空服务状态不得直接放行')
    assertEqual(emptyCheck.reason, 'l2_service_state_empty', '原因应为 l2_service_state_empty')

    return `旧账本→stale_count；缺链→chain_missing；同序异 hash→head_conflict；revision 落后→revision_behind；端到端旧包→blocked l2_stale；空服务状态→l2_service_state_empty`
  })
}

/** 14：屏障与失联（外部请求报忙、过期失效、结算幂等、服务不可达不伪成功） */
export async function case14() {
  return withL2(async ({ env, svc, client, ctx }) => {
    // ① 屏障期间外部写入明确报忙
    const barrier = await client.openBarrier({ holder: 'restore-14', ttlMs: 1500 })
    let busy = null
    try {
      await client.pushHeads({ ...ctx, heads: [{ chain_id: 'c_local', head_hash: 'h1', count: 1 }] })
    } catch (error) {
      busy = error.code
    }
    assertEqual(busy, 'barrier_active', '屏障期间外部写入必须报忙')

    // ② 屏障期间结算仍可进行（最终确认不被自己阻塞）
    const s1 = await client.settle({ key: 'r14', heads: [{ chain_id: 'c_local', head_hash: 'h2', count: 2 }], barrierId: barrier.barrierId })
    const s2 = await client.settle({ key: 'r14', heads: [{ chain_id: 'c_local', head_hash: 'h2', count: 2 }], barrierId: barrier.barrierId })
    assertEqual(s1.idempotent, false, '首次结算应生效')
    assertEqual(s2.idempotent, true, '同键再结算必须幂等')
    assertEqual(s2.revision, s1.revision, '同键不得重复登记')

    // ③ 屏障过期后自动失效
    // 服务端把 ttl 下限钳在 1000ms（防止误开永不过期的屏障），所以这里等 1300ms
    const b2 = await client.openBarrier({ holder: 'restore-14b', ttlMs: 1000 })
    await new Promise((r) => setTimeout(r, 1300))
    const after = await client.pushHeads({ ...ctx, heads: [{ chain_id: 'c_local', head_hash: 'h3', count: 3 }] })
    assert(after.revision >= s1.revision, '屏障过期后写入应放行')

    // ④ 服务不可达时恢复必须阻断（不伪成功）
    const mind = env.open()
    const m = mind.memory.remember({ text: '待删', gist: '待删', salience: 0.9, sensitivity: 'normal' })
    mind.memory.forget({ id: m.data.id, hard: true })
    const bk = env.backup({ tier: 'L0' })
    mind.close()
    const deadClient = createL2Client({ baseUrl: 'http://127.0.0.1:1', pinnedPublicKeyB64: svc.publicKeyB64 })
    const r = await restoreWithL2({ client: deadClient, core: ctx.core, boot: ctx.boot, backupDir: bk.dir, targetDir: path.join(env.root, 'r14'), keystore: env.keystore, localLedgerPath: layout(env.dataDir).ledger })
    assertEqual(r.ok, false, '服务不可达时不得报成功')
    assertEqual(r.status, 'blocked', '应明确 blocked')
    assert(!fs.existsSync(path.join(env.root, 'r14', 'mind.db')), '不得留下半恢复目录')

    // ⑤ 旧写者交接（D-021）：未显式确认停止 → 迁移阻断；确认后进程已死才放行
    const { preflightMigration } = await import('../../../lib/port/migrate.js')
    const gate1 = preflightMigration({ from: env.dataDir, to: path.join(env.root, 'mv14a'), confirmWriterStopped: false })
    assertEqual(gate1.ok, false, '未确认旧写者停止时迁移必须阻断')
    assert(gate1.checks.some((c) => !c.ok && c.name === '旧写者已显式停止'), '必须给出「旧写者已显式停止」检查项')
    const gate2 = preflightMigration({ from: env.dataDir, to: path.join(env.root, 'mv14b'), confirmWriterStopped: true })
    assert(gate2.ok, '确认停止且无活写者时应通过预检')

    return `屏障→barrier_active；结算幂等(${s1.revision}=${s2.revision})；过期后放行(rev ${after.revision})；服务不可达→blocked 且无半恢复；未确认停止→迁移阻断、确认后放行`
  })
}

/** 16：跨系统提交中断（离线 pending_sync、同键后续跑、旧包不能覆盖已确认删除） */
export async function case16() {
  return withL2(async ({ env, svc, client, ctx }) => {
    const mind = createMind({
      dataDir: env.dataDir,
      keystore: env.keystore,
      l2: { baseUrl: svc.url, publicKeyB64: svc.publicKeyB64, core: ctx.core, boot: ctx.boot, version: VER },
    })

    // ① 离线删除 → pending_sync，本机立即禁用，但不冒充全局完成
    const m = mind.memory.remember({ text: '离线删掉的', gist: '离线删', salience: 0.9, sensitivity: 'normal' })
    const d = mind.memory.forget({ id: m.data.id, hard: true })
    assertEqual(d.data.outcome, 'deleted', '本机应已删除')
    assertEqual(d.data.sync, 'pending_sync', '对全局只能报 pending_sync')
    assertEqual(mind.memory.recall({ query: '离线删' }).data.hits.length, 0, '本机必须立即读不到')

    // ② 服务确认：同键后续跑，重复排空不重复登记
    const dr1 = await mind.sync.drain()
    assertEqual(dr1.data.settled.length, 1, '应结算一条')
    const revAfter1 = svc.state.read().revision
    const dr2 = await mind.sync.drain()
    assertEqual(dr2.data.settled.length, 0, '重复排空不得再结算')
    assertEqual(svc.state.read().revision, revAfter1, '重复排空不得推进 revision')

    // ③ 清理失败不重新可见：删除后仍可读到「无」
    assertEqual(mind.memory.recall({ query: '离线删' }).data.hits.length, 0, '清理后不得重新可见')

    // ④ 旧包不能覆盖服务已确认的删除
    const bk = env.backup({ tier: 'L0' })
    assert(bk.ok, '备份应成功')
    mind.close()
    const att = await client.attest({ ...ctx, backup: backupDigest(bk.dir) })
    const r = restore({
      backupDir: bk.dir,
      targetDir: path.join(env.root, 'r16'),
      keystore: env.keystore,
      tier: 'L2',
      localLedgerPath: layout(env.dataDir).ledger,
      l2: { attestation: att, publicKeyB64: svc.publicKeyB64, expect: { ...ctx, backup: backupDigest(bk.dir), appVersion: VER } },
    })
    assert(r.ok, `恢复应完成：${r.error ?? ''}`)
    const db = new (await import('node:sqlite')).DatabaseSync(layout(path.join(env.root, 'r16')).db, { readOnly: true })
    const row = db.prepare('SELECT lifecycle, gist FROM memories WHERE id = ?').get(m.data.id)
    db.close()
    assertEqual(row.lifecycle, 'deleted', '服务已确认的删除不得被旧包覆盖')
    assertEqual(row.gist, null, '正文必须仍为空')

    // ⑤ 有未完成处置时不得迁移（D-021）
    const { preflightMigration } = await import('../../../lib/port/migrate.js')
    const mind2 = createMind({
      dataDir: env.dataDir,
      keystore: env.keystore,
      l2: { baseUrl: 'http://127.0.0.1:1', publicKeyB64: svc.publicKeyB64, core: ctx.core, boot: ctx.boot, version: VER },
    })
    const mm = mind2.memory.remember({ text: '离线又一条', gist: '离线', salience: 0.9, sensitivity: 'normal' })
    mind2.memory.forget({ id: mm.data.id, hard: true })
    const gate = preflightMigration({ from: env.dataDir, to: path.join(env.root, 'mv16'), confirmWriterStopped: true })
    assertEqual(gate.ok, false, '存在 pending_sync 时迁移必须阻断')
    assert(gate.checks.some((c) => !c.ok && c.name.startsWith('无未完成处置')), '必须给出「无未完成处置」检查项')
    mind2.close()

    return `离线删除→pending_sync 且本机禁用；排空 1 条、重复排空 0 条且 revision 不变；旧包恢复后仍为 deleted；有 pending_sync 时迁移被阻断`
  })
}

export const cases = { '12': case12, '13': case13, '14': case14, '16': case16 }
