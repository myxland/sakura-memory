/**
 * L2 服务状态：revision、链头、撤销量纪元、一次性 challenge/nonce、屏障、已结算键。
 *
 * 设计依据：v4.0 §5.10 L2 档（票据 + 屏障 + revision）、§16.5-13（完整性与最新性不同：
 * 旧账本哈希正确但 revision 落后必须阻断）、§16.5-14（最终确认同键查询不重复登记）。
 *
 * 约束：
 * - 状态文件放在**数据目录之外**（keystore 目录），不进备份——这是「回滚备份骗不过 L2」的前提。
 * - revision 只增不减；任何回退都视为篡改（抛错，不静默修复）。
 * - 所有写入走原子替换（写临时文件再 rename）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, statSafe, writeAtomic } from '../../util/atomic.js'
import { ulid } from '../../util/ids.js'

const FILE = 'l2-state.v1.json'

function freshState() {
  return {
    version: 1,
    service_id: `l2_${ulid().slice(-10).toLowerCase()}`,
    created_at: new Date().toISOString(),
    revision: 0,
    epoch: 1, // 撤销量纪元：轮换或吊销后 +1，旧票据（epoch 更低）不再有效
    heads: {}, // chain_id → {head_hash, count}
    used_nonces: [], // 已换过票据的 challenge（挑战一次性）
    used_tickets: [], // 已使用过的票据指纹（票据一次性，§16.5-12）
    challenges: {}, // nonce → expiresAt(ms)
    barriers: {}, // barrierId → {holder, expiresAt, openedAt, revision}
    settled: {}, // key → revision（同键查询不重复登记）
  }
}

/**
 * 创建状态存储。
 * @param {{ksDir:string}} args
 */
export function createStateStore(args) {
  const ksDir = path.resolve(args.ksDir)
  ensureDir(ksDir)
  const file = path.join(ksDir, FILE)

  function persist(state) {
    writeAtomic(file, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 })
    return state
  }

  function read() {
    const st = statSafe(file)
    if (!st || !st.isFile()) {
      // 首次读取即落盘：否则每次 read() 都会生成新的 service_id（身份不稳定）
      return persist(freshState())
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Number.isSafeInteger(raw.revision) || raw.revision < 0) throw new Error('l2/state: revision 非法')
    return raw
  }

  function write(state) {
    return persist(state)
  }

  /**
   * 在状态上做一次原子修改。
   * @template T
   * @param {(s:object)=>T} fn
   */
  function mutate(fn) {
    const state = read()
    const before = state.revision
    const out = fn(state)
    if (state.revision < before) throw new Error('l2/state: revision 不得回退')
    write(state)
    return out
  }

  return {
    file,
    read,
    write,
    mutate,
    /** 只读快照（健康检查用） */
    snapshot() {
      const s = read()
      return {
        service_id: s.service_id,
        revision: s.revision,
        epoch: s.epoch,
        chains: Object.keys(s.heads).length,
        barriers: Object.values(s.barriers).filter((b) => b.expiresAt > Date.now()).length,
        created_at: s.created_at,
      }
    },
  }
}

/** 合并链头：同一个 chain 只保留 count 更大的那一个；不同链各自保留 */
export function mergeHeads(target, incoming = []) {
  for (const h of incoming) {
    if (!h || typeof h.chain_id !== 'string') continue
    const cur = target[h.chain_id]
    if (!cur || Number(h.count) >= Number(cur.count)) {
      target[h.chain_id] = { head_hash: String(h.head_hash ?? ''), count: Number(h.count ?? 0) }
    }
  }
  return target
}

/** 链头是否「不落后于」状态里记录的（用于新鲜性判定） */
export function headsCover(stateHeads, incoming = []) {
  const mismatches = []
  for (const [chainId, recorded] of Object.entries(stateHeads)) {
    const got = incoming.find((h) => h.chain_id === chainId)
    if (!got) {
      mismatches.push({ chain_id: chainId, reason: 'chain_missing', expected: recorded })
      continue
    }
    if (Number(got.count) < recorded.count) {
      mismatches.push({ chain_id: chainId, reason: 'stale_count', expected: recorded.count, got: got.count })
    } else if (Number(got.count) === recorded.count && got.head_hash !== recorded.head_hash) {
      mismatches.push({ chain_id: chainId, reason: 'head_conflict', expected: recorded.head_hash, got: got.head_hash })
    }
  }
  return { ok: mismatches.length === 0, mismatches }
}

export const __internals = { FILE, freshState }
