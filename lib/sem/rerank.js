/** v50 句子重排与多样性。 */
export function splitSentences(text = '') {
  return String(text ?? '').split(/(?<=[。！？!?；;])\s*|\n+/u).map((x) => x.trim()).filter(Boolean)
}

function grams(text, n = 2) {
  const s = String(text ?? '').replace(/\s+/g, '')
  const out = new Set()
  for (let i = 0; i < s.length - n + 1; i += 1) out.add(s.slice(i, i + n))
  return out
}

export function sentenceScore(query = '', sentence = '') {
  const q = grams(query); const s = grams(sentence)
  if (!q.size || !s.size) return 0
  let hit = 0
  for (const g of q) if (s.has(g)) hit += 1
  return Number((hit / q.size).toFixed(4))
}

export function rerankSentences(query = '', text = '', { limit = 5 } = {}) {
  return splitSentences(text).map((sentence, i) => ({ sentence, score: sentenceScore(query, sentence), index: i })).sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
}

export function diverseSelect(items = [], { limit = 10, groupOf = (x) => x.group ?? 'default', maxPerGroup = 3 } = {}) {
  const out = []; const counts = new Map()
  for (const x of items) {
    const g = String(groupOf(x))
    const n = counts.get(g) ?? 0
    if (n >= maxPerGroup) continue
    counts.set(g, n + 1); out.push(x)
    if (out.length >= limit) break
  }
  return out
}
