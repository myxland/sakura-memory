/**
 * 每周摘要：一页看完她这周的变化。
 * 只统计事实，不调用模型。
 */
export function weeklyDigest(db, { nowMs, days = 7, name = '她' } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const since = new Date(now - Math.max(1, Number(days) || 7) * 86400 * 1000).toISOString()
  const out = { name, days, memories: 0, episodes: 0, persons: [], top: [], status: '', reminders: 0 }
  try { out.memories = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted' AND created_at >= ?").get(since)?.c ?? 0) } catch { /* ignore */ }
  try { out.episodes = Number(db.prepare('SELECT COUNT(*) AS c FROM person_episodes WHERE at >= ?').get(since)?.c ?? 0) } catch { /* ignore */ }
  try { out.persons = db.prepare('SELECT name, COUNT(*) AS c FROM person_memories pm JOIN persons p ON p.id = pm.person_id GROUP BY p.id ORDER BY c DESC LIMIT 3').all().map((x) => String(x.name)) } catch { /* ignore */ }
  try { out.top = db.prepare('SELECT gist FROM memories WHERE lifecycle != \'deleted\' AND created_at >= ? AND gist IS NOT NULL ORDER BY created_at DESC LIMIT 3').all(since).map((x) => String(x.gist).slice(0, 40)) } catch { /* ignore */ }
  try { out.status = String(db.prepare("SELECT v FROM meta WHERE k = 'status.v1'").get()?.v ?? '') } catch { /* ignore */ }
  const line = [out.memories ? `记下 ${out.memories} 件事` : '没记什么大事', out.episodes ? `${out.episodes} 段共同经历` : '', out.persons.length ? `常提到 ${out.persons.join('、')}` : '', out.top.length ? `最近在说：${out.top[0]}` : ''].filter(Boolean).join('；')
  return { ok: true, ...out, text: line + '。' }
}
