/** P2-04 模型 A/B 评测骨架：两个 runner、同一查询集；缺 provider 明确 blocked。 */
export function evaluateRunner(runner, cases, k = 5) {
  const rows = []
  let rsum = 0
  let msum = 0
  for (const c of cases) {
    const hits = runner(c) ?? []
    const top = hits.slice(0, k)
    const want = new Set((c.expected ?? []).map(String))
    const recall = want.size === 0 ? 0 : [...want].filter((id) => top.includes(id)).length / want.size
    let rr = 0
    for (let i = 0; i < top.length; i += 1) if (want.has(String(top[i]))) { rr = 1 / (i + 1); break }
    rows.push({ query: c.query, got: top, recall, mrr: rr })
    rsum += recall
    msum += rr
  }
  const n = Math.max(1, rows.length)
  return { cases: rows.length, recallAtK: Number((rsum / n).toFixed(4)), mrr: Number((msum / n).toFixed(4)), rows }
}

export function runEmbeddingAB({ a = null, b = null, cases = [], k = 5 } = {}) {
  const missing = []
  if (typeof a?.run !== 'function') missing.push('a')
  if (typeof b?.run !== 'function') missing.push('b')
  if (missing.length) return { ok: false, blocked: 'no-model', missing, note: '需要两个可执行 provider runner；无模型不冒充 A/B' }
  const ra = evaluateRunner(a.run, cases, k)
  const rb = evaluateRunner(b.run, cases, k)
  return {
    ok: true,
    a: { label: a.label ?? 'A', ...ra },
    b: { label: b.label ?? 'B', ...rb },
    delta: { recallAtK: Number((rb.recallAtK - ra.recallAtK).toFixed(4)), mrr: Number((rb.mrr - ra.mrr).toFixed(4)) },
  }
}
