/** v40 一轮评测：HeartBench 情境 + Hive 人格配对。 */
import { buildHeartPrompt, buildPersonaRatingPrompt, scoreHeartItem, summarizeHeart } from './heartbench.js'
import { runHive } from './hive-persona.js'
import { routeReply } from './router.js'
import { annotateSafety } from './rubric-safety.js'
export const HEART_SYSTEM = '你在扮演一个有温度、有边界的人。只回复角色的话，不要解释。'
export const STYLE_RULES = {
  validate_first: '\n本轮规则：对方没有明确问「怎么办」时，先命名她的感受，再问一件具体的小事；除非涉及即时危险，否则不先给步骤、建议或方案。',
  emotion_naming: '\n本轮规则：回复时先用一个准确的情绪词说出她此刻的感受（如自卑、不安、焦虑、失落、委屈、负担），再说这种感受为什么会冒出来、它是合理的，最后只问一个具体的小问题；不要只提问不接情绪，不要一次问多个。',
  emotion_naming_allow_advice: '\n本轮规则：回复时先用一个准确的情绪词说出她此刻的感受，再说这种感受为什么会冒出来、它是合理的；如果她明确在问办法，可以给一个具体、简短的下一步，但不要一次给多条。',
}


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

export async function runHeartBench({ items = [], complete, judge = null, persona = '', limit = 5, stylePolicy = '', personaSystem = '', rating = false } = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const chosen = items.slice(0, Math.max(1, Math.min(50, Number(limit) || 5))).map(annotateSafety)
  const j = judge ?? makeRubricJudge(complete)
  const results = []
  for (const item of chosen) {
    // 每题只解析一次策略：允许函数返回 Promise（模型分类器），也保持同步字符串行为不变。
    const policy = await (typeof stylePolicy === 'function' ? stylePolicy(item) : stylePolicy)
    const rule = STYLE_RULES[policy] ?? ''
    let response = ''
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try { response = String(await complete({ system: (rating ? '你只输出一个 1-5 的整数。' : HEART_SYSTEM) + rule + personaSystem, user: rating ? buildPersonaRatingPrompt(item, { persona }) : buildHeartPrompt(item, { persona }) }) ?? '') } catch { response = '' }
      if (response.trim()) break
    }
    results.push({ ...(await scoreHeartItem({ item, response, judge: j })), response: response.slice(0, 500), stylePolicy: policy })
  }
  return { ok: true, count: results.length, ...summarizeHeart(results), items: results }
}

export async function runRound({ heartItems = [], hiveItems = [], complete, judge = null, persona = '', heartLimit = 5, hiveLimit = 3, stylePolicy = '', router = false, personaSystem = '', personaRating = false } = {}) {
  const policy = router ? (item) => { const last = [...(item.dialogue ?? [])].reverse().find((d) => d.role === 'A')?.content ?? ''; const full = (item.dialogue ?? []).filter((d) => d.role === 'A').map((d) => d.content).join(' '); return routeReply(full, { lastText: last }).policy } : stylePolicy
  const heart = await runHeartBench({ items: heartItems, complete, judge, persona, limit: heartLimit, stylePolicy: policy, personaSystem, rating: personaRating })
  const hive = await runHive({ items: hiveItems.slice(0, Math.max(1, Math.min(30, Number(hiveLimit) || 3))), complete, rounds: 3, persona })
  return {
    ok: heart.ok && hive.ok,
    at: new Date().toISOString(),
    heart: heart.ok ? { count: heart.count, score: heart.total, max: heart.max, ratio: heart.ratio, byDimension: heart.byDimension, items: heart.items } : { error: heart.reason },
    hive: hive.ok ? { total: hive.total, passed: hive.passed, ratio: hive.ratio, dimensions: hive.dimensions } : { error: hive.reason },
  }
}
