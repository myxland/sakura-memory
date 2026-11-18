/**
 * G-Write：写入前置闸（方向：写）。
 *
 * 设计依据：v4.0 §12.1（G-Write 判据：来源合法性、用户授权、敏感信息、重复/冲突、保留策略、幂等）、
 * §5.3（模型只能提交候选：utterance / evidence_link）、§5.4（判断类必须带证据）、
 * §4.2（判定不可用 → 拒绝写入，不放行）。
 *
 * 约束：纯函数；每一条拒绝都要给出可解释的 reason_code（映射到 13 公共码）。
 */

/** 允许的写入来源 */
export const WRITE_SOURCES = Object.freeze(['user', 'agent', 'system', 'plugin', 'import', 'dream'])
/** 模型可直接写入的事件类型（其余必须经用户确认或系统通道） */
export const MODEL_WRITABLE = Object.freeze(['utterance', 'evidence_link', 'memory', 'memory_correct'])
/** 需要证据的事件类型 */
export const NEEDS_EVIDENCE = Object.freeze(['revise', 'scar_candidate', 'rule_proposed'])

/**
 * 写入闸决策。
 * @param {{
 *   source?:string, actor?:string, type?:string, sensitivity?:string, hasApproval?:boolean,
 *   refs?:string[], factKey?:string, value?:string, existingFactValue?:string|null,
 *   idempotencyKey?:string, seenIdempotency?:{requestHash:string, resultId?:string}|null,
 *   retentionAllowed?:boolean, gateAvailable?:boolean, quotaLeft?:boolean
 * }} input
 * @returns {{ok:true, reason:'ok'} | {ok:false, code:string, reason:string}}
 */
export function checkWrite(input = {}) {
  const deny = (code, reason) => ({ ok: false, code, reason })

  // 闸自身不可用 → 拒绝（不得 fail-open，§4.2）
  if (input.gateAvailable === false) return deny('POLICY_DENIED', 'gate_unavailable')

  // 来源合法性
  const source = input.source ?? 'agent'
  if (!WRITE_SOURCES.includes(source)) return deny('POLICY_DENIED', `source_not_allowed:${source}`)

  // 外部/导入内容不得直接成为判断（§12.2）
  if ((source === 'plugin' || source === 'import') && NEEDS_EVIDENCE.includes(input.type)) {
    return deny('POLICY_DENIED', 'external_cannot_write_judgement')
  }

  // 模型只能写候选类事件（§5.3）
  if (source === 'agent' && input.type && !MODEL_WRITABLE.includes(input.type) && input.type !== 'revise' && input.type !== 'refusal' && input.type !== 'scar_candidate' && input.type !== 'rule_proposed') {
    return deny('POLICY_DENIED', `model_cannot_write:${input.type}`)
  }

  // 判断类必须带证据
  if (NEEDS_EVIDENCE.includes(input.type) && (!Array.isArray(input.refs) || input.refs.length === 0)) {
    return deny('EXTRACTION_INVALID', 'refs_required')
  }

  // 敏感信息写入需授权（§10.1 G-Write）
  const sensitive = ['sensitive', 'restricted'].includes(input.sensitivity)
  if (sensitive && !input.hasApproval) return deny('APPROVAL_REQUIRED', 'sensitive_needs_approval')

  // 保留策略
  if (input.retentionAllowed === false) return deny('POLICY_DENIED', 'retention_denied')

  // 配额（容量满时拒绝写入，§10.7-3）
  if (input.quotaLeft === false) return deny('DATABASE_BUSY', 'capacity_full')

  // 重复/冲突：同 fact_key 不同值需走 correct 而非直接覆盖（§5.2）
  if (input.factKey && input.existingFactValue != null && input.value != null && input.existingFactValue !== input.value) {
    return deny('MEMORY_CONFLICT', 'fact_key_conflict_use_correct')
  }

  // 幂等键（有副作用必须带）
  if (input.idempotencyKey === undefined) return deny('VALIDATION_ERROR', 'idempotency_key_required')
  if (input.idempotencyKey === null) return deny('VALIDATION_ERROR', 'idempotency_key_required')
  if (input.seenIdempotency) {
    const same = input.seenIdempotency.requestHash === input.requestHash
    if (!same) return deny('VERSION_CONFLICT', 'idempotency_key_reused_with_different_content')
    return deny('VERSION_CONFLICT', 'duplicate_request_returns_first_result')
  }

  return { ok: true, reason: 'ok' }
}

/**
 * 计算请求指纹（用于幂等键冲突判定）。
 * @param {{type:string, text?:string, refs?:string[], factKey?:string, value?:string}} input
 */
export function requestFingerprint(input = {}) {
  const s = JSON.stringify({
    type: input.type ?? null,
    text: input.text ?? null,
    refs: input.refs ?? null,
    factKey: input.factKey ?? null,
    value: input.value ?? null,
  })
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0
  }
  return `fp_${(h >>> 0).toString(16)}`
}

/**
 * 审计落库（G-Write 的每次拒绝都要留痕；不含正文）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{actor?:string, action:string, target?:string, code:string, reason:string, at?:string}} args
 */
export function auditRejection(db, args) {
  const at = args.at ?? new Date().toISOString()
  try {
    db.prepare(
      'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)',
    ).run(
      `a_${at.replace(/\D/g, '')}_${Math.floor(Math.random() * 1e6)}`,
      at,
      args.actor ?? 'system',
      `deny:${args.action}`,
      args.target ?? null,
      null,
      null,
    )
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error.message }
  }
}
