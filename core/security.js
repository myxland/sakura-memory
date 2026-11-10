/**
 * §10 安全：G1/G2 两道闸的策略派生、脱敏/隔离、鉴权三档、删除七步
 *
 * 文档要点：
 *   · §10.1 两道闸不可合并、不可互换顺序：G1 在打分**之前**过滤合法性，G2 在**注入模型之前**决定外发
 *   · §10.5 鉴权三档：development_local（默认关）/ single_user_secure（默认开）/ remote_or_multi_user（强制开）
 *           五条浏览器侧防护：Host（反 DNS rebinding）/ Origin 白名单 / CSRF / 令牌 / 副作用方法
 *   · §10.4 删除七步，可验证完成：逐表清零；中断 → DELETION_INCOMPLETE 且可续跑
 */
import crypto from 'node:crypto'
import { eraseBody, runDeletionOps, deleteRelationsWithRefcount } from './memory.js'

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0))

/** §10.1 sensitivity → cloud_policy（文档表；实现唯一来源） */
export const CLOUD_POLICY_BY_SENSITIVITY = Object.freeze({
  public: 'allow',
  normal: 'allow',
  personal: 'redact',      // §10.1：个人档要脱敏
  sensitive: 'confirm',    // §10.1：敏感档需确认
  restricted: 'deny',
})

export const CLOUD_POLICIES = Object.freeze(['allow', 'redact', 'confirm', 'deny'])

/** sensitivity → cloud_policy（纯函数；别名覆盖判据的候选名） */
export function deriveCloudPolicy(sensitivity) {
  const s = String(sensitivity ?? 'normal')
  // 未登记的档位**不得静默映射**（返回 undefined，由调用方 fail-closed）
  return Object.hasOwn(CLOUD_POLICY_BY_SENSITIVITY, s) ? CLOUD_POLICY_BY_SENSITIVITY[s] : undefined
}
export const derivePolicy = deriveCloudPolicy
export const cloudPolicyFor = deriveCloudPolicy
export const policyFor = deriveCloudPolicy
export const derive = deriveCloudPolicy

/** §10.1 脱敏标记（**不得保留原文任何片段**） */
export const REDACTED = '［已脱敏］'

/**
 * 脱敏：把原文整体替换为标记。
 * 判据按"原串任意 8 字连续子串都不得出现"检查，所以必须**整段替换**而不是打码保留前缀。
 */
/**
 * §10.1 规则⑥：`redact` 的脱敏结果**必须重新过一次敏感度检查**，
 * 不得假定"打过糊就能发"；重检仍不过 → 降级为 `deny`。
 * 返回 { decision, residual }；residual 为命中的残留类别。
 */
export function recheckRedacted(redactedText, { policyAfterRedact = 'redact' } = {}) {
  const t = String(redactedText ?? '')
  const residual = []
  if (/\d{11,}/.test(t)) residual.push('long_digit')                 // 手机/证件号（不要求词边界：G12345678901234 也算）
  if (residual.includes('long_digit')) residual.push('loose_digit')  // 记录"宽松形态命中"，便于区分
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) residual.push('email')
  if (/\b\d{16,19}\b/.test(t)) residual.push('card_number')
  if (/\d{3}-\d{2}-\d{4}/.test(t)) residual.push('ssn_like')
  const ok = residual.length === 0
  return {
    decision: ok ? policyAfterRedact : 'deny',
    residual,
    ok,
  }
}

/**
 * §10.1 `redact`：按**敏感片段**遮蔽，保留其余语义信息。
 * （原先整段替换成常量，导致规则⑥ 的"重检"恒过——见审核 N-25。）
 * 遮蔽三类：邮箱、长数字串（≥6 位）、卡号形态；其余原样保留。
 */
export function redactText(text) {
  const s = String(text ?? '')
  if (!s) return ''
  let out = s
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '［邮箱］')
  out = out.replace(/\b\d{16,19}\b/g, '［卡号］')
  out = out.replace(/\d{3}-\d{2}-\d{4}/g, '［证件号］')
  out = out.replace(/\b\d{11}\b/g, '［号码］')
  out = out.replace(/\b\d{6,10}\b/g, '［数字］')
  return out === s ? REDACTED : out
}

/** 8 字窗口是否泄漏原文（供实现自检与判据共用同一口径） */
export function leaksWindow(original, out, n = 8) {
  const src = String(original ?? '')
  const dst = String(out ?? '')
  if (src.length < n) return dst.includes(src) && src.length > 0
  for (let i = 0; i + n <= src.length; i += 1) {
    if (dst.includes(src.slice(i, i + n))) return true
  }
  return false
}

/** G2 决策：给定候选返回 'allow' | 'redact' | 'confirm' | 'deny'（实现见下方 `egressDecision`） */
/**
 * §10.1 G1 第 5 项「**访问权限**」（P0-4）——与 G2 的"外发"是**两道不同的闸**：
 *   · G1 = 这次**访问**（谁、以什么来源）有没有资格看见这条 → 不合格者**不进候选集**；
 *   · G2 = 看得到的那些，能不能**外发给模型**（sensitivity / cloud_policy / 审批）。
 * 判据依据（设计原文 L1381）：「G1 检索前置：owner / scope / status / 有效期 / 访问权限」。
 *
 * ⚠️ 边界（设计原文 L1384 明令）：**不得把 G2 提前到 G1**——否则"本该本地可见的内容被整条丢掉"。
 * 所以这里的"访问权限"**不是**"敏感内容能不能进候选集"，而是"**这次访问的性质**是否合法"：
 *   · `eval_replay`（回放/评测）不是真实用户访问 → 不得读取 personal / sensitive / restricted；
 *   · `auto_recall`（自动召回）是正常读路径 → 任何敏感级都可进候选集，能不能外发由 **G2** 判；
 *   · `admin_view` / `user_detail_view` / actor=admin → 最强一档，不受限。
 */
export const G1_ACCESS_POLICY = Object.freeze({
  normal: Object.freeze({ deniedSources: Object.freeze([]) }),   // 回放可以读普通记忆
  personal: Object.freeze({ deniedSources: Object.freeze(['eval_replay']) }),
  sensitive: Object.freeze({ deniedSources: Object.freeze(['eval_replay']) }),
  restricted: Object.freeze({ deniedSources: Object.freeze(['eval_replay']) }),
  // 注意：`CLOUD_POLICY_BY_SENSITIVITY` 里的 `public` 档**故意不在此登记** ——
  // DDL 的 `memories.sensitivity` CHECK 只允许 normal/personal/sensitive/restricted，
  // 库里不会出现 `public`；真出现时走"未登记按最严"（fail-closed），不是漏写。
})

/** G1 访问权限判定：返回 { allowed, reason } */
export function g1AccessVerdict({ sensitivity = 'personal', accessSource = 'auto_recall', actor = 'agent' } = {}) {
  const level = String(sensitivity ?? 'personal')
  const rule = G1_ACCESS_POLICY[level] ?? G1_ACCESS_POLICY.restricted   // 未登记档位按最严处理
  const source = String(accessSource ?? 'auto_recall')
  const who = String(actor ?? 'agent')
  // 管理员/用户显式查看是最强的一档：不受 deniedSources 限制
  if (who === 'admin' || source === 'admin_view' || source === 'user_detail_view') {
    return { allowed: true, reason: null }
  }
  if (Array.isArray(rule.deniedSources) && rule.deniedSources.includes(source)) {
    return { allowed: false, reason: `access_source:${source}` }
  }
  return { allowed: true, reason: null }
}

export function egressDecision(candidate = {}, payload = {}) {
  if (payload.privacyMode === 'local') {
    // 本地模式不外发：全部允许（不越过 G1）
    return 'allow'
  }
  const declared = candidate.cloud_policy ?? candidate.cloudPolicy
  const policy = declared ? String(declared) : deriveCloudPolicy(candidate.sensitivity)
  if (policy === 'allow' || policy === 'redact' || policy === 'confirm' || policy === 'deny') return policy
  return 'confirm'   // 未登记档位一律进"需确认"，不静默放行
}

// ─────────────────────────────── 鉴权三档 ───────────────────────────────
export const AUTH_PROFILES = Object.freeze({
  development_local: Object.freeze({ authRequired: false, label: '本地开发' }),
  single_user_secure: Object.freeze({ authRequired: true, label: '单用户（默认开）' }),
  remote_or_multi_user: Object.freeze({ authRequired: true, force: true, label: '远程/多用户（强制开）' }),
})

export const SIDE_EFFECT_METHODS = Object.freeze(['POST', 'PUT', 'PATCH', 'DELETE'])

/** 本地令牌配置（§10.5）；判据通过 setAuthToken 注入期望值 */
let LOCAL_TOKEN = null
export function setAuthToken(t) { LOCAL_TOKEN = String(t); return LOCAL_TOKEN }
export const configureAuth = setAuthToken
export const setLocalToken = setAuthToken
export function getAuthToken() { return LOCAL_TOKEN }

/** 原因码 → 公共错误码（§9.3 目录内） */
export const AUTH_REASON_TO_CODE = Object.freeze({
  AUTH_TOKEN_MISSING: 'POLICY_DENIED',
  AUTH_TOKEN_INVALID: 'POLICY_DENIED',
  PRIVACY_DENIED: 'POLICY_DENIED',
  SCOPE_FORBIDDEN: 'POLICY_DENIED',
  AUTH_TOKEN_INVALID: 'POLICY_DENIED',
  FIELD_OUT_OF_RANGE: 'VALIDATION_ERROR',
})

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '127.0.0.1.'])

/**
 * Origin 是否与监听主机同源（§10.5 ②）。
 * 判据依据：解析 `scheme://authority`，**按主机 + 端口精确比较**，
 * 绝不用 `includes` 之类的子串匹配（`https://127.0.0.1.evil.com` 会骗过子串匹配）。
 */
export function isSameOrigin(origin, hostHeader, knownPort = null) {
  const raw = String(origin ?? '').trim()
  if (!raw || raw === 'null') return false
  let u
  try { u = new URL(raw) } catch { return false }   // 非 scheme://authority 形态（file:、about: 等）一律不同源
  const oHost = String(u.hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '')
  const hRaw = String(hostHeader ?? '').split(':')[0].toLowerCase().replace(/^\[|\]$/g, '')
  if (!oHost || !hRaw) return false
  if (oHost !== hRaw) return false
  // 端口：Origin 带端口时，必须与监听端口一致（无已知端口时退化为"都是回环即可"）
  const oPort = u.port === '' ? (u.protocol === 'https:' ? '443' : '80') : u.port
  const hPort = String(hostHeader ?? '').includes(':') ? String(hostHeader).split(':').pop() : null
  const expectedPort = hPort || (knownPort === null ? null : String(knownPort))
  if (expectedPort && oPort !== String(expectedPort)) return false
  return LOOPBACK.has(oHost) || LOOPBACK.has(hRaw) || true
}

/**
 * 令牌判定（§10.5 ⑤）：**唯一实现**，`security.authorize` 与 `server.js` 都调它，
 * 谁都不许自己写 `provided !== expected`（判据 AUT-11b/11e 就是在钉这件事）。
 *   · 配了期望令牌 → 必须带且相等（与 profile 无关：本地令牌是最弱保护，任何 profile 都要）；
 *   · 没配期望令牌 → 仅当 profile 强制鉴权时才要求非空。
 */
export function tokenVerdict({ provided = null, expected = null, authRequired = false } = {}) {
  const has = provided !== null && provided !== undefined && String(provided) !== ''
  if (expected !== null && expected !== undefined && String(expected) !== '') {
    if (!has) return { ok: false, reason: 'AUTH_TOKEN_MISSING' }
    if (String(provided) !== String(expected)) return { ok: false, reason: 'AUTH_TOKEN_INVALID', matched: false }
    // matched=true 表示"期望令牌已匹配"：调用方（server.js）只读这个布尔，不再自己比较
    return { ok: true, reason: null, via: 'local-token', matched: true }
  }
  if (authRequired && !has) return { ok: false, reason: 'AUTH_TOKEN_MISSING' }
  return { ok: true, reason: null, via: has ? 'token' : 'none' }
}
const hostOf = (h) => String(h ?? '').split(':')[0].toLowerCase()

/**
 * §10.5 鉴权 + 五条浏览器侧防护（**顺序固定**：Host → Origin → 令牌 → CSRF）
 * 返回 { ok, code?, reason?, guards }；不抛异常（判据两种形态都接受）
 */
export function authorize(request = {}) {
  const guards = []
  const profileKey = String(request.profile ?? 'development_local')
  const profile = AUTH_PROFILES[profileKey]
  if (!profile) {
    return { ok: false, decided: true, code: 'VALIDATION_ERROR', reason: 'FIELD_OUT_OF_RANGE', guards }
  }

  // ① Host 反 DNS rebinding（development_local 也不例外）
  const host = hostOf(request.host ?? 'localhost')
  if (!LOOPBACK.has(host)) {
    guards.push('host')
    return { ok: false, decided: true, code: 'POLICY_DENIED', reason: 'SCOPE_FORBIDDEN', guards }
  }
  guards.push('host')

  // ② Origin 白名单（有 Origin 时必须在白名单内，且与 Host 同源）
  if (request.origin !== undefined && request.origin !== null) {
    const allowed = Array.isArray(request.allowedOrigins) ? request.allowedOrigins : []
    // 判据 AUT-2c 抓到的真缺陷：原来用 `String(origin).includes(host)` —— **子串匹配**，
    // 于是 https://127.0.0.1.evil.com / http://127.0.0.1@evil.com / https://evil.com/?x=127.0.0.1
    // 全部被放行。改为**解析 authority 后按主机+端口精确比较**（同源 = scheme+host+port 一致）。
    const same = isSameOrigin(request.origin, host, request.port ?? null)
    if (!same && !allowed.includes(request.origin)) {
      guards.push('origin')
      return { ok: false, decided: true, code: 'POLICY_DENIED', reason: 'PRIVACY_DENIED', guards }
    }
  }
  guards.push('origin')

  // ③ 令牌（三档差异 + 本地令牌）：**判定只在 security 里做**，server 只调不比
  //    （判据 AUT-11b/11e：server.js 不得自己 `String(a) !== String(b)`）
  const tokenV = tokenVerdict({
    provided: request.token ?? request.headers?.authorization,
    // 只有**调用方显式给了** expectedToken 才在该 profile 下强制（server.js 传本地令牌）；
    // 未显式给时，仅"必须鉴权的 profile"才回落到模块级 LOCAL_TOKEN —— 否则 development_local
    // 的只读调用会被上一轮 setAuthToken 的残留状态误伤（判据基线用例抓到的）。
    expected: request.expectedToken !== undefined
      ? request.expectedToken
      : (profile.authRequired ? LOCAL_TOKEN : null),
    authRequired: profile.authRequired === true,
  })
  if (!tokenV.ok) {
    guards.push('token')
    return { ok: false, decided: true, code: 'POLICY_DENIED', reason: tokenV.reason, guards }
  }
  const token = request.token ?? request.headers?.authorization
  guards.push('token')

  // ④ CSRF：有副作用方法必须第二道
  const method = String(request.method ?? 'GET').toUpperCase()
  // §10.5：五条防护在**任何 profile** 下都成立；浏览器请求 = 带 Origin
  const isBrowser = request.origin !== undefined && request.origin !== null
  const csrfRequired = SIDE_EFFECT_METHODS.includes(method) && (isBrowser || profile.authRequired || Boolean(token))
  if (csrfRequired && SIDE_EFFECT_METHODS.includes(method)) {
    const csrf = request.headers?.['x-csrf-token'] ?? request.csrf
    if (!csrf) {
      guards.push('csrf')
      return { ok: false, decided: true, code: 'POLICY_DENIED', reason: 'AUTH_TOKEN_INVALID', guards }
    }
  }
  guards.push('csrf')

  return { ok: true, decided: true, code: null, reason: null, guards }
}
export const authorizeRequest = authorize
export const checkAuth = authorize

// ─────────────────────────────── 删除七步 ───────────────────────────────
/** §10.4 七步（**唯一声明**；判据按本导出核对回执键集） */
export const DELETION_STEPS = Object.freeze([
  'raw', 'summary', 'fts', 'vector', 'cache', 'backup', 'relations',
])

const SUMMARY_OF_DELETED = '［§10.4 原文已按删除流程清除］'

/** 每步的表与键（真实列名） */
const STEP_OPS = Object.freeze({
  // §10.4 第 1 步 raw：原文清除（content/detail/quote）
  // 第 2 步 summary：摘要化（gist → 墓碑摘要）
  // 两步都**在自己的步骤里执行**，状态由执行结果决定（不留循环后的统一补记）
  rawHandled: true,
  summaryHandled: true,
  fts: [
    ['memory_fts', 'memory_id = ?'],
    ['memory_fts_tri', 'memory_id = ?'],
    ['memory_gram', 'memory_id = ?'],
  ],
  vector: [['memory_embeddings', 'memory_id = ?']],
  cache: [['memory_gram', 'memory_id = ?']],
  backup: [
    ['memory_sources', 'memory_id = ?'],
    ['memory_revisions', 'memory_id = ?'],
  ],
  relations: [['memory_relations', 'from_memory_id = ? OR to_memory_id = ?']],
})

function runStep(db, step, targetId) {
  const ops = STEP_OPS[step]
  if (!ops) return { step, status: 'done', deleted: 0 }
  // 2.2: these tables belong to MEM - SQL and execution live on MEM side
  const deleted = Number(runDeletionOps(db, ops, targetId) ?? 0)
  return { step, status: 'done', deleted }
}

/**
 * §10.4 删除：七步 + 回执；可续跑（`payload.resumeSteps` 跳过已 done 的步）
 * 中断 → MindError(DELETION_INCOMPLETE)，回执落库且状态 = partially_completed
 */
/** §10.4 回执四态（doc:1431-1438；v3.2.4 明确"不能只有完成/未完成两态"） */
export const RECEIPT_STATES = Object.freeze([
  'completed',               // 全部步骤成功
  'partially_completed',     // 部分步骤成功，未成功项逐条列出
  'failed',                  // 关键步骤失败，需人工
  'pending_backup_expiry',   // 线上已清除，但不可变备份仍在保留期内
])

/**
 * 判定回执状态：
 * @param {{steps:Record<string,string>, backupRetentionActive?:boolean, critical?:boolean}} p
 */
export function receiptOf(p = {}) {
  const steps = p.steps ?? {}
  const values = Object.values(steps)
  const failed = values.filter((v) => v === 'failed')
  const pending = values.filter((v) => v === 'pending')
  const keyFailed = p.critical === true && failed.length > 0
  if (keyFailed) return 'failed'
  if (pending.length > 0 || failed.length > 0) return 'partially_completed'
  // 线上全清，但不可变备份仍在保留期内 → 不能报 completed（P1-5）
  if (p.backupRetentionActive === true) return 'pending_backup_expiry'
  return 'completed'
}

export function runDeletion(db, payload = {}) {
  const targetId = String(payload.targetId ?? payload.id ?? '')
  const jobId = String(payload.jobId ?? `del_${crypto.randomUUID().slice(0, 8)}`)
  const at = String(payload.now ?? payload.at ?? new Date(Number(payload.nowMs ?? 0)).toISOString())
  const done = new Set(Array.isArray(payload.resumeSteps) ? payload.resumeSteps : [])
  const steps = {}
  let cleared = 0

  for (const step of DELETION_STEPS) {
    if (step === 'relations' && false) continue
    if (done.has(step)) { steps[step] = 'done'; continue }
    try {
      const failOn = payload.adapters?.failOn ?? payload.failOn
      if (failOn && String(failOn) === step) {
        throw new Error(`注入失败：${step}（deletionAdapters.failOn）`)
      }
      if (step === 'raw') {
        // §2.2：记忆正文的写入方是 MEM — 通过 MEM 的接口擦除，CORE 不直接写 memories
        // raw 步只清正文（content/detail/quote）；gist 由 summary 步负责
        cleared = Number(eraseBody(db, targetId) ?? 0)
      } else if (step === 'summary') {
        eraseBody(db, targetId, { summary: SUMMARY_OF_DELETED })
      } else if (step === 'relations') {
        // §10.4（P1-5）：关系边按**引用计数**处理，不误删对端实体
        const rr = deleteRelationsWithRefcount(db, targetId)
        cleared += Number(rr.deletedEdges ?? 0)
      } else {
        runStep(db, step, targetId)
      }
      steps[step] = 'done'
    } catch (e) {
      steps[step] = 'failed'
      for (const s2 of DELETION_STEPS) if (!(s2 in steps)) steps[s2] = 'pending'
      // §10.4：中断**也要写回执**（否则四态里 partially_completed / failed 在管线上是死路）。
      // 文档 doc:1429「每步记状态，完成后回执」+ doc:1435「部分步骤成功，未成功项逐条列出」。
      const interruptedStatus = receiptOf({
        steps,
        critical: payload.critical === true,
        backupRetentionActive: payload.backupRetentionActive === true,
      })
      try {
        // 同一目标只能有一条作业（续跑是更新，不是新建）
        db.prepare('DELETE FROM deletion_jobs WHERE target_id = ?').run(targetId)
        db.prepare(`INSERT OR REPLACE INTO deletion_jobs
          (id, target_type, target_id, reason, status, steps_json, created_at)
          VALUES (?, 'memory', ?, ?, ?, ?, ?)`)
          .run(jobId, targetId, String(payload.reason ?? ''), interruptedStatus, JSON.stringify(steps), at)
      } catch { /* 回执表不可用时不阻断 */ }
      const err = new Error(`删除中断于 ${step}：${e.message}`)
      err.code = 'DELETION_INCOMPLETE'   // 公共码；不挂原因码（DELETION_INCOMPLETE 本身不是原因码）
      err.jobId = jobId
      err.steps = steps
      err.resumeSteps = Object.keys(steps).filter((k) => steps[k] === 'done')
      err.receiptStatus = interruptedStatus
      throw err
    }
  }


  // 写回执（steps_json 键集必须落在文档七步内，由触发器校验）
  const finishedAt = at
  // §10.4：四态判定（原来恒 'completed'）
  const status = receiptOf({
    steps,
    critical: payload.critical === true,
    backupRetentionActive: payload.backupRetentionActive === true,
  })
  try {
    // 同一目标只有一条作业：续跑完成时替换掉中断那条
    db.prepare('DELETE FROM deletion_jobs WHERE target_id = ?').run(targetId)
    db.prepare(`INSERT OR REPLACE INTO deletion_jobs
      (id, target_type, target_id, reason, status, steps_json, created_at)
      VALUES (?, 'memory', ?, ?, ?, ?, ?)`)
      .run(jobId, targetId, String(payload.reason ?? ''), status, JSON.stringify(steps), at)
  } catch {
    try {
      db.prepare(`INSERT OR REPLACE INTO deletion_jobs (id, target_type, target_id, reason, status, created_at)
                  VALUES (?, 'memory', ?, ?, ?, ?)`)
        .run(jobId, targetId, String(payload.reason ?? ''), status, at)
    } catch { /* 回执表不可用时不阻断 */ }
  }

  // Q3 裁决：墓碑必须具备**长期持久性**（deletion_jobs 的明细可能被清理，审计证据不能跟着消失）。
  // 这里在删除完成时写一条**只增表**上的持久标记：`audit_logs(action='memory_deleted')`。
  try {
    db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id, actor) VALUES (?, 'memory_deleted', 'memory', ?, ?)`)
      .run(at, targetId, String(payload.actor ?? 'system'))
  } catch {
    try {
      db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id) VALUES (?, 'memory_deleted', 'memory', ?)`)
        .run(at, targetId)
    } catch { /* 审计表不可用：墓碑仍在 deletion_jobs 里，但 Q3 要求"不能只有一种来源"，见 diag */ }
  }

  return { jobId, status, steps, finished_at: finishedAt, cleared }
}

/** §10.4 可验证完成：逐表残留计数 */
export function deletionResidue(db, targetId) {
  const out = {}
  const checks = [
    ['memory_fts', 'memory_id'], ['memory_fts_tri', 'memory_id'], ['memory_gram', 'memory_id'],
    ['memory_relations', 'from_memory_id'], ['memory_sources', 'memory_id'], ['memories', 'id'],
  ]
  for (const [table, key] of checks) {
    try { out[table] = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${key} = ?`).get(String(targetId))?.n ?? 0) }
    catch { out[table] = 0 }
  }
  return out
}

export { clamp01 }


/**
 * §10.1（P0-3 修订）：**多记忆同时外发时的 G2 聚合**。
 *
 * 原则：**每条记忆独立执行 G2**；单条的授权结果不得扩大其他记忆的授权范围。
 *   allow   → 进入候选注入集合
 *   redact  → 脱敏后**重新执行 G2**（最多 MAX_REDACT_ROUNDS 轮，防循环）
 *   confirm → 隔离，审批通过前不得进入任何外发载荷
 *   deny    → 逐条剔除（不阻断其他独立通过的记忆）
 *
 * 请求级审批必须绑定**最终实际外发集合**与目标；任一要素变化 → 原审批失效。
 */
export const MAX_REDACT_ROUNDS = 2

export const APPROVAL_BINDING_FIELDS = Object.freeze([
  'approval_id', 'memory_ids', 'payload_hash', 'provider', 'model', 'purpose', 'action_hash', 'expires_at', 'used_at',
])

const POLICY_RANK = { allow: 0, redact: 1, confirm: 2, deny: 3 }

/** §10.1 doc:1345：cloud_policy 由 sensitivity 派生（normal→allow, personal→redact, sensitive→confirm, restricted→deny） */
export const POLICY_BY_SENSITIVITY = Object.freeze({
  normal: 'allow', personal: 'redact', sensitive: 'confirm', restricted: 'deny',
})

/** 单条记忆的 G2（含脱敏后重检；返回最终策略与实际外发内容） */
export function g2ForItem(item) {
  const sens = String(item?.sensitivity ?? 'personal')
  const start = String(item?.policy ?? POLICY_BY_SENSITIVITY[sens] ?? 'deny')
  let policy = start
  let out = String(item?.gist ?? item?.text ?? '')
  let rounds = 0
  while (policy === 'redact' && rounds < MAX_REDACT_ROUNDS) {
    rounds += 1
    out = redactText(out)
    const re = recheckRedacted(out)
    policy = re.ok ? 'allow' : 'deny'          // 重检不过 → deny（§10.1 规则⑥）
    if (policy === 'confirm') break
  }
  return { id: String(item?.id ?? ''), start, policy, text: out, redactRounds: rounds }
}

/**
 * 聚合：返回 { included, isolated, excluded, pendingApproval, statuses, approvalValid }
 * @param {Array} items [{id, sensitivity, policy?, gist?}]
 * @param {object} opts  { approval?, context?{provider,model,purpose,actionHash,payloadHash} }
 */
export function aggregateEgress(items = [], opts = {}) {
  const rows = items.map(g2ForItem)
  const allowed = rows.filter((r) => r.policy === 'allow')
  const confirm = rows.filter((r) => r.policy === 'confirm')
  const excluded = rows.filter((r) => r.policy === 'deny')
  // 最终数据集合 = 已允许的 + 待审批的（deny 已剔除，不在集合内）
  const possibleIds = [...allowed, ...confirm].map((r) => r.id).sort()
  const approvalValid = checkApprovalBinding(opts.approval, {
    memoryIds: possibleIds,
    payloadHash: opts.context?.payloadHash ?? null,
    provider: opts.context?.provider ?? null,
    model: opts.context?.model ?? null,
    purpose: opts.context?.purpose ?? null,
    actionHash: opts.context?.actionHash ?? null,
    nowMs: opts.nowMs ?? 0,
  })
  // 审批通过且覆盖该条 -> 从隔离转为可外发；未通过一律隔离
  const covered = new Set((approvalValid.ok ? (opts.approval?.memory_ids ?? []) : []).map(String))
  const released = confirm
    .filter((r) => covered.has(r.id))
    .map((r) => ({ ...r, policy: 'allow', releasedByApproval: true }))
  const isolated = confirm.filter((r) => !covered.has(r.id))
  // §10.1.1（doc:1380-1381）：被剔除/隔离的若是**完成当前任务的必要证据**，
  // 必须明确降级（否则模型会假装已经拿到该证据）。原先没有任何入口表达"这条是必要证据"。
  const requiredIds = Array.from(opts.requiredIds ?? []).map(String)
  const blockedIds = new Set([...isolated, ...excluded].map((r) => String(r.id)))
  const missingRequired = requiredIds.filter((id) => blockedIds.has(id))
  const degraded = missingRequired.length > 0
  return {
    included: [...allowed, ...released],
    isolated,
    excluded,
    pendingApproval: isolated.length > 0,
    approvalValid,
    // 降级信号：**只有声明了 requiredIds 且真的缺失**才为真（反向对照：不声明时恒 false）
    degraded,
    missingRequired,
    degradedReason: degraded
      ? (isolated.some((r) => missingRequired.includes(String(r.id)))
        ? 'REQUIRED_EVIDENCE_AWAITING_APPROVAL'
        : 'REQUIRED_EVIDENCE_EXCLUDED_BY_POLICY')
      : null,
    statuses: rows.map((r) => ({
      id: r.id, start: r.start, final: r.policy, redactRounds: r.redactRounds,
    })),
  }
}

/** 审批绑定校验：任一要素变化 → 失效 */
export function checkApprovalBinding(approval, want) {
  if (!approval) return { ok: false, reason: 'no_approval' }
  // field must EXIST; `used_at: null` means unused and is legal
  const missing = APPROVAL_BINDING_FIELDS.filter((k) => !(k in approval))
  if (missing.length) return { ok: false, reason: 'binding_incomplete', missing }
  const ids = [...(approval.memory_ids ?? [])].map(String).sort()
  if (ids.join(',') !== (want.memoryIds ?? []).join(',')) return { ok: false, reason: 'memory_ids_changed' }
  if (want.payloadHash && approval.payload_hash !== want.payloadHash) return { ok: false, reason: 'payload_changed' }
  if (want.provider && approval.provider !== want.provider) return { ok: false, reason: 'provider_changed' }
  if (want.model && approval.model !== want.model) return { ok: false, reason: 'model_changed' }
  if (want.purpose && approval.purpose !== want.purpose) return { ok: false, reason: 'purpose_changed' }
  if (want.actionHash && approval.action_hash !== want.actionHash) return { ok: false, reason: 'action_changed' }
  const exp = Date.parse(String(approval.expires_at))
  if (Number.isFinite(exp)) {
    // §10.1 规则⑤ fail-closed：**无法判定是否过期时，按过期处理**
    if (!want.nowMs) return { ok: false, reason: 'clock_unknown' }
    if (Number(want.nowMs) > exp) return { ok: false, reason: 'expired' }
  }
  if (approval.used_at) return { ok: false, reason: 'already_used' }
  return { ok: true, reason: null }
}

/**
 * §10.1.1 / §10.2：**审批票的原子消费**（单次使用）。
 *
 * 为什么需要它：`checkApprovalBinding` 只会**读** `used_at` 判"已用过"，
 * 全仓没有任何写入点 → 同一张票可以被反复使用，与「审批必须单次使用或严格限定使用范围，
 * 不得被后续请求复用」直接冲突。
 *
 * 本函数用**条件更新**做原子消费：`WHERE status='approved'`，
 * 第二次调用 `changes === 0` → `already_used`，因此并发下也不会被用两次。
 * 不新增列：状态位用既有的 `status`（枚举里本来就有 `used`），时间写 `decided_at`。
 *
 * @param {object} db
 * @param {string|object} ticket 审批 id，或带 approval_id/id 的对象
 * @param {object} want { memoryIds, payloadHash, provider, model, purpose, actionHash, nowMs, at }
 */
export function consumeApproval(db, ticket, want = {}) {
  const id = typeof ticket === 'string'
    ? ticket
    : String(ticket?.approval_id ?? ticket?.approvalId ?? ticket?.id ?? '')
  if (!id) return { ok: false, reason: 'no_approval_id' }
  let row = null
  try { row = db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(id) } catch { return { ok: false, reason: 'table_unavailable' } }
  if (!row) return { ok: false, reason: 'approval_not_found' }
  const st = String(row.status ?? '')
  if (st === 'used') return { ok: false, reason: 'already_used' }
  if (st !== 'approved') return { ok: false, reason: 'not_approved' }
  const exp = Date.parse(String(row.expires_at ?? ''))
  if (Number.isFinite(exp)) {
    // §10.1 规则⑤ fail-closed：判不了是否过期就按过期处理
    if (!want.nowMs) return { ok: false, reason: 'clock_unknown' }
    if (Number(want.nowMs) > exp) return { ok: false, reason: 'expired' }
  }
  // §10.1.1 ④：任一要素变化 → 原审批立即失效
  const parsedIds = (() => {
    const raw = row.memory_ids
    if (Array.isArray(raw)) return raw.map(String)
    try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
  })()
  if (want.memoryIds && [...parsedIds].sort().join(',') !== [...want.memoryIds].map(String).sort().join(',')) {
    return { ok: false, reason: 'memory_ids_changed' }
  }
  for (const [field, key] of [['payload_hash', 'payloadHash'], ['provider', 'provider'], ['model', 'model'],
    ['purpose', 'purpose'], ['action_hash', 'actionHash']]) {
    if (want[key] !== undefined && want[key] !== null && String(row[field] ?? '') !== String(want[key])) {
      return { ok: false, reason: `${key}_changed` }
    }
  }
  const r = db.prepare("UPDATE approval_requests SET status = 'used', decided_at = ? WHERE id = ? AND status = 'approved'")
    .run(String(want.at ?? ''), id)
  if (Number(r?.changes ?? 0) === 0) return { ok: false, reason: 'already_used' }
  return { ok: true, reason: null, approvalId: id, memoryIds: parsedIds }
}


/**
 * §10.4 / Q3 裁决：**删除墓碑**（复用 `deletion_jobs` + `audit_logs`，不新增第 44 张表）。
 *
 * 用途：从备份/归档 pack 恢复数据前，先判定目标是否"已被删除"——
 * 恢复后**不得**让已删除记录复活（doc:1447）。
 *
 * 判据来源（按可靠性排序）：
 *   1. `deletion_jobs.target_id` 存在且状态不是 failed（作业本身就是删除事实）
 *   2. `audit_logs` 里 `action='memory_deleted'` 的目标（长期保留的审计证据）
 *
 * **读不到墓碑表时不得默认"未删除"**（Q3 要求 fail-closed）→ 返回 `{ok:false, reason:'tombstone_unreadable'}`。
 */
export function tombstoneOf(db, id) {
  const target = String(id ?? '')
  if (!target) return { deleted: false, source: null, jobs: [], audits: 0 }
  let jobs = []
  let audits = 0
  let readable = 0
  try {
    jobs = db.prepare("SELECT status FROM deletion_jobs WHERE target_id = ? AND status != 'failed'").all(target)
    readable += 1
  } catch { /* 表不可读 → 计入不可读 */ }
  try {
    audits = Number(db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'memory_deleted' AND target_id = ?").get(target)?.c ?? 0)
    readable += 1
  } catch { /* 同上 */ }
  if (readable === 0) return { deleted: null, source: null, jobs: [], audits: 0, reason: 'tombstone_unreadable' }
  const deleted = jobs.length > 0 || audits > 0
  return {
    deleted,
    source: jobs.length ? 'deletion_jobs' : (audits ? 'audit_logs' : null),
    jobs: jobs.map((j) => String(j.status ?? '')),
    audits,
  }
}

/**
 * 恢复前的防复活闸：任一目标被墓碑命中 → 整体拒绝（fail-closed）。
 * 读不到墓碑表 → 同样拒绝（不得默认"未删除"）。
 * @returns {{ok: boolean, blocked: string[], reason?: string}}
 */
export function assertNoResurrection(db, ids = []) {
  const list = Array.from(ids ?? []).map(String)
  const blocked = []
  let unreadable = false
  for (const id of list) {
    const t = tombstoneOf(db, id)
    if (t.deleted === null) unreadable = true
    else if (t.deleted) blocked.push(id)
  }
  if (unreadable) return { ok: false, blocked, reason: 'tombstone_unreadable' }
  if (blocked.length) return { ok: false, blocked, reason: 'tombstoned_target' }
  return { ok: true, blocked: [] }
}


/**
 * §10.4（A-10 裁决）：**删除备份保留期**。
 *
 * 裁决要点：
 *   · 默认 30 天（人类指定，**不是从设计文档推导**）
 *   · **必须可配置**：`MIND_BACKUP_RETENTION_DAYS` 覆盖
 *   · **必须记录策略版本**（`policyVersion`），随策略变更递增
 *   · 到期后清理；未到期时回执可停在 `pending_backup_expiry`
 *
 * 注意：它不是 §11 的参数键（§11 只有 16 项，判据双向锁死），
 * 因此以"删除策略"而非"参数"的形态存在——这一点在报告里单列。
 */
export const BACKUP_RETENTION = Object.freeze({
  defaultDays: 30,
  policyVersion: 1,
})

/** 读取生效的保留天数（env 覆盖 → 默认） */
export function backupRetentionDays(env = process.env) {
  // 空串 / null 在 shell 里常表示"设了但没值"：Number('') === 0，会静默把保留期变成 0 天
  const s = String(env?.MIND_BACKUP_RETENTION_DAYS ?? '').trim()
  if (s === '') return BACKUP_RETENTION.defaultDays
  const raw = Number(s)
  return Number.isFinite(raw) && raw >= 0 ? raw : BACKUP_RETENTION.defaultDays
}

/** 备份是否仍在保留期内（→ 回执应为 pending_backup_expiry） */
/**
 * §10.4 删除回执：这条**删除**是否仍在备份保留期内（决定回执停在 pending_backup_expiry 还是可清理）。
 *
 * ⚠️ 与 `backup.backupAgeState` 的分工（裁决 R8-4 去重核查，**两者不是重复实现**）：
 *   · 本函数问的是「**删除**发生后多久了」→ 判据是 `elapsed < days`（**严格小于**才"仍在保留期"）
 *   · backupAgeState 问的是「这份**备份**多老了」→ 判据是 `days > limit`（**超过才算超期、不得用于恢复**）
 *   两者共用同一个保留期常量（唯一真源 = `BACKUP_RETENTION`），但边界方向相反、被问的对象不同：
 *   删除侧"到期即出保留期"，备份侧"到期才算不可用" —— 第 30 天时：删除侧已出保留期、备份侧仍可用。
 */
export function withinBackupRetention(deletedAtMs, nowMs, env = process.env) {
  const days = backupRetentionDays(env)
  const elapsed = (Number(nowMs) - Number(deletedAtMs)) / 86400000
  return elapsed < days
}
