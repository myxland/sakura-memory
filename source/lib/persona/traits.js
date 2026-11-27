/**
 * 特质：19 维、三开关、漂移预算、成长弧线。
 *
 * 设计依据：v4.0 §6.2（19 = 6 基础 + 13 扩展；注入需配齐 8 项）、§6.3（采集宽、注入窄：
 * enabled / injection_enabled / evolution_enabled）、§6.4（漂移预算表：单次/30 天上限、
 * ±5 弧线；预算单位是「相对人类基线的偏离量」）。
 *
 * 约束：
 * - 未配齐规则与基线的维 `injection_enabled = false`，不得注入。
 * - 漂移超预算必须**拒绝**并说明，不得静默夹到边界后当成功。
 * - 同一维的 30 天累计按 `trait_history` 汇总，不靠内存。
 */

import { withTx } from '../db/db.js'
import { ulid } from '../util/ids.js'
import { clamp01 } from '../sem/scoring.js'
import { MindError } from '../errors.js'

export const BASIC_DIMS = Object.freeze(['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity'])
export const BIG5_DIMS = Object.freeze(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'])
export const BEHAVIOR_DIMS = Object.freeze([
  'sharpness',
  'clinginess',
  'curiosity',
  'orderliness',
  'expressiveness',
  'affect_display',
  'boundary_sense',
  'self_deprecation',
])
/** 19 维 = 6 + 13（BIG5 5 + BEHAVIOR 8） */
export const TRAIT_DIMS = Object.freeze([...BASIC_DIMS, ...BIG5_DIMS, ...BEHAVIOR_DIMS])

/** 非特质（只参与预算口径，不计入 19） */
export const NON_TRAIT_BUDGET_KEYS = Object.freeze(['closeness', 'habit'])

/** §6.4 预算表：单次 / 30 天 */
export const DRIFT_BUDGET = Object.freeze({
  basic: { single: 3, monthly: 10 },
  big5: { single: 3, monthly: 10 },
  behavior: { single: 2, monthly: 8 },
  boundary_sense: { single: 1, monthly: 4 },
  closeness: { single: 2, monthly: 15 },
  habit: { single: 8, monthly: 50 },
})

export function budgetGroupOf(dim) {
  if (BASIC_DIMS.includes(dim)) return 'basic'
  if (BIG5_DIMS.includes(dim)) return 'big5'
  if (dim === 'boundary_sense') return 'boundary_sense'
  if (BEHAVIOR_DIMS.includes(dim)) return 'behavior'
  if (dim === 'closeness') return 'closeness'
  if (dim === 'habit') return 'habit'
  return null
}

export function driftBudgetFor(dim) {
  const group = budgetGroupOf(dim)
  return group ? DRIFT_BUDGET[group] : null
}

/** 初始化 19 维（幂等） */
export function initTraits(db, defaults = {}) {
  const now = new Date().toISOString()
  withTx(db, () => {
    const stmt = db.prepare(
      `INSERT INTO traits(dim, value, enabled, injection_enabled, evolution_enabled, baseline_human, baseline_model, arc_lo, arc_hi, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(dim) DO NOTHING`,
    )
    for (const dim of TRAIT_DIMS) {
      const isBasic = BASIC_DIMS.includes(dim)
      const value = defaults[dim] ?? 50
      stmt.run(
        dim,
        value,
        isBasic ? 1 : 0, // 采集宽：基础维默认开；扩展维需显式开启
        0, // 注入窄：需配齐 8 项后才允许
        isBasic ? 1 : 0, // 漂移：基础维可演化
        defaults[`${dim}.baselineHuman`] ?? null,
        defaults[`${dim}.baselineModel`] ?? null,
        value - 5,
        value + 5,
        now,
      )
    }
  })
  return getTraits(db)
}

export function getTraits(db) {
  const rows = db.prepare('SELECT * FROM traits').all()
  const out = {}
  for (const r of rows) {
    out[r.dim] = {
      value: Number(r.value),
      enabled: r.enabled === 1,
      injectionEnabled: r.injection_enabled === 1,
      evolutionEnabled: r.evolution_enabled === 1,
      core: r.core === 1,
      baselineHuman: r.baseline_human == null ? null : Number(r.baseline_human),
      baselineModel: r.baseline_model == null ? null : Number(r.baseline_model),
      admission: (() => { try { return r.admission_json ? JSON.parse(r.admission_json) : null } catch { return null } })(),
      arc: [Number(r.arc_lo), Number(r.arc_hi)],
    }
  }
  return out
}

/** 该维是否允许注入（§6.2 八项 + §6.3 三开关） */
export const ADMISSION_KEYS = Object.freeze(['behavior', 'observation', 'unit', 'humanBaseline', 'modelBaseline', 'mapping', 'driftBudget', 'rules'])
export const RULE_KEYS = Object.freeze(['name', 'when', 'input', 'logic', 'output', 'conflict', 'test'])

/** 八项准入的机器检查；不完整就返回缺项，绝不默认放行。 */
export function validateAdmission(a) {
  const missing = []
  const src = a && typeof a === 'object' ? a : {}
  for (const k of ['behavior', 'observation', 'unit', 'mapping']) {
    if (typeof src[k] !== 'string' || !src[k].trim()) missing.push(k)
  }
  for (const k of ['humanBaseline', 'modelBaseline']) {
    const b = src[k]
    if (!b || typeof b !== 'object' || !Number.isFinite(Number(b.value)) || !Array.isArray(b.ci) || b.ci.length !== 2 || !b.ci.every((x) => Number.isFinite(Number(x)))) missing.push(k)
  }
  const db = src.driftBudget
  if (!db || typeof db !== 'object' || !Number.isFinite(Number(db.single)) || !Number.isFinite(Number(db.monthly))) missing.push('driftBudget')
  const rules = Array.isArray(src.rules) ? src.rules : []
  if (rules.length < 3) missing.push('rules')
  else if (rules.some((r) => !r || typeof r !== 'object' || RULE_KEYS.some((k) => typeof r[k] !== 'string' || !r[k].trim()))) missing.push('rules')
  return { ok: missing.length === 0, missing }
}

export function canInject(traits, dim) {
  const t = traits[dim]
  if (!t) return { ok: false, reason: 'unknown_dim' }
  if (!t.injectionEnabled) return { ok: false, reason: 'injection_disabled' }
  if (t.baselineHuman == null) return { ok: false, reason: 'missing_baseline' }
  if (t.baselineModel == null) return { ok: false, reason: 'missing_model_baseline' }
  const v = validateAdmission(t.admission)
  if (!v.ok) return { ok: false, reason: 'incomplete_admission', missing: v.missing }
  return { ok: true, reason: 'ok' }
}

export function setTraitAdmission(db, dim, admission) {
  if (!TRAIT_DIMS.includes(dim)) return { ok: false, code: 'VALIDATION_ERROR', reason: '未知维度' }
  const v = validateAdmission(admission)
  if (!v.ok) return { ok: false, code: 'POLICY_DENIED', reason: '准入不完整', missing: v.missing }
  const hb = Number(admission.humanBaseline.value)
  const mb = Number(admission.modelBaseline.value)
  const arc = Array.isArray(admission.arc) && admission.arc.length === 2 ? admission.arc.map(Number) : null
  const enable = admission.injectionEnabled === true ? 1 : admission.injectionEnabled === false ? 0 : null
  db.prepare("UPDATE traits SET admission_json = ?, baseline_human = ?, baseline_model = ?, arc_lo = COALESCE(?, arc_lo), arc_hi = COALESCE(?, arc_hi), injection_enabled = COALESCE(?, injection_enabled), updated_at = ? WHERE dim = ?")
    .run(JSON.stringify(admission), hb, mb, arc?.[0] ?? null, arc?.[1] ?? null, enable, new Date().toISOString(), dim)
  return { ok: true }
}

/** 30 天内该维的累计漂移量（绝对值之和） */
export function monthlyDrift(db, dim, nowMs = Date.now()) {
  const from = new Date(nowMs - 30 * 86_400_000).toISOString()
  const rows = db.prepare('SELECT from_value, to_value FROM trait_history WHERE dim = ? AND at >= ?').all(dim, from)
  let sum = 0
  for (const r of rows) sum += Math.abs(Number(r.to_value) - Number(r.from_value))
  return sum
}

/**
 * 调整一个维度的值（受预算与弧线约束）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{dim:string, delta:number, reason?:string, nowMs?:number, force?:boolean}} args
 * @returns {{ok:true, from:number, to:number} | {ok:false, code:string, reason:string}}
 */
export function driftTrait(db, args) {
  const { dim } = args
  const budget = driftBudgetFor(dim)
  if (!budget) return { ok: false, code: 'VALIDATION_ERROR', reason: `未知维度 ${dim}` }
  const row = db.prepare('SELECT * FROM traits WHERE dim = ?').get(dim)
  if (!row) return { ok: false, code: 'NOT_FOUND', reason: '未初始化的维度' }
  if (row.core === 1) return { ok: false, code: 'POLICY_DENIED', reason: '该维是核心，不可漂移' }
    if (row.evolution_enabled !== 1) return { ok: false, code: 'POLICY_DENIED', reason: '该维未开启演化' }

  const from = Number(row.value)
  const delta = Number(args.delta)
  if (!Number.isFinite(delta)) return { ok: false, code: 'VALIDATION_ERROR', reason: 'delta 必须是数字' }

  // 单次上限
  if (Math.abs(delta) > budget.single) {
    return { ok: false, code: 'POLICY_DENIED', reason: `单次漂移 ${delta} 超出上限 ${budget.single}（§6.4）` }
  }
  // 30 天累计
  const used = monthlyDrift(db, dim, args.nowMs ?? Date.now())
  if (used + Math.abs(delta) > budget.monthly) {
    return { ok: false, code: 'POLICY_DENIED', reason: `30 天漂移将达 ${used + Math.abs(delta)}，超出上限 ${budget.monthly}（§6.4）` }
  }
  // 弧线（±5 演化带）
  const to = clamp01((from + delta) / 100) * 100
  const lo = Number(row.arc_lo)
  const hi = Number(row.arc_hi)
  if (to < lo || to > hi) {
    return { ok: false, code: 'POLICY_DENIED', reason: `目标值 ${to.toFixed(1)} 超出成长弧线 [${lo}, ${hi}]` }
  }

  const now = new Date(args.nowMs ?? Date.now()).toISOString()
  withTx(db, () => {
    db.prepare('UPDATE traits SET value = ?, updated_at = ? WHERE dim = ?').run(to, now, dim)
    db.prepare('INSERT INTO trait_history(id, dim, from_value, to_value, reason, evidence, at) VALUES(?,?,?,?,?,?,?)').run(
      ulid(), dim, from, to, args.reason ?? null, args.evidence ? String(args.evidence).slice(0, 500) : null, now,
    )
  })
  return { ok: true, from, to }
}

/** 标记/取消「核心维度」：核心不可漂移。 */
export function setCore(db, dim, core) {
  if (!TRAIT_DIMS.includes(dim)) return { ok: false, code: 'VALIDATION_ERROR', reason: '未知维度' }
  db.prepare('UPDATE traits SET core = ?, updated_at = ? WHERE dim = ?').run(core ? 1 : 0, new Date().toISOString(), dim)
  return { ok: true, core: Boolean(core) }
}

/** 开启/关闭某维的注入（必须显式，且有基线） */
export function setInjection(db, dim, enabled, opts = {}) {
  if (!TRAIT_DIMS.includes(dim)) return { ok: false, code: 'VALIDATION_ERROR', reason: '未知维度' }
  if (enabled) {
    const v = validateAdmission(opts.admission)
    if (!opts.baselineHuman) return { ok: false, code: 'POLICY_DENIED', reason: '无人类基线不得注入（§6.2）' }
    if (!v.ok) return { ok: false, code: 'POLICY_DENIED', reason: '准入八项不完整', missing: v.missing }
  }
  withTx(db, () => {
    db.prepare('UPDATE traits SET injection_enabled = ?, baseline_human = COALESCE(?, baseline_human), admission_json = COALESCE(?, admission_json) WHERE dim = ?').run(
      enabled ? 1 : 0,
      opts.baselineHuman ?? null,
      opts.admission ? JSON.stringify(opts.admission) : null,
      dim,
    )
  })
  return { ok: true }
}

/**
 * 注入权重：启用维等权（§6.2 综合评分不得重复计权：权重和 = 1，键集 = 启用维）。
 */
export function injectionWeights(traits) {
  const dims = Object.keys(traits).filter((d) => canInject(traits, d).ok)
  if (dims.length === 0) return { dims: [], weights: {} }
  const w = 1 / dims.length
  return { dims: dims.sort(), weights: Object.fromEntries(dims.map((d) => [d, w])) }
}

/** 综合人格分（0–100）：按启用维等权求和 */
export function personalityScore(traits) {
  const { dims, weights } = injectionWeights(traits)
  if (dims.length === 0) return { score: null, dims, weights, note: '无可注入维' }
  let sum = 0
  for (const d of dims) sum += traits[d].value * weights[d]
  return { score: Number(sum.toFixed(2)), dims, weights }
}

export const __internals = { monthlyDrift, budgetGroupOf }
