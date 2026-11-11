#!/usr/bin/env node
/**
 * 跨规则交叉用例 · **独立消费判据** C4 —— X1–X8（19 条）
 *
 * 判据作者：C4-CROSS-JUDGE-001（独立判据作者）
 * 被检对象：core/claims.js（实现基线 c661abe，本任务期间 core/** 冻结）
 * 夹具：test/fixtures/cross-rule/X1-X8.json（19 条，**只读**；本文件运行前后各核一次 sha256）
 *
 * ────────────────────────────────────────────────────────────────
 * 一、期望值的来源（唯一）
 * ────────────────────────────────────────────────────────────────
 * 本文件**不产生**任何预期值。全部预期逐字取自夹具的 `expected` / `expected.must` /
 * `expected.must_not`（夹具由 CROSS-RULE-001 撰写，早于本判据存在，且带 sha256 冻结）。
 * 判据只做三件事：
 *   ① 把夹具的 inputs 映射成一次对现有实现的调用（映射规则见第二节，显式登记）；
 *   ② 把实现的输出与夹具断言逐条比对；
 *   ③ 对**依赖尚不存在的能力**的断言，标注 blocked 并单独统计（不算绿、不算红）。
 *
 * ────────────────────────────────────────────────────────────────
 * 二、inputs → 调用的映射（这是判据作者的解释，必须显式登记）
 * ────────────────────────────────────────────────────────────────
 * 现有实现（c661abe）只有 `evaluateRef(db, claimText, memoryId, ctx)` 这一个求值入口，
 * ctx 支持 { claimScope, contextCategory, sourceReliability }。因此：
 *   · `inputs.claimScope.domain`      → ctx.claimScope（**只取 domain 字符串**：
 *     scopeCovers 只接受字符串；dimensions / window 在实现里无承载字段）
 *   · `inputs.contextCategory`        → ctx.contextCategory
 *   · `inputs.sourceReliability`      → ctx.sourceReliability
 *   · `inputs.recordStatus`           → 写入 memories.status（active / archived 均可落库）
 *   · `memory_text`                   → memories.gist（detail 留空）
 *   · `inputs.reference_status` / `content_integrity` / `contentIntegrityEvidence` /
 *     `time.memoryWindow` / `claimScope.window` / `claimScope.dimensions`
 *       → **实现里没有承载字段**（数据模型不存在）。这些输入**无法**被测，
 *         依赖它们的断言一律进 blocked（见第三节），**不**用"忽略输入"来伪造通过。
 *
 * ────────────────────────────────────────────────────────────────
 * 三、断言分两类（三条口径写死，不允许 skip / not_applicable）
 * ────────────────────────────────────────────────────────────────
 * A. 可执行断言 = 该字段在现有实现里有**生产者**，且夹具给的取值落在该字段的可观察值域内：
 *      decision_state        ← evaluateRef().decision_state
 *      evaluation_status     ← evaluateRef().evaluation_status
 *      reason                ← evaluateRef().reason
 *      direction_state       ← directionRelation()（same/opposite/missing/not_applicable）
 *      negation_scope_verdict← negationScopeVerdict().why（整段）
 *      reverse_fragment      ← fragmentsOf() × negationScopeVerdict()（逐片段，见 observedReverse）
 * B. blocked_pending_implementation 断言 = 下列任一：
 *      · 字段在实现里没有生产者（window_relation / windowsComparable / precision / basis /
 *        timezone / normalized / calendar_rule / contradiction_check_performed / record_after /
 *        migration_* / agent / parse / attribute / evidence_count / self_claim /
 *        effective_evidence_ref / relation_scope_* / frequency_polarity / axes_recorded …）；
 *      · 取值不在实现的可观察值域内（例：negation verdict 写 `covers_claim_keyword` 或
 *        `scope_miss_incorrectly_applied`，实现从不产出这些字面量）。
 *   blocked **不是**通过，也**不是**实现错：它是"今天没有能力可判"。报告里单独统计。
 *
 * C. 用例级分栏（红优先，绝不用 blocked 洗绿）：
 *      executable_fail                ≥1 条可执行断言不通过
 *      blocked_pending_implementation 无红，但该条仍有断言依赖不存在的能力 → **不可认证**
 *      executable_pass                无红且**0 条 blocked**（整条完全可验证）→ 今天一条都没有
 *      skipped / not_applicable       恒为 0（本文件没有 skip 分支，也没有 not_applicable 出口）
 *    说明：执行子集全绿但仍有 blocked 断言的用例记 blocked，**不记绿** ——
 *    否则"夹具要求的能力不存在"会被读成"通过"。
 *
 * ────────────────────────────────────────────────────────────────
 * 四、contested 的处理（不是放宽，是夹具自带的第二读法）
 * ────────────────────────────────────────────────────────────────
 * 夹具 `decision_state_status = contested` 时自带 `alternative_acceptable` / `alternatives_reason`，
 * 判据按"主值 ∈ 期望 ∪ 备选"判定，并**单独计数**（accepted_via_alternative），便于核对
 * "到底是主值对上了，还是靠备选过的"。`must_not` 对两者同时生效，不因 contested 放松。
 *
 * ────────────────────────────────────────────────────────────────
 * 五、IS_MAIN 守卫（硬要求）
 * ────────────────────────────────────────────────────────────────
 * 本文件被 import 时**只定义函数、不执行任何检查、不 process.exit**。
 * 仓库里曾有判据缺此守卫，被 import 时直接 process.exit，毁掉了另一份判据的 155 条断言。
 * 所有读取夹具 / 建库 / 求值 / 打印 / 退出码 都在 `main()` 内，由 IS_MAIN 独占调用。
 *
 * 运行：node test/independent/cross-rule-X1X8.test.mjs
 * 退出码：0 = 无红且夹具未变；1 = 存在红 / 夹具指纹不符 / 结构异常
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

// ════════════════════════════════════════════════════════════════════
// 0. 常量（全部只读；无写操作）
// ════════════════════════════════════════════════════════════════════
const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..')
const CORE = path.join(REPO, 'core')
const FIX = path.join(REPO, 'test', 'fixtures', 'cross-rule', 'X1-X8.json')
const FIX_NAME = 'X1-X8.json'
const TAG = 'X1X8'
/** 夹具指纹（任务书给定；运行前后各核一次，任何变化都按红处理，绝不静默继续） */
const FIX_SHA256 = 'fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8'
const FIX_CASES = 19
const SCHEMA_PATH = path.join(CORE, 'schema.sql')
const T0 = '2026-01-01T00:00:00.000Z'

// ════════════════════════════════════════════════════════════════════
// 1. 值域与"缺失能力"登记表
// ════════════════════════════════════════════════════════════════════
/**
 * 原因码值域：实现已有 + 设计 §三 新增（后者实现不产出，但仍是合法期望字面量）。
 * null = "无原因码"，是**可实现**的输出（valid 分支的 reason 就是 null），必须入值域，
 * 否则 `expected.reason = null` 会被误判成 blocked（首版即踩过，已修）。
 */
const REASONS = new Set([
  'direction_missing', 'direction_conflict', 'scope_insufficient', 'mixed_evidence',
  'unresolved_contradiction', 'source_uncertain', 'insufficient_evidence',
  'content_integrity_unknown', 'content_incomplete',
  'ADVERSE_ONLY', 'IRRELEVANT_EVIDENCE', 'TEXT_UNREADABLE',
  null,
])
/** negationScopeVerdict 的 why 值域（实现实际产出，来自只读签名，不按实现反推预期） */
const NEG_WHYS = new Set([
  'no_marker', 'marker_hits_claim', 'scope_miss', 'quoted_or_hypothetical',
  'double_negation_or_scope_flip', 'negates_negative_claim', 'self_assertion',
])

/** 可执行字段 → 生产者 + 可观察值域 */
const FIELD_SPEC = {
  decision_state: { get: (o) => o.decision_state, values: new Set(['valid', 'irrelevant', 'uncertain', null]) },
  evaluation_status: { get: (o) => o.evaluation_status, values: new Set(['evaluable', 'not_evaluable']) },
  reason: { get: (o) => o.reason, values: REASONS },
  direction_state: { get: (o) => o.direction_state, values: new Set(['same', 'opposite', 'missing', 'not_applicable']) },
  counted: { get: (o) => o.counted, values: new Set([true, false]) },
  negation_scope_verdict: { get: (o) => o.negation_whole_why, values: NEG_WHYS },
  reverse_fragment: { get: (o) => o.reverse_fragment, values: new Set([true, false]) },
}

/** 无生产者字段 → 缺哪一项能力（用于报告归因，不用于放宽断言） */
const MISSING_WHY = {
  window_relation: '缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）',
  windowsComparable: '缺 windowsComparable()（设计 §9.1）',
  precision: '缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）',
  basis: '缺 window_comparison.basis（§9.2）',
  timezone: '缺 window_comparison.timezone（§8.1③）',
  normalized: '缺 window_comparison.normalized（§8.1③）',
  calendar_rule: '缺 window_comparison.calendar_rule（§13.2）',
  contradiction_check_performed: '缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）',
  cannot_coexist_reason_basis: '缺"不能同时成立"的判定依据结构（§8.1④）',
  supporting_and_reverse_coexist: '缺片段级支持/反向并存标记（§8.2、A-148④）',
  supporting_fragments_recorded: '缺支持片段记录结构（§8.2）',
  direction_failure_reason: '缺 parseDirection().failure_reason（§8.2、§9.3）',
  agent: '缺 parseDirection().agent（§8.2、§9.3）',
  agent_span_traceable: '缺 parseDirection 的 span 可追溯信息（§8.2、§9.3 C-①）',
  modifiers_preserved: '缺 parseDirection().modifiers（§8.2、§9.3）',
  parse: '缺 parseDirection()（§8.2、§9.3）— 函数不存在',
  content_integrity: '缺 content_integrity 维度（§三、§8.3）',
  content_integrity_reason_registered: '缺 content_integrity 原因码登记（§三、A-149）',
  not_evaluable_reason_registered: '缺 not_evaluable 原因码登记（§三、§8.3）',
  excluded_from_denominator: '缺"排除出分母"的内部标记（§8.3、A-76、B-40）',
  relation_scope_written: '缺 relation_scope 结构（§9.6）',
  relation_scope_states_uncovered: '缺 relation_scope 未覆盖声明（§9.6、A-117）',
  axes_recorded: '缺三轴（记录状态/正文可用性/来源可核验）分轴记录（§四 特别规定 1）',
  recovery_basis_recorded: '缺恢复依据字段（§四 特别规定 1）',
  fact_relation_computed: '缺"关系是否已计算"的轨迹字段（§四 特别规定 2）',
  count_exclusion_reason_recorded: '缺"不计入原因"登记（§9.7）',
  irrelevance_basis: '缺无关性依据字段（§四 特别规定 2）',
  evidence_count: '缺 evidence_count 的"是否增加"可观察量（§9.7）',
  self_claim: '缺 self_claim 激活状态（§四 特别规定 3）',
  effective_evidence_ref: '缺"是否成为有效 evidence_ref"可观察量（§9.7）',
  attribute: '缺 claim 的 attribute=contradictory 字段（§一、1.11.2）',
  split_kept_scope: '缺"切句后作用域是否保住"的可观察量（§六 R2-12）',
  frequency_polarity: '缺频率极性（matched/mismatched）字段（A-150 附表）',
  support_fragment_subject: '缺支持片段主语归属字段（§8.2）',
  reverse_fragment_subject: '缺反向片段主语归属字段（§8.2）',
  negation_scope_verdict_sentinel: '取值不在实现值域内（实现只产出 no_marker/marker_hits_claim/…）',
}
const DEF_WHY = '该字段在实现里没有生产者（core 冻结于 c661abe，无此能力）'

// ════════════════════════════════════════════════════════════════════
// 2. 打印工具
// ════════════════════════════════════════════════════════════════════
function show(v) {
  if (v === undefined) return 'undefined'
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null) return JSON.stringify(v)
  try { const s = JSON.stringify(v); return s.length > 200 ? s.slice(0, 200) + '…' : s } catch { return String(v) }
}
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')

// ════════════════════════════════════════════════════════════════════
// 3. 场景构造（内存库；不落盘、不写仓）
// ════════════════════════════════════════════════════════════════════
function makeEnv(schema, C) {
  const freshDb = () => { const db = new DatabaseSync(':memory:'); db.exec(schema); return db }
  const insertMemory = (db, { id, gist, status }) => {
    const row = {
      id, memory_type: 'semantic', gist, detail: '', quote: 'q', epistemic_status: 'observed', origin: 'heard',
      confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9,
      status, sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
      occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
    }
    const keys = Object.keys(row)
    db.prepare(`INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...keys.map((k) => row[k]))
  }
  const safe = (fn) => { try { return { ok: true, value: fn() } } catch (e) { return { ok: false, err: String(e?.message ?? e) } } }

  return { C, freshDb, insertMemory, safe }
}

/**
 * 观测：把一条夹具输入转换成现有实现的可观察量。
 * 只调用已导出的函数：evaluateRef / directionRelation / negationScopeVerdict /
 * fragmentsOf / subjectMismatch / refreshRefs。没有任何"按实现反推预期"的读法。
 */
function observe(env, c) {
  const { C, freshDb, insertMemory, safe } = env
  const inputs = c.inputs ?? {}
  const db = freshDb()
  const mid = `MEM-${c.case_id}`
  const status = String(inputs.recordStatus ?? 'active')
  insertMemory(db, { id: mid, gist: String(c.memory_text ?? ''), status })
  const ctx = {
    claimScope: inputs.claimScope?.domain ?? null,
    contextCategory: inputs.contextCategory ?? null,
    sourceReliability: inputs.sourceReliability ?? null,
  }

  const ev = safe(() => C.evaluateRef(db, c.claim_text, mid, ctx))
  const d = ev.ok ? ev.value : null

  // 方向：claim 侧无方向结构 → not_applicable；conflict → opposite；其余有方向结构 → missing
  const dirRes = safe(() => C.directionRelation(c.claim_text, c.memory_text))
  let direction = '<抛错>'
  if (dirRes.ok) {
    const r = dirRes.value ?? {}
    if (r.claim === null || r.claim === undefined) direction = 'not_applicable'
    else if (r.verdict === 'same') direction = 'same'
    else if (r.verdict === 'conflict') direction = 'opposite'
    else direction = 'missing'
  }

  // 否定作用域：整段判一次（X7 的 must.negation_scope_verdict 断言对象）
  const negWhole = safe(() => C.negationScopeVerdict(c.claim_text, c.memory_text))
  // 反向片段：逐片段（同一条证据里是否存在"算反向"的片段）
  const rev = safe(() => {
    for (const f of C.fragmentsOf(c.memory_text)) {
      const v = C.negationScopeVerdict(c.claim_text, f)
      if (v?.adverse && !C.subjectMismatch(c.claim_text, f)) return true
    }
    return false
  })

  // 计入有效支持数：用 refreshRefs（现有唯一聚合入口）的 count
  const rf = safe(() => C.refreshRefs(db, c.claim_text, [], [{ memory_id: mid }], { ...ctx, at: T0 }))

  return {
    error: ev.ok ? null : ev.err,
    decision_state: d ? d.decision_state : '<抛错>',
    evaluation_status: d ? d.evaluation_status : '<抛错>',
    reason: d ? (d.reason ?? null) : '<抛错>',
    status: d ? d.status : '<抛错>',
    direction_state: direction,
    direction_verdict: dirRes.ok ? dirRes.value?.verdict : '<抛错>',
    negation_whole_why: negWhole.ok ? (negWhole.value?.why ?? null) : '<抛错>',
    negation_whole_adverse: negWhole.ok ? Boolean(negWhole.value?.adverse) : '<抛错>',
    reverse_fragment: rev.ok ? rev.value : '<抛错>',
    ref_valid_count: rf.ok ? rf.value?.count : '<抛错>',
    counted: rf.ok ? rf.value?.count === 1 : '<抛错>',
    // 输入侧无法承载的部分（只用于报告"为什么 blocked"，不参与判定）
    unrepresentable: [
      inputs.claimScope?.window ? 'claimScope.window' : null,
      inputs.time?.memoryWindow ? 'time.memoryWindow' : null,
      inputs.content_integrity ? 'content_integrity' : null,
      inputs.reference_status ? 'reference_status' : null,
      inputs.evaluation_status ? 'evaluation_status' : null,
      inputs.evaluation_origin ? 'evaluation_origin' : null,
      inputs.migration ? 'migration' : null,
    ].filter(Boolean),
  }
}

// ════════════════════════════════════════════════════════════════════
// 4. 断言引擎
// ════════════════════════════════════════════════════════════════════
function newRec(c) {
  return {
    case_id: c.case_id, kind: c.kind, axis: c.cross_id ?? c.gap_id ?? '?',
    design_ref: c.design_ref ?? '(夹具未给 design_ref)',
    checks: [], blocked: [], notes: [], obs: null,
  }
}
const pass = (r, id, detail) => r.checks.push({ id, ok: true, detail })
const fail = (r, id, detail) => r.checks.push({ id, ok: false, detail })
const block = (r, id, why) => r.blocked.push({ id, why })

/**
 * 一条字段断言。mode ∈ {expect, must, must_not}
 *  - expect  ：observed 必须等于 want（want 可以是数组 → 表示"允许集合"）
 *  - must    ：observed 必须 ∈ want 数组
 *  - must_not：observed 必须 ∉ want 数组
 * alternatives：夹具 contested 时的第二读法（只对 expect 生效，且单独计数）
 */
/**
 * 夹具词表归一：X9-X12 / K1-K7 在 must_not.decision_state 里用**字符串** "null"
 * 表示"不得为 null"（X1-X8 用真 JS null）。两者是同一事实的两种写法，
 * 这里只做 null-able 字段的字面量归一，不改期望集合的语义。
 */
const NULLABLE_FIELDS = new Set(['decision_state', 'reason'])
const normWant = (key, v) => (NULLABLE_FIELDS.has(key) && v === 'null' ? null : v)

function assertField(r, c, key, mode, want, obs, alternatives = null) {
  const id = `C4-${TAG}-${c.case_id}-${mode}:${key}`
  const spec = FIELD_SPEC[key]
  const wanted = (Array.isArray(want) ? want : [want]).map((v) => normWant(key, v))
  const alts0 = (Array.isArray(alternatives) ? alternatives : []).map((v) => normWant(key, v))

  if (!spec) {
    block(r, id, MISSING_WHY[key] ?? DEF_WHY)
    return
  }
  for (const v of wanted) {
    if (v !== null && typeof v === 'object') { block(r, id, `${MISSING_WHY[key] ?? DEF_WHY}（对象式期望值无对应输出字段）`); return }
    if (!spec.values.has(v)) { block(r, id, `${MISSING_WHY[key] ?? DEF_WHY}（取值 ${show(v)} 不在可实现值域内）`); return }
  }

  const got = spec.get(obs)
  const gotShown = show(got)

  if (mode === 'must_not') {
    const hit = wanted.find((v) => v === got)
    if (hit !== undefined || (hit === null && got === null)) {
      fail(r, id, `禁止值命中：实际=${gotShown} 禁止=${show(wanted)}`)
    } else {
      pass(r, id, `实际=${gotShown} ∉ 禁止集 ${show(wanted)}`)
    }
    return
  }

  if (mode === 'must') {
    const ok = wanted.some((v) => v === got)
    if (ok) pass(r, id, `实际=${gotShown} ∈ 必须集 ${show(wanted)}`)
    else fail(r, id, `实际=${gotShown} ∉ 必须集 ${show(wanted)}`)
    return
  }

  // expect
  const main = wanted[0]
  if (got === main) { pass(r, id, `实际=${gotShown}`); return }
  const alts = alts0
  const viaAlt = alts.find((v) => v === got)
  if (viaAlt !== undefined || (alts.includes(null) && got === null)) {
    r.notes.push(`${id}: 主值 ${show(main)} 不匹配，实际 ${gotShown} 命中夹具 alternative_acceptable ${show(alts)}`)
    r.viaAlt = (r.viaAlt ?? 0) + 1
    pass(r, id, `实际=${gotShown}（经夹具 alternative_acceptable 接受，期望主值=${show(main)} 备选=${show(alts)}）`)
    return
  }
  fail(r, id, `期望=${show(main)}${alts.length ? ' 备选=' + show(alts) : ''} 实际=${gotShown}` + (obs.error ? `（求值抛错：${obs.error}）` : ''))
}

/** 把一个用例的全部 expected / must / must_not 断言跑一遍（不跳过任何一条） */
function runCase(env, c) {
  const r = newRec(c)
  const e = c.expected ?? {}
  const obs = observe(env, c)
  r.obs = obs

  const has = (k) => Object.prototype.hasOwnProperty.call(e, k)

  // ── expected.* 单值断言 ──
  if (has('decision_state')) {
    const alts = e.decision_state_status === 'contested' ? (e.alternative_acceptable ?? []) : null
    assertField(r, c, 'decision_state', 'expect', [e.decision_state], obs, alts)
  }
  if (has('reason')) {
    const alts = Array.isArray(e.alternatives_reason) ? e.alternatives_reason : null
    assertField(r, c, 'reason', 'expect', [e.reason], obs, alts)
  }
  if (has('direction_state')) assertField(r, c, 'direction_state', 'expect', [e.direction_state], obs)
  if (has('evaluation_status')) assertField(r, c, 'evaluation_status', 'expect', [e.evaluation_status], obs)
  if (has('counted')) assertField(r, c, 'counted', 'expect', [e.counted], obs)

  // ── expected.negation（X7 专用结构）──
  if (has('negation') && e.negation && typeof e.negation === 'object') {
    const n = e.negation
    if (Object.prototype.hasOwnProperty.call(n, 'candidate_hit')) {
      block(r, `C4-${TAG}-${c.case_id}-expect:negation.candidate_hit`, '缺"否定候选命中"独立可观察量（实现只给 why/adverse）')
    }
    if (Object.prototype.hasOwnProperty.call(n, 'reverse_fragment')) assertField(r, c, 'reverse_fragment', 'expect', [n.reverse_fragment], obs)
    if (Object.prototype.hasOwnProperty.call(n, 'scope_verdict')) assertField(r, c, 'negation_scope_verdict', 'expect', [n.scope_verdict], obs)
  }

  // ── expected.parse（X8：parseDirection 不存在 → blocked，不冒充通过）──
  if (has('parse')) {
    block(r, `C4-${TAG}-${c.case_id}-expect:parse`, `${MISSING_WHY.parse}（期望结构 ${show(Object.keys(e.parse ?? {}))}）`)
  }

  // ── expected.record_after（迁移后记录结构：实现无迁移状态机 → blocked）──
  if (has('record_after')) {
    block(r, `C4-${TAG}-${c.case_id}-expect:record_after`,
      '缺迁移状态机与迁移后记录结构（设计 §9.4、§10.2、§10.3、§11.2、§12.2）— 无对应输出对象')
  }

  // ── expected.reason_status（元数据：标注"设计未给该情形的原因码"，不是断言）──
  if (has('reason_status')) {
    r.notes.push(`reason_status = ${show(e.reason_status)}（夹具自述：该情形设计未给原因码，判据不发明新原因码）`)
  }

  // ── expected.must / must_not（逐键，不跳过）──
  for (const [k, v] of Object.entries(e.must ?? {})) assertField(r, c, k, 'must', v, obs)
  for (const [k, v] of Object.entries(e.must_not ?? {})) assertField(r, c, k, 'must_not', v, obs)

  return r
}

// ════════════════════════════════════════════════════════════════════
// 5. 主流程（只由 IS_MAIN 调用）
// ════════════════════════════════════════════════════════════════════
async function main() {
  const metaErrs = []
  const out = []
  const log = (s = '') => out.push(s)

  log('═'.repeat(78))
  log(`C4 交叉判据 · X1–X8（19 条）  夹具=${FIX_NAME}`)
  log('═'.repeat(78))

  // 夹具存在性 + 运行前指纹
  if (!fs.existsSync(FIX)) {
    console.error(`致命：夹具不存在 ${FIX}`)
    return { code: 1 }
  }
  const shaBefore = sha256(FIX)
  log(`夹具 sha256（运行前） = ${shaBefore}`)
  log(`基线 sha256（任务书） = ${FIX_SHA256}`)
  if (shaBefore !== FIX_SHA256) metaErrs.push(`夹具指纹与基线不符：实际 ${shaBefore}`)
  log(`夹具指纹核对：${shaBefore === FIX_SHA256 ? '一致 ✓' : '不一致 ✗（按红处理，不静默继续）'}`)

  // 夹具结构校验（不通过 → 红，不静默跳过）
  let fix
  try {
    fix = JSON.parse(fs.readFileSync(FIX, 'utf8'))
  } catch (e) {
    metaErrs.push(`夹具 JSON 解析失败：${e?.message ?? e}`)
    fix = { cases: [] }
  }
  const cases = Array.isArray(fix.cases) ? fix.cases : []
  if (cases.length !== FIX_CASES) metaErrs.push(`用例数 ${cases.length} ≠ ${FIX_CASES}`)
  const ids = new Set()
  for (const c of cases) {
    if (!c.case_id || !c.claim_text || !c.memory_text || !c.expected) metaErrs.push(`用例字段不全：${c.case_id ?? '(无 id)'}`)
    if (ids.has(c.case_id)) metaErrs.push(`用例 id 重复：${c.case_id}`)
    ids.add(c.case_id)
    if (!c.design_ref) metaErrs.push(`用例缺 design_ref：${c.case_id}`)
  }
  log(`用例数 = ${cases.length}（期望 ${FIX_CASES}）`)

  // core 只读引入
  const C = await import(pathToFileURL(path.join(CORE, 'claims.js')).href)
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8')
  const env = makeEnv(schema, C)

  // 逐条跑
  log('')
  log('── 逐条结果（[绿]=可执行断言全通过 / [红]=有可执行断言不通过 / [阻]=无可执行断言） ──')
  const recs = cases.map((c) => runCase(env, c))

  for (const r of recs) {
    const nExe = r.checks.length
    const nBlk = r.blocked.length
    const nFail = r.checks.filter((x) => !x.ok).length
    const tag = nFail > 0 ? '[红]' : (nBlk > 0 ? '[阻]' : '[绿]')
    log('')
    log(`${tag} ${r.case_id}  (${r.axis}/${r.kind})  可执行断言 ${nExe} / blocked 断言 ${nBlk}`)
    if (r.obs?.unrepresentable?.length) log(`     不可承载输入（实现无字段）：${r.obs.unrepresentable.join(', ')}`)
    for (const x of r.checks) {
      if (!x.ok) log(`     ✗ ${x.id}  ${x.detail}  | design_ref=${r.design_ref}`)
    }
    for (const n of r.notes) log(`     ~ ${n}`)
    if (nBlk > 0) {
      const grouped = new Map()
      for (const b of r.blocked) {
        const k = b.why
        grouped.set(k, (grouped.get(k) ?? 0) + 1)
      }
      log(`     ⊘ blocked ${nBlk} 条：`)
      for (const [why, n] of grouped) log(`        - (${n}×) ${why}`)
    }
  }

  // 汇总
  const nFail = recs.filter((r) => r.checks.some((x) => !x.ok)).length
  const nBlocked = recs.filter((r) => !r.checks.some((x) => !x.ok) && r.blocked.length > 0).length
  const nPass = recs.filter((r) => r.checks.length > 0 && r.checks.every((x) => x.ok) && r.blocked.length === 0).length
  const aTotal = recs.reduce((s, r) => s + r.checks.length + r.blocked.length, 0)
  const aExe = recs.reduce((s, r) => s + r.checks.length, 0)
  const aBlk = recs.reduce((s, r) => s + r.blocked.length, 0)
  const nExeFail = recs.reduce((s, r) => s + r.checks.filter((x) => !x.ok).length, 0)
  const nViaAlt = recs.reduce((s, r) => s + (r.viaAlt ?? 0), 0)

  // 夹具运行后指纹
  const shaAfter = sha256(FIX)
  if (shaAfter !== shaBefore) metaErrs.push(`夹具在运行期间发生变化：${shaBefore} → ${shaAfter}`)
  if (shaAfter !== FIX_SHA256) metaErrs.push(`夹具指纹（运行后）与基线不符：${shaAfter}`)

  log('')
  log('═'.repeat(78))
  log('汇总（C4 口径：红优先；blocked 不算绿、也不算实现错）')
  log('═'.repeat(78))
  log(`夹具 sha256（运行后） = ${shaAfter}  ${shaAfter === FIX_SHA256 ? '✓ 未变' : '✗ 已变'}`)
  log(`用例总数            = ${recs.length}`)
  log(`executable_pass     = ${nPass}`)
  log(`executable_fail     = ${nFail}`)
  log(`blocked_pending_implementation（无红但依赖不存在的能力 → 不可认证） = ${nBlocked}`)
  log(`skipped             = 0`)
  log(`not_applicable      = 0`)
  log(`断言层：total ${aTotal} / executed ${aExe} / blocked ${aBlk} / 执行后不通过 ${nExeFail}`)
  log(`经夹具 alternative_acceptable 接受的断言 = ${nViaAlt}（contested 用例的第二读法，不是放宽）`)
  log(`完全可验证用例（0 条 blocked 断言）= ${recs.filter((r) => r.blocked.length === 0).length}`)
  if (metaErrs.length) {
    log('')
    log('结构/指纹异常（按红处理）：')
    for (const m of metaErrs) log(`  ! ${m}`)
  }
  log('')
  log('机器可读汇总：')
  log('```yaml')
  log('cross_rule_c4_X1X8:')
  log(`  total_cases: ${recs.length}`)
  log(`  executable_pass: ${nPass}`)
  log(`  executable_fail: ${nFail}`)
  log(`  blocked_pending_implementation: ${nBlocked}`)
  log('  skipped: 0')
  log('  not_applicable: 0')
  log(`  assertions_total: ${aTotal}`)
  log(`  assertions_executed: ${aExe}`)
  log(`  assertions_blocked: ${aBlk}`)
  log(`  assertions_failed: ${nExeFail}`)
  log(`  accepted_via_alternative: ${nViaAlt}`)
  log(`  fully_verifiable_cases: ${recs.filter((r) => r.blocked.length === 0).length}`)
  log(`  fixture_sha256_before: ${shaBefore}`)
  log(`  fixture_sha256_after: ${shaAfter}`)
  log(`  fixture_sha256_unchanged: ${shaBefore === FIX_SHA256 && shaAfter === FIX_SHA256}`)
  log('```')

  console.log(out.join('\n'))
  const bad = nFail > 0 || metaErrs.length > 0
  return { code: bad ? 1 : 0 }
}

// ════════════════════════════════════════════════════════════════════
// 6. IS_MAIN 守卫：被 import 时只导出，不执行、不 exit
// ════════════════════════════════════════════════════════════════════
const IS_MAIN = (() => {
  try {
    const self = fileURLToPath(import.meta.url)
    const arg = process.argv[1] ? path.resolve(process.argv[1]) : ''
    return arg !== '' && path.resolve(self) === arg
  } catch { return false }
})()

export async function run() { return main() }

if (IS_MAIN) {
  const res = await main()
  process.exit(res.code)
}
