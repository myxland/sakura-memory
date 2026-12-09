/** P2-06 L0 健康检查：只报告，不自动修复。 */
import fs from 'node:fs'
import { openDatabase } from '../db/db.js'
import { PORT } from '../constants.js'
import { catalogFile, listShards, listSegments, listTombstones } from './catalog.js'
import { shardFile, listShardsFromDisk } from './month.js'

export function archiveHealth(mind, opts = {}) {
  const issues = []
  const shards = []
  const softBytes = Number(opts.softBytes) || PORT.eventsSoftCapBytes
  const hardCount = Number(opts.hardCount) || PORT.eventsHardCapCount
  const warnRatio = Number(opts.warnRatio) || PORT.warnRatio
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
    let bytes = 0
    try { bytes = fs.statSync(file).size } catch { /* ignore */ }
    const meta = known.get(period)
    if (meta && Number(meta.count) !== count) issues.push({ kind: 'count_mismatch', period, catalog: Number(meta.count), actual: count })
    if (fts !== count) issues.push({ kind: 'fts_count_mismatch', period, events: count, fts })
    if (count > 0) {
      let sampleDb = null
      try {
        sampleDb = openDatabase({ file, readOnly: true })
        const row = sampleDb.prepare("SELECT tokens FROM events WHERE tokens != '' LIMIT 1").get()
        const token = String(row?.tokens ?? '').split(' ').filter(Boolean)[0]
        if (token) { const hit = sampleDb.prepare('SELECT rowid FROM events_fts WHERE events_fts MATCH ? LIMIT 1').get('"' + token.replace(/"/g, '') + '"'); if (!hit) issues.push({ kind: 'fts_index_missing', period }) }
      } catch { /* ignore */ } finally { try { sampleDb?.close() } catch { /* ignore */ } }
    }
    shards.push({ period, exists: fs.existsSync(file), bytes, count, fts, catalogCount: meta ? Number(meta.count) : null, state: meta?.state ?? 'unknown' })
  }
  for (const r of rows) {
    if (!fs.existsSync(shardFile(mind, r.period)) && r.state !== 'deleted') issues.push({ kind: 'shard_file_missing', period: r.period })
  }
  const totalBytes = shards.reduce((n, s) => n + Number(s.bytes ?? 0), 0)
  const totalCount = shards.reduce((n, s) => n + Number(s.count ?? 0), 0)
  if (totalBytes >= softBytes * warnRatio) issues.push({ kind: 'capacity_warn', bytes: totalBytes, softBytes, ratio: totalBytes / softBytes })
  if (totalBytes >= softBytes) issues.push({ kind: 'capacity_full', bytes: totalBytes, softBytes })
  if (totalCount >= hardCount * warnRatio) issues.push({ kind: 'count_warn', count: totalCount, hardCount, ratio: totalCount / hardCount })
  if (totalCount >= hardCount) issues.push({ kind: 'count_full', count: totalCount, hardCount })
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
  return { ok: issues.length === 0, issues, shards, features: { monthlyShards: true, historicalSegments: false, dailyView: true, note: '历史月库只读；历史分段（旧日视图）未启用' }, capacity: { bytes: totalBytes, count: totalCount, softBytes, hardCount, warnRatio }, segments: { total: segments.length, active: active.length }, tombstones: tombstones.length }
}

export function rebuildArchiveFts(mind, { period = '' } = {}) {
  const periods = period ? [String(period)] : listShardsFromDisk(mind)
  const out = []
  for (const p of periods) {
    const file = shardFile(mind, p)
    if (!fs.existsSync(file)) { out.push({ period: p, ok: false, reason: 'missing' }); continue }
    let db = null
    try {
      db = openDatabase({ file })
      db.exec("INSERT INTO events_fts(events_fts) VALUES('rebuild')")
      const count = Number(db.prepare('SELECT COUNT(*) AS c FROM events_fts').get()?.c ?? 0)
      out.push({ period: p, ok: true, count })
    } catch (error) { out.push({ period: p, ok: false, reason: error.message }) } finally { try { db?.close() } catch { /* ignore */ } }
  }
  return { ok: out.every((x) => x.ok), items: out }
}
