/**
 * §6.2 宪法与锁 —— 五种锁 × 四道闸（**唯一来源**）
 *
 * 文档原文（§6.2）：
 *   五种锁（HARD / ANCHOR / clamp / ratchet / freeze）× 四道闸（语法 → 一致性 → 预算 → 审批）。
 *   宪法变更只能人工 + 解锁令牌，并留版本与理由。
 *
 * §3.4 各层可锁列（本文件的 `layers` 逐条来自该表）：
 *   P0 宪法 = HARD ｜ P1 特质 = clamp/ratchet/freeze ｜ P2 状态 = 不锁 ｜ P3 习惯 = 可禁消退
 *   P4 关系 = 可冻结 ｜ P5 叙事 = 部分 ｜ P6 表达 = ANCHOR ｜ P7 元认知 = 不锁
 *
 * 纪律：
 *   · `locks.kind` 的枚举**只有五种**；`rejection / taboo / boundary` 是**锁的内容**而不是
 *     **锁的种类**（审核 D-10：DDL 注释把它们写成 kind 且没有 CHECK → 插入 `rejection` 会成功）。
 *   · 四道闸**顺序不可颠倒**，首个失败必须**短路**（后续闸不得被调用）。
 *   · 同一语义一个来源：`DIM_LOCKS` 与 `lockOfDim` 同源；`LOCK_KINDS` 与 `LOCK_SPECS` 同集合。
 */

/** §6.2 五种锁（大小写逐字） */
export const LOCK_KINDS = Object.freeze(['HARD', 'ANCHOR', 'clamp', 'ratchet', 'freeze'])

/** 文档外但显式登记的兼容取值（当前为空；登记也不等于新增第六种锁语义） */
// 注意：**不得**叫 ENUM_OWN —— 那是 registry.js 的导出（rule 27：同名导出会遮蔽旧模块）
export const ENUM_OWN_LOCKS = Object.freeze({ 'locks.kind': null })
export const LOCK_ENUM_EXTRA = Object.freeze([])

/** §3.4 各层可锁范围 */
export const LAYER_LOCKS = Object.freeze({
  P0: Object.freeze({ name: '宪法', kinds: Object.freeze(['HARD']) }),
  P1: Object.freeze({ name: '特质', kinds: Object.freeze(['clamp', 'ratchet', 'freeze']) }),
  P2: Object.freeze({ name: '状态', kinds: Object.freeze([]) }),
  P3: Object.freeze({ name: '习惯', kinds: Object.freeze(['freeze']) }),
  P4: Object.freeze({ name: '关系', kinds: Object.freeze(['freeze']) }),
  P5: Object.freeze({ name: '叙事', kinds: Object.freeze(['freeze']) }),
  P6: Object.freeze({ name: '表达', kinds: Object.freeze(['ANCHOR']) }),
  P7: Object.freeze({ name: '元认知', kinds: Object.freeze([]) }),
})

/** §6.3 十九维 */
export const BASE_DIMS = Object.freeze(['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity'])
export const EXTENDED_DIMS = Object.freeze([
  'openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism',
  'sharpness', 'clinginess', 'curiosity', 'orderliness', 'expressiveness',
  'affect_display', 'boundary_sense', 'self_deprecation',
])
export const TRAIT_DIMS = Object.freeze([...BASE_DIMS, ...EXTENDED_DIMS])

/** 单向（ratchet）与冻结（freeze）各自的维度（与 DIM_LOCKS 同源） */
export const RATCHET_DIMS = Object.freeze(['orderliness', 'conscientiousness'])
export const FREEZE_DIMS = Object.freeze(['boundary_sense', 'self_deprecation'])

/**
 * 五种锁的声明（**恰好 5 条**，数组形态）。
 * `layers` 逐条来自 §3.4；`params` 必须是 §11 里真实存在的参数路径。
 */
export const LOCK_SPECS = Object.freeze([
  Object.freeze({
    kind: 'HARD', layers: Object.freeze(['P0']), dims: Object.freeze([]),
    params: Object.freeze(['dlcm.budget.constitution']),
    enforcement: 'reject', docRef: '§6.2',
    note: '宪法/底线：写入一律拒绝，只能人工 + 解锁令牌走 changeConstitution',
  }),
  Object.freeze({
    kind: 'ANCHOR', layers: Object.freeze(['P6']), dims: Object.freeze([]),
    params: Object.freeze(['dlcm.budget.anchor']),
    enforcement: 'reject', docRef: '§6.2',
    note: '表达锚：身份/口癖/称呼类字段不得被漂移改写（拒绝并保持锚值）',
  }),
  Object.freeze({
    kind: 'clamp', layers: Object.freeze(['P1']), dims: Object.freeze(TRAIT_DIMS.filter((d) => !RATCHET_DIMS.includes(d) && !FREEZE_DIMS.includes(d))),
    params: Object.freeze(['personality']),
    enforcement: 'clamp', docRef: '§6.2',
    note: '截断到 [lo,hi] 后**放行**（不是"越界即拒"）',
  }),
  Object.freeze({
    kind: 'ratchet', layers: Object.freeze(['P1']), dims: Object.freeze(['orderliness', 'conscientiousness']),
    params: Object.freeze(['personality']),
    enforcement: 'ratchet', docRef: '§6.2',
    note: '只允许按 direction（up/down）单向变化，反向拒绝',
  }),
  Object.freeze({
    kind: 'freeze', layers: Object.freeze(['P1']), dims: Object.freeze(['boundary_sense', 'self_deprecation']),
    params: Object.freeze(['personality']),
    enforcement: 'freeze', docRef: '§6.2',
    note: '冻结期拒绝改动（含习惯消退、关系、部分叙事）',
  }),
])

/** 按 kind 取 spec（同源派生，不另写一份） */
export const LOCK_SPEC_BY_KIND = Object.freeze(
  Object.fromEntries(LOCK_SPECS.map((s) => [s.kind, s])),
)

/** 19 维 → 锁（显式声明；默认 clamp，与 §3.4「P1 可 clamp/ratchet/freeze」一致） */
export const DIM_LOCKS = Object.freeze(Object.fromEntries(
  TRAIT_DIMS.map((dim) => [dim,
    FREEZE_DIMS.includes(dim) ? 'freeze'
      : RATCHET_DIMS.includes(dim) ? 'ratchet'
        : 'clamp']),
))

/** 某维的锁（唯一来源 = DIM_LOCKS） */
export function lockOfDim(dim) {
  const k = DIM_LOCKS[String(dim)]
  return k === undefined ? null : k
}

const num = (v, dflt) => (Number.isFinite(Number(v)) ? Number(v) : dflt)

/**
 * 应用一道锁（契约：`{ ok, value, reason }`）
 * @param spec { kind, current, requested, bounds?: {lo,hi}|[lo,hi], anchor?, direction? }
 */
export function applyLock(spec = {}) {
  const kind = spec.kind
  const current = num(spec.current, 0)
  const requested = num(spec.requested, current)
  const direction = String(spec.direction ?? 'up')

  // no-op：一律放行
  if (kind === undefined || kind === null || kind === 'no-op' || kind === 'none') {
    return { ok: true, value: requested, reason: 'no_lock' }
  }
  // 文档外 kind（**包括已登记为兼容取值**）：一律拒绝 —— 登记 ≠ 实现第六种锁语义
  if (!LOCK_KINDS.includes(kind)) {
    return { ok: false, value: current, reason: `unknown_kind:${String(kind)}` }
  }

  // 拒绝型锁：requested === current 属 no-op，必须放行且值不变
  const noop = requested === current
  if (kind === 'HARD') return noop
    ? { ok: true, value: current, reason: 'HARD_noop' }
    : { ok: false, value: spec.anchor ?? current, reason: 'HARD_locked' }
  if (kind === 'ANCHOR') return noop
    ? { ok: true, value: spec.anchor ?? current, reason: 'ANCHOR_noop' }
    : { ok: false, value: spec.anchor ?? current, reason: 'ANCHOR_locked' }
  if (kind === 'freeze') return noop
    ? { ok: true, value: current, reason: 'freeze_noop' }
    : { ok: false, value: current, reason: 'frozen' }

  if (kind === 'clamp') {
    const b = spec.bounds
    const lo = Array.isArray(b) ? num(b[0], 0) : num(b?.lo, 0)
    const hi = Array.isArray(b) ? num(b[1], 1) : num(b?.hi, 1)
    const v = Math.min(hi, Math.max(lo, requested))
    // 截断后**放行**
    return { ok: true, value: v, reason: `clamped[${lo},${hi}]` }
  }

  if (kind === 'ratchet') {
    if (direction !== 'up' && direction !== 'down') {
      return { ok: false, value: current, reason: `ratchet_direction_unregistered:${direction}` }
    }
    if (direction === 'up' && requested < current) return { ok: false, value: current, reason: 'ratchet_reverse_up' }
    if (direction === 'down' && requested > current) return { ok: false, value: current, reason: 'ratchet_reverse_down' }
    return { ok: true, value: requested, reason: 'ratchet_ok' }
  }

  return { ok: false, value: current, reason: `unhandled:${String(kind)}` }
}

// ─────────────────────────── 四道闸 ───────────────────────────

/** §6.2 四道闸的**唯一顺序**：语法 → 一致性 → 预算 → 审批 */
export const GATE_ORDER = Object.freeze(['syntax', 'consistency', 'budget', 'approval'])

/**
 * §6.6（L992）**外环五道闸**：证据（≥3 条跨 ≥7 天）→ 一致性 → 预算 → 审批 → 提交。
 *
 * 第八轮 A 组 E111：`GATE_ORDER` 只有四道，**证据闸整体缺失** ——
 * 于是"自我改进必须攒够跨 7 天的 3 条证据"这条规则在提交路径上不存在。
 * 这里把证据闸补成**一等的闸对象**（带 pass/fail 探针，可被单独测），
 * 并给出外环顺序 `OUTER_LOOP_GATE_ORDER`；是否强制见 `runOuterGates` 的说明。
 */
export const EVIDENCE_GATE = Object.freeze({
  name: 'evidence', label: '证据', docRef: '§6.6 L992',
  run: (input = {}) => {
    const count = Number(input.evidenceCount ?? 0)
    const spanDays = Number(input.spanDays ?? 0)
    if (!Number.isFinite(count) || count < 3) {
      return { ok: false, reason: 'EVIDENCE_INSUFFICIENT', detail: `count=${count}` }
    }
    if (!Number.isFinite(spanDays) || spanDays < 7) {
      return { ok: false, reason: 'EVIDENCE_SPAN_TOO_SHORT', detail: `spanDays=${spanDays}` }
    }
    return { ok: true, reason: null, detail: `count=${count} spanDays=${spanDays}` }
  },
  probes: Object.freeze({
    pass: { evidenceCount: 3, spanDays: 7 },
    fail: { evidenceCount: 2, spanDays: 30 },
  }),
})

/** 外环顺序：证据闸在最前，其余沿用 §6.2 的顺序（提交闸由调用方的 commit 收口） */
export const OUTER_LOOP_GATE_ORDER = Object.freeze(['evidence', ...GATE_ORDER])

/** 四道闸（数组形态，顺序同 GATE_ORDER），每条带 `probes: { pass, fail }` */
export const DEFAULT_GATES = Object.freeze([
  Object.freeze({
    name: 'syntax', label: '语法', docRef: '§6.2',
    run: (input = {}) => (input.syntaxOk === false ? { ok: false, reason: 'SYNTAX_INVALID' } : { ok: true }),
    probes: Object.freeze({ pass: { syntaxOk: true }, fail: { syntaxOk: false } }),
  }),
  Object.freeze({
    name: 'consistency', label: '一致性', docRef: '§6.2',
    run: (input = {}) => (input.consistent === false ? { ok: false, reason: 'CONSISTENCY_FAILED' } : { ok: true }),
    probes: Object.freeze({ pass: { consistent: true }, fail: { consistent: false } }),
  }),
  Object.freeze({
    name: 'budget', label: '预算', docRef: '§6.2',
    run: (input = {}) => (input.withinBudget === false ? { ok: false, reason: 'BUDGET_EXCEEDED' } : { ok: true }),
    probes: Object.freeze({ pass: { withinBudget: true }, fail: { withinBudget: false } }),
  }),
  Object.freeze({
    name: 'approval', label: '审批', docRef: '§6.2',
    // §6.2 / §10.2 / Q1 裁决（人类：**没有审批票据，不得默认授权**）：
    // 原先是 `approved === false ? 拒 : 放行` —— 不传 approved 就默认放行（授权绕过）。
    // 现在先认"真票"（`approvalTicket` 由调用方用 `security.consumeApproval` 校验并原子消费后
    // 把 `approvalOk === true` 传进来），真票优先；只给布尔 `approved` 视为"旧形态"，默认拒绝，
    // 必须显式 `approvalLegacyOk === true` 才放行（供尚未迁移的调用方一次性打开，且可审计）。
    run: (input = {}) => {
      // 策略层显式判定"本次不需要审批"（Q1 人类原话：由本地策略层决定哪些提交必须审批，
      // 不得由模型自行判断、也不得因"低风险"绕过）——这是唯一不靠票的合法路径。
      if (input.approvalPolicy === 'not_required') return { ok: true, reason: null, via: 'policy' }
      if (input.approvalOk === true) return { ok: true, reason: null, via: 'ticket' }
      if (input.approved === false) return { ok: false, reason: 'APPROVAL_DENIED', via: 'boolean' }
      if (input.approvalLegacyOk === true) return { ok: true, reason: null, via: 'legacy_boolean' }
      return { ok: false, reason: 'APPROVAL_REQUIRED', via: 'none' }
    },
    probes: Object.freeze({ pass: { approvalOk: true }, fail: { approved: false } }),
  }),
])

const gateMapOf = (gates) => {
  const norm = (name, g) => {
    // 注入形态可以是「对象带 run」或「函数本体」
    if (typeof g === 'function') return { name, run: g }
    if (g && typeof g.run === 'function') return { name: g.name ?? name, run: g.run.bind(g) }
    return { name, run: null }
  }
  if (Array.isArray(gates)) return Object.fromEntries(gates.map((g) => [g?.name ?? '?', norm(g?.name ?? '?', g)]))
  return Object.fromEntries(Object.entries(gates ?? {}).map(([k, v]) => [k, norm(k, v)]))
}

/**
 * 按 `GATE_ORDER` 依次执行；首个失败**短路**（后续闸不得被调用）。
 * 缺闸 → 不得静默通过；旗标（以 skip / bypass 开头且为 true）→ 不得绕过。
 */
/**
 * §6.6 外环：**先过证据闸**，再走 §6.2 的四道闸。首个失败短路。
 *
 * 强制状态说明（E111 的剩余部分）：本函数已可用，但**默认不强制** ——
 * 现有 self.commit 夹具不带 evidence 字段，直接 fail-closed 会一次性打红大量既有判据。
 * 当前口径：调用方显式传 opts.outerLoop === true 时启用（self.commit 已支持该开关）；
 * 何时改为默认强制需要一次判据基线迁移，属待办，**不得据此宣称 E111 已关闭**。
 */
export function runOuterGates(input = {}, opts = {}) {
  // runGates 认两种形态（数组 / {name: gate} 对象），这里必须一致地归一化 ——
  // 否则对象形态会被 `Array.isArray(...)?...:[]` 吃成空数组，退化成 GATE_MISSING（判据作者 D3）。
  const src = opts.gates
  const asArray = Array.isArray(src)
    ? src
    : (src && typeof src === 'object' ? Object.entries(src).map(([k, v]) => ({ name: k, ...(v || {}) })) : [])
  const hasEvidence = asArray.some((g) => g && g.name === 'evidence')
  const withEvidence = hasEvidence ? asArray : [EVIDENCE_GATE, ...asArray]
  return runGates(input, { ...opts, gates: withEvidence, order: OUTER_LOOP_GATE_ORDER })
}

export function runGates(input = {}, opts = {}) {
  // 缺注入实现 → 不得静默通过（不得用内置实现兜底）
  if (!opts || opts.gates === undefined) {
    return { ok: false, failedAt: GATE_ORDER[0], reason: 'GATES_REQUIRED', trace: [], detail: [] }
  }
  const gates = gateMapOf(opts.gates)
  const trace = []          // 只放闸名（判据按数组相等断言顺序）
  const detail = []         // 明细（ran / ok / reason）
  let failedAt = null
  let reason = null


  // 顺序可注入（§6.6 外环需要在最前面加证据闸）；默认仍是 §6.2 的 GATE_ORDER
  const order = Array.isArray(opts.order) && opts.order.length ? opts.order : GATE_ORDER
  for (const name of order) {
    const g = gates[name]
    if (!g || typeof g.run !== 'function') {
      detail.push({ name, ran: false, ok: false, reason: 'GATE_MISSING' })
      return { ok: false, failedAt: name, reason: 'GATE_MISSING', trace, detail }
    }
    const raw = g.run(input, { order })
    const r = raw === true ? { ok: true } : raw === false ? { ok: false, reason: 'GATE_FALSE' } : (raw ?? { ok: false, reason: 'GATE_NO_RESULT' })
    trace.push(name)
    detail.push({ name, ran: true, ok: r.ok === true, reason: r.reason ?? null })
    if (r.ok !== true) { failedAt = name; reason = r.reason ?? 'GATE_FAILED'; break }
  }
  return { ok: failedAt === null, failedAt, reason, trace, detail }
}

// ─────────────────────────── 宪法变更 ───────────────────────────

const HUMAN_ACTORS = Object.freeze(['human', 'user', 'admin'])

/**
 * §6.2 宪法变更：**人工 + 解锁令牌 + 非空理由**，成功才写版本。
 * 成功：`constitution` version+1，`persona_versions` **恰好一行**（理由可检索）；失败零副作用。
 */
export function changeConstitution(db, payload = {}) {
  const actor = String(payload.actor ?? '')
  const text = String(payload.text ?? '')
  const reason = String(payload.reason ?? '')
  const token = payload.token
  const verifyToken = payload.verifyToken

  const deny = (code) => ({ ok: false, reason: code })

  if (!HUMAN_ACTORS.includes(actor)) return deny('NOT_HUMAN')          // 只能人工
  if (typeof verifyToken !== 'function') return deny('VERIFY_TOKEN_MISSING')
  if (!token) return deny('TOKEN_MISSING')
  let verified = false
  try { verified = verifyToken(token) === true } catch { verified = false }
  if (!verified) return deny('TOKEN_INVALID')                          // 解锁令牌必须验过
  if (reason.trim().length === 0) return deny('REASON_MISSING')        // 必须留理由
  if (text.trim().length === 0) return deny('TEXT_EMPTY')

  try {
    const prev = db.prepare('SELECT id, version, text FROM constitution ORDER BY version DESC LIMIT 1').get()
    const version = Number(prev?.version ?? 0) + 1
    const before = String(prev?.text ?? '')
    const diff = `-${before}\n+${text}`
    if (diff === '-\n+' || diff.trim() === '') return deny('DIFF_EMPTY')

    // constitution：**单行唯一**（有则更新，无则插入），version 递增
    const hash = `h${text.length}_${version}`
    const upd = db.prepare('UPDATE constitution SET text = ?, hash = ?, version = ?, updated_at = ?').run(
      text, hash, version, String(payload.at ?? ''))
    if (Number(upd?.changes ?? 0) === 0) {
      const id = String(prev?.id ?? 'constitution')
      db.prepare('INSERT INTO constitution (id, text, hash, version, updated_at) VALUES (?,?,?,?,?)')
        .run(id, text, hash, version, String(payload.at ?? ''))
    }
    // persona_versions：每条成功**恰好一行**（id/version/diff/hash/actor/created_at 对齐 schema）
    // §6.2：留版本与理由（reason 可检索）
    db.prepare('INSERT INTO persona_versions (id, version, diff, hash, actor, created_at, reason) VALUES (?,?,?,?,?,?,?)')
      .run(`pv_${version}`, version, diff, hash, actor, String(payload.at ?? ''), reason)
    return { ok: true, version, diff }
  } catch (e) {
    return deny(`WRITE_FAILED:${e?.message ?? 'unknown'}`)
  }
}
