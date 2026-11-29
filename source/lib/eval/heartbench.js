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
export async function scoreHeartItem({ item, response, judge }) {
  if (typeof judge !== 'function') return { ok: false, reason: 'missing_judge' }
  let score = 0; let max = 0; const hits = []
  for (const r of item.rubric ?? []) {
    const weight = Number(r.score ?? 0)
    if (weight > 0) max += weight
    let hit = false
    try { hit = Boolean(await judge(r, response)) } catch { hit = false }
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
