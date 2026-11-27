/** v35 统一图谱：人物、兴趣、地点/事件、价值观，以及它们之间的边。只读。 */
const NODE_TYPES = new Set(['card', 'person', 'interest', 'event', 'value', 'promise', 'place'])

function safeAll(db, sql, ...args) {
  try { return db.prepare(sql).all(...args) } catch { return [] }
}

function parse(text, fallback) {
  try { return JSON.parse(text) } catch { return fallback }
}

export function buildGraph(db, { cardId = '', relations = [], since = 0, types = null } = {}) {
  const nodes = new Map()
  const edges = []
  const addNode = (node) => { if (node?.id && !nodes.has(node.id)) nodes.set(node.id, node) }
  const addEdge = (edge) => { if (edge?.from && edge?.to && edge.from !== edge.to) edges.push(edge) }

  addNode({ id: cardId || 'card', type: 'card', label: '她', weight: 1, meta: {} })

  for (const r of relations ?? []) {
    addNode({ id: String(r.subject_ref ?? r.label), type: 'person', label: r.label ?? r.subject_ref, weight: Number(r.strength ?? 0.5), meta: { kind: r.kind } })
    addEdge({ from: cardId || 'card', to: String(r.subject_ref ?? r.label), type: r.kind ?? 'knows', weight: Number(r.strength ?? 0.5), since: r.updated_at ?? null, evidence: 'relation' })
  }

  for (const p of safeAll(db, 'SELECT id, name, role, status, profile_json, aliases_json FROM persons')) {
    if (String(p.status ?? 'active') === 'merged') continue
    addNode({ id: String(p.id), type: 'person', label: p.name ?? p.id, weight: 0.5, meta: { role: p.role, aliases: parse(p.aliases_json, []), profile: parse(p.profile_json, {}) } })
    if (p.role === 'owner') addEdge({ from: cardId || 'card', to: String(p.id), type: 'owner', weight: 1, evidence: 'owner' })
  }

  for (const x of safeAll(db, "SELECT person_id, item, polarity, intensity, confidence, evidence_refs, created_at FROM person_preferences WHERE status = 'current'")) {
    const id = 'interest:' + String(x.item)
    addNode({ id, type: 'interest', label: String(x.item), weight: Number(x.intensity ?? 0.5), meta: { polarity: x.polarity, confidence: x.confidence } })
    addEdge({ from: String(x.person_id), to: id, type: x.polarity === 'dislike' ? 'dislike' : x.polarity === 'neutral' ? 'neutral' : 'like', weight: Number(x.intensity ?? 0.5), since: x.created_at, evidence: x.evidence_refs ?? '[]' })
  }

  for (const li of safeAll(db, 'SELECT topic, weight, first_seen, last_seen FROM learned_interests')) {
    const id = 'interest:' + String(li.topic)
    addNode({ id, type: 'interest', label: String(li.topic ?? '').slice(0, 40), weight: Number(li.weight ?? 0.5), meta: { learned: true, firstSeen: li.first_seen } })
    addEdge({ from: cardId || 'card', to: id, type: 'learned_about', weight: Number(li.weight ?? 0.5), since: li.first_seen, evidence: 'learned_interest' })
  }

  for (const e of safeAll(db, 'SELECT id, person_id, at, summary, event_refs FROM person_episodes')) {
    const id = 'event:' + String(e.id)
    addNode({ id, type: 'event', label: String(e.summary ?? '').slice(0, 60), weight: 0.5, meta: { at: e.at } })
    addEdge({ from: cardId || 'card', to: id, type: 'experienced', weight: 0.5, since: e.at, evidence: 'episode' })
    if (e.person_id) addEdge({ from: id, to: String(e.person_id), type: 'with', weight: 0.5, since: e.at, evidence: 'episode' })
  }

  for (const c of safeAll(db, 'SELECT id, person_id, note, status, created_at FROM person_conflicts')) {
    if (!c.person_id) continue
    addEdge({ from: cardId || 'card', to: String(c.person_id), type: c.status === 'repaired' ? 'repaired' : 'conflict', weight: 0.6, since: c.created_at, evidence: String(c.note ?? '').slice(0, 80) })
  }

  for (const pl of safeAll(db, 'SELECT id, person_id, name, polarity, intensity, last_seen FROM person_places')) {
    const id = 'place:' + String(pl.id)
    addNode({ id, type: 'place', label: String(pl.name ?? '').slice(0, 30), weight: Number(pl.intensity ?? 0.5), meta: { polarity: pl.polarity, seen: pl.last_seen } })
    addEdge({ from: String(pl.person_id), to: id, type: pl.polarity === 'dislike' ? 'avoids' : 'frequents', weight: Number(pl.intensity ?? 0.5), since: pl.last_seen, evidence: 'place' })
  }

  for (const pr of safeAll(db, "SELECT id, text, due_at, state, person_id, created_at FROM promises WHERE state = 'open'")) {
    const id = 'promise:' + String(pr.id)
    addNode({ id, type: 'promise', label: String(pr.text ?? '').slice(0, 40), weight: 0.6, meta: { dueAt: pr.due_at, state: pr.state } })
    addEdge({ from: cardId || 'card', to: id, type: 'promised', weight: 0.6, since: pr.created_at, evidence: 'promise' })
    if (pr.person_id) addEdge({ from: id, to: String(pr.person_id), type: 'to', weight: 0.6, since: pr.created_at, evidence: 'promise' })
  }

  for (const v of safeAll(db, 'SELECT id, value, weight FROM self_values WHERE active = 1')) {
    const id = 'value:' + String(v.id)
    addNode({ id, type: 'value', label: String(v.value), weight: Number(v.weight ?? 0.5), meta: {} })
    addEdge({ from: cardId || 'card', to: id, type: 'values', weight: Number(v.weight ?? 0.5), evidence: 'self_value' })
  }

  let outNodes = [...nodes.values()]
  let outEdges = edges
  if (since) {
    const cutoff = Number(since)
    outEdges = outEdges.filter((e) => !e.since || Date.parse(e.since) >= cutoff)
    const keep = new Set([cardId || 'card'])
    for (const e of outEdges) { keep.add(e.from); keep.add(e.to) }
    outNodes = outNodes.filter((n) => keep.has(n.id))
  }
  if (Array.isArray(types) && types.length) {
    outNodes = outNodes.filter((n) => n.type === 'card' || types.includes(n.type))
    const keep = new Set(outNodes.map((n) => n.id))
    outEdges = outEdges.filter((e) => keep.has(e.from) && keep.has(e.to))
  }
  return {
    ok: true,
    nodes: outNodes,
    edges: outEdges,
    stats: { nodes: outNodes.length, edges: outEdges.length, byType: outNodes.reduce((m, n) => { m[n.type] = (m[n.type] ?? 0) + 1; return m }, {}) },
  }
}

/** 以卡为中心取 depth 层邻居。 */
export function egoGraph(graph, { depth = 2 } = {}) {
  const center = graph.nodes.find((n) => n.type === 'card')?.id
  if (!center) return graph
  const keep = new Set([center])
  let frontier = new Set([center])
  for (let d = 0; d < Math.max(1, Math.min(3, Number(depth) || 2)); d += 1) {
    const next = new Set()
    for (const e of graph.edges) {
      if (frontier.has(e.from) && !keep.has(e.to)) { next.add(e.to); keep.add(e.to) }
      if (frontier.has(e.to) && !keep.has(e.from)) { next.add(e.from); keep.add(e.from) }
    }
    frontier = next
    if (!next.size) break
  }
  return { ...graph, nodes: graph.nodes.filter((n) => keep.has(n.id)), edges: graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to)) }
}

export { NODE_TYPES }
