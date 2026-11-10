#!/usr/bin/env node
/**
 * 反向证据误激活 —— **独立回归组**（A 级，新增 2026-11-10）
 *
 * 依据（唯一权威）：**人类原文**委托的 4 类回归组 + 2 条生产路径验证。
 *   ┌ 测试类型 ────────────────────────────────┬ 预期 ───────────────────────────────┐
 *   │ 1 程度/频率弱化**直接修饰主张**           │ 不得因高相似度判 valid              │
 *   │ 2 否定作用域**不覆盖主张**               │ 不得错误判反向                      │
 *   │ 3 **否定的否定**                         │ 不得错误判反向                      │
 *   │ 4 反向表达与支持表达**同时存在**         │ 按整体证据判定，必要时 uncertain    │
 *   └──────────────────────────────────────────┴────────────────────────────────────┘
 * 背景事实（人类给的原话）：claim「我很有耐心」vs evidence「我**很少**有耐心」
 *   → 修复前判 **valid（ratio 0.75）**；已在 commit 3871263 修复，但**必须固化回归组**。
 *
 * 本文件的性质（与 A 级纪律一致）：
 *   · 只判不改：不碰 `core/**`；期望值只来自人类原文，**不来自对实现现状的观察**；
 *     实现当前行为只在"能力边界 / 缺陷登记"里出现，且**不得**倒过来决定断言；
 *   · 每条都能失败（无 skip、无恒真断言）：先自标定夹具（`REV-0x`），
 *     再断言状态/原因码；"该红时必须红"由 4 条变异验证证明（见交付说明，不在本文件里跑）；
 *   · 端到端优先：能走 `memory.encode` / `memory.maintain` 的**一律走生产路径**
 *     （直接调 `evaluateRef` 只能证明纯函数，不证明它在真实链路上可达）；
 *   · 不锁未批准的具体数值：`lo / hi` 一律从导出常量取（`RELEVANCE_*_EXPERIMENTAL`
 *     是占位实验参数），断言只锁"不得 valid / 不得反向"这类**方向性**结论。
 *
 * 断言 id：
 *   REV-0x   判据自检 / 夹具标定（含"夹具真的踩到了那条分支"）
 *   RV-1..RV-8  人类给的 8 条回归项（与人类编号一一对应，不走样）
 *   W-1..W-3    人类要求补的 3 条生产路径验证
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..')
const CORE = path.join(REPO, 'core')
const SCHEMA = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
const imp = (f) => import(pathToFileURL(path.join(CORE, f)).href)

const C = await imp('claims.js')
const APIMOD = await imp('api.js')

// ════════════════════════════════════════════════════════════════════
// 0. 断言骨架（自带计数；失败 exit 1）
// ════════════════════════════════════════════════════════════════════
const CAT = {
  SELF: '判据自检（夹具标定/前置）',
  MISSING: '实现缺失',
  MISMATCH: '实现不符',
}
const CNT = { pass: 0, fail: 0 }
const BY_CAT = new Map(Object.values(CAT).map((c) => [c, { pass: 0, fail: 0 }]))
const FAILS = []
const SEEN_IDS = []
const ID_DUP = []

function show(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  try {
    const s = JSON.stringify(v)
    return s.length > 240 ? `${s.slice(0, 240)}…` : s
  } catch { return String(v) }
}
function same(a, b) {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return true
    return Math.abs(a - b) <= 1e-12
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
      return a.every((x, i) => same(x, b[i]))
    }
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b).sort()
    if (!same(ka, kb)) return false
    return ka.every((k) => same(a[k], b[k]))
  }
  return false
}
function check(cat, id, name, cond, detail = '') {
  if (SEEN_IDS.includes(id)) ID_DUP.push(id)
  SEEN_IDS.push(id)
  const bucket = BY_CAT.get(cat)
  if (cond) { CNT.pass += 1; bucket.pass += 1 } else {
    CNT.fail += 1; bucket.fail += 1
    FAILS.push({ cat, id, name, detail })
    console.log(`✗ [${cat}] ${id} ${name}${detail ? `  ← ${detail}` : ''}`)
  }
}
const eq = (cat, id, name, actual, expected) =>
  check(cat, id, name, same(actual, expected), `实际=${show(actual)} 期望=${show(expected)}`)

/** 依赖缺失/工厂不可用：**不跳过**，直接整体红（纪律：没有逃生舱） */
function fatal(what, detail) {
  console.log(`✗ [${CAT.MISSING}] REV-00 ${what}${detail ? `  ← ${detail}` : ''}`)
  console.log('\n结果：0 通过 / 1 失败')
  process.exit(1)
}
if (typeof C.evaluateRef !== 'function' || typeof C.refreshRefs !== 'function'
  || typeof C.negationScopeVerdict !== 'function' || typeof C.fragmentRelation !== 'function'
  || typeof C.relevanceOf !== 'function' || typeof C.normalizeText !== 'function') {
  fatal('claims.js 必须导出 evaluateRef / refreshRefs / negationScopeVerdict / fragmentRelation / relevanceOf / normalizeText')
}
if (typeof APIMOD.createApi !== 'function') fatal('api.js 必须导出 createApi（生产路径 = encode / maintain）')

const ST = C.REF_STATUS ?? {}
const UR = C.UNCERTAIN_REASON ?? {}
const HI = Number(C.RELEVANCE_UPPER_BOUND_EXPERIMENTAL)
const LO = Number(C.RELEVANCE_LOWER_BOUND_EXPERIMENTAL)

/**
 * "判反向"的判定口径（只认两个原因码）：
 *   · unresolved_contradiction：跨证据/同证据内未解矛盾（裁决 2 之后**同证据内**走 mixed）
 *   · direction_conflict：方向明确相反（evaluateRef 的 direction 层，E-8 走 irrelevant）
 * `mixed_evidence` 是"支持+反向同时存在"，不是"判反向"，不在此集合内（人类第 4 类单列）。
 * `ADVERSE_ONLY`（裁决 2 新增）= "只有明确反向、没有支持事实" —— 这是**判反向**的第三种形态，
 * 若不并进集合，RV-3/RV-4/RV-5/RV-8 的"不得判反向"会变成过时口径（漏掉真开火）。
 */
const ADVERSE_ONLY = 'ADVERSE_ONLY'
const REVERSE_REASONS = new Set([UR.UNRESOLVED_CONTRADICTION, UR.DIRECTION_CONFLICT, ADVERSE_ONLY].filter(Boolean))
const isReverse = (reason) => REVERSE_REASONS.has(String(reason ?? ''))
/**
 * 否定式断言的安全写法：**必须"有出参"且不是反向类**。
 * 只用 `!isReverse(d.reason)` 有个致命假绿：实现整体抛错时 `evalRef` 返回 `{__err}`，
 * `reason` 为空 → "不是反向"成立 → 一整片否定式断言集体变绿（等于实现全坏也能全绿）。
 * 因此每条否定式断言都必须先要求 `!d.__err`。
 */
const notReverse = (d) => Boolean(d) && !d.__err && !isReverse(d.reason)

// ════════════════════════════════════════════════════════════════════
// 1. 库夹具 / 生产路径调用
// ════════════════════════════════════════════════════════════════════
const T0 = '2026-01-01T00:00:00.000Z'
const T0MS = Date.parse(T0)
const DAY = 86400000
const iso = (ms) => new Date(ms).toISOString()

function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return db
}
function insertMemory(db, over = {}) {
  const row = {
    id: 'm1', memory_type: 'semantic', gist: 'x', detail: 'y', quote: 'q',
    epistemic_status: 'observed', origin: 'heard', confidence: 0.9, importance: 0.7,
    s_strength: 1, memory_strength: 0.9, r_strength: 0.9, status: 'active',
    sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null, ...over,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
  return row.id
}
/** 证据记忆：`'gist\ndetail'` 形态（反向/支持同时存在的夹具要用 detail） */
function seedFrom(db, id, text, over = {}) {
  const parts = String(text).split('\n')
  return insertMemory(db, { id, gist: parts[0], detail: parts.slice(1).join('\n'), created_at: T0, updated_at: T0, ...over })
}
/** 纯函数层：异常不炸文件，转成红的明细 */
function evalRef(db, claim, mid, opts) {
  try { return C.evaluateRef(db, claim, mid, opts) ?? { __err: 'undefined' } } catch (e) { return { __err: String(e?.message ?? e) } }
}
const dec = (r) => (r && r.__err ? `ERR:${r.__err}` : `${r?.status}/${r?.reason ?? 'null'}`)
const relOf = (claim, memText) => { try { return Number(C.relevanceOf(claim, memText).ratio) } catch { return NaN } }

// ════════════════════════════════════════════════════════════════════
// 1b. **总坏哨兵**（人类验收阻塞项）
//     `evalRef` 的 catch 只负责"把异常变成可定位的明细"，**不是**逃生舱：
//     本组 60+ 条里绝大多数是否定式（"不得 valid / 不得判反向"），异常时 reason 为空会让它们**集体变绿**。
//     所以：① 一条直接调 evaluateRef 的可用性探针（抛错即红）；
//           ② 全部否定式断言改成 `notReverse()` / `!x.__err` 形式（见 §3 起的用法）。
// ════════════════════════════════════════════════════════════════════
const PROBE = (() => {
  try {
    const db = freshDb()
    insertMemory(db, { id: 'probe_ok', gist: '我很有耐心', detail: '' })
    return C.evaluateRef(db, '我很有耐心', 'probe_ok')
  } catch (e) { return { __err: String(e?.message ?? e) } }
})()
check(CAT.MISMATCH, 'REV-11',
  '总坏哨兵：evaluateRef 对"正文与主张完全一致"的证据必须返回 valid —— 抛错/返回空即整体红（本组其余断言的 catch 只是定位手段，不许靠它把全组变绿）',
  Boolean(PROBE) && !PROBE.__err && PROBE.status === ST.VALID,
  PROBE?.__err ? `抛错/异常：${PROBE.__err}` : `实际=${show(PROBE)}`)

const claimRow = (db, claim) => db.prepare('SELECT * FROM self_claims WHERE text = ?').get(C.normalizeText(claim))
const refsOf = (db, claim) => {
  try { return JSON.parse(String(claimRow(db, claim)?.evidence_refs ?? '[]')) } catch { return [] }
}
const refOf = (db, claim, mid) => refsOf(db, claim).find((r) => String(r?.memory_id) === String(mid)) ?? null
const activeOf = (db, claim) => Number(claimRow(db, claim)?.active ?? NaN)
const countOf = (db, claim) => Number(claimRow(db, claim)?.evidence_count ?? NaN)

/**
 * 生产路径一次 encode：`memory.encode(turn, meta, ctx)`（与宿主最常用形态一致）。
 * 返回值不吞异常：抛了就转成 `__err`，让对应断言红而不是整文件崩。
 */
function encodeOnce(db, { claim, evId, evText, ...turnExtra }, { at = T0MS, ctx = {} } = {}) {
  const api = APIMOD.createApi({ db })
  if (evText !== undefined) seedFrom(db, evId, evText)
  const turn = { gist: claim, text: claim, selfClaim: claim, evidence: [{ memory_id: evId }], ...turnExtra }
  try {
    api['memory.encode'](turn, { timestamp: iso(at), idempotency_key: `rev_${crypto.randomUUID()}` }, ctx)
  } catch (e) {
    return { api, err: String(e?.message ?? e) }
  }
  return { api }
}
function maintainAt(api, ms) {
  try { return { value: api['memory.maintain'](ms) } } catch (e) { return { err: String(e?.message ?? e) } }
}

// ════════════════════════════════════════════════════════════════════
// 2. 夹具（全部取自人类原文；`几乎不` 一句按"必须含该弱化词"造自然句）
// ════════════════════════════════════════════════════════════════════
const CLAIM = '我很有耐心'
const F = {
  POS: '我很有耐心',                        // 正向对照（RV-7）
  RARE: '我很少有耐心',                      // 人类原话里的反向证据（RV-1）
  NOT_TAI: '我不太有耐心',                   // 程度弱化（RV-2）
  NOT_ZENME: '我不怎么有耐心',               // 频率弱化（RV-2）
  NOT_JIHU: '我几乎不会有耐心',              // 频率弱化（RV-2；"几乎不有耐心"不通顺，故造自然等价句，仍含「几乎不」）
  DN_QUE: '我并不缺乏耐心',                 // 否定的否定（RV-3）
  DN_MEI: '我不是没有耐心',                 // 否定的否定（RV-3）
  DN_MEI2: '我并不是没有耐心',               // 否定的否定（同族第三种形态，RV-3）
  DN_POS: '我并不缺乏耐心，我一向很有耐心',   // 双否 + 支持（RV-3 的"应为 valid"支）
  QUOTE: '她说我很少有耐心',                 // 转述（RV-4）
  HYPO: '如果我很少有耐心的话',              // 假设（RV-4）
  QUOTE2: '她说我很少回消息',                // 转述（人类原文原句，RV-4）
  HYPO2: '如果我很没耐心的话',               // 假设（人类原文原句，RV-4）
  OTHER: '他很少有耐心',                     // 主语不同 → 作用域不覆盖（RV-5）
  MIXED: '我很有耐心\n但我很少帮我妈做家务',  // 支持 + 反向同一记忆（RV-6）
  NANDE_NEG: '我难得有耐心',                 // 难得（偏否定读法，RV-8）
  NANDE_POS: '我难得这么有耐心',             // 难得（偏肯定读法，RV-8）
}

// ════════════════════════════════════════════════════════════════════
// 3. REV-0：自检 / 夹具标定
//    "不得 valid"若在**相似度本来就不高**的夹具上成立，是假绿：
//    所以先证明这些夹具的高相似度前置（> hi）与"真的踩到否定分支"。
// ════════════════════════════════════════════════════════════════════
{
  const r = (t) => relOf(CLAIM, t)
  check(CAT.SELF, 'REV-01',
    `高相似度前置：反向证据「${F.RARE}」对 claim「${CLAIM}」的词面覆盖率必须 > hi(${show(HI)})——否则"高相似度掩盖反向"这条根本没被考到`,
    r(F.RARE) > HI, `实际 ratio=${show(r(F.RARE))}`)
  check(CAT.SELF, 'REV-02',
    `高相似度前置：转述/假设两条夹具（「${F.QUOTE}」「${F.HYPO}」）覆盖率都 > hi——不做语境检查时它们会被直接判 valid，正是人类点名的误激活形态`,
    r(F.QUOTE) > HI && r(F.HYPO) > HI, `实际=${show([r(F.QUOTE), r(F.HYPO)])}`)

  const nv = (t) => { try { return C.negationScopeVerdict(CLAIM, t) } catch (e) { return { __err: String(e?.message ?? e) } } }
  check(CAT.SELF, 'REV-03',
    `夹具真的踩到了"否定候选"分支：「${F.RARE}」的 negationScopeVerdict.adverse 必须为 true（否则 RV-1 是在一条永远不 adverse 的夹具上判"不得 valid"，恒真）`,
    nv(F.RARE).adverse === true, `实际=${show(nv(F.RARE))}`)
  check(CAT.SELF, 'REV-04',
    `三种程度/频率弱化也都要踩到否定候选分支：${show([F.NOT_TAI, F.NOT_ZENME, F.NOT_JIHU])} 的 adverse 必须都为 true`,
    [F.NOT_TAI, F.NOT_ZENME, F.NOT_JIHU].every((t) => nv(t).adverse === true),
    `实际=${show([F.NOT_TAI, F.NOT_ZENME, F.NOT_JIHU].map((t) => nv(t).adverse))}`)
  check(CAT.SELF, 'REV-05',
    `否定的否定/转述/假设三条路径都由**作用域结论**（不是词表命中）关掉：「${F.DN_QUE}」/「${F.QUOTE}」的 why 必须分别落在 double_negation_or_scope_flip 与 quoted_or_hypothetical（人类原文列的判别形态）`,
    ['double_negation_or_scope_flip', 'quoted_or_hypothetical'].includes(String(nv(F.DN_QUE).why))
    && ['double_negation_or_scope_flip', 'quoted_or_hypothetical'].includes(String(nv(F.QUOTE).why)),
    `实际=${show([nv(F.DN_QUE), nv(F.QUOTE)])}`)
  check(CAT.SELF, 'REV-06',
    `"难得"不得被当成**无条件**否定标记：「${F.NANDE_NEG}」「${F.NANDE_POS}」两条都不该走 marker_hits_claim（RV-8 的前提）`,
    nv(F.NANDE_NEG).why !== 'marker_hits_claim' && nv(F.NANDE_POS).why !== 'marker_hits_claim',
    `实际=${show([nv(F.NANDE_NEG), nv(F.NANDE_POS)])}`)
  check(CAT.SELF, 'REV-07',
    `原因码齐全：direction_conflict / mixed_evidence / unresolved_contradiction 三个枚举值必须都在 UNCERTAIN_REASON 里（本组按名字判"反向"，缺了会让断言恒真）`,
    ['direction_conflict', 'mixed_evidence', 'unresolved_contradiction'].every((k) => Object.values(UR).includes(k)),
    `实际=${show(Object.values(UR))}`)
  check(CAT.SELF, 'REV-08',
    `两种"支持+反向"形态的相似度都高（同一记忆 gist 支持、detail 反向时整段 ratio=${show(relOf(CLAIM, F.MIXED))}）：RV-6 不能因为整段词面低而"顺带"不激活`,
    relOf(CLAIM, F.MIXED) > HI, `实际 ratio=${show(relOf(CLAIM, F.MIXED))}`)
  // ⚠️ 恢复人类要求的**原始严格**口径：不是 why !== 'no_marker'，而是 adverse === true。
  //    放宽成 why 比较会漏掉"词表命中但作用域被关掉"（why = scope_miss / quoted_or_hypothetical）这类实现漂移。
  check(CAT.SELF, 'REV-09',
    `"作用域不覆盖"夹具「${F.OTHER}」必须真的被**判成反向候选**：negationScopeVerdict(claim, 该片段).adverse === true（原始严格要求，不放宽成 why !== 'no_marker'），且 ratio=${show(relOf(CLAIM, F.OTHER))} ≥ lo=${show(LO)}（不是靠"无关"落地）——否则 RV-5 是在一条"压根没开火"的夹具上空转`,
    nv(F.OTHER).adverse === true && relOf(CLAIM, F.OTHER) >= LO,
    `实际=${show(nv(F.OTHER))} ratio=${show(relOf(CLAIM, F.OTHER))}`)
}

// ════════════════════════════════════════════════════════════════════
// 4. RV-1：频率弱化直接修饰主张 → 不得 valid（+ **端到端**）
//    人类原文：claim「我很有耐心」vs evidence「我**很少**有耐心」→ 修复前 valid（ratio 0.75）
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv1_rare', F.RARE)
  const d = evalRef(db, CLAIM, 'rv1_rare')
  check(CAT.MISMATCH, 'RV-1a',
    'claim「我很有耐心」vs 反向证据「我很少有耐心」→ **不得 valid**（状态 ∈ {uncertain, irrelevant}）',
    (d.status === ST.UNCERTAIN || d.status === ST.IRRELEVANT) && d.status !== ST.VALID,
    `实际=${show(dec(d))} ratio=${show(d.ratio)}`)

  // 端到端（人类点名要的三段）：encode → 库内 evidence_count 不含它 → maintain 后 active=0
  const db2 = freshDb()
  const e3 = encodeOnce(db2, { claim: CLAIM, evId: 'rv1_ev2', evText: F.RARE })
  check(CAT.MISMATCH, 'RV-1b',
    '端到端①：encode 后库内该声称的 evidence_count **不含**这条反向证据（= 0）',
    !e3.err && countOf(db2, CLAIM) === 0,
    e3.err ? `encode 抛错：${e3.err}` : `evidence_count=${show(countOf(db2, CLAIM))} refs=${show(refsOf(db2, CLAIM).map((r) => `${r.memory_id}:${r.status}/${r.reason}`))}`)
  check(CAT.MISMATCH, 'RV-1c',
    '端到端②：库内该引用**不是 valid**（落库状态不得是"有效证据"）',
    !e3.err && String(refOf(db2, CLAIM, 'rv1_ev2')?.status ?? '') !== ST.VALID,
    e3.err ? `encode 抛错：${e3.err}` : `status=${show(refOf(db2, CLAIM, 'rv1_ev2')?.status)} reason=${show(refOf(db2, CLAIM, 'rv1_ev2')?.reason)}`)
  const m = e3.err ? {} : maintainAt(e3.api, T0MS + 8 * DAY)
  check(CAT.MISMATCH, 'RV-1d',
    '端到端③：maintain（跨 8 天、满足"≥7 天"跨度口径）后该声称 **active = 0**（未因反向证据被激活）',
    !e3.err && !m.err && activeOf(db2, CLAIM) === 0,
    e3.err || m.err ? `抛错：${e3.err ?? m.err}` : `active=${show(activeOf(db2, CLAIM))} count=${show(countOf(db2, CLAIM))}`)
  // 本条**不锁具体状态**：保留意图是"引用尝试不得被静默丢弃（可审计）"，不是"必须落 uncertain"。
  // 裁决 2 之后，只有反向、没有支持的证据落 `irrelevant` + `ADVERSE_ONLY`；同一证据内支持+反向落 `uncertain`。
  // 因此判法 = ① 引用**被保留在 refs 里**且带 memory_id / status / reason（可审计）；
  //           ② 它的 `decision_state` **非 valid**（irrelevant 或 uncertain 均可）。
  check(CAT.MISMATCH, 'RV-1e',
    '端到端④：反向引用**被保留在 refs 里**（可审计：memory_id + status + reason 齐全，不是被静默丢弃；R8-8 引用尝试必须留档），且它的 decision_state **非 valid**（irrelevant 或 uncertain 均可，本条不锁具体状态）',
    !e3.err && (() => {
      const refs = refsOf(db2, CLAIM)
      const rec = refOf(db2, CLAIM, 'rv1_ev2')
      if (refs.length !== 1 || !rec) return false
      const ds = (() => { try { return C.toAuthoritative(rec.status)?.decision_state } catch { return undefined } })()
      return typeof rec.status === 'string' && rec.status.length > 0
        && typeof rec.reason === 'string' && rec.reason.length > 0
        && ds !== ST.VALID && (ds === ST.IRRELEVANT || ds === ST.UNCERTAIN)
    })(),
    e3.err ? `encode 抛错：${e3.err}` : `refs=${show(refsOf(db2, CLAIM).map((r) => `${r.memory_id}:${r.status}/${r.reason}`))} decision_state=${show((() => { try { return C.toAuthoritative(refOf(db2, CLAIM, 'rv1_ev2')?.status)?.decision_state } catch (e) { return String(e?.message) } })())}`)
}

// ════════════════════════════════════════════════════════════════════
// 5. RV-2：程度/频率弱化（不太 / 不怎么 / 几乎不）→ 均不得 valid
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv2_tai', F.NOT_TAI)
  seedFrom(db, 'rv2_zenme', F.NOT_ZENME)
  seedFrom(db, 'rv2_jihu', F.NOT_JIHU)
  const dTai = evalRef(db, CLAIM, 'rv2_tai')
  const dZenme = evalRef(db, CLAIM, 'rv2_zenme')
  const dJihu = evalRef(db, CLAIM, 'rv2_jihu')
  check(CAT.MISMATCH, 'RV-2a',
    `程度弱化「${F.NOT_TAI}」→ 不得 valid`,
    !dTai.__err && dTai.status !== ST.VALID, `实际=${show(dec(dTai))} ratio=${show(dTai.ratio)}`)
  check(CAT.MISMATCH, 'RV-2b',
    `频率弱化「${F.NOT_ZENME}」→ 不得 valid`,
    !dZenme.__err && dZenme.status !== ST.VALID, `实际=${show(dec(dZenme))} ratio=${show(dZenme.ratio)}`)
  check(CAT.MISMATCH, 'RV-2c',
    `频率弱化「${F.NOT_JIHU}」→ 不得 valid`,
    !dJihu.__err && dJihu.status !== ST.VALID, `实际=${show(dec(dJihu))} ratio=${show(dJihu.ratio)}`)
  const statuses = [dTai.status, dZenme.status, dJihu.status]
  check(CAT.MISMATCH, 'RV-2d',
    '三条弱化句里**没有一条**被判 valid（三条一起看，防止只有个别形态被漏；实现抛错时不得因 status 为空而变绿）',
    statuses.every((s) => typeof s === 'string' && s !== ST.VALID), `实际=${show(statuses)}`)

  // 端到端：三条各自独立库/独立声称，encode 后 evidence_count 都必须为 0
  const rows = [['rv2e_tai', F.NOT_TAI], ['rv2e_zenme', F.NOT_ZENME], ['rv2e_jihu', F.NOT_JIHU]].map(([id, text]) => {
    const d = freshDb()
    const enc = encodeOnce(d, { claim: CLAIM, evId: id, evText: text })
    return { id, err: enc.err, count: enc.err ? null : countOf(d, CLAIM), status: enc.err ? null : refOf(d, CLAIM, id)?.status }
  })
  check(CAT.MISMATCH, 'RV-2e',
    '端到端：三条弱化句走 memory.encode 后 evidence_count 都为 0、引用状态都不是 valid',
    rows.every((r) => !r.err && r.count === 0 && r.status !== ST.VALID),
    show(rows))
}

// ════════════════════════════════════════════════════════════════════
// 6. RV-3：否定的否定 → **不得**判反向
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv3_que', F.DN_QUE)
  seedFrom(db, 'rv3_mei', F.DN_MEI)
  seedFrom(db, 'rv3_pos', F.DN_POS)
  seedFrom(db, 'rv3_mei2', F.DN_MEI2)
  const dQue = evalRef(db, CLAIM, 'rv3_que')
  const dMei = evalRef(db, CLAIM, 'rv3_mei')
  const dPos = evalRef(db, CLAIM, 'rv3_pos')
  const dMei2 = evalRef(db, CLAIM, 'rv3_mei2')

  check(CAT.MISMATCH, 'RV-3a',
    `否定的否定「${F.DN_QUE}」→ reason **不得**是反向类（${show([...REVERSE_REASONS])}）`,
    notReverse(dQue), `实际=${show(dec(dQue))}`)
  check(CAT.MISMATCH, 'RV-3b',
    `否定的否定「${F.DN_MEI}」→ reason **不得**是反向类（${show([...REVERSE_REASONS])}）`,
    notReverse(dMei), `实际=${show(dec(dMei))}`)
  check(CAT.MISMATCH, 'RV-3c',
    `双否 + 主动支持「${F.DN_POS}」→ 必须 **valid**（人类原文："应为 valid 或 uncertain"；这条相似度 > hi，故落 valid，而不是被"双否"一刀切成无效）`,
    dPos.status === ST.VALID && dPos.reason === null, `实际=${show(dec(dPos))} ratio=${show(dPos.ratio)}`)
  check(CAT.MISMATCH, 'RV-3d',
    `否定的否定第三种形态「${F.DN_MEI2}」→ reason 不得是反向类（"不+是+没有"与"并+不+缺乏"是同一类双否，不得只因词形不同就翻转结论）`,
    notReverse(dMei2), `实际=${show(dec(dMei2))} ratio=${show(dMei2.ratio)}`)

  const db2 = freshDb()
  const e = encodeOnce(db2, { claim: CLAIM, evId: 'rv3_ev', evText: F.DN_MEI })
  check(CAT.MISMATCH, 'RV-3e',
    `端到端：库内「${F.DN_MEI}」这条引用的 reason 不得是反向类（encode 链路上同样不得"判反向"）`,
    !e.err && notReverse(refOf(db2, CLAIM, 'rv3_ev')),
    e.err ? `encode 抛错：${e.err}` : `落库=${show(refOf(db2, CLAIM, 'rv3_ev')?.status)}/${show(refOf(db2, CLAIM, 'rv3_ev')?.reason)}`)
}

// ════════════════════════════════════════════════════════════════════
// 7. RV-4：引用 / 假设 / 转述 → **不得**判反向
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv4_quote', F.QUOTE)
  seedFrom(db, 'rv4_hypo', F.HYPO)
  seedFrom(db, 'rv4_quote2', F.QUOTE2)
  seedFrom(db, 'rv4_hypo2', F.HYPO2)
  const dQ = evalRef(db, CLAIM, 'rv4_quote')
  const dH = evalRef(db, CLAIM, 'rv4_hypo')
  const dQ2 = evalRef(db, CLAIM, 'rv4_quote2')
  const dH2 = evalRef(db, CLAIM, 'rv4_hypo2')

  check(CAT.MISMATCH, 'RV-4a',
    `转述「${F.QUOTE}」→ 不得判反向（reason 不得是反向类）`,
    notReverse(dQ), `实际=${show(dec(dQ))} ratio=${show(dQ.ratio)}`)
  check(CAT.MISMATCH, 'RV-4b',
    `假设「${F.HYPO}」→ 不得判反向（reason 不得是反向类）`,
    notReverse(dH), `实际=${show(dec(dH))} ratio=${show(dH.ratio)}`)
  check(CAT.MISMATCH, 'RV-4c',
    `转述（人类原句）「${F.QUOTE2}」→ 不得判反向（reason 不得是反向类）`,
    notReverse(dQ2), `实际=${show(dec(dQ2))} ratio=${show(dQ2.ratio)}`)
  check(CAT.MISMATCH, 'RV-4d',
    `假设（人类原句）「${F.HYPO2}」→ 不得判反向（reason 不得是反向类）`,
    notReverse(dH2), `实际=${show(dec(dH2))} ratio=${show(dH2.ratio)}`)
  check(CAT.MISMATCH, 'RV-4e',
    '转述/假设**不得被当成"无关"丢弃**：两条高相似度的语境句（> hi）都不得落 irrelevant（否则"不判反向"是靠"判无关"换来的假绿）',
    !dQ.__err && !dH.__err && dQ.status !== ST.IRRELEVANT && dH.status !== ST.IRRELEVANT,
    `实际=${show([dec(dQ), dec(dH)])}`)

  const db2 = freshDb()
  const e = encodeOnce(db2, { claim: CLAIM, evId: 'rv4_ev', evText: F.QUOTE })
  check(CAT.MISMATCH, 'RV-4f',
    `端到端：库内转述引用的 reason 不得是反向类`,
    !e.err && notReverse(refOf(db2, CLAIM, 'rv4_ev')),
    e.err ? `encode 抛错：${e.err}` : `落库=${show(refOf(db2, CLAIM, 'rv4_ev')?.status)}/${show(refOf(db2, CLAIM, 'rv4_ev')?.reason)}`)
}

// ════════════════════════════════════════════════════════════════════
// 8. RV-5：否定作用域**不覆盖主张**（主语不同）→ 不得因"很少"判反向
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv5_other', F.OTHER)
  const d = evalRef(db, CLAIM, 'rv5_other')
  check(CAT.MISMATCH, 'RV-5a',
    `claim「我很有耐心」vs「${F.OTHER}」（主语不同，否定作用在"他"身上）→ reason **不得**是反向类`,
    notReverse(d), `实际=${show(dec(d))} ratio=${show(d.ratio)}`)
  check(CAT.MISMATCH, 'RV-5b',
    '该条必须是"无法据此判定"（uncertain 或 irrelevant），而不是被判成"支持"：status 不得是 valid',
    !d.__err && d.status !== ST.VALID, `实际=${show(dec(d))}`)
  check(CAT.MISMATCH, 'RV-5c',
    '若判 uncertain，原因码必须说明"方向/作用域不足"（direction_missing / scope_insufficient / insufficient_evidence），不得用 unresolved_contradiction 冒名',
    !d.__err && (d.status !== ST.UNCERTAIN
      || [UR.DIRECTION_MISSING, UR.SCOPE_INSUFFICIENT, UR.INSUFFICIENT_EVIDENCE, UR.MIXED_EVIDENCE].includes(String(d.reason))),
    `实际=${show(dec(d))}`)

  const db2 = freshDb()
  const e = encodeOnce(db2, { claim: CLAIM, evId: 'rv5_ev', evText: F.OTHER })
  check(CAT.MISMATCH, 'RV-5d',
    '端到端：库内该引用的 reason 不得是反向类',
    !e.err && notReverse(refOf(db2, CLAIM, 'rv5_ev')),
    e.err ? `encode 抛错：${e.err}` : `落库=${show(refOf(db2, CLAIM, 'rv5_ev')?.status)}/${show(refOf(db2, CLAIM, 'rv5_ev')?.reason)}`)
}

// ════════════════════════════════════════════════════════════════════
// 9. RV-6：反向与支持**同时存在** → 按整体证据判定（uncertain，不得 valid）
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv6_mix', F.MIXED)
  const d = evalRef(db, CLAIM, 'rv6_mix')
  check(CAT.MISMATCH, 'RV-6a',
    `同一记忆 gist=「我很有耐心」、detail=「但我很少帮我妈做家务」→ status 必须 **uncertain**（不得 valid）`,
    d.status === ST.UNCERTAIN, `实际=${show(dec(d))}`)
  check(CAT.MISMATCH, 'RV-6b',
    `原因码必须是"混合/未解矛盾"之一（mixed_evidence 或 unresolved_contradiction），不得用 insufficient_evidence 含糊过去`,
    [UR.MIXED_EVIDENCE, UR.UNRESOLVED_CONTRADICTION].includes(String(d.reason)),
    `实际=${show(dec(d))}`)

  const db2 = freshDb()
  const e = encodeOnce(db2, { claim: CLAIM, evId: 'rv6_ev', evText: F.MIXED })
  check(CAT.MISMATCH, 'RV-6c',
    '端到端：evidence_count = 0（混合证据不得计入有效证据，也就不得激活）',
    !e.err && countOf(db2, CLAIM) === 0,
    e.err ? `encode 抛错：${e.err}` : `evidence_count=${show(countOf(db2, CLAIM))}`)
  const m = e.err ? {} : maintainAt(e.api, T0MS + 8 * DAY)
  check(CAT.MISMATCH, 'RV-6d',
    '端到端：maintain 后 active = 0（混合证据不激活）',
    !e.err && !m.err && activeOf(db2, CLAIM) === 0,
    e.err || m.err ? `抛错：${e.err ?? m.err}` : `active=${show(activeOf(db2, CLAIM))} count=${show(countOf(db2, CLAIM))}`)
}

// ════════════════════════════════════════════════════════════════════
// 10. RV-7：正向对照 → 必须 valid（防"一律拒绝即安全"的假绿）
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv7_pos', F.POS)
  const d = evalRef(db, CLAIM, 'rv7_pos')
  check(CAT.MISMATCH, 'RV-7a',
    `正向对照「${F.POS}」vs 同一句话 → 必须 valid 且 reason = null`,
    d.status === ST.VALID && d.reason === null, `实际=${show(dec(d))} ratio=${show(d.ratio)}`)

  const db2 = freshDb()
  const e = encodeOnce(db2, { claim: CLAIM, evId: 'rv7_ev', evText: F.POS })
  check(CAT.MISMATCH, 'RV-7b',
    '端到端：正向证据必须被**计入**（evidence_count = 1、落库 status = valid）——只"全部拒绝"能通过的判据组是无用的',
    !e.err && countOf(db2, CLAIM) === 1 && String(refOf(db2, CLAIM, 'rv7_ev')?.status ?? '') === ST.VALID,
    e.err ? `encode 抛错：${e.err}` : `evidence_count=${show(countOf(db2, CLAIM))} status=${show(refOf(db2, CLAIM, 'rv7_ev')?.status)}`)
}

// ════════════════════════════════════════════════════════════════════
// 11. RV-8：「难得」不得作为**无条件**否定标记
//     · 「我难得有耐心」偏否定读法；「我难得这么有耐心」偏肯定读法
//     · 人类要求：两条**不得**被判成同一种反向结论（至少一条不是 unresolved_contradiction）
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seedFrom(db, 'rv8_neg', F.NANDE_NEG)
  seedFrom(db, 'rv8_pos', F.NANDE_POS)
  const dNeg = evalRef(db, CLAIM, 'rv8_neg')
  const dPos = evalRef(db, CLAIM, 'rv8_pos')
  check(CAT.MISMATCH, 'RV-8a',
    `「${F.NANDE_NEG}」与「${F.NANDE_POS}」**不得**都被判成 unresolved_contradiction（"难得"不是无条件否定标记）`,
    !dNeg.__err && !dPos.__err
    && !(dNeg.reason === UR.UNRESOLVED_CONTRADICTION && dPos.reason === UR.UNRESOLVED_CONTRADICTION),
    `实际=${show([dec(dNeg), dec(dPos)])}`)
  check(CAT.MISMATCH, 'RV-8b',
    `偏肯定读法的「${F.NANDE_POS}」不得被判反向（reason 不得是反向类）`,
    notReverse(dPos), `实际=${show(dec(dPos))} ratio=${show(dPos.ratio)}`)
  check(CAT.MISMATCH, 'RV-8c',
    `偏否定读法的「${F.NANDE_NEG}」**不得 valid**（"难得有耐心"= 很少，不能算支持证据）`,
    !dNeg.__err && dNeg.status !== ST.VALID, `实际=${show(dec(dNeg))} ratio=${show(dNeg.ratio)}`)

  const db2 = freshDb()
  const eNeg = encodeOnce(db2, { claim: CLAIM, evId: 'rv8e_neg', evText: F.NANDE_NEG })
  const ePos = encodeOnce(db2, { claim: CLAIM, evId: 'rv8e_pos', evText: F.NANDE_POS })
  const persisted = [refOf(db2, CLAIM, 'rv8e_neg'), refOf(db2, CLAIM, 'rv8e_pos')]
  check(CAT.MISMATCH, 'RV-8d',
    '端到端：两条"难得"引用落库后不得都是反向结论',
    !eNeg.err && !ePos.err
    && persisted.every((r) => r && typeof r.status === 'string')
    && !(String(persisted[0]?.reason) === UR.UNRESOLVED_CONTRADICTION && String(persisted[1]?.reason) === UR.UNRESOLVED_CONTRADICTION),
    eNeg.err || ePos.err ? `encode 抛错：${eNeg.err ?? ePos.err}` : `落库=${show(persisted.map((r) => `${r?.status}/${r?.reason}`))}`)
}

// ════════════════════════════════════════════════════════════════════
// 11b. RV-9：**表外否定等价类**（并非 / 并未 / 谈不上 / 算不上）+ 作用域
//    人类验收阻塞项（写到判据里，不再只当"风险"登记）：
//      ① 这四类"表外"否定对正向主张必须**不得 valid** —— 词表外的否定若被当成支持，
//         误激活就原样回来了（这正是本组存在的理由）；
//      ② 必须测**作用域**：同一句换成"他"，否定作用不在"我"身上 → 不得被判成对"我"的反向证据，
//         且必须与"我"版本**可区分**（防止"一律判反向"或"一律 valid"两头蒙）；
//      ③ 反向"开火"必须被证明（RV-9g：四个片段都要 adverse === true，
//         否则 RV-9a～d 是在"压根没识别到否定"的夹具上判"不得 valid"，等于恒真）。
// ════════════════════════════════════════════════════════════════════
const EQV = {
  FEI: '我并非很有耐心',        // 并非
  WEI: '我并未很有耐心',        // 并未
  TAN: '我谈不上很有耐心',      // 谈不上
  SUAN: '我算不上很有耐心',     // 算不上
  FEI_OTHER: '他并非很有耐心',  // 作用域不覆盖（主语 = 他）
  TAN_OTHER: '他谈不上很有耐心',
}
{
  const db = freshDb()
  seedFrom(db, 'rv9_fei', EQV.FEI)
  seedFrom(db, 'rv9_wei', EQV.WEI)
  seedFrom(db, 'rv9_tan', EQV.TAN)
  seedFrom(db, 'rv9_suan', EQV.SUAN)
  seedFrom(db, 'rv9_fei_other', EQV.FEI_OTHER)
  seedFrom(db, 'rv9_tan_other', EQV.TAN_OTHER)
  const dFei = evalRef(db, CLAIM, 'rv9_fei')
  const dWei = evalRef(db, CLAIM, 'rv9_wei')
  const dTan = evalRef(db, CLAIM, 'rv9_tan')
  const dSuan = evalRef(db, CLAIM, 'rv9_suan')
  const dFeiO = evalRef(db, CLAIM, 'rv9_fei_other')
  const dTanO = evalRef(db, CLAIM, 'rv9_tan_other')
  const nv = (t) => { try { return C.negationScopeVerdict(CLAIM, t) } catch (e) { return { __err: String(e?.message ?? e) } } }

  // ── ③ 先证"机器开火"（否则下面 8 条都可能恒真）──
  const fired = [EQV.FEI, EQV.WEI, EQV.TAN, EQV.SUAN, EQV.FEI_OTHER, EQV.TAN_OTHER].map((t) => nv(t))
  check(CAT.SELF, 'RV-9g',
    `六个表外否定片段都必须被识别为**否定候选并命中主张关键词**（adverse === true）——否则 RV-9a～f 是在"压根没识别到否定"的夹具上空转；其中"他"版本也开火，RV-9e 与 RV-9f 才有意义（作用域是**下游**把关，不是词表没命中）`,
    fired.every((x) => x.adverse === true),
    show(fired))

  // ── ① 对正向主张：四类表外否定都不得 valid（且必须落"反向类"原因码，证明真的开火）──
  const cases = [['并非', dFei], ['并未', dWei], ['谈不上', dTan], ['算不上', dSuan]]
  const badCases = cases.filter(([, d]) => d.__err || d.status === ST.VALID || !isReverse(d.reason))
  check(CAT.MISMATCH, 'RV-9a',
    `表外否定「${EQV.FEI}」→ 对正向主张不得 valid，且必须落反向类原因码（裁决 2：只有反向无支持 → irrelevant + ${ADVERSE_ONLY}）`,
    !dFei.__err && dFei.status !== ST.VALID && isReverse(dFei.reason),
    `实际=${show(dec(dFei))} ratio=${show(dFei.ratio)}`)
  check(CAT.MISMATCH, 'RV-9b',
    `表外否定「${EQV.WEI}」→ 不得 valid（"并未"与"并非"是同一等价类，不得只因词形没被收录就翻成支持）`,
    !dWei.__err && dWei.status !== ST.VALID, `实际=${show(dec(dWei))} ratio=${show(dWei.ratio)}`)
  check(CAT.MISMATCH, 'RV-9c',
    `表外否定「${EQV.TAN}」→ 不得 valid（"谈不上"是程度否定的书面形态）`,
    !dTan.__err && dTan.status !== ST.VALID, `实际=${show(dec(dTan))} ratio=${show(dTan.ratio)}`)
  check(CAT.MISMATCH, 'RV-9d',
    `表外否定「${EQV.SUAN}」→ 不得 valid（"算不上"同上）`,
    !dSuan.__err && dSuan.status !== ST.VALID, `实际=${show(dec(dSuan))} ratio=${show(dSuan.ratio)}`)
  check(CAT.MISMATCH, 'RV-9a2',
    '四类表外否定**逐条**成立（四条一起看，防止只有个别形态被漏；任一条判 valid 或没落反向类原因码都算错）',
    badCases.length === 0,
    show(cases.map(([k, d]) => [k, dec(d)])))

  // ── ② 作用域：同一否定、主语换成"他" → 不构成对"我"的反向证据 ──
  check(CAT.MISMATCH, 'RV-9e',
    `作用域：同一否定换成「${EQV.FEI_OTHER}」「${EQV.TAN_OTHER}」（主语 = 他）→ **不得**被判成对「我」的反向证据（reason 不得是反向类；否定作用不在主张主语上）`,
    notReverse(dFeiO) && notReverse(dTanO),
    show([dec(dFeiO), dec(dTanO)]))
  check(CAT.MISMATCH, 'RV-9f',
    '"我"版本与"他"版本**必须可区分**（判定指纹不得相同）：否则"作用域"这件事没有被真正测到（一律判反向 = 冤枉，一律 valid = 误激活）',
    !dFei.__err && !dFeiO.__err && !dTan.__err && !dTanO.__err
    && dec(dFei) !== dec(dFeiO) && dec(dTan) !== dec(dTanO),
    show({ 我并非: dec(dFei), 他并非: dec(dFeiO), 我谈不上: dec(dTan), 他谈不上: dec(dTanO) }))

  // ── 端到端：库内这条表外否定引用不得是"有效证据" ──
  const e = encodeOnce(db, { claim: CLAIM, evId: 'rv9_ev', evText: EQV.FEI })
  check(CAT.MISMATCH, 'RV-9h',
    `端到端：「${EQV.FEI}」走 memory.encode 后 evidence_count = 0，且落库引用的 status 不是 valid（表外否定不得在真实链路上被当成支持）`,
    !e.err && countOf(db, CLAIM) === 0
    && String(refOf(db, CLAIM, 'rv9_ev')?.status ?? '') !== ST.VALID
    && typeof refOf(db, CLAIM, 'rv9_ev')?.status === 'string',
    e.err ? `encode 抛错：${e.err}` : `evidence_count=${show(countOf(db, CLAIM))} 落库=${show(`${refOf(db, CLAIM, 'rv9_ev')?.status}/${refOf(db, CLAIM, 'rv9_ev')?.reason}`)}`)
}

// ════════════════════════════════════════════════════════════════════
// 12. W-1：encode 侧接线必须把 claimScope / contextCategory / sourceReliability
//     传进 refreshRefs（静态 + 端到端）
//     ⚠️ 静态检查扫的是**调用点实参文本**，不是 import 行；maintain 侧按设计不传
//        （无调用方上下文可传，靠"引用记录里持久化的 context"回取）。
// ════════════════════════════════════════════════════════════════════
{
  const apiSrc = fs.readFileSync(path.join(CORE, 'api.js'), 'utf8')
  const sites = []
  const re = /refreshRefs\s*\(/g
  let m
  while ((m = re.exec(apiSrc))) {
    if (/\bimport\b/.test(apiSrc.slice(Math.max(0, m.index - 80), m.index))) continue
    const start = m.index + m[0].length
    let depth = 1
    let i = start
    while (i < apiSrc.length && depth > 0) {
      const ch = apiSrc[i]
      if (ch === '(') depth += 1
      else if (ch === ')') depth -= 1
      i += 1
    }
    sites.push({ at: m.index, args: apiSrc.slice(start, i - 1) })
  }
  const encSites = sites.filter((s) => /trigger\s*:\s*'encode'/.test(s.args))
  const maintSites = sites.filter((s) => /trigger\s*:\s*'maintain'/.test(s.args))
  check(CAT.MISMATCH, 'W-1a',
    'api.js 里 refreshRefs 有 **encode / maintain 两个**调用点（两处都在生产链路上；少一处说明链没接）',
    sites.length >= 2 && encSites.length === 1 && maintSites.length === 1,
    `调用点=${sites.length} encode=${encSites.length} maintain=${maintSites.length}`)
  check(CAT.MISMATCH, 'W-1b',
    'encode 侧 refreshRefs 实参里必须出现 claimScope / contextCategory / sourceReliability 三个键（否则三态条件在真实编码路径上不可达）',
    encSites.length === 1
    && /\bclaimScope\s*:/.test(encSites[0].args)
    && /\bcontextCategory\s*:/.test(encSites[0].args)
    && /\bsourceReliability\s*:/.test(encSites[0].args),
    encSites.length === 1 ? `实参=${show(encSites[0].args.slice(0, 400))}` : '未找到 encode 侧调用点')
  check(CAT.MISMATCH, 'W-1c',
    'maintain 侧按设计不必传上下文（无调用方上下文），但**不得**把它写成常量覆盖：其选项对象里不得出现 claimScope/contextCategory/sourceReliability 的显式常量（那会把持久化的 context 抹成同一个值）',
    maintSites.length === 1
    && !/\bclaimScope\s*:\s*(?!null)/.test(maintSites[0].args)
    && !/\bcontextCategory\s*:\s*(?!null)/.test(maintSites[0].args)
    && !/\bsourceReliability\s*:\s*(?!null)/.test(maintSites[0].args),
    maintSites.length === 1 ? `实参=${show(maintSites[0].args.slice(0, 400))}` : '未找到 maintain 侧调用点')

  // 端到端：传进去的三元组必须逐字落进**该引用**的 context
  const db = freshDb()
  const enc = encodeOnce(db, {
    claim: CLAIM, evId: 'w1_ev', evText: F.POS,
    claimScope: '家务分工', contextCategory: '工作', sourceReliability: 'unverified',
  })
  const ctx = refOf(db, CLAIM, 'w1_ev')?.context
  check(CAT.MISMATCH, 'W-1d',
    '端到端：encode 传入 claimScope / contextCategory / sourceReliability 后，库内该引用的 context 三元组逐一等于传入值',
    !enc.err && ctx && String(ctx.claim_scope) === '家务分工'
    && String(ctx.context_category) === '工作' && String(ctx.source_reliability) === 'unverified',
    enc.err ? `encode 抛错：${enc.err}` : `context=${show(ctx)}`)
  check(CAT.MISMATCH, 'W-1e',
    '端到端：maintain（不传任何上下文）后，该引用的 context 仍是原值（不是被 null 覆写）——两个调用点共享同一份持久化上下文',
    !enc.err && (() => {
      const r = maintainAt(enc.api, T0MS + 8 * DAY)
      const c2 = refOf(db, CLAIM, 'w1_ev')?.context
      return !r.err && c2 && String(c2.claim_scope) === '家务分工' && String(c2.source_reliability) === 'unverified'
    })(),
    enc.err ? `encode 抛错：${enc.err}` : `maintain 后 context=${show(refOf(db, CLAIM, 'w1_ev')?.context)}`)
}

// ════════════════════════════════════════════════════════════════════
// 13. W-2：scope_insufficient 与 source_uncertain 在**真实 encode/maintain 链路**上可触发
//     （本节只读库里的落库结果，**不直接调 evaluateRef** —— 纯函数可达不等于链路可达）
// ════════════════════════════════════════════════════════════════════
{
  // ① scope_insufficient：有界主张 + 证据域不覆盖
  const d1 = freshDb()
  const e1 = encodeOnce(d1, {
    claim: CLAIM, evId: 'w2_scope', evText: F.POS,
    claimScope: '家务分工', contextCategory: '工作',
  })
  const r1 = refOf(d1, CLAIM, 'w2_scope')
  check(CAT.MISMATCH, 'W-2a',
    'encode（claimScope=家务分工 / contextCategory=工作，证据高相似但域不覆盖）→ 落库 status=uncertain、reason=scope_insufficient',
    !e1.err && String(r1?.status) === ST.UNCERTAIN && String(r1?.reason) === UR.SCOPE_INSUFFICIENT,
    e1.err ? `encode 抛错：${e1.err}` : `落库=${show(`${r1?.status}/${r1?.reason}`)}`)
  const m1 = e1.err ? {} : maintainAt(e1.api, T0MS + 8 * DAY)
  const r1b = refOf(d1, CLAIM, 'w2_scope')
  check(CAT.MISMATCH, 'W-2b',
    'maintain（**不传上下文**）后仍 status=uncertain / reason=scope_insufficient —— 上下文是从引用记录的 context 里取回的，不是调用方每次重传',
    !e1.err && !m1.err && String(r1b?.status) === ST.UNCERTAIN && String(r1b?.reason) === UR.SCOPE_INSUFFICIENT,
    e1.err || m1.err ? `抛错：${e1.err ?? m1.err}` : `maintain 后=${show(`${r1b?.status}/${r1b?.reason}`)} context=${show(r1b?.context)}`)

  // ② source_uncertain：来源不可核实 + 弱相关（r ∈ (0, lo)）
  const d2 = freshDb()
  const weakText = '耐心'
  const e2 = encodeOnce(d2, { claim: CLAIM, evId: 'w2_src', evText: weakText, sourceReliability: 'unverified' })
  const r2 = refOf(d2, CLAIM, 'w2_src')
  check(CAT.SELF, 'W-2b2',
    `前置：弱相关证据「${weakText}」的覆盖率必须 ∈ (0, lo=${show(LO)})（低于下界但不是零命中，否则 source_uncertain 与"零命中"混在一起）`,
    relOf(CLAIM, weakText) > 0 && relOf(CLAIM, weakText) < LO,
    `实际 ratio=${show(relOf(CLAIM, weakText))}`)
  check(CAT.MISMATCH, 'W-2c',
    'encode（sourceReliability=unverified，证据弱相关）→ 落库 status=uncertain、reason=source_uncertain',
    !e2.err && String(r2?.status) === ST.UNCERTAIN && String(r2?.reason) === UR.SOURCE_UNCERTAIN,
    e2.err ? `encode 抛错：${e2.err}` : `落库=${show(`${r2?.status}/${r2?.reason}`)} ratio=${show(r2?.ratio)}`)
  const m2 = e2.err ? {} : maintainAt(e2.api, T0MS + 8 * DAY)
  const r2b = refOf(d2, CLAIM, 'w2_src')
  check(CAT.MISMATCH, 'W-2d',
    'maintain 后仍 status=uncertain / reason=source_uncertain（来源可靠性同样从记录取回）',
    !e2.err && !m2.err && String(r2b?.status) === ST.UNCERTAIN && String(r2b?.reason) === UR.SOURCE_UNCERTAIN,
    e2.err || m2.err ? `抛错：${e2.err ?? m2.err}` : `maintain 后=${show(`${r2b?.status}/${r2b?.reason}`)}`)
  check(CAT.MISMATCH, 'W-2e',
    '两个原因码都不得让声称被激活/计入：两条链路的 evidence_count 都是 0，maintain 后 active 都是 0',
    !e1.err && !e2.err && countOf(d1, CLAIM) === 0 && countOf(d2, CLAIM) === 0
    && activeOf(d1, CLAIM) === 0 && activeOf(d2, CLAIM) === 0,
    `evidence_count=${show([countOf(d1, CLAIM), countOf(d2, CLAIM)])} active=${show([activeOf(d1, CLAIM), activeOf(d2, CLAIM)])}`)
}

// ════════════════════════════════════════════════════════════════════
// 14. W-3：缺参**不得伪装**
//     · 不传 claimScope → 不得出现"范围已核实"的结论
//     · 不传 sourceReliability → 不得默认 verified
// ════════════════════════════════════════════════════════════════════
{
  // ① 缺参时 context 必须如实为 null（不得编造 'global' / '' / claim 原文 / 'verified'）
  const d1 = freshDb()
  const e1 = encodeOnce(d1, { claim: CLAIM, evId: 'w3_none', evText: F.POS })
  const r1 = refOf(d1, CLAIM, 'w3_none')
  check(CAT.MISMATCH, 'W-3a',
    '不传 claimScope / contextCategory / sourceReliability → 落库 context 三项**都必须是 null**（如实缺参，不得编造）',
    !e1.err && r1?.context && r1.context.claim_scope === null
    && r1.context.context_category === null && r1.context.source_reliability === null,
    e1.err ? `encode 抛错：${e1.err}` : `context=${show(r1?.context)}`)
  check(CAT.MISMATCH, 'W-3b',
    '不传 sourceReliability 时 context.source_reliability 不得是 "verified"（也不得出现任何"已核实"字样）——缺参不等于已核实',
    !e1.err && String(r1?.context?.source_reliability ?? 'null') !== 'verified'
    && !/verified/.test(JSON.stringify(r1 ?? {})),
    `context=${show(r1?.context)}`)

  // ② 缺参不得伪造"范围已核实"的结论：同一证据，不给 scope 时不得出 scope_insufficient
  //    （给了 scope 才允许出这个原因码 —— 两值必须不同，证明原因码真的依赖入参）
  const dNo = freshDb()
  const eNo = encodeOnce(dNo, { claim: CLAIM, evId: 'w3_noscope', evText: F.POS })
  const rNo = refOf(dNo, CLAIM, 'w3_noscope')
  const dYes = freshDb()
  const eYes = encodeOnce(dYes, { claim: CLAIM, evId: 'w3_scope', evText: F.POS, claimScope: '家务分工', contextCategory: '工作' })
  const rYes = refOf(dYes, CLAIM, 'w3_scope')
  check(CAT.MISMATCH, 'W-3c',
    '缺 claimScope 时**不得**产出 scope_insufficient（没有范围可核，出这个码就是伪造"核过范围"）；同一证据给了不覆盖的 scope 才必须产出该码',
    !eNo.err && !eYes.err
    && String(rNo?.reason ?? '') !== UR.SCOPE_INSUFFICIENT
    && String(rYes?.reason ?? '') === UR.SCOPE_INSUFFICIENT,
    `缺参=${show(`${rNo?.status}/${rNo?.reason}`)} 给参=${show(`${rYes?.status}/${rYes?.reason}`)}`)
  check(CAT.MISMATCH, 'W-3d',
    '缺参时也不得出现任何"作用域已通过/已覆盖"的结论字段：该引用记录里不得出现 scope 相关键（不得用 {bounded:false, covered:true} 冒充"核实过"）',
    !eNo.err && !Object.keys(rNo ?? {}).some((k) => /scope/i.test(k)),
    `记录键=${show(Object.keys(rNo ?? {}))}`)

  // ③ 缺参不得默认 source：同一条弱相关证据，缺参 → irrelevant；显式 unverified → source_uncertain
  const dSrcNo = freshDb()
  const eSrcNo = encodeOnce(dSrcNo, { claim: CLAIM, evId: 'w3_src_no', evText: '耐心' })
  const rSrcNo = refOf(dSrcNo, CLAIM, 'w3_src_no')
  const dSrcYes = freshDb()
  const eSrcYes = encodeOnce(dSrcYes, { claim: CLAIM, evId: 'w3_src_yes', evText: '耐心', sourceReliability: 'unverified' })
  const rSrcYes = refOf(dSrcYes, CLAIM, 'w3_src_yes')
  check(CAT.MISMATCH, 'W-3e',
    'sourceReliability 缺参 ≠ 已核实也 ≠ 不可核实：缺参时不得产出 source_uncertain（那是显式 unverified 才有的结论）；显式传 unverified 时必须产出',
    !eSrcNo.err && !eSrcYes.err
    && String(rSrcNo?.reason ?? '') !== UR.SOURCE_UNCERTAIN
    && String(rSrcNo?.status ?? '') !== ST.VALID
    && String(rSrcYes?.reason ?? '') === UR.SOURCE_UNCERTAIN,
    `缺参=${show(`${rSrcNo?.status}/${rSrcNo?.reason}`)} 显式=${show(`${rSrcYes?.status}/${rSrcYes?.reason}`)}`)
  check(CAT.MISMATCH, 'W-3f',
    '缺参记录里 source_reliability 保持 null，且 maintain 之后仍是 null（不得在维护期被"补成"某个默认值）',
    !eSrcNo.err && (() => {
      const r = maintainAt(eSrcNo.api, T0MS + 8 * DAY)
      const c = refOf(dSrcNo, CLAIM, 'w3_src_no')?.context
      return !r.err && c?.source_reliability === null && c?.claim_scope === null
    })(),
    `maintain 后 context=${show(refOf(dSrcNo, CLAIM, 'w3_src_no')?.context)}`)
}

// ════════════════════════════════════════════════════════════════════
// 15. 覆盖表自检 + 汇总
// ════════════════════════════════════════════════════════════════════
const COVERAGE = [
  ['RV-1', '程度/频率弱化直接修饰主张 → 不得 valid（含端到端三段）', ['RV-1a', 'RV-1b', 'RV-1c', 'RV-1d', 'RV-1e']],
  ['RV-2', '不太 / 不怎么 / 几乎不 → 均不得 valid（含端到端）', ['RV-2a', 'RV-2b', 'RV-2c', 'RV-2d', 'RV-2e']],
  ['RV-3', '否定的否定 → 不得判反向（含"应为 valid"支）', ['RV-3a', 'RV-3b', 'RV-3c', 'RV-3d', 'RV-3e']],
  ['RV-4', '引用 / 假设 / 转述 → 不得判反向', ['RV-4a', 'RV-4b', 'RV-4c', 'RV-4d', 'RV-4e', 'RV-4f']],
  ['RV-5', '作用域不覆盖（主语不同）→ 不得因"很少"判反向', ['RV-5a', 'RV-5b', 'RV-5c', 'RV-5d']],
  ['RV-6', '支持与反向同时存在 → uncertain，不得 valid', ['RV-6a', 'RV-6b', 'RV-6c', 'RV-6d']],
  ['RV-7', '正向对照 → 必须 valid（防假绿）', ['RV-7a', 'RV-7b']],
  ['RV-8', '"难得"不得作为无条件否定标记', ['RV-8a', 'RV-8b', 'RV-8c', 'RV-8d']],
  ['W-1', 'encode 侧三元组接线（静态 + 端到端）', ['W-1a', 'W-1b', 'W-1c', 'W-1d', 'W-1e']],
  ['W-2', 'scope_insufficient / source_uncertain 在真实链路可触发', ['W-2a', 'W-2b', 'W-2b2', 'W-2c', 'W-2d', 'W-2e']],
  ['W-3', '缺参不得伪装', ['W-3a', 'W-3b', 'W-3c', 'W-3d', 'W-3e', 'W-3f']],
  ['RV-9', '表外否定等价类（并非/并未/谈不上/算不上）+ 作用域', ['RV-9a', 'RV-9a2', 'RV-9b', 'RV-9c', 'RV-9d', 'RV-9e', 'RV-9f', 'RV-9g', 'RV-9h']],
  ['总坏', '总坏哨兵：实现可用性探针（抛错即整体红）', ['REV-11']],
]
{
  const declared = COVERAGE.flatMap(([, , ids]) => ids)
  const missing = declared.filter((id) => !SEEN_IDS.includes(id))
  const unclaimed = SEEN_IDS.filter((id) => !declared.includes(id) && !id.startsWith('REV-0'))
  check(CAT.SELF, 'REV-90', '覆盖表自检：表里列的每条 id 都真的跑过（写进表没跑 = 假覆盖）', missing.length === 0, `缺=${show(missing)}`)
  check(CAT.SELF, 'REV-91', '覆盖表自检：除 REV-0x 自检外，没有"跑了却没登记"的断言（漏登记 = 覆盖表说谎）', unclaimed.length === 0, `未登记=${show(unclaimed)}`)
  check(CAT.SELF, 'REV-92', '断言 id 全局唯一（重复 id 会让"红了哪条"不可定位）', ID_DUP.length === 0, `重复=${show([...new Set(ID_DUP)])}`)
}

console.log('\n═══ 覆盖表（人类 4 类 + 2 条生产验证 ↔ 断言 id）═══')
for (const [no, what, ids] of COVERAGE) console.log(` ${no} ${what}\n     → ${ids.join(' ')}`)
console.log('\n═══ 按类别统计 ═══')
for (const [cat, c] of BY_CAT) console.log(` ${cat}：${c.pass} 通过 / ${c.fail} 失败`)

console.log('\n═══ 能力边界 / 已知缺陷（判据不替实现定词表，只登记）═══')
const BOUNDARIES = [
  '【规则层·能力边界】否定/反向识别靠固定词表 + 片段切分，不做语义推理：**词表外的**程度否定仍可能被判 valid（人类未批准把任何具体词表写成设计规定，判据也不替实现定词表）。已纳入本组锁定的"表外"四类：并非 / 并未 / 谈不上 / 算不上（RV-9a～d 锁"不得 valid"，RV-9g 锁"机器确实开火"）；再往外的形态（如"难说算有耐心"）仍属词表盲区。',
  '【规则层·能力边界】"作用域是否覆盖"目前是**字符级首个主语命中**（我/他/她）的规则层判断，不做语义角色分析：「我妈很少做家务」「我很少催他」这类句子里主语仍是"我"，会被当成同一主体。RV-5 / RV-9e 只锁"主语不同不得判反向"，不锁语义级角色。',
  '【能力边界·待裁决】主语不同时**仍可能被判支持**：「我很有耐心」vs「他并非很有耐心」当前判 **valid**（ratio 0.75，因为"并非"只关掉反向、没有关掉支持），而同族的「他很少有耐心」判 uncertain。RV-9e/f 只锁"不得判成对\'我\'的反向"+"与\'我\'版本可区分"，**不锁**"必须是 uncertain"——人类未裁决"别人的否定/肯定陈述能否当我自己的证据"，故不写成红。',
  '【极性问题·未裁决】否定的否定判定是**极性无关**的：claim「我缺乏耐心」vs 证据「我并不缺乏耐心」当前判 **valid**（ratio 0.75）。对正向主张（"我很有耐心"）这是对的（RV-3）；对负向主张则等于把"并不缺乏"当成"支持缺乏"。人类本次只要求"不得错误判反向"，故未列为红，登记待裁决。',
  '【上下文粘性·未裁决】encode 每轮传入的新 context 会**覆盖**已存引用的 context（同一声称下早先的引用会被后来的 claimScope/contextCategory 改写）。是否应改为"只在缺省时写入"，人类未裁决；本组只在 W-1e/W-2b/W-2d 锁"maintain 能取回"，不锁"是否允许被后续轮次改写"。',
  '【阈值】lo / hi / minRatio 都是**实验占位参数**（未批准）：本组只用 > hi 作为"高相似度前置"的夹具标定，不把任何数值写成设计规定（±0.05 六点边界夹具在 batch6-tristate 的 3S-T0～T8）。',
  '【裁决 2 落地（2026-11-10 23:5x）】取消"否定优先"：**只有**反向、没有支持事实 → `irrelevant` + `ADVERSE_ONLY`（RV-1e / RV-2 / RV-9 的落点）；**同一证据内**支持+反向 → `uncertain` + `mixed_evidence`（RV-6）；**跨证据**同范围冲突才用 `unresolved_contradiction`（本轮实现无跨证据比对，缺口登记在 batch6-tristate 的 3S-H5/3S-H5t）。因此 `REVERSE_REASONS` 已把 `ADVERSE_ONLY` 并入"判反向"集合。',
]
for (const b of BOUNDARIES) console.log(` · ${b}`)

if (FAILS.length) {
  console.log('\n═══ 失败明细 ═══')
  for (const f of FAILS) console.log(` ✗ [${f.cat}] ${f.id} ${f.name}${f.detail ? `  ← ${f.detail}` : ''}`)
}
console.log(`\n结果：${CNT.pass} 通过 / ${CNT.fail} 失败`)
process.exit(CNT.fail ? 1 : 0)
