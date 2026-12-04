/** v59 卡片资料：结构化读取 + 关键词检索 + 可选向量。 */
export function contextChunks(card = {}) {
  const out = []
  const world = String(card.world ?? '').trim()
  if (world) for (const [i, p] of world.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).entries()) out.push({ id: 'world:' + i, section: 'world', text: p })
  for (const [i, r] of (card.routine ?? []).entries()) out.push({ id: 'routine:' + i, section: 'routine', text: String(r.from ?? '') + '-' + String(r.to ?? '') + ' ' + String(r.doing ?? '') })
  for (const [i, x] of (card.goals ?? []).entries()) out.push({ id: 'goal:' + i, section: 'goals', text: String(x) })
  for (const [i, x] of (card.fears ?? []).entries()) out.push({ id: 'fear:' + i, section: 'fears', text: String(x) })
  for (const [i, x] of (card.boundaries ?? []).entries()) out.push({ id: 'boundary:' + i, section: 'boundaries', text: String(x) })
  return out
}

function grams(s, n = 2) {
  const x = String(s ?? '').replace(/\s+/g, '')
  const out = new Set()
  for (let i = 0; i < x.length - n + 1; i += 1) out.add(x.slice(i, i + n))
  return out
}

export function searchContext(card = {}, query = '', { limit = 5 } = {}) {
  const text = String(query ?? '')
  if (/作息|几点|在干嘛|现在在|这个点/.test(text)) return contextChunks(card).filter((c) => c.section === 'routine').slice(0, limit).map((c) => ({ ...c, score: 1 }))
  if (/世界|地点|在哪|场景|这个地方/.test(text)) return contextChunks(card).filter((c) => c.section === 'world').slice(0, limit).map((c) => ({ ...c, score: 1 }))
  const q = grams(query)
  const all = contextChunks(card).map((c) => {
    const g = grams(c.text)
    let hit = 0
    for (const x of q) if (g.has(x)) hit += 1
    return { ...c, score: q.size ? hit / q.size : 0 }
  })
  return all.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(30, Number(limit) || 5)))
}

export function cardContext(card = {}, { section = 'all', query = '' } = {}) {
  if (query) return { ok: true, query, items: searchContext(card, query) }
  const pick = (k) => (section === 'all' || section === k ? card[k] : undefined)
  return {
    ok: true,
    world: pick('world') ?? '',
    routine: pick('routine') ?? [],
    goals: pick('goals') ?? [],
    fears: pick('fears') ?? [],
    boundaries: pick('boundaries') ?? [],
    triggers: pick('triggers') ?? [],
    knowledge: pick('knowledge') ?? [],
    firstMessage: pick('firstMessage') ?? '',
    alternateGreetings: pick('alternateGreetings') ?? [],
  }
}

export function cosine(a = [], b = []) {
  let dot = 0; let na = 0; let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}
