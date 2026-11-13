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
  // NFKC 把全角数字/字母折成半角，再去掉数字串里的空格/-/./_
  const norm = raw.normalize('NFKC')
  const digits = norm.replace(/[\s\-._]/g, '')

  // 凭据：字面词 + 常见密钥形态（sk-、token=、Bearer …）
  if (/(api[\s_-]?key|access[\s_-]?key|secret|password|passwd|token|credential|密钥|口令|密码)/i.test(norm)) return 'restricted'
  if (/\b(sk|pk|ghp|xox[baprs])[-_][A-Za-z0-9._-]{8,}/i.test(norm)) return 'restricted'
  if (/\bBearer\s+[A-Za-z0-9._-]{10,}/i.test(norm)) return 'restricted'

  // 身份证：15 位 / 18 位（含 X），允许带空格与分隔符，允许前缀字母（工号G…）
  if (/[0-9]{17}[0-9Xx]/.test(digits)) return 'personal'
  if (/(?<![0-9])[0-9]{15}(?![0-9])/.test(digits)) return 'personal'

  // 银行卡：16–19 位
  if (/(?<![0-9])[0-9]{16,19}(?![0-9])/.test(digits)) return 'personal'

  // 手机号：可带 +86 / 分隔符
  if (/(?:\+?86)?1[3-9][0-9]{9}/.test(digits)) return 'personal'

  // 邮箱
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(norm)) return 'personal'

  // 住址 / 姓名+地址
  if (/(住址|地址|住在|家住|家在|门牌|小区|号楼|单元|室)/.test(norm)) return 'personal'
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
  // N-5/D-7：剔除全部不可见字符（零宽、方向、软连字符、变体选择符、填充符、tag chars）
  const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u00AD\u180E\u3164\u0000-\u001F\u{E0000}-\u{E007F}]/gu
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
  const requested = normalizeSensitivity(tags?.sensitivity)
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
  return /(什么|为什么|怎么|怎样|如何|哪些|哪个|是否|吗|呢)\s*$/.test(s)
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

/** 确定性检索：分词后 OR 匹配 gist/detail，按命中分词数与更新时间排序 */
export function searchMemories(db, options = {}) {
  const { query = '', limit = 5 } = options
  const q = String(query).trim()
  if (!q) throw new MemoryError('E_MEMORY_EMPTY_QUERY', '检索词不能为空')
  if (!Number.isInteger(limit) || limit <= 0) throw new MemoryError('E_MEMORY_BAD_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)
  const tokens = tokenize(q)
  if (tokens.length === 0) return []
  const like = (t) => `%${t.replace(/[%_\\]/g, (m) => `\\${m}`)}%`
  const clause = tokens.map(() => `(gist LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\')`).join(' OR ')
  const params = tokens.flatMap((t) => [like(t), like(t)])
  return db.prepare(
    `SELECT id, gist, detail, sensitivity, updated_at FROM memories
      WHERE status='active' AND COALESCE(cloud_policy,'allow') <> 'deny' AND (${clause})
      ORDER BY updated_at DESC LIMIT ?`,
  ).all(...params, limit).map((r) => ({ id: r.id, gist: r.gist, detail: r.detail, sensitivity: r.sensitivity, updatedAt: r.updated_at }))
}

/** 把检索结果拼成上下文（供回复使用）；D1：按云策略脱敏/剔除 */
export function buildContext(memories = []) {
  if (!memories.length) return '（没有检索到相关记忆）'
  const lines = []
  for (const [i, m] of memories.entries()) {
    const policy = deriveCloudPolicy(m.sensitivity) ?? 'deny'   // 未登记档位 fail-closed
    if (policy === 'deny') continue
    const content = policy === 'allow' ? m.gist : REDACTED
    lines.push(`${i + 1}. ${content}`)
  }
  return lines.length ? lines.join('\n') : '（没有检索到相关记忆）'
}

/** 按云策略脱敏任意检索结果（供 recall 等对外输出使用，避免只有 buildContext 一处生效） */
export function redactHits(memories = []) {
  return memories
    .map((m) => ({ ...m, policy: deriveCloudPolicy(m.sensitivity) ?? 'deny' }))
    .filter((m) => m.policy !== 'deny')
    .map((m) => (m.policy === 'allow'
      ? m
      : { ...m, gist: REDACTED, detail: REDACTED, redacted: true }))
}

export { inspect }
export default Object.freeze({ writeMemory, searchMemories, governCandidate, buildContext, MemoryError })
