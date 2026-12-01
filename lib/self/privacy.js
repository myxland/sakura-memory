/**
 * 隐私仪表盘：她存了你什么，按类型/敏感级别汇总。
 */
export function privacyReport(db) {
  const out = { memories: 0, sensitive: 0, persons: 0, facts: 0, episodes: 0, lessons: 0, bySensitivity: {} }
  try {
    out.memories = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted'").get()?.c ?? 0)
    out.sensitive = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted' AND sensitivity IN ('sensitive','restricted')").get()?.c ?? 0)
    for (const r of db.prepare("SELECT sensitivity, COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted' GROUP BY sensitivity").all()) out.bySensitivity[r.sensitivity] = Number(r.c)
  } catch { /* ignore */ }
  try { out.persons = Number(db.prepare('SELECT COUNT(*) AS c FROM persons').get()?.c ?? 0) } catch { /* ignore */ }
  try { out.facts = Number(db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE status = 'current'").get()?.c ?? 0) } catch { /* ignore */ }
  try { out.episodes = Number(db.prepare('SELECT COUNT(*) AS c FROM person_episodes').get()?.c ?? 0) } catch { /* ignore */ }
  try { out.lessons = Number(db.prepare("SELECT COUNT(*) AS c FROM person_lessons WHERE status = 'active'").get()?.c ?? 0) } catch { /* ignore */ }
  return { ok: true, ...out }
}
