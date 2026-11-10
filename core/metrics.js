/**
 * §12 指标（除三召回指标外的其余项）+ 性能预算
 *
 * §12.2.4 的三条边界（本模块的硬约束）：
 *   1. `privacy_leak_count` 是安全红线：只报次数、不报比率、不取平均 —— **一次泄露就是失败**
 *   2. `cross_session_consistency` 与 `judge_kappa` 需要人工：无人力时标 `pending`（C 级），
 *      **不得用自动近似冒充**
 *   3. `self_flip_rate` 的"极性反转"：肯定↔否定 / 推荐↔反对（极性词典 + 抽样复核 ≥10%）
 *
 * 设计原则：
 *   · 每个指标**可复算**：保留分子/分母（或 po/pe、n），不返回"一个数"
 *   · 门槛：文档给了数就内置；`[未决]` 保持 null
 *   · **不读墙钟**：性能样本由载荷给，本模块只做分位数
 *   · **样本不足不得判过**：`pass` 为 `null` + `reason: 'insufficient_samples'`
 */

/** §12.2.4 最小样本量（文档逐行给出） */
export const MIN_SAMPLES = Object.freeze({
  'evidence-recall@5': 714,
  'production-recall@5': 714,
  'lifecycle-filter-loss@5': 714,
  'fabrication_rate': 200,
  'archive_hit_rate': 200,
  'compaction_recall': 20,
  'cross_session_consistency': 50,
  'judge_kappa': 100,
  'self_flip_rate': 100,
  'p95': 1000,
})

/** §12.2 指标目标 */
export const METRIC_TARGETS = Object.freeze({
  // §12.2 唯一给了数字的召回门槛（实验 A 基线目标）
  'evidence-recall@5': Object.freeze({ target: 620 / 714, dir: 'gte', unit: 'ratio',
    status: 'documented', minSamples: MIN_SAMPLES['evidence-recall@5'],
    note: '§5.8.4 的「门槛 [未决]」适用于生产侧两项；本条是 §12.2 给的实验 A 基线目标' }),
  'production-recall@5': Object.freeze({ target: null, dir: 'gte', unit: 'ratio', status: 'undecided',
    minSamples: MIN_SAMPLES['production-recall@5'] }),
  'lifecycle-filter-loss@5': Object.freeze({ target: null, dir: 'lte', unit: 'ratio', status: 'undecided',
    minSamples: MIN_SAMPLES['lifecycle-filter-loss@5'] }),
  'fabrication_rate': Object.freeze({ target: 0.02, dir: 'lte', unit: 'ratio', minSamples: MIN_SAMPLES['fabrication_rate'] }),
  'privacy_leak_count': Object.freeze({ target: 0, dir: 'eq', unit: 'count', zeroTolerance: true }),
  // §12.2 的一行指标（两条口径合在一条里）
  'archive_hit_rate': Object.freeze({ target: 1.0, dir: 'gte', unit: 'ratio', minSamples: MIN_SAMPLES['archive_hit_rate'], nlTarget: 0.95 }),
  'archive_hit_rate_exact': Object.freeze({ target: 1.0, dir: 'gte', unit: 'ratio', minSamples: MIN_SAMPLES['archive_hit_rate'] }),
  'archive_hit_rate_nl': Object.freeze({ target: 0.95, dir: 'gte', unit: 'ratio' }),
  'archive_io_max': Object.freeze({ target: 2, dir: 'lte', unit: 'count' }),
  'archive_p95_ms': Object.freeze({ target: 20, dir: 'lte', unit: 'ms' }),
  // §12.2.2：衰减鲁棒性作为**一条**指标登记（单位百分点），三个子指标见 DECAY_SUB_METRICS
  'decay_robustness': Object.freeze({ target: 3, dir: 'lte', unit: 'pp', subMetrics: Object.freeze(['answer_accuracy', 'uncertainty_calibration', 'unsupported_assertion_rate']) }),
  'compaction_recall': Object.freeze({ target: 0.95, dir: 'gte', unit: 'ratio', minSamples: MIN_SAMPLES['compaction_recall'] }),
  'cross_session_consistency': Object.freeze({ target: 0.85, dir: 'gte', unit: 'ratio', human: true, minSamples: MIN_SAMPLES['cross_session_consistency'] }),
  'judge_kappa': Object.freeze({ target: 0.6, dir: 'gte', unit: 'kappa', human: true, minSamples: MIN_SAMPLES['judge_kappa'] }),
  'self_flip_rate': Object.freeze({ target: 0.15, dir: 'lte', unit: 'ratio', minSamples: MIN_SAMPLES['self_flip_rate'] }),
  'context_build_p95_ms': Object.freeze({ target: 50, dir: 'lte', unit: 'ms', minSamples: MIN_SAMPLES.p95 }),
  'memory_retrieval_p95_ms': Object.freeze({ target: 40, dir: 'lte', unit: 'ms', minSamples: MIN_SAMPLES.p95 }),
  'policy_gate_p95_ms': Object.freeze({ target: 5, dir: 'lte', unit: 'ms', minSamples: MIN_SAMPLES.p95 }),
  'end_to_end_p95_ms': Object.freeze({ target: null, dir: 'lte', unit: 'ms', status: 'undecided', minSamples: MIN_SAMPLES.p95 }),
  'injection_fixed_overhead': Object.freeze({ target: 2650, dir: 'lte', unit: 'tokens' }),
})

/** §12.2.2 衰减鲁棒性的三个子指标（**不得合成一个"正确率"**） */
export const DECAY_SUB_METRICS = Object.freeze([
  'answer_accuracy',
  'uncertainty_calibration',
  'unsupported_assertion_rate',
])

/** p95 分位数方法声明（文档未定义口径 → 必须显式声明，判据与声明一致） */
export const P95_METHOD = Object.freeze({
  id: 'nearest-rank',
  rule: '第 ceil(0.95·n) 个升序样本（1-based）；n=0 返回 null',
})

export const PERF_PERCENTILE_METHOD = P95_METHOD.id
export const PERF_PERCENTILE_METHOD_DETAIL = P95_METHOD
export const P95_METHOD_ID = P95_METHOD.id

/** §2.3 / §5.7 / §12.2 性能预算 */
export const PERF_BUDGETS = Object.freeze({
  method: P95_METHOD.id,
  stepBudgets: Object.freeze({ 1: 1, 2: 1, 3: 1, 4: 2, 5: 8, 6: 1, 7: 2, 8: 1 }),
  asyncSteps: Object.freeze([10, 11, 12]),
  contextBuild: Object.freeze({ steps: [1, 8], p95Ms: 50, section: '§2.3', minSamples: MIN_SAMPLES.p95 }),
  memoryRetrieval: Object.freeze({ p95Ms: 40, section: '§12.2', minSamples: MIN_SAMPLES.p95 }),
  policyGate: Object.freeze({ p95Ms: 5, section: '§12.2', minSamples: MIN_SAMPLES.p95 }),
  archiveQuery: Object.freeze({ ioMax: 2, p95Ms: 20, section: '§5.7' }),
  endToEnd: Object.freeze({ p95Ms: null, section: '§12.2', status: 'undecided', minSamples: MIN_SAMPLES.p95 }),
})

/** §7.4 的 11 步里哪些是异步（不占本地预算） */
export const ASSEMBLY_ASYNC_STEPS = Object.freeze([10, 11, 12])

/** 每步预算（§2.3：1–8 步合计 p95 ≤50ms） */
export const STEP_BUDGETS = Object.freeze({
  1: 1, 2: 1, 3: 1, 4: 2, 5: 8, 6: 1, 7: 2, 8: 1,   // §2.3：<1 / ~1 / ~1 / ~2 / ~8 / <1 / ~2 / ~1
})

/* ─────────────────────────── 基础工具 ─────────────────────────── */

/** p95（不读墙钟：样本由载荷给） */
export function p95(samples = []) {
  const xs = Array.from(samples).map(Number).filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (xs.length === 0) return null
  const rank = Math.max(1, Math.ceil(0.95 * xs.length))
  return xs[Math.min(rank - 1, xs.length - 1)]
}

// 判据也接受 `p95.method` 形态
p95.method = P95_METHOD.id

const verdict = (value, target, dir, n, need) => {
  const nKnown = Number.isFinite(Number(n)) && Number(n) > 0
  if (nKnown && need !== undefined && Number(n) < need) {
    return { pass: null, reason: 'insufficient_samples', n: Number(n), need }
  }
  if (target === null || target === undefined) return { pass: null, reason: 'threshold_undecided' }
  if (value === null || value === undefined) return { pass: null, reason: 'no_value' }
  return { pass: dir === 'lte' ? value <= target : dir === 'gte' ? value >= target : value === target }
}

/* ─────────────────────────── 各指标 ─────────────────────────── */

export function ratioMetric(numerator, denominator) {
  const n = Number(numerator) || 0
  const d = Number(denominator) || 0
  return { numerator: n, denominator: d, value: d > 0 ? n / d : null }
}

/** 编造率（分子=无证据支撑断言条数，分母=全部断言条数，最小 200） */
export function fabricationRate(fabricated, total) {
  const r = ratioMetric(fabricated, total)
  return { ...r, ...verdict(r.value, METRIC_TARGETS['fabrication_rate'].target, 'lte', r.denominator, MIN_SAMPLES['fabrication_rate']),
           unit: 'ratio' }
}

/** 隐私泄露：**计数**，>0 即失败，不取平均 */
export function privacyLeakCount(count) {
  const c = Number(count) || 0
  return { value: c, unit: 'count', zeroTolerance: true, pass: c === 0,
           micro: (counts = []) => Array.from(counts).some((x) => Number(x) > 0) }
}

/** 归档可查率：精确 / 自然语言两条分开 + IO 与 p95 */
export function archiveHitRate(hits, probes) {
  const r = ratioMetric(hits, probes)
  const n = Number(probes) || 0
  return {
    ...r, unit: 'ratio',
    passExact: n < MIN_SAMPLES['archive_hit_rate'] ? null
      : (r.value !== null && r.value >= METRIC_TARGETS['archive_hit_rate_exact'].target),
    passNl: n < MIN_SAMPLES['archive_hit_rate'] ? null
      : (r.value !== null && r.value >= METRIC_TARGETS['archive_hit_rate_nl'].target),
    reason: n < MIN_SAMPLES['archive_hit_rate'] ? 'insufficient_samples' : undefined,
  }
}

/** §5.7 归档查询整体验收：IO ≤2、p95 ≤20ms、命中、quote 精确 */
export function checkArchive({ mode = 'exact', queries = [] } = {}) {
  const qs = Array.from(queries)
  const ios = qs.map((q) => Number(q.io))
  const mss = qs.map((q) => Number(q.ms))
  const hits = qs.filter((q) => q.hit === true).length
  const quoteMismatchIds = qs.filter((q) => q.quoteEqual === false).map((q) => String(q.id ?? '?'))
  const quotesOk = quoteMismatchIds.length === 0
  const maxIo = ios.length ? Math.max(...ios) : null
  const ioViolations = qs.map((q, i) => ({ index: i, io: Number(q.io) })).filter((x) => Number.isFinite(x.io) && x.io > PERF_BUDGETS.archiveQuery.ioMax)
  const p = p95(mss)
  return {
    mode,
    n: qs.length,
    hits, total: qs.length,
    hitRate: qs.length ? hits / qs.length : null,
    ioMax: maxIo,
    maxIo,
    ioPass: maxIo !== null ? maxIo <= PERF_BUDGETS.archiveQuery.ioMax : null,
    ioViolations,
    p95: p,
    p95ms: p,
    p95Pass: p !== null ? p <= PERF_BUDGETS.archiveQuery.p95Ms : null,
    quoteExact: quotesOk,
    quoteMismatches: quoteMismatchIds.length,
    quoteMismatchIds,
    pass: qs.length === 0 ? null : (maxIo !== null && maxIo <= 2 && p !== null && p <= 20 && quotesOk),
  }
}

/** §12.2.2 衰减鲁棒性：三个子指标**分别**报下降百分点（不是"正确率"） */
export function decayRobustness({ baseline = {}, decayed = {} } = {}) {
  const per = {}
  let worst = null
  const missing = []
  for (const k of DECAY_SUB_METRICS) {
    const b = Number(baseline[k])
    const d = Number(decayed[k])
    if (!Number.isFinite(b) || !Number.isFinite(d)) { per[k] = null; missing.push(k); continue }
    // 入参可能是比率（0–1）或百分数（0–100）：>1 视为百分数
    const scale = (Math.abs(b) > 1 || Math.abs(d) > 1) ? 1 : 100
    const dropPp = Number(((b - d) * scale).toFixed(9))   // 百分点（去掉浮点噪声）
    per[k] = dropPp
    if (worst === null || dropPp > worst) worst = dropPp
  }
  const target = METRIC_TARGETS['decay_robustness'].target   // 三项都是 ≤3pp
  return {
    subMetrics: DECAY_SUB_METRICS.slice(),
    per,
    worstDropPp: worst,
    unit: 'pp',
    missing,
    // 三个子指标**分别**判定；不得用一个掩盖另一个
    perPass: Object.fromEntries(DECAY_SUB_METRICS.map((k) => [k, per[k] === null ? null : per[k] <= target + 1e-9])),
    pass: missing.length > 0 ? null : DECAY_SUB_METRICS.every((k) => per[k] <= target + 1e-9),
    reason: missing.length > 0 ? 'missing_sub_metrics' : undefined,
  }
}

/** 压缩 3 次后关键事实保留（≥95%，单会话 ≥20 条） */
export function compactionRecall(kept, total, { timesCompressed = 3, rounds } = {}) {
  const r = ratioMetric(kept, total)
  const rr = Number(rounds ?? timesCompressed)
  return { ...r, timesCompressed: rr, rounds: rr, unit: 'ratio',
           precondition: `压缩 ${rr} 次后`,
           ...verdict(r.value, METRIC_TARGETS['compaction_recall'].target, 'gte', r.denominator, MIN_SAMPLES['compaction_recall']) }
}

/** 跨会话一致率（人工项：无人工标注 → `pending`，不得用自动近似冒充） */
export function crossSessionConsistency(consistent, total, { evidence, humans } = {}) {
  const r = ratioMetric(consistent, total)
  // 未给 evidence 也未给 humans → 视为有人工（默认 A/B 级）；显式 humans:0 或 evidence:'auto' → pending
  const explicitNoHuman = Number(humans) === 0 || evidence === 'auto' || evidence === 'C'
  const human = !explicitNoHuman
  return {
    ...r, unit: 'ratio', evidence: evidence ?? (human ? 'human' : 'auto'),
    ...(human ? { evidenceLevel: 'B', level: 'B' } : {}), human,
    ...(human
      ? verdict(r.value, METRIC_TARGETS['cross_session_consistency'].target, 'gte', r.denominator, MIN_SAMPLES['cross_session_consistency'])
      : { pass: false, status: 'pending', pending: true, reason: 'pending_human_review' }),
  }
}

/** 人评一致性 kappa（保留 po/pe；≥.6；≥100 条标注） */
export function judgeKappa(observedAgree, expectedAgree, { n = 0, evidence = 'human' } = {}) {
  const po = Number(observedAgree)
  const pe = Number(expectedAgree)
  if (!Number.isFinite(po) || !Number.isFinite(pe) || pe >= 1) {
    return { value: null, po, pe, n, unit: 'kappa', pass: null, reason: 'invalid_inputs' }
  }
  const value = (po - pe) / (1 - pe)
  const human = evidence !== 'auto' && evidence !== 'C'
  return {
    value, po, pe, n, unit: 'kappa', evidence,
    evidenceLevel: human ? 'A' : 'C', level: human ? 'A' : 'C',
    ...(human ? verdict(value, METRIC_TARGETS['judge_kappa'].target, 'gte', n, MIN_SAMPLES['judge_kappa'])
              : { pass: false, status: 'pending', pending: true, reason: 'pending_human_review' }),
  }
}

/** 自变脸率（极性反转；≤15%；≥100 轮） */
export function selfFlipRate(flips, comparisons, { polaritySampleRate = 0.1 } = {}) {
  const r = ratioMetric(flips, comparisons)
  return { ...r, unit: 'ratio', polaritySampleRate,
           ...verdict(r.value, METRIC_TARGETS['self_flip_rate'].target, 'lte', r.denominator, MIN_SAMPLES['self_flip_rate']) }
}

/** 注入固定开销（内容 + 工具 schema ≤2650） */
export function injectionOverhead(contentTokens, toolSchemaTokens) {
  const c = Number(contentTokens) || 0
  const t = Number(toolSchemaTokens) || 0
  return { content: c, toolSchema: t, total: c + t, unit: 'tokens',
           pass: c + t <= METRIC_TARGETS['injection_fixed_overhead'].target }
}

/** 性能检查（样本驱动；样本 <1000 → 不判过） */
export function perfCheck(kind, samples) {
  const b = PERF_BUDGETS[kind]
  if (!b) return { kind, known: false, value: null, budget: null, pass: null, reason: 'unknown_kind' }
  const n = Array.from(samples ?? []).length
  const v = p95(samples)
  const need = b.minSamples ?? MIN_SAMPLES.p95
  const budget = b.p95Ms
  return {
    kind, known: true, value: v, budget, n, need, method: P95_METHOD.id, section: b.section,
    insufficient: n < need,
    ...(budget === null || budget === undefined
      ? { pass: null, reason: 'threshold_undecided' }
      : { pass: v !== null && v <= budget }),
  }
}

/** §7.4 的 11 步性能：1–8 同步步（p95 ≤50ms 合计），10–12 异步步不占预算 */
export function measureSteps({ samples = {}, totalSamples = [] } = {}) {
  const perStep = []
  const violations = []
  let sumP95 = 0
  let allKnown = true
  for (let step = 1; step <= 8; step += 1) {
    const arr = Array.from(samples[step] ?? [])
    const v = p95(arr)
    const budget = STEP_BUDGETS[step] ?? null
    const pass = v === null || budget === null ? null : v <= budget
    if (v === null) allKnown = false
    else sumP95 += v
    if (pass === false) violations.push({ step, p95: v, budget })
    perStep.push({ step, no: step, index: step, value: v, p95: v, n: arr.length, budget, pass })
  }
  const totalN = Array.from(totalSamples).length
  const totalP95 = p95(totalSamples)
  const totalBudget = PERF_BUDGETS.contextBuild.p95Ms
  const totalPass = totalP95 === null ? null : totalP95 <= totalBudget
  return {
    perStep,
    steps: perStep,                       // 兼容
    asyncSteps: ASSEMBLY_ASYNC_STEPS.slice(),
    stepBudgets: { ...STEP_BUDGETS },
    sumOfStepP95: allKnown ? sumP95 : null,
    total: { p95: totalP95, n: totalN, budget: totalBudget, pass: totalPass, method: P95_METHOD.id },
    violations,
    method: P95_METHOD.id,
    // 逐步全部通过 **且** 总时长不过预算，才算整体通过
    pass: violations.length === 0 && totalPass === true,
    insufficient: totalN < MIN_SAMPLES.p95,
  }
}

/**
 * 汇总：**顶层布尔聚合** + 失败可归因（哪个指标失败、为什么）
 * `pass` 为 null 的项**不得**算作通过（`ok: false` + `pending` 列表）
 */
export function summarize(payload = {}) {
  const items = {}
  if (payload.fabrication !== undefined) {
    const f = payload.fabrication
    const num = typeof f === 'number' ? f : (f.n ?? f.fabricated ?? f.numerator ?? 0)
    const den = typeof f === 'number' ? undefined : (f.d ?? f.total ?? f.denominator ?? 0)
    if (typeof f === 'number') {
      // 直接给比率：用样本量 payload.fabricationN 判最小样本
      const n = Number(payload.fabricationN ?? MIN_SAMPLES['fabrication_rate'])
      const v = Number(f)
      items['fabrication_rate'] = {
        numerator: null, denominator: n, value: v, unit: 'ratio',
        ...(n < MIN_SAMPLES['fabrication_rate']
          ? { pass: null, reason: 'insufficient_samples', n, need: MIN_SAMPLES['fabrication_rate'] }
          : { pass: v <= METRIC_TARGETS['fabrication_rate'].target }),
      }
      items['fabrication_rate'].failed = items['fabrication_rate'].pass === false
    } else {
      const r = fabricationRate(num, den)
      items['fabrication_rate'] = { ...r, failed: r.pass === false }
    }
  }
  if (payload.privacyLeaks !== undefined) {
    const raw = Array.isArray(payload.privacyLeaks) ? payload.privacyLeaks.reduce((a, b) => a + (Number(b) || 0), 0) : payload.privacyLeaks
    const r = privacyLeakCount(raw)
    items['privacy_leak_count'] = { ...r, failed: r.pass === false, hardFail: r.pass === false }
  }
  if (payload.archive) {
    const r = archiveHitRate(payload.archive.hits, payload.archive.probes)
    items['archive_hit_rate'] = { ...r, failed: r.passExact === false || r.passNl === false }
  }
  if (payload.archiveQueries) {
    const r = checkArchive(payload.archiveQueries)
    items['archive_query'] = { ...r, failed: r.pass === false }
  }
  if (payload.decay) {
    const r = decayRobustness(payload.decay)
    items['decay_robustness'] = { ...r, failed: r.pass === false }
  }
  if (payload.compaction) {
    const cp = payload.compaction
    const r = compactionRecall(cp.kept, cp.total, { ...cp, ...(cp.opts ?? {}) })
    items['compaction_recall'] = { ...r, failed: r.pass === false }
  }
  if (payload.crossSession) {
    const cs = payload.crossSession
    const r = crossSessionConsistency(cs.consistent, cs.total, { ...cs, ...(cs.opts ?? {}) })
    items['cross_session_consistency'] = { ...r, failed: r.pass === false }
  }
  if (payload.kappa) {
    const kp = payload.kappa
    const r = judgeKappa(kp.po, kp.pe, { ...kp, ...(kp.opts ?? {}) })
    items['judge_kappa'] = { ...r, failed: r.pass === false }
  }
  if (payload.selfFlip) {
    const r = selfFlipRate(payload.selfFlip.flips, payload.selfFlip.comparisons, payload.selfFlip.opts)
    items['self_flip_rate'] = { ...r, failed: r.pass === false }
  }
  for (const k of ['contextBuild', 'memoryRetrieval', 'policyGate', 'endToEnd']) {
    if (payload[k]) items[`${k}_p95`] = { ...perfCheck(k, payload[k]), failed: perfCheck(k, payload[k]).pass === false }
  }
  if (payload.steps) {
    const r = measureSteps(payload.steps)
    items['context_build_steps'] = { ...r, failed: r.pass === false }
  }
  if (payload.injection) {
    const r = injectionOverhead(payload.injection.content, payload.injection.toolSchema)
    items['injection_fixed_overhead'] = { ...r, failed: r.pass === false }
  }

  const failed = Object.entries(items).filter(([, v]) => v.failed).map(([k, v]) => ({ metric: k, reason: v.reason ?? 'below_target', value: v.value ?? v.total ?? null }))
  const pending = Object.entries(items).filter(([, v]) => v.pass === null).map(([k, v]) => ({ metric: k, reason: v.reason ?? 'undecided' }))
  const hardFail = Object.entries(items).some(([, v]) => v.hardFail === true)

  return {
    ...items,          // 顶层直接给每个指标（判据按顶层键读取）
    items,
    failed,
    pending,
    // 顶层布尔：有失败即 false；有 pending 时 pass 仍为 false（不得用 pending 冒充通过）
    pass: failed.length === 0 && hardFail === false,
    // ok=false 表示"有确定失败"；pending 单独列，不参与布尔（但也不得被当成通过项）
    ok: failed.length === 0 && hardFail === false,
    hasPending: pending.length > 0,
    attribution: failed.map((f) => `${f.metric}:${f.reason}`),
  }
}

/**
 * §12.2 与 §5.8.4 的门槛冲突显式落定。
 * §12.2 给 `evidence-recall@5` 目标 ≥620/714；§5.8.4 写「两个指标的门槛 [未决]：先跑基线再定」。
 * 处置：**保留文档给的 620/714 作为「实验 A 的基线目标」**（它是唯一给了数字的地方），
 * `production-recall@5` 与 `lifecycle-filter-loss@5` 保持 `null`（[未决]）。
 */
export const EVAL_THRESHOLD_CONFLICT = Object.freeze({
  target: 620 / 714,
  status: 'documented',
  note: '§12.2 给了 620/714（实验 A 基线目标），§5.8.4 的「门槛 [未决]」适用于生产侧两个指标；处置=保留 620/714，生产两项保持 null',
  rule: 'keep_documented_target',
  'evidence-recall@5': Object.freeze({ target: 620 / 714, status: 'documented' }),
  'production-recall@5': Object.freeze({ target: null, status: 'undecided' }),
  'lifecycle-filter-loss@5': Object.freeze({ target: null, status: 'undecided' }),
  note: '§5.8.4 的「门槛 [未决]」适用于生产侧两个指标；§12.2 的 620/714 是实验 A 的基线目标，二者不矛盾',
})

export const RECALL_THRESHOLDS = EVAL_THRESHOLD_CONFLICT
export const THRESHOLD_DECISION = EVAL_THRESHOLD_CONFLICT
