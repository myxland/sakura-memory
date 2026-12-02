/** v54 关系阶段：由关系强度与类型派生，不新增真源。 */
export const STAGES = Object.freeze(['stranger', 'acquaintance', 'familiar', 'close', 'bonded'])

export function stageOf(relation = {}) {
  const s = Number(relation.strength ?? 0.5)
  if (relation.kind === 'rival') return 'rival'
  if (s < 0.25) return 'stranger'
  if (s < 0.45) return 'acquaintance'
  if (s < 0.65) return 'familiar'
  if (s < 0.85) return 'close'
  return 'bonded'
}

export function stageBrief(relations = []) {
  return {
    ok: true,
    items: relations.map((r) => ({ subject: r.label ?? r.subject_ref, kind: r.kind ?? 'friend', strength: Number(r.strength ?? 0.5), stage: stageOf(r) })),
  }
}
