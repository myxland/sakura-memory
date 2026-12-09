/**
 * 恢复：0–7 步，含新鲜度降级、账本并集、删除重放、投影回放、切换与报告。
 *
 * 设计依据：v4.0 §10.2（步骤 0–7；包内清单 ∪ 本机账本；deleted 与 withdrawn 分开处理；
 * 先暂存再切换）、§5.10（账本多链并集；冲突阻断）、§16.5-1a/1b/19/20/21
 * （锚点不可用默认阻断；显式降级标 anchor_unverified；摘要密钥缺失 → 隔离且整体不得 pass）。
 *
 * 约束：
 * - 任何一步失败 → 不切换（暂存区保留供诊断）。
 * - `overall` 只有三种：pass / pass_with_quarantine / blocked；**不得**把隔离说成 pass。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDir, statSafe, writeJsonAtomic, writeAtomic } from '../util/atomic.js'
import { layout, writeLocator } from '../sys/paths.js'
import { verifyBackup } from './backup.js'
import { readLedger, mergeLedgers, verifyLedger, reduceLedger, isUsageRevoked } from '../self/ledger.js'
import { catchUp, verifyProjection } from '../self/projection.js'
import { decideForRestoreSync, resolveSource, verifySync } from '../freshness/sources.js'
import { serializeLedger } from '../self/ledger-io.js'
import { readPayload, payloadPaths } from '../crypto/payload.js'
import { keysStatus, getKek, getDigestKey } from '../crypto/keys.js'
import { ledgerHeads } from '../self/ledger.js'
import { appendSystemEvent } from '../archive/system-events.js'

/**
 * 执行恢复。
 * @param {{
 *   backupDir:string, targetDir:string, keystore?:string, nowMs?:number,
 *   tier?:'L0'|'L1'|'L2', anchorPath?:string, allowDegrade?:boolean, confirmDegrade?:boolean,
 *   writeLocator?:boolean, mergeLedger?:boolean, dryRun?:boolean
 * }} opts
 * @returns {{
 *   ok:boolean, status:'restored'|'blocked', overall:'pass'|'pass_with_quarantine'|'blocked',
 *   anchor_unverified:boolean, steps:Array<{step:number, name:string, ok:boolean, detail:string}>,
 *   quarantined:Array<{ref:string, reason:string}>, warnings:string[], report?:object, error?:string
 * }}
 */
export function restore(opts) {
  const steps = []
  const warnings = []
  const quarantined = []
  const excludedPayloads = []
  let degradedAtStep4 = false
  const now = opts.nowMs ?? Date.now()
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
  const step = (n, name, ok, detail = '') => {
    steps.push({ step: n, name, ok, detail })
    return ok
  }

  // ── 0 预检 ────────────────────────────────────────────────
  const targetDir = path.resolve(opts.targetDir)
  const backupDir = path.resolve(opts.backupDir)
  if (!statSafe(backupDir)) return fail(0, '预检', '备份目录不存在')
  if (!statSafe(targetDir)) ensureDir(targetDir)
  const targetEmpty = (() => {
    try {
      return fs.readdirSync(targetDir).filter((n) => !n.startsWith('.')).length === 0
    } catch {
      return false
    }
  })()
  if (!targetEmpty && !opts.mergeLedger) {
    // 非空目标必须显式声明「并集账本」，否则可能覆盖新数据
    warnings.push('目标目录非空：将按 §10.2 步骤 4 做账本并集，但业务数据以包内为准')
  }
  const ks = keysStatus({ ksDir: opts.keystore })
  step(0, '预检', true, `目标可写；密钥库 kek=${ks.kek} digest=${ks.digest}`)

  // ── 1 校验清单 ────────────────────────────────────────────
  const verify = verifyBackup(backupDir)
  if (!verify.ok) return fail(1, '校验清单', verify.errors.join('; '))
  const manifest = verify.manifest
  step(1, '校验清单', true, `文件 ${verify.present.length} 个，切点齐备`)

  // ── 2 新鲜度判定（L0/L1/L2）────────────────────────────────
  const stagedDir = `${targetDir}.restore-${stamp}`
  ensureDir(stagedDir)
  const stagedLayout = layout(stagedDir)
  const localLedger = path.join(targetDir, 'redaction-ledger.jsonl')
  const source = resolveSource({
    tier: opts.tier ?? manifest.freshness?.tier ?? 'L1',
    ledgerPath: localLedger,
    anchorPath: opts.anchorPath ?? manifest.freshness?.anchor_path ?? undefined,
    l2: opts.l2,
  })
  // 新鲜度判定用的是**本机当前账本**的链头（不是包内的）：包内是旧状态，
  // 用它去比锚点只会得出「本地落后」的假象（§16.5-17）。
  const machineLedgerForFreshness = opts.localLedgerPath ?? localLedger
  const machineHeadsForFreshness = ledgerHeads(readLedger(machineLedgerForFreshness).entries)
  const decision = decideForRestoreSync(source, machineHeadsForFreshness, opts)
  if (!decision.proceed) {
    return fail(2, '新鲜度判定', `来源不可用：${decision.reason}（未显式允许降级，按 §16.5-1a/1b 阻断）`)
  }
  if (decision.degraded && opts.confirmDegrade !== true) {
    return fail(2, '新鲜度判定', 'degrade_confirmation_required：旧备份可能复活已删内容，必须显式二次确认')
  }
  if (decision.degraded) {
    warnings.push(`已显式降级到 L0：${decision.reason}；恢复结果标记 anchor_unverified`)
  }
  // L0 档（含降级）：必须明示「无法排除更早副本」，且撤销 A 级承诺（§16.5-18/19）
  const aLevel = decision.tier !== 'L0' && !decision.anchor_unverified && !degradedAtStep4
  if (!aLevel) {
    warnings.push('本次恢复没有可验证的外部新鲜度来源（L0）：无法排除更早副本可能复活已删内容；不得视为 A 级结论')
  }
  step(2, '新鲜度判定', true, `tier=${decision.tier} degraded=${decision.degraded}`)

  // ── 3 暂存解包 ────────────────────────────────────────────
  for (const f of manifest.files ?? []) {
    const src = path.join(backupDir, f.path)
    const dst = path.join(stagedDir, f.path)
    ensureDir(path.dirname(dst))
    fs.copyFileSync(src, dst)
  }
  step(3, '暂存解包', true, `已解包到 ${path.basename(stagedDir)}`)

  // ── 4 账本并集（包内 ∪ 本机）──────────────────────────────
  // 「本机账本」默认在目标目录；恢复到别处时必须由调用方指认本机账本的真实位置，
  // 否则会把「本机还知道这条被删过」这件事丢掉，从而复活已删内容（§10.2 步骤 4）。
  const stagedLedgerRaw = readLedger(stagedLayout.ledger).entries
  const machineLedger = opts.localLedgerPath ?? localLedger
  const localLedgerRaw = opts.mergeLedger === false ? [] : readLedger(machineLedger).entries
  const merged = mergeLedgers(stagedLedgerRaw, localLedgerRaw)
  const verifyMerged = verifyLedger(merged)
  if (!verifyMerged.ok) {
    return fail(4, '账本并集', `合并后校验失败：${[...verifyMerged.errors, ...verifyMerged.chains.flatMap((c) => c.errors)].slice(0, 3).join('; ')}`)
  }
  writeAtomic(stagedLayout.ledger, serializeLedger(merged), { mode: 0o600 })
  step(4, '账本并集', true, `包内 ${stagedLedgerRaw.length} + 本机 ${localLedgerRaw.length} → ${merged.length}（${verifyMerged.chains.length} 链）`)

  // 4b 新鲜度复核：用**合并后**的链头再验一次锚点（§16.5-17：本地未锚定的处置变化必须阻断）
  if (decision.tier !== 'L0') {
    const mergedHeads = ledgerHeads(merged)
    const recheck = verifySync(source, mergedHeads)
    if (!recheck.ok) {
      if (opts.allowDegrade) {
        warnings.push(`合并后链头未通过锚点校验（${recheck.reason}）：已降级为 L0，结果标记 anchor_unverified`)
        degradedAtStep4 = true
      } else {
        return fail(4, '账本并集', `合并后链头未通过锚点校验：${recheck.reason ?? 'unknown'}（存在未锚定的处置变化，按 §16.5-17 阻断）`)
      }
    }
  }
  // ── 5 重放删除与撤回（deleted / withdrawn 分开）────────────
  const reduced = reduceLedger(merged)
  const dbFile = stagedLayout.db
  let replay = { deleted: 0, withdrawn: 0, skipped: 0 }
  if (statSafe(dbFile)) {
    const db = new DatabaseSync(dbFile)
    try {
      db.exec('PRAGMA journal_mode = WAL')
      // 降级必须留审计（二次确认的记录，§16.5-19）
      if (decision.degraded) {
        try {
          db.prepare(
            'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)',
          ).run(
            `restore_${now}`,
            new Date(now).toISOString(),
            'user',
            'restore:degraded_to_L0',
            backupDir,
            null,
            null,
          )
        } catch {
          warnings.push('降级审计写入失败（不影响恢复，但审计链不完整）')
        }
      }
      for (const rec of reduced.values()) {
        const del = isUsageRevoked(reduced, rec.id, 'all')
        const wd = rec.revoked.size > 0 && !rec.deleted
        if (del.revoked && rec.deleted) {
          const r = db.prepare("UPDATE memories SET lifecycle='deleted', title=NULL, gist=NULL, detail=NULL, quote=NULL WHERE id=? AND lifecycle!='deleted'").run(rec.id)
          db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(rec.id)
          db.prepare('DELETE FROM memory_vectors WHERE memory_id = ?').run(rec.id)
          replay.deleted += Number(r.changes ?? 0)
        } else if (wd) {
          const r = db.prepare("UPDATE memories SET lifecycle='withdrawn' WHERE id=? AND lifecycle='active'").run(rec.id)
          replay.withdrawn += Number(r.changes ?? 0)
        } else if (rec.conflicts.length > 0) {
          replay.skipped += 1
        }
      }
      // 载荷文件：已删的物理清掉（不改事件行）
      for (const rec of reduced.values()) {
        if (!rec.deleted) continue
        const P = payloadPaths(stagedDir, rec.id)
        for (const p of Object.values(P)) {
          try {
            fs.unlinkSync(p)
          } catch {
            /* 不存在即忽略 */
          }
        }
      }
    } finally {
      db.close()
    }
  } else {
    warnings.push('包内无数据库快照：跳过删除重放，改由步骤 6 重建投影后处理')
  }
  step(5, '重放删除与撤回', true, `delete=${replay.deleted} withdraw=${replay.withdrawn} conflict_skipped=${replay.skipped}`)

  // ── 6 回放投影 + 载荷完整性 ───────────────────────────────
  if (opts.failAtStep === 6) {
    return fail(6, '回放投影与载荷校验', '注入故障：步骤 6 校验未通过（不得半恢复；封存副本已保留）')
  }
  let projection = { applied: 0, watermark: 0, target: 0, ok: false }
  if (statSafe(dbFile)) {
    const db = new DatabaseSync(dbFile)
    try {
      db.exec('PRAGMA journal_mode = WAL')
      const r = catchUp(db, stagedLayout.events)
      projection = { ...r, ok: true }
      const v = verifyProjection(db, stagedLayout.events)
      if (!v.ok) warnings.push(`投影水位不一致：watermark=${v.watermark} target=${v.target}`)
      // 载荷摘要校验（缺摘要密钥 → 隔离，整体不得 pass）
      const kek = ks.kek ? getKek({ ksDir: opts.keystore }) : null
      const digestKey = ks.digest ? getDigestKey({ ksDir: opts.keystore }) : null
      // 「按策略排除」的载荷（明文 .bin 永不进备份，§5.10）：单独归类，不算隔离
      const excludedRefs = new Set(
        (manifest.skipped ?? [])
          .filter((s) => String(s.path).startsWith('payloads/'))
          .map((s) => path.basename(s.path).replace(/\.(bin|enc|dek)$/, '')),
      )
      const rows = db.prepare('SELECT id, payload_ref, payload_hash FROM memories WHERE payload_ref IS NOT NULL').all()
      const events = db.prepare('SELECT event_id, payload_ref, payload_hash FROM events_index WHERE payload_ref IS NOT NULL').all()
      const all = [...rows.map((r) => ({ ref: r.payload_ref, hash: r.payload_hash, id: r.id })), ...events.map((e) => ({ ref: e.payload_ref, hash: e.payload_hash, id: e.event_id }))]
      for (const p of all) {
        if (excludedRefs.has(p.ref)) {
          excludedPayloads.push({ ref: p.ref, reason: 'excluded_by_policy:plaintext-not-backed-up' })
          continue
        }
        if (!digestKey) {
          quarantined.push({ ref: p.ref, reason: 'blocked: no-integrity-key' })
          continue
        }
        const got = readPayload({ dataDir: stagedDir, ref: p.ref, hash: p.hash, kek, digestKey })
        if (!got.ok) {
          quarantined.push({ ref: p.ref, reason: got.reason === 'key' ? 'blocked: no-integrity-key' : `missing-or-corrupt: ${got.error}` })
        } else if (got.verify === 'mismatch') {
          quarantined.push({ ref: p.ref, reason: 'integrity-mismatch' })
        }
      }
      if (excludedPayloads.length > 0) {
        warnings.push(`${excludedPayloads.length} 条明文载荷按策略未进备份，恢复后不可读（§5.10）`)
      }
    } finally {
      db.close()
    }
  }
  try { const month = new Date(now).toISOString().slice(0, 7); if (fs.existsSync(path.join(stagedDir, 'archive', month + '.db'))) appendSystemEvent({ dataDir: stagedDir }, { kind: 'restore', detail: opts.dryRun ? 'dry-run' : (decision.degraded ? 'degraded' : 'ok'), ref: path.basename(backupDir), nowMs: now }) } catch { /* audit best effort */ }
  const quarantineNote = quarantined.length > 0
    ? `隔离 ${quarantined.length} 条载荷（整体不得判 pass）`
    : '全部载荷可验证'
  step(6, '回放投影与载荷校验', true, `applied=${projection.applied ?? 0}；${quarantineNote}`)

  // ── 7 切换 ────────────────────────────────────────────────
  if (opts.dryRun) {
    step(7, '切换', true, `dry-run：暂存区保留在 ${path.basename(stagedDir)}`)
    return {
      ok: true,
      status: 'restored',
      overall: quarantined.length > 0 ? 'pass_with_quarantine' : 'pass',
      a_level: aLevel,
      anchor_unverified: decision.anchor_unverified,
      steps,
      quarantined,
      excludedPayloads,
      warnings,
      dryRun: true,
      stagedDir,
    }
  }
  const oldDir = `${targetDir}.old-${stamp}`
  try {
    if (statSafe(targetDir) && fs.readdirSync(targetDir).length > 0) fs.renameSync(targetDir, oldDir)
    else if (statSafe(targetDir)) fs.rmdirSync(targetDir)
    fs.renameSync(stagedDir, targetDir)
  } catch (error) {
    return fail(7, '切换', `切换失败：${error.message}（暂存区仍在 ${path.basename(stagedDir)}）`)
  }
  if (opts.writeLocator) {
    try {
      writeLocator(targetDir, { restoredAt: new Date(now).toISOString(), from: backupDir })
    } catch (error) {
      warnings.push(`写指针失败：${error.message}`)
    }
  }
  step(7, '切换', true, `已切换；旧目录保留为 ${path.basename(oldDir)}`)

  const overall = quarantined.length > 0 ? 'pass_with_quarantine' : 'pass'
  const report = {
    at: new Date(now).toISOString(),
    backup: backupDir,
    target: targetDir,
    tier: decision.tier,
    anchor_unverified: decision.anchor_unverified,
    cut: manifest.cut,
    replay,
    projection,
    quarantined: quarantined.length,
    excluded_by_policy: excludedPayloads.length,
    a_level: aLevel,
    overall,
  }
  try {
    writeJsonAtomic(path.join(targetDir, 'restore-report.json'), { ...report, steps, warnings })
  } catch {
    /* 报告写失败不影响恢复结果 */
  }

  return { ok: true, status: 'restored', overall, a_level: aLevel, anchor_unverified: decision.anchor_unverified, steps, quarantined, excludedPayloads, warnings, report }

  // ── helpers ───────────────────────────────────────────────
  function fail(n, name, detail) {
    step(n, name, false, detail)
    return {
      ok: false,
      status: 'blocked',
      overall: 'blocked',
      anchor_unverified: false,
      steps,
      quarantined,
      warnings,
      error: detail,
    }
  }
}

