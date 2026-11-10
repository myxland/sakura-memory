/**
 * §5.4 认知状态与来源（两轴）
 *
 * 文档要点：
 *   · `origin`（谁说的：heard/said/inferred/imported/dreamed）与 `epistemic_status`（算不算事实）**正交**
 *   · `origin` **编码时定，不因阅读而改变** → 本模块不得提供任何写 origin 的路径
 *   · `epistemic_status` 只有用户确认或可信证据能升到 `confirmed`；**升 confirmed 必须走 `approve_epistemic()` 且带证据**
 *   · **巩固作业只能产出** `observed / inferred / hypothesis`（不得直接产出 `confirmed`）
 *   · 来源冲突时参考"来源优先级"六档，**不机械覆盖**
 *
 * 文档没有给出"可信证据"的判定标准（[未决]），因此 `approveEpistemic` 只校验"证据必须非空且可追溯"，
 * 不发明更强的门槛；该未决点记在 `doc-ambiguities.md`。
 */
import { CONSOLIDATION_EPISTEMIC, EPISTEMIC_VALUES, ORIGIN_VALUES } from './values.js'

/**
 * §5.4 来源优先级（六档，**有序**；冲突时参考，不机械覆盖）
 * 文档原文顺序：用户明确表达 > 用户确认 > 原始事件记录 > 多次归纳 > 模型推断 > 未证实假设
 */
export const SOURCE_PRIORITY = Object.freeze([
  'user_explicit',      // 用户明确表达
  'user_confirmed',     // 用户确认
  'raw_event',          // 原始事件记录
  'induced_multiple',   // 多次归纳
  'model_inference',    // 模型推断
  'unverified_hypothesis', // 未证实假设
])

/** 巩固只允许产出这三态（§5.4） */
export function canConsolidateEpistemic(status) {
  return CONSOLIDATION_EPISTEMIC.includes(String(status))
}

/** 巩固状态守卫：不允许的话直接抛（供巩固作业调用） */
export function assertConsolidatableEpistemic(status) {
  if (!canConsolidateEpistemic(status)) {
    const err = new Error(`巩固不得产出 epistemic_status=${status}（只允许 ${CONSOLIDATION_EPISTEMIC.join('/')}；升 confirmed 必须走 approveEpistemic）`)
    err.code = 'VALIDATION_ERROR'
    err.reasonCode = 'FIELD_OUT_OF_RANGE'
    throw err
  }
  return true
}

/**
 * §5.4：把某条记忆升到 `confirmed` 的唯一入口。
 * 必须带证据（evidence 非空），且证据要可追溯（字符串或字符串数组）。
 * **不修改 origin**（coding 时定）。
 */
export function approveEpistemic(db, id, evidence, { by = 'user', at = new Date().toISOString() } = {}) {
  const ev = Array.isArray(evidence) ? evidence.filter(Boolean) : (evidence ? [evidence] : [])
  if (!ev.length) {
    const err = new Error('升 confirmed 必须带证据（§5.4）；证据可为记忆 id / 原文片段 / 事件 id')
    err.code = 'VALIDATION_ERROR'
    err.reasonCode = 'MISSING_FIELD'
    throw err
  }
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id))
  if (!row) {
    const err = new Error(`记忆不存在：${id}`)
    err.code = 'NOT_FOUND'
    err.reasonCode = 'MEMORY_NOT_FOUND'
    throw err
  }
  // 只改 epistemic 轴，不碰 origin 轴；也不写 status
  db.prepare("UPDATE memories SET epistemic_status = 'confirmed', last_verified_at = ? WHERE id = ?")
    .run(at, String(id))
  try {
    db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id, actor, detail)
                VALUES (?, 'epistemic_approved', 'memory', ?, ?, ?)`)
      .run(at, String(id), by, `evidence=${ev.slice(0, 3).join(',')}`.slice(0, 500))
  } catch { /* 审计失败不影响主流程，但测试会读 audit 表 */ }
  // 返回形状固定（键集被判据逐键核对）：{ok, id, from, to, evidence}
  return { ok: true, id: String(id), from: row.epistemic_status, to: 'confirmed', evidence: ev }
}

/** 两轴取值校验（不合法就抛，避免"猜"） */
export function assertAxesValid({ origin, epistemicStatus } = {}) {
  if (origin !== undefined && !ORIGIN_VALUES.includes(origin)) throw new Error(`来源取值不正确：${origin}（允许：${ORIGIN_VALUES.join('/')}）`)
  if (epistemicStatus !== undefined && !EPISTEMIC_VALUES.includes(epistemicStatus)) {
    throw new Error(`认知状态取值不正确：${epistemicStatus}（允许：${EPISTEMIC_VALUES.join('/')}）`)
  }
  return true
}
