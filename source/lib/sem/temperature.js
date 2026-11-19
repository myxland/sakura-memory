/**
 * 记忆温度：热 / 温 / 冷。
 * 冷记忆不主动注入；被线索点到仍能捞回；可归档（dormant）而不是删除。
 */
const DAY = 86400 * 1000

export function temperatureOf(row = {}, { nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const last = Date.parse(row.last_reinforced_at ?? row.last_recalled_at ?? row.created_at ?? '')
  if (!Number.isFinite(last)) return 'cold'
  const days = (now - last) / DAY
  if (days <= 7) return 'hot'
  if (days <= 30) return 'warm'
  return 'cold'
}

/** 统计温度分布，并返回最冷的几条（不含已删除）。 */
export function temperatureReport(db, { nowMs, limit = 10 } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  let rows = []
  try {
    rows = db.prepare("SELECT id, gist, importance, s_strength, created_at, last_reinforced_at FROM memories WHERE lifecycle != 'deleted'").all()
  } catch {
    return { hot: 0, warm: 0, cold: 0, coldest: [] }
  }
  const counts = { hot: 0, warm: 0, cold: 0 }
  const list = rows.map((r) => ({ ...r, temperature: temperatureOf(r, { nowMs: now }) }))
  for (const r of list) counts[r.temperature] += 1
  const coldest = list.filter((r) => r.temperature === 'cold').sort((a, b) => a.importance - b.importance).slice(0, limit)
  return { ...counts, coldest }
}

/** 归档一条冷记忆（dormant，不删）；返回是否改动。 */
export function archiveCold(db, id) {
  try {
    const r = db.prepare("UPDATE memories SET lifecycle = 'dormant' WHERE id = ? AND lifecycle = 'active'").run(String(id))
    return { ok: true, changed: Number(r.changes ?? 0) }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 冷记忆被点到：重新加热（不改变内容）。 */
export function warmMemory(db, id, { nowMs } = {}) {
  try {
    const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
    db.prepare('UPDATE memories SET last_reinforced_at = ? WHERE id = ?').run(at, String(id))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}
