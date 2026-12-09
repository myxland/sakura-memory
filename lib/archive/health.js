/** P2-06 L0 健康检查：只报告，不自动修复。 */
import fs from 'node:fs'
import { openDatabase } from '../db/db.js'
import { catalogFile, listShards, listSegments, listTombstones } from './catalog.js'
import { shardFile, listShardsFromDisk } from './month.js'

export function archiveHealth(mind) {
  const issues = []
  const shards = []
  let catalog = null
  try { catalog = openDatabase({ file: catalogFile(mind), readOnly: true }) } catch { /* ignore */ }
  const rows = catalog ? (() => { try { return catalog.prepare('SELECT * FROM shards ORDER BY period').all() } catch { return [] } finally { catalog.close() } })() : []
  const known = new Map(rows.map((r) => [r.period, r]))
  for (const period of listShardsFromDisk(mind)) {
    if (!known.has(period)) issues.push({ kind: 'shard_not_in_catalog', period })
    const file = shardFile(mind, period)
    let count = 0
    let fts = 0
    let db = null
    try {
      db = openDatabase({ file, readOnly: true })
      count = Number(db.prepare('SELECT COUNT(*) AS c FROM events').get()?.c ?? 0)
      fts = Number(db.prepare('SELECT COUNT(*) AS c FROM events_fts').get()?.c ?? 0)
    } catch { issues.push({ kind: 'shard_unreadable', period }) } finally { try { db?.close() } catch { /* ignore */ } }
    const meta = known.get(period)
    if (meta && Number(meta.count) !== count) issues.push({ kind: 'count_mismatch', period, catalog: Number(meta.count), actual: count })
    if (fts !== count) issues.push({ kind: 'fts_mismatch', period, events: count, fts })
    shards.push({ period, exists: fs.existsSync(file), count, fts, catalogCount: meta ? Number(meta.count) : null, state: meta?.state ?? 'unknown' })
  }
  for (const r of rows) {
    if (!fs.existsSync(shardFile(mind, r.period)) && r.state !== 'deleted') issues.push({ kind: 'shard_file_missing', period: r.period })
  }
  const segments = listSegments(mind, { limit: 500 })
  const active = segments.filter((s) => s.status === 'active')
  for (const s of active) {
    if (!s.start_id || !s.end_id) issues.push({ kind: 'segment_bad_refs', id: s.id })
  }
  const tombstones = listTombstones(mind)
  for (const t of tombstones) {
    if (String(t.target).startsWith('shard:')) {
      const period = String(t.target).slice(6)
      if (fs.existsSync(shardFile(mind, period))) issues.push({ kind: 'tombstoned_shard_still_exists', period })
    }
  }
  return { ok: issues.length === 0, issues, shards, segments: { total: segments.length, active: active.length }, tombstones: tombstones.length }
}
