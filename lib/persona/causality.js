/** P-01 人格因果链：规则/疤/立场/特质变化 → 证据引用。 */
function parseRefs(text) {
  try {
    const x = JSON.parse(text ?? '[]')
    return Array.isArray(x) ? x.map(String) : []
  } catch {
    return String(text ?? '').split(/[\s,，]+/).filter(Boolean)
  }
}

export function personaCausality(db, { limit = 50 } = {}) {
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const items = []
  try {
    const rows = db.prepare("SELECT id, claim, kind, evidence_refs, evidence_count, created_at FROM self_claims WHERE kind IN ('rule','scar','utterance','revise') ORDER BY created_at DESC LIMIT ?").all(n)
    for (const r of rows) {
      const refs = parseRefs(r.evidence_refs)
      items.push({ id: r.id, kind: r.kind, text: String(r.claim ?? '').slice(0, 200), evidence: refs.slice(0, 3), evidence_count: refs.length, at: r.created_at })
    }
  } catch { /* ignore */ }
  try {
    const rows = db.prepare('SELECT id, dim, from_value, to_value, reason, evidence, at FROM trait_history ORDER BY at DESC LIMIT ?').all(n)
    for (const r of rows) {
      const refs = parseRefs(r.evidence)
      items.push({ id: r.id, kind: 'trait', text: `${r.dim}: ${r.from_value}→${r.to_value}`, reason: r.reason ?? null, evidence: refs.slice(0, 3), evidence_count: refs.length, at: r.at })
    }
  } catch { /* ignore */ }
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  const missing = items.filter((x) => x.evidence_count === 0)
  return { ok: true, items: items.slice(0, n), coverage: { total: items.length, withEvidence: items.length - missing.length, missing: missing.length } }
}
