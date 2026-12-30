/**
 * 人格成长统一编排：提案筛选、候选汇总、解释与版本回滚。
 *
 * - 自我变更仍走 self-change 的 propose/approve/commit（单一写路径）；
 * - 成长入口只补风险分级与策略预检，不绕过审批；
 * - 候选汇总同时读 self_change_proposals、trait 候选、learn 候选；
 * - 回滚针对已提交的 persona_versions：先校验当前值未被后续修改，再执行逆向变更并记新版本。
 */

import { getMeta, setMeta, withTx } from '../db/db.js'
import { canonicalHash } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { AGGREGATION, VERSIONS } from '../constants.js'
import { proposeChange, validateChange, getChange, listChanges, ensureChangeTable, approveChange, commitChange } from './self-change.js'
import { driftTrait, driftBudgetFor, monthlyDrift, getTraits, TRAIT_DIMS } from './traits.js'
import { listBeliefs, deleteBelief } from './beliefs.js'
import { ensureValueTable, listValues } from '../self/values.js'
import { loadRules } from './claims.js'
import { listTraitCandidates, updateTraitCandidate } from './trait-pipeline.js'
import { reviewCandidate } from '../learn/autonomous.js'
import { GROWTH_POLICY_KEY, GROWTH_POLICY_DEFAULTS, getGrowthPolicy } from './growth-policy.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

function safeParse(raw, fallback) {
  try {
    const v = JSON.parse(raw)
    return v == null ? fallback : v
  } catch {
    return fallback
  }
}

function evidenceList(value) {
  if (Array.isArray(value)) return value.filter((x) => x != null && String(x).trim()).map((x) => (typeof x === 'string' ? x.trim() : JSON.stringify(x)))
  if (value == null || !String(value).trim()) return []
  return [typeof value === 'string' ? value.trim() : JSON.stringify(value)]
}

function writeAudit(db, { actor, action, target, payloadHash, at }) {
  try {
    db.prepare(
      'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)',
    ).run('au_' + ulid(), at, actor, action, target, payloadHash, VERSIONS.POLICY_VERSION)
  } catch {
    /* 审计失败不阻断；selfcheck 会暴露 */
  }
}

export function classifyChangeRisk(change) {
  const kind = String(change?.kind ?? '')
  if (kind === 'constitution') return 'high'
  if (kind === 'rule') return 'medium'
  if (kind === 'value' || kind === 'belief') return 'medium'
  if (kind === 'trait') {
    const abs = Math.abs(Number(change?.delta) || 0)
    if (abs <= 2) return 'low'
    if (abs <= 5) return 'medium'
    return 'high'
  }
  return 'high'
}

/** 策略预检（不写库）：返回错误或警告，帮助模型在提案前知道会被拒的原因 */
export function screenGrowthChange(db, change) {
  const v = validateChange(change)
  if (!v.ok) return { ok: false, code: 'VALIDATION_ERROR', reason: v.reason, warnings: [] }
  const n = v.normalized
  const warnings = []
  if (n.kind === 'trait') {
    if (!TRAIT_DIMS.includes(n.dim)) return { ok: false, code: 'VALIDATION_ERROR', reason: `unknown_dim:${n.dim}`, warnings }
    const row = db.prepare('SELECT dim, value, core, evolution_enabled, arc_lo, arc_hi FROM traits WHERE dim = ?').get(n.dim)
    if (!row) return { ok: false, code: 'NOT_FOUND', reason: 'trait_not_initialized', warnings }
    if (row.core === 1) return { ok: false, code: 'POLICY_DENIED', reason: 'trait_is_core', warnings }
    if (row.evolution_enabled !== 1) return { ok: false, code: 'POLICY_DENIED', reason: 'trait_evolution_disabled', warnings }
    const budget = driftBudgetFor(n.dim)
    if (Math.abs(n.delta) > budget.single) return { ok: false, code: 'POLICY_DENIED', reason: `delta_exceeds_single:${budget.single}`, warnings }
    const after = Math.max(0, Math.min(1, (Number(row.value) + n.delta) / 100)) * 100
    if (after < Number(row.arc_lo) || after > Number(row.arc_hi)) return { ok: false, code: 'POLICY_DENIED', reason: 'target_outside_arc', warnings }
    const used = monthlyDrift(db, n.dim, Date.now())
    if (used + Math.abs(n.delta) > budget.monthly) return { ok: false, code: 'POLICY_DENIED', reason: `monthly_budget_exceeded:${budget.monthly}`, warnings }
    if (used + Math.abs(n.delta) > budget.monthly * 0.8) warnings.push('near_monthly_drift_budget')
    return { ok: true, normalized: n, warnings }
  }
  if (n.kind === 'value') {
    const cur = listValues(db, { limit: 100 }).find((x) => x.value === n.value)
    if (cur) warnings.push('value_exists_will_update')
    return { ok: true, normalized: n, warnings }
  }
  if (n.kind === 'belief') {
    const dup = listBeliefs(db, { limit: 50 }).find((b) => b.text === n.text)
    if (dup) return { ok: false, code: 'POLICY_DENIED', reason: 'duplicate_belief', warnings }
    ensureChangeTable(db)
    const pending = db.prepare("SELECT diff_json FROM self_change_proposals WHERE kind = 'belief' AND status IN ('pending','approved')").all()
    if (pending.some((r) => safeParse(r.diff_json, {})?.after?.text === n.text)) {
      return { ok: false, code: 'POLICY_DENIED', reason: 'duplicate_belief', warnings }
    }
    return { ok: true, normalized: n, warnings }
  }
  if (n.kind === 'constitution') {
    const cur = db.prepare('SELECT body FROM constitution ORDER BY version DESC LIMIT 1').get()
    if (cur && cur.body === n.body) return { ok: false, code: 'POLICY_DENIED', reason: 'no_change', warnings }
    warnings.push('constitution_change_is_high_risk')
    return { ok: true, normalized: n, warnings }
  }
  if (n.action === 'revoke') {
    const active = loadRules(db)
    if (!active.some((r) => r.id === n.id)) return { ok: false, code: 'NOT_FOUND', reason: 'rule_not_active', warnings }
    return { ok: true, normalized: n, warnings }
  }
  if (loadRules(db).length >= AGGREGATION.ruleMax) return { ok: false, code: 'POLICY_DENIED', reason: 'rule_limit', warnings }
  return { ok: true, normalized: n, warnings }
}

/**
 * 成长提案：自动分级 + 策略预检 + 高风险双证据门槛，再走 self-change 唯一写路径。
 */
export function proposeGrowth(db, args = {}) {
  ensureChangeTable(db)
  const risk = String(args.risk ?? classifyChangeRisk(args.change))
  if (!['low', 'medium', 'high'].includes(risk)) return { ok: false, code: 'VALIDATION_ERROR', reason: 'invalid_risk' }
  const screened = screenGrowthChange(db, args.change)
  if (!screened.ok) return { ok: false, code: screened.code, reason: screened.reason, warnings: screened.warnings ?? [] }
  const evidence = evidenceList(args.evidence)
  const minEvidence = risk === 'high' ? 2 : 1
  if (evidence.length < minEvidence) {
    return { ok: false, code: 'POLICY_DENIED', reason: `insufficient_evidence:${evidence.length}<${minEvidence}`, warnings: screened.warnings }
  }
  const r = proposeChange(db, {
    ...args,
    change: args.change,
    evidence,
    risk,
    actor: args.actor ?? 'agent',
  })
  if (!r.ok) return r
  return { ...r, risk, warnings: screened.warnings }
}

/** 汇总三类成长候选（提案 / 特质候选 / 学习候选），按时间倒序 */
export function listGrowthCandidates(db, { status = 'pending', limit = 50 } = {}) {
  ensureChangeTable(db)
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const out = []

  for (const c of listChanges(db, { status: status || null, limit: n })) {
    out.push({
      source: 'self_change',
      id: c.id,
      kind: c.kind,
      status: c.status,
      risk: c.risk,
      evidenceCount: c.evidence.length,
      summary: c.reason ?? c.diff?.value ?? c.diff?.text ?? c.diff?.dim ?? c.kind,
      createdAt: c.createdAt,
      canRollback: c.status === 'committed' && Boolean(c.version),
    })
  }

  let traitItems = []
  try { traitItems = listTraitCandidates(db, { status: status || null, limit: n }) } catch { traitItems = [] }
  for (const c of traitItems) {
    out.push({
      source: 'trait_candidate',
      id: c.id,
      kind: 'trait',
      status: c.status,
      risk: classifyChangeRisk({ kind: 'trait', delta: c.delta }),
      evidenceCount: Array.isArray(c.evidence) ? c.evidence.length : 0,
      summary: `${c.dim} ${Number(c.delta) >= 0 ? '+' : ''}${c.delta}：${c.reason ?? ''}`,
      createdAt: c.at ?? null,
      canRollback: false,
    })
  }

  let learnItems = []
  try {
    const exists = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'learn_candidates'").get()
    if (exists) {
      const rows = status
        ? db.prepare('SELECT * FROM learn_candidates WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(String(status), n)
        : db.prepare('SELECT * FROM learn_candidates ORDER BY created_at DESC LIMIT ?').all(n)
      learnItems = rows.map((r) => ({
        source: 'learn_candidate',
        id: r.id,
        kind: `learn_${r.kind ?? 'item'}`,
        status: r.status,
        risk: 'low',
        evidenceCount: 1,
        summary: String(r.topic ?? r.pattern ?? r.example ?? r.id).slice(0, 120),
        confidence: Number(r.confidence ?? 0),
        createdAt: r.created_at ?? null,
        canRollback: false,
      }))
    }
  } catch {
    /* learn 表未建时跳过 */
  }
  out.push(...learnItems)
  out.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
  return out.slice(0, n)
}

function findTraitCandidate(db, id) {
  try {
    return listTraitCandidates(db, { status: null, limit: 100 }).find((x) => x.id === id) ?? null
  } catch {
    return null
  }
}

function findLearnCandidate(db, id) {
  try {
    const exists = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'learn_candidates'").get()
    if (!exists) return null
    return db.prepare('SELECT * FROM learn_candidates WHERE id = ?').get(String(id)) ?? null
  } catch {
    return null
  }
}

/** 解释一个成长项：来源、风险、证据、审批/提交轨迹、能否回滚 */
export function explainGrowth(db, id) {
  ensureChangeTable(db)
  const key = String(id ?? '').trim()
  if (!key) return { ok: false, reason: 'id_required' }

  const item = getChange(db, key)
  if (item) {
    const audit = (() => {
      try {
        return db.prepare('SELECT at, actor, action, payload_hash FROM audit_logs WHERE target = ? ORDER BY at ASC LIMIT 50').all(item.id)
          .map((r) => ({ at: r.at, actor: r.actor, action: r.action, payloadHash: r.payload_hash ?? null }))
      } catch { return [] }
    })()
    const rollbackSupported = item.status === 'committed' && Boolean(item.version) && ['trait', 'value', 'belief', 'constitution', 'rule'].includes(item.diff?.kind)
    const rolledBack = item.version ? getMeta(db, `growth.rolled_back.v${item.version}`, null) === '1' : false
    return {
      ok: true,
      source: 'self_change',
      item,
      risk: item.risk,
      warnings: [],
      nextStep: item.status === 'pending'
        ? '等待人工 approve 后再 commit'
        : item.status === 'approved'
          ? '可 commit'
          : item.status === 'committed'
            ? '已生效，可按需 rollback'
            : '仅保留记录',
      canRollback: rollbackSupported && !rolledBack,
      rollbackBlockedReason: rolledBack ? 'already_rolled_back' : rollbackSupported ? null : 'version_not_committed_or_unsupported',
      audit,
    }
  }

  const tc = findTraitCandidate(db, key)
  if (tc) {
    return {
      ok: true,
      source: 'trait_candidate',
      item: tc,
      risk: classifyChangeRisk({ kind: 'trait', delta: tc.delta }),
      warnings: [],
      nextStep: tc.status === 'pending' ? '等待人工 commit' : '仅保留记录',
      canRollback: false,
      rollbackBlockedReason: 'trait_candidates_are_not_versioned',
      audit: [],
    }
  }

  const lc = findLearnCandidate(db, key)
  if (lc) {
    return {
      ok: true,
      source: 'learn_candidate',
      item: lc,
      risk: 'low',
      warnings: [],
      nextStep: lc.status === 'pending' ? '等待人工审核/采纳' : '仅保留记录',
      canRollback: false,
      rollbackBlockedReason: 'learn_candidate_not_versioned',
      audit: [],
    }
  }
  return { ok: false, reason: 'not_found' }
}

/** 人格版本与提案历史 */
export function growthHistory(db, { limit = 50 } = {}) {
  ensureChangeTable(db)
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const rows = db.prepare('SELECT * FROM persona_versions ORDER BY version DESC LIMIT ?').all(n)
  const all = db.prepare('SELECT version, diff_json FROM persona_versions').all()
  const rolledBy = new Map()
  for (const r of all) {
    const d = safeParse(r.diff_json, {})
    if (d?.kind === 'rollback' && Number.isFinite(Number(d.rollback_of))) rolledBy.set(Number(d.rollback_of), Number(r.version))
  }
  const items = rows.map((r) => {
    const diff = safeParse(r.diff_json, {})
    return {
      version: Number(r.version),
      kind: diff.kind ?? 'unknown',
      rollbackOf: diff.kind === 'rollback' ? Number(diff.rollback_of ?? 0) || null : null,
      summary: diff.kind === 'rollback'
        ? `回滚 v${diff.rollback_of}（${diff.original_kind ?? 'unknown'}）`
        : diff.kind === 'trait'
          ? `${diff.dim}: ${diff.before?.value} → ${diff.after?.value}`
          : diff.kind === 'value'
            ? `${diff.value}: ${diff.before?.weight ?? '新增'} → ${diff.after?.weight}`
            : diff.kind === 'belief'
              ? `新增看法：${diff.after?.text ?? ''}`
              : diff.kind === 'constitution'
                ? `宪法 v${diff.after?.version ?? '?'}`
                : diff.kind === 'rule'
                  ? `${diff.action === 'revoke' ? '撤销' : '新增'}规矩：${diff.after?.text ?? diff.before?.text ?? ''}`
                  : r.diff_json,
      actor: r.actor ?? null,
      createdAt: r.created_at,
      rolledBackBy: rolledBy.get(Number(r.version)) ?? null,
      rollbackSupported: ['trait', 'value', 'belief', 'constitution', 'rule'].includes(diff.kind) && !rolledBy.has(Number(r.version)),
    }
  })
  return { ok: true, items, proposals: listChanges(db, { limit: n }) }
}

function inverseChange(db, diff, { actor, reason, nowMs, at }) {
  if (diff.kind === 'trait') {
    const cur = getTraits(db)[diff.dim]
    if (!cur) return { ok: false, code: 'NOT_FOUND', reason: 'trait_not_found' }
    const after = Number(diff.after?.value)
    const before = Number(diff.before?.value)
    if (!Number.isFinite(before) || !Number.isFinite(after)) return { ok: false, code: 'VALIDATION_ERROR', reason: 'invalid_trait_diff' }
    if (Math.abs(Number(cur.value) - after) > 0.011) return { ok: false, code: 'VERSION_CONFLICT', reason: 'trait_changed_since_version' }
    const delta = before - Number(cur.value)
    if (Math.abs(delta) < 0.001) return { ok: true, result: { kind: 'trait', noop: true, value: Number(cur.value) } }
    const r = driftTrait(db, { dim: diff.dim, delta, reason: `rollback:${reason ?? 'user'}`, evidence: `rollback by ${actor}`, nowMs })
    if (!r.ok) return { ok: false, code: r.code ?? 'POLICY_DENIED', reason: r.reason }
    return { ok: true, result: { kind: 'trait', from: r.from, to: r.to } }
  }
  if (diff.kind === 'value') {
    ensureValueTable(db)
    const cur = db.prepare('SELECT * FROM self_values WHERE value = ? AND active = 1').get(String(diff.value ?? ''))
    if (!cur) return { ok: false, code: 'VERSION_CONFLICT', reason: 'value_not_active' }
    const afterWeight = Number(diff.after?.weight)
    if (Number.isFinite(afterWeight) && Math.abs(Number(cur.weight) - afterWeight) > 0.001) return { ok: false, code: 'VERSION_CONFLICT', reason: 'value_changed_since_version' }
    if (!diff.before) {
      db.prepare('UPDATE self_values SET active = 0, updated_at = ? WHERE id = ?').run(at, cur.id)
      return { ok: true, result: { kind: 'value', deactivated: cur.id } }
    }
    const target = db.prepare('SELECT * FROM self_values WHERE id = ? AND active = 1').get(String(diff.before.id ?? ''))
    if (!target) return { ok: false, code: 'VERSION_CONFLICT', reason: 'value_before_not_found' }
    db.prepare('UPDATE self_values SET weight = ?, updated_at = ? WHERE id = ?').run(Number(diff.before.weight), at, target.id)
    return { ok: true, result: { kind: 'value', restoredId: target.id, weight: Number(diff.before.weight) } }
  }
  if (diff.kind === 'belief') {
    const text = String(diff.after?.text ?? '')
    const cur = listBeliefs(db, { limit: 50 }).find((b) => b.text === text)
    if (!cur) return { ok: false, code: 'VERSION_CONFLICT', reason: 'belief_not_found' }
    const r = deleteBelief(db, { id: cur.id })
    if (!r.ok) return { ok: false, code: 'VERSION_CONFLICT', reason: r.reason }
    return { ok: true, result: { kind: 'belief', deletedId: cur.id } }
  }
  if (diff.kind === 'constitution') {
    if (!diff.before?.body) return { ok: false, code: 'POLICY_DENIED', reason: 'no_previous_constitution' }
    const cur = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get()
    if (!cur) return { ok: false, code: 'VERSION_CONFLICT', reason: 'constitution_missing' }
    if (cur.body !== diff.after?.body) return { ok: false, code: 'VERSION_CONFLICT', reason: 'constitution_changed_since_version' }
    const version = Number(cur.version) + 1
    db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(nowMs), version, diff.before.body, 1, at)
    return { ok: true, result: { kind: 'constitution', version, restoredFrom: diff.before.version } }
  }
  if (diff.kind === 'rule') {
    if (diff.action === 'add') {
      const text = String(diff.after?.text ?? '')
      const active = loadRules(db).find((r) => r.text === text)
      if (!active) return { ok: false, code: 'VERSION_CONFLICT', reason: 'rule_not_active' }
      const id = 'sc_rev_' + ulid(nowMs)
      db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run(
        id, 'revoke:' + active.id, 'revise', JSON.stringify([active.id]), 1, 'active', at,
      )
      return { ok: true, result: { kind: 'rule', revoked: active.id, revision: id } }
    }
    const active = loadRules(db)
    if (active.some((r) => r.text === diff.before?.text)) return { ok: true, result: { kind: 'rule', noop: true } }
    if (active.length >= AGGREGATION.ruleMax) return { ok: false, code: 'POLICY_DENIED', reason: 'rule_limit' }
    const text = String(diff.before?.text ?? '')
    if (!text) return { ok: false, code: 'VALIDATION_ERROR', reason: 'invalid_rule_diff' }
    const id = 'sc_rule_' + ulid(nowMs)
    db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run(
      id, text, 'rule', JSON.stringify(['rollback']), 1, 'active', at,
    )
    return { ok: true, result: { kind: 'rule', ruleId: id } }
  }
  return { ok: false, code: 'POLICY_DENIED', reason: `unsupported_kind:${diff.kind}` }
}

/**
 * 回滚某个已提交的人格版本：先检查当前状态与版本后态一致，再执行逆向变更并记录新版本。
 * 每次原版本只能回滚一次；回滚本身可审计、可追溯。
 */
export function rollbackGrowth(db, { version = null, proposalId = null, actor = 'user', reason = '', nowMs } = {}) {
  ensureChangeTable(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const at = nowIso(now)
  let row = null
  if (version != null) {
    row = db.prepare('SELECT * FROM persona_versions WHERE version = ?').get(Number(version))
  } else if (proposalId) {
    const p = db.prepare('SELECT version FROM self_change_proposals WHERE id = ?').get(String(proposalId))
    if (p?.version != null) row = db.prepare('SELECT * FROM persona_versions WHERE version = ?').get(Number(p.version))
  }
  if (!row) return { ok: false, code: 'NOT_FOUND', reason: 'version_not_found' }
  if (getMeta(db, `growth.rolled_back.v${row.version}`, null) === '1') {
    return { ok: false, code: 'POLICY_DENIED', reason: 'already_rolled_back' }
  }
  const diff = safeParse(row.diff_json, {})
  if (diff.kind === 'rollback') return { ok: false, code: 'POLICY_DENIED', reason: 'cannot_rollback_rollback' }
  const actorName = String(actor ?? 'user').slice(0, 40)
  const why = String(reason ?? '').slice(0, 200) || 'user_rollback'
  const inv = inverseChange(db, diff, { actor: actorName, reason: why, nowMs: now, at })
  if (!inv.ok) return inv

  const nextVersion = Number(db.prepare('SELECT MAX(version) AS v FROM persona_versions').get()?.v ?? 0) + 1
  const rollbackDiff = {
    kind: 'rollback',
    rollback_of: Number(row.version),
    original_kind: diff.kind,
    restored: inv.result,
    reason: why,
  }
  try {
    withTx(db, () => {
      db.prepare('INSERT INTO persona_versions(id, version, diff_json, evidence, actor, created_at) VALUES(?,?,?,?,?,?)').run(
        'pv_' + ulid(now), nextVersion, JSON.stringify(rollbackDiff), JSON.stringify([`rollback_of:v${row.version}`]), actorName, at,
      )
      setMeta(db, 'self_change_version', String(nextVersion))
      setMeta(db, `growth.rolled_back.v${row.version}`, '1')
    })
  } catch (error) {
    return { ok: false, code: 'DATABASE_BUSY', reason: `rollback_record_failed:${error.message}` }
  }
  writeAudit(db, {
    actor: actorName,
    action: 'self_change_rolled_back',
    target: `pv_${row.version}`,
    payloadHash: canonicalHash({ version: Number(row.version), nextVersion, diff }),
    at,
  })
  return { ok: true, rolledBackVersion: Number(row.version), version: nextVersion, kind: diff.kind, result: inv.result, reason: why }
}

const POLICY_KEY = GROWTH_POLICY_KEY
const REVIEW_KEY = 'growth.last_review'

export { GROWTH_POLICY_DEFAULTS, getGrowthPolicy }

export function setGrowthPolicy(db, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, reason: 'invalid_policy' }
  const ignored = new Set(['actor', 'op', 'cardId'])
  const allowed = new Set(['autoLowRisk', 'autoMediumRisk', 'autoLearn', 'autoMicroDrift', 'autoLearnMinConfidence', 'maxAutoPerRun'])
  for (const k of Object.keys(patch)) {
    if (!ignored.has(k) && !allowed.has(k)) return { ok: false, reason: `unknown_key:${k}` }
  }
  const next = getGrowthPolicy(db)
  for (const k of ['autoLowRisk', 'autoMediumRisk', 'autoLearn', 'autoMicroDrift']) {
    if (patch[k] !== undefined) {
      if (typeof patch[k] !== 'boolean') return { ok: false, reason: `invalid_${k}` }
      next[k] = patch[k]
    }
  }
  if (patch.autoLearnMinConfidence !== undefined) {
    const n = Number(patch.autoLearnMinConfidence)
    if (!Number.isFinite(n) || n < 0 || n > 1) return { ok: false, reason: 'invalid_autoLearnMinConfidence' }
    next.autoLearnMinConfidence = n
  }
  if (patch.maxAutoPerRun !== undefined) {
    const n = Number(patch.maxAutoPerRun)
    if (!Number.isFinite(n) || n < 1 || n > 50) return { ok: false, reason: 'invalid_maxAutoPerRun' }
    next.maxAutoPerRun = Math.round(n)
  }
  setMeta(db, POLICY_KEY, JSON.stringify(next))
  try {
    writeAudit(db, {
      actor: String(patch.actor ?? 'user').slice(0, 40),
      action: 'growth_policy_set',
      target: 'growth.policy.v1',
      payloadHash: canonicalHash(next),
      at: nowIso(Date.now()),
    })
  } catch { /* ignore */ }
  return { ok: true, policy: next }
}

function countPendingForGrowth(db) {
  const out = { selfChangePending: 0, traitPending: 0, learnPending: 0 }
  try { out.selfChangePending = listChanges(db, { status: 'pending', limit: 100 }).length } catch { /* ignore */ }
  try { out.traitPending = listTraitCandidates(db, { status: 'pending', limit: 100 }).length } catch { /* ignore */ }
  try {
    const exists = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'learn_candidates'").get()
    if (exists) out.learnPending = Number(db.prepare("SELECT COUNT(*) AS c FROM learn_candidates WHERE status = 'pending'").get()?.c ?? 0)
  } catch { /* ignore */ }
  return out
}

/**
 * 成长复盘（可周期运行）：
 * 1) 把特质候选转为统一的 self-change 提案（幂等键绑定候选 id）；
 * 2) 按显式开启的策略自动提交低/中风险提案（高风险永不自动）；
 * 3) 显式开启 autoLearn 后，按置信度门限自动采纳学习候选；
 * 4) 记录本次复盘摘要，未自动处理的项留给人工审批。
 */
export function reviewGrowth(db, { actor = 'system', nowMs, policy = null, limit = 20 } = {}) {
  ensureChangeTable(db)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const at = nowIso(now)
  const pol = policy && typeof policy === 'object' ? { ...getGrowthPolicy(db), ...policy } : getGrowthPolicy(db)
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  const results = []
  let generatedTrait = 0
  let autoSelfChanges = 0
  let autoLearn = 0

  const traitPending = (() => { try { return listTraitCandidates(db, { status: 'pending', limit: cap }) } catch { return [] } })()
  for (const c of traitPending) {
    const p = proposeGrowth(db, {
      change: { kind: 'trait', dim: c.dim, delta: c.delta, reason: c.reason },
      evidence: c.evidence,
      risk: classifyChangeRisk({ kind: 'trait', delta: c.delta }),
      reason: c.reason,
      idempotencyKey: `growth:trait:${c.id}`,
      actor,
      nowMs: now,
    })
    if (p.ok) {
      updateTraitCandidate(db, { id: c.id, status: 'linked', proposalId: p.item.id, nowMs: now })
      if (!p.duplicate) generatedTrait += 1
      results.push({ kind: 'trait_candidate', id: c.id, action: p.duplicate ? 'linked_existing' : 'proposed', proposalId: p.item.id, risk: p.risk })
    } else {
      results.push({ kind: 'trait_candidate', id: c.id, action: 'proposal_failed', reason: p.reason ?? p.code ?? 'unknown' })
    }
  }

  const pending = listChanges(db, { status: 'pending', limit: cap })
  for (const item of pending) {
    if (autoSelfChanges >= pol.maxAutoPerRun) {
      results.push({ kind: 'self_change', id: item.id, action: 'deferred_limit', risk: item.risk })
      continue
    }
    const allowed = (item.risk === 'low' && pol.autoLowRisk === true) || (item.risk === 'medium' && pol.autoMediumRisk === true)
    if (!allowed) {
      results.push({ kind: 'self_change', id: item.id, action: 'await_approval', risk: item.risk })
      continue
    }
    const screened = screenGrowthChange(db, item.change)
    if (!screened.ok) {
      results.push({ kind: 'self_change', id: item.id, action: 'blocked', risk: item.risk, reason: screened.reason })
      continue
    }
    const ap = approveChange(db, { id: item.id, approver: actor, note: 'auto_growth_policy', nowMs: now })
    if (!ap.ok) {
      results.push({ kind: 'self_change', id: item.id, action: 'approve_failed', risk: item.risk, reason: ap.reason })
      continue
    }
    const cm = commitChange(db, { id: item.id, nowMs: now })
    if (cm.ok) {
      autoSelfChanges += 1
      results.push({ kind: 'self_change', id: item.id, action: 'auto_committed', risk: item.risk, version: cm.item.version })
    } else {
      results.push({ kind: 'self_change', id: item.id, action: 'commit_failed', risk: item.risk, reason: cm.reason })
    }
  }

  if (pol.autoLearn === true) {
    let learnRows = []
    try {
      const exists = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'learn_candidates'").get()
      if (exists) learnRows = db.prepare("SELECT id, kind, topic, pattern, confidence FROM learn_candidates WHERE status = 'pending' ORDER BY created_at ASC LIMIT ?").all(cap)
    } catch { learnRows = [] }
    for (const r of learnRows) {
      if (autoLearn >= pol.maxAutoPerRun) {
        results.push({ kind: 'learn_candidate', id: r.id, action: 'deferred_limit' })
        continue
      }
      const current = db.prepare('SELECT status FROM learn_candidates WHERE id = ?').get(r.id)
      if (!current || current.status !== 'pending') {
        results.push({ kind: 'learn_candidate', id: r.id, action: 'skipped', reason: 'not_pending' })
        continue
      }
      if (Number(r.confidence ?? 0) < pol.autoLearnMinConfidence) {
        results.push({ kind: 'learn_candidate', id: r.id, action: 'below_confidence', confidence: Number(r.confidence ?? 0) })
        continue
      }
      const reviewed = reviewCandidate(db, { id: r.id, action: 'approve', note: 'auto_growth_policy', actor, nowMs: now })
      if (reviewed.ok) {
        autoLearn += 1
        results.push({ kind: 'learn_candidate', id: r.id, action: 'auto_approved', confidence: Number(r.confidence ?? 0) })
      } else {
        results.push({ kind: 'learn_candidate', id: r.id, action: 'approve_failed', reason: reviewed.reason ?? 'unknown' })
      }
    }
  }

  const summary = {
    ok: true,
    at,
    actor: String(actor).slice(0, 40),
    policy: pol,
    generated: { traitProposals: generatedTrait },
    auto: { selfChanges: autoSelfChanges, learn: autoLearn },
    remaining: countPendingForGrowth(db),
    results: results.slice(0, 100),
  }
  try { setMeta(db, REVIEW_KEY, JSON.stringify({ ...summary, results: summary.results.slice(0, 20) })) } catch { /* ignore */ }
  return summary
}

export function lastGrowthReview(db) {
  try { return JSON.parse(getMeta(db, REVIEW_KEY, 'null') ?? 'null') } catch { return null }
}

export const __internals = { inverseChange, evidenceList }
