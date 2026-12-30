/**
 * 自我变更提案与审批（self.propose / self.commit）。
 *
 * 设计依据：v4.0 附录 A（self.propose(change) / self.commit(candidateId)）、
 * §5.4（模型不能自证成长）、§6.4（漂移预算）、§13.3（propose/commit 需要幂等键）。
 *
 * 约束：
 * - 任何自我变更必须先落提案（diff + 证据 + 风险），人工审批后才能提交。
 * - 未审批 commit 一律 APPROVAL_REQUIRED；同幂等键不同内容 VERSION_CONFLICT。
 * - 提交成功记入 persona_versions（版本递增）与 audit_logs；失败不改原状态。
 */

import { getMeta, setMeta, withTx } from '../db/db.js'
import { canonicalHash } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { AGGREGATION, BUDGET, VERSIONS } from '../constants.js'
import { driftTrait, getTraits, TRAIT_DIMS } from './traits.js'
import { addBelief, listBeliefs } from './beliefs.js'
import { addValue, listValues } from '../self/values.js'
import { loadRules } from './claims.js'

export const CHANGE_KINDS = Object.freeze(['trait', 'value', 'belief', 'constitution', 'rule'])
export const CHANGE_RISKS = Object.freeze(['low', 'medium', 'high'])

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

export function ensureChangeTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS self_change_proposals (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    change_json TEXT NOT NULL,
    diff_json TEXT NOT NULL,
    evidence_refs_json TEXT NOT NULL,
    risk TEXT NOT NULL,
    status TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    approved_by TEXT,
    reason TEXT,
    request_hash TEXT NOT NULL,
    idempotency_key TEXT,
    version INTEGER,
    result_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    decided_at TEXT,
    committed_at TEXT
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS idx_self_change_status ON self_change_proposals(status)')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_self_change_idem ON self_change_proposals(idempotency_key) WHERE idempotency_key IS NOT NULL')
}

function safeParse(v, fallback) {
  try {
    const p = JSON.parse(v)
    return p == null ? fallback : p
  } catch {
    return fallback
  }
}

function rowToItem(r) {
  if (!r) return null
  return {
    id: r.id,
    kind: r.kind,
    change: safeParse(r.change_json, {}),
    diff: safeParse(r.diff_json, {}),
    evidence: safeParse(r.evidence_refs_json, []),
    risk: r.risk,
    status: r.status,
    requestedBy: r.requested_by,
    approvedBy: r.approved_by ?? null,
    reason: r.reason ?? null,
    version: r.version ?? null,
    result: safeParse(r.result_json, null),
    error: r.error ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    decidedAt: r.decided_at ?? null,
    committedAt: r.committed_at ?? null,
  }
}

function writeAudit(db, { actor, action, target, payloadHash, at }) {
  try {
    db.prepare(
      'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)',
    ).run(ulid(), at, actor, action, target, payloadHash, VERSIONS.POLICY_VERSION)
  } catch {
    /* 审计失败不阻断主流程，但不能静默成功：由 selfcheck 暴露 */
  }
}

function normalizeEvidence(top, inner) {
  const list = []
  for (const raw of [...(Array.isArray(top) ? top : top ? [top] : []), ...(Array.isArray(inner) ? inner : inner ? [inner] : [])]) {
    if (raw == null) continue
    const s = typeof raw === 'string' ? raw.trim() : JSON.stringify(raw)
    if (s) list.push(s.slice(0, 200))
  }
  return [...new Set(list)].slice(0, 20)
}

/** 校验并规范化变更体 */
export function validateChange(change) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) return { ok: false, reason: 'change_required' }
  const kind = String(change.kind ?? '')
  if (!CHANGE_KINDS.includes(kind)) return { ok: false, reason: `unknown_kind:${kind || '(missing)'}` }
  if (kind === 'trait') {
    const dim = String(change.dim ?? '')
    if (!TRAIT_DIMS.includes(dim)) return { ok: false, reason: `unknown_dim:${dim || '(missing)'}` }
    const delta = Number(change.delta)
    if (!Number.isFinite(delta) || delta === 0) return { ok: false, reason: 'invalid_delta' }
    return { ok: true, normalized: { kind, dim, delta, reason: change.reason ? String(change.reason).slice(0, 200) : undefined } }
  }
  if (kind === 'value') {
    const value = String(change.value ?? '').trim().slice(0, 80)
    if (!value) return { ok: false, reason: 'value_required' }
    const weight = change.weight === undefined ? 0.5 : Number(change.weight)
    if (!Number.isFinite(weight) || weight < 0 || weight > 1) return { ok: false, reason: 'invalid_weight' }
    return { ok: true, normalized: { kind, value, weight } }
  }
  if (kind === 'belief') {
    const text = String(change.text ?? '').trim().slice(0, 120)
    if (!text) return { ok: false, reason: 'belief_required' }
    const confidence = change.confidence === undefined ? 0.6 : Number(change.confidence)
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { ok: false, reason: 'invalid_confidence' }
    return { ok: true, normalized: { kind, text, confidence } }
  }
  if (kind === 'constitution') {
    const body = String(change.body ?? '').trim()
    if (!body) return { ok: false, reason: 'body_required' }
    if (body.length > BUDGET.constitution) return { ok: false, reason: `body_too_long:${body.length}>${BUDGET.constitution}` }
    return { ok: true, normalized: { kind, body } }
  }
  // rule
  const action = String(change.action ?? 'add')
  if (!['add', 'revoke'].includes(action)) return { ok: false, reason: `unknown_action:${action}` }
  if (action === 'revoke') {
    const id = String(change.id ?? '').trim()
    if (!id) return { ok: false, reason: 'rule_id_required' }
    return { ok: true, normalized: { kind, action, id } }
  }
  const text = String(change.text ?? '').trim().slice(0, 200)
  if (!text) return { ok: false, reason: 'rule_text_required' }
  return { ok: true, normalized: { kind, action: 'add', text, scope: change.scope ? String(change.scope).slice(0, 80) : null } }
}

function buildDiff(db, change, nowMs) {
  if (change.kind === 'trait') {
    const traits = getTraits(db)
    const cur = traits[change.dim]
    if (!cur) return { ok: false, reason: 'unknown_dim' }
    const before = Number(cur.value)
    const after = Math.max(0, Math.min(1, (before + Number(change.delta)) / 100)) * 100
    return { ok: true, diff: { kind: 'trait', dim: change.dim, before: { value: before }, after: { value: Number(after.toFixed(2)) }, delta: Number(change.delta) } }
  }
  if (change.kind === 'value') {
    const cur = listValues(db, { limit: 100 }).find((x) => x.value === change.value) ?? null
    return { ok: true, diff: { kind: 'value', value: change.value, before: cur ? { weight: Number(cur.weight), id: cur.id } : null, after: { weight: change.weight } } }
  }
  if (change.kind === 'belief') {
    const cur = listBeliefs(db, { limit: 50 }).find((b) => b.text === change.text) ?? null
    if (cur) return { ok: false, reason: 'duplicate_belief' }
    return { ok: true, diff: { kind: 'belief', before: null, after: { text: change.text, confidence: change.confidence } } }
  }
  if (change.kind === 'constitution') {
    const cur = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get() ?? null
    if (cur && cur.body === change.body) return { ok: false, reason: 'no_change' }
    const nextVersion = Number(cur?.version ?? 0) + 1
    return { ok: true, diff: { kind: 'constitution', before: cur ? { version: Number(cur.version), body: cur.body } : null, after: { version: nextVersion, body: change.body } } }
  }
  // rule
  if (change.action === 'revoke') {
    const row = db.prepare("SELECT id, claim, status FROM self_claims WHERE id = ? AND kind = 'rule'").get(change.id)
    if (!row) return { ok: false, reason: 'rule_not_found' }
    const active = loadRules(db)
    if (!active.some((r) => r.id === row.id)) return { ok: false, reason: 'rule_not_active' }
    return { ok: true, diff: { kind: 'rule', action: 'revoke', before: { id: row.id, text: row.claim }, after: null } }
  }
  const active = loadRules(db)
  if (active.length >= AGGREGATION.ruleMax) return { ok: false, reason: 'rule_limit' }
  return { ok: true, diff: { kind: 'rule', action: 'add', before: null, after: { text: change.text, scope: change.scope } } }
}

/**
 * 提出一次自我变更（幂等）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{change:object, evidence?:any, risk?:string, reason?:string, idempotencyKey?:string, actor?:string, nowMs?:number}} args
 */
export function proposeChange(db, args = {}) {
  ensureChangeTable(db)
  const v = validateChange(args.change)
  if (!v.ok) return { ok: false, code: 'VALIDATION_ERROR', reason: v.reason }
  const evidence = normalizeEvidence(args.evidence, args.change?.evidence)
  if (evidence.length === 0) return { ok: false, code: 'POLICY_DENIED', reason: 'evidence_required' }
  const risk = String(args.risk ?? 'medium')
  if (!CHANGE_RISKS.includes(risk)) return { ok: false, code: 'VALIDATION_ERROR', reason: 'invalid_risk' }
  const now = args.nowMs ?? Date.now()
  const at = nowIso(now)
  const actor = String(args.actor ?? 'agent').slice(0, 40)
  const requestHash = canonicalHash({ kind: v.normalized.kind, change: v.normalized, evidence })
  const key = args.idempotencyKey == null ? null : String(args.idempotencyKey).slice(0, 200)

  if (key) {
    const existing = db.prepare('SELECT * FROM self_change_proposals WHERE idempotency_key = ?').get(key)
    if (existing) {
      if (existing.request_hash !== requestHash) return { ok: false, code: 'VERSION_CONFLICT', reason: 'idempotency_key_reused' }
      return { ok: true, duplicate: true, item: rowToItem(existing) }
    }
  } else {
    const existing = db.prepare("SELECT * FROM self_change_proposals WHERE request_hash = ? AND status IN ('pending','approved')").get(requestHash)
    if (existing) return { ok: true, duplicate: true, item: rowToItem(existing) }
  }

  const diffed = buildDiff(db, v.normalized, now)
  if (!diffed.ok) return { ok: false, code: diffed.reason === 'rule_not_found' ? 'NOT_FOUND' : 'POLICY_DENIED', reason: diffed.reason }

  const id = 'sc_' + ulid(now)
  db.prepare(
    `INSERT INTO self_change_proposals(
      id, kind, change_json, diff_json, evidence_refs_json, risk, status, requested_by, reason,
      request_hash, idempotency_key, created_at, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    v.normalized.kind,
    JSON.stringify(v.normalized),
    JSON.stringify(diffed.diff),
    JSON.stringify(evidence),
    risk,
    'pending',
    actor,
    args.reason ? String(args.reason).slice(0, 200) : v.normalized.reason ?? null,
    requestHash,
    key,
    at,
    at,
  )
  writeAudit(db, { actor, action: 'self_change_proposed', target: id, payloadHash: requestHash, at })
  return { ok: true, item: rowToItem(db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(id)) }
}

export function getChange(db, id) {
  ensureChangeTable(db)
  return rowToItem(db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(String(id ?? '')))
}

export function listChanges(db, { status = null, limit = 20 } = {}) {
  ensureChangeTable(db)
  const n = Math.max(1, Math.min(100, Number(limit) || 20))
  const rows = status
    ? db.prepare('SELECT * FROM self_change_proposals WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(String(status), n)
    : db.prepare('SELECT * FROM self_change_proposals ORDER BY created_at DESC LIMIT ?').all(n)
  return rows.map(rowToItem)
}

export function approveChange(db, { id, approver = 'user', note, nowMs } = {}) {
  ensureChangeTable(db)
  const row = db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, code: 'NOT_FOUND', reason: 'proposal_not_found' }
  if (row.status !== 'pending') return { ok: false, code: 'POLICY_DENIED', reason: `cannot_approve_${row.status}` }
  const at = nowIso(nowMs)
  db.prepare("UPDATE self_change_proposals SET status = 'approved', approved_by = ?, decided_at = ?, updated_at = ?, reason = COALESCE(?, reason) WHERE id = ?").run(
    String(approver).slice(0, 40),
    at,
    at,
    note ? String(note).slice(0, 200) : null,
    row.id,
  )
  writeAudit(db, { actor: String(approver), action: 'self_change_approved', target: row.id, payloadHash: row.request_hash, at })
  return { ok: true, item: getChange(db, row.id) }
}

export function rejectChange(db, { id, approver = 'user', reason, nowMs } = {}) {
  ensureChangeTable(db)
  const row = db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(String(id ?? ''))
  if (!row) return { ok: false, code: 'NOT_FOUND', reason: 'proposal_not_found' }
  if (!['pending', 'approved'].includes(row.status)) return { ok: false, code: 'POLICY_DENIED', reason: `cannot_reject_${row.status}` }
  const at = nowIso(nowMs)
  db.prepare("UPDATE self_change_proposals SET status = 'rejected', approved_by = ?, decided_at = ?, updated_at = ?, reason = COALESCE(?, reason) WHERE id = ?").run(
    String(approver).slice(0, 40),
    at,
    at,
    reason ? String(reason).slice(0, 200) : null,
    row.id,
  )
  writeAudit(db, { actor: String(approver), action: 'self_change_rejected', target: row.id, payloadHash: row.request_hash, at })
  return { ok: true, item: getChange(db, row.id) }
}

function nextPersonaVersion(db) {
  const row = db.prepare('SELECT MAX(version) AS v FROM persona_versions').get()
  return Number(row?.v ?? 0) + 1
}

function applyChange(db, change, row, evidence, nowMs) {
  if (change.kind === 'trait') {
    const r = driftTrait(db, {
      dim: change.dim,
      delta: change.delta,
      reason: row.reason ?? change.reason ?? 'self-change',
      evidence: evidence.join('; '),
      nowMs,
    })
    if (!r.ok) return { ok: false, code: r.code ?? 'POLICY_DENIED', reason: r.reason }
    return { ok: true, result: { from: r.from, to: r.to } }
  }
  if (change.kind === 'value') {
    const r = addValue(db, { value: change.value, weight: change.weight, evidenceRefs: evidence, nowMs })
    if (!r.ok) return { ok: false, code: 'POLICY_DENIED', reason: r.reason }
    return { ok: true, result: { id: r.id, updated: Boolean(r.updated) } }
  }
  if (change.kind === 'belief') {
    const dup = listBeliefs(db, { limit: 50 }).find((b) => b.text === change.text)
    if (dup) return { ok: false, code: 'POLICY_DENIED', reason: 'duplicate_belief' }
    const r = addBelief(db, { text: change.text, confidence: change.confidence, evidence: evidence.join('; '), nowMs })
    if (!r.ok) return { ok: false, code: 'POLICY_DENIED', reason: r.reason }
    return { ok: true, result: { id: r.id } }
  }
  if (change.kind === 'constitution') {
    const cur = db.prepare('SELECT body, version FROM constitution ORDER BY version DESC LIMIT 1').get()
    if (cur && cur.body === change.body) return { ok: false, code: 'POLICY_DENIED', reason: 'no_change' }
    const version = Number(cur?.version ?? 0) + 1
    db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run(ulid(nowMs), version, change.body, 1, nowIso(nowMs))
    return { ok: true, result: { version } }
  }
  if (change.action === 'revoke') {
    const rowRule = db.prepare("SELECT id FROM self_claims WHERE id = ? AND kind = 'rule'").get(change.id)
    if (!rowRule) return { ok: false, code: 'NOT_FOUND', reason: 'rule_not_found' }
    const id = 'sc_rev_' + ulid(nowMs)
    db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run(
      id,
      'revoke:' + change.id,
      'revise',
      JSON.stringify([change.id]),
      1,
      'active',
      nowIso(nowMs),
    )
    return { ok: true, result: { revoked: change.id, revision: id } }
  }
  const active = loadRules(db)
  if (active.length >= AGGREGATION.ruleMax) return { ok: false, code: 'POLICY_DENIED', reason: 'rule_limit' }
  const id = 'sc_rule_' + ulid(nowMs)
  db.prepare("INSERT INTO self_claims(id, claim, kind, evidence_refs, evidence_count, status, created_at) VALUES(?,?,?,?,?,?,?)").run(
    id,
    change.text,
    'rule',
    JSON.stringify(evidence),
    evidence.length,
    'active',
    nowIso(nowMs),
  )
  return { ok: true, result: { ruleId: id, scope: change.scope ?? null } }
}

/**
 * 提交已审批的提案（幂等；未审批返回 APPROVAL_REQUIRED）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{id:string, nowMs?:number}} args
 */
export function commitChange(db, args = {}) {
  ensureChangeTable(db)
  const row = db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(String(args.id ?? ''))
  if (!row) return { ok: false, code: 'NOT_FOUND', reason: 'proposal_not_found' }
  if (row.status === 'committed') return { ok: true, duplicate: true, item: rowToItem(row) }
  if (row.status === 'pending') return { ok: false, code: 'APPROVAL_REQUIRED', reason: 'approval_required' }
  if (row.status !== 'approved') return { ok: false, code: 'POLICY_DENIED', reason: `cannot_commit_${row.status}` }

  const now = args.nowMs ?? Date.now()
  const at = nowIso(now)
  const change = safeParse(row.change_json, {})
  const evidence = safeParse(row.evidence_refs_json, [])
  const applied = applyChange(db, change, row, evidence, now)
  if (!applied.ok) {
    try {
      db.prepare("UPDATE self_change_proposals SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(String(applied.reason ?? 'apply_failed').slice(0, 200), at, row.id)
      writeAudit(db, { actor: row.approved_by ?? 'user', action: 'self_change_failed', target: row.id, payloadHash: row.request_hash, at })
    } catch {
      /* ignore */
    }
    return { ok: false, code: applied.code, reason: applied.reason }
  }

  const version = nextPersonaVersion(db)
  try {
    db.exec('BEGIN IMMEDIATE')
    db.prepare('INSERT INTO persona_versions(id, version, diff_json, evidence, actor, created_at) VALUES(?,?,?,?,?,?)').run(
      'pv_' + ulid(now),
      version,
      row.diff_json,
      JSON.stringify(evidence),
      row.approved_by ?? 'user',
      at,
    )
    db.prepare("UPDATE self_change_proposals SET status = 'committed', version = ?, result_json = ?, committed_at = ?, updated_at = ? WHERE id = ?").run(
      version,
      JSON.stringify(applied.result ?? null),
      at,
      at,
      row.id,
    )
    db.prepare('UPDATE meta SET v = ? WHERE k = ?').run(String(version), 'self_change_version')
    // meta 不存在时补写（幂等）
    if (!db.prepare('SELECT 1 FROM meta WHERE k = ?').get('self_change_version')) {
      db.prepare('INSERT INTO meta(k, v) VALUES(?, ?)').run('self_change_version', String(version))
    }
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore */ }
    return { ok: false, code: 'DATABASE_BUSY', reason: `commit_record_failed:${error.message}` }
  }
  writeAudit(db, { actor: row.approved_by ?? 'user', action: 'self_change_committed', target: row.id, payloadHash: row.request_hash, at })
  return { ok: true, item: rowToItem(db.prepare('SELECT * FROM self_change_proposals WHERE id = ?').get(row.id)) }
}

export function selfChangeVersion(db) {
  const v = Number(getMeta(db, 'self_change_version', '0') ?? 0)
  return Number.isFinite(v) ? v : 0
}

/**
 * 记录一次非提案式的自动微漂移到 persona_versions，使自动漂移也能被
 * growthHistory / rollbackGrowth 统一解释与回滚。
 */
export function recordTraitVersion(db, { dim, from, to, reason = '', evidence = [], actor = 'auto', source = 'trait_drift', nowMs } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const at = nowIso(now)
  const diff = {
    kind: 'trait',
    dim: String(dim),
    before: { value: Number(from) },
    after: { value: Number(to) },
    delta: Number(to) - Number(from),
    source: String(source).slice(0, 60),
  }
  try {
    let version = null
    withTx(db, () => {
      version = nextPersonaVersion(db)
      db.prepare('INSERT INTO persona_versions(id, version, diff_json, evidence, actor, created_at) VALUES(?,?,?,?,?,?)').run(
        'pv_' + ulid(now),
        version,
        JSON.stringify(diff),
        JSON.stringify(Array.isArray(evidence) ? evidence : evidence ? [evidence] : []),
        String(actor ?? 'auto').slice(0, 40),
        at,
      )
      setMeta(db, 'self_change_version', String(version))
    })
    writeAudit(db, {
      actor: String(actor ?? 'auto').slice(0, 40),
      action: 'trait_version_recorded',
      target: `trait:${diff.dim}`,
      payloadHash: canonicalHash({ dim: diff.dim, from: diff.before.value, to: diff.after.value, source: diff.source, reason: String(reason).slice(0, 200) }),
      at,
    })
    return { ok: true, version, diff }
  } catch (error) {
    return { ok: false, reason: error?.message ?? String(error) }
  }
}

export { setMeta as __setMeta }
