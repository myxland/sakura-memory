import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { assertNoResurrection } from './security.js'

/**
 * §5.7 归档物理分层（doc:688-694）
 *
 * 契约（文档硬要求）：
 *   · 默认**不迁出**：archived 的正文仍留在主库；只有 `MIND_ARCHIVE_MOVE_BODY=1` 才迁出到 pack 文件
 *   · 每条带 **CRC**；损坏必须**可见**（`corruptEntries`）
 *   · verify / restore / rebuild 三个动作存在
 *   · 验收：100% 命中、IO ≤ 2、quote **逐字节一致**
 */

/** 是否允许把归档正文迁出主库（默认 false —— 文档要求保守） */
export const MOVE_BODY_ENABLED = process.env.MIND_ARCHIVE_MOVE_BODY === '1'

/** 归档包路径：按年月分片 */
export function packPathFor(iso, dir = 'archive') {
  const d = new Date(String(iso))
  const ym = Number.isFinite(d.getTime())
    ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    : 'unknown'
  return path.posix.join(dir, `${ym}.pack`)
}

/** CRC32（不引依赖，表驱动） */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(text) {
  const buf = Buffer.from(String(text ?? ''), 'utf8')
  let c = 0xFFFFFFFF
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8)
  return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0')
}

/**
 * 把某月的 archived 记忆正文写成 pack（JSONL，每条带 crc）。
 * @returns {{ path: string, entries: number, sha256: string }}
 */
export function writePack(db, { month, dir = 'archive', ids = null } = {}) {
  const rows = (() => {
    try {
      const sql = ids && ids.length
        ? `SELECT id, quote, created_at FROM memories WHERE status = 'archived' AND id IN (${ids.map(() => '?').join(',')})`
        : "SELECT id, quote, created_at FROM memories WHERE status = 'archived'"
      return db.prepare(sql).all(...(ids ?? []))
    } catch { return [] }
  })()

  const file = packPathFor(month ?? new Date().toISOString(), dir)
  const lines = rows.map((r) => JSON.stringify({ id: r.id, quote: r.quote ?? '', crc: crc32(r.quote ?? '') }))
  const body = `${lines.join('\n')}${lines.length ? '\n' : ''}`
  const sha256 = crypto.createHash('sha256').update(body).digest('hex')

  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body, 'utf8')

  // 迁出模式：正文落 pack 后从主库清空（默认不迁出）
  if (MOVE_BODY_ENABLED && rows.length) {
    try {
      const st = db.prepare("UPDATE memories SET quote = NULL WHERE id = ? AND status = 'archived'")
      for (const r of rows) st.run(r.id)
    } catch { /* 主库不可写时不阻断 pack 写入 */ }
  }

  return { path: file, entries: rows.length, sha256 }
}

/** 校验 pack：逐条 CRC，返回不可读条目 */
export function verifyPack(file) {
  let body = ''
  try { body = fs.readFileSync(file, 'utf8') } catch { return { ok: false, bad: [{ id: null, reason: 'pack_not_found' }], entries: 0 } }
  const bad = []
  let entries = 0
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    entries += 1
    let rec
    try { rec = JSON.parse(line) } catch { bad.push({ id: null, reason: 'json_invalid' }); continue }
    const want = crc32(rec.quote ?? '')
    if (String(rec.crc) !== want) bad.push({ id: rec.id ?? null, reason: 'crc_mismatch' })
  }
  return { ok: bad.length === 0, bad, entries }
}

/**
 * 从 pack 恢复正文回主库。
 * Q3 裁决：**恢复前必须先读删除墓碑**——已被删除的目标一律拒绝复活（doc:1447）；
 * 读不到墓碑表时 fail-closed（不得默认"未删除"）。
 */
export function restoreFromPack(db, file) {
  let body = ''
  try { body = fs.readFileSync(file, 'utf8') } catch { return { restored: 0, skipped: 0, blocked: [], reason: 'pack_unreadable' } }
  const ids = []
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    try { const r = JSON.parse(line); if (r && r.id !== undefined) ids.push(String(r.id)) } catch { /* 坏行交给下面的 skipped */ }
  }
  const guard = assertNoResurrection(db, ids)
  if (guard.ok !== true) {
    return { restored: 0, skipped: 0, blocked: guard.blocked, reason: guard.reason }
  }
  let restored = 0
  let skipped = 0
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    let rec
    try { rec = JSON.parse(line) } catch { skipped += 1; continue }
    if (String(rec.crc) !== crc32(rec.quote ?? '')) { skipped += 1; continue }
    try {
      db.prepare('UPDATE memories SET quote = ? WHERE id = ?').run(String(rec.quote ?? ''), String(rec.id))
      restored += 1
    } catch { skipped += 1 }
  }
  return { restored, skipped, blocked: [], reason: null }
}

/** restore 之后重建索引（FTS 与 gram 由 memories 重新灌入） */
export function rebuildIndexes(db) {
  let rebuilt = 0
  try {
    db.prepare('DELETE FROM memory_gram').run()
    const rows = db.prepare('SELECT id, gist, quote FROM memories').all()
    // memory_gram 的真实列是 (memory_id, gram, pos)
    const ins = db.prepare('INSERT INTO memory_gram (memory_id, gram, pos) VALUES (?, ?, ?)')
    for (const r of rows) {
      const text = `${r.gist ?? ''}${r.quote ?? ''}`
      let pos = 0
      for (const g of new Set(String(text).slice(0, 200))) {
        try { ins.run(r.id, g, pos); pos += 1; rebuilt += 1 } catch { /* 冲突忽略 */ }
      }
    }
  } catch { /* 表不存在时返回 0 */ }
  return { rebuilt }
}

/** 「存在但不可读」的归档条目（供 mem_stats / diag / deep 展示） */
export function corruptEntries(file) {
  const v = verifyPack(file)
  return v.bad
}

/** 读归档记忆的原文（迁出后从 pack 读；未迁出则从主库读）——用于逐字节比对 */
export function readArchivedQuote(db, id, file = null) {
  const row = (() => {
    try { return db.prepare('SELECT quote FROM memories WHERE id = ?').get(String(id)) } catch { return null }
  })()
  if (row && row.quote !== null && row.quote !== undefined) return String(row.quote)
  if (!file) return null
  let body = ''
  try { body = fs.readFileSync(file, 'utf8') } catch { return null }
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    try {
      const rec = JSON.parse(line)
      if (String(rec.id) === String(id)) return String(rec.quote ?? '')
    } catch { /* 跳过坏行 */ }
  }
  return null
}
