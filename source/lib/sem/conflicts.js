/**
 * 记忆冲突：同一个 fact_key 出现不同 value。
 * 只读检测；解决仍走记忆编辑/遗忘。
 */
export function findConflicts(db, { limit = 20 } = {}) {
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  let rows = []
  try {
    rows = db.prepare(
      "SELECT id, fact_key, value, gist, created_at FROM memories WHERE lifecycle = 'active' AND fact_key IS NOT NULL AND value IS NOT NULL AND epistemic_status NOT IN ('retracted','disputed') ORDER BY fact_key, created_at DESC"
    ).all()
  } catch { return [] }
  const byKey = new Map()
  for (const r of rows) {
    const key = String(r.fact_key)
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(r)
  }
  const out = []
  for (const [key, list] of byKey) {
    const values = new Set(list.map((x) => String(x.value)))
    if (values.size < 2) continue
    out.push({
      factKey: key,
      values: [...values],
      items: list.slice(0, 5).map((x) => ({ id: x.id, value: String(x.value), gist: String(x.gist ?? '').slice(0, 80), at: x.created_at })),
    })
  }
  return out.slice(0, cap)
}
