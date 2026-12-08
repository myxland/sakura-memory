/**
 * v70 情绪标签层：不新建情绪状态，只把现有六维 PAD+ 状态翻成十类可读情绪。
 *
 * 单一真源：`lib/persona/state.js` 的六维 × 三层状态。
 * 本文件是纯投影，不落盘、不写库；同一轮内可重复计算。
 *
 * 十类不是十个独立数值，而是 PAD+ 的组合读法：
 *   好奇/开心/担心/难过/闷/累/吃醋/生气/惊讶/压力
 * 这样不会出现“两套情绪状态打架”。
 */
export const EMOTION_LABELS = Object.freeze([
  'curious', 'happy', 'worry', 'sad', 'bored', 'spent', 'sour', 'angry', 'surprise', 'stress',
])

export const EMOTION_LABEL_ZH = Object.freeze({
  curious: '好奇', happy: '开心', worry: '担心', sad: '难过', bored: '闷',
  spent: '累', sour: '吃醋', angry: '生气', surprise: '惊讶', stress: '压力',
})

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : 0))
const norm = (v) => clamp((Number(v) + 100) / 2, 0, 100)

/** 把 -100..100 的六维状态投影成 0..100 的十类标签。 */
export function labelsOf(state = {}) {
  const primary = state?.layers?.primary ?? {}
  const social = state?.layers?.social ?? {}
  const bg = state?.layers?.background ?? {}
  const p = (k) => norm(primary[k])
  const s = (k) => norm(social[k])
  const b = (k) => norm(bg[k])
  const pleasure = p('pleasure') * 0.55 + b('pleasure') * 0.25 + s('pleasure') * 0.2
  const arousal = p('arousal') * 0.55 + b('arousal') * 0.25 + s('arousal') * 0.2
  const dominance = p('dominance') * 0.55 + b('dominance') * 0.25 + s('dominance') * 0.2
  const curiosity = p('curiosity') * 0.6 + b('curiosity') * 0.2 + s('curiosity') * 0.2
  const confidence = p('confidence') * 0.5 + b('confidence') * 0.3 + s('confidence') * 0.2
  const connection = p('connection') * 0.5 + b('connection') * 0.2 + s('connection') * 0.3
  const lowMood = 100 - pleasure
  const lowEnergy = 100 - arousal
  return {
    curious: clamp(curiosity * 0.75 + (100 - confidence) * 0.15 + lowMood * 0.1),
    happy: clamp(pleasure * 0.7 + connection * 0.2 + confidence * 0.1),
    worry: clamp(lowMood * 0.45 + lowEnergy * 0.15 + (100 - confidence) * 0.25 + connection * 0.15),
    sad: clamp(lowMood * 0.6 + lowEnergy * 0.2 + (100 - connection) * 0.2),
    bored: clamp(lowEnergy * 0.55 + lowMood * 0.25 + lowMood * 0.2 - curiosity * 0.25),
    spent: clamp(lowEnergy * 0.7 + lowMood * 0.2 + (100 - dominance) * 0.1),
    sour: clamp((100 - connection) * 0.55 + lowMood * 0.25 + (100 - confidence) * 0.2),
    angry: clamp(lowMood * 0.35 + (100 - connection) * 0.25 + dominance * 0.25 + lowEnergy * 0.15),
    surprise: clamp(arousal * 0.55 + curiosity * 0.2 + (100 - dominance) * 0.15 + (100 - confidence) * 0.1),
    stress: clamp((100 - dominance) * 0.3 + lowMood * 0.25 + arousal * 0.2 + (100 - confidence) * 0.25),
  }
}

export function topLabels(state, { n = 3, min = 35 } = {}) {
  const labels = labelsOf(state)
  return Object.entries(labels)
    .filter(([, v]) => v >= min)
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, Math.min(6, Number(n) || 3)))
    .map(([key, value]) => ({ key, zh: EMOTION_LABEL_ZH[key] ?? key, value: Math.round(value) }))
}

export function emotionLabelBrief(state) {
  const top = topLabels(state, { n: 2, min: 40 })
  if (!top.length) return ''
  return '【情绪】' + top.map((x) => x.zh).join('、')
}

/** 测试/诊断用：输出完整十类，不出 prompt。 */
export function labelVector(state) {
  return labelsOf(state)
}
