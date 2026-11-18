/**
 * 错误码：13 个公共码（附录 B）+ 内部原因码。
 *
 * 设计依据：v4.0 附录 B、§9.3（风格层/映射层两层）。
 *
 * 约束：
 * - 公共码的字符串与 HTTP 映射不得随意改。
 * - 内部 reason_code 必须映射到 13 个公共码之一，不允许孤立原因。
 * - 界面只出现「结果 + 下一步」；内部 code 永不直接显示。
 */

/** 13 个公共码（附录 B） */
export const PUBLIC_CODES = Object.freeze({
  VALIDATION_ERROR: { http: 400, retryable: false, text: '这条信息不完整，我没记住', next: '检查后再说一次' },
  NOT_FOUND: { http: 404, retryable: false, text: '找不到那一条', next: '可以换个说法再问我' },
  VERSION_CONFLICT: { http: 409, retryable: true, text: '这条刚被改过，我重新读一遍再改', next: '稍后重试' },
  POLICY_DENIED: { http: 403, retryable: false, text: '这件事我不能做', next: '需要放开权限才可以' },
  APPROVAL_REQUIRED: { http: 428, retryable: true, text: '需要你确认一下', next: '确认后我再继续' },
  MEMORY_CONFLICT: { http: 409, retryable: true, text: '这条和之前记的不一样，你确认哪个对', next: '选一个保留' },
  EXTRACTION_INVALID: { http: 422, retryable: true, text: '这次没提取出可记的东西', next: '可以说得具体一点' },
  CONTEXT_BUILD_FAILED: { http: 500, retryable: true, text: '这次没组装好上下文，我重试', next: '稍后重试' },
  MODEL_UNAVAILABLE: { http: 503, retryable: true, text: '模型暂时连不上', next: '检查网络或配置后重试' },
  MODEL_TIMEOUT: { http: 504, retryable: true, text: '模型响应太慢，已超时', next: '稍后重试' },
  MODEL_OUTPUT_INVALID: { http: 422, retryable: true, text: '模型这次输出不合规，我重试', next: '稍后重试' },
  DATABASE_BUSY: { http: 503, retryable: true, text: '本地库正忙，稍等', next: '稍后重试' },
  DELETION_INCOMPLETE: { http: 409, retryable: true, text: '删除没做完，可以继续', next: '继续未完成的删除' },
})

export const PUBLIC_CODE_LIST = Object.freeze(Object.keys(PUBLIC_CODES))

/**
 * 内部原因码 → 公共码。
 * 新增原因必须在此登记，否则视为孤立原因（构造时报错）。
 */
export const REASON_CODES = Object.freeze({
  // 校验 / 输入
  INVALID_ARGUMENT: 'VALIDATION_ERROR',
  MISSING_FIELD: 'VALIDATION_ERROR',
  OUT_OF_RANGE: 'VALIDATION_ERROR',
  UNKNOWN_EVENT_TYPE: 'VALIDATION_ERROR',
  PAYLOAD_TOO_LARGE: 'VALIDATION_ERROR',
  INVALID_TIMEZONE: 'VALIDATION_ERROR',
  // 查找
  RECORD_MISSING: 'NOT_FOUND',
  PAYLOAD_MISSING: 'NOT_FOUND',
  // 并发 / 版本
  IDEMPOTENCY_MISMATCH: 'VERSION_CONFLICT',
  STALE_WRITER_EPOCH: 'VERSION_CONFLICT',
  LEDGER_SEQ_CONFLICT: 'VERSION_CONFLICT',
  // 权限 / 策略
  SCOPE_DENIED: 'POLICY_DENIED',
  OWNER_MISMATCH: 'POLICY_DENIED',
  GUARD_BLOCKED: 'POLICY_DENIED',
  SENSITIVITY_DENIED: 'POLICY_DENIED',
  // 审批
  APPROVAL_ABSENT: 'APPROVAL_REQUIRED',
  APPROVAL_EXPIRED: 'APPROVAL_REQUIRED',
  APPROVAL_BINDING_MISMATCH: 'APPROVAL_REQUIRED',
  // 记忆冲突
  FACT_KEY_CONFLICT: 'MEMORY_CONFLICT',
  DUPLICATE_DIVERGED: 'MEMORY_CONFLICT',
  // 抽取
  QUOTE_NOT_SUBSTRING: 'EXTRACTION_INVALID',
  SALIENCE_BELOW_GATE: 'EXTRACTION_INVALID',
  REFS_REQUIRED: 'EXTRACTION_INVALID',
  // 上下文
  BUDGET_UNSATISFIABLE: 'CONTEXT_BUILD_FAILED',
  SNAPSHOT_INCOMPLETE: 'CONTEXT_BUILD_FAILED',
  // 模型
  PROVIDER_CONNECTION_REFUSED: 'MODEL_UNAVAILABLE',
  PROVIDER_AUTH_FAILED: 'MODEL_UNAVAILABLE',
  PROVIDER_TIMEOUT: 'MODEL_TIMEOUT',
  PROVIDER_OUTPUT_UNPARSABLE: 'MODEL_OUTPUT_INVALID',
  // 存储
  DB_LOCKED: 'DATABASE_BUSY',
  DB_CORRUPT: 'DATABASE_BUSY',
  // 删除
  DELETION_PARTIAL: 'DELETION_INCOMPLETE',
  LEDGER_UNAVAILABLE: 'DELETION_INCOMPLETE',
})

/** 原因码必须能映射到公共码（加载时自检） */
for (const [reason, code] of Object.entries(REASON_CODES)) {
  if (!(code in PUBLIC_CODES)) {
    throw new Error(`errors.js: 原因码 ${reason} 映射到未登记的公共码 ${code}`)
  }
}

/**
 * 三种视觉风格（§9.3 风格层）。
 * 注意：不是所有公共码都能落进这三类——业务拒绝类没有环境故障语义。
 * 无法归类的码取 style=null，并登记在 DEVIATIONS.md（D-001）。
 */
export const STYLE = Object.freeze({
  NOT_INSTALLED: 'notInstalled',
  BACKEND_DOWN: 'backendDown',
  DATA_CORRUPT: 'dataCorrupt',
  // 第四类（D-001）：业务拒绝不属于环境故障；文档 §9.3 只列了三类，这里补一类并登记台账
  BUSINESS_REFUSED: 'businessRefused',
})

export const STYLE_OF_CODE = Object.freeze({
  // 环境故障
  MODEL_UNAVAILABLE: STYLE.BACKEND_DOWN,
  MODEL_TIMEOUT: STYLE.BACKEND_DOWN,
  DATABASE_BUSY: STYLE.BACKEND_DOWN,
  CONTEXT_BUILD_FAILED: STYLE.DATA_CORRUPT,
  VERSION_CONFLICT: STYLE.DATA_CORRUPT,
  MEMORY_CONFLICT: STYLE.DATA_CORRUPT,
  DELETION_INCOMPLETE: STYLE.DATA_CORRUPT,
  MODEL_OUTPUT_INVALID: STYLE.DATA_CORRUPT,
  // 业务拒绝（结果 + 下一步；不吓人）
  VALIDATION_ERROR: STYLE.BUSINESS_REFUSED,
  NOT_FOUND: STYLE.BUSINESS_REFUSED,
  POLICY_DENIED: STYLE.BUSINESS_REFUSED,
  APPROVAL_REQUIRED: STYLE.BUSINESS_REFUSED,
  EXTRACTION_INVALID: STYLE.BUSINESS_REFUSED,
})

/** 每种风格的一句话（界面只用这个，不直接显示 code） */
export const STYLE_TEXT = Object.freeze({
  [STYLE.NOT_INSTALLED]: '装不上：还差一步配置',
  [STYLE.BACKEND_DOWN]: '后端挂了：稍后重试',
  [STYLE.DATA_CORRUPT]: '数据坏了：先别写，做一次体检',
  [STYLE.BUSINESS_REFUSED]: '这次没成：换个说法或确认后再试',
})

/** 加载时自检：每个公共码都必须有风格，不允许孤立码 */
for (const code of PUBLIC_CODE_LIST) {
  if (!STYLE_OF_CODE[code]) throw new Error('errors.js: 公共码 ' + code + ' 没有风格标记')
}

/** 环境类故障的三个入口（其余为业务语义，不套风格） */
export function styleOf(code) {
  return STYLE_OF_CODE[code] ?? null
}

/** 结构化描述：界面只拿这一份（结果 + 下一步 + 风格） */
export function describeError(code) {
  const meta = PUBLIC_CODES[code]
  if (!meta) return null
  const style = styleOf(code)
  return { code, style, styleText: style ? STYLE_TEXT[style] ?? null : null, text: meta.text, next: meta.next, http: meta.http, retryable: meta.retryable }
}

export class MindError extends Error {
  /**
   * @param {keyof typeof PUBLIC_CODES} code
   * @param {keyof typeof REASON_CODES} [reason]
   * @param {object} [opts]
   */
  constructor(code, reason, opts = {}) {
    const meta = PUBLIC_CODES[code]
    if (!meta) throw new Error(`未知公共码: ${code}`)
    if (reason && !(reason in REASON_CODES)) throw new Error(`未登记的原因码: ${reason}`)
    if (reason && REASON_CODES[reason] !== code) {
      throw new Error(`原因码 ${reason} 属于 ${REASON_CODES[reason]}，与声明的 ${code} 不一致`)
    }
    super(opts.message || meta.text)
    this.name = 'MindError'
    this.code = code
    this.reasonCode = reason || null
    this.http = meta.http
    this.retryable = opts.retryable ?? meta.retryable
    this.style = styleOf(code)
    this.details = opts.details ?? null
    this.traceId = opts.traceId ?? null
  }

  /** 结构化返回（§13.2：不得只返回布尔值） */
  toJSON() {
    return {
      ok: false,
      error: {
        code: this.code,
        reason_code: this.reasonCode,
        message: this.message,
        retryable: this.retryable,
        style: this.style,
        details: this.details,
      },
      trace_id: this.traceId,
    }
  }

  /** 界面文案：结果 + 下一步（附录 B 要求） */
  toUserText() {
    const meta = PUBLIC_CODES[this.code]
    return `${meta.text}（${meta.next}）`
  }
}

/** 成功返回的统一形状（§13.2） */
export function ok(data, traceId = null) {
  return { ok: true, data, error: null, trace_id: traceId }
}

export function fail(err, traceId = null) {
  const e = err instanceof MindError ? err : new MindError('CONTEXT_BUILD_FAILED', null, { message: String(err) })
  if (traceId) e.traceId = traceId
  return e.toJSON()
}
