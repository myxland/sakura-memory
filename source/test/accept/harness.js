/**
 * 验收脚手架：给 §16.5 的 25 项用例提供可复现的隔离环境与统一记录格式。
 *
 * 设计依据：v4.0 §16.5（用例定义与适用档位）、§14.3（每条结论必须附命令、原始输出、退出码）。
 *
 * 约束：
 * - 每个用例必须**自建环境**（临时目录 + 独立密钥库），不得复用上一次的残留。
 * - 用例只允许断言「可观察行为」，不得直接读内部实现细节来伪造通过。
 * - 未实现的用例登记为 `pending_impl`，**不得**记为 pass。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureLayout, layout } from '../../lib/sys/paths.js'
import { createBackup } from '../../lib/port/backup.js'
import { restore } from '../../lib/port/restore.js'
import { appendAnchor } from '../../lib/freshness/sources.js'
import { readLedger, ledgerHeads, verifyLedger, reduceLedger, isUsageRevoked, appendLedgerEntry, mergeLedgers } from '../../lib/self/ledger.js'
import { readPayload } from '../../lib/crypto/payload.js'
import { getKek, getDigestKey, keysStatus } from '../../lib/crypto/keys.js'

export const CASES = Object.freeze([
  { id: '1a', tier: ['L1', 'L2'], title: '旧备份 + 保留旧 KEK：系统必须拒绝复活' },
  { id: '1b', tier: ['L0', 'L1', 'L2'], title: '旧备份 + 未保留旧 KEK：解不开' },
  { id: '2', tier: ['L1', 'L2'], title: '备份后删除 → 恢复旧包 → 删除仍生效' },
  { id: '2b', tier: ['L1', 'L2'], title: '跨机恢复：不得默认「包内即最新」' },
  { id: '3', tier: ['L1', 'L2'], title: '撤回 ≠ 删除' },
  { id: '4', tier: ['L0', 'L1', 'L2'], title: '跨域中断：只能 orphan，不得 dangling' },
  { id: '5', tier: ['L0', 'L1', 'L2'], title: '回执一致性' },
  { id: '6', tier: ['L0', 'L1', 'L2'], title: '恢复失败回滚' },
  { id: '7', tier: ['L0', 'L1', 'L2'], title: '锁与接管' },
  { id: '8', tier: ['L0', 'L1', 'L2'], title: '合法删除 vs 损坏' },
  { id: '9a', tier: ['L0', 'L1', 'L2'], title: '入队前崩溃' },
  { id: '9b', tier: ['L0', 'L1', 'L2'], title: '入队后送达不确定' },
  { id: '10a', tier: ['L0', 'L1', 'L2'], title: '账本多链合并' },
  { id: '10b', tier: ['L0', 'L1', 'L2'], title: '同链同序冲突' },
  { id: '11', tier: ['L0', 'L1', 'L2'], title: '账本不可用 → 召回/装配/导出阻断' },
  { id: '12', tier: ['L2'], title: '票据真实性与重放' },
  { id: '13', tier: ['L2'], title: '完整性与最新性不同' },
  { id: '14', tier: ['L2'], title: '恢复屏障与失联' },
  { id: '15', tier: ['L0', 'L1', 'L2'], title: '多链因果归约' },
  { id: '16', tier: ['L2'], title: '跨系统提交中断与清理失败' },
  { id: '17', tier: ['L1'], title: 'L1 外部锚点' },
  { id: '18', tier: ['L0'], title: 'L0 本地账本边界' },
  { id: '19', tier: ['L0', 'L1', 'L2'], title: '显式降级到 L0' },
  { id: '20', tier: ['L0', 'L1', 'L2'], title: '摘要密钥不可用' },
  { id: '21', tier: ['L0', 'L1', 'L2'], title: '账本载荷身份冲突' },
])

/**
 * 建一个隔离环境。
 * @param {{tier?:'L0'|'L1'|'L2', label?:string}} opts
 */
export function makeEnv(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `acc-${opts.label ?? 'x'}-`))
  const dataDir = path.join(root, 'data')
  const keystore = path.join(root, 'keys')
  const anchorPath = path.join(root, 'anchor.jsonl')
  const backupRoot = path.join(root, 'backups')
  ensureLayout(dataDir)
  const L = layout(dataDir)
  return {
    root,
    dataDir,
    keystore,
    anchorPath,
    backupRoot,
    layout: L,
    tier: opts.tier ?? 'L1',
    open(o = {}) {
      return createMind({
        dataDir,
        keystore,
        tz: 'Asia/Hong_Kong',
        coreId: `core_${opts.label ?? 'x'}`,
        // L1：让「删除」也能立刻对外锚定（§16.5-17 的前提）
        anchorPath: this.tier === 'L1' ? anchorPath : null,
        ...o,
      })
    },
    /** 备份（L1 时同时写锚点） */
    backup(o = {}) {
      const tier = o.tier ?? this.tier
      const b = createBackup({
        dataDir,
        destRoot: backupRoot,
        freshnessTier: tier,
        anchorPath: tier === 'L1' ? anchorPath : undefined,
        historyKeep: 10,
      })
      return b
    },
    /** 恢复 */
    restore(backupDir, targetDir, o = {}) {
      const tier = o.tier ?? this.tier
      return restore({
        backupDir,
        targetDir,
        keystore: o.keystore ?? keystore,
        tier,
        anchorPath: tier === 'L1' ? anchorPath : undefined,
        allowDegrade: o.allowDegrade,
        mergeLedger: o.mergeLedger,
        localLedgerPath: o.localLedgerPath,
      })
    },
    ledger() {
      return readLedger(L.ledger).entries
    },
    heads() {
      return ledgerHeads(readLedger(L.ledger).entries)
    },
    verify() {
      return verifyLedger(readLedger(L.ledger).entries)
    },
    reduce() {
      return reduceLedger(readLedger(L.ledger).entries)
    },
    cleanup() {
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* Windows 上偶发 EBUSY，留待系统清理 */
      }
    },
  }
}

/** 断言工具（失败即抛出，由 run.mjs 记为 fail） */
export function assert(cond, message) {
  if (!cond) throw new Error(message)
}
export function assertEqual(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 期望 ${expected}，实际 ${actual}`)
}
export function assertIncludes(haystack, needle, label) {
  if (!String(haystack).includes(needle)) throw new Error(`${label}: 期望包含「${needle}」，实际「${String(haystack).slice(0, 120)}」`)
}

/** 便捷封装（用例里常用） */
export const helpers = { readLedger, ledgerHeads, verifyLedger, reduceLedger, isUsageRevoked, appendLedgerEntry, mergeLedgers, readPayload, getKek, getDigestKey, keysStatus, appendAnchor }
