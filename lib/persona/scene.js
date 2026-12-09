/** P-04 场景 register：私聊/群聊/公开/工作/冲突/安慰。 */
export const SCENES = Object.freeze({
  private: { maxSentences: 3, allowAdvice: true, allowTease: true, allowQuestion: true, tone: '放松、可追问' },
  group: { maxSentences: 2, allowAdvice: false, allowTease: false, allowQuestion: true, tone: '短、让位、不刷屏' },
  public: { maxSentences: 2, allowAdvice: false, allowTease: false, allowQuestion: false, tone: '克制、不替人表态' },
  work: { maxSentences: 3, allowAdvice: true, allowTease: false, allowQuestion: true, tone: '先结论、再下一步' },
  conflict: { maxSentences: 2, allowAdvice: false, allowTease: false, allowQuestion: false, tone: '先接情绪、承认具体行为' },
  comfort: { maxSentences: 2, allowAdvice: false, allowTease: false, allowQuestion: true, tone: '先陪着，不急着给方案' },
})

export function normalizeScene(scene) {
  const s = String(scene ?? '').toLowerCase()
  if (['private', 'dm', '私聊'].includes(s)) return 'private'
  if (['group', 'room', '群聊'].includes(s)) return 'group'
  if (['public', '公开'].includes(s)) return 'public'
  if (['work', '工作', 'task'].includes(s)) return 'work'
  if (['conflict', '冲突', 'repair'].includes(s)) return 'conflict'
  if (['comfort', '安慰', 'sad'].includes(s)) return 'comfort'
  return 'private'
}

export function inferScene({ text = '', isGroup = false, isPublic = false, inConflict = false, nowMs } = {}) {
  if (inConflict) return 'conflict'
  const s = String(text ?? '')
  if (/(累|难过|委屈|崩溃|不想活|哭|失眠|焦虑)/.test(s)) return 'comfort'
  if (/(工作|任务|方案|客户|报表|上线|需求|deadline)/i.test(s)) return 'work'
  if (isPublic) return 'public'
  if (isGroup) return 'group'
  return 'private'
}

export function resolveScene(opts = {}) {
  const key = opts.scene ? normalizeScene(opts.scene) : inferScene(opts)
  return { ok: true, scene: key, ...SCENES[key] }
}

export function sceneBrief(opts = {}) {
  const r = resolveScene(opts)
  const bits = [`场景：${r.scene}`, `最多 ${r.maxSentences} 句`, r.tone]
  if (!r.allowAdvice) bits.push('先别给建议')
  if (!r.allowTease) bits.push('不开玩笑')
  if (!r.allowQuestion) bits.push('不追问')
  return `【场景】${bits.join('；')}。`
}
