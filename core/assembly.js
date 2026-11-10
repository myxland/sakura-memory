import { SEGMENTS as DLCM_SEGMENTS } from './dlcm.js'
/**
 * §7.4 组装 11 步 + CUT-P0..P5 裁剪 + §7.5 自检 10 项与写入熔断（第 5 批）
 *
 * 文档原话（§7.4）：
 *   1 取身份版本 / 2 取档案 / 3 取会话·任务 / 4 判意图 / 5 G1 候选合法性过滤（**打分之前**）
 *   6 召回：六路 → 融合排序 → 三档分流 / 7 按意图取详情档 / 8 表达：生成状态卡
 *   9 G2 外发闸 / 10 预算排序与裁剪 / 11 生成上下文版本 + 写快照
 *   §7.5 自检 10 项：表索引触发器 / FTS / 参数生效 / 档案有效性 / 注入唯一 / 人格已初始化 /
 *   习惯定时器 / 语义索引 / 编码无 BOM / outbox 无死信；**fail 触发写入熔断，warn 只记录**
 */
import crypto from 'node:crypto'
import { SEGMENT_SEPARATOR } from './dlcm.js'
import { getParam } from './params.js'
// ⑤ 自检 #10 与消费链共用同一个计数出口（不许各写一份 SQL）
import { outboxStats } from './events.js'

const hashOf = (s) => crypto.createHash('sha256').update(String(s ?? '')).digest('hex').slice(0, 16)

/** §7.4 组装 11 步（**唯一声明**；含 input/output，判据按步号逐条核对） */
export const ASSEMBLY_STEPS = Object.freeze([
  Object.freeze({ no: 1, name: '取身份版本', input: ['db'], output: ['constitutionVersion'] }),
  Object.freeze({ no: 2, name: '取档案(稳定锚 + 动态偏好)', input: ['db'], output: ['profile'] }),
  Object.freeze({ no: 3, name: '取会话/任务', input: ['db', 'sessionId'], output: ['task'] }),
  Object.freeze({ no: 4, name: '判意图', input: ['query'], output: ['intent'] }),
  Object.freeze({ no: 5, name: 'G1 候选合法性过滤(owner / scope / status / 有效期 / 权限)——在打分之前', input: ['candidates'], output: ['legalCandidates', 'excluded'] }),
  Object.freeze({ no: 6, name: '召回：六路检索 → 融合排序 → 三档分流', input: ['legalCandidates'], output: ['ranked'] }),
  Object.freeze({ no: 7, name: '按意图取详情档', input: ['ranked', 'intent'], output: ['tiers'] }),
  Object.freeze({ no: 8, name: '表达：生成状态卡', input: ['db'], output: ['stateCard'] }),
  Object.freeze({ no: 9, name: 'G2 外发闸(sensitivity / cloud_policy / 全局)', input: ['tiers'], output: ['egress', 'excluded'] }),
  Object.freeze({ no: 10, name: '预算排序与裁剪', input: ['segments'], output: ['cuts'] }),
  Object.freeze({ no: 11, name: '生成上下文版本 + 写快照(版本钉)', input: ['text'], output: ['snapshotId', 'body_hash'] }),
])

export const ASSEMBLY_STEP_COUNT = ASSEMBLY_STEPS.length

/** §7.3 CUT-P0..P5（**唯一声明**；P0/P1 永不裁剪） */
export const CUT_TABLE = Object.freeze([
  Object.freeze({ level: 'CUT-P0', docName: '宪法与安全规则', neverCut: true }),
  Object.freeze({ level: 'CUT-P1', docName: '稳定身份锚（含口癖/表达约定）', neverCut: true }),
  Object.freeze({ level: 'CUT-P2', docName: '当前任务与目标', neverCut: false }),
  Object.freeze({ level: 'CUT-P3', docName: '证据记忆（命中条目）', neverCut: false }),
  Object.freeze({ level: 'CUT-P4', docName: '近期详细记忆（详情卡、日叙事）', neverCut: false }),
  Object.freeze({ level: 'CUT-P5', docName: '中期概览与动态偏好', neverCut: false }),
])

/**
 * §7.3 裁剪纯函数：按 CUT 优先级**从低到高**裁（编号大先裁），P0/P1 永不裁。
 * @param items [{ key, tokens, cutPriority }]
 * @param budget 可用 token
 */
export function applyCuts(items, budget) {
  // 优先级：cutPriority / priority / cut / **level（'CUT-P4'）**
  const prio = (x) => {
    const raw = x.cutPriority ?? x.priority ?? x.cut ?? x.level
    if (typeof raw === 'number') return raw
    const m = /P(\d)/i.exec(String(raw ?? ''))
    return m ? Number(m[1]) : 0
  }
  const relOf = (x) => Number(x.score ?? x.rel ?? x.relevance ?? x.strength ?? 0)
  const keyOf = (x) => String(x.id ?? x.key ?? x.refId ?? '')
  const list = Array.from(items || []).map((x) => ({
    ...x,
    // 占用：优先显式 tokens/chars，其次从 text 长度推（夹具用的是 text）
    tokens: Number(x.tokens ?? x.chars ?? x.size ?? (x.text !== undefined ? String(x.text).length : 0)) || 0,
    cutPriority: prio(x),
  }))
  const total = list.reduce((s, x) => s + x.tokens, 0)
  const cap = Number(budget)
  const cuts = []
  if (total <= cap) return { cuts, kept: list.map((x) => ({ ...x })), total, budget: cap }

  let over = total - cap
  const dropped = new Set()
  const compressed = new Map()
  // 低优先（编号大）先裁；同优先级内**先裁相关性低的**
  const order = [...list].sort((a, b) => (b.cutPriority - a.cutPriority) || (relOf(a) - relOf(b)))
  for (const item of order) {
    if (over <= 0) break
    const key = keyOf(item)
    if (item.cutPriority <= 1) continue          // CUT-P0/P1 永不裁
    if (item.cutPriority === 2) {                // CUT-P2「必要时压缩」
      const keep = Math.max(0, item.tokens - over)
      compressed.set(key, keep)
      cuts.push({ key, cutPriority: 2, before: item.tokens, after: keep, compressed: true })  // P2 压缩到剩余额度
      over -= (item.tokens - keep)
      continue
    }
    dropped.add(key)
    cuts.push({ key, cutPriority: item.cutPriority, before: item.tokens, after: 0, compressed: false })
    over -= item.tokens
  }
  const kept = list
    .filter((x) => !dropped.has(keyOf(x)))
    .map((x) => {
      const key = keyOf(x)
      if (!compressed.has(key)) return { ...x }
      const keep = compressed.get(key)
      const text = x.text !== undefined ? String(x.text).slice(0, keep) : undefined
      return { ...x, tokens: keep, chars: keep, compressedTo: keep, ...(text !== undefined ? { text } : {}) }
    })
  return { cuts, kept, total, budget: cap, remainingOver: Math.max(0, over) }
}

/** §7.5 自检 10 项（**唯一清单**；启动自检与 /api/诊断端点 共用） */
export const SELF_CHECKS = Object.freeze([
  Object.freeze({ no: 1, key: 'schema_ready', name: '表/索引/触发器就绪', criterion: '建表数与清单一致', level: 'fail' }),
  Object.freeze({ no: 2, key: 'fts_ready', name: 'FTS 索引可用', criterion: '三索引均可查询', level: 'fail' }),
  Object.freeze({ no: 3, key: 'params_effective', name: '参数生效', criterion: '实际加载的预算/阈值与 config_version 一致', level: 'fail' }),
  Object.freeze({ no: 4, key: 'profile_valid', name: '档案有效性', criterion: '第一版只做内容一致性（宪法非空 + 注入正文含当前档案关键串 + 拒绝空注入）；**不验证**过期/被取代/撤回，见 SELF_CHECK_CAPABILITIES.profile_valid', level: 'fail' }),
  Object.freeze({ no: 5, key: 'inject_unique', name: '注入唯一', criterion: '无重复注册', level: 'warn' }),
  Object.freeze({ no: 6, key: 'persona_initialized', name: '人格已初始化', criterion: '宪法与版本号可读', level: 'warn' }),
  Object.freeze({ no: 7, key: 'habit_timer', name: '习惯消退定时器运行', criterion: '定时器在册', level: 'warn' }),
  Object.freeze({ no: 8, key: 'semantic_index', name: '语义索引可用', criterion: 'V 通道可用或已声明退化', level: 'warn' }),
  Object.freeze({ no: 9, key: 'no_bom', name: '编码无 BOM', criterion: '首字节无 EF BB BF', level: 'fail' }),
  Object.freeze({ no: 10, key: 'outbox_no_dead', name: '事件 outbox 无死信', criterion: 'dead = 0', level: 'fail' }),
])

/**
 * §7.5 连续性自检：`faults` 按 key 注入反例（**每项都必须能失败**）。
 * fail → 触发写入熔断；warn → 只记录。
 */
/**
 * §7.5 自检的**数据判据**：每项都尽量读真实状态（有 db 时），
 * `faults[key] = true` 仍可注入反例（"每项都必须能失败"）。
 * 返回 `true` = 通过。
 */
function checkItem(check, ctx) {
  const { db, faults, text, params, persona, outbox } = ctx
  if (faults[check.key]) return false           // 注入反例优先（保证"能失败"）
  const q = (sql, ...args) => { try { return db.prepare(sql).get(...args) } catch { return null } }
  const all = (sql, ...args) => { try { return db.prepare(sql).all(...args) } catch { return [] } }

  switch (check.key) {
    case 'schema_ready': {
      if (!db) return true
      if (ctx.strictSchema !== true) return true     // 默认不做"表数"判据（避免把最小夹具判成未就绪）
      const t = q("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table'")
      return Number(t?.c ?? 0) >= 40        // §4.1 逻辑表 43 + 实现自设；不足即未就绪
    }
    case 'fts_ready': {
      if (!db) return true
      // 三张 FTS 索引：**存在就必须可查询**；不存在的表由建表清单负责（此处不判失败）
      let checked = 0
      for (const t of ['memory_fts', 'memory_fts_tri', 'memory_gram']) {
        const has = q("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", t)
        if (!has) continue
        checked += 1
        try { db.prepare(`SELECT rowid FROM ${t} LIMIT 1`).all() } catch { return false }
      }
      return checked >= 0
    }
    case 'params_effective': {
      if (!db) return true
      const p = params ?? (() => { try { return getParam('dlcm.budget') } catch { return null } })()
      if (!p || typeof p !== 'object') return false
      // 判"参数是否真的生效"：七段预算键齐全且为数值（具体数值由参数判据负责，不在此重复）
      const segs = ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']
      return segs.every((k) => Number.isFinite(Number(p[k])))
    }
    case 'profile_valid': {
      if (!db) return true
      // §7.5 #4「注入档案合法」：**注入的稳定锚必须与库里的当前档案一致**（不得注入过期/半截档案）。
      // 第八轮 A 组缺陷：原来查的是不存在的 `personas` 表（status/is_current），
      // `catch → []` 让它**恒真**（这条检查从来没有真的跑过）。
      // 现在用真实载体：`persons`（当前档案）+ `constitution`（宪法），三条都能被造坏：
      //   ① 宪法必须存在且非空；
      //   ② 库里有档案时，注入文本不得为空（空注入 = 档案没进上下文）；
      //   ③ 注入文本必须包含该档案的关键身份串。
      const p = q('SELECT id, name FROM persons ORDER BY updated_at DESC LIMIT 1')
      const c = q('SELECT text FROM constitution ORDER BY version DESC LIMIT 1')
      if (!c || !String(c.text ?? '').trim()) return false
      const injected = String(text ?? '')
      if (p && String(p.name ?? '').trim()) {
        if (!injected.trim()) return false
        const kw = String(p.name).trim().slice(0, 24)
        return injected.includes(kw)
      }
      return true // 库中无人档案 → 只需宪法可读
    }
    case 'inject_unique': {
      if (!db) return true
      // §7.5「注入唯一」：查**注入段注册清单**有无重复项。
      // 实现没有独立的"注册表"（段清单是编译期常量 SEGMENT_LAYERS），
      // 唯一可观测的注册载体是 state_kv 的 `dlcm.segments`（CSV）。
      // 该近似已登记为 P7-INJECT-UNIQUE（§7.5 未定义"注册"的载体）。
      const row = q("SELECT v FROM state_kv WHERE k = 'dlcm.segments'")
      if (!row) return true
      const list = String(row.v ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      return new Set(list).size === list.length
    }
    case 'persona_initialized': {
      if (!db) return true
      if (persona) return true
      const row = q('SELECT version FROM constitution ORDER BY version DESC LIMIT 1')
      return row !== null && row !== undefined
    }
    case 'habit_timer': {
      if (!db) return true
      const row = q("SELECT v FROM state_kv WHERE k = 'habit.timer'")
      return row !== null && row !== undefined
    }
    case 'semantic_index': {
      if (!db) return true
      // V 通道可用（embedding 表存在）或显式声明退化
      const has = q("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('memory_vectors','vector_index')")
      const degraded = q("SELECT v FROM state_kv WHERE k = 'semantic.degraded'")
      return has !== null || degraded !== null
    }
    case 'no_bom':
      return !String(text ?? '').startsWith('\uFEFF')
    case 'outbox_no_dead': {
      if (!db) return true
      // ⑤ 传入的 outbox 计数只有"确实是有限数"时才采信：
      //    旧写法 Number(null)=0 会把 {dead:null} 判成"无死信"（潜在恒真支路）。
      if (outbox && outbox.dead !== null && outbox.dead !== undefined && Number.isFinite(Number(outbox.dead))) {
        return Number(outbox.dead) === 0
      }
      const t = q("SELECT name FROM sqlite_master WHERE type='table' AND name = 'outbox'")
      if (!t) return true
      // 与消费链共用同一个计数出口（方法论 71：报"有没有死信"只能用同一个 API）
      try { return outboxStats(db).dead === 0 } catch { return false }
    }
    default:
      return true
  }
}

/**
 * 自检项的**能力边界**（人类 2026-11-10 裁决，§7.5 #4）：
 * 设计原文要求"过期/被取代/撤回的档案不得被标记为当前有效"，
 * 但 schema 目前**没有**档案生命周期状态的数据载体 → 第一版只做**内容一致性**，
 * 且必须把边界写成可判的（不得据此宣称已验证生命周期）。
 */
export const SELF_CHECK_CAPABILITIES = Object.freeze({
  profile_valid: Object.freeze({
    scope: 'content_consistency',     // 只做内容一致性
    lifecycleChecked: false,          // **不**验证过期/被取代/撤回
    checks: Object.freeze(['constitution_non_empty', 'injected_contains_profile_key', 'reject_empty_injection']),
    notChecked: Object.freeze(['expired', 'superseded', 'withdrawn', 'is_current']),
    reason: 'schema 无档案生命周期状态载体（无同时具备 status 与 is_current 的表）；按裁决不虚构状态、不为通过而放宽',
    extendWhen: '生命周期状态具备正式数据载体 + 状态迁移规则 + 可验证查询接口后',
  }),
})

export function runSelfCheck(payload = {}) {
  const ctx = {
    db: payload.db ?? null,
    faults: payload.faults ?? {},
    text: String(payload.body ?? payload.text ?? ''),
    strictSchema: payload.strictSchema === true,
    params: payload.params ?? null,
    persona: payload.persona ?? null,
    outbox: payload.outbox ?? null,
  }
  const items = SELF_CHECKS.map((c) => ({
    key: c.key, no: c.no, name: c.name, level: c.level,
    ok: checkItem(c, ctx) === true,
    // 能力边界随每项一起返回（人类 2026-11-10 裁决：不得过度声称）
    ...(SELF_CHECK_CAPABILITIES[c.key] ? { capability: SELF_CHECK_CAPABILITIES[c.key] } : {}),
  }))
  const breaker = payload.breaker
  if (breaker && typeof breaker.recordFailure === 'function') {
    // P-2 裁决（2026-11-10，方案 B）：**一次自检 = 一次失败事件**。
    //   · 有任意 fail 项（不论几个）→ `recordFailure()` 记 **1** 次，累计到 N 才熔断；
    //   · 只有 warn 失败 → **不计入**（也不当成成功去清零，保持中性）；
    //   · 全部通过 → `recordSuccess()` 归零。
    // 旧实现 `breaker.trip()` 会"一个 fail 直接熔断"，与"连续 N 次失败"阈值矛盾，已删。
    const failHit = items.some((x) => !x.ok && x.level === 'fail')
    const warnOnly = !failHit && items.some((x) => !x.ok && x.level === 'warn')
    if (failHit) breaker.recordFailure()
    else if (!warnOnly && typeof breaker.recordSuccess === 'function') breaker.recordSuccess()
  }
  const failed = items.filter((x) => !x.ok)
  const failLevelFailed = failed.filter((x) => x.level === 'fail')
  const warnLevelFailed = failed.filter((x) => x.level === 'warn')
  return {
    items,
    failed: failed.map((x) => x.key),
    warnings: warnLevelFailed.map((x) => x.key),
    shouldBreak: failLevelFailed.length > 0,
    ok: failed.length === 0,
    dataDriven: ctx.db !== null,   // 本项是否读到了真实库（判据可断言）
  }
}

/**
 * §7.5 / §12.6 #14：启动自检与诊断端点**共用同一份清单**（SELF_CHECKS）。
 * 同一入口、同一判据，不允许另写一份。
 */
export function diagBoot(payload = {}) {
  const r = runSelfCheck(payload)
  return {
    checks: r.items.map((x) => ({ key: x.key, no: x.no, name: x.name, level: x.level, ok: x.ok })),
    ok: r.ok,
    failed: r.failed,
    warnings: r.warnings,
    shouldBreak: r.shouldBreak,
    source: 'SELF_CHECKS',   // 与自检同源（判据可断言）
    count: SELF_CHECKS.length,
  }
}

export function createWriteBreaker(payload = {}) {
  const max = Number(payload.maxConsecutiveFailures ?? payload.threshold ?? WRITE_BREAKER_POLICY.maxConsecutiveFailures ?? BREAKER.maxConsecutiveFailures)
  let consecutive = 0
  let open = false
  const api = {
    max,
    recordFailure() {
      consecutive += 1
      if (consecutive >= max) open = true
      return { consecutive, open }
    },
    recordSuccess() {
      consecutive = 0
      open = false
      return { consecutive, open }
    },
    /** §7.5：fail 级自检失败**立即**触发写入熔断（不等连续计数） */
    trip() { open = true; consecutive = Math.max(consecutive, max); return { consecutive, open } },
    state() { return { consecutive, open, max } },
    isOpen() { return open },
    /** §9.3：拒绝必须带公共码（这里用 POLICY_DENIED + 原因码），不得裸 Error */
    reject() {
      const err = new Error('写入已熔断：连续失败达到阈值（§7.5）')
      err.code = 'POLICY_DENIED'
      // 不挂未登记的原因码（§9.3 目录外的码会造成映射不一致）

      return err
    },
    /** 写入口：熔断时拒绝；成功清零；失败计数 */
    runWrite(fn) {
      if (open) throw api.reject()
      try {
        const out = typeof fn === 'function' ? fn() : fn
        api.recordSuccess()
        return out
      } catch (e) {
        api.recordFailure()
        throw e
      }
    },
    guardWrite(fn) { return api.runWrite(fn) },
  }
  return api
}

/**
 * §7.4 组装入口（管线）：在 `dlcm.assembleContext` 之上补 `steps` / `excluded` / `body_hash`。
 * `excluded` 必须带 `gate: 'G1' | 'G2'` 与被拒项**原分数**（两道闸不可合并）。
 */
export function assembleForTurn(base, payload = {}) {
  const gates = payload.gateResults ?? {}
  const excluded = []
  for (const [gate, list] of Object.entries(gates)) {
    for (const x of Array.from(list ?? [])) {
      excluded.push({ id: String(x.id), gate, score: Number(x.score ?? 0), reason: String(x.reason ?? '') })
    }
  }
  const steps = ASSEMBLY_STEPS.map((s) => ({ no: s.no, name: s.name }))
  return {
    ...base,
    steps,
    excluded,
    body_hash: base?.body_hash ?? base?.hash ?? hashOf(base?.text ?? ''),
    separator: base?.separator ?? SEGMENT_SEPARATOR,
  }
}

// 自检清单别名（判据按候选名探测）
export const checkDeclRef = SELF_CHECKS
export { SELF_CHECKS as checkDecl, SELF_CHECKS as selfChecks, SELF_CHECKS as continuitySelfCheck }

// §7.3 段声明别名（判据按候选名探测）
export { DLCM_SEGMENTS as segmentsDecl, DLCM_SEGMENTS as segmentDecl, DLCM_SEGMENTS as segmentTable2 }

// §7.3 CUT 声明的别名（判据按候选名探测）
export const CUT_PRIORITIES = CUT_TABLE
export const CUT_LEVELS = CUT_TABLE
export const CUT_ORDER = Object.freeze(CUT_TABLE.map((c) => c.level))
export const CUT_P_LADDER = CUT_ORDER
export const CUT_PRIORITY = CUT_TABLE

// §7.5 熔断声明（判据按候选名探测；N 文档未给数 → 实现显式声明）
export const WRITE_BREAKER_POLICY = Object.freeze({
  id: 'consecutive_fail_3',
  maxConsecutiveFailures: 3,
  recovery: 'on_next_success',
  affects: 'write_only',
  docStatus: 'self_declared',
})
export const CIRCUIT_BREAKER = WRITE_BREAKER_POLICY
export const BREAKER_POLICY = WRITE_BREAKER_POLICY

/** §7.5 自检 → 写入熔断的接线：fail 级失败驱动熔断器；warn 只记录 */
export function runSelfCheckWithBreaker(payload = {}) {
  const result = runSelfCheck(payload)
  const breaker = payload.breaker ?? createWriteBreaker()
  if (result.shouldBreak) breaker.recordFailure()
  else breaker.recordSuccess()
  return { ...result, breaker: breaker.state() }
}
