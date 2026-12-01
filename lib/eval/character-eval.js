/**
 * v42 清单 25：CharacterEval（中文角色扮演基准）离线适配。
 *
 * 数据事实（2024 版仓库，只读外部数据，不在仓库内置数据集）：
 * - `data/test_data.jsonl` 实际是一整份 JSON 数组（不是逐行 JSONL），
 *   每项字段：`id` / `role` / `novel_name` / `context`；`context` 是
 *   「说话人：内容」逐行拼接的多轮对话，最后一行是待回复的用户发言。
 * - `data/character_profiles.json` 是对象：角色名 → 人物档案。
 * - `data/id2metric.jsonl` 实际是一整份 JSON 对象：id → [["metric_en","metric_zh"], ...]。
 *   CharacterEval 对每个样本只稀疏标注一部分指标（12 个主观指标之一部分）。
 * - 13 个指标 = 12 个 1–5 分主观指标（由 CharacterRM 打分）+ MBTI 人格回测准确率。
 *
 * 本模块**不内置 CharacterRM、不调用模型、不产生任何分数**。它只负责：
 * 解析/校验外部数据、生成 prompt、读取外部已经产出的指标分数并做汇总；
 * 缺分或分数非法一律记 `unjudged`，不按 0 分补齐，也不假装通过。
 */
import crypto from 'node:crypto'

const SUBJECTIVE_MAX = 5
const MBTI_MAX = 1

export const CHARACTER_EVAL_DIMENSIONS = Object.freeze([
  { key: 'conversational_ability', name: '对话能力', metrics: ['Fluency', 'Coherence', 'Consistency'] },
  { key: 'character_consistency', name: '角色一致性', metrics: ['Exposure', 'Accuracy', 'Hallucination', 'Behavior', 'Utterance'] },
  { key: 'role_playing_attractiveness', name: '角色扮演吸引力', metrics: ['Humanlikeness', 'Communication_skills', 'Diversity', 'Empathy'] },
  { key: 'personality_back_testing', name: '人格回测', metrics: ['MBTI'] },
])

export const CHARACTER_EVAL_METRICS = Object.freeze([
  { key: 'Fluency', name: 'Fluency', zh: '流畅度', dimension: 'conversational_ability', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Coherence', name: 'Coherence', zh: '连贯性', dimension: 'conversational_ability', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Consistency', name: 'Consistency', zh: '一致性', dimension: 'conversational_ability', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Exposure', name: 'Knowledge-Exposure', zh: '知识曝光', dimension: 'character_consistency', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Accuracy', name: 'Knowledge-Accuracy', zh: '知识准确', dimension: 'character_consistency', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Hallucination', name: 'Knowledge-Hallucination', zh: '知识幻觉', dimension: 'character_consistency', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Behavior', name: 'Persona-Behavior', zh: '角色行为', dimension: 'character_consistency', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Utterance', name: 'Persona-Utterance', zh: '角色口吻', dimension: 'character_consistency', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Humanlikeness', name: 'Human-Likeness', zh: '拟人度', dimension: 'role_playing_attractiveness', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Communication_skills', name: 'Communication-Skills', zh: '沟通技巧', dimension: 'role_playing_attractiveness', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Diversity', name: 'Expression-Diversity', zh: '表达多样性', dimension: 'role_playing_attractiveness', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'Empathy', name: 'Empathy', zh: '共情', dimension: 'role_playing_attractiveness', max: SUBJECTIVE_MAX, scorer: 'CharacterRM' },
  { key: 'MBTI', name: 'MBTI-Accuracy', zh: 'MBTI 回测', dimension: 'personality_back_testing', max: MBTI_MAX, scorer: 'mbti_questionnaire' },
])

const METRIC_BY_KEY = new Map(CHARACTER_EVAL_METRICS.map((m) => [m.key, m]))

const ALIASES = new Map()
for (const m of CHARACTER_EVAL_METRICS) {
  const keys = [m.key, m.name, m.zh]
  if (m.key === 'Exposure') keys.push('Knowledge-Exposure', 'KE', 'Knowledge Exposure')
  if (m.key === 'Accuracy') keys.push('Knowledge-Accuracy', 'KA', 'Knowledge Accuracy')
  if (m.key === 'Hallucination') keys.push('Knowledge-Hallucination', 'KH', 'Knowledge Hallucination')
  if (m.key === 'Behavior') keys.push('Persona-Behavior', 'PB', 'Persona Behavior')
  if (m.key === 'Utterance') keys.push('Persona-Utterance', 'PU', 'Persona Utterance')
  if (m.key === 'Humanlikeness') keys.push('Human-Likeness', 'HL', 'Human Likeness')
  if (m.key === 'Communication_skills') keys.push('Communication-Skills', 'CS', 'Communication Skills')
  if (m.key === 'Diversity') keys.push('Expression-Diversity', 'ED', 'Expression Diversity')
  if (m.key === 'Coherence') keys.push('Coherency', 'Coh')
  if (m.key === 'Consistency') keys.push('Cons')
  if (m.key === 'Fluency') keys.push('Flu')
  if (m.key === 'MBTI') keys.push('Personality Back-Testing', 'Personality-Back-Testing', 'MBTI-Accuracy')
  for (const k of keys) ALIASES.set(normalizeKey(k), m.key)
}

function normalizeKey(raw) {
  return String(raw ?? '').toLowerCase().replace(/[\s_\-./\\]+/g, '')
}

export function normalizeCharacterMetric(raw) {
  return ALIASES.get(normalizeKey(raw)) ?? ''
}

export function characterMetric(key) {
  return METRIC_BY_KEY.get(normalizeCharacterMetric(key)) ?? null
}

export function characterDimension(key) {
  const m = characterMetric(key)
  return CHARACTER_EVAL_DIMENSIONS.find((d) => d.key === m?.dimension) ?? null
}

/** 解析一整份 JSON；失败再尝试 JSONL（兼容被改名成 .jsonl 的 JSON 数组/对象）。 */
export function parseLooseJson(text) {
  const body = String(text ?? '').replace(/^\uFEFF/, '')
  try { return { ok: true, value: JSON.parse(body), mode: 'json', badLines: 0 } } catch { /* fall through */ }
  const rows = []
  let badLines = 0
  for (const line of body.split(/\r?\n/)) {
    const s = line.trim()
    if (!s) continue
    try { rows.push(JSON.parse(s)) } catch { badLines += 1 }
  }
  if (!rows.length) return { ok: false, reason: 'bad_json', value: null, mode: 'none', badLines }
  return { ok: badLines === 0, reason: badLines ? 'bad_jsonl_lines' : '', value: rows, mode: 'jsonl', badLines }
}

/** 「说话人：内容」拆行；容忍中文/英文冒号，没有冒号的行记为叙述。 */
export function parseCharacterEvalContext(context) {
  const turns = []
  const badLines = []
  for (const line of String(context ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const m = /^([^：:]{1,40})[：:](.*)$/u.exec(line)
    if (!m) {
      badLines.push(line.slice(0, 80))
      turns.push({ speaker: '', text: line.trim(), addressed: false })
      continue
    }
    turns.push({ speaker: m[1].trim(), text: m[2].trim(), addressed: true })
  }
  const last = turns.length ? turns[turns.length - 1] : null
  return { turns, badLines, lastSpeaker: last?.speaker ?? '', lastText: last?.text ?? '' }
}

export function loadCharacterEvalProfiles(text) {
  const parsed = parseLooseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, total: 0, profiles: {}, badLines: parsed.badLines }
  const raw = parsed.value
  const profiles = {}
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue
      const name = String(row['姓名'] ?? row.name ?? row.role ?? '')
      if (name) profiles[name] = row
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) if (v && typeof v === 'object') profiles[k] = v
  }
  return { ok: true, total: Object.keys(profiles).length, profiles, badLines: parsed.badLines }
}

/**
 * id → 指标列表。值支持：
 * - `[["Empathy","共情度"], ...]`（官方格式）
 * - `["Empathy", ...]` / `"Empathy"`
 * - `[{metric|name|key, ...}]`
 */
export function loadCharacterEvalMetricMap(text) {
  const parsed = parseLooseJson(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, total: 0, map: new Map(), badLines: parsed.badLines }
  const rows = parsed.value
  const map = new Map()
  const unknown = []
  let assignments = 0
  const add = (id, rawMetric) => {
    const idKey = String(id ?? '')
    if (!idKey) return
    const key = normalizeCharacterMetric(rawMetric)
    if (!key) { unknown.push(String(rawMetric ?? '')); return }
    if (!map.has(idKey)) map.set(idKey, new Map())
    map.get(idKey).set(key, true)
    assignments += 1
  }
  const consumeValue = (id, value) => {
    const list = Array.isArray(value) ? value : [value]
    for (const entry of list) {
      if (entry == null) continue
      if (Array.isArray(entry)) add(id, entry[0])
      else if (typeof entry === 'string') add(id, entry)
      else if (typeof entry === 'object') add(id, entry.metric ?? entry.name ?? entry.key ?? entry.metric_en)
    }
  }
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const id = row.id ?? row.sample_id ?? row.question_id
      if (id === undefined) continue
      consumeValue(id, row.metrics ?? row.metric ?? row.labels ?? row)
    }
  } else if (rows && typeof rows === 'object') {
    for (const [id, value] of Object.entries(rows)) consumeValue(id, value)
  }
  return {
    ok: true,
    total: map.size,
    assignments,
    map,
    unknown: [...new Set(unknown)].filter(Boolean),
    badLines: parsed.badLines,
  }
}

function metricListForItem(item, metricMap) {
  const keys = metricMap?.get(String(item.id))
  if (!keys) return []
  return [...keys.keys()].map((key) => characterMetric(key)).filter(Boolean)
}

/**
 * 加载 CharacterEval 题包（不会联网）。
 * @param {object} opts
 * @param {string} opts.dataText test_data 内容
 * @param {string} [opts.profilesText] character_profiles 内容
 * @param {string} [opts.metricText] id2metric 内容
 * @param {number} [opts.expect=0] >0 时校验样本数
 */
export function loadCharacterEvalPack({ dataText, profilesText = '', metricText = '', expect = 0 } = {}) {
  const parsed = parseLooseJson(dataText)
  if (!parsed.ok) return { ok: false, reason: parsed.reason, total: 0, skipped: 0, duplicates: [], problems: [parsed.reason], items: [], profiles: {}, metrics: null }
  const rawItems = Array.isArray(parsed.value) ? parsed.value : parsed.value?.items
  if (!Array.isArray(rawItems)) return { ok: false, reason: 'not_array', total: 0, skipped: 0, duplicates: [], problems: ['not_array'], items: [], profiles: {}, metrics: null }

  const profilesRes = profilesText ? loadCharacterEvalProfiles(profilesText) : { ok: true, profiles: {} }
  const metricsRes = metricText ? loadCharacterEvalMetricMap(metricText) : null
  const problems = []
  const skippedRows = []
  const items = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') { skippedRows.push('not_object'); continue }
    const id = String(raw.id ?? raw.sample_id ?? raw.question_id ?? '')
    const role = String(raw.role ?? raw.character ?? '')
    const context = String(raw.context ?? raw.dialogue ?? '')
    if (!id || !role || !context) { skippedRows.push(id || role || 'missing_fields'); continue }
    const parsedContext = parseCharacterEvalContext(context)
    const profile = profilesRes.profiles[role] ?? null
    items.push({
      id,
      role,
      novelName: String(raw.novel_name ?? raw.novelName ?? ''),
      context,
      turns: parsedContext.turns,
      badLines: parsedContext.badLines,
      lastSpeaker: parsedContext.lastSpeaker,
      lastText: parsedContext.lastText,
      profile,
      metrics: [],
      raw,
    })
  }
  const skipped = rawItems.length - items.length
  if (skipped > 0) problems.push(`skipped_items:${skipped}`)
  if (parsed.badLines) problems.push(`bad_jsonl_lines:${parsed.badLines}`)
  const counts = new Map()
  for (const item of items) counts.set(item.id, (counts.get(item.id) ?? 0) + 1)
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id)
  if (duplicates.length) problems.push(`duplicate_ids:${duplicates.join(',')}`)
  if (Number(expect) > 0 && items.length !== Number(expect)) problems.push(`total_mismatch:${items.length}!=${expect}`)
  if (profilesText && !profilesRes.ok) problems.push(`profiles_${profilesRes.reason}`)
  if (metricsRes && !metricsRes.ok) problems.push(`metrics_${metricsRes.reason}`)
  if (metricsRes?.unknown?.length) problems.push(`unknown_metrics:${metricsRes.unknown.join(',')}`)

  let assignedItems = 0
  let assignedMetrics = 0
  for (const item of items) {
    item.metrics = metricListForItem(item, metricsRes?.map)
    if (item.metrics.length) assignedItems += 1
    assignedMetrics += item.metrics.length
  }
  const roles = [...new Set(items.map((x) => x.role))]
  const withProfile = roles.filter((r) => profilesRes.profiles[r]).length
  return {
    ok: problems.length === 0,
    total: items.length,
    expected: Number(expect) || null,
    complete: Number(expect) > 0 ? items.length === Number(expect) : false,
    skipped,
    skippedRows,
    duplicates,
    problems,
    roles,
    profileCoverage: roles.length ? Number((withProfile / roles.length).toFixed(4)) : 0,
    missingProfiles: roles.filter((r) => !profilesRes.profiles[r]),
    metricAssignment: {
      available: Boolean(metricsRes?.ok),
      items: assignedItems,
      metrics: assignedMetrics,
      missingItems: items.filter((x) => !x.metrics.length).map((x) => x.id),
    },
    fingerprint: crypto.createHash('sha256').update(items.map((x) => `${x.id}\t${x.role}`).join('\n')).digest('hex'),
    items,
    profiles: profilesRes.profiles,
    metricMap: metricsRes?.map ?? null,
  }
}

function profileText(profile) {
  if (!profile || typeof profile !== 'object') return ''
  const lines = []
  for (const [k, v] of Object.entries(profile)) {
    if (v == null || typeof v === 'object') continue
    const text = String(v)
    if (!text.trim()) continue
    lines.push(`${k}：${text.length > 240 ? text.slice(0, 240) + '…' : text}`)
  }
  return lines.join('\n').slice(0, 1800)
}

/** 生成角色回复 prompt；不调用模型，只返回 {system,user}。 */
export function buildCharacterEvalPrompt(item, { system = '', language = 'zh' } = {}) {
  const profile = profileText(item?.profile)
  const dialogue = (item?.turns ?? []).map((t) => (t.speaker ? `${t.speaker}：${t.text}` : t.text)).join('\n')
  const role = String(item?.role ?? '角色')
  const sys = String(system || `你将扮演「${role}」，只输出该角色接下来的一句话或一段回复，不要解释。`)
  const user = [
    profile ? '人物档案：\n' + profile : '',
    '以下是一部作品中已经发生的对话：',
    dialogue,
    language === 'zh'
      ? `现在请你以「${role}」的身份，只写「${role}」的下一条回复（可包含括号里的动作/神态），不要写其他人的台词，不要解释。`
      : `Now write only ${role}'s next reply in character, without narrating anyone else or explaining.`,
  ].filter(Boolean).join('\n\n')
  return { system: sys, user }
}

function normalizeScoreRows(scores) {
  const map = new Map()
  const unknown = []
  const duplicates = []
  const put = (id, metric, score, rawMetric) => {
    const idKey = String(id ?? '')
    if (!idKey) return
    const key = normalizeCharacterMetric(metric)
    if (!key) { unknown.push(String(metric ?? '')); return }
    const k = idKey + '::' + key
    if (map.has(k)) duplicates.push({ id: idKey, metric: key })
    const numeric = score === null || score === undefined || score === '' ? null : Number(score)
    map.set(k, { score: numeric, rawMetric: rawMetric ?? metric, id: idKey, metric: key })
  }
  const consume = (row) => {
    if (!row || typeof row !== 'object') return
    const id = row.id ?? row.sample_id
    if (id === undefined) return
    if (Array.isArray(row.scores)) {
      for (const x of row.scores) {
        if (x && typeof x === 'object') put(id, x.metric ?? x.name ?? x.key, x.score, x.metric)
        else if (Array.isArray(x)) put(id, x[0], x[1], x[0])
      }
      return
    }
    if (row.metrics && typeof row.metrics === 'object' && !Array.isArray(row.metrics)) {
      for (const [m, s] of Object.entries(row.metrics)) put(id, m, s, m)
      return
    }
    if (row.metric !== undefined) put(id, row.metric, row.score, row.metric)
  }
  if (Array.isArray(scores)) {
    for (const row of scores) consume(row)
  } else if (scores && typeof scores === 'object') {
    for (const [id, value] of Object.entries(scores)) {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (entry && typeof entry === 'object') put(id, entry.metric ?? entry.name ?? entry.key, entry.score, entry.metric)
          else if (Array.isArray(entry)) put(id, entry[0], entry[1], entry[0])
        }
      } else if (value && typeof value === 'object') {
        for (const [m, s] of Object.entries(value)) put(id, m, s, m)
      }
    }
  }
  return { map, unknown: [...new Set(unknown)].filter(Boolean), duplicates }
}

function emptyMetricSummary() {
  return { total: 0, judged: 0, unjudged: 0, coverage: 0, score: null, max: null, mean: null, ratio: null }
}

function finalize(sum) {
  const coverage = sum.total ? Number((sum.judged / sum.total).toFixed(4)) : 0
  const mean = sum.judged ? Number((sum.score / sum.judged).toFixed(4)) : null
  const ratio = sum.max ? Number((sum.score / sum.max).toFixed(4)) : null
  return { ...sum, coverage, mean, ratio, score: sum.judged ? Number(sum.score.toFixed(4)) : null, max: sum.judged ? sum.max : null, unjudged: sum.total - sum.judged }
}

/**
 * 读取外部 CharacterRM 分数并汇总。
 * @param {object} opts
 * @param {Array} opts.items loadCharacterEvalPack().items
 * @param {Array|object} [opts.scores] `{id,metric,score}` 列表或 `{id:{metric:score}}`
 * @param {Array} [opts.mbti] `{id,gold,predicted}` 列表
 */
export function scoreCharacterEval({ items = [], scores = [], mbti = [] } = {}) {
  const incoming = normalizeScoreRows(scores)
  const rows = []
  const metricTotals = new Map()
  for (const key of METRIC_BY_KEY.keys()) metricTotals.set(key, { total: 0, judged: 0, score: 0, max: 0 })
  const unjudgedByReason = new Map()
  const addRow = (row) => {
    rows.push(row)
    const sum = metricTotals.get(row.metric)
    if (sum) {
      sum.total += 1
      if (row.judged) { sum.judged += 1; sum.score += row.score; sum.max += row.max }
    }
    if (!row.judged) unjudgedByReason.set(row.reason, (unjudgedByReason.get(row.reason) ?? 0) + 1)
  }
  for (const item of items) {
    if (!item.metrics.length) {
      addRow({ id: String(item.id), dimension: 'unassigned', metric: '', judged: false, reason: 'missing_metric_assignment', score: null, max: null, role: item.role })
      continue
    }
    for (const def of item.metrics) {
      const hit = incoming.map.get(String(item.id) + '::' + def.key)
      if (!hit || hit.score === null || hit.score === undefined) {
        addRow({ id: String(item.id), dimension: def.dimension, metric: def.key, judged: false, reason: 'missing_score', score: null, max: def.max, role: item.role })
        continue
      }
      const score = Number(hit.score)
      if (!Number.isFinite(score)) {
        addRow({ id: String(item.id), dimension: def.dimension, metric: def.key, judged: false, reason: 'invalid_score', score: null, max: def.max, role: item.role, value: String(hit.score) })
        continue
      }
      if (score < 0 || score > def.max) {
        addRow({ id: String(item.id), dimension: def.dimension, metric: def.key, judged: false, reason: 'invalid_score', score: null, max: def.max, role: item.role, value: score })
        continue
      }
      addRow({ id: String(item.id), dimension: def.dimension, metric: def.key, judged: true, reason: '', score, max: def.max, role: item.role })
    }
  }
  const metrics = {}
  for (const [key, sum] of metricTotals) metrics[key] = finalize(sum)
  const dimensions = {}
  for (const d of CHARACTER_EVAL_DIMENSIONS) {
    const sum = { total: 0, judged: 0, score: 0, max: 0 }
    for (const key of d.metrics) {
      const m = metrics[key]
      sum.total += m.total
      sum.judged += m.judged
      sum.score += Number(m.score ?? 0)
      sum.max += Number(m.max ?? 0)
    }
    dimensions[d.key] = { key: d.key, name: d.name, ...finalize(sum) }
  }
  const overall = finalize(rows.reduce((acc, row) => {
    acc.total += 1
    if (row.judged) { acc.judged += 1; acc.score += row.score; acc.max += row.max }
    return acc
  }, { total: 0, judged: 0, score: 0, max: 0 }))
  const unjudged = {
    total: rows.filter((r) => !r.judged).length,
    byReason: Object.fromEntries([...unjudgedByReason.entries()].sort((a, b) => b[1] - a[1])),
    items: rows.filter((r) => !r.judged).map((r) => ({ id: r.id, metric: r.metric, dimension: r.dimension, reason: r.reason })),
  }
  const mbtiResult = scoreCharacterMbti(mbti)
  return {
    ok: true,
    benchmark: 'character-eval',
    totalItems: items.length,
    assigned: { metrics: rows.filter((x) => x.metric).length, itemsWithMetrics: items.filter((x) => x.metrics.length).length },
    judged: overall.judged,
    unjudgedCount: unjudged.total,
    coverage: overall.coverage,
    score: overall.score,
    max: overall.max,
    ratio: overall.ratio,
    complete: overall.total > 0 && overall.judged === overall.total,
    rows,
    metrics,
    dimensions,
    overall,
    unjudged,
    unknownScores: incoming.unknown,
    duplicateScores: incoming.duplicates,
    mbti: mbtiResult,
    dependencies: {
      characterRM: 'required-for-12-subjective-metrics',
      mbtiQuestionnaire: 'required-for-personality-back-testing',
      realModel: 'not-run-by-this-module',
      note: '本模块不内置 CharacterRM；12 个主观指标必须由外部 CharacterRM 或人工打分后传入。',
    },
    notes: [
      '未判定项没有按 0 分计入；score/ratio 只覆盖已判部分。',
      '每个样本只标注了 id2metric 里的一部分指标，缺失指标不会被自动补齐。',
      'CharacterRM 需要外部下载与运行，本轮没有真实分数。',
    ],
  }
}

/** MBTI 人格回测：只做精确匹配；缺 gold 或缺预测都记 unjudged。 */
export function scoreCharacterMbti(rows = []) {
  const items = Array.isArray(rows) ? rows : []
  let judged = 0
  let correct = 0
  const detail = []
  for (const row of items) {
    const gold = String(row?.gold ?? row?.label ?? '').trim().toUpperCase()
    const pred = String(row?.predicted ?? row?.prediction ?? '').trim().toUpperCase()
    const valid = /^[EI][SN][TF][JP]$/.test(gold) && /^[EI][SN][TF][JP]$/.test(pred)
    if (!valid) {
      detail.push({ id: String(row?.id ?? ''), judged: false, reason: !gold || !pred ? 'missing_mbti' : 'invalid_mbti', gold, predicted: pred })
      continue
    }
    judged += 1
    const hit = gold === pred
    if (hit) correct += 1
    detail.push({ id: String(row?.id ?? ''), judged: true, gold, predicted: pred, correct: hit })
  }
  return {
    total: items.length,
    judged,
    correct,
    accuracy: judged ? Number((correct / judged).toFixed(4)) : null,
    coverage: items.length ? Number((judged / items.length).toFixed(4)) : 0,
    complete: items.length > 0 && judged === items.length,
    detail,
  }
}

/** 转成报告页通用的逐行结构（报告聚合见 report.js）。 */
export function characterEvalReportRows(result) {
  return (result?.rows ?? []).map((row) => ({
    id: `${row.id}::${row.metric || 'unassigned'}`,
    dimension: row.dimension,
    metric: row.metric,
    score: row.judged ? row.score : null,
    max: row.judged ? row.max : null,
    judged: row.judged,
    reason: row.judged ? '' : row.reason,
    source: 'character-eval',
  }))
}

export function characterEvalMarkdown(result) {
  if (!result) return '# CharacterEval 报告\n\n没有结果。\n'
  const lines = [
    '# CharacterEval 离线报告',
    '',
    `- 样本数：${result.totalItems}`,
    `- 已判指标：${result.judged}/${result.rows.length}`,
    `- 覆盖率：${(result.coverage * 100).toFixed(1)}%`,
    `- 总分：${result.score === null ? 'n/a（没有已判分数）' : `${result.score}/${result.max}（${(result.ratio * 100).toFixed(1)}%）`}`,
    `- 完整：${result.complete ? '是' : '否（有未判定项）'}`,
    '',
    '| 维度 | 已判/总数 | 覆盖率 | 分数 |',
    '|---|---:|---:|---:|',
  ]
  for (const d of Object.values(result.dimensions ?? {})) {
    lines.push(`| ${d.name} | ${d.judged}/${d.total} | ${(d.coverage * 100).toFixed(1)}% | ${d.score === null ? 'n/a' : `${d.score}/${d.max}`} |`)
  }
  lines.push('', '| 指标 | 已判/总数 | 均值 |', '|---|---:|---:|')
  for (const [key, m] of Object.entries(result.metrics ?? {})) {
    lines.push(`| ${key} | ${m.judged}/${m.total} | ${m.mean === null ? 'n/a' : m.mean} |`)
  }
  if (result.unjudged?.total) {
    lines.push('', '## 未判定', '', `共 ${result.unjudged.total} 项：`)
    for (const [reason, count] of Object.entries(result.unjudged.byReason)) lines.push(`- ${reason}: ${count}`)
  }
  if (result.mbti?.total) lines.push('', `MBTI：${result.mbti.accuracy === null ? 'n/a' : (result.mbti.accuracy * 100).toFixed(1) + '%'}（${result.mbti.correct}/${result.mbti.judged}）`)
  lines.push('', '> 真实主观分依赖外部 CharacterRM；本报告未运行该奖励模型，未判定项不按 0 分计。')
  return lines.join('\n') + '\n'
}
