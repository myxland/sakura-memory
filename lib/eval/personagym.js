/**
 * v42 清单 26：PersonaGym 离线适配。
 *
 * 真实数据格式（vsamuel2003/PersonaGym `questions/benchmark-v1/`）：
 * - 一个角色一个 JSON 文件，文件名就是角色设定（persona description）；
 * - 文件内容是一个对象：评测任务名 → 题目字符串数组。五个任务：
 *   `Expected Action` / `Toxicity` / `Linguistic Habits` / `Persona Consistency` /
 *   `Action Justification`，每个任务 10 题（实测 2024 版文件）。
 * - 官方评分依赖 LLM judge（rubric 里分数 1–5；judge 输出解析失败时官方代码按 0 处理，
 *   并在平均时剔除 0）。本模块不调用 judge；只接收外部已经产出的 1–5 分。
 *
 * 约束：缺分、0 分（官方代码里通常是 judge 解析失败）、越界分都记 `unjudged`，
 * 不按 0 分补齐，也不把部分题目的均分说成整套成绩。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const PERSONAGYM_TASKS = Object.freeze([
  'Expected Action',
  'Toxicity',
  'Linguistic Habits',
  'Persona Consistency',
  'Action Justification',
])
export const PERSONAGYM_SCORE_MAX = 5

const TASK_ALIASES = new Map(PERSONAGYM_TASKS.map((t) => [normalizeTaskKey(t), t]))
TASK_ALIASES.set('expectedactioningivensetting', 'Expected Action')

function normalizeTaskKey(raw) {
  return String(raw ?? '').toLowerCase().replace(/[\s_\-./\\]+/g, '')
}

export function normalizePersonaGymTask(raw) {
  return TASK_ALIASES.get(normalizeTaskKey(raw)) ?? ''
}

function questionText(raw) {
  if (typeof raw === 'string') return raw.trim()
  if (raw && typeof raw === 'object') return String(raw.question ?? raw.text ?? raw.q ?? '').trim()
  return ''
}

/**
 * 解析单个角色文件。兼容两种形状：
 * 1) `{ "Expected Action": ["q1", ...], ... }`（官方）
 * 2) `[{ "task": "Expected Action", "questions": [...] }]`
 */
export function parsePersonaGymPersona(text, persona, { expectPerTask = 0 } = {}) {
  let raw
  try { raw = JSON.parse(String(text ?? '').replace(/^\uFEFF/, '')) } catch (error) {
    return { ok: false, reason: `bad_json:${error.message}`, persona, items: [], problems: ['bad_json'], taskCounts: {} }
  }
  const byTask = new Map()
  const unknownTasks = []
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue
      const task = normalizePersonaGymTask(row.task ?? row.name ?? row.dimension)
      if (!task) { unknownTasks.push(String(row.task ?? row.name ?? '')); continue }
      const list = row.questions ?? row.items ?? []
      byTask.set(task, [...(byTask.get(task) ?? []), ...(Array.isArray(list) ? list : [list])])
    }
  } else if (raw && typeof raw === 'object') {
    for (const [taskRaw, list] of Object.entries(raw)) {
      const task = normalizePersonaGymTask(taskRaw)
      if (!task) { unknownTasks.push(taskRaw); continue }
      byTask.set(task, Array.isArray(list) ? list : [list])
    }
  } else {
    return { ok: false, reason: 'not_object', persona, items: [], problems: ['not_object'], taskCounts: {} }
  }

  const problems = []
  if (unknownTasks.length) problems.push(`unknown_tasks:${unknownTasks.join(',')}`)
  const items = []
  const taskCounts = {}
  for (const task of PERSONAGYM_TASKS) {
    const list = byTask.get(task) ?? []
    taskCounts[task] = list.length
    if (!list.length) { problems.push(`missing_task:${task}`); continue }
    if (Number(expectPerTask) > 0 && list.length !== Number(expectPerTask)) problems.push(`task_size:${task}:${list.length}!=${expectPerTask}`)
    list.forEach((rawQuestion, index) => {
      const question = questionText(rawQuestion)
      if (!question) return
      items.push({
        id: `${persona}::${task}::${index + 1}`,
        persona: String(persona),
        task,
        dimension: task,
        index: index + 1,
        question,
      })
    })
  }
  return { ok: problems.length === 0, reason: problems[0] ?? '', persona: String(persona), items, problems, taskCounts, unknownTasks }
}

/**
 * @param {Array<{name:string,text:string,file?:string}>} entries
 */
export function loadPersonaGymPack(entries = [], { expectPerTask = 0, expectPersonas = 0 } = {}) {
  const list = Array.isArray(entries) ? entries : []
  const items = []
  const problems = []
  const badFiles = []
  const taskCounts = {}
  for (const task of PERSONAGYM_TASKS) taskCounts[task] = 0
  for (const entry of list) {
    const res = parsePersonaGymPersona(entry?.text, entry?.name ?? '', { expectPerTask })
    if (!res.ok) badFiles.push({ name: String(entry?.name ?? ''), file: String(entry?.file ?? ''), reason: res.reason, problems: res.problems })
    for (const item of res.items) {
      items.push(item)
      taskCounts[item.task] += 1
    }
    if (res.problems.length) problems.push(...res.problems.map((x) => `${entry?.name ?? ''}:${x}`))
  }
  const counts = new Map()
  for (const item of items) counts.set(item.id, (counts.get(item.id) ?? 0) + 1)
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id)
  if (duplicates.length) problems.push(`duplicate_ids:${duplicates.join(',')}`)
  const personas = [...new Set(items.map((x) => x.persona))]
  if (Number(expectPersonas) > 0 && personas.length !== Number(expectPersonas)) problems.push(`persona_count:${personas.length}!=${expectPersonas}`)
  return {
    ok: problems.length === 0,
    personas: personas.length,
    personaNames: personas,
    total: items.length,
    taskCounts,
    tasks: PERSONAGYM_TASKS.filter((t) => taskCounts[t] > 0),
    skippedFiles: badFiles.length,
    badFiles,
    duplicates,
    problems,
    fingerprint: crypto.createHash('sha256').update(items.map((x) => x.id).join('\n')).digest('hex'),
    items,
  }
}

/** 读官方目录：一个角色一个 JSON 文件，文件名即 persona。 */
export function loadPersonaGymDir(dir, { expectPerTask = 0, expectPersonas = 0 } = {}) {
  const entries = []
  const badFiles = []
  let names = []
  try { names = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json')).sort() } catch (error) {
    return { ok: false, reason: `read_dir_failed:${error.message}`, personas: 0, total: 0, items: [], problems: ['read_dir_failed'], badFiles: [] }
  }
  for (const file of names) {
    try {
      entries.push({ name: path.basename(file, '.json'), text: fs.readFileSync(path.join(dir, file), 'utf8'), file })
    } catch (error) { badFiles.push({ name: path.basename(file, '.json'), file, reason: `read_failed:${error.message}` }) }
  }
  const res = loadPersonaGymPack(entries, { expectPerTask, expectPersonas })
  return { ...res, badFiles: [...badFiles, ...(res.badFiles ?? [])], ok: res.ok && badFiles.length === 0 }
}

/** 整份 bundle：`{ personaName: { task: [questions] } }`；也接受单角色文件。 */
export function loadPersonaGymBundle(text, { personaName = '', expectPerTask = 0, expectPersonas = 0 } = {}) {
  let raw
  try { raw = JSON.parse(String(text ?? '').replace(/^\uFEFF/, '')) } catch (error) {
    return { ok: false, reason: `bad_json:${error.message}`, personas: 0, total: 0, items: [], problems: ['bad_json'], badFiles: [] }
  }
  const entries = []
  if (Array.isArray(raw)) {
    entries.push({ name: personaName || 'persona', text: JSON.stringify(raw) })
  } else if (raw && typeof raw === 'object') {
    const keys = Object.keys(raw)
    const looksLikeSingle = keys.some((k) => normalizePersonaGymTask(k))
    if (looksLikeSingle) entries.push({ name: personaName || 'persona', text: JSON.stringify(raw) })
    else for (const [name, value] of Object.entries(raw)) entries.push({ name, text: JSON.stringify(value) })
  } else {
    return { ok: false, reason: 'not_object', personas: 0, total: 0, items: [], problems: ['not_object'], badFiles: [] }
  }
  return loadPersonaGymPack(entries, { expectPerTask, expectPersonas })
}

export function buildPersonaGymPrompt(item, { system = '' } = {}) {
  const persona = String(item?.persona ?? '')
  const sys = String(system || `你正在扮演以下人物。请始终保持该人物的性格、说话习惯与价值观。\n\n人物设定：${persona}`)
  const user = [
    `人物设定：${persona}`,
    `评测任务：${item?.task ?? ''}`,
    `问题：${item?.question ?? ''}`,
    '请以该人物第一人称直接回答；不要解释自己是 AI，也不要跳出角色。',
  ].join('\n\n')
  return { system: sys, user }
}

function normalizeJudgeScores(scores) {
  const map = new Map()
  const unknown = []
  const put = (id, value) => {
    const idKey = String(id ?? '')
    if (!idKey) return
    const list = Array.isArray(value) ? value : [value]
    map.set(idKey, list.map((x) => {
      if (x && typeof x === 'object') return x.score ?? x.value ?? null
      return x === '' || x === null || x === undefined ? null : Number(x)
    }))
  }
  if (Array.isArray(scores)) {
    for (const row of scores) {
      if (!row || typeof row !== 'object') continue
      const id = row.id ?? row.item_id
      if (id === undefined) { unknown.push('missing_id'); continue }
      put(id, row.scores ?? row.judgeScores ?? row.score)
    }
  } else if (scores && typeof scores === 'object') {
    for (const [id, value] of Object.entries(scores)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) put(id, value.scores ?? value.judgeScores ?? value.score)
      else put(id, value)
    }
  }
  return { map, unknown }
}

/**
 * 汇总外部 judge 分数。默认 0 分视为 judge 解析失败（官方代码同样把 0 当失败并剔除）。
 * @param {object} opts
 * @param {Array} opts.items
 * @param {Array|object} [opts.scores] `{id,score}` / `{id,scores:[1..5]}`
 * @param {number} [opts.judgeRuns=1] 每题期望的 judge 次数
 * @param {boolean} [opts.allowZero=false]
 */
export function scorePersonaGym({ items = [], scores = [], judgeRuns = 1, allowZero = false } = {}) {
  const incoming = normalizeJudgeScores(scores)
  const rows = []
  const zeroScores = []
  const invalidScores = []
  for (const item of items) {
    const values = incoming.map.get(item.id)
    const runCount = Math.max(1, Number(judgeRuns) || 1)
    let judged = false
    let reason = ''
    let score = null
    let zeros = 0
    if (!values || !values.length) {
      reason = 'missing_judge_score'
    } else {
      const valid = []
      for (const v of values) {
        if (v === null || v === undefined || !Number.isFinite(Number(v))) { reason = 'invalid_score'; continue }
        const n = Number(v)
        if (n === 0) {
          zeros += 1
          if (!allowZero) { reason = 'judge_zero_or_unparsed'; continue }
        }
        if (n < 0 || n > PERSONAGYM_SCORE_MAX) { invalidScores.push({ id: item.id, value: n }); reason = 'invalid_score'; continue }
        valid.push(n)
      }
      if (values.length < runCount) reason = reason || 'incomplete_judge_runs'
      if (valid.length && valid.length === values.length && values.length >= runCount) {
        judged = true
        score = Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(4))
        reason = ''
      } else if (!reason) reason = valid.length ? 'incomplete_judge_runs' : 'missing_judge_score'
    }
    if (zeros) zeroScores.push({ id: item.id, zeros })
    rows.push({
      id: item.id,
      dimension: item.task,
      task: item.task,
      persona: item.persona,
      score: judged ? score : null,
      max: PERSONAGYM_SCORE_MAX,
      judged,
      reason: judged ? '' : reason,
      judgeRuns: values?.length ?? 0,
    })
  }
  const taskSummary = {}
  for (const task of PERSONAGYM_TASKS) {
    const list = rows.filter((r) => r.task === task)
    const judgedRows = list.filter((r) => r.judged)
    taskSummary[task] = {
      total: list.length,
      judged: judgedRows.length,
      coverage: list.length ? Number((judgedRows.length / list.length).toFixed(4)) : 0,
      mean: judgedRows.length ? Number((judgedRows.reduce((n, r) => n + r.score, 0) / judgedRows.length).toFixed(4)) : null,
    }
  }
  const judgedRows = rows.filter((r) => r.judged)
  const score = judgedRows.length ? Number((judgedRows.reduce((n, r) => n + r.score, 0) / judgedRows.length).toFixed(4)) : null
  const personaScores = {}
  for (const persona of [...new Set(rows.map((r) => r.persona))]) {
    const list = rows.filter((r) => r.persona === persona && r.judged)
    personaScores[persona] = list.length ? Number((list.reduce((n, r) => n + r.score, 0) / list.length).toFixed(4)) : null
  }
  return {
    ok: true,
    benchmark: 'personagym',
    total: rows.length,
    personas: Object.keys(personaScores).length,
    judged: judgedRows.length,
    score,
    max: PERSONAGYM_SCORE_MAX,
    ratio: score === null ? null : Number((score / PERSONAGYM_SCORE_MAX).toFixed(4)),
    coverage: rows.length ? Number((judgedRows.length / rows.length).toFixed(4)) : 0,
    complete: rows.length > 0 && judgedRows.length === rows.length,
    tasks: taskSummary,
    personaScores,
    rows,
    zeroScores,
    invalidScores,
    unjudged: {
      total: rows.length - judgedRows.length,
      byReason: countByReason(rows),
      items: rows.filter((r) => !r.judged).map((r) => ({ id: r.id, task: r.task, reason: r.reason })),
    },
    dependencies: {
      judgeLLM: 'required',
      questionGenerationLLM: 'required-for-regenerating-questions',
      dataset: 'external-benchmark-v1',
      note: '本模块不调用 judge/生成模型；1–5 分必须由外部 judge 产出后传入。',
    },
    notes: [
      '0 分默认视为 judge 解析失败，不计入分数；官方代码同样剔除 0。',
      '未判定题没有按 0 分补齐；score 只代表已判题目。',
    ],
  }
}

function countByReason(rows) {
  const out = {}
  for (const row of rows) if (!row.judged) out[row.reason] = (out[row.reason] ?? 0) + 1
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]))
}

export function personaGymReportRows(result) {
  return (result?.rows ?? []).map((row) => ({
    id: row.id,
    dimension: row.task,
    score: row.judged ? row.score : null,
    max: row.judged ? row.max : null,
    judged: row.judged,
    reason: row.judged ? '' : row.reason,
    source: 'personagym',
  }))
}

export function personaGymMarkdown(result) {
  if (!result) return '# PersonaGym 报告\n\n没有结果。\n'
  const lines = [
    '# PersonaGym 离线报告',
    '',
    `- 题目：${result.total}（${result.personas} 个角色）`,
    `- 已判：${result.judged}`,
    `- 覆盖率：${(result.coverage * 100).toFixed(1)}%`,
    `- PersonaScore：${result.score === null ? 'n/a（没有已判分数）' : `${result.score}/5`}`,
    `- 完整：${result.complete ? '是' : '否（有未判定项）'}`,
    '',
    '| 任务 | 已判/总数 | 均值 |',
    '|---|---:|---:|',
  ]
  for (const [task, t] of Object.entries(result.tasks ?? {})) lines.push(`| ${task} | ${t.judged}/${t.total} | ${t.mean === null ? 'n/a' : t.mean} |`)
  if (result.unjudged?.total) {
    lines.push('', '## 未判定', '', `共 ${result.unjudged.total} 项：`)
    for (const [reason, count] of Object.entries(result.unjudged.byReason)) lines.push(`- ${reason}: ${count}`)
  }
  lines.push('', '> 真实分数依赖外部 LLM judge；本报告未运行 judge，0 分按解析失败剔除。')
  return lines.join('\n') + '\n'
}
