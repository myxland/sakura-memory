/** P1-9 按人主动联系：只做开关与决策，不直接投递。 */
const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensureProactiveTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS person_proactive (
    person_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    min_gap_ms INTEGER NOT NULL DEFAULT 14400000,
    max_per_day INTEGER NOT NULL DEFAULT 2,
    last_contact_at TEXT,
    day TEXT,
    count_today INTEGER NOT NULL DEFAULT 0,
    target_kind TEXT NOT NULL DEFAULT 'none',
    target_ref TEXT
  )`)
  try { const cols = db.prepare('PRAGMA table_info(person_proactive)').all().map((x) => x.name); if (!cols.includes('target_kind')) db.exec("ALTER TABLE person_proactive ADD COLUMN target_kind TEXT NOT NULL DEFAULT 'none'"); if (!cols.includes('target_ref')) db.exec('ALTER TABLE person_proactive ADD COLUMN target_ref TEXT') } catch { /* ignore */ }
}

export function setPersonProactive(db, personId, { enabled = false, minGapMs = 4 * 3600 * 1000, maxPerDay = 2, targetKind = 'none', targetRef = null } = {}) {
  ensureProactiveTable(db)
  try {
    const kind = ['current', 'card', 'none'].includes(targetKind) ? targetKind : 'none'
    db.prepare('INSERT INTO person_proactive(person_id, enabled, min_gap_ms, max_per_day, target_kind, target_ref) VALUES(?,?,?,?,?,?) ON CONFLICT(person_id) DO UPDATE SET enabled = excluded.enabled, min_gap_ms = excluded.min_gap_ms, max_per_day = excluded.max_per_day, target_kind = excluded.target_kind, target_ref = excluded.target_ref').run(String(personId), enabled ? 1 : 0, Math.max(60000, Number(minGapMs) || 4 * 3600 * 1000), Math.max(1, Math.min(10, Number(maxPerDay) || 2)), kind, targetRef == null ? null : String(targetRef).slice(0, 120))
    return { ok: true }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function personProactiveStatus(db, personId, { nowMs, lastContactAt = 0 } = {}) {
  ensureProactiveTable(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  try {
    const row = db.prepare('SELECT * FROM person_proactive WHERE person_id = ?').get(String(personId))
    if (!row) return { ok: true, enabled: false, should: false, reason: 'not_configured', target: { kind: 'none', ref: null } }
    if (!row.enabled) return { ok: true, enabled: false, should: false, reason: 'disabled', target: { kind: row.target_kind ?? 'none', ref: row.target_ref ?? null } }
    const count = row.day === day ? Number(row.count_today ?? 0) : 0
    if (count >= Number(row.max_per_day ?? 2)) return { ok: true, enabled: true, should: false, reason: 'daily_cap', count, target: { kind: row.target_kind ?? 'none', ref: row.target_ref ?? null } }
    const last = Math.max(Number(lastContactAt) || 0, Date.parse(row.last_contact_at || '') || 0)
    if (last && now - last < Number(row.min_gap_ms ?? 4 * 3600 * 1000)) return { ok: true, enabled: true, should: false, reason: 'min_gap', gapMs: now - last, target: { kind: row.target_kind ?? 'none', ref: row.target_ref ?? null } }
    return { ok: true, enabled: true, should: true, reason: 'ok', count, target: { kind: row.target_kind ?? 'none', ref: row.target_ref ?? null } }
  } catch (error) { return { ok: false, enabled: false, should: false, reason: error.message } }
}

export function notePersonContact(db, personId, { nowMs } = {}) {
  ensureProactiveTable(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  try {
    const row = db.prepare('SELECT day, count_today FROM person_proactive WHERE person_id = ?').get(String(personId))
    const count = row?.day === day ? Number(row.count_today ?? 0) : 0
    db.prepare('UPDATE person_proactive SET last_contact_at = ?, day = ?, count_today = ? WHERE person_id = ?').run(nowIso(now), day, count + 1, String(personId))
    return { ok: true, count: count + 1 }
  } catch (error) { return { ok: false, reason: error.message } }
}
