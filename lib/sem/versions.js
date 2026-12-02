/** v54 记忆详情与版本快照。编辑/合并前保留旧值，只追加不覆盖。 */
import { ulid } from '../util/ids.js'

export function ensureVersionTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_versions (
    id TEXT PRIMARY KEY,
    memory_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    at TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_memory_versions_mid ON memory_versions(memory_id, at DESC)')
}

export function snapshotMemory(db, memoryId, { reason = 'edit', nowMs } = {}) {
  const id = String(memoryId ?? '')
  if (!id) return { ok: false, reason: 'missing_id' }
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
  if (!row) return { ok: false, reason: 'not_found' }
  ensureVersionTable(db)
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  db.prepare('INSERT INTO memory_versions(id, memory_id, reason, snapshot_json, at) VALUES(?,?,?,?,?)').run('mv_' + ulid(Date.now()), id, String(reason), JSON.stringify(row), at)
  return { ok: true, at }
}

export function listVersions(db, memoryId, { limit = 20 } = {}) {
  ensureVersionTable(db)
  return db.prepare('SELECT id, memory_id, reason, at, snapshot_json FROM memory_versions WHERE memory_id = ? ORDER BY at DESC LIMIT ?').all(String(memoryId), Math.max(1, Math.min(100, Number(limit) || 20)))
}

export function memoryDetail(db, memoryId, { limit = 20 } = {}) {
  const row = db.prepare("SELECT * FROM memories WHERE id = ? AND lifecycle != 'deleted'").get(String(memoryId))
  if (!row) return { ok: false, reason: 'not_found' }
  const versions = listVersions(db, memoryId, { limit })
  let keySentences = []
  try { keySentences = db.prepare('SELECT sentence, topic FROM memory_key_sentences WHERE memory_id = ? ORDER BY rank DESC').all(String(memoryId)) } catch { /* optional */ }
  let persons = []
  try { persons = db.prepare('SELECT p.id, p.name, pm.relation FROM person_memories pm JOIN persons p ON p.id = pm.person_id WHERE pm.memory_id = ?').all(String(memoryId)) } catch { /* optional */ }
  return { ok: true, memory: row, versions: versions.map((v) => ({ ...v, snapshot: JSON.parse(v.snapshot_json) })), keySentences, persons }
}
