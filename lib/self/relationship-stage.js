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

export function roleOf(relation = '') {
  const s = String(relation ?? '')
  if (/男朋友|女朋友|恋人|爱人|伴侣/.test(s)) return 'beloved'
  if (/妈妈|爸爸|哥哥|姐姐|妹妹|弟弟|堂姐|堂妹|家人|父母/.test(s)) return 'family'
  if (/同事|同学|搭档/.test(s)) return 'colleague'
  if (/对手|敌人| rival/i.test(s)) return 'rival'
  return 'friend'
}

export function stageFromText(relation = '') {
  const s = String(relation ?? '')
  if (/两年|多年|一直|发小|从小|家人|男朋友|女朋友/.test(s)) return 'bonded'
  if (/熟|常|朋友|同学|同事/.test(s)) return 'familiar'
  return 'acquaintance'
}

export function stageBrief(relations = []) {
  return {
    ok: true,
    items: relations.map((r) => ({ subject: r.label ?? r.subject_ref, kind: r.kind ?? 'friend', strength: Number(r.strength ?? 0.5), stage: stageOf(r), role: roleOf(r.kind ?? '') })),
  }
}
