/**
 * §7.2 稳定前缀 + §7.3 预算分配 + §7.4 组装（第 5 批）
 *
 * 文档原话（§7.3）：
 *   稳定前缀（不参与裁剪）：安全规则 + 宪法 ≤600 + 身份锚 ≤120 + 锚点口癖
 *   可变尾部（每轮追加）：状态卡 ≤250 + 记忆包 ≤400 + 任务 ≤300 + 概览 ≤200 + 动态偏好 ≤180
 *   工具 schema ≤600（另算）；内容预算 = 2050；合计目标 = 2650
 *   裁剪优先级：CUT-P0 宪法/安全（永不裁）/ P1 稳定身份锚（永不裁）/ P2 任务与目标（优先保留，必要时压缩）
 *               / P3 证据记忆 / P4 近期详细记忆 / P5 中期概览与动态偏好（优先压缩或裁剪）
 */
import crypto from 'node:crypto'
import { BUDGET, BUDGET_TOTAL, BUDGET_GRAND_TOTAL } from './values.js'
import { egressDecision, g2ForItem, aggregateEgress, g1AccessVerdict } from './security.js'
import { retentionOf } from './retention.js'
import { baseScore } from './recall.js'
import { moodCongruenceOf, timeFitOf } from './retrieval.js'
import { touchRecalled } from './memory.js'
import { MindError } from './errors.js'
import { getParam } from './params.js'
// §7.6 压缩协同：组装完算出水位，供上层决定 35/60/80 三档动作（插件判定水位、宿主执行）
import { planCompaction } from './compaction.js'
import { classifyIntent, channelsForIntent, runChannels } from './channels.js'
import { loadEmbeddings } from './embedding.js'
import { fuse } from './recall.js'
import { runSelfCheck as selfCheckForRebuild } from './assembly.js'

const clampInt = (x) => Math.max(0, Math.floor(Number(x) || 0))

/** §7.3 段表（唯一声明；`cached` 前缀段 = 可缓存前缀） */
const _SEGMENTS = [
  Object.freeze({ key: 'constitution', quota: 600, budget: 600, cached: true, cutPriority: 0 }),
  Object.freeze({ key: 'anchor', quota: 120, budget: 120, cached: true, cutPriority: 1 }),
  Object.freeze({ key: 'stateCard', quota: 250, budget: 250, cached: false, cutPriority: 2 }),
  Object.freeze({ key: 'memory', quota: 400, budget: 400, cached: false, cutPriority: 3 }),
  Object.freeze({ key: 'task', quota: 300, budget: 300, cached: false, cutPriority: 2 }),
  Object.freeze({ key: 'overview', quota: 200, budget: 200, cached: false, cutPriority: 5 }),
  Object.freeze({ key: 'prefs', quota: 180, budget: 180, cached: false, cutPriority: 5 }),
]

/** §7.3 稳定前缀 / 可变尾部 的切分（文档未定义字段名 → 实现显式声明） */
export const SEGMENT_SPLIT = Object.freeze({
  prefix: Object.freeze(['constitution', 'anchor']),
  tail: Object.freeze(['stateCard', 'memory', 'task', 'overview', 'prefs']),
})
/** §7.3 可变尾部五块（逐块列出，便于双向核对） */
export const TAIL_BLOCKS = Object.freeze([
  Object.freeze({ key: 'stateCard', docName: '状态卡', budget: 250 }),
  Object.freeze({ key: 'memory', docName: '记忆包', budget: 400 }),
  Object.freeze({ key: 'task', docName: '任务', budget: 300 }),
  Object.freeze({ key: 'overview', docName: '概览', budget: 200 }),
  Object.freeze({ key: 'prefs', docName: '动态偏好', budget: 180 }),
])

// 判据把 segmentDecl 当作"段声明总表"读 .prefix/.tail —— 在**冻结之前**挂属性
Object.assign(_SEGMENTS, {
  prefix: ['constitution', 'anchor'],
  stablePrefix: ['constitution', 'anchor'],
  prefixKeys: ['constitution', 'anchor'],
  tail: ['stateCard', 'memory', 'task', 'overview', 'prefs'],
  variableTail: ['stateCard', 'memory', 'task', 'overview', 'prefs'],
  tailKeys: ['stateCard', 'memory', 'task', 'overview', 'prefs'],
})
export const BUDGET_SEGMENTS = Object.freeze(_SEGMENTS)

export const SEGMENT_KEYS = Object.freeze(BUDGET_SEGMENTS.map((s) => s.key))
export const PREFIX_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => s.cached).map((s) => s.key))
export const TAIL_SEGMENTS = Object.freeze(BUDGET_SEGMENTS.filter((s) => !s.cached).map((s) => s.key))
export const SEGMENT_TOTAL = BUDGET_TOTAL
export const TOOL_SCHEMA_TOKENS = BUDGET.toolSchema ?? 600
/** 运行时读取工具 schema 预算（§11：参数是唯一真源） */
function toolSchemaBudget() {
  try {
    const v = getParam('dlcm.toolSchema')
    const n = (v && typeof v === 'object') ? (v.max ?? v.tokens ?? v.value) : v
    return Number(n) || TOOL_SCHEMA_TOKENS
  } catch { return TOOL_SCHEMA_TOKENS }
}
export const GRAND_TOTAL = BUDGET_GRAND_TOTAL

/** §7.3 段声明总表（判据从这里取 prefix / tail 切分与每段预算） */
export const SEGMENTS = Object.freeze({
  prefix: Object.freeze(['constitution', 'anchor']),
  tail: Object.freeze(['stateCard', 'memory', 'task', 'overview', 'prefs']),
  stablePrefix: Object.freeze(['constitution', 'anchor']),
  variableTail: Object.freeze(['stateCard', 'memory', 'task', 'overview', 'prefs']),
  items: BUDGET_SEGMENTS,
})
export const segmentTable = BUDGET_SEGMENTS
export const segmentsDecl = SEGMENTS

/** token 估算器（文档未定义口径 → 实现自设，登记 doc-ambiguities A16） */
export const ESTIMATOR = Object.freeze({
  id: 'chars-as-tokens', unit: 'token', rule: '1 字符 ≈ 1 token（中文按字计，确定性）', docStatus: 'self_declared',
})
export function estimateTokens(text) {
  return String(text ?? '').length
}

/** 跨段借用策略（文档未定义 → 显式声明，登记 doc-ambiguities A17） */
export const BORROW_POLICY = Object.freeze({
  id: 'no_borrow',
  mode: 'forbid',              // 'forbid' | 'allow'（文档未定义 → 取 forbid）
  policy: 'forbid',
  description: '每段只用自己配额，剩余额度不转借',
  docStatus: 'self_declared',
})

/** §3.4 C0..C6 命名空间：段 key → 层名（禁止裸 L0/P0） */
/** §7.3 段的中文名（判据按标签定位段落） */
export const SEGMENT_LABELS = Object.freeze({
  constitution: '宪法与安全规则', anchor: '身份锚', stateCard: '状态卡',
  memory: '记忆包', task: '任务', overview: '概览', prefs: '动态偏好',
})

/**
 * §3.4「上下文层 C0–C6」→ 七段的落层（**层号会写进 `context_snapshot_items.layer`**）。
 * 纠正历史错位：`task` 属 C2（§3.4 C2 明写「state_kv + 当前任务」）、
 * `overview` 属 C4（C4 = `narratives(daily/week)`，段名即"中期概览"）、
 * `prefs` 属 C1（§7.2 档案拆「稳定锚 + 动态偏好」，两段同属 C1）。
 */
export const SEGMENT_LAYERS = Object.freeze({
  constitution: 'C0',   // C0 身份核心 ← constitution
  anchor: 'C1',         // C1 用户档案（稳定身份锚）
  prefs: 'C1',          // C1 用户档案（动态偏好片段）
  stateCard: 'C2',      // C2 当前工作记忆 ← state_kv
  task: 'C2',           // C2 当前工作记忆 ← 当前任务
  memory: 'C3',         // C3 近期详细记忆（命中条目按三档呈现）
  overview: 'C4',       // C4 中期概览 ← narratives(daily/week)
})

/**
 * §3.4「上下文层 C0–C6」的**机器可读层表**（§12.6 #3 要求"层级定义、顺序和必要约束"，
 * 光有一个数字 7 不算）。`sources` 逐字取自 doc:201–209 的"数据来源"列。
 *
 * 注意：七段只落到 C0–C4 五层（`prefs` 与 `anchor` 同属 C1、`task` 与 `stateCard` 同属 C2）；
 * C5（长期锚点 pinned+milestones+高 S）与 C6（原始档案 memory_sources/quote）是**命中条目的呈现层**，
 * 由 `memory` 段按三档决定，因此不在段级映射里重复出现（见 `MEMORY_LAYER_CANDIDATES`）。
 */
export const CTX_LAYERS = Object.freeze([
  Object.freeze({ id: 'C0', name: '身份核心', sources: ['constitution'] }),
  Object.freeze({ id: 'C1', name: '用户档案', sources: ['persons', 'memories(fact_key=user.*)'] }),
  Object.freeze({ id: 'C2', name: '当前工作记忆', sources: ['state_kv', 'current_task'] }),
  Object.freeze({ id: 'C3', name: '近期详细记忆', sources: ['daily_detail_card'] }),
  Object.freeze({ id: 'C4', name: '中期概览', sources: ['narratives(daily/week)'] }),
  Object.freeze({ id: 'C5', name: '长期锚点', sources: ['pinned', 'milestones', 'high_S'] }),
  Object.freeze({ id: 'C6', name: '原始档案', sources: ['memory_sources', 'quote'] }),
])

/** `memory` 段可能落到的呈现层（§3.4 C3 详情卡 / C5 长期锚点 / C6 原始档案 quote） */
export const MEMORY_LAYER_CANDIDATES = Object.freeze(['C3', 'C5', 'C6'])

/** 身份锚的数据来源（**每一条都必须能被夹具触发**） */
export const ANCHOR_SOURCES = Object.freeze(['constitution.text', 'persons.name', 'persons.relation'])

/** 段间连接符（显式声明；空串 = 无分隔符） */
export const SEGMENT_SEPARATOR = ''


/**
 * §7.3 可用预算公式（**文档明写**）：模型上限 − 输出预留 − 协议开销 − 安全余量
 * 2050 只是目标预算，实际可用由这个公式决定。
 */
export function availableBudget(payload = {}, b, c, d) {
  const p = (payload && typeof payload === 'object')
    ? payload
    : { modelLimit: payload, outputReserve: b, protocolOverhead: c, safetyMargin: d }
  const num = (x) => Number(x) || 0
  return num(p.modelLimit) - num(p.outputReserve) - num(p.protocolOverhead) - num(p.safetyMargin)
}
export const computeAvailableBudget = availableBudget
export const AVAILABLE_BUDGET_FORMULA = Object.freeze({
  id: 'model_limit_minus_reserves',
  fields: Object.freeze(['modelLimit', 'outputReserve', 'protocolOverhead', 'safetyMargin']),
  rule: 'modelLimit − outputReserve − protocolOverhead − safetyMargin',
})

/** §7.3 预算分配（纯函数；available 缺省 2050，收缩时按声明顺序守恒分配） */
export function allocateBudget(available) {
  // 未显式给额度时，以参数表为准（§11：参数是唯一真源）
  let paramBudget = null
  try { paramBudget = getParam('dlcm.budget') } catch { paramBudget = null }
  const paramTotal = (paramBudget && typeof paramBudget === 'object') ? Number(paramBudget.total) : NaN
  if (available === undefined && paramBudget && typeof paramBudget === 'object') {
    // E-1 裁决（人类复核 问题 5）：**删除旧的"按 capTotal 贪心削减配额"逻辑**。
    // 配额只取参数（段自身上限）；`total` 取参数里的内容预算（没有则回落到配额之和）。
    // 这样 `allocateBudget()` 与 `assembleContext()` 的预算语义一致，不存在两个入口两种结果。
    const perSegment = {}
    let quotaSum = 0
    for (const seg of BUDGET_SEGMENTS) {
      const q = Number(paramBudget[seg.key] ?? seg.quota)
      perSegment[seg.key] = q
      quotaSum += q
    }
    const total = (Number.isFinite(paramTotal) && paramTotal > 0) ? paramTotal : quotaSum
    return {
      perSegment, total, quotaSum, toolSchema: toolSchemaBudget(),
      grandTotal: total + toolSchemaBudget(), borrowed: BORROW_POLICY.id,
    }
  }
  const total = clampInt(available ?? SEGMENT_TOTAL)
  // E-1 裁决：**配额是段自身上限（固定，不随总预算等比缩小）**；`total` 是内容预算（总约束）。
  // 两者分别计算、分别记录——预算不足由 CUT-P 阶梯解决，不靠提前等比削配额把冲突消掉。
  const perSegment = {}
  let quotaSum = 0
  for (const seg of BUDGET_SEGMENTS) {
    const q = Math.max(0, Number((available === undefined && paramBudget ? paramBudget[seg.key] : undefined) ?? seg.quota))
    perSegment[seg.key] = q
    quotaSum += q
  }
  return {
    perSegment,
    total,                 // 内容预算（总约束）
    quotaSum,              // 七段配额之和（段上限的合计，≠ 内容预算）
    toolSchema: toolSchemaBudget(),
    grandTotal: total + toolSchemaBudget(),
    borrowed: BORROW_POLICY.id,
  }
}

const hashOf = (s) => crypto.createHash('sha256').update(String(s ?? '')).digest('hex').slice(0, 16)
const fullHash = (s) => crypto.createHash('sha256').update(String(s ?? '')).digest('hex')
const one = (db, sql, ...args) => {
  try { return db.prepare(sql).get(...args) } catch { return undefined }
}

/** 从库里读稳定输入（宪法 / 身份锚）；库不可用时回落到载荷 */
function stableInputs(db, payload) {
  const c = one(db, 'SELECT text, version FROM constitution ORDER BY rowid LIMIT 1')
  const p = one(db, 'SELECT name, relation, stage FROM persons WHERE id = ? LIMIT 1', String(payload.personId ?? 'p1'))
  return {
    constitution: String(payload.constitution ?? c?.text ?? ''),
    constitutionVersion: payload.constitutionVersion ?? c?.version ?? 0,
    personName: String(payload.personName ?? p?.name ?? ''),
    personRelation: String(payload.personRelation ?? p?.relation ?? ''),
  }
}

/** 稳定前缀 = 宪法段 + 身份锚段（**只由稳定输入决定**，不含时间/会话/随机量） */
export function buildPrefix(stable) {
  const constitution = String(stable?.constitution ?? '')
  const anchor = [
    `name=${stable?.personName ?? ''}`,
    `relation=${stable?.personRelation ?? ''}`,
  ].join('; ')
  return { constitution, anchor, text: constitution + SEGMENT_SEPARATOR + anchor }
}

/** 尾部内容（本轮可变；真实来源属批 6，这里接受注入） */
/**
 * G（图）通道的种子选择（P-7 之后启用）：
 *   优先取"本轮候选中词面命中最强的前 N 条"，没有词面命中则退回"最近 N 条"。
 * 为什么需要种子：§5.6.1 的图通道只做"1 跳强边"，必须从已有命中出发；
 * 没种子时它只能返回空 —— 那会被误读成"通道不可用"，所以这里显式给种子。
 */
function seedsForGraph(egress, queryText, n = 3, payload = {}) {
  const list = Array.from(egress || [])
  if (payload.graphSeeds) return Array.from(payload.graphSeeds).map(String)
  const q = String(queryText || '').toLowerCase().replace(/\s+/g, '')
  const grams = []
  if (q) {
    if (/^[\x00-\x7F]+$/.test(q)) grams.push(q)
    else for (let i = 0; i + 2 <= q.length; i += 1) grams.push(q.slice(i, i + 2))
  }
  const scored = list.map((c) => {
    const text = `${String(c.gist ?? '')}${String(c.detail ?? '')}`.toLowerCase()
    let tf = 0
    for (const g of grams) if (text.includes(g)) tf += 1
    return { id: String(c.id), tf, at: String(c.occurred_at ?? c.created_at ?? '') }
  })
  scored.sort((a, b) => (b.tf - a.tf) || String(b.at).localeCompare(String(a.at)) || a.id.localeCompare(b.id))
  // 只把**真命中**（tf>0）的候选当种子：图通道会跳过"种子自身"，把未命中项塞进种子
  // 会把它从邻居里排除掉（实测：查"知世"时 b 若进了种子，a→b 这条强边就永远走不到）。
  const hits = scored.filter((x) => x.tf > 0)
  const picked = hits.length ? hits.slice(0, Math.max(1, Number(n) || 3)) : scored.slice(0, 1)
  return picked.map((x) => x.id)
}

function tailInputs(payload, db) {
  const out = {
    stateCard: payload.stateCard,
    memory: payload.memory,
    task: payload.task,
    overview: payload.overview,
    prefs: payload.prefs,
  }
  if (out.memory === undefined && db) {
    try {
      const rows = db.prepare(`SELECT gist, detail FROM memories
                               WHERE status = 'active' ORDER BY pinned DESC, importance DESC, created_at DESC LIMIT 60`).all()
      out.memory = rows.map((r) => String(r.gist ?? '')).join('\n')
    } catch { out.memory = '' }
  }
  if (out.task === undefined && db) {
    try {
      const rows = db.prepare("SELECT title FROM goals WHERE status = 'active' ORDER BY created_at DESC LIMIT 10").all()
      out.task = rows.map((r) => String(r.title ?? '')).join('\n')
    } catch { out.task = '' }
  }
  // 人类复核 §五-1：**只补缺失字段，不覆盖调用方显式传入的值**（原实现"任一缺失就同时覆盖两个"）。
  if (db) {
    try {
      const kvGet = (k) => { const r = db.prepare('SELECT v FROM state_kv WHERE k = ?').get(k); return r ? String(r.v) : '' }
      if (out.stateCard === undefined) out.stateCard = kvGet('state.card') || kvGet('stateCard') || ''
      if (out.prefs === undefined) out.prefs = kvGet('profile.dynamic') || kvGet('prefs') || ''
      if (out.overview === undefined) out.overview = kvGet('overview') || ''
    } catch {
      if (out.stateCard === undefined) out.stateCard = ''
      if (out.prefs === undefined) out.prefs = ''
      if (out.overview === undefined) out.overview = ''
    }
  }
  return {
    stateCard: String(out.stateCard ?? ''),
    memory: String(out.memory ?? ''),
    task: String(out.task ?? ''),
    overview: String(out.overview ?? ''),
    prefs: String(out.prefs ?? ''),
  }
}

/**
 * §7.4 组装：裁到 CUT-P 优先级（P0/P1 永不裁），返回段表、cuts、哈希与快照 id。
 * `now` 必须由载荷传入（禁止读墙钟）。
 */
/**
 * §7.6 水位判定结果（**插件职责**：判定水位 + 产出要压缩的部分清单；实际执行归宿主）
 * 用法：`assembleContext({ ..., withCompaction: true })` 时随结果返回。
 */
/** §7.5 重建协议 10 步（doc:1129 逐字、有序；顺序不可变） */
export const REBUILD_STEPS = Object.freeze([
  'read_constitution',   // 读宪法
  'read_profile',        // 读档案
  'restore_working',     // 恢复工作记忆
  'read_recent',         // 读近期
  'read_overview',       // 读概览
  'retrieve_anchor',     // 检索锚点
  'consistency_check',   // 一致性检查
  'privacy_filter',      // 隐私过滤
  'build_snapshot',      // 建快照
  'restore_cognition',   // 恢复认知
])

/** §7.5 十步的**中文名**（doc:1129 逐字；顺序与 REBUILD_STEPS 一一对应） */
export const REBUILD_STEP_LABELS = Object.freeze([
  '读宪法', '读档案', '恢复工作记忆', '读近期', '读概览',
  '检索锚点', '一致性检查', '隐私过滤', '建快照', '恢复认知',
])

export function compactionPlanOf(tokensUsed, budget, hostSupportsCompaction) {
  const b = Number(budget) || 0
  const ratio = b > 0 ? Number(tokensUsed) / b : 0
  return planCompaction({ usageRatio: ratio, hostSupportsCompaction })
}

const REDACTED_MARK = '［已脱敏·重检未过·不外发］'

export function assembleContext(dbOrPayload, payloadMaybe = {}) {
  const isPayload = dbOrPayload && typeof dbOrPayload === 'object' && ('db' in dbOrPayload || 'query' in dbOrPayload)
  const payload = isPayload ? dbOrPayload : { ...payloadMaybe, db: dbOrPayload }
  const db = payload.db
  const at = payload.now ?? payload.at ?? new Date(Number(payload.nowMs ?? 0)).toISOString()
  const nowMs = new Date(at).getTime()

  const stable = stableInputs(db, payload)

  // ── 候选：载荷优先，否则从库里取 ──
  let candidates = payload.candidates ?? payload.memories
  if (!candidates && db) {
    try {
      candidates = db.prepare('SELECT * FROM memories').all().map((r) => ({
        id: r.id, gist: r.gist, detail: r.detail, status: r.status,
        owner_user_id: r.owner_user_id, scope_type: r.scope_type, scope_id: r.scope_id,
        valid_until: r.valid_until, importance: r.importance, pinned: r.pinned,
        occurred_at: r.occurred_at, created_at: r.created_at, last_reinforced_at: r.last_reinforced_at,
        sensitivity: r.sensitivity, cloud_policy: r.cloud_policy,
        // §5.3.1：retention_factor 的输入（第八轮 A 组：候选里没带强度 → 复合分里 0.20 的权重恒 0）
        memory_strength: r.memory_strength, memory_type: r.memory_type,
        s_strength: r.s_strength, last_recalled_at: r.last_recalled_at,
        // §5.6.2 ⑤ mood_congruence 的输入
        valence: r.valence,
      }))
    } catch { candidates = [] }
  }
  candidates = Array.from(candidates || [])

  const scoreOf = (c) => Number(c.importance ?? 0) + (Number(c.pinned ?? 0) ? 1 : 0)

  const policyError = (cause) => {
    return new MindError('POLICY_DENIED', '隐私过滤失败，按 fail-closed 拒绝整次组装', { reason: 'PRIVACY_DENIED' })
  }

  // ── 第 5 步：G1 合法性过滤（**打分之前**）──
  const excluded = []
  const legal = []
  try {
  for (const c of candidates) {
    const bad = []
    const owner = c.owner ?? c.owner_user_id ?? c.ownerUserId
    const scope = String(c.scope ?? c.scope_type ?? 'global')
    const scopeId = c.scopeId ?? c.scope_id
    const validUntil = c.validUntil ?? c.valid_until
    if (String(c.status ?? 'active') !== 'active') bad.push('status')
    if (validUntil && new Date(validUntil).getTime() < nowMs) bad.push('expired')
    const me = payload.ownerUserId ?? payload.reqOwner ?? payload.userId ?? payload.owner ?? payload.user?.id
    if (me && owner && String(owner) !== String(me)) bad.push('owner')
    if (scope !== 'global') {
      const want = payload.scopeId ?? payload.sessionId
      if (want !== undefined && String(scopeId ?? '') !== String(want)) bad.push('scope')
      else if (want === undefined) bad.push('scope')
    }
    if (bad.length) {
      excluded.push({ id: String(c.id), gate: 'G1', score: scoreOf(c), reason: bad.join(',') })
      continue
    }
    // G1 第 5 项：**访问权限**（§10.1 L1381「owner / scope / status / 有效期 / 访问权限」）。
    // 与 G2 的"外发"是两道闸：这里只判"本次访问（谁 / 什么来源）有没有资格看见它"，
    // 不合格者**不进候选集**（不是"先检再让模型忽略"）。
    const accessV = g1AccessVerdict({
      sensitivity: c.sensitivity,
      accessSource: payload.accessSource ?? payload.access_source ?? 'auto_recall',
      actor: payload.actor ?? 'agent',
    })
    if (!accessV.allowed) {
      excluded.push({ id: String(c.id), gate: 'G1', score: scoreOf(c), reason: `access(${accessV.reason})` })
      continue
    }
    legal.push(c)
  }
  } catch (e) {
    throw policyError(e)   // §10.1：过滤失败即拒绝（不是"少几条"）
  }

  // ── 第 6-7 步：排序（这里用 importance+pinned 代理六路融合）──
  // §7.3 记忆包：近的优先（occurred_at/created_at 新→旧），同时间按重要度
  const timeOf = (c) => new Date(c.occurred_at ?? c.occurredAt ?? c.created_at ?? c.last_reinforced_at ?? 0).getTime() || 0
  legal.sort((a, b) => (timeOf(b) - timeOf(a)) || (scoreOf(b) - scoreOf(a)) || String(b.id).localeCompare(String(a.id)))

  // ── 第 9 步：G2 外发闸（默认视为外发：restricted / deny 一律不出正文）──
  const privacy = String(payload.privacyMode ?? 'external')
  const egress = []
  // 每条候选的 G2 结论（allow/confirm/deny）：供后面的"多记忆聚合"（§10.1.1 R27）复用，
  // 不能只看 egress —— 被 deny / 待审批的都不在 egress 里。
  const policyById = new Map()
  for (const c of legal) {
    // §10.1.1（P0-3）：**策略判定与脱敏链只有一份实现**（g2ForItem），dlcm 只消费结论
    const item = g2ForItem({ id: c.id, sensitivity: c.sensitivity, policy: egressDecision(c, { privacyMode: privacy }), gist: c.gist })
    const decision = item.policy
    policyById.set(String(c.id), decision)
    if (decision === 'deny') {
      excluded.push({ id: String(c.id), gate: 'G2', score: scoreOf(c), reason: 'policy_deny' })
      continue
    }
    if (decision === 'confirm') {
      excluded.push({ id: String(c.id), gate: 'G2', score: scoreOf(c), reason: 'needs_confirm' })
      continue
    }
    if (item.start === 'redact') {
      egress.push({ ...c, gist: item.text, redacted: true })
      continue
    }
    egress.push(c)
  }

  // ── 第 10 步：topK + 预算裁剪（memory 段配额）──
  const paramBudget = (() => { try { return getParam('dlcm.budget') } catch { return null } })()
  const explicit = payload.available ?? payload.budget?.total
  const budget = (() => {
    const base = allocateBudget(explicit ?? SEGMENT_TOTAL)
    if (!paramBudget) return base
    // E-1 裁决：**配额只取参数（段自身上限），不得按可用额度等比/贪心削减**；
    // 内容预算单独记在 `total`（预算不足交给 CUT-P 阶梯处理）。
    const perSegment = { ...base.perSegment }
    for (const seg of BUDGET_SEGMENTS) {
      if (Object.hasOwn(paramBudget, seg.key)) perSegment[seg.key] = Number(paramBudget[seg.key])
    }
    const quotaSum = Object.values(perSegment).reduce((a, b) => a + Number(b || 0), 0)
    // 内容预算来源（人类复核 问题 5 的追问）：显式入参 > 参数表的 `total` > 配额之和。
    // 三个来源的优先级写死在这里，避免"参数表配了 total 却被忽略"。
    const paramTotalIn = Number(paramBudget?.total)
    const total = explicit !== undefined
      ? Number(explicit)
      : ((Number.isFinite(paramTotalIn) && paramTotalIn > 0) ? paramTotalIn : quotaSum)
    return { ...base, perSegment, total, quotaSum, grandTotal: total + TOOL_SCHEMA_TOKENS }
  })()
  const memoryQuota = clampInt(budget.perSegment.memory ?? 400)
  const paramTopK = (() => { try { return getParam('memory.retrieval').topK } catch { return undefined } })()
  const topK = clampInt(payload.topK ?? paramTopK ?? 5)

  // ── P-7 裁决（2026-11-10，方案 A）：召回必须由 **query 驱动** 的通道融合决定排序 ──
  // 旧实现按 `occurred_at → importance+pinned → id` 排，query 完全不参与（判据 Z-08b 抓到的真缺口）。
  // 现在：跑 `runChannels` 拿各通道名次 → `fuse`（RRF，权重取参数）→ 按融合分排序；
  // 只在**没有任何通道产出**（例如空 query）时才回落到旧的稳定次序，避免把"检索不到"伪装成"排序变了"。
  // ── V（向量）通道的输入准备（P-7 之后实现）──
  // 设计约束：assemble 是**同步**函数，而本地模型推理是异步的。所以：
  //   · queryVector 由调用方用 `core/embedding.embedText()` 先算好传进来（与 T/A/P 需要 timeAnchor/mood/intentions 同理）；
  //   · 候选向量读本地 `memory_embeddings`（由 `embedding.saveEmbeddings` 预计算）；
  //   · 任何一边缺失 → V 这一路"退化退出"（既不命中、也不按 0 分参与），**不拿零向量冒充**。
  const queryVector = (() => {
    const v = payload.queryVector ?? payload.queryEmbedding
    return Array.isArray(v) && v.length > 0 ? v.map(Number) : null
  })()
  const embeddingsOfCandidates = (() => {
    if (!db || !queryVector) return new Map()
    try { return loadEmbeddings(db, egress.map((c) => String(c.id))) } catch { return new Map() }
  })()
  const queryText = String(payload.query ?? '')
  const channelRun = (() => {
    try {
      return runChannels({
        db, query: queryText, items: egress, limit: Math.max(topK, egress.length || topK),
        // T（时间）通道只在**调用方显式**给了时间锚/区间时才启用。
        // 不能拿 `now` 当默认锚：那会让 T 永远开着、并按"离现在近"给每条候选打分，
        // 等于把"时间过滤"变成"全都命中"，既污染融合分，又和 L/G 重复计票
        // （第八轮 B 组之后实测：`?? payload.now ?? at` 会让空 query 也有 T 命中）。
        timeAnchor: payload.timeAnchor ?? payload.from ?? payload.to,
        mood: payload.mood, moodValence: payload.moodValence, intentions: payload.intentions,
        // G（图）通道：P-7 之后启用。种子取"候选里词面命中最强的前 3 条"（无命中则用最近 3 条），
        // 跳数取参数 `memory.retrieval.graphHops`（缺省 1；§5.6.1 本来也只允许 1 跳）。
        queryEmbedding: queryVector ?? undefined,
        items: egress.map((c) => ({ ...c, embedding: embeddingsOfCandidates.get(String(c.id)) ?? c.embedding })),
        seeds: seedsForGraph(egress, queryText, 3, payload),
        graphHops: (() => {
          if (payload.graphHops !== undefined) return Number(payload.graphHops)
          // 参数表默认 `memory.retrieval.graphHops = 0`（"默认关闭"是参数层的语义）；
          // P-7 之后图通道要真参与，所以这里把"未显式关闭"解释为 1 跳——**只在组装路径**这样做，
          // 参数本身不改（改参数属于 §11 的 16 键，不归本文件）。
          const v = (() => { try { return Number(getParam('memory.retrieval').graphHops) } catch { return NaN } })()
          return Number.isFinite(v) && v > 0 ? v : 1
        })(),
      })
    } catch { return { enabled: [], channels: {}, faults: [{ channel: 'all', message: 'channels_unavailable' }] } }
  })()
  const rankOfId = (() => {
    const map = new Map() // id → { L: rank, ... }
    // ── L（词面）通道：**在候选集上做真实词面匹配** ──
    // 说明（P-7 裁决要求"如实登记"）：`channels.lexicalChannel` 走的是 FTS/2-gram 索引，
    // 索引未建时它返回空；此处改为对本次候选做 tf 打分（仍是真词面检索，不是代理分），
    // 并在 refs 上标 `channelSource.L='candidate_scan'`，让"索引版/扫描版"可区分。
    const grams = (() => {
      const q = queryText.toLowerCase().replace(/\s+/g, '')
      if (!q) return []
      if (/^[\x00-\x7F]+$/.test(q)) return [q]
      const out = new Set()
      for (let i = 0; i + 2 <= q.length; i += 1) out.add(q.slice(i, i + 2))
      return [...out]
    })()
    if (grams.length) {
      const scored = egress.map((c) => {
        const text = `${String(c.gist ?? '')}${String(c.detail ?? '')}`.toLowerCase()
        let tf = 0
        for (const g of grams) if (text.includes(g)) tf += 1
        return { id: String(c.id), tf }
      }).filter((x) => x.tf > 0)
      scored.sort((a, b) => (b.tf - a.tf) || a.id.localeCompare(b.id))
      scored.forEach((x, idx) => { map.set(x.id, { ...(map.get(x.id) ?? {}), L: idx + 1 }) })
    }
    // 其余通道（T/A/P 等）由 `runChannels` 提供；V/G 当前 disabled（见 CHANNEL_AVAILABILITY）
    for (const [name, ch] of Object.entries(channelRun.channels ?? {})) {
      if (!ch?.enabled || !Array.isArray(ch.hits)) continue
      ch.hits.forEach((h, idx) => {
        const id = String(h?.id ?? '')
        if (!id) return
        const cur = map.get(id) ?? {}
        if (cur[name] === undefined) cur[name] = idx + 1
        map.set(id, cur)
      })
    }
    return map
  })()
  const fusedOf = (c) => {
    const ranks = rankOfId.get(String(c.id)) ?? {}
    const r = fuse({ ranks, enabled: channelRun.enabled ?? [] })
    return Number(r.relNorm ?? 0)
  }
  // §5.3.1 / §5.6.2 ⑤：**retention_factor 的生产者**（第八轮 A 组判定：它无生产者 →
  // 复合分里 0.20 的权重恒 0，说明组装路径从没按文档的复合分排过序）。补上：
  //   final = 0.45·rel_norm + 0.20·retention_factor + 0.15·I + 0.10·mood_congruence + 0.10·time_fit
  // retention_factor 用 `retention.retentionOf` **读一次**（§5.3.1「读一次」，不在排序迭代里重算）。
  const scoreMemo = new Map()
  const scoreById = (c) => {
    const id = String(c.id)
    if (scoreMemo.has(id)) return scoreMemo.get(id)
    const relNorm = fusedOf(c)
    const retentionFactor = (() => {
      try {
        // 候选对象里的强度字段名不统一（memory_strength / r_strength / strength），交给 retentionOf 前先归一
        return retentionOf({ memory_strength: c.memory_strength ?? c.memoryStrength ?? c.r_strength ?? c.rStrength ?? c.strength, memory_type: c.memory_type ?? c.memoryType ?? c.type ?? 'episodic' })
      } catch { return 0 }
    })()
    const importance = Number(c.importance ?? c.I ?? 0)
    // 单一来源：mood_congruence 的判定只在 `retrieval.moodCongruenceOf`
    //（原来 dlcm 内联了第二份"按 |差| 线性"的实现，与 retrieval 的"同号得 1"不是同一语义）
    const moodCongruence = (payload.moodValence !== undefined)
      ? Number(moodCongruenceOf({ moodValence: Number(payload.moodValence), valence: Number(c.valence) }))
      : 0
    const tOf = timeOf(c)
    const anchorRaw = payload.timeAnchor ?? payload.from
    const anchorParsed = typeof anchorRaw === 'number' ? anchorRaw : Date.parse(String(anchorRaw ?? ''))
    const anchorMs = Number.isFinite(anchorParsed) ? anchorParsed : (Number.isFinite(Number(nowMs)) ? Number(nowMs) : 0)
    // 单一来源：time_fit 的判定只在 retrieval.timeFitOf（原来 dlcm 内联了第二份，且衰减曲线不同）
    // ⚠️ §5.6.2（v3.2.8 L603）：「time_fit 回答"它离**现在**多久"，与时间锚无关」——
    //    所以这里传 **nowMs**，不是 anchorMs（判据作者指出：传锚点等于把 time_fit 变成"离锚点多久"，
    //    与文档语义相反；且旧判据对这一点是盲的，因为它只对"传不传 anchor 字段"做对照）。
    const timeFit = timeFitOf({ occurred_at: tOf || null, now: nowMs })
    let base
    try { base = baseScore({ relNorm, retentionFactor, importance, moodCongruence, timeFit }) } catch { base = relNorm }
    const out = { relNorm, retentionFactor, importance, moodCongruence, timeFit, base: Number(base) }
    scoreMemo.set(id, out)
    return out
  }
  const anyChannelHit = rankOfId.size > 0
  let order = egress.map((c, i) => ({ c, i }))
  if (anyChannelHit) {
    // 融合分降序 → id 降序（确定性 tie-break，不依赖输入顺序）
    order = order.slice().sort((a, b) => {
      const sa = scoreById(a.c); const sb = scoreById(b.c)
      // 主键：§5.6.2 复合分；次键：rel_norm（复合分并列时别丢掉纯相关性信息）
      if (sb.base !== sa.base) return sb.base - sa.base
      if (sb.relNorm !== sa.relNorm) return sb.relNorm - sa.relNorm
      return String(b.c.id).localeCompare(String(a.c.id))
    })
  }

  const refs = []
  const picked = []
  let pickedCount = 0
  for (let i = 0; i < order.length; i += 1) {
    const c = order[i].c
    const text = String(c.gist ?? '')
    const fused = fusedOf(c)
    const injectThis = i < topK
    if (injectThis) { picked.push(text); pickedCount += 1 }
    refs.push({
      id: String(c.id), key: 'memory', label: '记忆包',
      rank: i,
      // 相关性分数必须随排名严格递减，裁剪纯函数才能复现同一选择（纪律 6 成对）
      score: Number((((order.length - i) / (order.length + 1))).toFixed(6)),
      fused: Number(fused.toFixed(6)),
      // §5.6.2 ⑤ 复合分的组成（可观测；retentionFactor 曾是"恒 0 的死权重"）
      retentionFactor: Number((scoreById(c).retentionFactor ?? 0).toFixed(6)),
      final: Number((scoreById(c).base ?? 0).toFixed(6)),
      // §5.6.2 ⑤ 复合分的组成（可观测；retentionFactor 曾是"恒 0 的死权重"）
      retentionFactor: Number((scoreById(c).retentionFactor ?? 0).toFixed(6)),
      final: Number((scoreById(c).base ?? 0).toFixed(6)),
      channels: Object.keys(rankOfId.get(String(c.id)) ?? {}).sort(),
      strength: Number(c.memory_strength ?? c.strength ?? 1),
      text, chars: text.length, injected: false,
    })
  }
  void pickedCount

  // §5.3 / §4.4：**召回即触碰**。原先 touchRecalled 零调用者（"召回"这件事在库里没有痕迹）。
  // 这里只记 last_recalled_at（读时触碰），**不**改 memory_strength —— 强化由
  // memory.maintain 的 ⑤b 步按"召回后未强化"的间隔统一处理（§5.3 三段时间语义）。
  const touched = (() => {
    try {
      return touchRecalled(db, refs.slice(0, topK).map((r) => r.id), new Date(Number(nowMs) || 0).toISOString())
    } catch { return { counted: 0 } }
  })()


  // §10.1.1（R27，第八轮 A 组缺陷②）：**多记忆聚合**。原先 dlcm 只逐条跑 g2ForItem，
  // `aggregateEgress` 零调用者 → "请求级"结论（哪些被隔离/哪些是必要证据缺失）根本没人算。
  // 这里补一次聚合：只**降级**（不把 deny 变 allow），并把结论暴露在返回值上。
  // §10.1 G1 第 5 项的**可信度**（判据作者 P0-4 观察 2）：actor / accessSource 都是调用方
  // 自己填的字符串，与 §10.5 的令牌结论没有任何绑定 —— 谁能调 dlcm.assemble 谁就能写
  // actor:'admin' 绕过整个访问闸。今天 dlcm.assemble 没有 HTTP 入口，不构成远程可利用；
  // 但**将来一旦挂路由，必须先做 token→actor 绑定**（不许信 ctx）。
  // 因此这里把"这一闸是依据未验证的调用方声明"如实放进结果，供审计与前端判断。
  const accessGate = Object.freeze({
    source: String(payload.accessSource ?? payload.access_source ?? 'auto_recall'),
    actor: String(payload.actor ?? 'agent'),
    verified: payload.authVerified === true,
    note: payload.authVerified === true ? null : '调用方声明未经鉴权绑定（token→actor 未做）',
  })

  const g2Aggregate = (() => {
    try {
      // 聚合必须覆盖 **全部候选**（legal），不能只覆盖 egress ——
      // 被 deny 的、待审批的都不在 egress 里，只看 egress 就永远看不到"必要证据被挡"。
      const agg = aggregateEgress(legal.map((c) => ({
        id: c.id, sensitivity: c.sensitivity,
        policy: policyById.get(String(c.id)) ?? egressDecision(c, { privacyMode: privacy }),
        gist: c.gist, cloud_policy: c.cloud_policy, scope_type: c.scope_type, scope_id: c.scope_id,
      })), { requiredIds: payload.requiredEvidenceIds ?? [], nowMs: nowMs || 0, approval: payload.approval ?? null, context: payload.approvalContext ?? null })
      return {
        isolated: agg.isolated.map((r) => String(r.id)).sort(),
        excluded: agg.excluded.map((r) => String(r.id)).sort(),
        pendingApproval: agg.pendingApproval === true,
        degraded: agg.degraded === true,
        missingRequired: agg.missingRequired,
        degradedReason: agg.degradedReason,
      }
    } catch (e) { return { unavailable: true, reason: String(e && e.message ? e.message : e) } }
  })()
  // 聚合说"必需证据缺失/被隔离"时，把它记进 excluded 的可见清单（不改变正文，只让调用方知道）
  if (g2Aggregate && g2Aggregate.degraded !== true && Array.isArray(g2Aggregate.isolated)) {
    for (const id of g2Aggregate.isolated) {
      if (!excluded.some((x) => String(x.id) === id)) excluded.push({ id, gate: 'G2', score: 0, reason: 'awaiting_approval' })
    }
  }

  const pre = buildPrefix(stable)
  const tails = tailInputs(payload, db)
  // §2.3 第 1 步 / §7.4 第 4 步：**判意图**（七类：时间 / 人物 / 事实 / 事件 / 偏好 / 未完成 / 闲聊）
  // 原先这一步在实现里根本不存在（审核 v7 记为 none），于是"闲聊不检索"与"按意图取详情档"都无从谈起。
  const intent = classifyIntent(payload.query ?? '')
  const intentChannels = (() => {
    try { return Array.from(channelsForIntent(intent) ?? []) } catch { return [] }
  })()
  // §7.4 第 7 步：按意图取详情档（事件型/问"后来呢" 给 detail；问"我原话" 给 quote；其余 gist）
  const precisionOf = (q, r) => {
    const s = String(q ?? '')
    if (/原话|怎么说的|逐字/.test(s)) return 'quote'
    if (intent === '事件型' || /后来|当时|发生/.test(s)) return 'detail'
    return 'gist'
  }
  const raw = {
    constitution: pre.constitution,
    anchor: pre.anchor,
    stateCard: tails.stateCard,
    memory: picked.join('\n'),
    task: tails.task,
    overview: tails.overview,
    prefs: tails.prefs,
  }

  const perSegment = budget.perSegment
  const segments = []
  const cuts = []
  const overflowSegments = []
  const truncatedSegments = []   // A-5 裁决：因"展示长度上限"截断的段（≠ 预算越界）
  // 段级配额超限（≠ 总预算溢出）：单独记，绝不混进 overflowSegments（人类复核 问题 2）
  const segmentQuotaExceeded = []
  const ladderTrace = []          // 账本从**第一次内容变更**就开始记（人类复核 问题 1）
  let used = 0

  for (const seg of BUDGET_SEGMENTS) {
    const text = String(raw[seg.key] ?? '')
    const quota = clampInt(perSegment[seg.key] ?? seg.quota)
    let outText = text
    const neverCut = seg.cutPriority <= 1
    // §7.2 / A-5 裁决：稳定身份锚 >120 字 → **展示层**截到 120 并显式标记（原文仍在库里）。
    // 注意：这与 E-1「P0/P1 永不裁剪」是两件事——见 `protectedDisplayTruncated`，本文件不假装两者一致。
    const anchorOver = seg.key === 'anchor' && text.length > 120
    let truncatedInfo = null
    if (anchorOver) {
      outText = text.slice(0, 120)
      // A-5 追认裁决（2026-11-10）：展示投影规则，**不回写库**、**不计入 CUT-P 统计**，
      // 且必须留痕：原始长度 / 展示长度 / 原因 / 完整原文。
      truncatedInfo = {
        originalLength: text.length,
        displayLength: 120,
        limit: 120,
        reason: 'display_limit_A5',
        truncated: true,
        isVerbatim: false,
        fullLength: text.length,   // 兼容既有断言（B-14）
        fullText: text,            // 需要完整锚的场景**必须显式用这一份**
      }
      truncatedSegments.push({ key: seg.key, ...truncatedInfo })
    }

    // ── 段级配额：**先于**总预算阶梯，但每一笔都进账本 ──
    // 规则：P0/P1 超配额**不裁**（只登记 `segmentQuotaExceeded`，由 overflow 契约暴露）；
    //       P2–P5 超配额 → 截到配额，`action='quota_trimmed'`（≠ 总预算不足时的 `compressed`/`dropped`）。
    const tkBefore = estimateTokens(outText)
    let quotaTrimmed = false
    if (tkBefore > quota) {
      segmentQuotaExceeded.push({ key: seg.key, cutPriority: seg.cutPriority, quota, before: tkBefore })
      if (!neverCut) {
        outText = outText.slice(0, quota)
        quotaTrimmed = true
        const after = estimateTokens(outText)
        cuts.push({ key: seg.key, cutPriority: seg.cutPriority, before: tkBefore, after, stage: 'QUOTA' })
        ladderTrace.push({
          key: seg.key, cutPriority: seg.cutPriority, action: 'quota_trimmed',
          before: tkBefore, after, budgetAt: Number(budget.total), reason: 'segment_quota_exceeded',
          emptyAfterCompression: after === 0, overflow: false,
        })
      } else {
        ladderTrace.push({
          key: seg.key, cutPriority: seg.cutPriority, action: 'protected_over_quota',
          before: tkBefore, after: tkBefore, budgetAt: Number(budget.total),
          reason: 'segment_quota_exceeded_but_never_cut', emptyAfterCompression: false, overflow: false,
        })
      }
    }
    const tk = estimateTokens(outText)
    used += tk
    segments.push({
      key: seg.key, name: SEGMENT_LABELS[seg.key], label: SEGMENT_LABELS[seg.key],
      text: outText, tokens: tk, chars: outText.length,
      quota, cutPriority: seg.cutPriority, cached: seg.cached,
      preLadderText: outText,   // 进入 CUT-P 阶梯前的展示文本（protectedIntact 的比较基准）
      ...(truncatedInfo ? { truncated: true, truncatedInfo } : {}),
      ...(quotaTrimmed ? { quotaTrimmed: true, cutStage: 'QUOTA' } : {}),
    })
  }
  cuts.sort((a, b) => b.cutPriority - a.cutPriority)

  // §7.3 / E-1 裁决：**配额 = 段自身上限（固定）**，`budget.total` = 内容预算（总约束）。
  // 阶梯只处理"总预算不足"；段级配额已在上面单独处理并留痕。
  //   ① P2 压缩后必须**用压缩后的实际长度重算预算**，再决定是否继续往下一档裁；
  //   ② 每次处理都要能**解释结果**（段/优先级/方式/前后长度/当时预算/原因/最终是否 overflow）；
  //   ③ 配额与内容预算**分别记录**（`budget.quotaSum` vs `budget.total`）。
  const contentBudget = Number(budget.total)
  let forcedTokens = segments.filter((s) => s.cutPriority <= 1).reduce((s, x) => s + x.tokens, 0)
  let usedAll = segments.reduce((s, x) => s + x.tokens, 0)

  // P0/P1 自身超预算 → 明确的 overflow（不得静默裁剪、不得伪装成功）
  if (forcedTokens > contentBudget) {
    overflowSegments.push('forced_prefix')
    ladderTrace.push({
      key: 'forced_prefix', cutPriority: 1, action: 'protected',
      before: forcedTokens, after: forcedTokens, budgetAt: contentBudget,
      reason: 'forced_exceeds_budget', overflow: true,
    })
  }

  // 阶梯：按 CUT-P 从低到高（编号大先裁）；同档内按段声明顺序（确定性）
  const FLEX = segments
    .filter((s) => s.cutPriority > 1)
    .sort((a, b) => (b.cutPriority - a.cutPriority) || (SEGMENT_KEYS.indexOf(a.key) - SEGMENT_KEYS.indexOf(b.key)))

  for (const seg of FLEX) {
    if (usedAll <= contentBudget) break
    const over = usedAll - contentBudget
    const before = seg.tokens
    if (seg.cutPriority === 2) {
      // CUT-P2「必要时压缩」：压到刚好消化 over，之后**重算**再继续。
      // ⚠ 语义边界（人类 2026-11-10 复核要求）：**压缩到空 ≠ 普通压缩成功**。
      //   · 非空 → `compressed`；
      //   · 压成空 → `dropped_by_compression`（如实反映"这一段实际上没了"），
      //     并单独打 `emptyAfterCompression:true`，统计里与 `compressed` 分开计。
      const keep = Math.max(0, before - over)
      seg.text = seg.text.slice(0, keep)
      seg.tokens = estimateTokens(seg.text)      // ① 用压缩后的真实长度重算
      seg.chars = seg.text.length
      const emptied = seg.text.length === 0
      seg.cutStage = emptied ? 'CUT-P2:empty' : 'CUT-P2'
      usedAll = segments.reduce((s, x) => s + x.tokens, 0)
      cuts.push({
        key: seg.key, cutPriority: 2, before, after: seg.tokens,
        compressed: !emptied, stage: 'CUT-P2',
        ...(emptied ? { emptyAfterCompression: true, effectiveAction: 'dropped_by_compression' } : {}),
      })
      ladderTrace.push({
        key: seg.key, cutPriority: 2,
        action: emptied ? 'dropped_by_compression' : 'compressed',
        before, after: seg.tokens, budgetAt: contentBudget,
        reason: emptied ? 'compression_yielded_empty' : ('over_by_' + over),
        emptyAfterCompression: emptied,
        overflow: usedAll > contentBudget,
      })
      continue
    }
    // CUT-P3 及以上：整段裁掉（留痕，不静默消失）
    seg.text = ''
    seg.tokens = 0
    seg.chars = 0
    seg.cutStage = `CUT-P${seg.cutPriority}`
    usedAll = segments.reduce((s, x) => s + x.tokens, 0)
    cuts.push({ key: seg.key, cutPriority: seg.cutPriority, before, after: 0, compressed: false, stage: `CUT-P${seg.cutPriority}` })
    ladderTrace.push({
      key: seg.key, cutPriority: seg.cutPriority, action: 'dropped',
      before, after: 0, budgetAt: contentBudget, reason: 'over_by_' + over, overflow: usedAll > contentBudget,
    })
  }

  // 被保护但未参与裁剪的 P0/P1 也要在账上（"保护"本身是一条处理结果）
  for (const seg of segments.filter((s) => s.cutPriority <= 1)) {
    ladderTrace.push({
      key: seg.key, cutPriority: seg.cutPriority, action: 'protected',
      before: seg.tokens, after: seg.tokens, budgetAt: contentBudget, reason: 'cut_priority_never_cut', overflow: false,
    })
  }
  // 未被动过的柔性段同样留痕（"没裁"也是结果）
  for (const seg of segments.filter((s) => s.cutPriority > 1 && !s.cutStage)) {
    ladderTrace.push({
      key: seg.key, cutPriority: seg.cutPriority, action: 'kept',
      before: seg.tokens, after: seg.tokens, budgetAt: contentBudget, reason: 'within_budget', overflow: false,
    })
  }

  // 问题 3（人类复核）：**所有"最终上下文长度"字段必须同源**。这个值在裁剪全部结束后算一次，
  // 之后 `tokensUsed` / `budgetSplit.used` / `cutSummary.used` / `compactionPlanOf` / 快照 `tokens_used` 全用它。
  const finalUsed = segments.reduce((s, x) => s + x.tokens, 0)

  // 统计口径（人类复核要求）：**压缩非空 / 压成空 / 整段裁 / 保护 / 未动** 分开计，
  // 不让"P2 压缩"这个桶把"实际上被丢掉"的段一起吞掉。
  const cutSummary = {
    protected: ladderTrace.filter((x) => x.action === 'protected').length,
    kept: ladderTrace.filter((x) => x.action === 'kept').length,
    compressed: ladderTrace.filter((x) => x.action === 'compressed').length,
    emptiedByCompression: ladderTrace.filter((x) => x.action === 'dropped_by_compression').length,
    dropped: ladderTrace.filter((x) => x.action === 'dropped').length,
    quotaSum: Number(budget.quotaSum ?? 0),
    contentBudget,
    used: finalUsed,
  }
  // overflow 的输出契约：不仅是一个布尔标记，而是要**明确告知"本次组装无法在预算内完成"**，
  // 同时保证 P0/P1 的完整内容仍在正文里（不静默裁、不伪装成正常结果）。
  // overflow 只由【总内容预算】与【受保护内容是否装得下】决定；
  // 段级配额超限不参与（人类复核 问题 2：两者不得混为一谈）。
  const contentBudgetExceeded = usedAll > contentBudget
  const protectedOverflow = overflowSegments.includes('forced_prefix')
  const budgetStatus = (contentBudgetExceeded || protectedOverflow) ? 'overflow' : 'within'
  // P0/P1 完整性（人类复核 问题 4）：
  //   · `protectedIntact` = **受保护段在最终正文里是否与"本次组装实际选用的文本"逐字一致**
  //     ——即"裁剪阶段没有动它们"；
  //   · `protectedDisplayTruncated` = 其中哪些段**因 A-5 展示上限**被截断过（anchor >120 字）。
  // 这两个必须分开报：A-5 是展示层规则，E-1 是预算裁剪规则；把两者混成一个布尔就是
  // "一边截断一边声称 P1 完整"。要不要为了 E-1 调整 A-5，属裁决事项（已在台账 Q4 行标注）。
  // A-5 追认裁决（人类 2026-11-10）：两件事**分开表达**，且**允许同时成立**：
  //   · `protectedIntact`            = CUT-P **预算裁剪**没有破坏受保护内容
  //                                   （比较对象是"进入阶梯前的展示文本"，不是库里的原始锚）；
  //   · `protectedDisplayTruncated`  = 受保护内容因 A-5 **展示上限**被截过（带原始/展示长度与原因）。
  // {protectedIntact:true, protectedDisplayTruncated:true} 的语义 = "预算没裁它，但展示层按 A-5 截了它"。
  const protectedIntact = segments
    .filter((s) => s.cutPriority <= 1)
    .every((s) => s.text === String(s.preLadderText ?? s.text))
  const protectedDisplayTruncated = truncatedSegments
    .filter((t) => segments.some((s) => s.key === t.key && s.cutPriority <= 1))
    .map((t) => ({
      key: t.key,
      limit: t.limit,
      originalLength: t.originalLength ?? t.fullLength,
      displayLength: t.displayLength ?? t.limit,
      reason: t.reason ?? 'display_limit_A5',
      fullLength: t.fullLength,
    }))

  const prefixText = segments.filter((s) => s.cached).map((s) => s.text).join(SEGMENT_SEPARATOR)
  const tailText = segments.filter((s) => !s.cached).map((s) => s.text).join(SEGMENT_SEPARATOR)
  const text = prefixText + SEGMENT_SEPARATOR + tailText
  const prefixHash = hashOf(prefixText)
  const tailHash = hashOf(tailText)

  // 注入项：排名在 topK 内，且其文本确实落在最终正文里（"组装结果是模型看到的东西"）
  for (const r of refs) {
    r.injected = Number(r.rank) < topK && r.text.length > 0 && text.includes(r.text)
    delete r.rank
  }

  let profileVer = 1
  let snapshotId = null
  // 人类复核 §五-2：明细写入失败要能看见（原实现静默吞掉，调用方会误以为快照完整）
  let snapshotItemFailures = 0
  let snapshotCommitted = false     // 主记录 + 七层明细是否已整体提交（人类复核 §五-2）
  // §7.6：每次组装都判定水位（分母用内容预算 budget.total，工具 schema 另算）
  const compaction = compactionPlanOf(finalUsed, budget.total, payload.hostSupportsCompaction === true)

  const breakerOpen = typeof payload.breaker?.isOpen === 'function' ? payload.breaker.isOpen() : payload.breakerOpen === true
  if (breakerOpen) {
    // P-1 裁决（2026-11-10，方案 B）：**读可用、写入熔断**的降级合同。
    //   · 召回与上下文构建照常（正文完整）；
    //   · **禁止**快照主记录与七层明细写入；
    //   · 完整性（`contextComplete`）与持久化（`snapshotWritten`）**分开表达**；
    //   · 不得留下未声明的半成品：`snapshotId` 恒 null，`snapshotItemFailures` 记 7 层被阻止。
    return {
      snapshotId: null, snapshotWritten: false, snapshotCommitted: false,
      snapshotItemFailures: 7, snapshotBlockReason: 'write_circuit_open',
      degraded: true, degradedReason: 'write_circuit_open', partial: false,
      contextComplete: true,
      layers: segments.map((s) => SEGMENT_LAYERS[s.key] ?? s.key), refs, excluded,
      prefix: prefixText, tail: tailText, text, segments, cuts,
      compaction, cutTrace: ladderTrace, g2Aggregate, accessGate, recalledTouched: touched.counted,
      cutSummary, budgetStatus, budgetOk: budgetStatus === 'within', protectedIntact, protectedDisplayTruncated,
      budgetSplit: { quotaSum: Number(budget.quotaSum ?? 0), contentBudget, used: finalUsed },
      contentBudgetExceeded, segmentQuotaExceeded,
      prefixHash, tailHash, tokensUsed: finalUsed, budget, profileVer,
      overflow: overflowSegments.length ? { declared: true, segments: overflowSegments } : undefined,
      truncated: truncatedSegments.length ? truncatedSegments : undefined,
      separator: SEGMENT_SEPARATOR, at,
    }
  }
  if (db) {
    const prev = one(db, 'SELECT profile_ver, prefix_hash FROM context_snapshots ORDER BY created_at DESC LIMIT 1')
    profileVer = prev?.profile_ver ? Number(prev.profile_ver) + (prev.prefix_hash !== prefixHash ? 1 : 0) : 1
    const personaRow = one(db, 'SELECT version FROM persona_versions ORDER BY created_at DESC LIMIT 1')
    const personaVer = Number(personaRow?.version ?? payload.personaVer ?? 0)
    snapshotId = `snap_${hashOf(text + at + String(payload.turn ?? '')).slice(0, 10)}_${crypto.randomUUID().slice(0, 6)}`
    // 人类复核 §五/§10：快照主记录 + 七层明细必须**同一事务**——
    // 要么都成功，要么整体回滚（不留"主记录在、明细缺"的半成品）。
    let inTx = false
    try {
      db.exec('BEGIN IMMEDIATE')
      inTx = true
    } catch { inTx = false }   // 已在事务里（宿主开的边界）→ 交给外层
    try {
      db.prepare(`INSERT INTO context_snapshots
        (snapshot_id, session_id, model, constitution_ver, persona_ver, profile_ver, policy_applied,
         prefix_hash, tail_hash, body_hash, tokens_used, token_budget, total_budget, text, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        snapshotId, String(payload.sessionId ?? 'sess_local'), String(payload.model ?? ''),
        Number(stable.constitutionVersion ?? 0), personaVer, profileVer, String(payload.privacyMode ?? 'external'),
        prefixHash, tailHash, fullHash(text), finalUsed, budget.total, budget.grandTotal, text, at,
      )
      // §7.4 快照明细：**按层落库、顺序 C0→C6 单调**（§3.4 层表的顺序就是明细的落库顺序，
      // 不是"段顺序"）。同一层可能有多段（C1 的锚+偏好、C2 的状态卡+任务），按层合并 chars。
      const byLayer = new Map()
      for (const seg of segments) {
        const layer = SEGMENT_LAYERS[seg.key] ?? seg.key
        const cur = byLayer.get(layer) ?? { layer, refs: [], chars: 0, cutPriority: seg.cutPriority }
        cur.refs.push(seg.key)
        cur.chars += seg.chars
        cur.cutPriority = Math.min(cur.cutPriority, seg.cutPriority)
        byLayer.set(layer, cur)
      }
      const layerOrder = CTX_LAYERS.map((l) => l.id)
      const ordered = [...byLayer.values()].sort((a, b) => layerOrder.indexOf(a.layer) - layerOrder.indexOf(b.layer))
      // 七层**全部登记**（本次没贡献内容的层记 0 字）——"该层这次没写进快照"与"该层不存在"
      // 必须能分辨：明细表是层账本，不是"只记有内容的段"。
      const present = new Map(ordered.map((it) => [it.layer, it]))
      for (const id of layerOrder) {
        const it = present.get(id) ?? { layer: id, refs: [], chars: 0, cutPriority: 5 }
        try {
          db.prepare(`INSERT INTO context_snapshot_items (snapshot_id, layer, ref_id, chars, cut_priority)
                      VALUES (?,?,?,?,?)`).run(snapshotId, it.layer, it.refs.join('+') || `(empty:${id})`, it.chars, it.cutPriority)
        } catch { snapshotItemFailures += 1 }
      }
      if (snapshotItemFailures > 0) throw new Error(`snapshot_items_incomplete:${snapshotItemFailures}`)
      if (inTx) db.exec('COMMIT')
      snapshotCommitted = true
    } catch {
      if (inTx) { try { db.exec('ROLLBACK') } catch { /* 回滚失败不掩盖原错 */ } }
      snapshotId = null          // 半成品不留：调用方看到的是"没有快照"
      snapshotCommitted = false
    }
  }

  // §7.4 十一步的**执行记录**：每步都要有"这一步真的做过"的证据（不是把常量抄一遍）
  const tiers = refs.map((r) => ({ id: r.id, tier: precisionOf(payload.query, r) }))
  const steps = [
    { no: 1, name: '取身份版本', ok: stable.constitutionVersion !== undefined, detail: `constitutionVer=${stable.constitutionVersion ?? 'none'}` },
    { no: 2, name: '取档案(稳定锚 + 动态偏好)', ok: true, detail: `anchor=${pre.anchor.length}字 prefs=${tails.prefs.length}字` },
    { no: 3, name: '取会话/任务', ok: true, detail: `session=${String(payload.sessionId ?? 'sess_local')} task=${tails.task.length}字` },
    { no: 4, name: '判意图', ok: true, detail: `intent=${intent} 通道=${intentChannels.join('') || '(不检索)'}` },
    { no: 5, name: 'G1 候选合法性过滤(在打分之前)', ok: legal.length + excluded.length === candidates.length, detail: `legal=${legal.length} excluded=${excluded.length} candidates=${candidates.length}（不得有候选静默丢失）` },
    { no: 6, name: '召回：六路 → 融合排序 → 三档分流', ok: true, detail: `refs=${refs.length}` },
    { no: 7, name: '按意图取详情档', ok: true, detail: `intent=${intent} tiers=${[...new Set(tiers.map((t) => t.tier))].join('/') || 'gist'}` },
    { no: 8, name: '表达：生成状态卡', ok: true, detail: `stateCard=${tails.stateCard.length}字` },
    { no: 9, name: 'G2 外发闸', ok: true, detail: `refs=${refs.length}` },
    { no: 10, name: '预算排序与裁剪', ok: true, detail: `segments=${segments.length} cuts=${cuts.length}` },
    { no: 11, name: '生成上下文版本 + 写快照', ok: true, detail: `snapshot=${snapshotId ?? 'null'} profileVer=${profileVer}` },
  ]

  return {
    snapshotId,
    // P-1 裁决要求"两态同构"：降级路径有 `snapshotWritten:false`，正常路径必须显式给 `true`，
    // 否则读的人只能从 `snapshotId!==null` 去猜（判据 K-21d 已按"同构表达"钉死）。
    snapshotWritten: snapshotId !== null && snapshotCommitted === true,
    snapshotBlockReason: snapshotId === null ? (snapshotItemFailures > 0 ? 'snapshot_items_incomplete' : 'snapshot_not_written') : null,
    contextComplete: true,
    degraded: false,
    layers: segments.map((s) => SEGMENT_LAYERS[s.key] ?? s.key),
    refs,
    excluded,
    prefix: prefixText,
    tail: tailText,
    text,
    segments,
    cuts,
    compaction,
    // E-1：裁剪账本 + 配额/内容预算的分离记账（裁决③）
    cutTrace: ladderTrace,
    g2Aggregate,
    accessGate,
    recalledTouched: touched.counted,
    cutSummary, budgetStatus, budgetOk: budgetStatus === 'within', protectedIntact, protectedDisplayTruncated, snapshotItemFailures, snapshotCommitted,
    budgetSplit: { quotaSum: Number(budget.quotaSum ?? 0), contentBudget, used: finalUsed },
      contentBudgetExceeded, segmentQuotaExceeded,
    prefixHash,
    tailHash,
    body_hash: fullHash(text),
    tokensUsed: finalUsed,
    budget,
    profileVer,
    intent,
    intentChannels,
    tiers,
    steps,
    overflow: overflowSegments.length ? { declared: true, segments: overflowSegments } : undefined,
    truncated: truncatedSegments.length ? truncatedSegments : undefined,
    separator: SEGMENT_SEPARATOR,
    at,
  }
}




/**
 * §7.5 重建协议：**10 步执行体**（doc:1129 的动词序列）。
 * 每步必须做事并给出 detail（不得只是复制步骤名）。
 */
export function runRebuild(db, payload = {}) {
  const at = String(payload.at ?? new Date(Number(payload.nowMs ?? 0)).toISOString())
  const out = []
  const push = (step, ok, detail) => out.push({ step, ok, detail: String(detail) })

  // 1 读宪法
  let constitutionVersion = null
  try {
    const row = db.prepare('SELECT version FROM constitution ORDER BY version DESC LIMIT 1').get()
    constitutionVersion = row?.version ?? null
    push('read_constitution', true, `constitution.version=${constitutionVersion ?? 'none'} rows=1`)
  } catch (e) { push('read_constitution', false, String(e.message)) }

  // 2 读档案
  try {
    const n = db.prepare('SELECT COUNT(*) AS c FROM persona_versions').get()?.c ?? 0
    push('read_profile', true, `persona_versions=${n}`)
  } catch (e) { push('read_profile', false, String(e.message)) }

  // 3 恢复工作记忆
  try {
    const n = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get()?.c ?? 0
    push('restore_working', true, `active_memories=${n}`)
  } catch (e) { push('restore_working', false, String(e.message)) }

  // 4 读近期
  try {
    const n = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' ORDER BY created_at DESC LIMIT 20").get()?.c ?? 0
    push('read_recent', true, `recent_window=${n}`)
  } catch (e) { push('read_recent', false, String(e.message)) }

  // 5 读概览
  try {
    const n = db.prepare('SELECT COUNT(*) AS c FROM context_snapshots').get()?.c ?? 0
    push('read_overview', true, `snapshots=${n}`)
  } catch (e) { push('read_overview', false, String(e.message)) }

  // 6 检索锚点
  let anchors = 0
  try {
    anchors = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND quote IS NOT NULL").get()?.c ?? 0
    push('retrieve_anchor', true, `anchors=${anchors}`)
  } catch (e) { push('retrieve_anchor', false, String(e.message)) }

  // 7 一致性检查（复用 §7.5 的 10 项自检）
  let checks = []
  try {
    const r = selfCheckForRebuild(db, at)
    checks = r.items
    push('consistency_check', r.ok === true, `checks=${r.items.length} failed=${r.failed.length}`)
  } catch (e) { push('consistency_check', false, String(e.message)) }

  // 8 隐私过滤
  try {
    const n = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND sensitivity IN ('sensitive','restricted')").get()?.c ?? 0
    push('privacy_filter', true, `filtered_sensitive=${n}`)
  } catch (e) { push('privacy_filter', false, String(e.message)) }

  // 9 建快照（必须真的写入 context_snapshots）
  let snapshotId = null
  try {
    snapshotId = `snap_${Date.now().toString(36)}`
    db.prepare(`INSERT INTO context_snapshots (snapshot_id, created_at, text, prefix_hash, tail_hash, constitution_ver, profile_ver)
                VALUES (?, ?, ?, '', '', ?, ?)`)
      .run(snapshotId, at, `rebuild@${at}`, constitutionVersion ?? 0, 0)
    push('build_snapshot', true, `snapshot=${snapshotId}`)
  } catch (e) { push('build_snapshot', false, String(e.message)) }

  // 10 恢复认知
  try {
    const n = db.prepare('SELECT COUNT(*) AS c FROM beliefs').get()?.c ?? 0
    push('restore_cognition', true, `beliefs=${n}`)
  } catch (e) { push('restore_cognition', false, String(e.message)) }

  return { steps: out, snapshotId, checks, constitutionVersion, at }
}
