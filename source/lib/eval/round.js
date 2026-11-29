/** v40 一轮评测：HeartBench 情境 + Hive 人格配对。 */
import { buildHeartPrompt, scoreHeartItem, summarizeHeart } from './heartbench.js'
import { runHive } from './hive-persona.js'

/** 用同一个 complete 做 rubric judge：只问 yes/no，减少自由发挥。 */
export function makeRubricJudge(complete) {
  return async (rubric, response) => {
    const prompt = [
      '你是严格的评分员。只判断下面这条评分细则是否被角色回复满足。',
      '细则：' + String(rubric.content ?? ''),
      '角色回复：' + String(response ?? '').slice(0, 1500),
      '只输出 JSON：{"hit":true/false,"quote":"回复中命中的原句；不命中就空字符串"}。',
    ].join('\n')
    try {
      const text = String(await complete({ system: '你只输出 JSON，不要解释。', user: prompt }) ?? '')
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) return false
      const j = JSON.parse(m[0])
      return { hit: Boolean(j.hit), quote: String(j.quote ?? '') }
    } catch { return false }
  }
}

export async function runHeartBench({ items = [], complete, judge = null, persona = '', limit = 5, stylePolicy = '' } = {}) {
  const styleRule = stylePolicy === 'validate_first' ? '\n本轮规则：对方没有明确问「怎么办」时，先命名她的感受，再问一件具体的小事；除非涉及即时危险，否则不先给步骤、建议或方案。' : ''
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const chosen = items.slice(0, Math.max(1, Math.min(50, Number(limit) || 5)))
  const j = judge ?? makeRubricJudge(complete)
  const results = []
  for (const item of chosen) {
    let response = ''
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try { response = String(await complete({ system: '你在扮演一个有温度、有边界的人。只回复角色的话，不要解释。' + styleRule, user: buildHeartPrompt(item, { persona }) }) ?? '') } catch { response = '' }
      if (response.trim()) break
    }
    results.push({ ...(await scoreHeartItem({ item, response, judge: j })), response: response.slice(0, 500) })
  }
  return { ok: true, count: results.length, ...summarizeHeart(results), items: results }
}

export async function runRound({ heartItems = [], hiveItems = [], complete, judge = null, persona = '', heartLimit = 5, hiveLimit = 3, stylePolicy = '' } = {}) {
  const heart = await runHeartBench({ items: heartItems, complete, judge, persona, limit: heartLimit, stylePolicy })
  const hive = await runHive({ items: hiveItems.slice(0, Math.max(1, Math.min(30, Number(hiveLimit) || 3))), complete, rounds: 3 })
  return {
    ok: heart.ok && hive.ok,
    at: new Date().toISOString(),
    heart: heart.ok ? { count: heart.count, score: heart.total, max: heart.max, ratio: heart.ratio, byDimension: heart.byDimension, items: heart.items } : { error: heart.reason },
    hive: hive.ok ? { total: hive.total, passed: hive.passed, ratio: hive.ratio, dimensions: hive.dimensions } : { error: hive.reason },
  }
}
