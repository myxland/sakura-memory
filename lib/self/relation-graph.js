/**
 * 关系网：把关系边整理成可画的 nodes/edges。
 * 只读；不推断缺失关系。
 */
export function relationGraph({ relations = [], persons = [], selfName = '你' } = {}) {
  const nodes = new Map()
  const addNode = (id, label, kind) => { if (!nodes.has(id)) nodes.set(id, { id, label: String(label ?? id), kind }) }
  addNode('self', selfName, 'self')
  for (const p of persons) addNode(String(p.id ?? p.name), p.name, 'person')
  const edges = []
  for (const r of relations) {
    const to = String(r.subject_ref ?? r.label ?? '')
    if (!to) continue
    const target = persons.find((p) => String(p.id) === to || String(p.name) === to)
    const id = target ? String(target.id) : to
    addNode(id, target?.name ?? r.label ?? to, 'person')
    edges.push({ from: 'self', to: id, kind: String(r.kind ?? 'friend'), strength: Number(r.strength ?? 0.5) })
  }
  return { nodes: [...nodes.values()], edges }
}
