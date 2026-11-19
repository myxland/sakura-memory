/**
 * 记得/不记得自测：从当前人物事实出题，用户自己回答。
 * 只出结构化事实，不猜自由文本。
 */
export function quizQuestions(db, { limit = 5 } = {}) {
  const cap = Math.max(1, Math.min(20, Number(limit) || 5))
  try {
    const rows = db.prepare(
      "SELECT p.name AS person, f.fact_key AS k, f.value AS v FROM person_facts f JOIN persons p ON p.id = f.person_id WHERE f.status = 'current' AND f.value IS NOT NULL AND trim(f.value) != '' ORDER BY f.last_seen DESC LIMIT ?"
    ).all(cap)
    return rows.map((r) => ({ person: String(r.person ?? ''), question: String(r.person ?? '') + ' 的 ' + String(r.k ?? '') + ' 是？', answer: String(r.v ?? '') }))
  } catch { return [] }
}
