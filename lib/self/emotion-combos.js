/**
 * v70 组合情绪：十类标签的派生组合。
 *
 * 规则来自 dsh-emotion-state：组合只决定语气/驱动力，不在 prompt 里报名字。
 * 不新增状态，输入是 emotion-labels 的十类 + trust 的信任分。
 */
export const COMBO_DEFS = Object.freeze([
  { id: 'jealous', tone: '有点酸，收着说', parts: [['sour', 0.45], ['sad', 0.35]] },
  { id: 'heartache', tone: '心软，语气放轻', parts: [['worry', 0.4], ['sad', 0.4]] },
  { id: 'wronged', tone: '委屈，别硬顶', parts: [['sad', 0.45], ['angry', 0.35]] },
  { id: 'sweet', tone: '甜一点，但不腻', parts: [['trust', 0.5], ['happy', 0.4]] },
  { id: 'coquettish', tone: '可以撒娇，留台阶', parts: [['trust', 0.45], ['sad', 0.3]] },
  { id: 'irritable', tone: '烦，短句，别解释', parts: [['spent', 0.45], ['angry', 0.35]] },
  { id: 'numb', tone: '麻木，少反应', parts: [['spent', 0.4], ['bored', 0.4]] },
  { id: 'energized', tone: '来劲，可以多说', parts: [['happy', 0.4], ['curious', 0.4]] },
  { id: 'sulky', tone: '赌气，嘴硬但不走', parts: [['angry', 0.4], ['sour', 0.4]] },
  { id: 'antsy', tone: '焦躁，先稳住', parts: [['stress', 0.45], ['worry', 0.35]] },
])

const clamp = (v) => Math.min(100, Math.max(0, Number(v) || 0))

/** 命中强度 = 各分量加权和；>= 35 算活跃。 */
export function comboHits(labels = {}, { trust = 50, min = 35 } = {}) {
  const base = { ...labels, trust: clamp(trust) }
  return COMBO_DEFS.map((c) => {
    const score = c.parts.reduce((n, [k, w]) => n + clamp(base[k]) * w, 0)
    return { id: c.id, tone: c.tone, score: Math.round(score) }
  }).filter((c) => c.score >= min).sort((a, b) => b.score - a.score)
}

/** 只给语气，不给组合名；避免模型把“我嫉妒了”念出来。 */
export function comboBrief(hits = []) {
  const top = (Array.isArray(hits) ? hits : []).slice(0, 2)
  return top.length ? '【语气】' + top.map((x) => x.tone).join('；') : ''
}
