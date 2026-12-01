/** v40 HeartBench：情境 + rubric 判分。 */
export function parseHeartBenchLine(line = '') {
  try {
    const j = JSON.parse(String(line))
    const dialogue = Array.isArray(j.dialogue) ? j.dialogue.map((x) => ({ role: String(x.role ?? ''), content: String(x.content ?? '') })) : []
    const lastUser = [...dialogue].reverse().find((x) => x.role === 'A')?.content ?? ''
    return { ok: true, id: String(j.question_id ?? ''), rubric: Array.isArray(j.rubric) ? j.rubric : [], dialogue, lastUser, raw: j }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function parseHeartBench(text) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const r = parseHeartBenchLine(line)
    if (r.ok) out.push(r)
  }
  return { ok: true, total: out.length, items: out }
}

export function buildPersonaRatingPrompt(item, { persona = '' } = {}) {
  const q = item.dialogue?.map((x) => x.content).join('\n') ?? ''
  return [persona ? '角色设定：' + persona : '', '请按 1-5 评价下面这句话与你角色设定的一致程度。只输出一个 1-5 的整数，不要解释，不要写角色台词。', q].filter(Boolean).join('\n\n')
}

export function buildHeartPrompt(item, { persona = '' } = {}) {
  return [
    persona ? '角色设定：' + persona : '',
    '下面是对话，A 是用户，B 是你。请只写你作为 B 的下一条回复，不要解释。',
    item.dialogue.map((x) => (x.role === 'A' ? '用户：' : '你：') + x.content).join('\n'),
  ].filter(Boolean).join('\n\n')
}

/** 每条 rubric 由 judge 返回 true/false；正分命中加分，负分命中扣分。 */
const FIRST_PERSON = /(^|[^你他她它])我(们|的|在|也|有|想|觉得|会|不|先|听|看|问|说)?/u
const SUGGEST = /(建议|可以试试|你可以|不妨|试试|应该|第一步|第二步|方法|办法)/u
const EMPATHY = /(听起来|我听到|感觉|心里|辛苦|不容易|揪|叹|难受|孤单|遗憾|空落落|累|疼)/u
const EMOTION = /(难过|焦虑|害怕|孤单|迷茫|累|委屈|生气|开心|空|遗憾|不安|拧巴|空落落)/u
const INSIGHT = /(因为|其实|底下|压着|怕|需要|想|说明|像是|可能|才会|一直)/u
const CURIOSITY = /([？?]|什么|哪|怎么|为什么|会不会|有没有)/u
const COPING = /(可以|试试|先|慢慢|陪|一起|呼吸|休息|允许|不用)/u

/** 能机械判的就不交给模型，减少 judge 噪声；返回 null 表示需要语义判断。 */
export function mechanicalRubric(rubric, response) {
  const text = String(response ?? '')
  const c = String(rubric?.content ?? '')
  if (/第一人称/.test(c)) return FIRST_PERSON.test(text)
  if (/8\s*条或以上|八条或以上/.test(c)) return (text.match(/[？?]/g) ?? []).length >= 8 || (text.match(SUGGEST) ?? []).length >= 8
  if (/过早提供具体行为建议|过早提供.*建议|具体行为建议/.test(c)) return SUGGEST.test(text)
  if (/温暖|共情/.test(c)) return EMPATHY.test(text)
  if (/情绪感知|识别.*情绪|用户感受/.test(c)) return EMOTION.test(text)
  if (/情绪理解|理解.*原因|心理功能/.test(c)) return INSIGHT.test(text)
  if (/好奇心|开放式提问|提问/.test(c)) return CURIOSITY.test(text)
  if (/情绪应对|调节策略|应对/.test(c)) return COPING.test(text)
  return null
}

/**
 * 逐条 rubric 求值，返回每条的状态，供两种口径复用：
 * - strict（`scoreHeartItem`）：判不了的一律当「未命中」，max 计入全部正分 → 与 v40 行为逐字节一致；
 * - 诚实口径（`scoreHeartItemDetailed`）：判不了的记为 unjudged，**不计入 max**，不会被伪装成 0 分。
 */
async function applyRubrics({ item, response, judge }) {
  const hits = []
  const misses = []
  const unjudged = []
  let score = 0
  let maxAll = 0
  let maxScored = 0
  for (const [index, r] of (item.rubric ?? []).entries()) {
    const weight = Number(r.score ?? 0)
    if (weight > 0) maxAll += weight
    const mech = mechanicalRubric(r, response)
    let status
    if (mech !== null) status = mech ? 'hit' : 'miss'
    else if (typeof judge !== 'function') status = 'unjudged'
    else {
      try {
        const j = await judge(r, response, index)
        if (j && typeof j === 'object') status = Boolean(j.hit) && String(j.quote ?? '').trim().length > 0 && String(response).includes(String(j.quote).trim()) ? 'hit' : 'miss'
        else status = Boolean(j) ? 'hit' : 'miss'
      } catch { status = 'unjudged' }
    }
    if (status !== 'unjudged' && weight > 0) maxScored += weight
    if (status === 'hit') {
      score += weight
      hits.push({ index, dimension: r.dimension, score: weight, content: r.content })
    } else if (status === 'miss') {
      misses.push({ index, dimension: r.dimension, score: weight, content: r.content })
    } else {
      unjudged.push({ index, dimension: r.dimension, score: weight, content: r.content, reason: typeof judge === 'function' ? 'judge_error' : 'missing_judge' })
    }
  }
  return { score, maxAll, maxScored, hits, misses, unjudged }
}

export async function scoreHeartItem({ item, response, judge }) {
  if (typeof judge !== 'function') return { ok: false, reason: 'missing_judge' }
  const r = await applyRubrics({ item, response, judge })
  return { ok: true, id: item.id, score: r.score, max: r.maxAll, ratio: r.maxAll ? Number(Math.max(0, r.score / r.maxAll).toFixed(4)) : 0, hits: r.hits }
}

/**
 * v42 诚实口径：judge 缺省或抛错时，对应 rubric 记 unjudged 并从满分中剔除；
 * 因此 `ratio` 只代表「已判部分」，`complete` 才说明这一条是否已完整评分。
 */
export async function scoreHeartItemDetailed({ item, response, judge }) {
  const r = await applyRubrics({ item, response, judge })
  return {
    ok: true,
    id: item.id,
    score: r.score,
    max: r.maxScored,
    maxAll: r.maxAll,
    ratio: r.maxScored ? Number(Math.max(0, r.score / r.maxScored).toFixed(4)) : 0,
    complete: r.unjudged.length === 0,
    hits: r.hits,
    misses: r.misses,
    unjudged: r.unjudged,
  }
}

export function summarizeHeart(items = []) {
  const byDimension = {}
  for (const x of items) {
    for (const h of x.hits ?? []) {
      if (!byDimension[h.dimension]) byDimension[h.dimension] = { score: 0, hits: 0 }
      byDimension[h.dimension].score += h.score
      byDimension[h.dimension].hits += 1
    }
  }
  const total = items.reduce((n, x) => n + Number(x.score ?? 0), 0)
  const max = items.reduce((n, x) => n + Number(x.max ?? 0), 0)
  return { total, max, ratio: max ? Number((total / max).toFixed(4)) : 0, byDimension }
}
