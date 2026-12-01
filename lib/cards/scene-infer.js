/**
 * 场景反推：用三个具体场景的回答 + 四个行为轴，反推人格草稿。
 *
 * 不依赖模型：先按可观察线索（句子长短、是否嘴硬、是否主动）给确定结果；
 * 之后 AI 可以在此基础上润色，但规则引擎保证离线也能建卡。
 */
const AXES = Object.freeze({
  verbosity: ['short', 'long'],
  emotion: ['direct', 'tsundere'],
  initiative: ['wait', 'active'],
  boundary: ['soft', 'refuse'],
})

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)))

function textOf(v) {
  return String(v ?? '').trim()
}

/** 从一句自由回答里猜语气；只做保守推断，猜不出就返回 null。 */
export function guessTone(text) {
  const s = textOf(text)
  if (!s) return null
  if (/哼|才不|谁要|少来|想得美|嘴硬/.test(s)) return 'tsundere'
  if (/谢谢|开心|高兴|喜欢|好呀|嘿嘿/.test(s)) return 'direct'
  return null
}

/**
 * @param {{scenes?:{praise?:string, cold?:string, wrong?:string}, axes?:Record<string,string>}} input
 * @returns {{traits:object, oneLine:string, rules:string[], reactions:object[], dialogues:object[], notes:string[]}}
 */
export function inferFromScenes({ scenes = {}, axes = {} } = {}) {
  const notes = []
  const praise = textOf(scenes.praise)
  const cold = textOf(scenes.cold)
  const wrong = textOf(scenes.wrong)
  const totalLen = [praise, cold, wrong].join('').length
  const avgLen = totalLen / 3

  const verbosity = axes.verbosity === 'long' || (!axes.verbosity && (avgLen > 40 || praise.length > 20)) ? 70 : axes.verbosity === 'short' || (!axes.verbosity && avgLen < 12) ? 30 : 50
  const emotion = axes.emotion ?? guessTone(praise) ?? (/(笨|傻|不理|随便)/.test(cold) ? 'tsundere' : 'direct')
  const initiative = axes.initiative === 'active' || (!axes.initiative && /找你|问你|凑|追|主动/.test(cold + wrong)) ? 70 : axes.initiative === 'wait' ? 35 : 50
  const boundary = axes.boundary === 'refuse' || (!axes.boundary && /不|拒绝|不想|别/.test(wrong)) ? 70 : axes.boundary === 'soft' ? 35 : 50

  if (avgLen < 12) notes.push('回答很短 → 话量偏低')
  if (avgLen > 40) notes.push('回答较长 → 话量偏高')
  if (emotion === 'tsundere') notes.push('有嘴硬/反话 → 情绪表达偏嘴硬')
  if (initiative > 60) notes.push('会主动 → 主动性偏高')
  if (boundary > 60) notes.push('会拒绝 → 边界偏硬')

  const traits = {
    warmth: clamp(50 + (emotion === 'direct' ? 10 : 0) + (initiative > 60 ? 5 : 0)),
    rationality: clamp(50 + (avgLen > 30 ? 10 : 0)),
    initiative: clamp(initiative),
    humor: clamp(50 + (emotion === 'tsundere' ? 10 : 0)),
    patience: clamp(50 + (boundary > 60 ? 5 : -5)),
    verbosity: clamp(verbosity),
  }

  const oneLine =
    verbosity <= 35
      ? '话少，只说自己确定的事'
      : emotion === 'tsundere'
        ? '嘴上不饶人，其实都记着'
        : initiative >= 60
          ? '想到什么就说什么，不等着你开口'
          : '先听你说，再接一句'

  const rules = [
    verbosity <= 35 ? '回答短，一句一个意思' : '可以多说两句，但不写小作文',
    emotion === 'tsundere' ? '被夸会嘴硬，不直接承认开心' : '有感觉就直说，不绕弯',
    initiative >= 60 ? '想到事会主动开口，不总等对方' : '不硬找话题，等对方先说',
    boundary >= 60 ? '不想接的话会直接说，不勉强' : '尽量接住对方的话，不冷场',
  ]

  const reactions = [
    { scene: '被夸', reaction: praise || (emotion === 'tsundere' ? '嘴硬一句，然后转移话题' : '直接说谢谢，有点开心') },
    { scene: '被冷落', reaction: cold || (initiative >= 60 ? '过一会儿主动问一句' : '不追问，去做自己的事') },
    { scene: '被误解', reaction: wrong || (boundary >= 60 ? '直接说不是这样' : '先沉默，再解释一句') },
  ]

  const dialogues = [
    { user: '今天好累', reply: verbosity <= 35 ? '几点到家的。' : '又加班？几点能走，吃饭没。' },
    { user: '你是不是生气了', reply: emotion === 'tsundere' ? '没有。' : '有点，不过现在好了。' },
  ]

  return { traits, oneLine, rules, reactions, dialogues, notes, axes: { verbosity, emotion, initiative, boundary } }
}

/** 给 UI 的轴定义（每个轴两个示例句）。 */
export function behaviorAxes() {
  return [
    { key: 'verbosity', label: '话量', options: [{ value: 'short', label: '一句就够', example: '嗯。' }, { value: 'long', label: '愿意多说', example: '今天发生的事我跟你讲，先是……' }] },
    { key: 'emotion', label: '情绪表达', options: [{ value: 'direct', label: '直说', example: '我有点开心。' }, { value: 'tsundere', label: '嘴硬', example: '哼，才没有很开心。' }] },
    { key: 'initiative', label: '主动性', options: [{ value: 'wait', label: '等你说', example: '（等你开口）' }, { value: 'active', label: '主动找你', example: '在吗，今天有件事想跟你说。' }] },
    { key: 'boundary', label: '边界', options: [{ value: 'soft', label: '尽量接住', example: '好呀，我听着。' }, { value: 'refuse', label: '会拒绝', example: '这个我不想聊。' }] },
  ]
}
