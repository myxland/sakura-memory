/**
 * 记忆编辑与合并（卡库）。
 * 编辑只改摘要/标题/重要度；合并保留第一条，其余标 deleted 并记证据链。
 */
import { ulid } from '../util/ids.js'
import { snapshotMemory } from './versions.js'

export function editMemory(db, { id, gist, title, importance, detail } = {}) {
  const mid = String(id ?? '')
  if (!mid) return { ok: false, reason: 'missing_id' }
  const row = db.prepare("SELECT id, lifecycle FROM memories WHERE id = ? AND lifecycle != 'deleted'").get(mid)
  if (!row) return { ok: false, reason: 'not_found' }
  const sets = []
  const args = []
  if (gist !== undefined) { sets.push('gist = ?'); args.push(String(gist).slice(0, 300)) }
  if (title !== undefined) { sets.push('title = ?'); args.push(String(title).slice(0, 60)) }
  if (detail !== undefined) { sets.push('detail = ?'); args.push(String(detail).slice(0, 2000)) }
  if (importance !== undefined) { sets.push('importance = ?'); args.push(Math.max(0, Math.min(1, Number(importance) || 0))) }
  if (!sets.length) return { ok: false, reason: 'nothing_to_update' }
  try {
    snapshotMemory(db, mid, { reason: 'edit' })
    db.prepare(`UPDATE memories SET ${sets.join(', ')} WHERE id = ?`).run(...args, mid)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function mergeMemories(db, { ids, title = '', nowMs } = {}) {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 20)
  if (list.length < 2) return { ok: false, reason: 'need_two' }
  const rows = list.map((id) => db.prepare("SELECT id, gist FROM memories WHERE id = ? AND lifecycle != 'deleted'").get(id)).filter(Boolean)
  if (rows.length < 2) return { ok: false, reason: 'not_found' }
  const target = rows[0]
  const gist = rows.map((r) => String(r.gist ?? '')).filter(Boolean).join('；').slice(0, 300)
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  try {
    snapshotMemory(db, target.id, { reason: 'merge' })
    db.prepare('UPDATE memories SET gist = ?, title = COALESCE(NULLIF(?, \'\'), title) WHERE id = ?').run(gist, String(title), target.id)
    for (const r of rows.slice(1)) {
      db.prepare("UPDATE memories SET lifecycle = 'deleted' WHERE id = ?").run(r.id)
      try { db.prepare('INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)').run(target.id, r.id, at) } catch { /* ignore */ }
    }
    return { ok: true, id: target.id, merged: rows.length }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 给新记忆用的 id（避免调用方重复实现）。 */
export function newMemoryId(nowMs) {
  return 'me_' + ulid(nowMs)
}
