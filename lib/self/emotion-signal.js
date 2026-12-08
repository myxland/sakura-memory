/**
 * v70 事件 → 情绪增量：把一轮对话里可识别的信号，映射到唯一六维情绪状态。
 *
 * 不新建状态、不直接写库；调用方拿 deltas 交给现有 `applyEvent`。
 * 只影响呈现参数，不改变事实/权限/召回。
 */
const clamp = (v, lo = -12, hi = 12) => Math.min(hi, Math.max(lo, Number(v) || 0))

const RULES = [
  { re: /谢谢|感谢|辛苦了|真好|喜欢|爱你|想你|可爱|温柔|厉害|棒/, d: { pleasure: 5, connection: 3, confidence: 1 } },
  { re: /对不起|抱歉|我错了|别生气|原谅/, d: { pleasure: 2, connection: 4, dominance: -1 } },
  { re: /生气|烦死|闭嘴|讨厌|滚|别理我|不想理/, d: { pleasure: -6, connection: -4, arousal: 3 } },
  { re: /难过|伤心|委屈|想哭|崩溃|撑不住/, d: { pleasure: -5, connection: 2, arousal: -1 } },
  { re: /累|困|没力气|不想动|加班|熬夜/, d: { arousal: -4, dominance: -1, pleasure: -2 } },
  { re: /怕|担心|焦虑|紧张|怎么办|会不会/, d: { arousal: 3, dominance: -2, connection: 1 } },
  { re: /为什么|怎么会|真的吗|居然|没想到|惊/, d: { curiosity: 4, arousal: 2 } },
  { re: /走开|别管我|不用你|我自己来|别问/, d: { connection: -3, dominance: 2, pleasure: -1 } },
  { re: /陪我|别走|在吗|想我|抱抱|贴贴/, d: { connection: 4, pleasure: 2 } },
]

export function emotionDeltasFromText(text) {
  const s = String(text ?? '').trim()
  if (!s) return {}
  const out = {}
  for (const rule of RULES) {
    if (!rule.re.test(s)) continue
    for (const [k, v] of Object.entries(rule.d)) out[k] = clamp((out[k] ?? 0) + v)
  }
  // 单轮上限，避免一句长文把某一维顶满。
  for (const k of Object.keys(out)) out[k] = clamp(out[k])
  return out
}

export function hasEmotionSignal(text) {
  return Object.keys(emotionDeltasFromText(text)).length > 0
}
