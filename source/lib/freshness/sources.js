/**
 * 新鲜度来源：L0 / L1 / L2 三档 + 故障桩。
 *
 * 设计依据：v4.0 §5.10 新鲜度表（L0 本机账本：只能证系统级删除；L1 外部只追加锚点（默认）：
 * 只要外部锚点在就能挡住旧包；L2 在线协调服务：票据+屏障+revision）、§16.5-1a/1b/19
 * （不可用 → 默认取消/阻断；显式降级才可继续，且必须标 `anchor_unverified`）。
 *
 * 偏离（DEVIATIONS D-003）：L2 只留接口与故障桩，不起真实服务。
 *
 * 约束：
 * - 来源不可用时**不得**静默当作可用（否则旧包能复活已删内容）。
 * - 任何降级都必须把 `degraded` 与 `reason` 如实返回给上层。
 */

import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, statSafe, appendJsonLineSync, readJsonLines } from '../util/atomic.js'
import { sha256Hex, canonicalHash } from '../util/hash.js'
import { verifyAttestationSync } from './l2/protocol.js'
import { headsCover } from './l2/state.js'

export const TIERS = Object.freeze(['L0', 'L1', 'L2'])

/**
 * L0：本机账本。永远可用（文件损坏由调用方的 verify 结果体现）。
 * 注意：L0 **不提供**「旧包不会复活已删内容」的 A 级保证。
 */
export function l0Source({ ledgerPath }) {
  return {
    tier: 'L0',
    name: 'local-ledger',
    aClaim: false,
    async status() {
      return {
        usable: Boolean(statSafe(ledgerPath)),
        tier: 'L0',
        aClaim: false,
        note: '本机账本只能证明系统级删除；备份被整份回滚时无法发现',
      }
    },
    async verify(heads) {
      return { ok: true, matched: heads.length, note: 'L0 无法与外部对账' }
    },
  }
}

/**
 * L1：外部只追加锚点（默认档）。
 * 锚点文件是一行一条 JSON 的追加日志：{at, chain_id, head_hash, count}
 */
export function l1Source({ anchorPath }) {
  return {
    tier: 'L1',
    name: 'append-only-anchor',
    aClaim: true,
    anchorPath,
    async status() {
      const st = statSafe(anchorPath)
      if (!st || !st.isFile()) {
        return { usable: false, tier: 'L1', aClaim: true, reason: 'no-freshness-anchor', note: '外部锚点不存在' }
      }
      const { items, badLines, truncatedTail } = readJsonLines(anchorPath)
      if (badLines.length > 0 || truncatedTail) {
        return { usable: false, tier: 'L1', aClaim: true, reason: 'anchor_corrupt', note: `锚点损坏（坏行 ${badLines.length}）` }
      }
      return { usable: true, tier: 'L1', aClaim: true, records: items.length, path: anchorPath }
    },
    /**
     * 用锚点校验一组链头：本地链头必须「不落后于」锚点记录。
     * @param {Array<{chain_id:string, head_hash:string, count:number}>} heads
     */
    async verify(heads) {
      const st = statSafe(anchorPath)
      if (!st) return { ok: false, reason: 'no-freshness-anchor' }
      const { items } = readJsonLines(anchorPath)
      const anchored = new Map()
      for (const it of items) {
        if (!it || !it.chain_id) continue
        const prev = anchored.get(it.chain_id)
        if (!prev || (it.count ?? 0) >= (prev.count ?? 0)) anchored.set(it.chain_id, it)
      }
      const mismatches = []
      for (const h of heads) {
        const a = anchored.get(h.chain_id)
        if (!a) {
          mismatches.push({ chain_id: h.chain_id, reason: 'chain_not_anchored' })
          continue
        }
        if ((h.count ?? 0) < (a.count ?? 0)) {
          mismatches.push({ chain_id: h.chain_id, reason: 'local_behind_anchor', local: h.count, anchor: a.count })
        } else if ((h.count ?? 0) === (a.count ?? 0) && h.head_hash !== a.head_hash) {
          mismatches.push({ chain_id: h.chain_id, reason: 'head_hash_conflict', local: h.head_hash, anchor: a.head_hash })
        }
      }
      return { ok: mismatches.length === 0, mismatches, anchoredChains: anchored.size }
    },
  }
}

/** 向 L1 锚点追加一段（写当前链头）；无链时写一条 genesis 记录，保证「有锚点」这一事实可验证 */
export function appendAnchor(anchorPath, heads, opts = {}) {
  ensureDir(path.dirname(anchorPath))
  const at = opts.at ?? new Date().toISOString()
  const list = Array.isArray(heads) && heads.length > 0
    ? heads
    : [{ chain_id: 'c_local', head_hash: 'GENESIS', count: 0 }]
  let written = 0
  for (const h of list) {
    const rec = {
      at,
      chain_id: h.chain_id,
      head_hash: h.head_hash,
      count: h.count,
      // 锚点自身的连续性：与前一条锚点记录串起来，防止被整段重写
      prev_anchor: opts.prevAnchorHash ?? null,
    }
    rec.anchor_hash = canonicalHash(rec)
    const r = appendJsonLineSync(anchorPath, rec)
    if (r.ok) written += 1
    opts.prevAnchorHash = rec.anchor_hash
  }
  return { ok: written === list.length, written, at, genesis: list !== heads }
}

/**
 * L2：在线协调服务——**故障桩**（D-003）。
 * 真实实现需要部署与密钥管理，超出本次交付；此处恒返回不可用。
 */
export function l2Stub({ endpoint } = {}) {
  return {
    tier: 'L2',
    name: 'coordination-service(stub)',
    aClaim: true,
    endpoint: endpoint ?? null,
    async status() {
      return {
        usable: false,
        tier: 'L2',
        aClaim: true,
        reason: 'l2_not_implemented',
        note: 'L2 协调服务仅留接口与故障桩（DEVIATIONS D-003）',
      }
    },
    async verify() {
      return { ok: false, reason: 'l2_not_implemented' }
    },
  }
}

/**
 * 恢复前的档位判定（§16.5-1a/1b/19）——**同步版**（恢复流程用；与 async 版语义一致）。
 * @returns {{proceed:boolean, tier:string, degraded:boolean, anchor_unverified:boolean, reason:string}}
 */
export function decideForRestoreSync(source, heads, opts = {}) {
  const allowDegrade = Boolean(opts.allowDegrade)
  const st = statusSync(source)
  if (!st.usable) {
    if (!allowDegrade) {
      return { proceed: false, tier: source.tier, degraded: false, anchor_unverified: false, reason: st.reason ?? 'source_unusable' }
    }
    return {
      proceed: true,
      tier: 'L0',
      degraded: true,
      anchor_unverified: true,
      reason: `degraded_from_${source.tier}:${st.reason ?? 'unusable'}`,
    }
  }
  const v = verifySync(source, heads)
  if (!v.ok) {
    if (!allowDegrade) {
      return { proceed: false, tier: source.tier, degraded: false, anchor_unverified: false, reason: v.reason ?? 'anchor_verify_failed', mismatches: v.mismatches }
    }
    return {
      proceed: true,
      tier: 'L0',
      degraded: true,
      anchor_unverified: true,
      reason: 'degraded_anchor_mismatch',
      mismatches: v.mismatches,
    }
  }
  return { proceed: true, tier: source.tier, degraded: false, anchor_unverified: false, reason: 'ok' }
}

/**
 * L2：以「服务签名凭证」为准的新鲜度来源（同步验签，网络取凭证在调用方异步完成）。
 *
 * 判据（§16.5-13）：凭证里的链头必须**覆盖**本地链头；revision 不得低于期望值；
 * 签名必须能被**钉住的公钥**验过。任何不满足 → 不可用（默认阻断）。
 *
 * @param {{attestation:object|null, publicKeyB64:string, expect:{core?:string, boot?:string,
 *          backup?:string, appVersion?:string, minEpoch?:number, minRevision?:number, nowMs?:number}}} cfg
 */
export function l2AttestedSource(cfg) {
  const expect = cfg.expect ?? {}
  return {
    tier: 'L2',
    name: 'attested-coordination',
    aClaim: true,
    attestation: cfg.attestation ?? null,
    publicKeyB64: cfg.publicKeyB64 ?? null,
    expect,
    note: '凭证由协调服务签名；验签在本地同步完成',
  }
}

/**
 * 同步：取来源状态（L0/L1/L2）。
 */
export function statusSync(source) {
  if (source.tier === 'L0') {
    return { usable: true, tier: 'L0', aClaim: false, note: '本机账本可用，但不提供 A 级保证' }
  }
  if (source.tier === 'L2') {
    if (!source.attestation) return { usable: false, tier: 'L2', aClaim: true, reason: 'no-l2-attestation' }
    if (!source.publicKeyB64) return { usable: false, tier: 'L2', aClaim: true, reason: 'no-pinned-public-key' }
    const v = verifyAttestationSync({
      attestation: source.attestation,
      publicKeyB64: source.publicKeyB64,
      expect: source.expect,
    })
    if (!v.ok) return { usable: false, tier: 'L2', aClaim: true, reason: `l2_${v.reason}` }
    return { usable: true, tier: 'L2', aClaim: true, revision: v.payload.rev, epoch: v.payload.epoch }
  }
  const p = source.anchorPath
  const st = p ? statSafe(p) : null
  if (!st || !st.isFile()) return { usable: false, tier: 'L1', aClaim: true, reason: 'no-freshness-anchor' }
  return { usable: true, tier: 'L1', aClaim: true }
}

/**
 * 同步：用来源校验链头（L0/L1/L2）。
 */
export function verifySync(source, heads = [], opts = {}) {
  if (source.tier === 'L0') return { ok: true, note: 'L0 无法与外部对账' }
  if (source.tier === 'L2') {
    if (!source.attestation) return { ok: false, reason: 'no-l2-attestation' }
    const v = verifyAttestationSync({
      attestation: source.attestation,
      publicKeyB64: source.publicKeyB64,
      expect: source.expect,
    })
    if (!v.ok) return { ok: false, reason: `l2_${v.reason}` }
    // §16.5-13：空账本（服务没有任何链头记录）只有「独立确认」后才可用。
    // 首次使用必须先把本地链头 settle 上去，否则视为未确认。
    const recorded = v.payload.heads ?? {}
    if (Object.keys(recorded).length === 0 && heads.length > 0) {
      return { ok: false, reason: 'l2_service_state_empty' }
    }
    const cover = headsCover(recorded, heads)
    if (!cover.ok) {
      const stale = cover.mismatches.some((m) => m.reason === 'stale_count' || m.reason === 'chain_missing')
      return { ok: false, reason: stale ? 'l2_stale' : 'l2_head_conflict', mismatches: cover.mismatches }
    }
    return { ok: true, revision: v.payload.rev, epoch: v.payload.epoch }
  }
  const p = source.anchorPath
  if (!p || !statSafe(p)) return { ok: false, reason: 'no-freshness-anchor' }
  const { items, badLines, truncatedTail } = readJsonLines(p)
  if (badLines.length > 0 || truncatedTail) return { ok: false, reason: 'anchor_corrupt' }
  const anchored = new Map()
  for (const it of items) {
    if (!it || !it.chain_id) continue
    const prev = anchored.get(it.chain_id)
    if (!prev || (it.count ?? 0) >= (prev.count ?? 0)) anchored.set(it.chain_id, it)
  }
  const strict = opts.strict !== false
  const mismatches = []
  for (const h of heads) {
    const a = anchored.get(h.chain_id)
    if (!a) {
      mismatches.push({ chain_id: h.chain_id, reason: 'chain_not_anchored' })
      continue
    }
    if ((h.count ?? 0) < (a.count ?? 0)) {
      mismatches.push({ chain_id: h.chain_id, reason: 'local_behind_anchor', local: h.count, anchor: a.count })
    } else if ((h.count ?? 0) === (a.count ?? 0) && h.head_hash !== a.head_hash) {
      mismatches.push({ chain_id: h.chain_id, reason: 'head_hash_conflict' })
    } else if (strict && (h.count ?? 0) > (a.count ?? 0)) {
      // 本地有锚点不知道的处置变化：不能证明它已对外生效（§16.5-17）
      mismatches.push({ chain_id: h.chain_id, reason: 'unanchored_changes', local: h.count, anchor: a.count })
    }
  }
  const reason = mismatches.some((m) => m.reason === 'unanchored_changes')
    ? 'invalid-freshness-anchor'
    : mismatches.some((m) => m.reason === 'local_behind_anchor')
      ? 'anchor_ahead_of_local'
      : mismatches.some((m) => m.reason === 'chain_not_anchored')
        ? 'chain_not_anchored'
        : mismatches.length > 0
          ? 'head_hash_conflict'
          : null
  return { ok: mismatches.length === 0, mismatches, reason, anchoredChains: anchored.size }
}

/**
 * 按配置解析来源。
 * @param {{tier?:'L0'|'L1'|'L2', ledgerPath:string, anchorPath?:string, endpoint?:string}} cfg
 */
export function resolveSource(cfg) {
  const tier = cfg.tier ?? 'L1'
  if (tier === 'L0') return l0Source({ ledgerPath: cfg.ledgerPath })
  if (tier === 'L2') {
    if (cfg.l2?.attestation) return l2AttestedSource({ ...cfg.l2 })
    return l2Stub({ endpoint: cfg.endpoint })
  }
  return l1Source({ anchorPath: cfg.anchorPath ?? path.join(path.dirname(cfg.ledgerPath), '..', 'anchor', 'ledger-anchor.jsonl') })
}

/**
 * 恢复前的档位判定（§16.5-1a/1b/19）。
 * @returns {{proceed:boolean, tier:string, degraded:boolean, anchor_unverified:boolean, reason:string}}
 */
export async function decideForRestore(source, heads, opts = {}) {
  const status = await source.status()
  const allowDegrade = Boolean(opts.allowDegrade)
  if (!status.usable) {
    if (!allowDegrade) {
      return {
        proceed: false,
        tier: source.tier,
        degraded: false,
        anchor_unverified: false,
        reason: status.reason ?? 'source_unusable',
      }
    }
    return {
      proceed: true,
      tier: 'L0',
      degraded: true,
      anchor_unverified: true,
      reason: `degraded_from_${source.tier}:${status.reason ?? 'unusable'}`,
    }
  }
  const v = await source.verify(heads)
  if (!v.ok) {
    if (!allowDegrade) {
      return {
        proceed: false,
        tier: source.tier,
        degraded: false,
        anchor_unverified: false,
        reason: v.reason ?? 'anchor_verify_failed',
        mismatches: v.mismatches,
      }
    }
    return {
      proceed: true,
      tier: 'L0',
      degraded: true,
      anchor_unverified: true,
      reason: 'degraded_anchor_mismatch',
      mismatches: v.mismatches,
    }
  }
  return { proceed: true, tier: source.tier, degraded: false, anchor_unverified: false, reason: 'ok' }
}
