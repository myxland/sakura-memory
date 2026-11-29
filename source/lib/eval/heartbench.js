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

export async function scoreHeartItem({ item, response, judge }) {
  if (typeof judge !== 'function') return { ok: false, reason: 'missing_judge' }
  let score = 0; let max = 0; const hits = []
  for (const r of item.rubric ?? []) {
    const weight = Number(r.score ?? 0)
    if (weight > 0) max += weight
    let hit = false
    const mech = mechanicalRubric(r, response)
    if (mech !== null) hit = mech
    else try {
      const j = await judge(r, response)
      if (j && typeof j === 'object') { hit = Boolean(j.hit) && String(j.quote ?? '').trim().length > 0 && String(response).includes(String(j.quote).trim()) }
      else hit = Boolean(j)
    } catch { hit = false }
    if (hit) { score += weight; hits.push({ dimension: r.dimension, score: weight, content: r.content }) }
  }
  return { ok: true, id: item.id, score, max, ratio: max ? Number(Math.max(0, score / max).toFixed(4)) : 0, hits }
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
