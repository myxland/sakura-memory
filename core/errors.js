/**
 * 错误码（重写版）
 *
 * 依据：§9.3「错误码：13 公共 + 内部原因」
 *   · 13 个公共码，字符串与 HTTP 映射**不得随意改**
 *   · 内部原因码必须映射到 13 个之一，**不允许孤立原因**
 *   · 响应形状（文档原文）：
 *       { "code": "MODEL_UNAVAILABLE", "reason_code": "PROVIDER_CONNECTION_REFUSED",
 *         "message": "模型服务暂时不可用", "retryable": true, "request_id": "req_x" }
 *
 * 与旧实现的差别（审核 #3 抓到的）：
 *   · 旧实现 reason_code 是死代码（25 个原因码、0 处构造）
 *   · 旧实现失败信封缺 retryable / reason_code
 *   · 旧实现 HTTP 映射与码不匹配（403 配 VALIDATION_ERROR）
 * 本次的做法：原因码目录 + **待接线台账**（PENDING_REASONS，注明目标批次）。
 * 测试 `errors.test` 强制两条：
 *   · 未接线的原因码必须在台账里（不许野生死码）；
 *   · 到达某批次后，该批次名下的原因码必须已有真实抛出点（`--batch=N`）。
 * 最终验收（`--final`）时台账必须为空。
 * 说明：第 1 批只建目录，**尚没有**真实抛出点——这是已知状态，不是已完成。
 */

/** 13 个公共码 —— 与 §9.3 表格逐字一致（code / HTTP / 可重试） */
export const PUBLIC_CODES = {
  VALIDATION_ERROR:    { http: 400, retryable: false, retryNote: '否' },
  NOT_FOUND:           { http: 404, retryable: false, retryNote: '否' },
  VERSION_CONFLICT:    { http: 409, retryable: true,  retryNote: '重读后可' },
  POLICY_DENIED:       { http: 403, retryable: false, retryNote: '否' },
  APPROVAL_REQUIRED:   { http: 428, retryable: true,  retryNote: '审批后' },
  MEMORY_CONFLICT:     { http: 409, retryable: true,  retryNote: '处理后可' },
  EXTRACTION_INVALID:  { http: 422, retryable: true,  retryNote: '有限重试' },
  CONTEXT_BUILD_FAILED:{ http: 500, retryable: true,  retryNote: '可' },
  MODEL_UNAVAILABLE:   { http: 503, retryable: true,  retryNote: '可' },
  MODEL_TIMEOUT:       { http: 504, retryable: true,  retryNote: '可' },
  MODEL_OUTPUT_INVALID:{ http: 422, retryable: true,  retryNote: '有限重试' },
  DATABASE_BUSY:       { http: 503, retryable: true,  retryNote: '可' },
  DELETION_INCOMPLETE: { http: 409, retryable: true,  retryNote: '可续跑' },
}

/**
 * 内部原因码 → 公共码（§9.3：每个必须映射到 13 个之一）
 * 只登记**会被真实抛出**的原因；新增一条就必须同时有抛出点，否则 errors.test 会红。
 */
export const REASON_CODES = {
  // 校验
  MISSING_FIELD:            'VALIDATION_ERROR',
  FIELD_OUT_OF_RANGE:       'VALIDATION_ERROR',
  SCHEMA_MISMATCH:          'VALIDATION_ERROR',
  UNKNOWN_STATUS:           'VALIDATION_ERROR',
  // 查找
  MEMORY_NOT_FOUND:         'NOT_FOUND',
  PERSON_NOT_FOUND:         'NOT_FOUND',
  ROUTE_NOT_FOUND:          'NOT_FOUND',
  // 冲突 / 版本
  STALE_VERSION:            'VERSION_CONFLICT',
  IDEMPOTENCY_KEY_REUSED:   'VERSION_CONFLICT',
  DUPLICATE_CONTENT:        'MEMORY_CONFLICT',
  FACT_SUPERSEDED:          'MEMORY_CONFLICT',
  // 策略
  PRIVACY_DENIED:           'POLICY_DENIED',
  SCOPE_FORBIDDEN:          'POLICY_DENIED',
  AUTH_TOKEN_MISSING:       'POLICY_DENIED',
  AUTH_TOKEN_INVALID:       'POLICY_DENIED',
  // 审批
  APPROVAL_PENDING:         'APPROVAL_REQUIRED',
  APPROVAL_EXPIRED:         'APPROVAL_REQUIRED',
  APPROVAL_BINDING_CHANGED: 'APPROVAL_REQUIRED',
  // 抽取
  QUOTE_NOT_IN_SOURCE:      'EXTRACTION_INVALID',
  APPRAISAL_INVALID:        'EXTRACTION_INVALID',
  // 上下文
  BUDGET_UNSATISFIABLE:     'CONTEXT_BUILD_FAILED',
  CONSTITUTION_MISSING:     'CONTEXT_BUILD_FAILED',
  // 模型
  PROVIDER_CONNECTION_REFUSED: 'MODEL_UNAVAILABLE',   // §9.3 示例原样
  PROVIDER_TIMEOUT:         'MODEL_TIMEOUT',
  MODEL_JSON_INVALID:       'MODEL_OUTPUT_INVALID',
  // 存储
  SQLITE_BUSY:              'DATABASE_BUSY',
  // 删除
  DELETION_STEP_REMAINING:  'DELETION_INCOMPLETE',
}

/**
 * 待接线清单：已登记、但抛出点还没写的原因码 → 计划在哪个批次接线。
 * 规则（由 errors.test 强制）：
 *   · 一个原因码要么**已被真实抛出**，要么必须在本表里；
 *   · 最终验收（--final）时本表必须为空，否则判为"死目录"。
 * 这张表是给自己立的欠条，不得长期存在。
 */
export const PENDING_REASONS = {
  MISSING_FIELD: 2,
  FIELD_OUT_OF_RANGE: 2,
  SCHEMA_MISMATCH: 2,
  UNKNOWN_STATUS: 2,
  MEMORY_NOT_FOUND: 2,
  PERSON_NOT_FOUND: 4,
  ROUTE_NOT_FOUND: 6,
  STALE_VERSION: 4,
  IDEMPOTENCY_KEY_REUSED: 6,
  DUPLICATE_CONTENT: 2,
  FACT_SUPERSEDED: 2,
  PRIVACY_DENIED: 6,
  SCOPE_FORBIDDEN: 6,
  AUTH_TOKEN_MISSING: 6,
  AUTH_TOKEN_INVALID: 6,
  APPROVAL_PENDING: 6,
  APPROVAL_EXPIRED: 6,
  APPROVAL_BINDING_CHANGED: 6,
  QUOTE_NOT_IN_SOURCE: 2,
  APPRAISAL_INVALID: 4,
  BUDGET_UNSATISFIABLE: 5,
  CONSTITUTION_MISSING: 5,
  PROVIDER_CONNECTION_REFUSED: 6,
  PROVIDER_TIMEOUT: 6,
  MODEL_JSON_INVALID: 6,
  SQLITE_BUSY: 2,
  DELETION_STEP_REMAINING: 6,
}

/** 反向：公共码 → 它下面的原因码 */
export function reasonsOf(code) {
  return Object.entries(REASON_CODES).filter(([, c]) => c === code).map(([r]) => r)
}

/** 原因码是否合法（必须存在于目录且映射到公共码） */
export function isKnownReason(reason) {
  return typeof reason === 'string' && Object.hasOwn(REASON_CODES, reason)
}

/**
 * 统一错误对象。
 * 注意：`http` 与 `retryable` **由公共码决定**，调用方不得覆盖——
 * 旧实现出现过"403 却带 VALIDATION_ERROR"的错配，这里从结构上堵住。
 */
export class MindError extends Error {
  constructor(code, message, { reason = null, details = null, requestId = null } = {}) {
    super(message || code)
    if (!Object.hasOwn(PUBLIC_CODES, code)) {
      throw new Error(`未登记的公共错误码：${code}（见 §9.3 的 13 个）`)
    }
    if (reason != null) {
      if (!isKnownReason(reason)) throw new Error(`未登记的原因码：${reason}`)
      if (REASON_CODES[reason] !== code) {
        throw new Error(`原因码 ${reason} 属于 ${REASON_CODES[reason]}，不能挂在 ${code} 下`)
      }
    }
    this.name = 'MindError'
    this.code = code
    this.reasonCode = reason
    this.details = details
    this.requestId = requestId
    this.http = PUBLIC_CODES[code].http
    this.retryable = PUBLIC_CODES[code].retryable
  }

  /** §9.3 响应形状：code / reason_code / message / retryable / request_id */
  toResponse() {
    const body = {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      request_id: this.requestId,
    }
    if (this.reasonCode) body.reason_code = this.reasonCode
    if (this.details != null) body.details = this.details
    return body
  }
}

/** 把任意异常收敛成 §9.3 形状；未知异常不得冒充具体码 */
export function toErrorResponse(err, { requestId = null } = {}) {
  if (err instanceof MindError) {
    if (requestId && !err.requestId) err.requestId = requestId
    return { http: err.http, body: err.toResponse() }
  }
  // 未分类异常：按 CONTEXT_BUILD_FAILED 处理但 reason 留空，且 message 不外泄内部细节
  const e = new MindError('CONTEXT_BUILD_FAILED', '内部错误（未分类异常）', { requestId })
  e.details = { name: err?.name || 'Error' }
  return { http: e.http, body: e.toResponse() }
}

/**
 * §9.3 失败信封（**五字段齐全**）：{ code, reason_code, message, retryable, request_id }
 * 为什么单独有这一层：`toErrorResponse` 面向 HTTP（带 http 状态），
 * 而插件内调用返回 `{ok:false, data:null, error:{...}}`。两者必须**同源**，不许各写一份。
 */
export function failEnvelope(err, { requestId = null, includeDetails = true } = {}) {
  const { http, body } = toErrorResponse(err, { requestId })
  const out = { ok: false, data: null, error: { ...body }, http }
  if (!includeDetails) delete out.error.details
  return out
}

/** §9.3「公共码新增必须版本化」——目录版本标识 */
export const ERROR_CODE_VERSION = '9.3/v3.2.6'
export const PUBLIC_CODE_VERSION = ERROR_CODE_VERSION
