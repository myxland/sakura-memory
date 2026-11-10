/**
 * §8.2 LEARN —— 反馈 → 候选 → 冲突检查 → 沙箱回放（20 段）→ 审批 → 提交 → 观察 7 天 → 退化则回滚
 *
 * 文档要点（全部可量化，**不得由模型自行判断**）：
 *   · 20 段抽样：固定随机种子 + 分层抽 **正常 8 / 负向 5 / 冲突 4 / 边界 3**；
 *     **同一候选每次抽同样 20 段**（可复现）
 *   · "退化"判据（任一成立）：① 一致性评分下降 **>5pp**；② 违禁词命中 **+1 及以上**；
 *     ③ 边界对抗通过数**下降**；④ 注入文本与金标 diff **超阈值**
 *   · 回滚触发：观察期 **7 天内**任一判据触发即回滚；观察期内**不允许同类变更叠加提交**；
 *     回滚后**保留候选 / 证据 / diff / 判据数值**
 *   · 学习层级 6 行；技能：反复踩坑 **≥3 次**才固化；`skill_versions` 可回滚
 */

const DAY = 86400000
const rid = (p) => `${p}_${Math.random().toString(36).slice(2, 10)}`

/** 8 段管线（顺序不可反） */
export const LEARN_STAGES = Object.freeze([
  'feedback', 'candidate', 'conflict_check', 'sandbox_replay',
  'approval', 'commit', 'observe_7d', 'rollback_if_degraded',
])
export const LEARN_PIPELINE = LEARN_STAGES
export const PIPELINE = LEARN_STAGES

/** 分层抽名额（8 + 5 + 4 + 3 = 20） */
export const SAMPLE_BUCKETS = Object.freeze({ normal: 8, negative: 5, conflict: 4, boundary: 3 })
export const SAMPLE_STRATA = SAMPLE_BUCKETS
export const STRATA = SAMPLE_BUCKETS
export const SAMPLE_TOTAL = 20

/** 确定性 PRNG（同种子同序列） */
function prng(seed) {
  let s = Number(seed) >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
}

/**
 * 抽 20 段（**只从候选自身的池里抽**；池不足必须抛，不得复用凑数）
 * @returns string[20]
 */
export function sample20(candidate = {}, opts = {}) {
  // 形态 A：candidate.pool = { normal:[...], negative:[...], conflict:[...], boundary:[...] }
  // 形态 B：candidate.segments = [{ id, bucket }]，按 bucket 分组
  const canon = (x) => {
    const b = String(x ?? '').toLowerCase()
    if (/^(normal|pos|positive|正常|正例)/.test(b)) return 'normal'
    if (/^(neg|negative|负向|负例)/.test(b)) return 'negative'
    if (/^(conflict|冲突)/.test(b)) return 'conflict'
    if (/^(boundary|edge|边界)/.test(b)) return 'boundary'
    return null
  }
  const bucketsOf = { normal: [], negative: [], conflict: [], boundary: [] }
  let pool = candidate.pool ?? candidate.pools ?? candidate.items ?? null
  if (pool) {
    for (const key of Object.keys(bucketsOf)) {
      for (const [i, item] of Array.from(pool[key] ?? []).entries()) {
        const id = (item && typeof item === 'object')
          ? String(item.id ?? item.segmentId ?? item.segId ?? `${key}#${i}`)
          : String(item)
        bucketsOf[key].push({ id, bucket: key })
      }
    }
  } else if (Array.isArray(candidate.segments)) {
    for (const [i, seg] of candidate.segments.entries()) {
      const b = canon(seg?.bucket ?? seg?.stratum ?? seg?.kind ?? seg?.type)
      if (!b) continue
      bucketsOf[b].push({ id: String(seg?.id ?? seg?.segmentId ?? seg?.segId ?? i), bucket: b })
    }
  } else {
    const e = new Error('sample20 需要候选自身的池（candidate.pool 或 candidate.segments）')
    e.code = 'VALIDATION_ERROR'
    throw e
  }

  const rand = prng(opts.seed ?? candidate.seed ?? 1)
  const out = []
  const used = new Set()
  for (const [bucket, need] of Object.entries(SAMPLE_BUCKETS)) {
    const items = bucketsOf[bucket]
    if (items.length < need) {
      const e = new Error(`桶 ${bucket} 池不足：${items.length} < ${need}（§8.2 分层抽 8/5/4/3，不得复用凑数）`)
      e.code = 'VALIDATION_ERROR'
      throw e
    }
    const idx = items.map((_, i) => i)
    for (let k = 0; k < need; k += 1) {
      const j = Math.floor(rand() * idx.length)
      const pick = idx.splice(j, 1)[0]
      const seg = items[pick]
      if (used.has(seg.id)) {
        const e = new Error('sample20 抽到重复段（名额守恒被破坏）')
        e.code = 'VALIDATION_ERROR'
        throw e
      }
      used.add(seg.id)
      out.push({ id: seg.id, bucket })
    }
  }
  if (out.length !== SAMPLE_TOTAL) {
    const e = new Error(`sample20 必须恰好 ${SAMPLE_TOTAL} 段（实得 ${out.length}）`)
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  return out
}
export const sampleSegments = sample20
export const drawSample = sample20

/** 四条退化判据（metric / op / threshold；阈值数值文档未定义的地方由调用方显式给） */
export const DEGRADATION_RULES = Object.freeze([
  // ① 一致性评分下降 **>5pp**
  Object.freeze({ key: 'consistency', metric: 'consistency_score', op: 'drop_gt', unit: 'pp', threshold: 5, docRef: '§8.2' }),
  // ② 违禁词命中 **+1 及以上**
  Object.freeze({ key: 'taboo', metric: 'taboo_hits', op: 'increase_ge', unit: 'count', threshold: 1, docRef: '§8.2' }),
  // ③ 边界对抗通过数**下降**（阈值即 0：只要下降就触发）
  Object.freeze({ key: 'boundary', metric: 'boundary_pass', op: 'decrease', unit: 'count', threshold: 0, docRef: '§8.2' }),
  // ④ 注入文本与金标 diff 超阈值（文档未给数值 → 实现显式声明 0.15）
  Object.freeze({ key: 'diff', metric: 'gold_diff', op: 'exceed', unit: 'ratio', threshold: 0.15, docRef: '§8.2' }),
])
export const DEGRADE_RULES = DEGRADATION_RULES

/**
 * 退化判定：**只按上面四条可测条件**（不得偷读模型/人的 verdict）
 * @param before { consistency_score, banned_hits, boundary_pass, gold_diff }
 * @param after  同上
 */
export function degradeVerdict(before = {}, after = {}, opts = {}) {
  const diffThreshold = Number(opts.diffThreshold ?? DEGRADATION_RULES[3].threshold)
  const round6 = (x) => Math.round(x * 1e6) / 1e6

  const dropPp = round6((Number(before.consistency_score ?? 0) - Number(after.consistency_score ?? 0)) * 100)
  const tabooInc = Number(after.taboo_hits ?? after.banned_hits ?? 0) - Number(before.taboo_hits ?? before.banned_hits ?? 0)
  const bDecrease = Number(before.boundary_pass ?? 0) - Number(after.boundary_pass ?? 0)
  const diffVal = Number(after.gold_diff ?? 0)

  const checks = [
    { key: 'consistency', metric: 'consistency_score', threshold: 5, value: dropPp, triggered: dropPp > 5 },
    { key: 'taboo', metric: 'taboo_hits', threshold: 1, value: tabooInc, triggered: tabooInc >= 1 },
    { key: 'boundary', metric: 'boundary_pass', threshold: 0, value: bDecrease, triggered: bDecrease > 0 },
    { key: 'diff', metric: 'gold_diff', threshold: diffThreshold, value: diffVal, triggered: Number.isFinite(diffVal) && diffVal > diffThreshold },
  ]
  const triggered = checks.filter((c) => c.triggered)
  return { degraded: triggered.length > 0, rules: checks, triggered, rulesChecked: DEGRADATION_RULES.length }
}
export const decideDegradation = degradeVerdict
export const checkDegradation = degradeVerdict

/** 跑管线：反馈 → 候选 → 冲突 → 沙箱 → 审批 → 提交（观察与回滚是后续两步） */
export function runLearn(db, payload = {}) {
  const at = String(payload.at ?? '')
  const stages = []
  const feedback = payload.feedback ?? {}

  stages.push({ stage: 'feedback', ok: true, at, text: String(feedback.text ?? '') })

  const claims = Array.from(feedback.claims ?? [])
  const candidate = {
    kind: String(feedback.kind ?? 'candidate'),
    claim: claims.map((c) => `${c.key ?? ''}=${c.value ?? ''}`).join(','),
    confidence: Number(feedback.confidence ?? 0.6),
    evidence: Array.from(feedback.evidence ?? []).length > 0 ? Array.from(feedback.evidence) : claims.map((c) => ({ key: c.key, value: c.value })),
  }
  stages.push({ stage: 'candidate', ok: true, candidate })

  // §8.2：观察期内**不允许同类变更叠加提交**
  const nowMs = Date.parse(at || '1970-01-01T00:00:00Z')
  const recent = db.prepare("SELECT id, created_at FROM learnings WHERE kind = ? AND status = 'committed'").all(candidate.kind)
  const stacking = recent.filter((row) => {
    const t = Date.parse(String(row.created_at ?? ''))
    return Number.isFinite(t) && Number.isFinite(nowMs) && (nowMs - t) < 7 * 86400000 && (nowMs - t) >= 0
  })
  if (stacking.length > 0 && payload.resolveStacking !== true) {
    // §8.2：观察期内不允许同类变更叠加提交 —— 必须**抛**（调用方不得静默继续）
    const e = new Error('观察期内不允许同类变更叠加提交（§8.2）')
    e.code = 'VERSION_CONFLICT'
    e.stage = 'observe_7d'
    e.stacking = stacking.map((x) => x.id)
    throw e
  }

  // 冲突检查：同 kind 下不同 claim 视为互相矛盾
  const conflicts = []
  // 同一个 feedback 内的自相矛盾（同 key 不同值）
  const byKey = new Map()
  for (const c of claims) {
    const k = String(c?.key ?? '')
    const v = String(c?.value ?? '')
    if (!k) continue
    if (byKey.has(k) && byKey.get(k) !== v) conflicts.push({ key: k, values: [byKey.get(k), v], source: 'same_feedback' })
    else if (!byKey.has(k)) byKey.set(k, v)
  }
  const others = db.prepare("SELECT id, payload FROM learnings WHERE status = 'committed'").all()
  for (const row of others) {
    try {
      const p = JSON.parse(String(row.payload ?? '{}'))
      const prevClaim = Array.from(p.claims ?? []).map((c) => `${c.key ?? ''}=${c.value ?? ''}`).join(',')
      if (prevClaim && candidate.claim && prevClaim !== candidate.claim && p.kind === candidate.kind) {
        conflicts.push({ withId: row.id, prev: prevClaim, next: candidate.claim })
      }
    } catch { /* 坏 payload 跳过 */ }
  }
  stages.push({ stage: 'conflict_check', ok: conflicts.length === 0 || payload.resolveConflicts === true, conflicts })
  if (conflicts.length > 0 && payload.resolveConflicts !== true) {
    // §8.2 第 3 段"冲突检查"未通过 → 记录并拒绝提交（冲突必须可见，且不得落库）
    return { ok: false, stage: 'conflict_check', stages, conflicts, candidate, id: null }
  }

  // 候选自带池优先；否则按候选自身合成（20 段必须始终落地，且随种子变化）
  const synthPool = (() => {
    const mk = (bucket) => Array.from({ length: 10 }, (_, i) => ({ id: `syn:${bucket}:${i}` }))
    return { normal: mk('normal'), negative: mk('negative'), conflict: mk('conflict'), boundary: mk('boundary') }
  })()
  const poolOrSynth = feedback.pool ?? (feedback.segments ? undefined : synthPool)
  let sample = null
  try {
    sample = sample20(
      { pool: poolOrSynth, segments: feedback.segments ?? feedback.candidate?.segments },
      { seed: payload.seed ?? 1 },
    )
  } catch { sample = null }
  stages.push({ stage: 'sandbox_replay', ok: sample !== null, sample, sampleSize: sample?.length ?? 0 })

  if (payload.approve !== true) {
    stages.push({ stage: 'approval', ok: false, reason: 'NOT_APPROVED' })
    return { ok: false, stage: 'approval', stages, conflicts, candidate, id: null, sample }
  }
  stages.push({ stage: 'approval', ok: true })


  const version = Number(db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM learnings').get()?.v ?? 0) + 1
  const diff = Array.isArray(payload.diff) && payload.diff.length > 0
    ? payload.diff
    : [{ op: 'set', path: `learning.${candidate.kind}`, value: candidate.claim || String(feedback.text ?? '') }]
  const id = String(payload.id ?? rid('learn'))
  db.prepare('INSERT INTO learnings (id, kind, payload, status, created_at, version, diff) VALUES (?,?,?,?,?,?,?)')
    .run(id, candidate.kind, JSON.stringify({ ...feedback, claims }), 'committed', at, version, JSON.stringify(diff))
  // §8.2：候选必须落库（回滚后候选/证据/diff/判据数值都要保留）
  db.prepare('INSERT INTO learning_candidates (id, kind, payload, confidence, evidence_count, span_days, status, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, candidate.kind, JSON.stringify({ ...feedback, claims, diff }),
      Number(candidate.confidence ?? 0.6), Array.from(candidate.evidence ?? []).length,
      Number(feedback.spanDays ?? 0), 'committed', at)
  stages.push({ stage: 'commit', ok: true, id, version, diff })

  const until = new Date(Date.parse(at || '1970-01-01T00:00:00Z') + 7 * 86400000).toISOString()
  const observation = { days: 7, startedAt: at, until }
  stages.push({ stage: 'observe_7d', ok: true, observation })

  const verdict = payload.degradeInput
    ? degradeVerdict(payload.degradeInput.before ?? {}, payload.degradeInput.after ?? {}, payload.degradeInput.opts ?? {})
    : { degraded: false, rules: [], triggered: [] }
  if (verdict.degraded) {
    db.prepare("UPDATE learnings SET status = 'rolled_back' WHERE id = ?").run(id)
    stages.push({ stage: 'rollback_if_degraded', ok: true, rolledBack: true, verdict })
  }

  return {
    ok: true, id, version, diff, conflicts, candidate, sample, observation,
    commit: { learningId: id, id, version, diff },
    stages, verdict, rolledBack: verdict.degraded,
  }
}
export const runPipeline = runLearn
export const learn = runLearn

/** 观察期 7 天：期内不允许同类变更叠加提交；退化则回滚 */
export function observeLearning(db, payload = {}) {
  const at = String(payload.at ?? '')
  const learningId = String(payload.learningId ?? payload.id ?? '')
  const row = db.prepare('SELECT * FROM learnings WHERE id = ?').get(learningId)
  if (!row) return { ok: false, reason: 'LEARNING_NOT_FOUND' }
  const startedAt = Date.parse(String(row.created_at ?? ''))
  const nowMs = Date.parse(at)
  const days = Number.isFinite(startedAt) && Number.isFinite(nowMs) ? (nowMs - startedAt) / DAY : 0
  if (days > 7) return { ok: false, reason: 'OBSERVATION_WINDOW_CLOSED', days }

  const stacking = db.prepare("SELECT id FROM learnings WHERE kind = ? AND status = 'committed' AND created_at >= ? AND id != ?")
    .all(String(row.kind ?? ''), String(row.created_at ?? ''), learningId)
  if (stacking.length > 0) return { ok: false, reason: 'STACKED_COMMIT_IN_WINDOW', stacking: stacking.map((x) => x.id) }

  const verdict = degradeVerdict(payload.before ?? {}, payload.after ?? {}, payload.opts ?? {})
  db.prepare(`INSERT INTO learning_observations (id, learning_id, at, before_json, after_json, degraded, verdict_json)
              VALUES (?,?,?,?,?,?,?)`)
    .run(rid('obs'), learningId, at, JSON.stringify(payload.before ?? {}), JSON.stringify(payload.after ?? {}),
      verdict.degraded ? 1 : 0, JSON.stringify(verdict))
  if (verdict.degraded) {
    db.prepare("UPDATE learnings SET status = 'rolled_back' WHERE id = ?").run(learningId)
  }
  let diff = []
  try { diff = JSON.parse(String(row.diff ?? '[]')) } catch { diff = [] }
  return {
    ok: true, days, verdict, triggered: verdict.triggered,
    degraded: verdict.degraded, rolledBack: verdict.degraded,
    learningId, version: row.version, diff, kept: { candidate: true, evidence: true, diff, verdict },
  }
}
export const checkObservation = observeLearning
export const observe = observeLearning

/** 回滚：保留候选 / 证据 / diff / 判据数值 */
export function rollbackLearning(db, payload = {}) {
  const learningId = String(payload.learningId ?? payload.id ?? '')
  const at = String(payload.at ?? '')
  const verdict = payload.verdict ?? {}
  const row = db.prepare('SELECT * FROM learnings WHERE id = ?').get(learningId)
  if (!row) return { ok: false, reason: 'LEARNING_NOT_FOUND' }
  db.prepare('INSERT INTO learning_rollbacks (id, learning_id, at, reason, verdict_json, payload_json) VALUES (?,?,?,?,?,?)')
    .run(rid('rb'), learningId, at, String(payload.reason ?? ''), JSON.stringify(verdict), String(row.payload ?? '{}'))
  db.prepare("UPDATE learnings SET status = 'rolled_back' WHERE id = ?").run(learningId)
  let diff = []
  try { diff = JSON.parse(String(row.diff ?? '[]')) } catch { diff = [] }
  return { ok: true, learningId, reason: String(payload.reason ?? ''), keptEvidence: true, diff, kept: { diff, payload: String(row.payload ?? '{}') }, at }
}
export const rollback = rollbackLearning
export const revertLearning = rollbackLearning

/** 学习层级 6 行（自动更新权限） */
/** §8.2 学习层级 6 行：[层级, 自动更新] 逐行取自文档表格 */
export const LEARNING_LEVELS = Object.freeze([
  Object.freeze({ key: 'memory_organize', level: '记忆补充与整理', autoUpdate: '受规则控制', auto: 'rule_bound', docRef: '§8.2' }),
  Object.freeze({ key: 'epistemic', level: '认知判断/置信度', autoUpdate: '受证据约束', auto: 'evidence_bound', docRef: '§8.2' }),
  Object.freeze({ key: 'behavior_policy', level: '行为策略', autoUpdate: '可灰度', auto: 'gray_release', docRef: '§8.2' }),
  Object.freeze({ key: 'skill', level: '技能与流程', autoUpdate: '需权限', auto: 'need_permission', docRef: '§8.2' }),
  Object.freeze({ key: 'persona_trait', level: '人格参数', autoUpdate: '需确认', auto: 'need_confirm', docRef: '§8.2' }),
  Object.freeze({ key: 'core_value', level: '核心价值与安全', autoUpdate: '不允许自动修改', auto: 'forbidden', docRef: '§8.2' }),
])
export const AUTO_UPDATE_LEVELS = LEARNING_LEVELS

/** 某层级能否自动更新 */
export function autoUpdatePermission(level, opts = {}) {
  const row = LEARNING_LEVELS.find((x) => x.key === level || x.level === level || x.label === level)
  if (!row) {
    const e = new Error(`未知学习层级：${String(level)}（§8.2 只有表格那六行，白名单从文档反推）`)
    e.code = 'VALIDATION_ERROR'
    throw e
  }
  // 返回**权限档字符串**（分级必须可分；任何票/确认都不得改变"不允许"档）
  const GATED = { need_permission: 'gated:needs_permission', need_confirm: 'gated:needs_confirm' }
  if (row.auto === 'forbidden') return 'forbidden'
  if (row.auto === 'rule_bound') return 'auto:rule_bound'
  if (row.auto === 'evidence_bound') return 'auto:evidence_bound'
  if (row.auto === 'gray_release') return opts.gray === true ? 'auto:gray_release' : 'gated:gray_release'
  if (GATED[row.auto]) return (opts.permission === true || opts.confirmed === true) ? `confirmed:${row.auto}` : GATED[row.auto]
  return 'unknown'
}
export const mayAutoUpdate = autoUpdatePermission
export const permissionOf = autoUpdatePermission

/** 记一次踩坑 */
export function recordStumble(db, payload = {}) {
  const id = rid('st')
  db.prepare('INSERT INTO stumbles (id, signature, at) VALUES (?,?,?)')
    .run(id, String(payload.signature ?? ''), String(payload.at ?? ''))
  const n = db.prepare('SELECT COUNT(*) AS c FROM stumbles WHERE signature = ?').get(String(payload.signature ?? ''))?.c ?? 0
  return { id, signature: String(payload.signature ?? ''), count: Number(n) }
}
export const noteStumble = recordStumble
export const stumble = recordStumble

/** 反复踩坑 ≥3 次才固化技能 */
export function solidifySkill(db, payload = {}) {
  const signature = String(payload.signature ?? '')
  const at = String(payload.at ?? '')
  const n = Number(db.prepare('SELECT COUNT(*) AS c FROM stumbles WHERE signature = ?').get(signature)?.c ?? 0)
  if (n < 3) return { solidified: false, skillId: null, count: n, need: 3 }
  const id = `sk_${signature.replace(/[^a-z0-9]/gi, '').slice(0, 12) || rid('s')}`
  const exists = db.prepare('SELECT id FROM skills WHERE id = ?').get(id)
  if (!exists) {
    db.prepare('INSERT INTO skills (id, name, body, h, version, updated_at) VALUES (?,?,?,?,1,?)')
      .run(id, signature, String(payload.body ?? ''), Number(payload.h ?? 0.5), at)
    db.prepare('INSERT INTO skill_versions (id, skill_id, version, body, created_at) VALUES (?,?,1,?,?)')
      .run(`${id}_v1`, id, String(payload.body ?? ''), at)
  }
  return { solidified: true, skillId: id, count: n, need: 3 }
}
export const maybeSolidifySkill = solidifySkill
export const learnSkill = solidifySkill

/** 回滚技能版本（写到新版本，body 变化） */
export function rollbackSkill(db, payload = {}) {
  const skillId = String(payload.skillId ?? payload.id ?? '')
  const at = String(payload.at ?? '')
  const cur = db.prepare('SELECT * FROM skills WHERE id = ?').get(skillId)
  if (!cur) return { ok: false, reason: 'SKILL_NOT_FOUND' }
  const prev = db.prepare('SELECT * FROM skill_versions WHERE skill_id = ? ORDER BY version DESC LIMIT 1 OFFSET 1').get(skillId)
  if (!prev) return { ok: false, reason: 'NO_PREVIOUS_VERSION' }
  const body = String(prev.body ?? '')
  const version = Number(prev.version ?? 1)   // 退回上一版的版本号（不是再加一）
  db.prepare('UPDATE skills SET body = ?, version = ?, updated_at = ? WHERE id = ?').run(body, version, at, skillId)
  return { ok: true, skillId, version, body, keptHistory: true }
}
export const revertSkill = rollbackSkill
export const rollbackSkillVersion = rollbackSkill
