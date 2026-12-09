/** P2-13 群体互动：把房间参与者与卡的关系整理成一句“在场感”。 */
import { registerBrief } from '../persona/register.js'

const KIND_LABEL = { family: '家人', beloved: '喜欢的人', partner: '伴侣', friend: '朋友', colleague: '同事', stranger: '陌生人', rival: '对手' }

export function groupContext({ room = null, card = null, relations = [] } = {}) {
  const participants = (room?.participants ?? []).filter(Boolean)
  const others = participants.filter((x) => x !== card?.id)
  const rels = relations ?? []
  const attitudes = others.map((ref) => {
    const r = rels.find((x) => String(x.subject_ref) === String(ref) || String(x.label) === String(ref))
    if (!r) return { ref, label: ref, kind: 'stranger', strength: 0, known: false }
    return { ref, label: r.label ?? ref, kind: r.kind ?? 'friend', strength: Number(r.strength ?? 0.5), known: true }
  })
  const bits = attitudes.map((a) => `${a.label}（${KIND_LABEL[a.kind] ?? a.kind}，${a.strength.toFixed(2)}）`)
  const text = bits.length ? `【在场】${bits.join('；')}。对熟人按关系反应，对陌生人保持客气，不替别人表态。${registerBrief({ kind: 'group' })}` : ''
  return { ok: true, participants, attitudes, text }
}
