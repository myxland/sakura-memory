/**
 * L2 恢复编排：屏障 → 取凭证 → 同步恢复 → 结算。
 *
 * 设计依据：v4.0 §16.5-14（恢复期间外部请求等待或报忙；屏障失效后必须重新核验；
 * 最终确认同键查询不重复登记）、§16.5-13（旧账本不能满足最新 revision）。
 *
 * 为什么需要编排层：`restore()` 是同步实现，而屏障/凭证/结算是网络操作。
 * 把异步的部分放在外层，同步的部分（验签、判新鲜性、切换）保持可测、可重放。
 */

import fs from 'node:fs'
import path from 'node:path'
import { restore } from '../../port/restore.js'
import { sha256Hex } from '../../util/hash.js'
import { ledgerHeads, readLedger } from '../../self/ledger.js'

/** 备份包指纹（manifest.json 的内容哈希） */
export function backupDigest(backupDir) {
  const manifestPath = path.join(backupDir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) throw new Error(`备份包缺少 manifest.json：${backupDir}`)
  return sha256Hex(fs.readFileSync(manifestPath))
}

/**
 * 带 L2 协调的恢复。
 * @param {{
 *   client:object, core:string, boot:string, backupDir:string, targetDir:string,
 *   keystore?:string, localLedgerPath?:string, version?:string, ttlMs?:number,
 *   nowMs?:number, allowDegrade?:boolean, mergeLedger?:boolean
 * }} args
 */
export async function restoreWithL2(args) {
  const version = args.version ?? 'mind/4'
  const backup = backupDigest(args.backupDir)
  const bindings = { core: args.core, boot: args.boot, backup, version }

  let barrier = null
  const events = []
  try {
    // 1) 打开屏障：恢复期间外部删除/锚定请求会被明确报忙（不伪成功）
    barrier = await args.client.openBarrier({ holder: `restore:${path.basename(args.targetDir)}`, ttlMs: args.ttlMs ?? 120000 })
    events.push({ step: 'barrier.open', barrierId: barrier.barrierId, expiresAt: barrier.expiresAt, revision: barrier.revision })

    // 2) 取签名凭证（含当前 revision 与链头）
    const attestation = await args.client.attest(bindings)
    events.push({ step: 'attest', revision: attestation.payload.rev, epoch: attestation.payload.epoch })

    // 3) 同步恢复（验签与新鲜性判定都在 restore 内部同步完成）
    const result = restore({
      backupDir: args.backupDir,
      targetDir: args.targetDir,
      keystore: args.keystore,
      tier: 'L2',
      l2: {
        attestation,
        publicKeyB64: args.client.publicKeyB64,
        expect: {
          core: bindings.core,
          boot: bindings.boot,
          backup: bindings.backup,
          appVersion: bindings.version,
          nowMs: args.nowMs,
        },
      },
      localLedgerPath: args.localLedgerPath,
      allowDegrade: args.allowDegrade,
      confirmDegrade: args.confirmDegrade,
      mergeLedger: args.mergeLedger,
      dryRun: args.dryRun,
      anchorPath: args.anchorPath,
      nowMs: args.nowMs,
    })
    events.push({ step: 'restore', status: result.status, overall: result.overall, error: result.error })

    if (!result.ok) {
      return { ...result, l2: { events, settled: false, barrierId: barrier.barrierId } }
    }
    if (args.dryRun) {
      return { ...result, l2: { events, settled: false, dryRun: true, barrierId: barrier.barrierId } }
    }

    // 4) 结算：把恢复后的链头推进到服务，revision +1（同键幂等）
    const heads = ledgerHeads(readLedger(path.join(args.targetDir, 'redaction-ledger.jsonl')).entries)
    const settle = await args.client.settle({
      key: `restore:${backup}`,
      heads,
      barrierId: barrier.barrierId,
    })
    events.push({ step: 'settle', revision: settle.revision, idempotent: Boolean(settle.idempotent) })
    barrier = null
    return { ...result, l2: { events, settled: true, settle, heads } }
  } catch (error) {
    events.push({ step: 'error', message: error.message, code: error.code })
    return {
      ok: false,
      status: 'blocked',
      overall: 'blocked',
      anchor_unverified: false,
      steps: [],
      quarantined: [],
      excludedPayloads: [],
      warnings: [`L2 编排失败：${error.message}`],
      error: `L2 编排失败：${error.message}`,
      l2: { events, settled: false, barrierId: barrier?.barrierId ?? null },
    }
  } finally {
    if (barrier) {
      try {
        await args.client.closeBarrier(barrier.barrierId)
        events.push({ step: 'barrier.close', barrierId: barrier.barrierId })
      } catch {
        /* 屏障过期会自然失效 */
      }
    }
  }
}
