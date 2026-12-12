/** P0-3：同内容记忆合并；保留一条 active，其余 archived+superseded，并写关联。 */
import { withTx } from '../db/db.js'
import { ulid } from '../util/ids.js'
import { decryptField } from './store.js'

function keyOf(r, kek = null) {
  let gist = String(r.gist ?? '')
  try { gist = String(decryptField(gist, kek) ?? gist) } catch { /* plain */ }
  const g = gist.replace(/\s+/g, '').toLowerCase()
  if (g) return 'g:' + g
  return r.content_hash ? 'h:' + r.content_hash : ''
}

export function consolidateMemories(db, { limit = 300, nowMs, kek = null } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let rows = []
  try {
    rows = db.prepare("SELECT id, gist, content_hash, importance, protected, pinned, lifecycle, epistemic_axis, created_at FROM memories WHERE lifecycle IN ('active','dormant') AND review NOT IN ('quarantined','rejected') ORDER BY created_at ASC LIMIT ?").all(Math.max(1, Math.min(1000, Number(limit) || 300)))
  } catch { return { ok: false, error: 'memory_table_missing' } }
  const groups = new Map()
  for (const r of rows) {
    if (Number(r.protected) === 1 || Number(r.pinned) === 1) continue
    const k = keyOf(r, kek)
    if (!k) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r)
  }
  let merged = 0
  const pairs = []
  withTx(db, () => {
    for (const list of groups.values()) {
      if (list.length < 2) continue
      const keep = list[0]
      for (const dup of list.slice(1)) {
        db.prepare("UPDATE memories SET lifecycle = 'archived', epistemic_axis = 'superseded' WHERE id = ?").run(dup.id)
        db.prepare("INSERT OR IGNORE INTO memory_links(parent_id, child_id, at) VALUES(?,?,?)").run(keep.id, dup.id, new Date(now).toISOString())
        try { db.prepare('INSERT INTO memory_events(id, memory_id, at, kind, from_state, to_state, actor, note) VALUES(?,?,?,?,?,?,?,?)').run(`me_${ulid(now)}`, dup.id, new Date(now).toISOString(), 'consolidate', 'active', 'superseded', 'system', 'duplicate_of:' + keep.id) } catch { /* audit optional */ }
        merged += 1
        pairs.push({ keep: keep.id, duplicate: dup.id })
      }
      const maxImportance = Math.max(...list.map((x) => Number(x.importance) || 0))
      try { db.prepare('UPDATE memories SET importance = ?, last_reinforced_at = ? WHERE id = ?').run(Math.min(1, maxImportance), new Date(now).toISOString(), keep.id) } catch { /* ignore */ }
    }
  })
  return { ok: true, scanned: rows.length, merged, pairs }
}
