/**
 * 表达取舍：不是每轮都要回长文。
 * silent：可以只回一个表情/嗯；short：短接；normal：正常。
 */
export function expressionChoice({ query = '', mood = '', hour = null, gapMs = null } = {}) {
  const q = String(query ?? '').trim()
  const h = Number.isFinite(hour) ? hour : new Date().getHours()
  if (mood === 'low' && q.length <= 8) return 'short'
  if (q.length <= 2) return 'short'
  if (Number.isFinite(gapMs) && gapMs > 24 * 3600 * 1000) return 'normal'
  if (h >= 23 || h < 6) return 'short'
  return 'normal'
}

export function expressionBrief(opts = {}) {
  const c = expressionChoice(opts)
  if (c === 'short') return '【表达】这轮可以很短：一句、一个嗯，或一个表情就够；别硬展开。'
  if (c === 'silent') return '【表达】可以不接话，只回一个表情。'
  return ''
}
