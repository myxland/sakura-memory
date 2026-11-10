/**
 * §8.1 COG —— 信念 / 目标 / 计划 / 决策
 *
 * 文档要点：
 *   · 信念：`beliefs` + `belief_evidence`；"她以为"与 `epistemic_status` 是两件事
 *   · **无证据的信念只能停在 `hypothesis`，注入时必须带"我猜"**
 *   · 目标：`horizon ∈ {now, week, month, long}`（按截止时间：今天 / 7 天 / 30 天 / 更长）；
 *           带 `progress`；完成/放弃必须留 `closed_at` + `close_evidence`
 *   · 计划：同一 `plan_scope` 内只允许一个 active；旧计划转 archived 前必须检查
 *           未完成步骤 → 有则**先迁移或告警，不得因新计划出现而丢失**
 *   · 决策：记录"基于哪些证据、**排除了什么**（`excluded`）"
 */

const DAY = 86400000
const nowOf = (at) => {
  const t = Date.parse(String(at ?? ''))
  return Number.isFinite(t) ? t : 0
}
const rid = (p) => `${p}_${Math.random().toString(36).slice(2, 10)}`

/** §8.1 目标四档 */
export const HORIZONS = Object.freeze(['now', 'week', 'month', 'long'])
export const GOAL_HORIZONS = HORIZONS
export const HORIZON_VALUES = HORIZONS

/**
 * 按截止时间分类：今天 → now；≤7 天 → week；≤30 天 → month；更远 → long
 * 纯函数，时间由参数给（不读墙钟）
 */
export function horizonOf(dueAt, nowMs) {
  if (dueAt === null || dueAt === undefined) return 'long'
  const due = Date.parse(String(dueAt))
  const now = Number(nowMs ?? 0)
  if (!Number.isFinite(due)) return 'long'
  const days = (due - now) / DAY
  if (days <= 1) return 'now'
  if (days <= 7) return 'week'
  if (days <= 30) return 'month'
  return 'long'
}
export const horizonFromDueAt = horizonOf
export const classifyHorizon = horizonOf

/** 加一条信念；**无证据 → hypothesis** */
export function addBelief(db, payload = {}) {
  const id = String(payload.id ?? rid('bel'))
  const text = String(payload.text ?? '')
  const evidence = Array.from(payload.evidence ?? [])
  const at = String(payload.at ?? '')
  const status = evidence.length > 0 ? 'supported' : 'hypothesis'
  db.prepare('INSERT INTO beliefs (id, text, confidence, status, created_at) VALUES (?,?,?,?,?)')
    .run(id, text, Number(payload.confidence ?? (evidence.length > 0 ? 0.7 : 0.3)), status, at)
  for (const [i, ev] of evidence.entries()) {
    db.prepare('INSERT INTO belief_evidence (id, belief_id, memory_id, weight) VALUES (?,?,?,?)')
      .run(`${id}_e${i}`, id, String(ev?.memory_id ?? ev?.id ?? ev ?? ''), Number(ev?.weight ?? 1))
  }
  return { id, text, status, evidenceCount: evidence.length, created_at: at }
}
export const createBelief = addBelief
export const recordBelief = addBelief

/** 信念注入文本：无证据（hypothesis）必须带"我猜" */
export function renderBelief(belief = {}) {
  const b = belief?.belief ?? belief
  const text = String(b.text ?? '')
  const hypo = String(b.status ?? '') === 'hypothesis'
  return hypo ? `我猜：${text}` : text
}
export const injectBelief = renderBelief
export const beliefInjection = renderBelief

/** 加一个目标（horizon 由 dueAt 派生） */
export function addGoal(db, payload = {}) {
  const id = String(payload.id ?? rid('goal'))
  const at = String(payload.at ?? '')
  const horizon = payload.horizon && HORIZONS.includes(payload.horizon)
    ? payload.horizon
    : horizonOf(payload.dueAt ?? payload.due_at, nowOf(at))
  db.prepare(`INSERT INTO goals (id, title, horizon, progress, status, due_at, created_at)
              VALUES (?,?,?,?,'active',?,?)`)
    .run(id, String(payload.title ?? ''), horizon, Number(payload.progress ?? 0),
      payload.dueAt ?? payload.due_at ?? null, at)
  return { id, horizon, progress: Number(payload.progress ?? 0), created_at: at }
}
export const openGoal = addGoal
export const createGoal = addGoal

/** 关闭目标：必须留 `closed_at` + `close_evidence` */
export function closeGoal(db, id, payload = {}) {
  const outcome = String(payload.outcome ?? 'done')
  const evidence = payload.evidence ?? payload.close_evidence
  if (!evidence || String(evidence).trim() === '') {
    const e = new Error('closeGoal 需要 close_evidence（§8.1 完成/放弃必须留证据）')
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  const at = String(payload.at ?? '')
  const status = outcome === 'aborted' ? 'abandoned' : 'done'
  // 已经关闭过 → 保留首次的 closed_at / close_evidence（不得被二次关闭改写）
  const cur = db.prepare('SELECT status, closed_at, close_evidence FROM goals WHERE id = ?').get(String(id))
  if (cur && cur.closed_at) {
    return { ok: true, id, status: cur.status, closed_at: cur.closed_at, close_evidence: cur.close_evidence, unchanged: true }
  }
  const r = db.prepare('UPDATE goals SET status = ?, closed_at = ?, close_evidence = ? WHERE id = ?')
    .run(status, at, String(evidence), String(id))
  return { ok: Number(r?.changes ?? 0) > 0, id, status, closed_at: at, close_evidence: String(evidence) }
}
export const finishGoal = closeGoal
export const completeGoal = closeGoal

/** 建计划：**同一 plan_scope 内只允许一个 active** */
export function createPlan(db, payload = {}) {
  const scope = String(payload.planScope ?? payload.plan_scope ?? 'default')
  const active = db.prepare("SELECT id FROM plans WHERE plan_scope = ? AND status = 'active'").all(scope)
  if (active.length > 0) {
    const e = new Error(`plan_scope=${scope} 已有 active plan（§8.1 同 scope 只允许一个）`)
    e.code = 'VERSION_CONFLICT'
    e.activeIds = active.map((x) => x.id)
    throw e
  }
  const id = String(payload.id ?? rid('plan'))
  const at = String(payload.at ?? '')
  db.prepare("INSERT INTO plans (id, title, plan_scope, status, created_at) VALUES (?,?,?,'active',?)")
    .run(id, String(payload.title ?? ''), scope, at)
  for (const [i, s] of Array.from(payload.steps ?? []).entries()) {
    db.prepare('INSERT INTO plan_steps (id, plan_id, idx, text, status) VALUES (?,?,?,?,\'todo\')')
      .run(`${id}_s${i}`, id, i + 1, String(s?.text ?? s ?? ''))
  }
  return { id, plan_scope: scope, created_at: at }
}
export const openPlan = createPlan
export const addPlan = createPlan

/**
 * 归档计划：归档前检查未完成步骤 → 有则 **先迁移或告警**，不得静默丢失。
 * 返回 `{ ok, warnings[], migrated[] }`
 */
export function archivePlan(db, id, payload = {}) {
  const at = String(payload.at ?? '')
  const planId = String(id)
  const pendingSteps = db.prepare("SELECT id, idx, text FROM plan_steps WHERE plan_id = ? AND status != 'done'").all(planId)
  const warnings = []
  const migrated = []
  const target = payload.migrateTo ?? null

  if (pendingSteps.length > 0) {
    if (target) {
      for (const s of pendingSteps) {
        db.prepare('UPDATE plan_steps SET plan_id = ? WHERE id = ?').run(String(target), String(s.id))
        migrated.push(s.id)
      }
    } else {
      warnings.push(`有 ${pendingSteps.length} 个未完成步骤未迁移（§8.1：不得因新计划出现而丢失）`)
    }
  }
  const r = db.prepare("UPDATE plans SET status = 'archived', archived_at = ? WHERE id = ?").run(at, planId)
  return { ok: Number(r?.changes ?? 0) > 0, warnings, migrated, pendingSteps: pendingSteps.length }
}
export const closePlan = archivePlan
export const retirePlan = archivePlan

/** 记决策：必须记"基于什么"与"排除了什么" */
export function recordDecision(db, payload = {}) {
  const basedOn = Array.from(payload.basedOn ?? payload.based_on ?? [])
  const excluded = Array.from(payload.excluded ?? [])
  if (basedOn.length === 0) {
    const e = new Error('recordDecision 需要 basedOn（§8.1 决策必须基于证据）')
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  if (excluded.length === 0) {
    const e = new Error('recordDecision 需要 excluded（§8.1 决策必须记录排除了什么）')
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  const id = String(payload.id ?? rid('dec'))
  const at = String(payload.at ?? '')
  db.prepare('INSERT INTO decisions (id, text, based_on, excluded, at) VALUES (?,?,?,?,?)')
    .run(id, String(payload.text ?? ''), JSON.stringify(basedOn), JSON.stringify(excluded), at)
  return { id, basedOn, excluded, at }
}
export const addDecision = recordDecision
export const decide = recordDecision
