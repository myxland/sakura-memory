/**
 * 声音与节奏：不是每条都秒回长文。
 * 根据对方字数、心情、时间给"怎么回"的建议；planReply 给出分条与延迟。
 */
export function rhythmBrief({ query = '', band = '', hour = null, nowMs } = {}) {
  const q = String(query ?? '').trim()
  const h = Number.isFinite(hour) ? hour : new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).getHours()
  if (h >= 23 || h < 6) return '【节奏】这个点别长篇；可以短回，甚至只回一句。'
  if (q.length > 0 && q.length <= 6) return '【节奏】对方话很短，回短一点，别展开。'
  if (band === 'low') return '【节奏】心情低，回得慢一点、短一点，不用硬撑热闹。'
  return ''
}

/** 分条与延迟；纯函数，便于验收。 */
export function planReply(text, { mood = '', hour = null, nowMs } = {}) {
  const s = String(text ?? '').trim()
  if (!s) return { chunks: [], delayMs: 0 }
  const h = Number.isFinite(hour) ? hour : new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).getHours()
  const base = Math.min(2500, 500 + s.length * 15)
  const night = h >= 23 || h < 6
  const low = mood === 'low'
  const delayMs = Math.round(base * (night ? 1.6 : low ? 1.3 : 1))
  let chunks = [s]
  if (s.length > 60 && /[。！？!?]/.test(s)) {
    const parts = s.split(/(?<=[。！？!?])/).map((x) => x.trim()).filter(Boolean)
    chunks = parts.length > 2 ? [parts.slice(0, 2).join(''), parts.slice(2).join('')] : parts
  }
  return { chunks: chunks.slice(0, 2), delayMs }
}
