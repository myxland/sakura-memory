/** v50 三路混合召回：lexical / entity / semantic 的 RRF 融合。 */
export const RRF_K = 60

export function rrf(lists = [], { k = RRF_K } = {}) {
  const scores = new Map()
  const first = new Map()
  for (const list of lists) {
    ;(list ?? []).forEach((row, rank) => {
      const id = String(typeof row === 'string' ? row : row?.id ?? '')
      if (!id) return
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1))
      if (!first.has(id)) first.set(id, row)
    })
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id, score]) => ({ ...(typeof first.get(id) === 'string' ? { id } : first.get(id)), id, rrf: Number(score.toFixed(6)) }))
}

export function fuseHits({ lexical = [], entity = [], semantic = [] } = {}, { limit = 20 } = {}) {
  return rrf([lexical, entity, semantic]).slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))
}
