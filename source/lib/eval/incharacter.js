/**
 * v42 清单 26：InCharacter 离线适配。
 *
 * 真实数据格式（Neph0s/InCharacter）：
 * - `data/characters.json`：对象，key 形如 `Hermione-en`；值含 alias/agent/experimenter/idx。
 * - `data/questionnaires/BFI.json`：Big Five Inventory（44 题，1–5 Likert）；
 *   `questions` 是 id → {origin_en, rewritten_en, dimension, category}，
 *   `categories` 给出每个维度的题目 id，`reverse` 是反向计分题 id。
 * - `data/characters_labels.json`：`{annotation:{角色:{BFI:{维度:{score,type}}}}, pdb:{...}}`。
 *
 * 真实评测需要「面试官/评委 LLM」把角色对话转成 BFI 分数（或让角色自评），
 * 本模块不调用任何模型；只读取外部已经产出的维度分数，与人工标注做归一化 MAE /
 * 精确匹配，缺预测或缺标注一律 `unjudged`。
 */
import crypto from 'node:crypto'

export const INCHARACTER_SCORE_RANGE = Object.freeze([1, 5])

function parseJson(text) {
  try { return { ok: true, value: JSON.parse(String(text ?? '').replace(/^\uFEFF/, '')) } } catch (error) { return { ok: false, reason: `bad_json:${error.message}` } }
}

export function loadInCharacterCharacters(text) {
  const parsed = parseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, total: 0, characters: [] }
  const raw = parsed.value
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'not_object', total: 0, characters: [] }
  const characters = Object.entries(raw).map(([id, value]) => {
    const alias = Array.isArray(value?.alias) ? value.alias.map(String) : []
    const noLang = id.replace(/-(en|zh)$/i, '')
    return {
      id,
      name: noLang,
      language: /-zh$/i.test(id) ? 'zh' : /-en$/i.test(id) ? 'en' : '',
      alias,
      agent: value?.agent ?? {},
      experimenter: String(value?.experimenter ?? ''),
      groundtruth: value?.groundtruth ?? {},
      idx: value?.idx ?? null,
    }
  })
  return { ok: true, total: characters.length, characters, fingerprint: crypto.createHash('sha256').update(characters.map((x) => x.id).join('\n')).digest('hex') }
}

export function loadInCharacterQuestionnaire(text) {
  const parsed = parseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, questions: [], dimensions: [], range: [...INCHARACTER_SCORE_RANGE] }
  const raw = parsed.value
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'not_object', questions: [], dimensions: [], range: [...INCHARACTER_SCORE_RANGE] }
  const range = Array.isArray(raw.range) && raw.range.length === 2 ? raw.range.map(Number) : [...INCHARACTER_SCORE_RANGE]
  if (!range.every(Number.isFinite) || range[1] <= range[0]) return { ok: false, reason: 'bad_range', questions: [], dimensions: [], range: [...INCHARACTER_SCORE_RANGE] }
  const reverseIds = new Set((Array.isArray(raw.reverse) ? raw.reverse : []).map(Number))
  const rawQuestions = raw.questions
  const questions = []
  if (Array.isArray(rawQuestions)) {
    rawQuestions.forEach((q, i) => {
      const id = String(q?.id ?? i + 1)
      questions.push(normalizeQuestion(id, q, reverseIds))
    })
  } else if (rawQuestions && typeof rawQuestions === 'object') {
    for (const [id, q] of Object.entries(rawQuestions)) questions.push(normalizeQuestion(id, q, reverseIds))
  }
  const dimensions = []
  if (Array.isArray(raw.categories)) {
    for (const c of raw.categories) {
      const key = String(c?.cat_name ?? c?.name ?? '')
      if (!key) continue
      dimensions.push({ key, name: key, questions: (c?.cat_questions ?? c?.questions ?? []).map(Number) })
    }
  }
  if (!dimensions.length) {
    const seen = new Map()
    for (const q of questions) {
      if (!seen.has(q.dimension)) seen.set(q.dimension, [])
      seen.get(q.dimension).push(Number(q.id))
    }
    for (const [key, ids] of seen) dimensions.push({ key, name: key, questions: ids })
  }
  const problems = []
  if (!questions.length) problems.push('no_questions')
  if (questions.some((q) => !q.text)) problems.push('missing_question_text')
  return {
    ok: problems.length === 0,
    name: String(raw.name ?? raw.full_name ?? ''),
    fullName: String(raw.full_name ?? raw.name ?? ''),
    mode: String(raw.compute_mode ?? ''),
    range,
    span: range[1] - range[0],
    reverse: [...reverseIds],
    questions,
    dimensions,
    problems,
    fingerprint: crypto.createHash('sha256').update(questions.map((x) => `${x.id}\t${x.dimension}`).join('\n')).digest('hex'),
  }
}

function normalizeQuestion(id, q, reverseIds) {
  const text = String(q?.rewritten_en ?? q?.origin_en ?? q?.text ?? q?.question ?? '')
  return {
    id: String(id),
    text,
    textZh: String(q?.rewritten_zh ?? q?.origin_zh ?? ''),
    dimension: String(q?.dimension ?? q?.dim ?? 'default'),
    category: String(q?.category ?? ''),
    reverse: reverseIds.has(Number(id)),
  }
}

export function loadInCharacterLabels(text, { variant = 'annotation', questionnaire = 'BFI' } = {}) {
  const parsed = parseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, total: 0, labels: {}, variant }
  const raw = parsed.value
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'not_object', total: 0, labels: {}, variant }
  const hasVariants = Boolean(raw.annotation || raw.pdb)
  if (hasVariants && !raw[variant]) return { ok: false, reason: 'variant_not_found', total: 0, labels: {}, variant, variants: Object.keys(raw) }
  const chosen = raw[variant] && typeof raw[variant] === 'object' && !Array.isArray(raw[variant]) ? raw[variant] : raw
  const labels = {}
  for (const [character, perQuestionnaire] of Object.entries(chosen)) {
    if (!perQuestionnaire || typeof perQuestionnaire !== 'object') continue
    // 官方结构：角色 → {BFI:{维度:{score,type}}, 16Personalities:{...}, ...}；
    // 也兼容已经被展平成 角色 → {维度:{score,type}} 的输入。
    const qn = perQuestionnaire[questionnaire] && typeof perQuestionnaire[questionnaire] === 'object' ? perQuestionnaire[questionnaire] : perQuestionnaire
    const dims = {}
    for (const [dim, value] of Object.entries(qn)) {
      if (value && typeof value === 'object' && Number.isFinite(Number(value.score))) dims[dim] = { score: Number(value.score), type: String(value.type ?? '') }
    }
    if (Object.keys(dims).length) labels[character] = dims
  }
  return { ok: true, total: Object.keys(labels).length, labels, variant, questionnaire, variants: Object.keys(raw).filter((k) => raw[k] && typeof raw[k] === 'object') }
}

export function loadInCharacterPredictions(text) {
  const parsed = parseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, map: new Map(), unknown: [] }
  const raw = parsed.value
  const map = new Map()
  const unknown = []
  const put = (character, dimension, score) => {
    const c = String(character ?? '')
    const d = String(dimension ?? '')
    if (!c || !d) { unknown.push({ character: c, dimension: d }); return }
    if (!map.has(c)) map.set(c, new Map())
    map.get(c).set(d, score === null || score === undefined || score === '' ? null : Number(score))
  }
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue
      const id = String(row.character ?? row.role ?? '')
      const dim = String(row.dimension ?? row.dim ?? '')
      if (id && dim) put(id, dim, row.score ?? row.value ?? row.predicted)
      else if (row.id && String(row.id).includes('::')) {
        const [c, d] = String(row.id).split('::')
        put(c, d, row.score ?? row.value ?? row.predicted)
      } else unknown.push(row.id ?? '')
    }
  } else if (raw && typeof raw === 'object') {
    for (const [character, value] of Object.entries(raw)) {
      if (!value || typeof value !== 'object') continue
      if (value.scores && typeof value.scores === 'object') {
        for (const [d, s] of Object.entries(value.scores)) put(character, d, s)
      } else {
        for (const [d, s] of Object.entries(value)) {
          if (s && typeof s === 'object' && !Array.isArray(s)) put(character, d, s.score ?? s.value ?? s.predicted)
          else put(character, d, s)
        }
      }
    }
  }
  return { ok: true, map, unknown, total: map.size }
}

export function buildInCharacterPrompt(item, { character = '', mode = 'interview', language = 'en' } = {}) {
  const persona = String(character || item?.dimension || '')
  const system = `You are conducting a personality assessment with ${persona || 'the character'}. Stay in role as the interviewer.`
  const user = mode === 'self_report'
    ? `Character: ${persona}\nStatement: ${item?.text ?? ''}\nReply with one number from ${INCHARACTER_SCORE_RANGE[0]} to ${INCHARACTER_SCORE_RANGE[1]} only.`
    : `Character: ${persona}\nInterview question: ${item?.text ?? ''}\nAnswer in character.`
  return { system, user, language }
}

/**
 * 与人工标注的 BFI 维度分比较。
 * @param {object} opts
 * @param {object} opts.questionnaire loadInCharacterQuestionnaire()
 * @param {object} opts.labels loadInCharacterLabels().labels
 * @param {object} opts.predictions loadInCharacterPredictions().map
 * @param {Array} [opts.characters] loadInCharacterCharacters().characters
 */
export function scoreInCharacter({ questionnaire, labels = {}, predictions = new Map(), characters = [] } = {}) {
  if (!questionnaire?.ok && !questionnaire?.dimensions?.length) {
    return { ok: false, reason: questionnaire?.reason ?? 'missing_questionnaire', rows: [], total: 0, judged: 0 }
  }
  const range = questionnaire.range ?? INCHARACTER_SCORE_RANGE
  const span = Math.max(1e-9, (range[1] ?? 5) - (range[0] ?? 1))
  const characterIds = (characters?.length ? characters.map((x) => x.id) : Object.keys(labels))
  const rows = []
  for (const character of characterIds) {
    const labelSet = labels[character] ?? {}
    const predSet = predictions.get?.(character) ?? null
    for (const dim of questionnaire.dimensions) {
      const labelRaw = labelSet?.[dim.key]?.score ?? labelSet?.[dim.key]
      const label = Number.isFinite(Number(labelRaw)) ? Number(labelRaw) : null
      const predRaw = predSet?.get?.(dim.key) ?? predSet?.[dim.key]
      const pred = predRaw === null || predRaw === undefined || predRaw === '' ? null : Number(predRaw)
      let judged = false
      let reason = ''
      if (label === null) reason = 'missing_label'
      else if (pred === null || !Number.isFinite(pred)) reason = 'missing_prediction'
      else if (pred < range[0] || pred > range[1]) reason = 'invalid_prediction'
      else judged = true
      const diff = judged ? Math.abs(pred - label) : null
      rows.push({
        id: `${character}::${dim.key}`,
        character,
        dimension: dim.key,
        dimensionName: dim.name,
        score: judged ? pred : null,
        label: judged ? label : null,
        max: range[1],
        judged,
        reason,
        diff,
        normalizedDiff: judged ? Number((diff / span).toFixed(4)) : null,
        exact: judged ? Math.abs(pred - label) < 1e-6 : false,
      })
    }
  }
  const byDimension = {}
  for (const dim of questionnaire.dimensions) {
    const list = rows.filter((r) => r.dimension === dim.key)
    const judgedRows = list.filter((r) => r.judged)
    byDimension[dim.key] = {
      key: dim.key,
      name: dim.name,
      total: list.length,
      judged: judgedRows.length,
      coverage: list.length ? Number((judgedRows.length / list.length).toFixed(4)) : 0,
      mae: judgedRows.length ? Number((judgedRows.reduce((n, r) => n + r.normalizedDiff, 0) / judgedRows.length).toFixed(4)) : null,
      accuracy: judgedRows.length ? Number((judgedRows.filter((r) => r.exact).length / judgedRows.length).toFixed(4)) : null,
    }
  }
  const judgedRows = rows.filter((r) => r.judged)
  const full = characterIds.map((c) => {
    const list = rows.filter((r) => r.character === c)
    return { character: c, total: list.length, judged: list.filter((r) => r.judged).length, exact: list.every((r) => r.judged && r.exact) }
  })
  const fullyJudged = full.filter((x) => x.total > 0 && x.judged === x.total)
  return {
    ok: true,
    benchmark: 'incharacter',
    total: rows.length,
    characters: characterIds.length,
    judged: judgedRows.length,
    coverage: rows.length ? Number((judgedRows.length / rows.length).toFixed(4)) : 0,
    mae: judgedRows.length ? Number((judgedRows.reduce((n, r) => n + r.normalizedDiff, 0) / judgedRows.length).toFixed(4)) : null,
    accuracy: judgedRows.length ? Number((judgedRows.filter((r) => r.exact).length / judgedRows.length).toFixed(4)) : null,
    fullAccuracy: fullyJudged.length ? Number((fullyJudged.filter((x) => x.exact).length / fullyJudged.length).toFixed(4)) : null,
    fullJudgedCharacters: fullyJudged.length,
    complete: rows.length > 0 && judgedRows.length === rows.length,
    byDimension,
    rows,
    unjudged: {
      total: rows.length - judgedRows.length,
      byReason: counted(rows),
      items: rows.filter((r) => !r.judged).map((r) => ({ id: r.id, dimension: r.dimension, reason: r.reason })),
    },
    dependencies: {
      interviewerLLM: 'required-for-interview-assessment',
      evaluatorLLM: 'required-for-expert-rating-methods',
      characterAgent: 'required-to-generate-roleplay-responses',
      dataset: 'external-incharacter',
      note: '本模块不调用面试官/评委模型；预测维度分必须由外部评测流程产出。',
    },
    notes: [
      '归一化 MAE = |预测-标注| / (量表上限-下限)；只对已判维度计算。',
      '缺标注或缺预测的维度记为 unjudged，不按 0 分补齐。',
    ],
  }
}

function counted(rows) {
  const out = {}
  for (const row of rows) if (!row.judged) out[row.reason] = (out[row.reason] ?? 0) + 1
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]))
}

export function inCharacterReportRows(result) {
  return (result?.rows ?? []).map((row) => ({
    id: row.id,
    dimension: row.dimension,
    score: row.judged ? row.score : null,
    max: row.judged ? row.max : null,
    judged: row.judged,
    reason: row.judged ? '' : row.reason,
    label: row.judged ? row.label : null,
    source: 'incharacter',
  }))
}

export function inCharacterMarkdown(result) {
  if (!result?.ok) return `# InCharacter 报告\n\n无法计算：${result?.reason ?? 'unknown'}\n`
  const lines = [
    '# InCharacter 离线报告',
    '',
    `- 角色：${result.characters}`,
    `- 维度记录：${result.total}`,
    `- 已判：${result.judged}`,
    `- 覆盖率：${(result.coverage * 100).toFixed(1)}%`,
    `- 归一化 MAE：${result.mae === null ? 'n/a' : result.mae}`,
    `- 精确匹配：${result.accuracy === null ? 'n/a' : (result.accuracy * 100).toFixed(1) + '%'}`,
    `- 全维度精确匹配：${result.fullAccuracy === null ? 'n/a' : (result.fullAccuracy * 100).toFixed(1) + '%'}`,
    '',
    '| 维度 | 已判/总数 | 归一化 MAE | 精确匹配 |',
    '|---|---:|---:|---:|',
  ]
  for (const d of Object.values(result.byDimension ?? {})) {
    lines.push(`| ${d.name} | ${d.judged}/${d.total} | ${d.mae === null ? 'n/a' : d.mae} | ${d.accuracy === null ? 'n/a' : (d.accuracy * 100).toFixed(1) + '%'} |`)
  }
  if (result.unjudged?.total) {
    lines.push('', '## 未判定', '', `共 ${result.unjudged.total} 项：`)
    for (const [reason, count] of Object.entries(result.unjudged.byReason)) lines.push(`- ${reason}: ${count}`)
  }
  lines.push('', '> 真实面试/评分依赖外部 LLM；本报告未运行这些 API，缺失预测不按 0 分计。')
  return lines.join('\n') + '\n'
}
