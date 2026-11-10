/**
 * 衰减与强化（**读运行期参数**的版本）
 *
 * 这是对第三轮审核 #7/N5 的直接修正：
 *   上一版 `decayFactor` 只读 `values.js` 的常量，`setParam('memory.half_life', …)` 之后
 *   结果一字不变 —— "参数唯一真源"只在初始值层面成立，运行期改参数没有效果。
 *
 * 现在的分工：
 *   `values.js`  字面量（默认值）
 *   `params.js`  运行期权威（get/set/回滚/版本）
 *   `decay.js`   **唯一**执行衰减/强化的地方，每层都先 `getParam`
 *
 * §5.3.2 的回退顺序也在这里落实：先查 `memory.half_life.<type>` 参数 → 没有再回退 semantic 并告警。
 */
import * as V from './values.js'
import { getParam } from './params.js'

/**
 * 取某类型的半衰期 H：**先查参数**，未登记回退 semantic 并告警（§5.3.2）
 * 返回 { H, type, fallback, warning }
 */
export function resolveHalfLife(type) {
  const table = getParam('memory.half_life')
  if (Object.hasOwn(table, type)) return { H: table[type], type, fallback: false, warning: null }
  return {
    H: table.semantic,
    type: 'semantic',
    fallback: true,
    warning: `memory_type「${type}」未在 memory.half_life 登记：按 §5.3.2 回退 semantic（H=${table.semantic}）`,
  }
}

export function halfLifeToTau(type) {
  const { H } = resolveHalfLife(type)
  return H === Infinity ? Infinity : H / Math.LN2
}

/**
 * §4.2：**每条记录可以有自己的 H**（`half_life_days`），NULL 才查 `memory.half_life.<type>`。
 * 返回 { H, source, warning }，source ∈ {'record','param','fallback'}
 */
export function halfLifeOf(type, recordHalfLifeDays = null) {
  if (recordHalfLifeDays !== null && recordHalfLifeDays !== undefined && recordHalfLifeDays !== '') {
    const H = Number(recordHalfLifeDays)
    // 第七轮 N3：H ≤ 0 会让 e^(−Δt/τ) > 1，衰减变成"增强"。必须拒。
    if (Number.isNaN(H) || (H !== Infinity && H <= 0)) {
      const fallback = resolveHalfLife(type).H
      return { H: fallback, source: 'param', warning: `half_life_days=${recordHalfLifeDays} 非法（须 > 0），已回退参数值 H=${fallback}` }
    }
    return { H, source: 'record', warning: null }
  }
  const r = resolveHalfLife(type)
  return { H: r.H, source: r.fallback ? 'fallback' : 'param', warning: r.warning }
}

export function isNonDecaying(type, { pinned = false, halfLifeDays = null } = {}) {
  if (pinned) return true
  return halfLifeOf(type, halfLifeDays).H === Infinity
}

/** §5.3：R(t) = R_0 · e^(−Δt/τ_eff)，地板取参数 memory.decay.rFloor */
export function decayFactor({ type, r0 = 1, sStrength = 0, days, pinned = false, halfLifeDays = null }) {
  return decayWithWarning({ type, r0, sStrength, days, pinned, halfLifeDays }).r
}

/**
 * 同 decayFactor，但把 §5.3.2 的**告警**交回调用方（第六轮 P3：原来在主衰减路径被丢弃）。
 * 返回 { r, H, source, warning }
 */
export function decayWithWarning({ type, r0 = 1, sStrength = 0, days, pinned = false, halfLifeDays = null }) {
  if (!(days >= 0)) throw new Error('days 必须 ≥ 0')
  const hl = halfLifeOf(type, halfLifeDays)
  if (pinned || hl.H === Infinity) return { r: r0, H: hl.H, source: hl.source, warning: hl.warning }
  const { alpha, rFloor } = getParam('memory.decay')
  const tau = (hl.H / Math.LN2) * (1 + alpha * Math.log1p(sStrength))
  return { r: Math.max(rFloor, r0 * Math.exp(-days / tau)), H: hl.H, source: hl.source, warning: hl.warning }
}

/**
 * §5.3 强化四步（读取运行期参数）
 *   · spacing = min(1, ln(1+相隔天数)/3)，3 取自 values.DECAY.spacingScale
 *   · ΔR = gain·(1−R)·(1+spacing)/sqrt(1+S)，再乘 reviewDiscount
 *   · S 增量：**首次强化 +1**（没有 lastReinforcedAt）、成功提取 +0.5、高唤醒 +2
 *
 * 第三轮审核 N7：上一版把"首次"写成 `days===0 && S<=1`，导致
 *   ① 从未强化的老记忆只 +0.5（错）② 同一秒重复强化反而 +1（错）③ 高唤醒 +2 不可达
 */
export function reinforceMemory(mem, nowMs = Date.now(), { arousal = 0, pinned = false } = {}) {
  const type = mem?.type || mem?.memoryType || 'episodic'
  const decay = getParam('memory.decay')
  // §5.3.5（P0-1）：锚点**唯一来源**是 decayAnchorMs（原来这里内联了一份，两处易漂移）
  const anchorMs = decayAnchorMs(mem) || nowMs
  const days = Math.max(0, (nowMs - anchorMs) / 86400000)
  const lastReinforcedMs = Date.parse(mem?.last_reinforced_at ?? mem?.lastReinforcedAt ?? '') || 0

  const S = Number(mem?.sStrength ?? 1)
  const base = Number(mem?.rStrength ?? 1)
  const hlDays = mem?.halfLifeDays ?? mem?.half_life_days ?? null
  const decayRes = decayWithWarning({ type, r0: base, sStrength: S, days, pinned: mem?.pinned === true || pinned, halfLifeDays: hlDays })
  const current = decayRes.r

  const spacing = Math.min(1, Math.log1p(days) / V.DECAY.spacingScale)
  const delta = V.DECAY.gain * (1 - current) * (1 + spacing) / Math.sqrt(1 + S) * decay.reviewDiscount
  const next = Math.min(1, Math.max(decay.rFloor, current + delta))

  // 首次 = 从未有过 lastReinforcedAt（不是"同一天"）
  const isFirst = lastReinforcedMs === 0
  const highArousal = Number(arousal) >= V.DECAY.highArousal
  const sBump = isFirst ? V.DECAY.sFirst : (highArousal ? V.DECAY.sHighArousal : V.DECAY.sRetrieve)

  return {
    rStrength: next,
    sStrength: S + sBump,
    lastReinforcedAt: new Date(nowMs).toISOString(),
    delta,
    spacing,
    decayedFrom: current,
    sBump,
    isFirst,
    warning: decayRes.warning,
    halfLifeSource: decayRes.source,
  }
}

/** §5.7 生命周期锚点：max(created_at, last_user_accessed_at, last_reinforced_at) */
export function lifecycleAnchorMs(mem) {
  // §5.7 锚点 = max(created_at, last_user_accessed_at, last_reinforced_at)。
  // 库表列是 snake_case；camelCase 只作兼容（早期只读 camelCase → 库里读出的行锚点恒 0）
  const t = (a, b) => Date.parse(mem?.[a] ?? mem?.[b] ?? '') || 0
  const c = t('created_at', 'createdAt')
  const u = t('last_user_accessed_at', 'lastUserAccessedAt')
  const r = t('last_reinforced_at', 'lastReinforcedAt')
  return Math.max(c, u, r)
}

/**
 * §5.7 状态判定（纯时间；不读强度）
 *
 * 铁律：**archived → active 只能走显式恢复**（§5.7 表格）。
 * 第四轮审核抓到：上一版只要 last_user_accessed_at 变新就把 archived 重算成 active，
 * 等于"看一眼就复活"，违反显式恢复要求。这里改成"已沉睡/已归档不回退"。
 */
export function lifecycleState(mem, nowMs = Date.now()) {
  const { dormantAfterDays, archiveAfterDays } = getParam('memory.lifecycle')
  const st = mem?.status
  const anchor = lifecycleAnchorMs(mem)
  // 第七轮 N4：没有 createdAt 就没有锚点（anchor=0 会被算成"1970 年"，直接判 archived）。
  // 年龄不可知时保持原位，不做任何推进。
  if (!anchor) return st || 'active'
  const ageDays = (nowMs - anchor) / 86400000
  // §5.7：archived / superseded / deleted 只能通过显式操作离开（不得因时间或访问自动变化）
  if (st === 'superseded' || st === 'deleted' || st === 'archived') return st
  // §10.3：未回执的写入停留在 candidate，不参与生命周期推进
  if (st === 'candidate') return 'candidate'
  if (st === 'dormant') {
    // dormant→archived 的 90 天从**进入 dormant 的时刻**起算。
    // 若没有 dormant_since（历史数据/尚未接线），按"刚进入 dormant"处理（保守），
    // 不能拿生命周期锚点当代替——否则 181 天的记录一转 dormant 就立刻变成 archived。
    const sinceDormantMs = Date.parse(mem?.dormant_since ?? mem?.dormantSince ?? '')
    if (!Number.isFinite(sinceDormantMs)) return 'dormant'
    const dormantDays = (nowMs - sinceDormantMs) / 86400000
    return dormantDays >= archiveAfterDays ? 'archived' : 'dormant'
  }
  if (ageDays >= dormantAfterDays + archiveAfterDays) return 'archived'
  if (ageDays >= dormantAfterDays) return 'dormant'
  return 'active'
}

/** §4.4：只有 actor=user 且 access_source ∈ 三者之一 才更新 last_user_accessed_at */
export function updatesUserAccess(actor, accessSource) {
  return actor === 'user' && V.USER_ACCESS_SOURCES.includes(accessSource)
}

/** §6.4：九维 appraisal 校验——越界、缺项、agency 非枚举一律整条拒收（不 clamp、不补默认） */
export function validateAppraisal(input = {}) {
  const errors = []
  for (const dim of V.APPRAISAL_DIMS) {
    if (dim === 'agency') continue
    const v = input[dim]
    if (typeof v !== 'number' || Number.isNaN(v)) { errors.push(`${dim} 缺失或非数字`); continue }
    const [lo, hi] = V.APPRAISAL_RANGES[dim]
    if (v < lo || v > hi) errors.push(`${dim}=${v} 越界（应 ∈ [${lo}, ${hi}]）`)
  }
  if (!V.APPRAISAL_AGENCY.includes(input.agency)) {
    errors.push(`agency=${input.agency} 不是 ${V.APPRAISAL_AGENCY.join('/')} 之一`)
  }
  const extra = Object.keys(input).filter((k) => !V.APPRAISAL_DIMS.includes(k))
  if (extra.length) errors.push(`出现未登记维度：${extra.join(',')}`)
  return { ok: errors.length === 0, errors }
}

/** §5.1 显著性：sal = .30·novelty + .25·affect + .20·goal + .15·self + .10·social；≥ threshold 通过（含等号） */
export function salience({ novelty = 0, affect = 0, goal = 0, self = 0, social = 0 }) {
  const w = V.SALIENCE_WEIGHTS
  const raw = w.novelty * novelty + w.affect * affect + w.goal * goal + w.self * self + w.social * social
  // 浮点误差会让 0.30+0.15 = 0.44999999999999996，导致"含等号"判定失效
  return Math.round(raw * 1e6) / 1e6
}
export function passesGate(inputs) {
  const { threshold } = getParam('memory.gate')
  // 允许调用方直接给已算好的 salience（热路径），否则用 §5.1 的显式公式
  const given = Number(inputs?.salience ?? inputs?.score)
  const s = Number.isFinite(given) ? given : salience(inputs)
  return s >= threshold
}


/**
 * §5.3（P0-1 修订）：**衰减时间基准** = max(created_at, last_reinforced_at)。
 *
 * 明确禁止：旧的混合访问时间字段、系统自动召回时间、用户主动查看时间
 * 都**不得**推迟衰减起点——否则"系统反复自动召回"会让记忆永久保持强度，
 * 与 §1.2 判据 2「会淡」直接冲突。
 */
export function decayAnchorMs(mem) {
  const t = (a, b) => Date.parse(mem?.[a] ?? mem?.[b] ?? '') || 0
  const created = t('created_at', 'createdAt')
  const reinforced = t('last_reinforced_at', 'lastReinforcedAt')
  return Math.max(created, reinforced)
}

/** 衰减已用天数（Δt ≥ 0） */
export function decayDaysAt(mem, nowMs = 0) {
  const anchor = decayAnchorMs(mem)
  if (!anchor) return 0
  return Math.max(0, (Number(nowMs) - anchor) / 86400000)
}

/**
 * §5.3.4（P0-1）可选扩展：用户主动查看是否延缓衰减。**第一版固定 false**。
 * 即使将来启用，也必须单独定义，不得重新引入混合时间字段。
 */
export const USER_ACCESS_EXTENDS_DECAY = false

/** 某条记忆在 T 时刻的强度（用 decayAnchorMs，不用访问时间） */
export function strengthAtT(mem, nowMs, opts = {}) {
  const days = decayDaysAt(mem, nowMs)
  return decayFactor({
    type: mem?.memory_type ?? mem?.type,
    r0: Number(mem?.r_strength ?? mem?.memory_strength ?? 1),
    sStrength: Number(mem?.s_strength ?? 0),
    days,
    pinned: mem?.pinned === true,
    halfLifeDays: opts.halfLifeDays ?? mem?.half_life_days ?? null,
  })
}
