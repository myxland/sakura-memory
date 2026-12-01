/**
 * G1（检索前置）与 G2（外发前置）决策。
 *
 * 设计依据：v4.0 §12.1（四道闸）、§4.2（故障分级：权限/隐私判定不可用时**默认拒绝**）、
 * §12.1 外发四态（allow/redact/confirm/deny）、§10.6（审批绑定：memory_ids + payload_hash +
 * provider/model + purpose + action_hash + expires_at，任一项变化即失效）、
 * §12.6（脱敏后再检，重检不过降 deny）。
 *
 * 约束：纯函数；不读库；对输入逐条决策，**不得合并成一个宽松策略**。
 */

import { PRIVACY } from '../constants.js'
import { scrubForIndex } from '../sem/store.js'
import { canonicalHash } from '../util/hash.js'

/**
 * G1：这条记忆能否进入候选集（召回打分之前）。
 * @param {{owner_id:string, scope_type:string, scope_id?:string, lifecycle:string,
 *          review:string, epistemic_axis:string, valid_from?:string, valid_until?:string,
 *          revoked?:boolean}} row
 * @param {{owner?:string, scope?:{type:string,id?:string}, nowMs?:number, includeArchived?:boolean}} ctx
 * @returns {{allowed:boolean, reason:string}}
 */
export function g1(row, ctx = {}) {
  const nowMs = ctx.nowMs ?? Date.now()
  const owner = ctx.owner ?? 'owner'
  if (!row) return { allowed: false, reason: 'permission_denied:missing' }
  if (row.revoked) return { allowed: false, reason: 'permission_denied:revoked' }
  if (row.owner_id !== owner) return { allowed: false, reason: 'permission_denied:owner' }
  if (ctx.scope && row.scope_type !== ctx.scope.type) return { allowed: false, reason: 'permission_denied:scope' }
  if (ctx.scope && ctx.scope.id && row.scope_id && row.scope_id !== ctx.scope.id) {
    return { allowed: false, reason: 'permission_denied:scope_id' }
  }
  if (row.review === 'quarantined' || row.review === 'rejected') return { allowed: false, reason: 'permission_denied:review' }
  if (row.epistemic_axis === 'retracted') return { allowed: false, reason: 'permission_denied:retracted' }
  if (row.lifecycle === 'deleted' || row.lifecycle === 'withdrawn') return { allowed: false, reason: 'permission_denied:lifecycle' }
  if (row.lifecycle === 'archived' && !ctx.includeArchived) return { allowed: false, reason: 'permission_denied:archived' }
  if (row.valid_from && Date.parse(row.valid_from) > nowMs) return { allowed: false, reason: 'expired:not-yet' }
  if (row.valid_until && Date.parse(row.valid_until) <= nowMs) return { allowed: false, reason: 'expired:past' }
  return { allowed: true, reason: 'ok' }
}

/** 由 sensitivity 派生默认 cloud_policy（§10.1） */
export function derivedPolicy(sensitivity) {
  return PRIVACY.policyBySensitivity[sensitivity] ?? 'deny'
}

/**
 * G2：单条记忆能否外发。
 * @param {{sensitivity:string, cloud_policy?:string, id?:string}} row
 * @param {{approval?:object|null, provider?:string, model?:string, purpose?:string, nowMs?:number,
 *          policyAvailable?:boolean}} ctx
 * @returns {{decision:'allow'|'redact'|'confirm'|'deny', reason:string, needsApproval?:object}}
 */
export function g2(row, ctx = {}) {
  if (ctx.policyAvailable === false) {
    // §4.2：判定不可用 → 默认不外发
    return { decision: 'deny', reason: 'policy_unavailable' }
  }
  const policy = row.cloud_policy || derivedPolicy(row.sensitivity)
  if (policy === 'allow') return { decision: 'allow', reason: 'policy_allow' }
  if (policy === 'deny') return { decision: 'deny', reason: 'policy_deny' }
  if (policy === 'redact') {
    return { decision: 'redact', reason: 'policy_redact' }
  }
  // confirm：必须绑定审批，未批准前不得进入任何外发载荷
  const approval = ctx.approval
  if (!approval) {
    return {
      decision: 'deny',
      reason: 'approval_absent',
      needsApproval: {
        binding: buildBinding({ row, provider: ctx.provider, model: ctx.model, purpose: ctx.purpose }),
      },
    }
  }
  const check = checkApproval(approval, buildBinding({ row, provider: ctx.provider, model: ctx.model, purpose: ctx.purpose }), ctx.nowMs)
  if (!check.ok) return { decision: 'deny', reason: `approval_${check.reason}` }
  return { decision: 'allow', reason: 'approval_ok' }
}

/** 审批绑定（§10.6：任一项变化即失效） */
export function buildBinding({ row, provider, model, purpose, payload }) {
  const ids = Array.isArray(row) ? row.map((r) => r.id) : [row?.id].filter(Boolean)
  const payloadHash = canonicalHash(payload ?? { ids })
  return {
    memory_ids: [...ids].sort(),
    payload_hash: payloadHash,
    provider: provider ?? null,
    model: model ?? null,
    purpose: purpose ?? null,
    action_hash: canonicalHash({ ids: [...ids].sort(), payloadHash, provider, model, purpose }),
  }
}

/**
 * 校验审批。
 * @returns {{ok:boolean, reason:string}}
 */
export function checkApproval(approval, binding, nowMs = Date.now()) {
  if (!approval) return { ok: false, reason: 'absent' }
  if (approval.status !== 'approved') return { ok: false, reason: 'status' }
  if (approval.expires_at && Date.parse(approval.expires_at) <= nowMs) return { ok: false, reason: 'expired' }
  if (approval.action_hash && approval.action_hash !== binding.action_hash) return { ok: false, reason: 'binding_mismatch' }
  if (approval.payload_hash && approval.payload_hash !== binding.payload_hash) return { ok: false, reason: 'payload_mismatch' }
  if (Array.isArray(approval.memory_ids)) {
    const a = [...approval.memory_ids].sort().join(',')
    const b = [...binding.memory_ids].sort().join(',')
    if (a !== b) return { ok: false, reason: 'ids_mismatch' }
  }
  return { ok: true, reason: 'ok' }
}

/**
 * 多条记忆的逐条决策（§10.1：不得合并成宽松策略；逐条剔除）。
 * @returns {{allowed:Array, redacted:Array, blocked:Array, reasons:Array<{id:string, decision:string, reason:string}>}}
 */
export function decideEgress(rows, ctx = {}) {
  const allowed = []
  const redacted = []
  const blocked = []
  const reasons = []
  for (const row of rows) {
    const d = g2(row, ctx)
    if (d.decision === 'allow') allowed.push(row)
    else if (d.decision === 'redact') {
      redacted.push({ ...row, _redacted: true })
      allowed.push({ ...row, _redacted: true })
    } else blocked.push(row)
    reasons.push({ id: row.id, decision: d.decision, reason: d.reason })
  }
  return { allowed, redacted, blocked, reasons }
}

/**
 * 脱敏后再检（§10.1 ①⑥）：返回脱敏文本与最终决策。
 * @param {{id:string, sensitivity:string, cloud_policy?:string, text:string}} item
 * @returns {{text:string, decision:string, reason:string}}
 */
export function redactAndRecheck(item, ctx = {}) {
  const masked = scrubForIndex(item.text)
  const recheck = g2({ ...item, cloud_policy: ctx.policyOverride ?? item.cloud_policy }, ctx)
  // 重检不过 → 降 deny
  if (recheck.decision === 'deny' || recheck.decision === 'confirm') {
    return { text: '', decision: 'deny', reason: `redact_recheck_${recheck.reason}` }
  }
  // 脱敏后仍含敏感结构 → 降 deny
  if (scrubForIndex(masked) !== masked) {
    return { text: '', decision: 'deny', reason: 'redact_incomplete' }
  }
  return { text: masked, decision: 'allow', reason: 'redacted' }
}

export const __internals = { buildBinding }
