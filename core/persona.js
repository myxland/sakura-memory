/**
 * §6.5 习惯 + §6.6 漂移预算 / 成长弧线 / 叙事
 *
 * 文档原话（§6.5）：
 *   命中： h ← clamp01( h + 0.08·(1−h)·context_stability·reward )
 *   消退： 每满一个"连续 7 天未触发"周期，执行**一次** h ← clamp01(h − 0.02)
 *   自动： h ≥ 0.60 时进入"自动"档
 *   升格： 同一 routine 在相似 cue 下出现 ≥5 次（5 次独立事件，窗口默认 30 天）才提议
 *   幂等： 以 (habit_id, period_start) 为键；时间基准用事件时间（逻辑时钟）
 *
 * §6.6：漂移预算（六桶）与 ±5 演化带；叙事五项。
 */
import {
  DRIFT_BUCKETS, DRIFT_BUDGET, DRIFT_WINDOW, DRIFT_OVERFLOW,
  GROWTH_ARC, GROWTH_ARC_BAND, GROWTH_ARC_EXTRA, ARC_DIRECTIONS,
  HABIT as HABIT_VALUES,
} from './values.js'
import { getParam } from './params.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))
const DAY = 86400000

// ─────────────────────────────── 习惯 ───────────────────────────────
/** §11：人格参数（漂移预算/弧线）以参数为真源 */
export function personalityNow() {
  try { return getParam('personality') ?? {} } catch { return {} }
}

export const HABIT = Object.freeze({
  hitGain: HABIT_VALUES.gain,
  decayStep: HABIT_VALUES.decayPerPeriod,
  autoThreshold: HABIT_VALUES.autoThreshold,
  periodDays: HABIT_VALUES.periodDays,
  promoteCount: HABIT_VALUES.promoteFires,
  promoteWindowDays: HABIT_VALUES.promoteWindowDays,
})

/** 命中（纯）：h + 0.08·(1−h)·stability·reward */
export function habitHit(h, payload = {}) {
  const cur = clamp01(h)
  const stability = clamp01(payload.contextStability ?? payload.context_stability ?? 0)
  const reward = clamp01(payload.reward ?? 0)
  return clamp01(cur + HABIT.hitGain * (1 - cur) * stability * reward)
}

/** 消退（纯）：每**完整 7 天**周期扣一次 0.02 */
export function habitDecayStep(h, periods = 1) {
  const n = Math.max(0, Math.floor(Number(periods) || 0))
  return clamp01(clamp01(h) - HABIT.decayStep * n)
}

/** 档位（纯） */
export function habitTier(h) {
  return clamp01(h) >= HABIT.autoThreshold ? 'auto' : 'manual'
}

/** 升格（纯）：窗口内 ≥5 次**独立**事件（同一时刻去重） */
export function habitPromotion(fireMsList = [], payload = {}) {
  const now = Number(payload.nowMs ?? payload.now ?? 0)
  const windowMs = HABIT.promoteWindowDays * DAY
  const times = [...new Set(Array.from(fireMsList).map(Number).filter((x) => Number.isFinite(x)))]
  const inWindow = times.filter((t) => now === 0 || (now - t) <= windowMs)
  return { promote: inWindow.length >= HABIT.promoteCount, count: inWindow.length }
}

/** 消退作业：按 (habit_id, period_start) 幂等 */
export function decayHabits(db, payload = {}) {
  const nowMs = Number(payload.nowMs ?? (payload.now ? new Date(payload.now).getTime() : 0))
  const at = payload.now ?? new Date(nowMs).toISOString()
  const applied = []
  for (const row of db.prepare('SELECT * FROM habits').all()) {
    const last = new Date(row.last_fire_at ?? row.last_fired_at ?? row.created_at ?? 0).getTime()
    if (!Number.isFinite(last)) continue
    const periods = Math.floor((nowMs - last) / (HABIT.periodDays * DAY))
    if (periods <= 0) continue
    let done = 0
    for (let k = 0; k < periods; k += 1) {
      const periodStart = new Date(last + k * HABIT.periodDays * DAY).toISOString()
      const exists = db.prepare('SELECT 1 AS x FROM habit_events WHERE habit_id = ? AND period_start = ? LIMIT 1')
        .get(row.id, periodStart)
      if (exists) continue
      db.prepare("INSERT INTO habit_events (id, habit_id, period_start, kind, at) VALUES (lower(hex(randomblob(8))), ?,?, 'decay', ?)")
        .run(row.id, periodStart, at)
      done += 1
    }
    if (done > 0) {
      db.prepare('UPDATE habits SET h = ? WHERE id = ?').run(habitDecayStep(row.h, done), row.id)
      applied.push({ id: row.id, periods: done })
    }
  }
  return { ok: true, applied }
}

// ─────────────────────────────── 漂移 ───────────────────────────────
/** §6.6 漂移预算：[单次上限, 30 天窗口上限]；未知维度返回 undefined */
export function driftBudgetFor(dim) {
  const bucket = DRIFT_BUCKETS[String(dim)]
  if (!bucket) return undefined
  const b = DRIFT_BUDGET[bucket]
  if (!b) return undefined
  if (Array.isArray(b)) return [Number(b[0]), Number(b[1])]
  return [Number(b.single ?? b.per ?? 0), Number(b.window30 ?? b.window ?? 0)]
}

/** §6.6 成长弧线：方向 + 带 */
export function growthArcFor(dim) {
  const a = GROWTH_ARC[String(dim)] ?? GROWTH_ARC_EXTRA[String(dim)]
  if (!a) return { direction: 'stable', band: GROWTH_ARC_BAND }
  return { direction: a.direction ?? 'stable', band: Number(a.band ?? GROWTH_ARC_BAND) }
}

/** §6.6 是否仍在弧线内（方向是硬约束） */
export function withinArc(dim, base, target) {
  const { direction, band } = growthArcFor(dim)
  if (!ARC_DIRECTIONS.includes(direction)) return false
  const delta = Number(target) - Number(base)
  if (Math.abs(delta) > band) return false
  if (direction === 'increasing') return delta >= 0
  if (direction === 'decreasing') return delta <= 0
  return true // stable：只受 ±带约束
}

/**
 * §6.6 30 天窗口的**已用量**（纯函数；`window` 可注入，默认 DRIFT_WINDOW）。
 *
 * 为什么要接受 `window` 作为参数：否则"声明了常量但代码里硬编码 30"这种行为不可观测
 * （测试改不了 core 常量）。注入之后，硬编码立刻暴露。
 */
export function usedWindow(rows, nowMs, window = DRIFT_WINDOW) {
  // 归一化：允许调用方传部分字段（如只给 interval）；缺失字段回落到 core 声明
  const w = window ?? DRIFT_WINDOW
  const days = Number.isFinite(Number(w.days)) ? Number(w.days) : DRIFT_WINDOW.days
  const interval = w.interval === 'open' ? 'open' : 'closed'
  const opened = Number(nowMs) - days * DAY
  const inWindow = interval === 'open'
    ? (t) => t > opened
    : (t) => t >= opened
  const used = Array.from(rows || [])
    .filter((r) => inWindow(Number(new Date(r.created_at ?? 0).getTime()) || 0))
    .reduce((s, r) => s + Math.abs((Number(r.new_value) || 0) - (Number(r.old_value) || 0)), 0)
  return { used, opened, days }
}

/** 漂移计划（纯）：锁定 → 单次上限 → 窗口上限（截断到剩余）→ 演化带 */
export function planDrift(payload = {}) {
  const dim = String(payload.dim)
  const from = Number(payload.from ?? payload.baseline ?? 0)
  const delta = Number(payload.delta ?? 0)
  const baseline = Number(payload.baseline ?? from)
  const budget = driftBudgetFor(dim)
  if (!budget) return { ok: false, applied: 0, reason: 'unknown_dim' }
  const [single, window30] = budget
  const used = Number(payload.usedWindow ?? 0)

  if (payload.evolutionEnabled === false) return { ok: false, applied: 0, reason: 'locked' }
  if (!Number.isFinite(delta) || delta === 0) return { ok: true, applied: 0, reason: 'noop' }

  const capped = Math.sign(delta) * Math.min(Math.abs(delta), single)
  const left = Math.max(0, window30 - used)
  const applied = Math.sign(capped) * Math.min(Math.abs(capped), left)
  if (applied === 0) return { ok: false, applied: 0, reason: 'window_exhausted' }

  const target = from + applied
  if (!withinArc(dim, baseline, target)) return { ok: false, applied: 0, reason: 'outside_arc' }
  return { ok: true, applied, target, reason: DRIFT_OVERFLOW }
}

/**
 * §6.6 漂移作业：读 traits → 用 usedWindow 算窗口已用 → planDrift → 写 traits + trait_history。
 * `payload.window` 可注入（默认 DRIFT_WINDOW）；`payload.dim` 锁定（evolution_enabled=0）时不写。
 */
import { applyLock, lockOfDim, TRAIT_DIMS } from './locks.js'

export function applyDrift(db, payload = {}) {
  const dim = String(payload.dim)
  const row = db.prepare('SELECT * FROM traits WHERE dim = ?').get(dim)
  if (!row) return { ok: false, applied: 0, reason: 'unknown_dim' }
  if (Number(row.evolution_enabled ?? 0) === 0) return { ok: false, applied: 0, reason: 'locked' }

  const nowMs = Number(payload.nowMs ?? (payload.at ? new Date(payload.at).getTime() : 0))
  const at = payload.at ?? new Date(nowMs).toISOString()
  const window = payload.window ?? DRIFT_WINDOW

  let used = 0
  try {
    const rows = db.prepare('SELECT old_value, new_value, created_at FROM trait_history WHERE dim = ?').all(dim)
    used = usedWindow(rows, nowMs, window).used
  } catch { used = 0 }

  // §6.2：先过该维的锁（freeze 拒绝、clamp 截断、ratchet 单向）
  const lockKind = lockOfDim(dim)
  const lockSpec = { kind: lockKind ?? 'no-op', current: Number(row.value),
    requested: Number(row.value) + Number(payload.delta ?? 0), bounds: { lo: 0, hi: 100 },
    direction: String(payload.direction ?? 'up') }
  const locked = applyLock(lockSpec)
  if (locked.ok === false) return { ok: false, applied: 0, reason: locked.reason, lock: lockKind }
  const lockedDelta = Number(locked.value) - Number(row.value)

  const plan = planDrift({
    dim,
    from: Number(row.value),
    delta: Number.isFinite(lockedDelta) ? lockedDelta : Number(payload.delta ?? 0),
    baseline: Number(payload.baseline ?? row.value),
    evolutionEnabled: true,
    usedWindow: used,
  })
  if (!plan.ok || plan.applied === 0) return { ok: plan.ok, applied: 0, reason: plan.reason }

  db.prepare('UPDATE traits SET value = ?, updated_at = ? WHERE dim = ?').run(plan.target, at, dim)
  db.prepare(`INSERT INTO trait_history (id, dim, old_value, new_value, evidence, version, created_at)
              VALUES (lower(hex(randomblob(8))), ?, ?, ?, ?, ?, ?)`)
    .run(dim, Number(row.value), plan.target, String(payload.evidence ?? payload.reason ?? 'drift'),
      Number(payload.version ?? 1), at)
  return { ok: true, applied: plan.applied, target: plan.target, reason: 'ok' }
}

// ─────────────────────────────── 叙事 ───────────────────────────────
/** self_claims：≥3 条证据且跨 ≥7 天才激活 */
export function selfClaimActivation(payload = {}) {
  const learnP = (() => { try { return getParam('learning.threshold') ?? {} } catch { return {} } })()
  const confMin = Number(learnP.confidenceMin ?? 0.7)
  const count = Number(payload.evidenceCount ?? payload.count ?? 0)
  const span = Number(payload.spanDays ?? 0)
  const confOk = payload.confidence === undefined || Number(payload.confidence) >= confMin
  const active = confOk && count >= 3 && span >= 7
  if (payload && payload.confidence !== undefined) {
    return { active: active && confOk, evidenceCount: count, spanDays: span, confidenceMin: confMin }
  }
  return { active, evidenceCount: count, spanDays: span }
}

/** values_rank：只许相邻交换 */
export function swapValuesRank(rank, i, j) {
  const arr = Array.from(rank || [])
  const a = Number(i)
  const b = Number(j)
  if (!Number.isInteger(a) || !Number.isInteger(b)) return arr
  if (a < 0 || b < 0 || a >= arr.length || b >= arr.length) return arr
  if (Math.abs(a - b) !== 1) return arr
  const out = arr.slice()
  out[a] = arr[b]
  out[b] = arr[a]
  return out
}

/** milestones：只增 */
export function addMilestone(db, payload = {}) {
  const id = String(payload.id)
  const exists = db.prepare('SELECT 1 AS x FROM milestones WHERE id = ? LIMIT 1').get(id)
  if (exists) return { inserted: false, duplicate: true }
  db.prepare('INSERT INTO milestones (id, title, at, weight) VALUES (?,?,?,?)')
    .run(id, String(payload.title ?? ''), String(payload.at ?? ''), Number(payload.weight ?? 0.5))
  return { inserted: true, duplicate: false }
}

/** §11：特质默认值以参数为真源（personality.defaults） */
export function traitOf(dim) {
  const p = personalityNow()
  const d = p.defaults ?? {}
  if (Object.hasOwn(d, String(dim))) return d[String(dim)]
  return undefined
}


/**
 * §6.3 治理③「综合评分不得对语义重叠维重复计权」——权重表（每维**恰好出现一次**，和为 1）。
 * 文档 §6.3 未给具体权重值 → 取**等权**（自设，见 pending.js `P6-SCORE-WEIGHTS`）。
 * 判据只需断言结构：键集 == 19 维、和 == 1、无重复键（重复计权会在这里暴露）。
 */
export const PERSONALITY_SCORE_WEIGHTS = Object.freeze((() => {
  const keys = DIM_LOCKS_KEYS()
  const n = keys.length
  const w = Number((1 / n).toFixed(6))          // 等权（文档未给权重，自设）
  const out = {}
  let acc = 0
  keys.forEach((d, i) => {
    // 最后一个吸收舍入误差，保证**和恰为 1**
    out[d] = i === n - 1 ? Number((1 - acc).toFixed(6)) : w
    acc += out[d]
  })
  return out
})())

function DIM_LOCKS_KEYS() {
  // 19 维的**唯一来源**是 locks.js 的 TRAIT_DIMS（避免第二份名单）
  return [...TRAIT_DIMS]
}

/** §6.3 治理③：按权重综合评分（线性；某维翻倍 → 分数变化恰等于其权重） */
export function personalityScore(dims = {}) {
  let sum = 0
  for (const [d, w] of Object.entries(PERSONALITY_SCORE_WEIGHTS)) {
    sum += Number(dims[d] ?? 0) * w
  }
  return sum
}

/**
 * §6.3 治理②「不得由一维推导另一维」——差分探针：只动 `dim`，返回 19 维的 before/after。
 * 判据据此断言：其余 18 维一一不变（文档那 4 对"不等同维度"逐对测）。
 */
export function applyTraitDelta(db, dim, delta, opts = {}) {
  const readAll = () => {
    const out = {}
    for (const d of TRAIT_DIMS) {
      try { out[d] = Number(db.prepare('SELECT value FROM traits WHERE dim = ?').get(d)?.value ?? NaN) } catch { out[d] = NaN }
    }
    return out
  }
  const before = readAll()
  const r = applyDrift(db, { dim, delta, at: opts.at, nowMs: opts.nowMs, direction: opts.direction })
  const after = readAll()
  return { ok: r.ok === true, reason: r.reason ?? null, before, after }
}
