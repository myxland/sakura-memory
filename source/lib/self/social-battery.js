/** v35 社交电量：互动消耗、时间恢复、可查历史。 */
const DAY = 86400000

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS social_battery (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value REAL NOT NULL DEFAULT 0.8,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS social_battery_log (
    at TEXT PRIMARY KEY,
    value REAL NOT NULL,
    delta REAL NOT NULL
  )`)
}

export function socialBatteryState(db, { nowMs, recoverPerHour = 0.04 } = {}) {
  ensure(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let row = null
  try { row = db.prepare('SELECT value, updated_at FROM social_battery WHERE id = 1').get() } catch { row = null }
  const base = row ? Number(row.value) : 0.8
  const last = row ? Date.parse(row.updated_at) : now
  const hours = Number.isFinite(last) ? Math.max(0, (now - last) / 3600000) : 0
  const value = Math.max(0, Math.min(1, base + hours * Math.max(0, Number(recoverPerHour) || 0)))
  try { db.prepare('INSERT INTO social_battery(id, value, updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(value, new Date(now).toISOString()) } catch { /* ignore */ }
  let log = []
  try { log = db.prepare('SELECT at, value, delta FROM social_battery_log ORDER BY at DESC LIMIT 30').all().reverse() } catch { log = [] }
  return { ok: true, value: Number(value.toFixed(3)), recovered: Number((value - base).toFixed(3)), hours: Number(hours.toFixed(2)), log }
}

export function touchSocialBattery(db, { delta = -0.02, nowMs } = {}) {
  ensure(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const st = socialBatteryState(db, { nowMs: now })
  const d = Number(delta)
  const next = Math.max(0, Math.min(1, Number(st.value) + (Number.isFinite(d) ? d : 0)))
  try {
    db.prepare('INSERT INTO social_battery(id, value, updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(next, new Date(now).toISOString())
    db.prepare('INSERT OR REPLACE INTO social_battery_log(at, value, delta) VALUES(?,?,?)').run(new Date(now).toISOString(), next, Number((next - st.value).toFixed(3)))
    return { ok: true, value: Number(next.toFixed(3)) }
  } catch (error) { return { ok: false, reason: error.message } }
}
