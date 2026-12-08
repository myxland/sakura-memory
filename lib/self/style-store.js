/** v69 风格画像持久化：单行 current + 版本历史。 */
import { randomUUID } from 'node:crypto'
import { analyzeStyle, mergeStyle, styleBrief, styleDrift, normalizeKnobs } from './style-profile.js'

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS style_profiles (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL DEFAULT 1,
    profile_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS style_profile_history (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    profile_json TEXT NOT NULL,
    at TEXT NOT NULL
  )`)
}

export function getStyleProfile(mind) {
  try {
    ensure(mind.db)
    const row = mind.db.prepare("SELECT profile_json FROM style_profiles WHERE id = 'current'").get()
    return row ? JSON.parse(row.profile_json) : null
  } catch { return null }
}

export function saveStyleProfile(mind, profile) {
  try {
    ensure(mind.db)
    const version = Number(profile?.version ?? 1)
    const at = new Date().toISOString()
    mind.db.prepare("INSERT INTO style_profiles(id, version, profile_json, updated_at) VALUES('current', ?, ?, ?) ON CONFLICT(id) DO UPDATE SET version=excluded.version, profile_json=excluded.profile_json, updated_at=excluded.updated_at").run(version, JSON.stringify(profile), at)
    mind.db.prepare("INSERT INTO style_profile_history(id, version, profile_json, at) VALUES(?,?,?,?)").run('style_' + randomUUID(), version, JSON.stringify(profile), at)
    return { ok: true, version }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function learnStyle(mind, { texts = [], source = 'chat', alpha = 0.2, nowMs = Date.now() } = {}) {
  const next = analyzeStyle(texts, { source, nowMs })
  if (!next.samples) return { ok: false, reason: 'no_samples' }
  const old = getStyleProfile(mind)
  const drift = old ? styleDrift(old, next) : 0
  if (old && Number(old.samples) >= 3 && drift > 0.65) return { ok: false, reason: 'style_drift', drift, old, next }
  const merged = mergeStyle(old, next, { alpha })
  const saved = saveStyleProfile(mind, merged)
  return { ok: saved.ok, profile: merged, version: merged.version, brief: styleBrief(merged), drift, reason: saved.reason }
}

export function setStyleKnobs(mind, knobs = {}) {
  const cur = getStyleProfile(mind)
  if (!cur) return { ok: false, reason: 'no_profile' }
  const next = { ...cur, knobs: normalizeKnobs(knobs, cur.knobs), updatedAt: new Date().toISOString() }
  const saved = saveStyleProfile(mind, next)
  return { ok: saved.ok, profile: next, reason: saved.reason }
}

export function rollbackStyle(mind, version) {
  try {
    ensure(mind.db)
    const row = mind.db.prepare('SELECT profile_json FROM style_profile_history WHERE version = ? ORDER BY at DESC LIMIT 1').get(Number(version))
    if (!row) return { ok: false, reason: 'version_not_found' }
    const profile = JSON.parse(row.profile_json)
    return saveStyleProfile(mind, profile)
  } catch (error) { return { ok: false, reason: error.message } }
}
