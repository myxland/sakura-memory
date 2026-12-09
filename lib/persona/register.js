/** P-03 关系特定语气：主人/朋友/陌生人/群聊四套，可被卡覆盖。 */
export const REGISTERS = Object.freeze({
  owner: { address: '你', tone: '亲近、放松', maxSentences: 3, allowTease: true, allowInitiative: true, groupWait: false },
  friend: { address: '你', tone: '平等、自然', maxSentences: 3, allowTease: true, allowInitiative: true, groupWait: false },
  stranger: { address: '您', tone: '客气、克制', maxSentences: 2, allowTease: false, allowInitiative: false, groupWait: false },
  group: { address: '大家', tone: '短、让位、不刷屏', maxSentences: 2, allowTease: false, allowInitiative: false, groupWait: true },
})

export function normalizeRegister(kind) {
  const k = String(kind ?? '').toLowerCase()
  if (k === 'owner' || k === 'master' || k === '主人') return 'owner'
  if (k === 'friend' || k === 'close' || k === '朋友') return 'friend'
  if (k === 'group' || k === 'room' || k === '群聊') return 'group'
  return 'stranger'
}

export function resolveRegister({ kind = 'owner', card = null } = {}) {
  const key = normalizeRegister(kind)
  const base = { ...REGISTERS[key] }
  if (card) {
    if (key === 'owner' && card.addressOwner) base.address = String(card.addressOwner).slice(0, 12)
    if (key === 'friend' && card.addressFriend) base.address = String(card.addressFriend).slice(0, 12)
    if (key === 'stranger' && card.relationStranger) base.tone = String(card.relationStranger).slice(0, 80)
    if (key === 'friend' && card.relationClose) base.tone = String(card.relationClose).slice(0, 80)
  }
  return { ok: true, kind: key, ...base }
}

export function registerBrief(opts = {}) {
  const r = resolveRegister(opts)
  const bits = [`称呼：${r.address}`, `语气：${r.tone}`, `最多 ${r.maxSentences} 句`]
  if (r.groupWait) bits.push('群聊先让位，别人说完再接；不刷屏')
  if (!r.allowTease) bits.push('不调侃、不抢话')
  if (!r.allowInitiative) bits.push('不主动展开话题')
  return r.ok ? `【关系语气】${bits.join('；')}。` : ''
}
