/** P0-4：选择后的证据自检：来源存在、与当前话语有支撑关系。 */
const KNOWN = ['arc:', 'memory:', 'episode:', 'promise:', 'conflict:', 'openloop:', 'person:', 'card:', 'roommsg:', 'person_impression:', 'state:']

function grams(s) {
  const t = String(s ?? '').replace(/\s+/g, '')
  const out = new Set()
  for (let i = 0; i < t.length - 1; i += 1) out.add(t.slice(i, i + 2))
  return out
}
function overlap(a, b) {
  const A = grams(a); const B = grams(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const x of A) if (B.has(x)) hit += 1
  return hit / Math.max(A.size, B.size)
}

export function checkMentalEvidence(mind, result, { query = '', minScore = 0.12 } = {}) {
  const items = []
  for (const s of result?.states ?? []) {
    const refs = Array.isArray(s.sourceRefs) ? s.sourceRefs : []
    const known = refs.filter((r) => KNOWN.some((p) => String(r).startsWith(p)))
    const score = Number(overlap(query, s.summary).toFixed(4))
    const ok = known.length > 0 && (score >= minScore || s.role === 'required')
    items.push({ id: s.id, slotKey: s.slotKey, refs: known.length, score, ok, role: s.role })
  }
  for (const e of result?.episodes ?? []) {
    const known = String(e.ref ?? '')
    const ok = KNOWN.some((p) => known.startsWith(p)) && e.role !== 'irrelevant'
    items.push({ ref: e.ref, kind: 'episode', refs: ok ? 1 : 0, score: Number(e.score ?? 0), ok, role: e.role })
  }
  const blocked = items.filter((x) => !x.ok)
  return { ok: blocked.length === 0, items, blocked, query: String(query).slice(0, 80) }
}
