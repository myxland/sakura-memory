/** P1-3：记忆关联图；显式 link + 按同一 source_ref 自动关联。 */
import { withTx } from '../db/db.js'

export function linkMemories(db, { parentId, childId, nowMs } = {}) {
  const a = String(parentId ?? ''); const b = String(childId ?? '')
  if (!a || !b || a === b) return { ok: false, error: 'bad_memory_pair' }
  try { db.prepare('INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)').run(a, b, new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()); return { ok: true } } catch (e) { return { ok: false, error: e.message } }
}

export function memoryNeighbors(db, id, { limit = 20 } = {}) {
  const mid = String(id ?? '')
  if (!mid) return []
  try {
    return db.prepare('SELECT parent_id, child_id, at FROM memory_links WHERE parent_id = ? OR child_id = ? ORDER BY at DESC LIMIT ?').all(mid, mid, Math.max(1, Math.min(100, Number(limit) || 20))).map((r) => ({ id: String(r.parent_id) === mid ? r.child_id : r.parent_id, at: r.at }))
  } catch { return [] }
}

export function autoLinkBySource(db, { limit = 200, nowMs } = {}) {
  let rows = []
  try { rows = db.prepare("SELECT id, source_ref FROM memories WHERE source_ref IS NOT NULL AND lifecycle != 'deleted' ORDER BY source_ref, created_at LIMIT ?").all(Math.max(1, Math.min(500, Number(limit) || 200))) } catch { return { ok: false, error: 'memory_table_missing' } }
  const groups = new Map()
  for (const r of rows) { if (!groups.has(r.source_ref)) groups.set(r.source_ref, []); groups.get(r.source_ref).push(r.id) }
  let links = 0
  withTx(db, () => {
    for (const ids of groups.values()) for (let i = 1; i < ids.length; i += 1) {
      try { db.prepare('INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)').run(ids[i - 1], ids[i], new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()); links += 1 } catch { /* ignore */ }
    }
  })
  return { ok: true, scanned: rows.length, links }
}
