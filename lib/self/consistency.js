/** P2-16 一致性检查：只读，找明显矛盾，不改数据。 */
export function checkConsistency(db, { nowMs } = {}) {
  const issues = []
  const add = (code, detail, extra = {}) => issues.push({ code, detail: String(detail), ...extra })
  try {
    const traits = db.prepare('SELECT dim, value, core, arc_lo, arc_hi FROM traits').all()
    for (const t of traits) {
      const v = Number(t.value)
      if (Number(t.core) === 1) {
        const changed = db.prepare('SELECT COUNT(*) AS c FROM trait_history WHERE dim = ?').get(t.dim)?.c ?? 0
        if (Number(changed) > 0) add('core_changed', `${t.dim} 是核心维，但存在漂移历史 ${changed} 条`, { dim: t.dim })
      }
      if (Number.isFinite(Number(t.arc_lo)) && v < Number(t.arc_lo) - 1e-9) add('outside_arc', `${t.dim} 当前 ${v} 低于弧线 ${t.arc_lo}`, { dim: t.dim })
      if (Number.isFinite(Number(t.arc_hi)) && v > Number(t.arc_hi) + 1e-9) add('outside_arc', `${t.dim} 当前 ${v} 高于弧线 ${t.arc_hi}`, { dim: t.dim })
    }
  } catch { /* ignore */ }
  try {
    const rows = db.prepare("SELECT person_id, item, polarity FROM person_preferences WHERE status = 'current'").all()
    const map = new Map()
    for (const r of rows) {
      const k = r.person_id + '|' + r.item
      if (!map.has(k)) map.set(k, new Set())
      map.get(k).add(r.polarity)
    }
    for (const [k, set] of map) if (set.has('like') && set.has('dislike')) add('preference_conflict', k.replace('|', '：同一条既喜欢又不喜欢'), { key: k })
  } catch { /* ignore */ }
  try {
    const rows = db.prepare("SELECT person_id, fact_key, COUNT(*) AS c FROM person_facts WHERE status = 'current' GROUP BY person_id, fact_key HAVING c > 1").all()
    for (const r of rows) add('duplicate_fact', `${r.person_id} / ${r.fact_key} 有 ${r.c} 条 current`, { person: r.person_id })
  } catch { /* ignore */ }
  return { ok: issues.length === 0, checkedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), issues }
}
