/** v39 记忆写入层：contextual / knowledge / structural / self，按层要求复核。 */
export const MEMORY_LEVELS = Object.freeze(['contextual', 'knowledge', 'structural', 'self'])

export const REVIEW_REQUIREMENTS = Object.freeze({
  contextual: [],
  knowledge: ['reflect'],
  structural: ['reflect', 'verify'],
  self: ['reflect', 'verify', 'human'],
})

export function normalizeLevel(level) {
  return MEMORY_LEVELS.includes(String(level)) ? String(level) : 'contextual'
}

export function parseReviews(input) {
  if (Array.isArray(input)) return [...new Set(input.map((x) => String(x).trim()).filter(Boolean))]
  return [...new Set(String(input ?? '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean))]
}

export function checkWriteGate({ level = 'contextual', reviews = [] } = {}) {
  const lv = normalizeLevel(level)
  const required = REVIEW_REQUIREMENTS[lv]
  const got = parseReviews(reviews)
  const missing = required.filter((x) => !got.includes(x))
  return { ok: missing.length === 0, level: lv, required, reviews: got, missing }
}
