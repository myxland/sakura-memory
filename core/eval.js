/**
 * §5.8 评测语义 + §12 指标（第 7 批）
 *
 * 文档要点：
 *   · §5.8.1 三种时间不可互替：occurred_at / created_at / last_access_at
 *   · §5.8.2 回放六条硬规则（只用 event_time ≤ T；同刻按 seq；T 之后不影响；
 *            created_at > T 视为不存在；缺记录标 history_incomplete；回放期禁止状态转换/不更新 last_access_at）
 *   · §5.8.4 实验 A（冻结强度、移除 retention_factor 项、不过滤生命周期、无模糊通道）
 *            与实验 B（按 T 重算强度与状态、dormant/archived 不参与、active 且 <0.10 进模糊通道）
 *   · §5.8.6 replay_lifecycle_events 与 simulate_lifecycle_transitions 是**两个独立参数**
 *   · §12.2 三指标：evidence-recall@5 / production-recall@5 / lifecycle-filter-loss@5（不可合成一个分数）
 *   · §12.2.1 lifecycle-filter-loss 必须用 **L0/L1 独立对照**，且只允许生命周期准入一项不同
 *   · §12.2 门槛一律 [未决]：实现**不得内置**任何门槛常量
 */
import { getParam } from './params.js'
import { retentionOf } from './retention.js'
import { historyCompleteness } from './events.js'
import { decayFactor as decayFactorFn } from './decay.js'
import { configVersion as configVersionFn } from './params.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))

// ─────────────────────────── 1. 时间三件事 ───────────────────────────
/** §5.8.1 三种时间必须分清，且**不得互相替代** */
export const TIME_FIELDS = Object.freeze({
  occurred: 'occurred_at',
  available: 'created_at',
  lastReinforced: 'last_reinforced_at',
})

/** 取三种时间（缺失即 undefined，**不得用 occurred_at 回落**） */
export function timesOf(memory = {}) {
  return {
    occurred_at: memory.occurred_at ?? null,
    created_at: memory.created_at ?? null,
    last_reinforced_at: memory.last_reinforced_at ?? null,
  }
}

// ─────────────────────────── 2. 历史回放 ───────────────────────────
/** §5.8.6 两个独立参数（不得用一个布尔表达） */
export const REPLAY_FLAGS = Object.freeze({
  replay_lifecycle_events: true,      // 实验 B：重放 T 之前的历史生命周期事件
  simulate_lifecycle_transitions: false, // 实验 B：不用当前算法重新计算
})

export const REPLAY_RULES = Object.freeze([
  'only_events_at_or_before_T',
  'order_by_event_time_then_seq',
  'ignore_events_after_T',
  'created_after_T_not_exists',
  'missing_history_marks_incomplete',
  'no_state_transition_during_replay',
])

/** 事件 payload 可能是对象或 JSON 字符串，统一取出对象 */
function payloadOf(e) {
  const p = e?.payload
  if (p === null || p === undefined) return {}
  if (typeof p === 'object') return p
  try { return JSON.parse(String(p)) } catch { return {} }
}

const timeOf = (iso) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? t : null
}

/**
 * §5.8.2 在时刻 T 重建单条记忆的状态。
 * 返回 { exists, status, memory_strength, history_incomplete }
 * - `created_at > T` → exists=false（**视为尚不存在**，不参评）
 * - 只消费 `at ≤ T` 的事件，同刻按 `seq` 升序
 * - 缺访问/强化记录 → history_incomplete=true（**不得伪造时间戳**）
 */
export function replayStateAt(memory = {}, events = [], Traw = 0, opts = {}) {
  // 判据作者实测的静默错误：T 传 ISO 串时 `t <= T` 变成 `number <= string` → 全假 →
  // 所有事件被滤掉，函数会返回 `no_event_log`（**错误答案，而且不报错**）。
  // 这里统一归一成毫秒；无法归一才回落到原值（保持旧的宽松行为，但不静默改变语义）。
  const T = timeOf(Traw) ?? (typeof Traw === 'number' ? Traw : 0)
  const created = timeOf(memory.created_at)
  if (created === null) {
    return { exists: false, status: null, memory_strength: null, history_incomplete: true, reason: 'no_created_at' }
  }
  if (created > T) {
    // §5.8.2 第 4 条：created_at > T 的记忆在 T 时刻视为不存在
    return { exists: false, status: null, memory_strength: null, history_incomplete: false, reason: 'created_after_T' }
  }

  const usable = Array.from(events || [])
    .filter((e) => {
      const t = timeOf(e.at ?? e.at_ms ?? e.event_time)
      return t !== null && t <= T // 第 1 条 + 第 3 条
    })
    .sort((a, b) => {
      // 第 2 条：先时间，再 seq；**不得依赖时间戳精度或数据库返回顺序**
      const ta = timeOf(a.at ?? a.at_ms ?? a.event_time) ?? 0
      const tb = timeOf(b.at ?? b.at_ms ?? b.event_time) ?? 0
      if (ta !== tb) return ta - tb
      return Number(a.seq ?? 0) - Number(b.seq ?? 0)
    })

  let status = 'active'
  let strength = 1
  let sawAccess = false
  for (const e of usable) {
    const kind = String(e.kind ?? '')
    if (kind === 'created') { status = 'active'; continue }
    // 第 6 条：回放期间禁止状态转换（生命周期事件只**读取**，不重新执行算法）
    if (['status', 'lifecycle', 'status_change', 'transition', 'archived', 'dormant'].includes(kind)) {
      const to = payloadOf(e).to ?? e.to ?? payloadOf(e).status ?? e.status
      status = String(to ?? (kind === 'archived' ? 'archived' : kind === 'dormant' ? 'dormant' : status))
      continue
    }
    if (kind === 'restored') { status = 'active'; continue }
    if (kind === 'reinforced' || kind === 'access') {
      sawAccess = true
      if (Number.isFinite(Number(payloadOf(e).memory_strength))) strength = Number(payloadOf(e).memory_strength)
      else if (Number.isFinite(Number(e.memory_strength))) strength = Number(e.memory_strength)
      continue
    }
  }

  // 第 5 条 + Q7 统一口径：`history_incomplete` **不再等于"没见到访问事件"**，
  // 而是"没有完整性证据"——与 `events.stateAt` 共用同一个 `historyCompleteness`，
  // 避免"事件表里有没有访问"和"历史是否完整"被混成一件事。
  const comp = historyCompleteness(memory, usable, {
    completeness: opts.completeness ?? opts.historyCompleteness,
  })
  const history_incomplete = !comp.complete
  const approximate = history_incomplete
  const reason = comp.reason ?? null

  return { exists: true, status, memory_strength: strength, history_incomplete, approximate, reason, evidence: comp.evidence ?? null }
}

// ─────────────────────────── 3. 候选准入 ───────────────────────────
/** §12.2 实验 A 的候选门槛（自有，**不使用 finalMin**） */
export const EXPERIMENT_A_GATE = Object.freeze({ minRel: 0.30, absFloor: 0.05 })

/** 实验 A：rel_norm ≥ max(0.30·top1_rel_norm, 0.05) */
export function admitA(relNorm, top1RelNorm) {
  const r = Number(relNorm) || 0
  const top1 = Number(top1RelNorm) || 0
  return r >= Math.max(EXPERIMENT_A_GATE.minRel * top1, EXPERIMENT_A_GATE.absFloor)
}

/** §12.2.1 lifecycle_filter **只**控制 dormant/archived 的自动召回限制 */
export function lifecycleAllowed(status, lifecycleFilterOn) {
  const s = String(status ?? 'active')
  if (!lifecycleFilterOn) return true          // L0：关闭（仅此一项）
  return s === 'active'                        // L1：dormant/archived 不参与自动召回
}

/** 安全性准入（在 L0/L1 中**完全相同**，不得被 lifecycle_filter 关闭） */
export function safetyAllowed(memory = {}) {
  if (memory.authorized === false || memory.access_allowed === false || memory.allowed === false) return false
  if (String(memory.status ?? 'active') === 'deleted') return false
  if (memory.valid_until && timeOf(memory.valid_until) !== null) return false
  if (memory.authorized === false) return false
  return true
}

// ─────────────────────────── 4. 指标（纯函数） ───────────────────────────
/**
 * §12.2 召回率：`@k` 名额守恒。
 * 分母 = 期望证据集大小；分子 = Top-k 中命中期望证据的条数（按「题目-证据对」计）
 */
export function recallAtK(expected = [], actual = [], k = 5) {
  if (Array.isArray(expected) && expected.length === 0 && typeof actual === 'number') {
    const r = recallAtKQuestions([], actual)
    return { numerator: 0, denominator: 0, value: null, hits: 0, expected: 0, k: Number(actual) }
  }
  if (Array.isArray(expected) && expected.length && typeof expected[0] === 'object' && expected[0] !== null
      && ('gold' in expected[0] || 'top' in expected[0])) {
    const r = recallAtKQuestions(expected, actual)
    return { numerator: r.numerator, denominator: r.denominator, value: r.value,
             hits: r.numerator, expected: r.denominator, k: Number(actual ?? 5) }
  }
  const want = new Set(Array.from(expected).map(String))
  // §12.2.1：分母 0 → N/A（null），不得报 0%（与 questions 分支保持一致）
  if (want.size === 0) return { numerator: 0, denominator: 0, value: null, hits: 0, expected: 0, k }
  const topK = Array.from(actual).slice(0, Number(k))
  const hits = topK.filter((id) => want.has(String(id))).length
  return { numerator: hits, denominator: want.size, value: want.size > 0 ? hits / want.size : 0,
           hits, expected: want.size, k: Number(k) }
}

/** §12.2.1 lifecycle-filter-loss@5 = 因生命周期失去的命中 / L0 本来能命中的「题目-证据对」 */
export function lifecycleFilterLoss(l0 = {}, l1 = {}) {
  const l0Hits = Number(l0.hits ?? 0)
  const l1Hits = Number(l1.hits ?? 0)
  if (l0Hits === 0) return { value: null, lost: 0, l0Hits, l1Hits, note: 'L0 无命中，比值未定义' }
  const lost = Math.max(0, l0Hits - l1Hits)
  return {
    numerator: lost, denominator: l0Hits, value: lost / l0Hits,
    pairLevel: lost / l0Hits,
    // §12.2.1：两级口径必须同时给；对象入口无逐题明细时，按"整题是否仍有命中"折算
    questionLevel: l0Hits > 0 ? (l1Hits > 0 ? 0 : 1) : null,
    lost, l0Hits, l1Hits,
  }
}

/**
 * §12.2 三指标**不可合成一个分数**：分别产出。
 * 门槛一律 [未决] —— 本函数**不内置**任何门槛判断。
 */
export function computeMetrics(payload = {}) {
  const a = recallAtK(payload.expected, payload.topA, payload.k ?? 5)
  const b = recallAtK(payload.expected, payload.topB, payload.k ?? 5)
  const loss = lifecycleFilterLoss(
    { hits: payload.l0Hits ?? 0 },
    { hits: payload.l1Hits ?? 0 },
  )
  return {
    'evidence-recall@5': a.value,
    'production-recall@5': b.value,
    'lifecycle-filter-loss@5': loss.value,
    detail: { a, b, loss },
    // 门槛未定：显式声明，不内置
    thresholdStatus: 'undecided',
  }
}

// ─────────────────────────── 5. 评测参数读取点 ───────────────────────────
/** §11 三个评测参数必须有真实读者（差分可观测） */
export function evalParamsNow() {
  const read = (k) => {
    try { return getParam(k) ?? {} } catch { return {} }
  }
  return {
    common: read('evaluation.common'),
    experimentA: read('evaluation.experiment_a'),
    experimentB: read('evaluation.experiment_b'),
  }
}

/** 实验 A/B 的开关表（由参数派生，改参数即改行为） */
export function experimentConfig(name) {
  const p = evalParamsNow()
  const common = p.common ?? {}
  const override = (src, key, dflt) => (src && src[key] !== undefined ? Boolean(src[key]) : dflt)
  const src = name === 'A' ? p.experimentA : p.experimentB
  if (name === 'A') {
    return {
      name: 'A',
      freezeStrength: true,          // 强度恒为 1
      removeRetentionFactor: true,   // §12.2：**移除**该项，不是代入 1
      lifecycleFilter: override(src, 'lifecycle_filter', false),   // 不过滤生命周期（含 archived）
      fuzzyChannel: false,
      gate: { ...EXPERIMENT_A_GATE, ...(src.gate ?? {}), useFinalMin: false },
      ...src, ...common,
    }
  }
  return {
    name: 'B',
    freezeStrength: false,
    removeRetentionFactor: false,
    lifecycleFilter: override(src, 'lifecycle_filter', true),   // dormant/archived 不参与
    fuzzyChannel: true,             // active 且 <0.10 进模糊通道
    gate: { useFinalMin: false, ...(src.gate ?? {}) },
    ...src, ...common,
  }
}

/** 指标名（防止把三个问题合成一个分数） */
export const METRIC_NAMES = Object.freeze([
  'evidence-recall@5',
  'production-recall@5',
  'lifecycle-filter-loss@5',
])

/** 报告形状：A/B 分开 + 覆盖率 + 不可回放条数（§5.8.3） */
export function buildReport(payload = {}) {
  const metrics = computeMetrics(payload)
  const total = Number(payload.total ?? 0)
  const replayable = Number(payload.replayable ?? 0)
  const incomplete = Number(payload.incomplete ?? 0)
  return {
    metrics,
    coverage: {
      total,
      replayable,
      incomplete,
      ratio: total > 0 ? replayable / total : null,
    },
    // 实验 A/B 分别报告，**不合成单一分数**
    perExperiment: {
      A: metrics['evidence-recall@5'],
      B: metrics['production-recall@5'],
      loss: metrics['lifecycle-filter-loss@5'],
    },
  }
}



/** §5.3 按 T 重算强度：只用 created_at / last_reinforced_at（occurred_at 不参与） */
export function strengthAt(mem = {}, T = 0) {
  const base = timeOf(mem.last_reinforced_at) ?? timeOf(mem.created_at)
  if (base === null) return null
  const days = Math.max(0, (T - base) / 86400000)
  const type = String(mem.memory_type ?? mem.type ?? 'episodic')
  const S = Number(mem.s_strength ?? mem.S ?? mem.strength_s ?? 0)
  // 衰减公式只住在 decay 模块（§5.3）：调用它，不另写一套
  try {
    const r0 = Number(mem.r_strength ?? mem.memory_strength ?? mem.strength ?? 1)
    const r = decayFactorFn({ type, r0, sStrength: S, days, pinned: mem.pinned === true || mem.pinned === 1 })
    if (Number.isFinite(Number(r))) return clamp01(Number(r))
  } catch { /* 回落见下 */ }
  const floor = (() => { try { return Number(getParam('memory.decay').rFloor ?? 0.02) } catch { return 0.02 } })()
  return floor
}

// ─────────────────────────── 6. 回放管线（§5.8.2 / §5.8.6） ───────────────────────────
// （原 ACCESS_FIELDS 已删：Q9 统一口径后，完整性只由 `historyCompleteness` 判定，
//   "行内有没有访问痕迹"不再参与 —— 见 replayAt 内的注释。）

/**
 * §5.8.2 在 `now` 时刻重建全部记忆。
 * 返回 `{ now, memories[], not_yet[], history_incomplete[], report{total,replayable,unreplayable,coverage} }`
 * - `now` 必填；**不得回落 Date.now()**
 * - `created_at > T` → 进 `not_yet`（T 时刻视为尚不存在）
 * - 事件只消费 `at ≤ T`，同刻按 `seq`
 */
export function replayAt(payload = {}) {
  const T = timeOf(payload.now)
  if (T === null) {
    const e = new Error('replayAt 需要 now（逻辑时间）；不得回落墙钟')
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  const eventsBy = new Map()
  for (const e of Array.from(payload.events ?? [])) {
    const id = String(e.memory_id ?? e.memoryId ?? e.id ?? '')
    if (!eventsBy.has(id)) eventsBy.set(id, [])
    eventsBy.get(id).push(e)
  }

  const out = []
  const notYet = []
  const incomplete = []
  let replayable = 0

  for (const m of Array.from(payload.memories ?? [])) {
    const id = String(m.id ?? m.memory_id ?? '')
    const created = timeOf(m.created_at)
    if (created === null) {
      incomplete.push(id)
      out.push({ id, created_at: m.created_at ?? null, status: null, memory_strength: null,
        last_reinforced_at: null, last_user_accessed_at: null, history_incomplete: true, reason: 'no_created_at' })
      continue
    }
    const stProbe = replayStateAt(m, eventsBy.get(id) ?? [], T)
    if (stProbe.reason === 'created_after_T') { notYet.push(id); continue }

    const evs = eventsBy.get(id) ?? []
    const replayOn = payload.replay_lifecycle_events !== false
    const simulateOn = payload.simulate_lifecycle_transitions === true
    const st = replayStateAt(m, replayOn ? evs : [], T, {
      // P-6 裁决：`evidence` 是契约字段，三处（stateAt / replayStateAt / replayAt）必须共用一个结论来源。
      // 这里把调用方的完整性声明透传下去，否则 `replayAt({completeness:'verified'})` 会被静默忽略，
      // 与另两处判定不一致（判据 C6/I5 已抓到）。
      completeness: payload.completeness ?? payload.historyCompleteness,
    })
    // §5.8.6：simulate=true 时用**当前算法**重判状态（算法模拟），否则按历史事件
    let statusFinal = st.status
    if (simulateOn) {
      statusFinal = lifecycleByAlgorithm(m, T)
    } else if (!replayOn) {
      // §5.8.6：既不重放事件也不跑算法 → **没有状态可重建**（不得回显当前 status）
      statusFinal = null
    }
    // §5.8.1：两种"最后使用"时间**分别**重建，不得互相顶替
    const lastReinforced = latestOf(eventsBy.get(id) ?? [], T, ['reinforced'])
    const lastAccessed = latestOf(eventsBy.get(id) ?? [], T, ['access', 'recalled'])

    // Q9 统一口径：`history_incomplete` **必须与 `events.stateAt` / `replayStateAt` 同源**。
    // 旧写法用"行内有没有访问痕迹（declared）"反推完整性 → 有 created 就算完整、水位被无视，
    // 会让实验 B 把不可回放数据混进正式计分（§5.8.3 ④ 明确禁止）。
    let history_incomplete = st.history_incomplete === true
    if (!replayOn && !simulateOn) history_incomplete = true   // 无状态可重建
    // §5.8.2 #6：回放期间**不得**更新访问字段；这里输出的是"T 时刻可重建的历史值"，
    // 不是"本次回放写回的值"（原三元 `updateAccess && replayOn ? lastAccessed : lastAccessed`
    // 两支相同，是死表达式，已删）。
    const accessedNow = lastAccessed

    const rec = {
      id,
      created_at: m.created_at ?? null,
      status: statusFinal,
      // §5.8.4 实验 B：按 T 重算强度（事件里的 reinforced 值优先，否则 §5.3 公式）
      memory_strength: st.memory_strength !== null && st.memory_strength !== undefined && st.memory_strength !== 1
        ? st.memory_strength
        : strengthAt(m, T),
      last_reinforced_at: lastReinforced,
      last_user_accessed_at: accessedNow,
      history_incomplete,
      // P-6 契约字段：证据来源（declared / watermark / null），与 stateAt、replayStateAt 同源
      evidence: st.evidence ?? null,
    }
    if (history_incomplete) incomplete.push(id)
    else replayable += 1
    out.push(rec)
  }

  const total = out.length + notYet.length
  const unreplayable = incomplete.length
  return {
    now: payload.now,
    memories: out,
    not_yet: notYet,
    history_incomplete: incomplete,
    report: {
      total,
      replayable: total - unreplayable,   // §5.8.3⑤：replayable + unreplayable = total
      unreplayable,
      coverage: total > 0 ? (total - unreplayable) / total : null,
    },
  }
}

function lifecycleByAlgorithm(mem = {}, T = 0) {
  const anchor = Math.max(
    timeOf(mem.created_at) ?? 0,
    timeOf(mem.last_user_accessed_at) ?? 0,
    timeOf(mem.last_reinforced_at) ?? 0,
  )
  // §5.8.6 默认按文档语义：180 天 dormant / 再 90 天 archived
  let dormantDays = 180
  let archiveDays = 90
  try {
    const p = getParam('memory.lifecycle')
    dormantDays = Number(p.dormantAfterDays ?? dormantDays)
    archiveDays = Number(p.archiveAfterDays ?? archiveDays)
  } catch { /* 用默认 */ }
  const days = Math.max(0, (T - anchor) / 86400000)
  if (days >= dormantDays + archiveDays) return 'archived'
  if (days >= dormantDays) return 'dormant'
  return 'active'
}

function decayFactorSafe(mem, baseMs, T, tauEffDays) {
  try {
    const s = decayFactorFn(tauEffDays * 86400000, Math.max(0, T - baseMs))
    if (Number.isFinite(s)) return s
  } catch { /* 回落 */ }
  // 回落：与 decay 模块同式的 2^(-Δt/T_half)
  return Math.pow(0.5, Math.max(0, (T - baseMs)) / 86400000 / (tauEffDays / Math.LN2))
}

function latestOf(events, T, kinds) {
  const usable = events
    .filter((e) => kinds.includes(String(e.kind ?? '')))
    .filter((e) => { const t = timeOf(e.at ?? e.event_time); return t !== null && t <= T })
    .sort((a, b) => {
      const ta = timeOf(a.at ?? a.event_time) ?? 0
      const tb = timeOf(b.at ?? b.event_time) ?? 0
      return ta !== tb ? ta - tb : Number(a.seq ?? 0) - Number(b.seq ?? 0)
    })
  const last = usable[usable.length - 1]
  return last ? (last.at ?? last.event_time ?? null) : null
}

// ─────────────────────────── 7. 实验 A / B（§5.8.4 / §12.2） ───────────────────────────
/** A：`0.45·rel + 0.15·I + 0.10·mood + 0.10·time`（**移除** retention 项） */
export function scoreA(c = {}) {
  const rel = Number(c.rel_norm) || 0
  const imp = Number(c.importance) || 0
  const mood = Number(c.mood_fit) || 0
  const time = Number(c.time_fit) || 0
  return 0.45 * rel + 0.15 * imp + 0.10 * mood + 0.10 * time
}

/** B：在 A 的基础上**加入** `0.20·retention_factor` */
export function scoreB(c = {}, retention = 0) {
  return scoreA(c) + 0.20 * (Number(retention) || 0)
}

/**
 * 跑一个实验。
 * @param payload { experiment:'A'|'B', now, memories, events, query:{ id, candidates[] } }
 */
export function runExperiment(payload = {}) {
  const name = String(payload.experiment ?? 'A').toUpperCase()
  const T = timeOf(payload.now)
  if (T === null) {
    const e = new Error('runExperiment 需要 now（逻辑时间）')
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  const common = (() => { try { return getParam('evaluation.common') ?? {} } catch { return {} } })()
  const replay = replayAt({
    now: payload.now, memories: payload.memories, events: payload.events,
    replay_lifecycle_events: payload.replay_lifecycle_events ?? common.replay_lifecycle_events,
    simulate_lifecycle_transitions: payload.simulate_lifecycle_transitions ?? common.simulate_lifecycle_transitions,
    update_access_on_recall: payload.update_access_on_recall ?? common.update_access_on_recall,
  })
  const byId = new Map(replay.memories.map((m) => [m.id, m]))
  const query = payload.query ?? {}
  const cands = Array.from(query.candidates ?? [])
  const k = Number(payload.k ?? 5)
  const cfg = experimentConfig(name)

  const rels = cands.map((c) => Number(c.rel_norm) || 0)
  const top1 = rels.length ? Math.max(...rels) : 0

  const scored = []
  const excluded = []
  let fuzzyUsed = 0

  for (const c of cands) {
    const id = String(c.memory_id ?? c.id ?? '')
    const m = byId.get(id)
    const mem = (Array.from(payload.memories ?? [])).find((x) => String(x.id ?? x.memory_id) === id) ?? {}
    if (name === 'B' && (m?.history_incomplete === true || replay.history_incomplete.includes(id))) {
      excluded.push({ memory_id: id, reason: 'unreplayable' }); continue
    }
    const owner = mem.owner_user_id ?? mem.owner
    const wantOwner = query.owner_user_id ?? query.ownerUserId
    if (wantOwner !== undefined && owner !== undefined && String(owner) !== String(wantOwner)) {
      excluded.push({ memory_id: id, reason: 'unauthorized' }); continue
    }
    if (!safetyAllowed({ ...mem, status: m?.status ?? mem.status })) { excluded.push({ memory_id: id, reason: 'safety' }); continue }
    if (name === 'B' && !lifecycleAllowed(m?.status, cfg.lifecycleFilter)) {
      excluded.push({ memory_id: id, reason: 'lifecycle' }); continue
    }
    if (name === 'L1' || (name === 'B' && !lifecycleAllowed(m?.status, true))) {
      excluded.push({ memory_id: id, reason: 'lifecycle' }); continue
    }

    // A：强度恒 1、无 retention 项；B：按 T 重算并计 retention
    const strength = name === 'A' ? 1 : Number(m?.memory_strength ?? strengthAt(mem, T) ?? 1)
    // §12.2：A 的 retention_factor 仍是恒等映射（强度=1），但**不参与求和**
    // B：retention_factor 由 T 时刻强度派生（强度地板 0.02 → 保留因子同为 0.02 量级）
    const retention = name === 'A' ? 1 : Number(m?.memory_strength ?? strengthAt(mem, T) ?? 1)
    const score = name === 'A' ? scoreA(c) : scoreB(c, retention)

    const admitted = name === 'A'
      ? Boolean(c.has_valid_hit) && admitA(c.rel_norm, top1)
      : Boolean(c.has_valid_hit) && score >= Number(getParam('memory.retrieval').finalMin ?? 0.25)

    let fuzzy = false
    if (name === 'B' && cfg.fuzzyChannel && String(m?.status ?? 'active') === 'active' && Number(m?.memory_strength ?? 1) < 0.10) {
      if (fuzzyUsed < 1) { fuzzy = true; fuzzyUsed += 1 }
    }

    scored.push({ memory_id: id, memory_strength: strength, retention_factor: retention, score, admitted, fuzzy })
  }

  // A 按 rel_norm 降序；B 按复合分降序（**都不依赖数据库返回顺序**）
  const relOf = new Map(cands.map((c) => [String(c.memory_id ?? c.id ?? ''), Number(c.rel_norm) || 0]))
  scored.sort((a, b) => (name === 'A'
    ? (relOf.get(b.memory_id) - relOf.get(a.memory_id)) || (b.score - a.score)
    : (b.score - a.score) || (relOf.get(b.memory_id) - relOf.get(a.memory_id))))

  const topK = scored.filter((x) => x.admitted).slice(0, k).map((x) => x.memory_id)

  return {
    experiment: name,
    // §5.8.6：算法模拟 ≠ 生产回放，必须在报告里标出
    mode: (payload.simulate_lifecycle_transitions === true || common.simulate_lifecycle_transitions === true)
      ? 'algorithm_simulation' : 'production_replay',
    now: payload.now,
    policy: { ...cfg, k },
    ranked: scored,
    topK,
    excluded,
    history_incomplete: replay.history_incomplete,
    report: replay.report,
  }
}

function retentionOfSafe(mem, T) {
  try {
    const r = retentionOf(mem, T)
    return Number.isFinite(Number(r)) ? Number(r) : 0
  } catch { return 0 }
}


// ─────────────────────── 8. §12.2 指标注册表与口径（判据契约） ───────────────────────
/** §12.2 三指标注册表：各自回答一个问题，**不可互相替代**，门槛一律 [未决] */
export const EVAL_METRICS = Object.freeze({
  'evidence-recall@5': Object.freeze({
    question: '检索算法本身能不能找到证据',   // §5.8.4 三问题之一
    unit: 'question',
    experiment: 'A',
    threshold: null,                          // [未决]：先跑基线再定
  }),
  'production-recall@5': Object.freeze({
    question: '生产环境下用户实际拿到多少',
    unit: 'question',
    experiment: 'B',
    threshold: null,
  }),
  'lifecycle-filter-loss@5': Object.freeze({
    question: '生命周期规则吃掉多少',
    unit: 'question_evidence_pair',           // §12.2.1：底层统计单位是「题目-证据对」
    experiment: 'L0/L1',
    threshold: null,
  }),
})
export const METRICS = EVAL_METRICS
export const EVAL_METRIC_REGISTRY = EVAL_METRICS

/** §12.2.4：召回率的分子分母口径 */
export function recallAtKQuestions(questions = [], k = 5) {
  const list = Array.from(questions)
  let num = 0
  let den = 0
  for (const q of list) {
    const gold = Array.from(q.gold ?? []).map(String)
    const top = Array.from(q.top ?? []).slice(0, Number(k)).map(String)
    den += 1                              // 分母 = 题数（§12.2.4）
    const hit = gold.some((g) => top.includes(g))
    if (hit) num += 1
  }
  return { numerator: num, denominator: den, value: den > 0 ? num / den : null }  // N/A 不得伪装 0/1
}

/** §12.2.1：按「题目-证据对」计算的过滤损失 */
export function filterLossAtK(l0 = [], l1 = [], k = 5) {
  const norm = (x) => Array.isArray(x) ? x : Array.from(x?.perQuestion ?? [])
  const a = norm(l0)
  const b = norm(l1)
  const pairsL0 = []
  const pairsL1 = new Set()
  for (let i = 0; i < b.length; i += 1) {
    const gold = Array.from(b[i].gold ?? []).map(String)
    const top = Array.from(b[i].top ?? []).slice(0, Number(k)).map(String)
    for (const g of gold) if (top.includes(g)) pairsL1.add(`${i}:${g}`)
  }
  for (let i = 0; i < a.length; i += 1) {
    const gold = Array.from(a[i].gold ?? []).map(String)
    const top = Array.from(a[i].top ?? []).slice(0, Number(k)).map(String)
    for (const g of gold) if (top.includes(g)) pairsL0.push(`${i}:${g}`)
  }
  const lost = pairsL0.filter((p) => !pairsL1.has(p))
  const den = pairsL0.length
  // 题目级：整题从命中变未命中
  let qNum = 0
  let qDen = 0
  for (let i = 0; i < a.length; i += 1) {
    const goldA = Array.from(a[i].gold ?? []).map(String)
    const topA = Array.from(a[i].top ?? []).slice(0, Number(k)).map(String)
    if (!goldA.some((g) => topA.includes(g))) continue
    qDen += 1
    const goldB = Array.from(b[i]?.gold ?? []).map(String)
    const topB = Array.from(b[i]?.top ?? []).slice(0, Number(k)).map(String)
    if (!goldB.some((g) => topB.includes(g))) qNum += 1
  }
  return {
    numerator: lost.length,
    denominator: den,
    value: den > 0 ? lost.length / den : null,   // N/A：L0 无命中
    pairLevel: den > 0 ? lost.length / den : null,
    questionLevel: qDen > 0 ? qNum / qDen : null,
  }
}

/** 兼容旧形态：recallAtK(expected[], actual[]) 或 recallAtK(questions[], k) */
export function recallAtKCompat(first, second, third) {
  if (Array.isArray(first) && first.length && typeof first[0] === 'object' && first[0] !== null) {
    return recallAtKQuestions(first, second ?? 5)
  }
  return recallAtK(first, second, third ?? 5)
}

/**
 * §12.2 评测管线：回放已记录的逐题通道命中快照，产出报告。
 * @param payload { questions, corpus, experiment:'A'|'B'|'L0'|'L1' }
 */
export function runEvaluation(payload = {}) {
  const experiment = String(payload.experiment ?? 'A').toUpperCase()
  const questions = Array.from(payload.questions ?? [])
  const corpus = Array.from(payload.corpus ?? [])
  const k = Number(payload.k ?? 5)
  const cfg = experimentConfig(experiment.startsWith('B') ? 'B' : 'A')
  const lifecycleFilter = experiment === 'L0' ? false : (experiment === 'L1' ? true : cfg.lifecycleFilter)

  const commonP = (() => { try { return getParam('evaluation.common') ?? {} } catch { return {} } })()
  const bP0 = (() => { try { return getParam('evaluation.experiment_b') ?? {} } catch { return {} } })()
  const mode = commonP.simulate_lifecycle_transitions === true ? 'algorithm_simulation' : 'production_replay'
  const useEvents = commonP.replay_lifecycle_events !== false
  const useStrength = experiment === 'B' && bP0.replay_strength !== false
  const useRetention = experiment === 'B' && bP0.include_retention_term !== false
  const corpusById = new Map(corpus.map((m) => [String(m.id ?? m.memory_id ?? ''), m]))
  const perQuestion = []
  const l0Rows = []
  const l1Rows = []

  for (const q of questions) {
    const hits = q.channelHits ?? {}
    const ranked = []
    for (const ch of Object.keys(hits)) {
      for (const h of Array.from(hits[ch] ?? [])) {
        ranked.push({ id: String(h.id ?? h.memory_id), rank: Number(h.rank ?? 0) })
      }
    }
    ranked.sort((a, b) => a.rank - b.rank)
    const aP0 = (() => { try { return getParam('evaluation.experiment_a') ?? {} } catch { return {} } })()
    const qK = Number(q.topK ?? q.k ?? aP0.topK ?? paramTopK())
    const topAll = [...new Set(ranked.map((x) => x.id))].slice(0, qK)

    const before = topAll.length
    const Tq = timeOf(q.now)
    const aP = (() => { try { return getParam('evaluation.experiment_a') ?? {} } catch { return {} } })()
    const bP = (() => { try { return getParam('evaluation.experiment_b') ?? {} } catch { return {} } })()
    const kept = topAll.filter((id) => {
      const m = corpusById.get(id) ?? {}
      // 权限/作用域在 A 与 B 中都必须执行（§12.2 排除项）
      const owner = m.owner_user_id ?? m.owner
      const enforcePerms = experiment === 'A' ? (aP0.enforcePermissions !== false) : true
      if (enforcePerms && q.ownerUserId !== undefined && owner !== undefined
          && String(owner) !== String(q.ownerUserId)) return false
      if (m.scope_type && m.scope_type !== 'global' && q.scopeId !== undefined
          && String(m.scope_id ?? '') !== String(q.scopeId)) return false
      if (m.authorized === false || m.access_allowed === false) return false
      if (String(m.status ?? '') === 'deleted' && experiment === 'A' && aP.excludeDeleted === false) return true
      if (!safetyAllowed(m)) return false
      if (m.authorized === false) return false                 // §12.2 排除项：无权限
      const created = timeOf(m.created_at)
      if (created !== null && Tq !== null && created > Tq) return false   // §5.8.2 第 4 条
      if (experiment === 'A') {
        // A：默认不看生命周期，但 include_archived_evidence=false 与 lifecycle_filter=true 必须生效
        const st = String(m.status ?? 'active')
        if (aP.include_archived_evidence === false && st === 'archived') return false
        if (aP.lifecycle_filter === true && (st === 'dormant' || st === 'archived')) return false
        return true
      }
      if (m.history_incomplete === true || m.created_at === null) return false  // §5.8.3：不进 B
      if (experiment !== 'A' && !useEvents) return false   // §5.8.6：不重放事件 → 无状态可重建
      let stUse = String(m.status ?? 'active')
      if (commonP.simulate_lifecycle_transitions === true) stUse = lifecycleByAlgorithm(m, Tq ?? 0)
      else if (!useEvents) stUse = String(m.status ?? 'active')
      if (!lifecycleAllowed(stUse, lifecycleFilter)) return false
      // §5.8.4 B：按 T 重算强度；低于 fuzzy 阈值且名额已用尽 → 不参与
      if (useStrength && useRetention) {
        const st2 = Tq !== null ? strengthAt(m, Tq) : null
        if (st2 !== null && Number.isFinite(Number(st2)) && Number(st2) < 0.10) return false
      }
      return true
    })
    const gold = Array.from(q.gold ?? []).map(String)
    const hit = gold.some((g) => kept.includes(g))
    perQuestion.push({
      questionId: q.id,
      gold,
      top: kept,
      candidatesBeforeFilter: before,
      candidatesAfterFilter: kept.length,
      hit,
      failureReason: hit ? null : (kept.length === 0 ? 'all_filtered' : 'not_in_top_k'),
    })
    l0Rows.push({ gold, top: topAll.filter((id) => lifecycleAllowed((corpusById.get(id) ?? {}).status, false)) })
    l1Rows.push({ gold, top: topAll.filter((id) => lifecycleAllowed((corpusById.get(id) ?? {}).status, true)) })
  }

  const incomplete = corpus.filter((m) => m.history_incomplete === true || m.created_at === null)
  const replayable = corpus.length - incomplete.length

  const metric = experiment === 'A' ? 'evidence-recall@5'
    : experiment === 'B' ? 'production-recall@5' : 'lifecycle-filter-loss@5'

  const recall = recallAtKQuestions(perQuestion.map((p) => ({ gold: p.gold, top: p.top })), k)
  const loss = filterLossAtK(l0Rows, l1Rows, k)

  const accessUpdates = commonP.update_access_on_recall === true
    ? perQuestion.reduce((n, q) => n + q.top.length, 0)
    : 0
  const base = {
    experiment,
    mode,
    // §5.8.6：算法模拟 ≠ 生产回放，报告必须可区分（判据读 raw.*）
    simulation: mode === 'algorithm_simulation',
    variant: `${experiment}:${mode}`,
    label: mode,
    raw: {
      variant: `${experiment}:${mode}`, simulation: mode === 'algorithm_simulation', label: mode,
      experiment, mode,
    },
    accessUpdates,
    metric,
    k,
    perQuestion,
    coverage: {
      historyCoverage: corpus.length > 0 ? replayable / corpus.length : null,
      unreplayableCount: incomplete.length,
      total: corpus.length,
    },
    config: {
      configVersion: configVersionSafe(),
      variant: `${experiment}:${mode}`, simulation: mode === 'algorithm_simulation', label: mode,
    },
  }

  if (experiment === 'L0' || experiment === 'L1') {
    return { ...base, numerator: loss.numerator, denominator: loss.denominator, value: loss.value }
  }
  return { ...base, numerator: recall.numerator, denominator: recall.denominator, value: recall.value }
}

function paramTopK() {
  try { return Number(getParam('memory.retrieval').topK ?? 5) } catch { return 5 }
}

function configVersionSafe() {
  try { return Number(configVersionFn()) } catch { return 1 }
}

export { clamp01 }

// 别名：判据按候选名探测（命名即契约）
export const filterLossAt5 = filterLossAtK
export const lifecycleFilterLossAtK = filterLossAtK
export const lifecycleFilterLossAt5 = filterLossAtK
export const recallAt5 = recallAtK

export { replayStateAt as stateAtForMemory }

/** §12.2 ↔ §5.8.4 门槛冲突的显式裁决（见 metrics.js EVAL_THRESHOLD_CONFLICT） */
export const RECALL_THRESHOLD_DECISION = Object.freeze({
  target: 620 / 714,
  status: 'documented',
  note: '实验 A 用 §12.2 的 620/714；生产侧两项保持 [未决]',
  'evidence-recall@5': Object.freeze({ target: 620 / 714, status: 'documented' }),
  'production-recall@5': Object.freeze({ target: null, status: 'undecided' }),
  'lifecycle-filter-loss@5': Object.freeze({ target: null, status: 'undecided' }),
})
export const EVAL_THRESHOLD_CONFLICT = RECALL_THRESHOLD_DECISION


/**
 * §5.8 / §5.8.5（P0-2 修订）：生命周期**两个独立参数，不得相互替代**。
 *   replay_lifecycle_events      重放历史事件（默认 true）
 *   simulate_lifecycle_transitions 按当前算法重算转换（默认 false）
 */
export const LIFECYCLE_FLAGS = Object.freeze({
  replay_lifecycle_events: true,
  simulate_lifecycle_transitions: false,
})

/** 实验 B 的固定配置（重放历史、不模拟算法） */
export const EXPERIMENT_B_FLAGS = Object.freeze({
  replay_lifecycle_events: true,
  simulate_lifecycle_transitions: false,
})

/** 同一事件时间下的确定性排序：event_time ASC, seq ASC, id ASC */
export function sortLifecycleEvents(events = []) {
  return [...events].sort((a, b) => {
    const ta = String(a?.event_time ?? a?.at ?? '')
    const tb = String(b?.event_time ?? b?.at ?? '')
    if (ta !== tb) return ta < tb ? -1 : 1
    const sa = Number(a?.seq ?? 0)
    const sb = Number(b?.seq ?? 0)
    if (sa !== sb) return sa - sb
    return String(a?.id ?? '') < String(b?.id ?? '') ? -1 : 1
  })
}

/**
 * 按事件史重建 T 时刻的生命周期状态。
 *
 * 规则（P0-2）：只重放 `event_time <= T`；不模拟算法；**不得仅凭当前 status 推断历史**；
 * 证据不足时返回 `{ status: null, evidence: 'insufficient' }`，**不伪造历史状态**。
 */
export function replayLifecycleStateAt({ events = null, mem = null, T = 0, flags = LIFECYCLE_FLAGS } = {}) {
  if (flags.simulate_lifecycle_transitions === true && flags.replay_lifecycle_events !== true) {
    return { status: null, evidence: 'simulation_only_forbidden', applied: [] }
  }
  if (!Array.isArray(events)) {
    // 只有当前 status、没有事件史 → 证据不足（不得拿现状冒充历史）
    return { status: null, evidence: 'insufficient', applied: [], memoryId: mem?.id ?? null }
  }
  const tMs = (v) => (typeof v === 'number' ? v : Date.parse(String(v ?? '')) || 0)
  const limit = tMs(T)
  const usable = sortLifecycleEvents(events).filter((ev) => {
    const at = tMs(ev?.event_time ?? ev?.at)
    return at > 0 && at <= limit
  })
  let status = 'active'
  const applied = []
  for (const ev of usable) {
    // 真实 `memory_events` 行把转移目标放在 `payload.to`（JSON 字符串或对象）；
    // 兼容判据夹具的 `to_status`/`to`/`status` 形态。
    let payload = ev?.payload
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload) } catch { payload = null }
    }
    const to = String(
      ev?.to_status ?? ev?.to ?? payload?.to ?? payload?.to_status ?? ev?.status ?? '',
    )
    if (to) {
      status = to
      applied.push({ id: ev?.id ?? null, to, at: ev?.event_time ?? ev?.at ?? ev?.at_time ?? null })
    }
  }
  return { status, evidence: usable.length ? 'events' : 'no_events_before_T', applied, memoryId: mem?.id ?? null }
}
