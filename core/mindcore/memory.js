/**
 * Mind Core 首版 · 记忆治理、原子写入与检索
 *
 * 治理（裁决）：模型输出只是**候选**；由本地规则决定是否写入。
 * 原子性：业务写入（memories）+ 审计 + 幂等成功终态在**同一事务**内提交（runIdempotent 两阶段）。
 */
import { randomUUID } from 'node:crypto'
import { runIdempotent, inspect, beginOperation, completeOperation } from './idempotency.js'
import * as audit from './audit.js'

export const MEMORY_MIN_CHARS = 4
export const MEMORY_MAX_CHARS = 4000
export const DEFAULT_SENSITIVITY = 'normal'
export const DEFAULT_CLOUD_POLICY = 'allow'
// D1/N-2：敏感度→云策略**只能**来自 core/security.js（唯一真相源），不得自造映射
import { CLOUD_POLICY_BY_SENSITIVITY, deriveCloudPolicy, REDACTED } from '../security.js'

export { CLOUD_POLICY_BY_SENSITIVITY, deriveCloudPolicy, REDACTED }

export class MemoryError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'MemoryError'
    this.code = code
    Object.assign(this, extra)
  }
}

/** 敏感内容启发式：先做归一化（全角→半角、去分隔符），再多形态识别；宁可多脱敏 */
export function detectSensitivity(text) {
  const raw = String(text ?? '')
  const norm = raw.normalize('NFKC')
  // 归一化：去掉数字串里的常见分隔符（空格 - . _ / ( )），便于识别分段书写
  const digits = norm.replace(/[\s\-._/()（）]/g, '')

  // 凭据：措辞 + 形态（含裸 JWT）
  if (/(api[\s_-]?key|access[\s_-]?key|secret|password|passwd|token|credential|密钥|口令|密码|凭据)/i.test(norm)) return 'restricted'
  if (/\b(sk|pk|ghp|xox[baprs])[-_][A-Za-z0-9._-]{8,}/i.test(norm)) return 'restricted'
  if (/\bBearer\s+[A-Za-z0-9._-]{10,}/i.test(norm)) return 'restricted'
  if (/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(norm)) return 'restricted'  // JWT

  // 证件类
  if (/[0-9]{17}[0-9Xx]/.test(digits)) return 'personal'                       // 18 位身份证
  if (/(?<![0-9])[0-9]{15}(?![0-9])/.test(digits)) return 'personal'           // 15 位旧证
  if (/(?<![0-9])[0-9]{16,19}(?![0-9])/.test(digits)) return 'personal'        // 银行卡
  if (/(?<![0-9])[0-9]{3}[-.\s]?[0-9]{2}[-.\s]?[0-9]{4}(?![0-9])/.test(norm)) return 'personal'  // SSN
  if (/\b[A-Z]{1,2}[0-9]{7,8}\b/.test(norm)) return 'personal'                 // 护照
  if (/(京|津|沪|渝|冀|豫|云|辽|黑|湘|皖|鲁|新|苏|浙|赣|鄂|桂|甘|晋|蒙|陕|吉|闽|贵|粤|青|藏|川|宁|琼)[A-Z][A-Z0-9]{5}/.test(norm)) return 'personal' // 车牌

  // 联系方式
  if (/(?:\+?86)?1[3-9][0-9]{9}/.test(digits)) return 'personal'
  if (/[^\s@]{1,64}\s*@\s*[A-Za-z0-9\u00A1-\uFFFF-]+(\.[A-Za-z0-9\u00A1-\uFFFF-]+)+/.test(norm)) return 'personal'  // 邮箱（含中文/非 ASCII 域名）

  // 地址（中英）；F-7：单独的"室"易把"会议室3楼305"误判，要求出现门牌语境
  if (/(住址|地址|住在|家住|家在|门牌|小区|号楼|单元室|街道|巷|号院|栋)/.test(norm)) return 'personal'
  if (/(号楼|单元|栋)\s*\d*\s*(室|号)/.test(norm)) return 'personal'
  if (/(省|市|区|县).{0,20}(路|街|道|巷|号)/.test(norm)) return 'personal'
  if (/\b\d+\s+[A-Za-z][A-Za-z\s]{2,}(street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct|place|pl|way)\b/i.test(norm)) return 'personal'
  if (/\b(apt|apartment|suite|unit|floor|fl)\s*\.?\s*\d+/i.test(norm)) return 'personal'
  if (/(我叫|姓名|名字是)/.test(norm) && /(省|市|区|县|路|街|号)/.test(norm)) return 'personal'

  return 'normal'
}

/** 应用边界归一化：security.js 登记的 public 与 DDL 枚举不一致，统一折成 normal（allow） */
export function normalizeSensitivity(value) {
  const v = String(value ?? DEFAULT_SENSITIVITY)
  return v === 'public' ? 'normal' : v
}

/** 本地治理规则：返回 {accept, reason}；不依赖模型自我判断 */
export function governCandidate(candidate = {}) {
  const raw = String(candidate.text ?? '')
  // N-5/D-7/F-8：剔除全部不可见字符（零宽、方向、软连字符、变体选择符、填充符、tag、蒙古/藏文元音符等）
  const INVISIBLE = /[\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\u00AD\uFFA0\u0000-\u001F\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu
  const visible = raw.replace(INVISIBLE, '').trim()
  const codePoints = [...visible].length
  if (codePoints < MEMORY_MIN_CHARS) return { accept: false, reason: 'too_short' }
  if (codePoints > MEMORY_MAX_CHARS) return { accept: false, reason: 'too_long' }
  if (candidate.sensitivity === 'restricted') return { accept: false, reason: 'sensitive' }
  if (/\b(api[_-]?key|password|secret)\b\s*[:=]/i.test(visible)) return { accept: false, reason: 'contains_credential' }
  return { accept: true, reason: 'ok' }
}

function memoryRow({ id, text, now, tags, operationId }) {
  const at = new Date(now).toISOString()
  // D1/N-2：档位只接受 security.js 登记值；未登记即报错（fail-closed，不静默降级）
  // F-3：调用方没显式给档位时，写入侧自己判敏感度（否则直接调 writeMemory 会以 normal/allow 落库）
  const requested = normalizeSensitivity(tags?.sensitivity ?? detectSensitivity(text))
  const policy = deriveCloudPolicy(requested)
  if (policy === undefined) {
    throw new MemoryError('E_MEMORY_SENSITIVITY', `未登记的敏感度档位：${String(requested)}`)
  }
  const sensitivity = requested
  return {
    id,
    operation_id: operationId ?? null,
    memory_type: 'semantic',
    gist: text.slice(0, 200),
    detail: text,
    quote: text.slice(0, 200),
    epistemic_status: 'observed',
    origin: 'heard',
    confidence: 0.8, importance: 0.6,
    s_strength: 1, memory_strength: 0.8, r_strength: 0.8,
    status: 'active',
    sensitivity,
    cloud_policy: policy,
    scope_type: tags?.scopeType ?? 'global',
    occurred_at: at, created_at: at, updated_at: at,
  }
}

/** D3：问句不得当作事实落库（否则会把真实事实挤出检索窗口） */
export function isQuestion(text) {
  const s = String(text).trim()
  if (!s) return false
  if (/[?？]\s*$/.test(s)) return true
  // 疑问词出现在句中同样算问句（如「我平时喜欢喝什么饮品」）
  if (/(什么|为什么|怎么|怎样|如何|哪些|哪个|哪种|多少|多久|是否|有没有|吗|呢)/.test(s)) return true
  // 试用发现：不带问号的正反问句（"我通勤远不远"）与 A 不 A 形式不会被上面命中，却被当成事实写进库。
  // 第 12 轮核验："我适合不适合跑步" 时单字正则漏判——正反问的重复部分是**词**，不一定是单字。
  if (/([\u4e00-\u9fa5]{1,3})不\1/.test(s)) return true
  if (/([\u4e00-\u9fa5]{1,3})没\1/.test(s)) return true
  return false
}

/**
 * 试用发现：祈使/请求（"推荐一部科幻电影""帮我把这个记下来"）同样不是关于用户的事实，
 * 存进库只会变成垃圾记忆、挤占检索窗口。这里只认**明确的请求动词**，避免误伤普通陈述。
 */
export function isRequest(text) {
  const s = String(text).trim()
  if (!s) return false
  // 第 12 轮核验："讲座结束后我习惯去散步" 被裸"讲"误判为请求，导致该存的事实漏存。
  // 两条收紧：①只认明确的请求短语（讲个/讲一下/写一段…），不认裸动词；
  //          ②句首 6 字内出现第一人称 → 视为陈述，不是请求。
  const REQUEST = /^(请|帮我|帮忙|给我|替我|告诉我|推荐|介绍|翻译|生成|总结|列一?下|列个|找一?个|找一个|来一?个|讲一?个|讲个|讲一?下|说说看|说一?下|写一?个|写一?段|算一?下)/
  if (!REQUEST.test(s)) return false
  // 明确对助手发出的请求（帮我/给我/替我/请/告诉我）优先，不受第一人称守卫影响
  if (/^(帮我|帮忙|给我|替我|告诉我|请(?!我))/.test(s)) return true
  // 第 13 轮核验："推荐我几本历史书" 里的"我"是**请求的宾语**，不是主语，不能被守卫拦下。
  // 只对"可带人称宾语"的动词放行；"请我吃饭"这类仍按陈述处理。
  if (/^(推荐|介绍|告诉|教|帮|给|送)我/.test(s)) return true
  if (/^.{0,6}(我|俺)/.test(s)) return false
  return true
}

/** D3：同一内容已有 active 记忆则不重复写入 */
export function findDuplicate(db, text) {
  return db.prepare(`SELECT id FROM memories WHERE status='active' AND detail=? LIMIT 1`).get(String(text).trim()) ?? null
}

/**
 * 写入一条记忆（幂等）。治理拒绝时不写业务数据，但幂等记录标记 rejected。
 * @returns {{status:'succeeded'|'rejected'|'duplicate'|'in_progress', memoryId?:string, reason?:string}}
 */
export function writeMemory(db, options = {}) {
  const {
    operationId = randomUUID(), text = '', tags = {}, now = Date.now(),
    resultRef = null, auditModule = audit,
  } = options

  const candidate = { text, sensitivity: tags.sensitivity }
  const verdict = governCandidate(candidate)

  if (!verdict.accept) {
    const begun = runIdempotentReject(db, { operationId, reason: verdict.reason, now })
    return { status: 'rejected', reason: verdict.reason, ...begun }
  }

  const memoryId = `mem-${randomUUID()}`
  const row = memoryRow({ id: memoryId, text: String(text).trim(), now, tags, operationId })
  const keys = Object.keys(row)

  const out = runIdempotent(db, {
    operationId, now, audit: auditModule, at: new Date(now).toISOString(),
    action: 'mc:memory_write',
    payload: `memory=${memoryId}`,
    // F-07：审计按字段关联目标对象与操作者，而不是只能靠 payload 字符串匹配
    targetType: 'memory',
    targetId: memoryId,
    actor: 'mindcore',
    resultRef: resultRef ?? `memory:${memoryId}`,
  }, (tx) => {
    tx.run(
      `INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
      ...keys.map((k) => row[k]),
    )
    return memoryId
  })
  if (out.status === 'succeeded') return { status: 'succeeded', memoryId, auditId: out.auditId }
  const ref = out.row?.result_ref ?? null; return { status: out.status, memoryId: ref ? String(ref).replace(/^memory:/, '') : null }
}

/** 治理拒绝：写一条 rejected 终态（不写业务数据），保持幂等语义 */
function runIdempotentReject(db, { operationId, reason, now }) {
  const begun = beginOperation(db, { operationId, at: new Date(now).toISOString() })
  if (begun.outcome !== 'created') return { outcome: begun.outcome }
  completeOperation(db, { operationId, status: 'rejected', errorCode: `governance_${reason}`, at: new Date(now).toISOString() })
  return { outcome: 'created' }
}

/** 查询分词：ASCII 词 + 中文二元组（足够首版用，不引入分词依赖） */
export function tokenize(query) {
  const s = String(query).trim()
  if (!s) return []
  const ascii = s.match(/[A-Za-z0-9_]+/g) ?? []
  const cjkRuns = s.match(/[\u4e00-\u9fa5]+/g) ?? []
  const grams = []
  for (const run of cjkRuns) {
    if (run.length >= 2) {
      for (let i = 0; i + 2 <= run.length; i += 1) grams.push(run.slice(i, i + 2))
    } else {
      grams.push(run)
    }
  }
  return [...new Set([...ascii, ...grams])]
}

/**
 * 确定性检索（F-06/F-08）：分词后 OR 匹配 gist/detail；
 * 排序 = 命中分词数 DESC（相关度代理）→ updated_at DESC → id ASC（保证平局可重复）。
 * 说明：这是关键词命中数排序，**不是** v4.1 的 FTS5 BM25 relevance；该简化需在交付文档中声明。
 */
export function searchMemories(db, options = {}) {
  const { query = '', limit = 5, excludeBlocked = false } = options
  const q = String(query).trim()
  if (!q) throw new MemoryError('E_MEMORY_EMPTY_QUERY', '检索词不能为空')
  if (!Number.isInteger(limit) || limit <= 0) throw new MemoryError('E_MEMORY_BAD_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)
  const tokens = tokenize(q)
  if (tokens.length === 0) return []
  const like = (t) => `%${t.replace(/[%_\\]/g, (m) => `\\${m}`)}%`
  const clause = tokens.map(() => `(gist LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\')`).join(' OR ')
  const params = tokens.flatMap((t) => [like(t), like(t)])
  const score = tokens.map(() => `(CASE WHEN gist LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END)`).join(' + ')
  const scoreParams = tokens.flatMap((t) => [like(t), like(t)])
  // D-5：被 egress 拦截的档位在**SQL 层**排除，避免它们先占满 LIMIT 再把可用事实挤空
  const blockedClause = excludeBlocked
    ? " AND COALESCE(cloud_policy,'allow') NOT IN ('confirm','deny')"
    : ''
  return db.prepare(
    `SELECT id, gist, detail, sensitivity, updated_at, (${score}) AS hits FROM memories
      WHERE status='active' AND COALESCE(cloud_policy,'allow') <> 'deny'${blockedClause} AND (${clause})
      ORDER BY hits DESC, updated_at DESC, id ASC LIMIT ?`,
  ).all(...scoreParams, ...params, limit).map((r) => ({ id: r.id, gist: r.gist, detail: r.detail, sensitivity: r.sensitivity, updatedAt: r.updated_at, hits: r.hits }))
}

/**
 * 最近 N 条可用记忆（仅供问句在“关键词零命中”时做有界回退；仍排除被拦截档位）。
 *
 * 试用驱动：问句“我平时喝什么茶？”与记忆“我喜欢喝龙井茶”没有共同关键词，关键词检索必然 0 命中，
 * 导致“重启后回忆”实际失效。回退只作用于问句、且仅在 0 命中时触发；命中时行为不变。
 */
export function recentMemories(db, options = {}) {
  const { limit = 3, excludeBlocked = true } = options
  if (!Number.isInteger(limit) || limit <= 0) throw new MemoryError('E_MEMORY_BAD_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)
  // P2（试用核验）：拦截档的判据是 **cloud_policy**（allow/redact/confirm/deny），不是 sensitivity（normal/personal/sensitive/restricted）。
  // 上一版用 sensitivity 比对 'confirm'/'deny' 永远不命中，导致确认档记忆先占满名额，再被上下文层丢弃，旧可用记忆仍进不了 prompt。
  const policyClause = excludeBlocked
    ? " AND COALESCE(cloud_policy,'allow') NOT IN ('confirm','deny')"
    : " AND COALESCE(cloud_policy,'allow') <> 'deny'"
  return db.prepare(
    `SELECT id, gist, detail, sensitivity, cloud_policy, updated_at FROM memories
      WHERE status='active'${policyClause}
      ORDER BY updated_at DESC, id ASC LIMIT ?`,
  ).all(limit).map((r) => ({
    id: r.id, gist: r.gist, detail: r.detail, sensitivity: r.sensitivity,
    cloudPolicy: r.cloud_policy, updatedAt: r.updated_at, hits: 0,
  }))
}

/**
 * 云策略 → 外发处理：
 *   allow  → 原文
 *   redact → 片段脱敏
 *   confirm/deny → **一律不外发**（首版没有审批闸；D2：sensitive 档不得原文进 prompt）
 */
const EGRESS_RULE = { allow: 'raw', redact: 'redact', confirm: 'block', deny: 'block' }

export function egressOf(sensitivity) {
  return EGRESS_RULE[deriveCloudPolicy(sensitivity) ?? 'deny'] ?? 'block'
}

/** 把检索结果拼成上下文（供回复使用）；按云策略脱敏/剔除 */
export function buildContext(memories = []) {
  if (!memories.length) return '（没有检索到相关记忆）'
  const lines = []
  for (const [i, m] of memories.entries()) {
    const rule = egressOf(m.sensitivity)
    if (rule === 'block') continue
    const content = rule === 'raw' ? m.gist : redactText(m.gist)
    lines.push(`${i + 1}. ${content}`)
  }
  return lines.length ? lines.join('\n') : '（没有检索到相关记忆）'
}

/**
 * F-01：检测与脱敏必须共享同一归一化。
 * 做法：找出"由数字与分隔符组成的长串"，归一化后按位数分类，命中即整段遮盖。
 */
const DIGIT_RUN = /[0-9０-９][0-9０-９\s\-－·．.（）()]{6,}[0-9０-９]/g

function toHalfWidthDigits(s) {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
}

/** 归一化后的纯数字串（去掉分隔符与全角） */
const digitsOf = (s) => toHalfWidthDigits(s).replace(/[\s\-－·．.（）()]/g, '')

function maskDigitRuns(text) {
  return String(text ?? '').replace(DIGIT_RUN, (run) => {
    const d = digitsOf(run)
    const hasSep = /[\s\-－·．.（）()]/.test(run.trim())
    const isPhone = /^(?:\+?86)?1[3-9][0-9]{9}$/.test(d)
    // 身份证：18 位且第 7–10 位是合理出生年（19xx/20xx）；15 位同理取第 7–8 位
    const idYear18 = Number(d.slice(6, 10))
    const idYear15 = Number(`19${d.slice(6, 8)}`)
    const isId18 = /^[0-9]{17}[0-9Xx]$/.test(d) && idYear18 >= 1900 && idYear18 <= 2099
    const isId15 = /^[0-9]{15}$/.test(d) && idYear15 >= 1900 && idYear15 <= 2099
    // 卡号：16–19 位且以常见 BIN 开头（3/4/5/6），避免把 18 位订单号当卡号
    const isCard = /^[0-9]{16,19}$/.test(d) && /^[3456]/.test(d)
    // SSN：必须带分隔符（否则 13 位时间戳会被切）
    const isSsn = hasSep && /^[0-9]{9}$/.test(d)
    return (isPhone || isId18 || isId15 || isCard || isSsn) ? REDACTED : run
  })
}

/** 脱敏片段：只遮盖敏感片段，保留其余可用信息（否则整条记忆变成［已脱敏］，模型无从回答） */
const REDACT_SPANS = [
  // 手机（含分隔符）：必须**独占**数字串，否则会从 13 位时间戳里切出 11 位
  /(?<![0-9])(?:\+?86[\s\-－]?)?1[3-9][0-9](?:[\s\-－]?[0-9]{4}){2}(?![0-9])/g,
  // 邮箱：允许 @ 前后有空格，允许全角 ＠
  /[^\s@＠]{1,64}\s*[@＠]\s*[A-Za-z0-9\u00A1-\uFFFF-]+(\.[A-Za-z0-9\u00A1-\uFFFF-]+)+/g,
  /(?<![0-9])[0-9]{3}[-.\s][0-9]{2}[-.\s][0-9]{4}(?![0-9])/g,                    // SSN（必须带分隔符）
  /\b[A-Z]{1,2}[0-9]{7,8}\b/g,                                                    // 护照
  /(京|津|沪|渝|冀|豫|云|辽|黑|湘|皖|鲁|新|苏|浙|赣|鄂|桂|甘|晋|蒙|陕|吉|闽|贵|粤|青|藏|川|宁|琼)[A-Z][A-Z0-9]{5}/g, // 车牌
  /(住在|家住|家在|住址|地址)[^，。；;,.!?！？]{1,24}/g,                          // 住址短语
  /(省|市|区|县)[^，。；;]{0,12}(路|街|道|巷|号院)[^，。；;]{0,12}/g,             // 结构化地址
  // 英文地址：42 Baker Street / at 10 Downing St / Apt 5
  /\b\d{1,5}\s+[A-Za-z][A-Za-z\s]{2,24}\b(street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct|place|pl|way)\b/gi,
  /\b(apt|apartment|suite|unit|floor|fl)\s*\.?\s*\d+[A-Za-z]?\b/gi,
]

export function redactText(text) {
  let s = String(text ?? '')
  for (const re of REDACT_SPANS) s = s.replace(re, REDACTED)
  // 归一化后再兜一遍：分隔书写、全角数字等形态
  return maskDigitRuns(s)
}

/** 按云策略脱敏任意检索结果（供 recall 等对外输出使用，避免只有 buildContext 一处生效） */
export function redactHits(memories = []) {
  // D2：confirm 与 deny 一律不外发（首版无审批闸）；allow 原文；redact 片段遮盖
  return memories
    .map((m) => ({ ...m, policy: deriveCloudPolicy(m.sensitivity) ?? 'deny', rule: egressOf(m.sensitivity) }))
    .filter((m) => m.rule !== 'block')
    .map((m) => (m.rule === 'raw'
      ? m
      : { ...m, gist: redactText(m.gist), detail: redactText(m.detail), redacted: true }))
}

export { inspect }
export default Object.freeze({ writeMemory, searchMemories, governCandidate, buildContext, MemoryError })
