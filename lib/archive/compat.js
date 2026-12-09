/** L0 兼容层：旧 UI/API 形状，底层按月 SQLite。 */
import fs from 'node:fs'
import path from 'node:path'
import { appendEvent, getEvent, queryEvents, listShardsFromDisk, shardFile, utcMonth } from './month.js'
import { isTombstoned } from './mutations.js'
export { getEvent } from './month.js'
import { listShards, addTombstone, listTombstones, markShardDeleted, invalidateSegmentsForShard } from './catalog.js'
import { getMeta, setMeta } from '../db/db.js'

function dayRange(day) {
  const d = String(day ?? utcMonth() + '-01').slice(0, 10)
  return { from: d, to: d }
}

export function appendArchive(mind, { role, text, sessionId = '', turnId = '', nowMs, channel = 'chat', kind = 'message', meta = null, allowHistorical = false } = {}) {
  return appendEvent(mind, { role, text, sessionId, turnId, channel, kind, meta, nowMs, allowHistorical })
}

export function readArchiveDay(mind, day = new Date().toISOString().slice(0, 10)) {
  const { from, to } = dayRange(day)
  return queryEvents(mind, { from, to, limit: 200 }).sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)))
}

export function archiveStats(mind, { days = 7 } = {}) {
  const out = []
  for (let i = 0; i < Math.max(1, Math.min(90, Number(days) || 7)); i += 1) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
    const rows = readArchiveDay(mind, day)
    out.push({ day, count: rows.length, chars: rows.reduce((n, r) => n + String(r.text ?? '').length, 0) })
  }
  return out
}

export function findArchive(mind, { sourceRef = '', quote = '', days = 30, personId = '' } = {}) {
  const ref = String(sourceRef ?? '')
  if (ref.startsWith('arc:')) {
    const row = getEvent(mind, ref)
    return row ? [{ ...row, deleted: isTombstoned(mind, ref) }] : []
  }
  if (ref.startsWith('session:')) {
    return queryEvents(mind, { sessionId: ref.slice(8), limit: 200 })
  }
  const q = String(quote ?? '').slice(0, 200)
  if (!q) return []
  const from = new Date(Date.now() - Math.max(1, Number(days) || 30) * 86400000).toISOString().slice(0, 10)
  return queryEvents(mind, { q, personId, from, to: new Date().toISOString().slice(0, 10), limit: 50 })
}

export function listArchiveSessions(mind, { days = 14 } = {}) {
  const since = new Date(Date.now() - Math.max(1, Number(days) || 14) * 86400000).toISOString()
  const map = new Map()
  for (const month of listShardsFromDisk(mind)) {
    const rows = queryEvents(mind, { from: month + '-01', to: month + '-31', limit: 1000 })
    for (const r of rows) {
      const id = String(r.session_id ?? '')
      if (!id || String(r.at) < since) continue
      const cur = map.get(id) ?? { id, count: 0, first: r.at, last: r.at, days: [] }
      cur.count += 1
      if (String(r.at) < String(cur.first)) cur.first = r.at
      if (String(r.at) > String(cur.last)) cur.last = r.at
      map.set(id, cur)
    }
  }
  return [...map.values()].sort((a, b) => String(b.last).localeCompare(String(a.last)))
}

export function readArchiveSession(mind, sessionId, { days = 14 } = {}) {
  if (!sessionId) return []
  return queryEvents(mind, { sessionId, limit: 500 }).reverse()
}

export function getArchiveRetention(mind) {
  try { const n = Number(getMeta(mind.db, 'archive.retention.days.v1', '30')); return Number.isFinite(n) && n > 0 ? n : 30 } catch { return 30 }
}

export function setArchiveRetention(mind, days) {
  const n = Math.max(1, Math.min(3650, Number(days) || 30))
  try { setMeta(mind.db, 'archive.retention.days.v1', String(n)); return { ok: true, keepDays: n } } catch (error) { return { ok: false, reason: error.message } }
}

export function archivePlan(mind, { keepDays = getArchiveRetention(mind), nowMs = Date.now() } = {}) {
  const cutoff = new Date(Number(nowMs) - Math.max(1, Number(keepDays) || 30) * 86400000).toISOString().slice(0, 7)
  return listShardsFromDisk(mind).map((period) => {
    const file = shardFile(mind, period)
    let bytes = 0
    try { bytes = fs.statSync(file).size } catch { /* ignore */ }
    const meta = listShards(mind).find((x) => x.period === period)
    return { day: period, bytes, old: period < cutoff, count: Number(meta?.count ?? 0) }
  })
}

export function deleteArchiveDay(mind, period, { confirm = '' } = {}) {
  if (confirm !== 'DELETE') return { ok: false, reason: 'confirm_required' }
  const p = String(period ?? '')
  if (!/^\d{4}-\d{2}$/.test(p)) return { ok: false, reason: 'bad_period' }
  const file = shardFile(mind, p)
  try {
    let removed = 0
    if (fs.existsSync(file)) { fs.unlinkSync(file); removed += 1 }
    addTombstone(mind, { target: 'shard:' + p, reason: 'delete' })
    markShardDeleted(mind, p)
    invalidateSegmentsForShard(mind, p)
    if (p !== utcMonth()) { try { appendEvent(mind, { role: 'system', kind: 'system', text: 'system:delete_done', meta: { system: 'delete_done', ref: 'shard:' + p }, channel: 'system', nowMs: Date.now() }) } catch { /* audit best effort */ } }
    return { ok: true, day: p, removed, invalidatedSegments: true }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function trimArchive(mind, { keepDays = getArchiveRetention(mind), confirm = '', nowMs } = {}) {
  if (confirm !== 'DELETE') return { ok: false, reason: 'confirm_required' }
  const plan = archivePlan(mind, { keepDays, nowMs })
  const removed = []
  for (const x of plan) if (x.old) { const r = deleteArchiveDay(mind, x.day, { confirm: 'DELETE' }); if (r.ok) removed.push(x.day) }
  return { ok: true, keepDays, removed, remaining: listShardsFromDisk(mind) }
}

export function archiveTombstones(mind) { return listTombstones(mind) }
