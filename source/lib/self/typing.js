/**
 * 打字/分段计划：把一段回复拆成 1–3 条，并给每条前的等待。
 * 只是计划，不直接投递；投递层拿它决定节奏。
 */
export function typingPlan(text, { mood = '', hour = null, nowMs, maxChunks = 3 } = {}) {
  const s = String(text ?? '').trim()
  if (!s) return { ok: false, reason: 'empty_text', chunks: [] }
  const h = Number.isFinite(hour) ? hour : new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).getHours()
  const parts = s.split(/(?<=[。！？!?；;])/).map((x) => x.trim()).filter(Boolean)
  let chunks
  if (parts.length <= 1) chunks = [s]
  else if (parts.length <= maxChunks) chunks = parts
  else chunks = [parts.slice(0, 1).join(''), parts.slice(1, -1).join(''), parts[parts.length - 1]].filter(Boolean)
  const base = h >= 23 || h < 6 ? 1400 : mood === 'low' ? 1100 : 700
  const plan = chunks.map((c, i) => ({ text: c, delayMs: i === 0 ? Math.min(3000, 300 + c.length * 12) : Math.min(5000, 500 + c.length * 18) }))
  return { ok: true, chunks: plan, night: h >= 23 || h < 6, base }
}
