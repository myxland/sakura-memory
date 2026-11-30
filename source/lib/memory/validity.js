/** v42 时间效度：未生效 / 生效 / 过期 三态，不把三者混成布尔。 */
export function validityOf(memory = {}, nowMs = Date.now()) {
  const from = memory.valid_from ? Date.parse(memory.valid_from) : null
  const until = memory.valid_until ? Date.parse(memory.valid_until) : null
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (from !== null && Number.isFinite(from) && now < from) return 'not_yet'
  if (until !== null && Number.isFinite(until) && now >= until) return 'expired'
  if ((from !== null && !Number.isFinite(from)) || (until !== null && !Number.isFinite(until))) return 'unknown'
  return 'active'
}

export function selectByValidity(items = [], { nowMs = Date.now(), include = ['active'] } = {}) {
  const allow = new Set(Array.isArray(include) ? include : ['active'])
  return (Array.isArray(items) ? items : []).filter((x) => allow.has(validityOf(x, nowMs)))
}
