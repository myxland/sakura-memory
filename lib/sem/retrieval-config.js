/** v51 检索 A/B 开关：默认保守，逐路可开。 */
export const RETRIEVAL_DEFAULTS = Object.freeze({
  lexical: true,
  entity: false,
  hybrid: false,
  keyRerank: false,
  semantic: true,
})

export function resolveRetrieval(options = {}) {
  const out = { ...RETRIEVAL_DEFAULTS }
  for (const key of Object.keys(RETRIEVAL_DEFAULTS)) {
    if (typeof options[key] === 'boolean') out[key] = options[key]
  }
  return out
}

export function retrievalFlags(options = {}) {
  const r = resolveRetrieval(options)
  return {
    entityExpansion: r.entity,
    hybrid: r.hybrid,
    keyRerank: r.keyRerank,
    semantic: r.semantic,
  }
}
