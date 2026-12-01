/**
 * 通知操作：稍后 / 忽略。
 * 用 kind+text 生成 key，不依赖具体表 id；只影响通知中心。
 */
import { getMeta, setMeta } from '../db/db.js'
import { listNotices as baseList } from './notices.js'
import { inQuietHours } from './notice-prefs.js'

const KEY = 'notice.snooze.v1'

function map(db) {
  try { const v = JSON.parse(getMeta(db, KEY, '{}') ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} }
}
function save(db, m) { try { setMeta(db, KEY, JSON.stringify(m)); return true } catch { return false } }
function keyOf(x) { return String(x.kind ?? '') + ':' + String(x.text ?? '').slice(0, 80) }

export function listVisibleNotices(db, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const m = map(db)
  const r = baseList(db, { nowMs: now })
  const quiet = inQuietHours(db, { nowMs: now })
  const items = (r.items ?? []).filter((x) => {
    const until = Number(m[keyOf(x)] ?? 0)
    if (until && until > now) return false
    if (quiet && !x.urgent) return false
    return true
  }).map((x) => ({ ...x, key: keyOf(x) }))
  return { ...r, items, quiet, due: items.filter((x) => x.urgent).length }
}

export function snoozeNotice(db, { key, hours = 1, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (!key) return { ok: false, reason: 'missing_key' }
  const m = map(db)
  m[String(key)] = now + Math.max(1, Math.min(72, Number(hours) || 1)) * 3600 * 1000
  return save(db, m) ? { ok: true, until: m[String(key)] } : { ok: false, reason: 'save_failed' }
}

export function dismissNotice(db, { key, nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (!key) return { ok: false, reason: 'missing_key' }
  const m = map(db)
  m[String(key)] = now + 30 * 24 * 3600 * 1000
  return save(db, m) ? { ok: true } : { ok: false, reason: 'save_failed' }
}
