/** v42 证据防火墙：需要时拒绝无来源/无引用的记忆写入；默认不启用。 */
const TIERS = new Set(['user', 'observation', 'document', 'web', 'model'])

export function evaluateEvidence({ evidence = [] } = {}) {
  const items = (Array.isArray(evidence) ? evidence : []).filter((x) => x && typeof x === 'object')
  const valid = items.filter((x) => TIERS.has(String(x.source ?? '')) && String(x.quote ?? '').trim().length >= 2)
  return {
    ok: valid.length > 0,
    count: valid.length,
    rejected: items.length - valid.length,
    sources: [...new Set(valid.map((x) => String(x.source)))],
    items: valid,
  }
}

export function requireEvidence(args = {}) {
  if (args.requireEvidence !== true) return { ok: true, skipped: true }
  return evaluateEvidence({ evidence: args.evidence })
}
