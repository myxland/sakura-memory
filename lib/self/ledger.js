/**
 * 撤销账本：多链 + 动作协议 v1 + 因果归约。
 *
 * 设计依据：v4.0 §5.10（账本不是一条链，而是多链集合；逐链校验、跨链不校验；
 * 合并=原始记录并集；动作 delete/revoke/reauthorize/restore 显式编码与因果归约；
 * 删除恒优先；恢复不授权；不靠时间或 reason 文本推断授权）。
 *
 * 关键约束：
 * - 每条链独立：seq 从 1、prev_hash 指向**同链**前一条，跨链不校验。
 * - 归约必须与输入顺序无关（§16.5-15）：任意排列得到同一状态。
 * - 同 (chain_id, seq) 两个不同 hash → 篡改，阻断。
 * - 同 id 指向不同载荷 / 域冲突 / 身份不明 → 阻断，不得按时间猜。
 */

import path from 'node:path'
import { readJsonLines, appendJsonLineSync, statSafe, ensureDir } from '../util/atomic.js'
import { canonicalHash, sha256Hex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { LEDGER_ACTIONS, VERSIONS } from '../constants.js'
import { MindError } from '../errors.js'

export const GENESIS_PREV = 'GENESIS'

/** 记录字段（顺序无关，哈希覆盖除 hash 外全部字段） */
export const LEDGER_FIELDS = Object.freeze([
  'chain_id',
  'seq',
  'prev_hash',
  'event_id',
  'action',
  'id',
  'domain',
  'payload_hash',
  'scope',
  'at',
  'reason',
  'reason_code',
  'actor',
  'causal_refs',
  'protocol',
])

export const SCOPES = Object.freeze(['recall', 'assemble', 'export', 'all'])

function assertScope(scope) {
  if (scope === undefined || scope === null) return
  const list = Array.isArray(scope) ? scope : [scope]
  for (const s of list) {
    if (!SCOPES.includes(s)) throw new MindError('VALIDATION_ERROR', 'OUT_OF_RANGE', { message: `非法 scope ${s}` })
  }
}

/** 计算一条记录的哈希（除 hash 字段） */
export function recordHash(rec) {
  const body = {}
  for (const k of LEDGER_FIELDS) if (rec[k] !== undefined) body[k] = rec[k]
  return canonicalHash(body)
}

/**
 * 读取账本原始记录（不校验、不归约）。
 * @param {string} ledgerPath
 */
export function readLedger(ledgerPath) {
  const { items, badLines, truncatedTail } = readJsonLines(ledgerPath)
  const entries = items.filter((e) => e && typeof e.chain_id === 'string' && Number.isSafeInteger(e.seq))
  return { entries, badLines, truncatedTail }
}

/** 按链分组（链内按 seq 升序） */
export function groupByChain(entries) {
  const chains = new Map()
  for (const e of entries) {
    if (!chains.has(e.chain_id)) chains.set(e.chain_id, [])
    chains.get(e.chain_id).push(e)
  }
  for (const arr of chains.values()) arr.sort((a, b) => a.seq - b.seq)
  return chains
}

/**
 * 逐链校验（§5.10：同 (chain,seq) 两个 hash → 阻断；跨链 hash 不同不算异常）。
 * @returns {{ok:boolean, chains:Array<{chain_id:string, count:number, ok:boolean, errors:string[], head_hash:string|null}>, errors:string[]}}
 */
export function verifyLedger(entries) {
  const chains = groupByChain(entries)
  const results = []
  const globalErrors = []

  // 同 (chain_id, seq) 冲突
  const seen = new Map()
  for (const e of entries) {
    const key = `${e.chain_id}#${e.seq}`
    if (seen.has(key) && seen.get(key) !== e.hash) {
      globalErrors.push(`同链同序冲突：${key} 出现两个不同 hash`)
    }
    seen.set(key, e.hash)
  }

  for (const [chainId, list] of chains) {
    const errors = []
    let prev = GENESIS_PREV
    let expect = 1
    for (const e of list) {
      if (e.seq !== expect) errors.push(`seq 不连续：期望 ${expect}，实际 ${e.seq}`)
      if (e.prev_hash !== prev) errors.push(`prev_hash 不匹配：seq ${e.seq}`)
      const h = recordHash(e)
      if (h !== e.hash) errors.push(`hash 不符：seq ${e.seq}`)
      if (!LEDGER_ACTIONS.includes(e.action)) errors.push(`未知动作：${e.action}`)
      prev = e.hash
      expect = e.seq + 1
    }
    results.push({
      chain_id: chainId,
      count: list.length,
      ok: errors.length === 0,
      errors,
      head_hash: list.length ? list[list.length - 1].hash : null,
    })
  }

  return { ok: globalErrors.length === 0 && results.every((r) => r.ok), chains: results, errors: globalErrors }
}

/**
 * 追加一条账本记录（自动补齐 seq / prev_hash / hash）。
 * @param {string} ledgerPath
 * @param {{chainId:string, action:string, id:string, domain?:string, scope?:string|string[],
 *          at?:string, reason?:string, reasonCode?:string, actor?:string, causalRefs?:string[]}} input
 */
export function appendLedgerEntry(ledgerPath, input) {
  if (!LEDGER_ACTIONS.includes(input.action)) {
    return { ok: false, error: `未知动作 ${input.action}` }
  }
  if (!input.id) return { ok: false, error: '缺少 id' }
  if (!input.chainId) return { ok: false, error: '缺少 chainId' }
  assertScope(input.scope)
  const { entries } = readLedger(ledgerPath)
  const chain = entries.filter((e) => e.chain_id === input.chainId).sort((a, b) => a.seq - b.seq)
  const last = chain.length ? chain[chain.length - 1] : null
  const rec = {
    chain_id: input.chainId,
    seq: last ? last.seq + 1 : 1,
    prev_hash: last ? last.hash : GENESIS_PREV,
    event_id: input.eventId ?? ulid(),
    action: input.action,
    id: input.id,
    domain: input.domain ?? 'sem',
    payload_hash: input.payloadHash,
    scope: input.scope,
    at: input.at ?? new Date().toISOString(),
    reason: input.reason,
    reason_code: input.reasonCode,
    actor: input.actor ?? 'user',
    causal_refs: input.causalRefs,
    protocol: VERSIONS.LEDGER_PROTOCOL_VERSION,
  }
  rec.hash = recordHash(rec)
  ensureDir(path.dirname(ledgerPath))
  const res = appendJsonLineSync(ledgerPath, rec)
  if (!res.ok) return { ok: false, error: `写入账本失败：${res.error?.message ?? 'unknown'}` }
  return { ok: true, entry: rec }
}

/**
 * 因果归约（§5.10 动作协议 v1）。与输入顺序无关。
 *
 * 规则：
 * - 任一有效 `delete` → 永久 deleted（终态，覆盖所有 scope）
 * - `revoke` → 累加被禁用途（scope）
 * - `reauthorize` → **只**解除其在 causal_refs 中显式引用的那些 revoke 约束
 * - `restore` → 不产生任何授权（仅记录）
 * - 同 id 指向不同载荷/域 → 冲突，相关条目不得读取
 *
 * @param {Array<object>} entries
 * @returns {Map<string, {id:string, deleted:boolean, revoked:Set<string>, authorized:Set<string>, conflicts:string[], entries:object[]}>}
 */
export function reduceLedger(entries) {
  const byId = new Map()
  const get = (id) => {
    if (!byId.has(id)) {
      byId.set(id, { id, deleted: false, revoked: new Set(), authorized: new Set(), conflicts: [], entries: [], domains: new Set() })
    }
    return byId.get(id)
  }

  // 先按稳定键排序，保证任意输入排列得到同一结果
  const sorted = [...entries].sort((a, b) => {
    if (a.id !== b.id) return a.id < b.id ? -1 : 1
    if (a.action !== b.action) return a.action < b.action ? -1 : 1
    if (a.chain_id !== b.chain_id) return a.chain_id < b.chain_id ? -1 : 1
    return a.seq - b.seq
  })

  for (const e of sorted) {
    const rec = get(e.id)
    rec.entries.push(e)
    rec.domains.add(e.domain)
    // 载荷身份：同一 id 出现两个不同 payload_hash → 无法确认身份，冲突（§16.5-21）
    if (e.payload_hash) {
      if (rec.payloadHashes === undefined) rec.payloadHashes = new Set()
      rec.payloadHashes.add(e.payload_hash)
    }
  }

  for (const rec of byId.values()) {
    if (rec.domains.size > 1) rec.conflicts.push(`同 id 出现在多个域：${[...rec.domains].join(',')}`)
    if (rec.payloadHashes && rec.payloadHashes.size > 1) {
      rec.conflicts.push(`同 id 指向不同载荷：${[...rec.payloadHashes].map((h) => String(h).slice(0, 8)).join(',')}`)
    }
    const events = rec.entries
    // 1) delete 恒优先
    const del = events.filter((e) => e.action === 'delete')
    if (del.length > 0) rec.deleted = true

    // 2) revoke 集合（按 event_id 索引）
    const revokes = new Map()
    for (const e of events.filter((x) => x.action === 'revoke')) {
      const scopes = e.scope == null ? ['all'] : Array.isArray(e.scope) ? e.scope : [e.scope]
      revokes.set(e.event_id, { entry: e, scopes })
    }

    // 3) reauthorize 只解除被显式引用的 revoke
    const lifted = new Set()
    for (const e of events.filter((x) => x.action === 'reauthorize')) {
      const refs = Array.isArray(e.causal_refs) ? e.causal_refs : []
      if (refs.length === 0) {
        rec.conflicts.push(`reauthorize 缺少 causal_refs（不得凭空授权）：${e.event_id}`)
        continue
      }
      for (const ref of refs) {
        if (!revokes.has(ref)) {
          rec.conflicts.push(`reauthorize 引用了不存在的 revoke：${ref}`)
          continue
        }
        lifted.add(ref)
      }
    }
    for (const [eventId, { scopes }] of revokes) {
      if (lifted.has(eventId)) continue
      for (const s of scopes) rec.revoked.add(s)
    }

    // 4) restore 不产生授权（显式忽略，仅保留记录用于追溯）
    for (const e of events.filter((x) => x.action === 'restore')) {
      if (!rec.entries.includes(e)) rec.entries.push(e)
    }
  }

  // 冲突时清空授权：宁可不可读，也不猜（§5.10）
  for (const rec of byId.values()) {
    if (rec.conflicts.length > 0) {
      rec.deleted = rec.deleted || false
      rec.revoked.add('all')
      rec.authorized.clear()
    }
  }
  return byId
}

/** 某用途是否被撤销（含 deleted 与冲突） */
export function isUsageRevoked(reduced, id, purpose = 'recall') {
  const rec = reduced.get(id)
  if (!rec) return { revoked: false, reason: '无记录' }
  // 冲突优先报告：身份不明时不能给出「已删除」这种确定性说法（§16.5-21）
  if (rec.conflicts.length > 0) return { revoked: true, reason: `账本冲突：${rec.conflicts[0]}` }
  if (rec.deleted) return { revoked: true, reason: 'deleted（终态）' }
  if (rec.revoked.has('all') || rec.revoked.has(purpose)) {
    return { revoked: true, reason: `已撤回用途 ${purpose}` }
  }
  return { revoked: false, reason: 'ok' }
}

/** 账本链头（写入 manifest，§10.1） */
export function ledgerHeads(entries) {
  const chains = groupByChain(entries)
  const heads = []
  for (const [chainId, list] of chains) {
    heads.push({ chain_id: chainId, head_hash: list.length ? list[list.length - 1].hash : null, count: list.length })
  }
  heads.sort((a, b) => (a.chain_id < b.chain_id ? -1 : a.chain_id > b.chain_id ? 1 : 0))
  return heads
}

/** 合并多份账本（原始记录并集；不覆盖、不去重语义事件） */
export function mergeLedgers(...entryLists) {
  const all = entryLists.flat().filter(Boolean)
  // 同一 event_id + 同 hash 只保留一份；同 event_id 不同 hash 保留两份（校验时会被判冲突）
  const seen = new Set()
  const out = []
  for (const e of all) {
    const key = `${e.event_id}|${e.hash}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(e)
  }
  return out
}

/** 诊断摘要 */
export function ledgerStatus(ledgerPath) {
  const { entries, badLines, truncatedTail } = readLedger(ledgerPath)
  const verify = verifyLedger(entries)
  const reduced = reduceLedger(entries)
  const deleted = [...reduced.values()].filter((r) => r.deleted).length
  const conflicts = [...reduced.values()].filter((r) => r.conflicts.length > 0).length
  return {
    path: ledgerPath,
    exists: Boolean(statSafe(ledgerPath)),
    entries: entries.length,
    chains: verify.chains.length,
    heads: ledgerHeads(entries),
    ok: verify.ok && badLines.length === 0 && !truncatedTail,
    errors: verify.errors,
    chainErrors: verify.chains.flatMap((c) => c.errors),
    badLines: badLines.length,
    truncatedTail,
    deleted,
    conflicts,
    digest: entries.length ? sha256Hex(entries.map((e) => e.hash).join('|')).slice(0, 16) : null,
  }
}

export const __internals = { MATRIX_UNUSED: null }
