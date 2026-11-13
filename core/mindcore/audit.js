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

/** 追加一条链式审计行；detail 超限即抛错（不截断） */
export function append(db, { action, payload = '', at } = {}) {
  if (!action || typeof action !== 'string') throw new Error('E_AUDIT_ACTION: action 必填')
  const tail = db.prepare(
    `SELECT hash FROM audit_logs WHERE detail LIKE '{"mc_chain":' || ${CHAIN_VERSION} || '%' ORDER BY rowid DESC LIMIT 1`,
  ).get()
  const prevHash = tail?.hash ?? GENESIS_HASH
  // 前驱只取**链行**的最后一条：旧格式行不参与链，否则混合库首次追加即 missing_predecessor（F-05）
  const prevId = db.prepare(
    `SELECT id FROM audit_logs WHERE detail LIKE '{"mc_chain":' || ${CHAIN_VERSION} || '%' ORDER BY rowid DESC LIMIT 1`,
  ).get()?.id ?? null
  const detail = buildDetail({ prevId, payload })
  if (detail.length > DETAIL_MAX) {
    throw new Error(`E_AUDIT_DETAIL_TOO_LONG: length(detail)=${detail.length} > ${DETAIL_MAX}`)
  }
  const hash = selfHash(prevHash, action, detail)
  const when = at ?? new Date(0).toISOString()
  const info = db.prepare(
    `INSERT INTO audit_logs (at, action, detail, prev_hash, hash) VALUES (?,?,?,?,?)`,
  ).run(when, action, detail, prevHash, hash)
  return { id: Number(info.lastInsertRowid), detail, prevHash, hash }
}

/**
 * 校验整条链。返回唯一 reason（若有）、断点、分叉标志与四桶统计。
 */
export function verify(db) {
  const rows = db.prepare(`SELECT id, action, detail, prev_hash, hash FROM audit_logs ORDER BY rowid ASC`).all()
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
    // 5 self_hash_mismatch：自身哈希不符
    if (cur.hash !== selfHash(cur.prev_hash, cur.action, cur.detail)) {
      return { ok: false, reason: 'self_hash_mismatch', brokenAt: cur.id, duplicate, buckets }
    }
  }
  return { ok: true, reason: null, brokenAt: null, duplicate, buckets }
}

export default Object.freeze({ sha256, buildDetail, selfHash, classify, append, verify, REASONS, DETAIL_MAX, GENESIS_HASH })
