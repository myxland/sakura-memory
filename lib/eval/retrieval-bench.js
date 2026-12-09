/** P2-04 最小检索评测：FTS 优先；无向量时明确 β=0。 */
export function recallAtK(hits, expected, k = 5) {
  const top = (hits ?? []).slice(0, k).map((h) => String(h.id))
  const want = new Set((expected ?? []).map(String))
  if (want.size === 0) return 0
  let hit = 0
  for (const id of want) if (top.includes(id)) hit += 1
  return hit / want.size
}

export function precisionAtK(hits, expected, k = 5) {
  const top = (hits ?? []).slice(0, k).map((h) => String(h.id))
  if (top.length === 0) return 0
  const want = new Set((expected ?? []).map(String))
  return top.filter((id) => want.has(id)).length / top.length
}

export function reciprocalRank(hits, expected) {
  const want = new Set((expected ?? []).map(String))
  const list = hits ?? []
  for (let i = 0; i < list.length; i += 1) if (want.has(String(list[i].id))) return 1 / (i + 1)
  return 0
}

export function runRetrievalBench(mind, { cases = [], k = 5 } = {}) {
  const rows = []
  let recallSum = 0
  let mrrSum = 0
  let precisionSum = 0
  for (const c of cases) {
    const r = mind.memory.recall({ query: String(c.query ?? ''), k, recordAccess: false })
    const hits = r.data?.hits ?? []
    const recall = recallAtK(hits, c.expected, k)
    const mrr = reciprocalRank(hits, c.expected)
    const precision = precisionAtK(hits, c.expected, k)
    recallSum += recall
    mrrSum += mrr
    precisionSum += precision
    rows.push({ query: c.query, expected: c.expected ?? [], got: hits.map((h) => h.id), recall, mrr, precision, sem: r.data?.trace?.sem ?? null })
  }
  const n = rows.length || 1
  return {
    ok: true,
    cases: rows.length,
    k,
    recallAtK: Number((recallSum / n).toFixed(4)),
    mrr: Number((mrrSum / n).toFixed(4)),
    precisionAtK: Number((precisionSum / n).toFixed(4)),
    falsePositiveRate: Number((1 - precisionSum / n).toFixed(4)),
    vectorEnabled: rows.some((x) => x.sem?.enabled === true),
    betaZero: rows.every((x) => !x.sem?.enabled),
    coverage: mind.store?.vectorCoverage ? mind.store.vectorCoverage() : null,
    rows,
  }
}
