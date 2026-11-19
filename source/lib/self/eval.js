/**
 * 轻量评测：给一段对话/回复样本打分，用于长期观察，不替代人工。
 */
export function evaluateReplies(samples = []) {
  const list = (Array.isArray(samples) ? samples : []).map((s) => String(s ?? '').trim()).filter(Boolean)
  if (!list.length) return { ok: true, count: 0, avgChars: 0, repeatRate: 0, questionRate: 0, score: 0 }
  const avgChars = Math.round(list.reduce((n, s) => n + s.length, 0) / list.length)
  const heads = list.map((s) => s.slice(0, 4))
  const repeats = heads.length - new Set(heads).size
  const questions = list.filter((s) => /[？?]/.test(s)).length
  const repeatRate = repeats / list.length
  const questionRate = questions / list.length
  let score = 100
  if (avgChars > 80) score -= 15
  if (repeatRate > 0.3) score -= Math.round(repeatRate * 40)
  if (questionRate > 0.6) score -= 10
  return { ok: true, count: list.length, avgChars, repeatRate: Math.round(repeatRate * 100) / 100, questionRate: Math.round(questionRate * 100) / 100, score: Math.max(0, score) }
}
