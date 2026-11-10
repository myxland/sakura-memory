/**
 * §7.6 压缩协同与生命周期
 *
 * 时间点：
 *   每回合结束               → 编码落库（1 次 LLM），异步
 *   水位 35% / 60% / 80%     → 预沉淀 → 瘦身 → 强制压缩（35 异步 / 60 异步 / 80 **同步**）
 *   空闲 ≥3h 或 02:00–05:00  → 巩固（replay / schema），异步
 *
 * 压缩四步（**顺序不能反**）：
 *   ① 抽干编码 → ② 瘦身（工具结果换摘要 + ref_id）→ ③ 摘要（≤400 字，保留最近 2 轮原文）→ ④ 重注入（≤200 字快照）
 *
 * 必须保留：最近 2 轮原文 / 未完成任务与承诺 / 本会话新增事实 gist / 未决问题 / 关键 quote ≤3 条
 * 二次压缩最多 2 层；第 3 层改用日叙事重建
 * 证据外置：素材本身不进上下文，只进抽取结果 + ref_id
 * [未决] 宿主压缩边界：插件判定水位 + 产出"要压缩的部分"清单 + 压缩后重注入；宿主执行；
 *        宿主不支持时降级为"只告警不压缩"，并在 diag 标 degraded
 */

/** 水位（§7.6 表）：百分比 + 同步性 + 动作 */
export const WATER_LEVELS = Object.freeze([
  Object.freeze({ key: 'presediment', pct: 35, sync: false, action: '预沉淀' }),
  Object.freeze({ key: 'slim', pct: 60, sync: false, action: '瘦身' }),
  Object.freeze({ key: 'force', pct: 80, sync: true, action: '强制压缩' }),
])

/** 触发窗口（§7.6 表）：空闲 ≥3h 或 02:00–05:00 */
export const IDLE_WINDOW = Object.freeze({ idleHours: 3, nightFrom: 2, nightTo: 5 })

/** 压缩四步（顺序不可反） */
export const COMPACTION_STEPS = Object.freeze([
  Object.freeze({ no: 1, key: 'drain_encode', name: '抽干编码' }),
  Object.freeze({ no: 2, key: 'slim', name: '瘦身' }),
  Object.freeze({ no: 3, key: 'summarize', name: '摘要' }),
  Object.freeze({ no: 4, key: 'reinject', name: '重注入' }),
])

/** 尺寸约束 */
export const COMPACTION_LIMITS = Object.freeze({
  summaryMaxChars: 400,      // ③ 摘要 ≤400 字
  keepRecentTurns: 2,        // ③ 保留最近 2 轮原文
  reinjectMaxChars: 200,     // ④ 重注入 ≤200 字快照
  maxLayers: 2,              // 二次压缩最多 2 层
  quoteKeepMax: 3,           // 关键 quote ≤3 条
})

/** 必须保留清单（§7.6） */
export const MUST_KEEP = Object.freeze([
  'recent_raw_turns',       // 最近 2 轮原文
  'open_tasks_and_promises', // 未完成任务与承诺
  'session_new_facts',      // 本会话新增事实 gist
  'open_questions',         // 未决问题
  'key_quotes',             // 关键 quote ≤3 条
])

/** [未决] 宿主压缩边界：宿主不支持时的降级策略 */
export const HOST_COMPACTION_POLICY = Object.freeze({
  pluginResponsibilities: ['decide_water_level', 'produce_compaction_list', 'reinject_after'],
  hostResponsibilities: ['execute_compaction'],
  unsupportedFallback: 'warn_only',   // 只告警不压缩
  diagFlag: 'degraded',
  status: 'undecided',                // 文档标 [未决]
})

/** 当前水位判定：返回命中的最高档（未到达任何档 → null） */
export function waterLevelOf(usageRatio) {
  const r = Number(usageRatio)
  if (!Number.isFinite(r)) return null
  // 双入口：r ≤ 2 视为**比率**（0–2，>1 表示超预算），>2 视为已是百分比。
  // 注意：不得把 1.6 当 1.6% —— 160% 用量会被读成"几乎没用量"，反而不触发压缩。
  const pct = r <= 2 ? r * 100 : r
  let hit = null
  for (const lv of WATER_LEVELS) if (pct >= lv.pct) hit = lv
  return hit
}

/** 是否进入巩固窗口（空闲 ≥3h 或 02:00–05:00） */
export function inConsolidationWindow({ idleHours = 0, hourOfDay = null } = {}) {
  if (Number(idleHours) >= IDLE_WINDOW.idleHours) return true
  if (hourOfDay === null || hourOfDay === undefined) return false
  const h = Number(hourOfDay)
  if (!Number.isFinite(h)) return false
  return h >= IDLE_WINDOW.nightFrom && h < IDLE_WINDOW.nightTo
}

/**
 * 判定水位并产出"要压缩的部分"清单（插件职责；实际执行归宿主）
 * 宿主不支持 → 降级为只告警，并在 diag 标 degraded
 */
export function planCompaction(payload = {}) {
  const hostSupports = payload.hostSupportsCompaction !== false
  const level = waterLevelOf(payload.usageRatio)
  if (!level) {
    // 未到水位：字段齐全（判据要求每个分支都带 level/sync/steps/mustKeep/limits/degraded）
    return {
      level: null,
      pct: Number(payload.usageRatio ?? 0) <= 1 ? Number(payload.usageRatio ?? 0) * 100 : Number(payload.usageRatio ?? 0),
      sync: false,
      action: null,
      steps: [],
      mustKeep: MUST_KEEP.slice(),
      limits: { ...COMPACTION_LIMITS },
      degraded: false,
      warnOnly: false,
    }
  }
  const plan = {
    level: level.key,
    pct: level.pct,
    sync: level.sync,
    action: level.action,
    // 四步顺序固定
    steps: COMPACTION_STEPS.map((s) => s.key),
    mustKeep: MUST_KEEP.slice(),
    limits: { ...COMPACTION_LIMITS },
    degraded: false,
    warnOnly: false,
  }
  if (!hostSupports && level.key === 'force') {
    // [未决] 宿主不支持：只告警不压缩
    plan.degraded = true
    plan.warnOnly = true
    plan.steps = []
    plan.diagFlag = HOST_COMPACTION_POLICY.diagFlag
  }
  return plan
}

/**
 * 压缩层数控制：第 1、2 层正常压缩；第 3 层起改走"日叙事重建"
 */
export function layerAction(layer) {
  const n = Number(layer)
  if (!Number.isFinite(n) || n < 1) return { action: 'invalid', layer: n }
  if (n <= COMPACTION_LIMITS.maxLayers) return { action: 'compact', layer: n }
  return { action: 'daily_narrative_rebuild', layer: n }
}

/** 证据外置：素材不进上下文，只返回抽取结果 + ref_id */
export function externalizeEvidence(items = []) {
  return Array.from(items).map((it, i) => {
    const ref = `ref_${String(it.id ?? i).slice(0, 24)}`
    return {
      ref_id: ref,
      gist: String(it.gist ?? '').slice(0, 120),
      in_context: false,   // 素材本身**不进上下文**
    }
  })
}

/** 构造④重注入快照（≤200 字） */
export function buildReinjection(snapshotText, limits = COMPACTION_LIMITS) {
  const s = String(snapshotText ?? '')
  return { text: s.slice(0, limits.reinjectMaxChars), chars: Math.min(s.length, limits.reinjectMaxChars) }
}

/** 构造③摘要（≤400 字，保留最近 2 轮原文不并入摘要） */
export function buildSummary(text, limits = COMPACTION_LIMITS) {
  const s = String(text ?? '')
  return { text: s.slice(0, limits.summaryMaxChars), chars: Math.min(s.length, limits.summaryMaxChars),
           keepRecentTurns: limits.keepRecentTurns }
}

/** 关键 quote 保留 ≤3 条 */
export function capQuotes(quotes = [], max = COMPACTION_LIMITS.quoteKeepMax) {
  // §7.6「关键 quote ≤3 条」是**硬约束**：调用方传更大的 max 也必须截到 3
  const cap = Math.min(Number(max) || COMPACTION_LIMITS.quoteKeepMax, COMPACTION_LIMITS.quoteKeepMax)
  return Array.from(quotes).slice(0, cap)
}

/**
 * §7.6 **压缩四步执行体**：① 抽干编码 → ② 瘦身 → ③ 摘要 → ④ 重注入（顺序不能反）。
 *
 * 为什么要有这个函数：`planCompaction` 只产出"要压缩的部分"清单，四步的**实际产出**
 * （瘦身后的 ref_id 清单 / ≤400 字摘要 / ≤200 字重注入快照 / ≤3 条关键 quote）此前
 * 没有任何调用点——判据能单测每个零件，但管线上没人把它们串起来，等于四步没实现。
 *
 * 调用方：`api.dlcm.assemble`（每次组装都判定水位，需要压缩时把四步产出随结果返回）。
 * 本函数**纯计算**：不写库、不调模型；抽干编码（①）所需的模型调用归宿主，这里只给出
 * 本会话要抽干的轮次清单（`drainTurns`），与 §7.6「插件判定、宿主执行」的边界一致。
 */
export function runCompaction(payload = {}) {
  const plan = planCompaction(payload)
  const layer = Number.isFinite(Number(payload.layer)) && Number(payload.layer) >= 1 ? Number(payload.layer) : 1
  const layerInfo = layerAction(layer)
  // §7.6 第三行：空闲 ≥3h 或 02:00–05:00 → 巩固（replay/schema），异步
  const consolidationDue = inConsolidationWindow({
    idleHours: Number(payload.idleHours ?? 0),
    hourOfDay: payload.hourOfDay ?? null,
  })

  const limits = plan.limits
  const turns = Array.from(payload.turns ?? []).map((t) => String(t ?? ''))
  const keep = Math.max(0, Number(limits.keepRecentTurns) || 0)
  const rawTurns = keep ? turns.slice(-keep) : []                    // 必须保留：最近 2 轮原文
  const drainTurns = keep ? turns.slice(0, Math.max(0, turns.length - keep)) : turns   // ① 抽干编码的输入

  // ② 瘦身：工具结果换摘要 + ref_id（素材本体不进上下文）
  const slimmed = externalizeEvidence(payload.toolResults ?? payload.evidence ?? [])

  // ③ 摘要：≤400 字；最近 2 轮原文**不并入**摘要（否则等于把原文又写了一遍）
  const summarySource = payload.summaryText ?? drainTurns.join('\n')
  const summary = buildSummary(summarySource, limits)

  // ④ 重注入：≤200 字快照
  const reinjection = buildReinjection(payload.snapshotText ?? summary.text, limits)

  // 必须保留：关键 quote ≤3 条
  const quotes = capQuotes(payload.quotes ?? [])

  // 第 3 层起改日叙事重建：不再走压缩四步
  const willCompact = layerInfo.action === 'compact' && plan.level !== null && plan.warnOnly !== true
  const steps = willCompact ? COMPACTION_STEPS.map((s) => s.key) : []

  return {
    level: plan.level,
    pct: plan.pct,
    sync: plan.sync,
    action: plan.action,
    degraded: plan.degraded,
    warnOnly: plan.warnOnly,
    layer,                                  // 第几层压缩（1/2 正常，≥3 走日叙事）
    layerAction: layerInfo.action,           // compact / daily_narrative_rebuild / invalid
    consolidationDue,                        // §7.6 第三行（空闲/夜间窗口）
    steps,                                   // 本次真正执行的步骤（日叙事分支为空）
    mustKeep: plan.mustKeep,
    limits: { ...limits },
    drainTurns,                              // ① 待抽干编码的轮次
    rawTurns,                                // 必须保留：最近 2 轮原文
    slimmed,                                 // ② 瘦身结果（ref_id + gist，in_context:false）
    summary,                                 // ③ { text, chars, keepRecentTurns }
    reinjection,                             // ④ { text, chars }
    quotes,                                  // 必须保留：关键 quote ≤3 条
  }
}
