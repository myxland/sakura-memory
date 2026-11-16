/**
 * Mind Core 1A · 审计链（S2）
 *
 * 契约要点（已裁定）：
 * - reason 五值：extra_genesis / missing_predecessor / not_adjacent / prev_hash_mismatch / self_hash_mismatch
 * - 复合错误按上表顺序取**唯一** reason；分叉以 duplicate:true 附加，不新增 reason
 * - prev_id 存 detail 包装，marker 为 mc_chain:1（禁用 v3.1 的 v:1）
 * - 完整 detail 字符数上限 512，不截断
 * - 旧行四桶：legacyRecordCount / unparsableCount / nullDetailCount / invalidMarkerCount
 */
import { createHash } from 'node:crypto'

export const CHAIN_MARKER = 'mc_chain'
export const CHAIN_VERSION = 1
export const GENESIS_HASH = '0'.repeat(64)
export const DETAIL_MAX = 512
/** C-1：payload 序列化后的字节上限（与 512 字符同时生效，按更严格者拒绝） */
export const PAYLOAD_MAX_BYTES = 380
export const REASONS = Object.freeze([
  'extra_genesis',
  'missing_predecessor',
  'not_adjacent',
  'prev_hash_mismatch',
  'self_hash_mismatch',
])

export function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

export function buildDetail({ prevId = null, payload = '' } = {}) {
  return JSON.stringify({ [CHAIN_MARKER]: CHAIN_VERSION, prev_id: prevId, payload: String(payload) })
}

export function selfHash(prevHash, action, detail) {
  return sha256(`${prevHash}\n${action}\n${detail}`)
}

/** C-2：v2 哈希把 at 纳入（新链行使用） */
export function selfHashV2(prevHash, action, at, detail) {
  return sha256(`${prevHash}\n${action}\n${at}\n${detail}`)
}

/** P1-02：v3 哈希把 target_type/target_id/actor 一并纳入，元数据被改即校验失败 */
export function selfHashV3(prevHash, action, at, detail, targetType, targetId, actor) {
  return sha256([
    prevHash, action, at, detail,
    targetType ?? '', targetId ?? '', actor ?? '',
  ].join('\n'))
}

/** 行分类：chain / legacy / null / unparsable / invalid-marker */
export function classify(detail) {
  if (detail === null || detail === undefined) return { kind: 'null' }
  if (typeof detail !== 'string') return { kind: 'unparsable' }
  let obj
  try { obj = JSON.parse(detail) } catch { return { kind: 'unparsable' } }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return { kind: 'unparsable' }
  if (!(CHAIN_MARKER in obj)) return { kind: 'legacy' }
  if (obj[CHAIN_MARKER] !== CHAIN_VERSION) return { kind: 'invalid-marker' }
  return { kind: 'chain', prevId: obj.prev_id === undefined ? null : obj.prev_id, payload: obj.payload }
}

/** 接受裸连接或 DAL 受限事务对象 {run,get,all}（N1：审计必须能进事务） */
const conn = (h) => (h && typeof h.prepare === 'function'
  ? {
      get: (sql, ...args) => h.prepare(sql).get(...args),
      all: (sql, ...args) => h.prepare(sql).all(...args),
      run: (sql, ...args) => h.prepare(sql).run(...args),
    }
  : h)

/** 追加一条链式审计行；detail 超限即抛错（不截断） */
export function append(db, { action, payload = '', at, targetType = null, targetId = null, actor = null } = {}) {
  if (!action || typeof action !== 'string') throw new Error('E_AUDIT_ACTION: action 必填')
  const c = conn(db)
  // 链尾判定与 classify 用同一真相：json_extract(detail,'$.mc_chain') = 1（N7）
  const tail = c.get(
    `SELECT hash FROM audit_logs WHERE json_valid(detail) AND json_extract(detail,'$.mc_chain') = ? ORDER BY rowid DESC LIMIT 1`,
    CHAIN_VERSION,
  )
  const prevHash = tail?.hash ?? GENESIS_HASH
  const prevRow = c.get(
    `SELECT id FROM audit_logs WHERE json_valid(detail) AND json_extract(detail,'$.mc_chain') = ? ORDER BY rowid DESC LIMIT 1`,
    CHAIN_VERSION,
  )
  const prevId = prevRow?.id ?? null
  const detail = buildDetail({ prevId, payload })
  if (detail.length > DETAIL_MAX) {
    const err = new Error(`E_AUDIT_DETAIL_TOO_LONG: length(detail)=${detail.length} > ${DETAIL_MAX}`)
    err.code = 'E_AUDIT_DETAIL_TOO_LONG'
    throw err
  }
  // C-1：payload 序列化后的字节上限单独校验，按更严格者拒绝（不截断）
  const payloadBytes = Buffer.byteLength(JSON.stringify(String(payload)), 'utf8')
  if (payloadBytes > PAYLOAD_MAX_BYTES) {
    const err = new Error(`E_AUDIT_PAYLOAD_TOO_LARGE: payloadBytes=${payloadBytes} > ${PAYLOAD_MAX_BYTES}`)
    err.code = 'E_AUDIT_PAYLOAD_TOO_LARGE'
    throw err
  }
  const when = at ?? new Date(0).toISOString()
  // P1-02：元数据（target_type/target_id/actor）纳入哈希，改元数据即校验失败
  const hash = selfHashV3(prevHash, action, when, detail, targetType, targetId, actor)
  const info = c.run(
    `INSERT INTO audit_logs (at, action, target_type, target_id, actor, detail, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)`,
    when, action, targetType, targetId, actor, detail, prevHash, hash,
  )
  return { id: Number(info.lastInsertRowid), detail, prevHash, hash, hashVersion: 3, at: when, targetType, targetId, actor }
}

/**
 * 校验整条链。返回唯一 reason（若有）、断点、分叉标志与四桶统计。
 */
export function verify(db) {
  const rows = conn(db).all(`SELECT id, at, action, target_type, target_id, actor, detail, prev_hash, hash FROM audit_logs ORDER BY rowid ASC`)
  const buckets = { legacyRecordCount: 0, unparsableCount: 0, nullDetailCount: 0, invalidMarkerCount: 0 }
  const chain = []
  for (const r of rows) {
    const c = classify(r.detail)
    if (c.kind === 'legacy') { buckets.legacyRecordCount += 1; continue }
    if (c.kind === 'null') { buckets.nullDetailCount += 1; continue }
    if (c.kind === 'unparsable') { buckets.unparsableCount += 1; continue }
    if (c.kind === 'invalid-marker') { buckets.invalidMarkerCount += 1; continue }
    chain.push({ ...r, prevId: c.prevId })
  }

  const ids = new Set(chain.map((r) => r.id))
  const byPrevId = new Map()
  for (const r of chain) {
    const k = String(r.prevId)
    byPrevId.set(k, (byPrevId.get(k) ?? 0) + 1)
  }
  // 分叉：同一前驱下有 ≥2 条子记录即 duplicate（两条子分支本身就算分叉，F-04）
  const duplicate = [...byPrevId.entries()].some(([k, n]) => k !== 'null' && n > 1)

  // 按优先级逐一检查；命中即返回（唯一 reason）
  for (let i = 0; i < chain.length; i += 1) {
    const cur = chain[i]
    const prev = i === 0 ? null : chain[i - 1]
    // 1 extra_genesis：非首行却以 GENESIS 作为 prev_hash
    if (i > 0 && cur.prev_hash === GENESIS_HASH) {
      return { ok: false, reason: 'extra_genesis', brokenAt: cur.id, duplicate, buckets }
    }
    // 2 missing_predecessor：prev_id 指向不存在的链行（首行的 prev_id 指向已删除行也算）
    if (cur.prevId !== null && cur.prevId !== undefined && !ids.has(cur.prevId)) {
      return { ok: false, reason: 'missing_predecessor', brokenAt: cur.id, duplicate, buckets }
    }
    // 3 not_adjacent：prev_id 存在但不是紧邻上一行
    if (cur.prevId !== null && cur.prevId !== undefined && prev && cur.prevId !== prev.id) {
      return { ok: false, reason: 'not_adjacent', brokenAt: cur.id, duplicate, buckets }
    }
    // 4 prev_hash_mismatch：与上一行 hash 不一致
    if (prev && cur.prev_hash !== prev.hash) {
      return { ok: false, reason: 'prev_hash_mismatch', brokenAt: cur.id, duplicate, buckets }
    }
    if (!prev && cur.prev_hash !== GENESIS_HASH) {
      return { ok: false, reason: 'prev_hash_mismatch', brokenAt: cur.id, duplicate, buckets }
    }
    // 5 self_hash_mismatch：自身哈希不符（v3 含元数据；v2 含 at；旧行回退 v1）
    // P1-02：v3 优先——把 target_type/target_id/actor 纳入后，改这三列即 self_hash_mismatch。
    // 回退只在"该行元数据全为 NULL"时允许（历史行本来就没有元数据），否则视为被篡改。
    const v3 = selfHashV3(cur.prev_hash, cur.action, cur.at, cur.detail, cur.target_type, cur.target_id, cur.actor)
    const v2 = selfHashV2(cur.prev_hash, cur.action, cur.at, cur.detail)
    const v1 = selfHash(cur.prev_hash, cur.action, cur.detail)
    const noMeta = (cur.target_type ?? null) === null && (cur.target_id ?? null) === null && (cur.actor ?? null) === null
    if (cur.hash === v3) {
      // 新格式，无需回退
    } else if (noMeta && cur.hash === v2) {
      buckets.v2HashCount = (buckets.v2HashCount ?? 0) + 1
    } else if (noMeta && cur.hash === v1) {
      buckets.v1HashCount = (buckets.v1HashCount ?? 0) + 1
    } else {
      return { ok: false, reason: 'self_hash_mismatch', brokenAt: cur.id, duplicate, buckets }
    }
  }
  return { ok: true, reason: null, brokenAt: null, duplicate, buckets }
}

export default Object.freeze({ sha256, buildDetail, selfHash, classify, append, verify, REASONS, DETAIL_MAX, GENESIS_HASH })
