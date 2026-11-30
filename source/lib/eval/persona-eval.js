/** v38 角色评测 harness：通用多选题，逐题打分 + 分维度统计。 */
const LETTERS = ['A', 'B', 'C', 'D', 'E']

export function parseChoice(text) {
  const s = String(text ?? '').trim()
  const m = s.match(/(?:答案|answer|选项)?\s*[:：]?\s*([A-E])\b/i)
  if (m) return m[1].toUpperCase()
  const first = s.match(/^\s*([A-E])/i)
  return first ? first[1].toUpperCase() : ''
}

export function normalizeQuestion(q, index = 0) {
  const options = Array.isArray(q?.options) ? q.options.map((x, i) => ({ key: LETTERS[i], text: String(x) })) : Object.entries(q?.options ?? {}).map(([k, v]) => ({ key: String(k).toUpperCase(), text: String(v) }))
  return {
    id: String(q?.id ?? 'q' + (index + 1)),
    dimension: String(q?.dimension ?? q?.category ?? 'default'),
    question: String(q?.question ?? q?.q ?? ''),
    options,
    answer: String(q?.answer ?? q?.gold ?? '').toUpperCase(),
  }
}

function stableHash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }

export function shuffleQuestionOptions(q, { seed = q?.id ?? '' } = {}) {
  const ordered = [...q.options].sort((a, b) => stableHash(String(seed) + a.key) - stableHash(String(seed) + b.key))
  const oldToNew = new Map(ordered.map((o, i) => [o.key, LETTERS[i]]))
  return { ...q, options: ordered.map((o, i) => ({ ...o, key: LETTERS[i] })), answer: oldToNew.get(q.answer) ?? q.answer, originalAnswer: q.answer }
}

export function buildPrompt(q) {
  const opts = q.options.map((o) => o.key + '. ' + o.text).join('\n')
  return '请只回答一个选项字母（A/B/C/D），不要解释。\n题目：' + q.question + '\n' + opts + '\n答案：'
}

export async function runEval({ questions = [], complete, system = '', nowMs, shuffle = false } = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const items = []
  for (let i = 0; i < questions.length; i += 1) {
    let q = normalizeQuestion(questions[i], i)
    if (shuffle) q = shuffleQuestionOptions(q)
    let raw = ''
    let picked = ''
    for (let attempt = 0; attempt < 2 && !picked; attempt += 1) {
      try { raw = String(await complete({ system, user: buildPrompt(q) }) ?? '') } catch (error) { raw = '' }
      picked = parseChoice(raw)
    }
    items.push({ id: q.id, dimension: q.dimension, answer: q.answer, originalAnswer: q.originalAnswer ?? q.answer, picked, correct: picked === q.answer, raw: raw.slice(0, 80) })
  }
  const total = items.length
  const correct = items.filter((x) => x.correct).length
  const byDimension = {}
  for (const x of items) {
    if (!byDimension[x.dimension]) byDimension[x.dimension] = { total: 0, correct: 0 }
    byDimension[x.dimension].total += 1
    if (x.correct) byDimension[x.dimension].correct += 1
  }
  for (const k of Object.keys(byDimension)) byDimension[k].accuracy = Number((byDimension[k].correct / byDimension[k].total).toFixed(4))
  return { ok: true, at: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), total, correct, accuracy: total ? Number((correct / total).toFixed(4)) : 0, byDimension, items }
}

export function reportMarkdown(result) {
  const lines = ['# 角色评测报告', '', `- 总题数：${result.total}`, `- 正确：${result.correct}`, `- 准确率：${(result.accuracy * 100).toFixed(1)}%`, '', '| 维度 | 正确/总数 | 准确率 |', '|---|---|---|']
  for (const [k, v] of Object.entries(result.byDimension ?? {})) lines.push(`| ${k} | ${v.correct}/${v.total} | ${(v.accuracy * 100).toFixed(1)}% |`)
  return lines.join('\n') + '\n'
}

export function scorePredictions({ questions = [], predictions = {} } = {}) {
  const items = questions.map((raw, i) => {
    const q = normalizeQuestion(raw, i)
    const picked = String(predictions[q.id] ?? '').toUpperCase()
    return { id: q.id, dimension: q.dimension, answer: q.answer, picked, correct: picked === q.answer }
  })
  const total = items.length
  const correct = items.filter((x) => x.correct).length
  const byDimension = {}
  for (const x of items) { if (!byDimension[x.dimension]) byDimension[x.dimension] = { total: 0, correct: 0 }; byDimension[x.dimension].total += 1; if (x.correct) byDimension[x.dimension].correct += 1 }
  for (const k of Object.keys(byDimension)) byDimension[k].accuracy = Number((byDimension[k].correct / byDimension[k].total).toFixed(4))
  return { ok: true, total, correct, accuracy: total ? Number((correct / total).toFixed(4)) : 0, byDimension, items }
}
