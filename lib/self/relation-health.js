/**
 * 关系健康度：强度 + 共同经历 + 学习/修复记录，合成 0–1。
 * 不是心理诊断，只是提醒"最近有没有维护"。
 */
export function relationHealth({ relations = [], episodesByPerson = {}, lessonsByPerson = {}, memoriesByPerson = {} } = {}) {
  return relations.map((r) => {
    const key = String(r.subject_ref ?? r.label ?? '')
    const strength = Math.max(0, Math.min(1, Number(r.strength ?? 0.5)))
    const episodes = Number(episodesByPerson[key] ?? 0)
    const lessons = Number(lessonsByPerson[key] ?? 0)
    const memories = Number(memoriesByPerson[key] ?? 0)
    const score = Math.round((strength * 0.6 + Math.min(1, episodes / 5) * 0.2 + Math.min(1, memories / 10) * 0.15 + Math.min(1, lessons / 3) * 0.05) * 100) / 100
    return {
      subject: key,
      label: String(r.label ?? key),
      kind: String(r.kind ?? 'friend'),
      strength,
      episodes,
      lessons,
      memories,
      score,
      band: score >= 0.75 ? '稳' : score >= 0.5 ? '一般' : '需要维护',
    }
  })
}
