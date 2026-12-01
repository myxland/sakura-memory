/** v42 校准建议：只产出建议，不自动写回。 */
export function suggestCalibration({ learned = {}, traits = {} } = {}) {
  const out = []
  for (const x of learned.interests ?? []) {
    const weight = Number(x.weight ?? 0)
    const sources = Array.isArray(x.sources) ? x.sources : []
    if (weight >= 0.8 && sources.length >= 2) out.push({ kind: 'interest', key: x.topic, action: 'consider_core', reason: '高权重且多来源', weight, sources: sources.length })
  }
  for (const x of learned.stances ?? []) {
    const weight = Number(x.weight ?? 0)
    if (weight >= 0.7) out.push({ kind: 'stance', key: x.topic + ' / ' + x.view, action: 'consider_stable', reason: '立场权重高', weight })
  }
  for (const [dim, t] of Object.entries(traits)) {
    const value = Number(t?.value ?? 0)
    if (Math.abs(value) >= 80) out.push({ kind: 'trait', key: dim, action: 'review_arc', reason: '接近弧线边界', value })
  }
  return { ok: true, suggestions: out, write: false, note: '只建议，不自动修改人格或学习层' }
}
