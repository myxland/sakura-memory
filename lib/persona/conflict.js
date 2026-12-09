/** P-10 人格冲突：旧信念 vs 新事实，底线/规矩 vs 用户要求。只报告，不自动改人格。 */
import { listBeliefs } from './beliefs.js'
import { stripNegation, bigrams } from '../util/text.js'

function terms(text) {
  const s = String(text ?? '')
  const out = new Set()
  for (const w of s.split(/[^\p{L}\p{N}]+/u)) if (w.length >= 2) out.add(w)
  for (const w of bigrams(s)) out.add(w)
  return out
}

export function findPersonaConflicts(db, { text = '', limit = 10 } = {}) {
  const incoming = String(text ?? '').trim()
  if (!incoming) return { ok: false, reason: 'empty' }
  const incTerms = terms(stripNegation(incoming))
  const conflicts = []
  try {
    for (const b of listBeliefs(db, { limit: 50 })) {
      const old = terms(stripNegation(b.text))
      const shared = [...incTerms].filter((x) => old.has(x))
      if (shared.length > 0 && /[不没别非]/.test(incoming) !== /[不没别非]/.test(b.text)) {
        conflicts.push({ kind: 'belief', existing: b.text, incoming, shared, reason: '旧信念与新事实可能相反' })
      }
    }
  } catch { /* ignore */ }
  try {
    const rules = db.prepare("SELECT id, claim FROM self_claims WHERE kind = 'rule' AND status = 'active' LIMIT 50").all()
    for (const r of rules) {
      const ruleTerms = terms(stripNegation(r.claim))
      const hit = [...incTerms].filter((x) => ruleTerms.has(x))
      if (hit.length > 0) conflicts.push({ kind: 'boundary', id: r.id, existing: r.claim, incoming, shared: hit, reason: '可能触碰底线/规矩' })
    }
  } catch { /* ignore */ }
  return { ok: true, conflicts: conflicts.slice(0, Math.max(1, Math.min(50, Number(limit) || 10))), needsUser: conflicts.length > 0 }
}
