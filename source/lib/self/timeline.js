/**
 * 关系时间轴与"去年今天"。
 * 只读已有事件/记忆，不新建事实。
 */
export function timelineFor(db, { limit = 30 } = {}) {
  const out = []
  try {
    for (const e of db.prepare('SELECT at, summary, kind FROM person_episodes ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 30)))) {
      out.push({ at: String(e.at), kind: String(e.kind ?? 'event'), text: String(e.summary ?? '').slice(0, 160), source: 'episode' })
    }
  } catch { /* ignore */ }
  try {
    for (const m of db.prepare("SELECT COALESCE(occurred_at, created_at) AS at, gist, memory_type FROM memories WHERE lifecycle != 'deleted' AND gist IS NOT NULL ORDER BY at DESC LIMIT ?").all(Math.max(1, Math.min(100, Number(limit) || 30)))) {
      out.push({ at: String(m.at), kind: String(m.memory_type ?? 'memory'), text: String(m.gist).slice(0, 160), source: 'memory' })
    }
  } catch { /* ignore */ }
  out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return out.slice(0, Math.max(1, Math.min(100, Number(limit) || 30)))
}

/** 去年今天：同月同日、但不是今年。 */
export function onThisDay(db, { nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const fmt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: '2-digit', day: '2-digit' }).format(new Date(d))
  const md = fmt(now)
  const year = new Date(now).getUTCFullYear()
  const out = []
  try {
    for (const m of db.prepare("SELECT COALESCE(occurred_at, created_at) AS at, gist FROM memories WHERE lifecycle != 'deleted' AND gist IS NOT NULL").all()) {
      const t = Date.parse(m.at)
      if (!Number.isFinite(t)) continue
      if (fmt(t) === md && new Date(t).getUTCFullYear() < year) out.push({ at: m.at, text: String(m.gist).slice(0, 160) })
    }
  } catch { /* ignore */ }
  try {
    for (const e of db.prepare('SELECT at, summary FROM person_episodes').all()) {
      const t = Date.parse(e.at)
      if (!Number.isFinite(t)) continue
      if (fmt(t) === md && new Date(t).getUTCFullYear() < year) out.push({ at: e.at, text: String(e.summary).slice(0, 160) })
    }
  } catch { /* ignore */ }
  return out.slice(0, 10)
}
