/**
 * 来源监控与不确定语气。
 *
 * 原则：她可以记错，但不能把"猜的"说成"你说的"；低置信要用不确定语气。
 */
export const SOURCE_LABEL = Object.freeze({
  heard: '他说的',
  said: '她说过的',
  inferred: '她自己猜的',
  derived: '她自己整理的',
  imported: '之前导入的',
  dreamed: '她梦到的',
})

export function confidencePhrase(confidence) {
  const c = Number(confidence)
  if (!Number.isFinite(c)) return ''
  if (c >= 0.75) return ''
  if (c >= 0.45) return '（好像是）'
  return '（记不太清了）'
}

export function sourceSuffix({ origin, confidence } = {}) {
  const label = origin && SOURCE_LABEL[origin] ? SOURCE_LABEL[origin] : ''
  const phrase = confidencePhrase(confidence)
  if (!label && !phrase) return ''
  return '（' + [label, phrase ? phrase.replace(/^（|）$/g, '') : ''].filter(Boolean).join('，') + '）'
}

/** 人物事实：key=value + 来源/不确定。 */
export function factLine(fact = {}) {
  const key = String(fact.fact_key ?? fact.key ?? '')
  const value = String(fact.value ?? '').slice(0, 40)
  return key + '=' + value + sourceSuffix({ origin: fact.origin, confidence: fact.confidence })
}

/** 记忆命中：正文 + 来源/不确定。 */
export function memoryLine(hit = {}) {
  const body = String(hit.gist ?? hit.title ?? '').slice(0, 80)
  return body + sourceSuffix({ origin: hit.origin, confidence: hit.confidence })
}
