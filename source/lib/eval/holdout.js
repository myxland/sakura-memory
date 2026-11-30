/**
 * v42 路由器 holdout 收益验证（离线，纯计算）。
 *
 * 输入是同一批题的两次**已产出**结果：
 * - `baseline`：未启用路由时的逐题得分；
 * - `routed`：启用路由后同一批题的逐题得分（可带 `policy` / `label` / `selected`）。
 *
 * 输出：选中集 precision / recall、总分与比例变化、误伤与漏选明细。
 * 任何一边缺题、分数不是有限数，都直接 `ok:false`——不做「缺题按 0 分」的补齐，
 * 也不把 holdout 上的数字说成全量成绩。
 */

function toRows(input) {
  if (input == null) return { ok: false, reason: 'missing_input', rows: [] }
  let list = null
  if (Array.isArray(input)) list = input
  else if (Array.isArray(input.items)) list = input.items
  else if (input.byId && typeof input.byId === 'object') list = Object.entries(input.byId).map(([id, v]) => ({ id, ...(v ?? {}) }))
  else if (typeof input === 'object') list = Object.entries(input).map(([id, v]) => (typeof v === 'number' ? { id, score: v } : { id, ...(v ?? {}) }))
  if (!list) return { ok: false, reason: 'unsupported_shape', rows: [] }
  const rows = []
  const invalid = []
  for (const raw of list) {
    const id = String(raw?.id ?? '')
    const score = Number(raw?.score)
    const max = raw?.max === undefined || raw?.max === null ? null : Number(raw.max)
    if (!id) { invalid.push({ id: '', reason: 'missing_id' }); continue }
    if (!Number.isFinite(score)) { invalid.push({ id, reason: raw?.error ? `error:${raw.error}` : 'score_not_finite' }); continue }
    if (max !== null && !Number.isFinite(max)) { invalid.push({ id, reason: 'max_not_finite' }); continue }
    rows.push({ ...raw, id, score, max })
  }
  return { ok: invalid.length === 0, reason: invalid.length ? 'invalid_rows' : '', rows, invalid }
}

function asNumber(n, digits = 4) {
  return Number.isFinite(n) ? Number(n.toFixed(digits)) : null
}

function isSelectedRow(row) {
  if (row.selected === true || row.selected === false) return row.selected
  const label = String(row.label ?? '').toLowerCase()
  if (label) return label !== 'normal'
  const policy = String(row.policy ?? '')
  if (policy) return policy !== 'normal'
  return false
}

/**
 * 计选中集收益。
 * @param {object} opts
 * @param {Array|object} opts.baseline 基线逐题结果
 * @param {Array|object} opts.routed 启路由后的逐题结果
 * @param {string[]|object} [opts.selectedIds] 显式选中集；缺省从 routed 行的 selected/label/policy 推断
 */
export function evaluateRouterBenefit({ baseline, routed, selectedIds = null, allowPartial = false } = {}) {
  const base = toRows(baseline)
  if (!base.ok) return { ok: false, reason: `baseline_${base.reason}`, invalid: base.invalid ?? [] }
  const treat = toRows(routed)
  if (!treat.ok) return { ok: false, reason: `routed_${treat.reason}`, invalid: treat.invalid ?? [] }

  const baseMap = new Map(base.rows.map((r) => [r.id, r]))
  const routMap = new Map(treat.rows.map((r) => [r.id, r]))
  const baseIds = [...baseMap.keys()]
  const routIds = [...routMap.keys()]
  const missingInRouted = baseIds.filter((id) => !routMap.has(id))
  const extraInRouted = routIds.filter((id) => !baseMap.has(id))
  if ((missingInRouted.length || extraInRouted.length) && !allowPartial) {
    return { ok: false, reason: 'id_mismatch', missingInRouted, extraInRouted, total: baseIds.length }
  }

  let selected
  const warnings = []
  if (Array.isArray(selectedIds)) {
    const known = new Set(baseIds)
    selected = new Set(selectedIds.map(String).filter((id) => known.has(id)))
    const unknown = selectedIds.map(String).filter((id) => !known.has(id))
    if (unknown.length) warnings.push(`selectedIds 中有 ${unknown.length} 个 id 不在结果里：${unknown.join(',')}`)
  } else if (selectedIds && typeof selectedIds === 'object') {
    selected = new Set(Object.entries(selectedIds).filter(([id, v]) => baseMap.has(id) && Boolean(v) && String(v).toLowerCase() !== 'normal').map(([id]) => id))
  } else {
    selected = new Set([...routMap.values()].filter(isSelectedRow).map((r) => r.id))
  }

  const ids = baseIds.filter((id) => routMap.has(id))
  if (ids.length === 0) return { ok: false, reason: 'empty_results', total: 0, note: '没有可比对的题，不产出收益结论。' }
  // 满分只在这一批题两边都提供时才统计，否则比例不可比。
  const maxUsable = ids.length > 0 && ids.every((id) => baseMap.get(id).max !== null && routMap.get(id).max !== null)
  let baselineTotal = 0
  let routedTotal = 0
  let baselineMax = 0
  let routedMax = 0
  let selectedCount = 0
  let selectedImproved = 0
  let selectedWorsened = 0
  let selectedDelta = 0
  let unselectedDelta = 0
  const improved = []
  const worsened = []
  const unchanged = []
  const items = []
  for (const id of ids) {
    const b = baseMap.get(id)
    const r = routMap.get(id)
    const delta = r.score - b.score
    baselineTotal += b.score
    routedTotal += r.score
    if (maxUsable) { baselineMax += b.max; routedMax += r.max }
    const picked = selected.has(id)
    if (picked) { selectedCount += 1; selectedDelta += delta } else { unselectedDelta += delta }
    if (delta > 0) improved.push(id)
    else if (delta < 0) worsened.push(id)
    else unchanged.push(id)
    if (picked && delta > 0) selectedImproved += 1
    if (picked && delta < 0) selectedWorsened += 1
    items.push({ id, baseline: b.score, routed: r.score, delta, selected: picked, policy: r.policy ?? '', label: r.label ?? '' })
  }

  const total = ids.length
  const delta = routedTotal - baselineTotal
  const percent = (n, d) => (d ? asNumber((n / d) * 100, 2) : null)
  return {
    ok: true,
    total,
    selected: selectedCount,
    precision: selectedCount ? asNumber(selectedImproved / selectedCount) : null,
    recall: improved.length ? asNumber(selectedImproved / improved.length) : null,
    harmRate: selectedCount ? asNumber(selectedWorsened / selectedCount) : null,
    selectedDelta,
    unselectedDelta,
    meanSelectedDelta: selectedCount ? asNumber(selectedDelta / selectedCount) : null,
    improved: improved.length,
    worsened: worsened.length,
    unchanged: unchanged.length,
    improvedButNotSelected: improved.filter((id) => !selected.has(id)),
    selectedButWorse: worsened.filter((id) => selected.has(id)),
    score: {
      baseline: baselineTotal,
      routed: routedTotal,
      delta,
      baselineMax: maxUsable ? baselineMax : null,
      routedMax: maxUsable ? routedMax : null,
      baselineRatio: maxUsable && baselineMax ? asNumber(baselineTotal / baselineMax) : null,
      routedRatio: maxUsable && routedMax ? asNumber(routedTotal / routedMax) : null,
      deltaRatio: maxUsable && baselineMax ? asNumber(delta / baselineMax) : null,
      percent: percent(delta, baselineTotal),
    },
    warnings,
    items,
    note: 'holdout 上的结果只代表这批题，不代表 HeartBench 296 全量。',
  }
}

/** 选一张表读：`selected`/`policy`/`label` 任一非 normal 即选中。 */
export function selectionFromRows(routed) {
  const rows = toRows(routed)
  if (!rows.ok) return { ok: false, reason: rows.reason }
  return { ok: true, selectedIds: rows.rows.filter(isSelectedRow).map((r) => r.id) }
}

export function routerBenefitMarkdown(result) {
  if (!result?.ok) return `# 路由器 holdout 收益\n\n计算失败：${result?.reason ?? 'unknown'}\n`
  const s = result.score
  const lines = [
    '# 路由器 holdout 收益',
    '',
    `- 题数：${result.total}`,
    `- 选中：${result.selected}`,
    `- precision（选中里变好）：${result.precision === null ? 'n/a（未选中）' : result.precision}`,
    `- recall（变好的里被选中）：${result.recall === null ? 'n/a（无变好）' : result.recall}`,
    `- 误伤率（选中里变差）：${result.harmRate === null ? 'n/a' : result.harmRate}`,
    `- 总分：${s.baseline} → ${s.routed}（${s.delta >= 0 ? '+' : ''}${s.delta}）`,
  ]
  if (s.baselineRatio !== null) lines.push(`- 比例：${(s.baselineRatio * 100).toFixed(2)}% → ${(s.routedRatio * 100).toFixed(2)}%（${s.percent >= 0 ? '+' : ''}${s.percent} pt）`)
  lines.push(`- 选中集净变化：${result.selectedDelta >= 0 ? '+' : ''}${result.selectedDelta}；未选中集：${result.unselectedDelta >= 0 ? '+' : ''}${result.unselectedDelta}`)
  lines.push('', '| 题 | 基线 | 路由后 | Δ | 选中 |', '|---|---:|---:|---:|:---:|')
  for (const x of result.items) lines.push(`| ${x.id} | ${x.baseline} | ${x.routed} | ${x.delta >= 0 ? '+' : ''}${x.delta} | ${x.selected ? '✔' : ''} |`)
  lines.push('', `> ${result.note}`)
  return lines.join('\n') + '\n'
}
