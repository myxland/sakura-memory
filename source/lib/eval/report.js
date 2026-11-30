/**
 * v42 清单 27：评测 UI / 报告页后端数据结构（纯离线聚合）。
 *
 * 只做「把已经产出的逐项结果汇总成页面可消费的结构」：
 * - baseline / routed 两侧的分数、覆盖率、逐维度对比、未判定明细；
 * - 缺分、失败、部分评分一律不按 0 分补齐；没有已判分数时 `score`/`ratio` 为 `null`；
 * - 不推断满分、不伪造 `max`。
 *
 * 本模块不改 `lib/index.js` / `client.js`，也不注册 HTTP 路由；后续接入时由
 * 路由层调用 `buildEvalReport(...)`，把 `report.page` 直接返回给客户端即可。
 */
export const EVAL_REPORT_SCHEMA_VERSION = 1

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

/**
 * 归一化一行评测结果。支持：
 * `{id, dimension, score, max, judged}` / `{id, dimension, score, max, ok, error}` /
 * `{id, dimension, error}`（失败）。
 */
export function normalizeReportRow(raw, index = 0) {
  const id = String(raw?.id ?? `row-${index + 1}`)
  const dimension = String(raw?.dimension ?? raw?.task ?? raw?.metric ?? 'default')
  const rawScore = raw?.score
  const rawMax = raw?.max
  const score = rawScore === null || rawScore === undefined || rawScore === '' ? null : Number(rawScore)
  const max = rawMax === null || rawMax === undefined || rawMax === '' ? null : Number(rawMax)
  let judged = false
  let reason = ''
  if (raw?.judged === false) {
    judged = false
    reason = String(raw?.reason ?? 'unjudged')
  } else if (raw?.ok === false || raw?.error) {
    judged = false
    reason = raw?.error ? `error:${raw.error}` : 'failed'
  } else if (raw?.fullyJudged === false || raw?.complete === false) {
    judged = false
    reason = 'partial_judged'
  } else if (!isFiniteNumber(score) || !isFiniteNumber(max) || max <= 0) {
    judged = false
    reason = score === null || score === undefined ? 'missing_score' : !isFiniteNumber(score) ? 'invalid_score' : 'invalid_max'
  } else {
    judged = true
  }
  return {
    id,
    dimension,
    score: judged ? score : null,
    max: judged ? max : null,
    judged,
    reason: judged ? '' : (reason || 'unjudged'),
    source: String(raw?.source ?? ''),
    label: raw?.label ?? null,
    metric: raw?.metric ?? null,
  }
}

/** 把通用 items（HeartBench / 各适配器报告）转成报告行。 */
export function rowsFromItems(items = [], { source = '', dimensionKeys = ['dimension', 'task', 'metric'], idKeys = ['id', 'qid', 'question_id'] } = {}) {
  const list = Array.isArray(items) ? items : []
  return list.map((raw, index) => {
    let dimension = 'default'
    for (const k of dimensionKeys) if (raw?.[k] !== undefined && raw?.[k] !== '') { dimension = String(raw[k]); break }
    let id = ''
    for (const k of idKeys) if (raw?.[k] !== undefined && raw?.[k] !== '') { id = String(raw[k]); break }
    return normalizeReportRow({ ...raw, id: id || `row-${index + 1}`, dimension, source: raw?.source ?? source }, index)
  })
}

function emptySummary() {
  return { total: 0, judged: 0, unjudged: 0, score: null, max: null, ratio: null, coverage: 0, complete: false }
}

/**
 * 汇总一组行。没有已判分数时 score/max/ratio 都是 null（不是 0）。
 */
export function aggregateReportRows(rows = []) {
  const list = (Array.isArray(rows) ? rows : []).map((row, i) => normalizeReportRow(row, i))
  const judgedRows = list.filter((r) => r.judged)
  const score = judgedRows.length ? Number(judgedRows.reduce((n, r) => n + r.score, 0).toFixed(4)) : null
  const max = judgedRows.length ? Number(judgedRows.reduce((n, r) => n + r.max, 0).toFixed(4)) : null
  const byDimension = {}
  for (const row of list) {
    if (!byDimension[row.dimension]) byDimension[row.dimension] = { total: 0, judged: 0, score: 0, max: 0, reasons: {} }
    const d = byDimension[row.dimension]
    d.total += 1
    if (row.judged) { d.judged += 1; d.score += row.score; d.max += row.max }
    else d.reasons[row.reason] = (d.reasons[row.reason] ?? 0) + 1
  }
  const dimensions = {}
  for (const [key, d] of Object.entries(byDimension)) {
    dimensions[key] = {
      key,
      total: d.total,
      judged: d.judged,
      unjudged: d.total - d.judged,
      score: d.judged ? Number(d.score.toFixed(4)) : null,
      max: d.judged ? Number(d.max.toFixed(4)) : null,
      ratio: d.judged && d.max > 0 ? Number((d.score / d.max).toFixed(4)) : null,
      coverage: d.total ? Number((d.judged / d.total).toFixed(4)) : 0,
      complete: d.total > 0 && d.judged === d.total,
      unjudgedByReason: Object.fromEntries(Object.entries(d.reasons).sort((a, b) => b[1] - a[1])),
    }
  }
  const reasons = {}
  for (const row of list) if (!row.judged) reasons[row.reason] = (reasons[row.reason] ?? 0) + 1
  return {
    ...emptySummary(),
    total: list.length,
    judged: judgedRows.length,
    unjudged: list.length - judgedRows.length,
    score,
    max,
    ratio: score !== null && max > 0 ? Number((score / max).toFixed(4)) : null,
    coverage: list.length ? Number((judgedRows.length / list.length).toFixed(4)) : 0,
    complete: list.length > 0 && judgedRows.length === list.length,
    byDimension: dimensions,
    unjudgedByReason: Object.fromEntries(Object.entries(reasons).sort((a, b) => b[1] - a[1])),
    unjudgedItems: list.filter((r) => !r.judged).map((r) => ({ id: r.id, dimension: r.dimension, reason: r.reason, source: r.source })),
  }
}

function rowsFromInput(input) {
  if (!input) return null
  if (Array.isArray(input)) return input.map((row, i) => normalizeReportRow(row, i))
  if (Array.isArray(input.rows)) return input.rows.map((row, i) => normalizeReportRow(row, i))
  if (Array.isArray(input.items)) return rowsFromItems(input.items, { source: input.kind ?? input.label ?? '' })
  return null
}

function sectionFrom(input, label) {
  const rows = rowsFromInput(input)
  if (!rows) return null
  const agg = aggregateReportRows(rows)
  return {
    label: String(input?.label ?? label ?? ''),
    total: agg.total,
    judged: agg.judged,
    unjudged: agg.unjudged,
    score: agg.score,
    max: agg.max,
    ratio: agg.ratio,
    coverage: agg.coverage,
    complete: agg.complete,
    byDimension: agg.byDimension,
  }
}

function pairSections(baselineRows, routedRows) {
  if (!baselineRows || !routedRows) return null
  const base = new Map(baselineRows.map((r) => [r.id, r]))
  const treat = new Map(routedRows.map((r) => [r.id, r]))
  const ids = [...new Set([...base.keys(), ...treat.keys()])]
  let paired = 0
  let baselineScore = 0
  let routedScore = 0
  let baselineMax = 0
  let routedMax = 0
  const missingInRouted = []
  const missingInBaseline = []
  const unjudgedPairs = []
  const improved = []
  const worsened = []
  const unchanged = []
  const byDimension = {}
  for (const id of ids) {
    const b = base.get(id)
    const r = treat.get(id)
    if (!b) { missingInBaseline.push(id); continue }
    if (!r) { missingInRouted.push(id); continue }
    if (!b.judged || !r.judged) { unjudgedPairs.push({ id, baseline: b.reason || 'judged', routed: r.reason || 'judged' }); continue }
    paired += 1
    baselineScore += b.score
    routedScore += r.score
    baselineMax += b.max
    routedMax += r.max
    const delta = r.score - b.score
    if (delta > 0) improved.push(id)
    else if (delta < 0) worsened.push(id)
    else unchanged.push(id)
    if (!byDimension[b.dimension]) byDimension[b.dimension] = { baseline: 0, routed: 0, baselineMax: 0, routedMax: 0, paired: 0, improved: 0, worsened: 0 }
    const d = byDimension[b.dimension]
    d.baseline += b.score; d.routed += r.score; d.baselineMax += b.max; d.routedMax += r.max; d.paired += 1
    if (delta > 0) d.improved += 1
    if (delta < 0) d.worsened += 1
  }
  const deltaScore = paired ? Number((routedScore - baselineScore).toFixed(4)) : null
  const unpaired = missingInRouted.length + missingInBaseline.length + unjudgedPairs.length
  return {
    comparable: paired > 0 && missingInRouted.length === 0 && missingInBaseline.length === 0 && unjudgedPairs.length === 0,
    partial: paired > 0 && unpaired > 0,
    paired,
    unpaired,
    missingInRouted,
    missingInBaseline,
    unjudgedPairs,
    baseline: paired ? Number(baselineScore.toFixed(4)) : null,
    routed: paired ? Number(routedScore.toFixed(4)) : null,
    delta: deltaScore,
    deltaRatio: paired && baselineMax > 0 ? Number(((routedScore - baselineScore) / baselineMax).toFixed(4)) : null,
    deltaPercent: paired && baselineScore > 0 ? Number((((routedScore - baselineScore) / baselineScore) * 100).toFixed(2)) : null,
    improved: improved.length,
    worsened: worsened.length,
    unchanged: unchanged.length,
    improvedIds: improved,
    worsenedIds: worsened,
    byDimension,
  }
}

function normalizeSources(sources) {
  const list = Array.isArray(sources) ? sources : []
  return list.map((source, index) => {
    const rows = rowsFromInput(source) ?? []
    const agg = aggregateReportRows(rows)
    return {
      kind: String(source?.kind ?? source?.id ?? `source-${index + 1}`),
      label: String(source?.label ?? source?.kind ?? `source-${index + 1}`),
      total: agg.total,
      judged: agg.judged,
      unjudged: agg.unjudged,
      coverage: agg.coverage,
      score: agg.score,
      max: agg.max,
      ratio: agg.ratio,
      complete: agg.complete,
      meta: source?.meta ?? {},
      rows,
    }
  })
}

/**
 * 构建报告页后端结构。
 * @param {object} opts
 * @param {Array} [opts.sources] `{kind,label,rows|items,meta}`
 * @param {Array|object} [opts.baseline] 基线逐行结果
 * @param {Array|object} [opts.routed] 路由/实验组逐行结果
 */
export function buildEvalReport({
  title = '评测报告',
  sources = [],
  baseline = null,
  routed = null,
  generatedAt = new Date().toISOString(),
  meta = {},
  notes = [],
} = {}) {
  const sourceList = normalizeSources(sources)
  const allRows = sourceList.flatMap((s) => s.rows)
  const overall = aggregateReportRows(allRows)
  const baselineRows = rowsFromInput(baseline)
  const routedRows = rowsFromInput(routed)
  const baselineSection = sectionFrom(baseline, 'baseline')
  const routedSection = sectionFrom(routed, 'routed')
  const delta = pairSections(baselineRows, routedRows)
  const dimensionKeys = [...new Set([
    ...Object.keys(overall.byDimension),
    ...Object.keys(baselineSection?.byDimension ?? {}),
    ...Object.keys(routedSection?.byDimension ?? {}),
  ])]
  const dimensions = dimensionKeys.map((key) => {
    const b = baselineSection?.byDimension?.[key] ?? null
    const r = routedSection?.byDimension?.[key] ?? null
    const d = delta?.byDimension?.[key] ?? null
    return {
      key,
      baseline: b,
      routed: r,
      delta: d ? {
        paired: d.paired,
        delta: Number((d.routed - d.baseline).toFixed(4)),
        deltaRatio: d.baselineMax > 0 ? Number(((d.routed - d.baseline) / d.baselineMax).toFixed(4)) : null,
        improved: d.improved,
        worsened: d.worsened,
      } : null,
      overall: overall.byDimension[key] ?? null,
    }
  })
  const warnings = []
  if (!sourceList.length && !baselineRows && !routedRows) warnings.push('no_input_rows')
  if (overall.total > 0 && overall.judged === 0) warnings.push('no_judged_rows')
  if (overall.unjudged > 0) warnings.push(`unjudged_rows:${overall.unjudged}`)
  if (delta && !delta.comparable) warnings.push('baseline_routed_not_comparable')
  const duplicateIds = [...allRows.reduce((m, r) => m.set(r.id, (m.get(r.id) ?? 0) + 1), new Map())].filter(([, n]) => n > 1).map(([id]) => id)
  if (duplicateIds.length) warnings.push(`duplicate_row_ids:${duplicateIds.slice(0, 10).join(',')}`)
  const provenance = String(meta.provenance ?? 'offline_fixture')
  const allNotes = [
    '未判定项没有按 0 分计入；score/ratio 只覆盖已判部分。',
    ...(provenance === 'offline_fixture' ? ['本报告基于离线 fixture 或外部已有结果，不代表真实模型跑分。'] : []),
    ...notes,
  ]
  const report = {
    schemaVersion: EVAL_REPORT_SCHEMA_VERSION,
    ok: true,
    title: String(title),
    generatedAt: new Date(generatedAt).toISOString(),
    provenance,
    summary: {
      total: overall.total,
      judged: overall.judged,
      unjudged: overall.unjudged,
      coverage: overall.coverage,
      score: overall.score,
      max: overall.max,
      ratio: overall.ratio,
      complete: overall.complete,
    },
    baseline: baselineSection,
    routed: routedSection,
    delta,
    dimensions,
    coverage: {
      overall: { judged: overall.judged, total: overall.total, ratio: overall.coverage },
      baseline: baselineSection ? { judged: baselineSection.judged, total: baselineSection.total, ratio: baselineSection.coverage } : null,
      routed: routedSection ? { judged: routedSection.judged, total: routedSection.total, ratio: routedSection.coverage } : null,
      byDimension: Object.fromEntries(dimensionKeys.map((key) => [key, {
        baseline: baselineSection?.byDimension?.[key]?.coverage ?? null,
        routed: routedSection?.byDimension?.[key]?.coverage ?? null,
        overall: overall.byDimension[key]?.coverage ?? null,
      }])),
    },
    unjudged: {
      total: overall.unjudged,
      byReason: overall.unjudgedByReason,
      byDimension: Object.fromEntries(dimensionKeys.map((key) => [key, overall.byDimension[key]?.unjudgedByReason ?? {}])),
      items: overall.unjudgedItems,
    },
    sources: sourceList.map(({ rows, ...rest }) => rest),
    dataQuality: {
      fabricatedScores: false,
      zeroFill: false,
      inferredMax: false,
      missingScorePolicy: 'unjudged',
      realModelRun: meta.realModelRun === true,
    },
    warnings,
    notes: allNotes,
    rows: allRows,
    meta,
  }
  report.page = toReportPagePayload(report)
  return report
}

/** 给后续 client 用的稳定、扁平结构（不依赖内部 rows 细节）。 */
export function toReportPagePayload(report) {
  const section = (s) => (s ? {
    label: s.label,
    total: s.total,
    judged: s.judged,
    unjudged: s.unjudged,
    score: s.score,
    max: s.max,
    ratio: s.ratio,
    coverage: s.coverage,
    complete: s.complete,
  } : null)
  const hero = {
    baseline: section(report?.baseline),
    routed: section(report?.routed),
    delta: report?.delta ? {
      paired: report.delta.paired,
      unpaired: report.delta.unpaired,
      delta: report.delta.delta,
      deltaRatio: report.delta.deltaRatio,
      deltaPercent: report.delta.deltaPercent,
      improved: report.delta.improved,
      worsened: report.delta.worsened,
      comparable: report.delta.comparable,
      partial: report.delta.partial,
    } : null,
    coverage: report?.coverage?.overall ?? null,
    complete: report?.summary?.complete ?? false,
  }
  return {
    schemaVersion: report?.schemaVersion ?? EVAL_REPORT_SCHEMA_VERSION,
    generatedAt: report?.generatedAt ?? '',
    title: report?.title ?? '',
    provenance: report?.provenance ?? '',
    hero,
    dimensions: (report?.dimensions ?? []).map((d) => ({
      key: d.key,
      baseline: d.baseline ? { score: d.baseline.score, max: d.baseline.max, ratio: d.baseline.ratio, coverage: d.baseline.coverage } : null,
      routed: d.routed ? { score: d.routed.score, max: d.routed.max, ratio: d.routed.ratio, coverage: d.routed.coverage } : null,
      delta: d.delta,
      coverage: report?.coverage?.byDimension?.[d.key] ?? null,
      unjudged: d.overall?.unjudged ?? 0,
    })),
    coverageBars: [
      { key: 'overall', label: '总体', ...report?.coverage?.overall },
      ...(report?.coverage?.baseline ? [{ key: 'baseline', label: 'baseline', ...report.coverage.baseline }] : []),
      ...(report?.coverage?.routed ? [{ key: 'routed', label: 'routed', ...report.coverage.routed }] : []),
    ],
    unjudged: {
      total: report?.unjudged?.total ?? 0,
      byReason: Object.entries(report?.unjudged?.byReason ?? {}).map(([reason, count]) => ({ reason, count })),
      sample: (report?.unjudged?.items ?? []).slice(0, 50),
    },
    sources: (report?.sources ?? []).map((s) => ({ kind: s.kind, label: s.label, total: s.total, judged: s.judged, coverage: s.coverage, complete: s.complete })),
    warnings: report?.warnings ?? [],
    notes: report?.notes ?? [],
  }
}

export function evalReportMarkdown(report) {
  if (!report?.ok) return `# ${report?.title ?? '评测报告'}\n\n无法生成：${report?.reason ?? 'unknown'}\n`
  const lines = [
    `# ${report.title}`,
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 来源：${report.provenance}`,
    `- 总计：${report.summary.total} 行；已判 ${report.summary.judged}；未判定 ${report.summary.unjudged}；覆盖率 ${(report.summary.coverage * 100).toFixed(1)}%`,
    `- 分数：${report.summary.score === null ? 'n/a（没有已判分数）' : `${report.summary.score}/${report.summary.max}（${(report.summary.ratio * 100).toFixed(1)}%）`}`,
  ]
  if (report.baseline || report.routed) {
    lines.push('', '## baseline / routed', '', '| 组 | 已判/总 | 覆盖率 | 分数 |', '|---|---:|---:|---:|')
    for (const [name, s] of [['baseline', report.baseline], ['routed', report.routed]]) {
      if (!s) continue
      lines.push(`| ${name} | ${s.judged}/${s.total} | ${(s.coverage * 100).toFixed(1)}% | ${s.score === null ? 'n/a' : `${s.score}/${s.max}`} |`)
    }
    if (report.delta) {
      lines.push('', `- 可比对：${report.delta.comparable ? '是' : '否'}（成对 ${report.delta.paired}，未成对 ${report.delta.unpaired}）`)
      lines.push(`- Δ：${report.delta.delta === null ? 'n/a' : report.delta.delta}${report.delta.deltaPercent === null ? '' : `（${report.delta.deltaPercent >= 0 ? '+' : ''}${report.delta.deltaPercent}%）`}`)
      lines.push(`- 变好/变差：${report.delta.improved}/${report.delta.worsened}`)
    }
  }
  if (report.dimensions.length) {
    lines.push('', '## 分维度', '', '| 维度 | baseline | routed | 覆盖率(baseline/routed) | Δ |', '|---|---:|---:|---:|---:|')
    for (const d of report.dimensions) {
      const b = d.baseline?.score === null || d.baseline?.score === undefined ? 'n/a' : `${d.baseline.score}/${d.baseline.max}`
      const r = d.routed?.score === null || d.routed?.score === undefined ? 'n/a' : `${d.routed.score}/${d.routed.max}`
      const cov = `${d.baseline ? (d.baseline.coverage * 100).toFixed(0) : '-'}% / ${d.routed ? (d.routed.coverage * 100).toFixed(0) : '-'}%`
      lines.push(`| ${d.key} | ${b} | ${r} | ${cov} | ${d.delta?.delta ?? 'n/a'} |`)
    }
  }
  if (report.unjudged.total) {
    lines.push('', '## 未判定', '', `共 ${report.unjudged.total} 行：`)
    for (const [reason, count] of Object.entries(report.unjudged.byReason)) lines.push(`- ${reason}: ${count}`)
  }
  if (report.warnings.length) lines.push('', '## 警告', '', ...report.warnings.map((w) => `- ${w}`))
  lines.push('', '## 说明', '', ...report.notes.map((n) => `- ${n}`))
  return lines.join('\n') + '\n'
}
