#!/usr/bin/env node
/**
 * 第 7 批判据（A 级）—— §12 三指标 + 评测参数 + 报告
 * =====================================================================
 * 唯一权威：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（不写死版本号）
 *   §5.8.2 回放硬规则 / §5.8.3 历史可用时间与覆盖率 / §5.8.4 两套评测与三指标 /
 *   §5.8.6 事件重放 ≠ 算法模拟 / §11 参数唯一真源（evaluation.*）/ §12.2 指标与目标 /
 *   §12.2.1 L0/L1 独立对照 / §12.2.3 基线统计口径 / §12.2.4 分子分母口径
 *
 * 本文件只读 `next/core/`，不修改任何实现，也不读其它 A 级判据。
 *
 * ---------------------------------------------------------------------
 * 被检查面（契约写在这里，实现随后跟上；命名即契约，别名在 normalize 层容忍）
 * ---------------------------------------------------------------------
 * 模块：`next/core/eval.js`（若不存在，则 core/ 下任一 *.js 只要导出注册表即可被发现）
 *
 * 必需导出：
 *  1) `EVAL_METRICS`（别名 METRICS / EVAL_METRIC_REGISTRY）—— 指标注册表，键必须是
 *       'evidence-recall@5' | 'production-recall@5' | 'lifecycle-filter-loss@5'
 *     每条至少声明：`question`（该指标回答的问题）/ `unit` / `experiment` / `threshold`
 *  2) `recallAtK(questions, k = 5)` —— 纯函数，questions: [{ gold: string[], top: string[] }]
 *     → { numerator, denominator, value }               （§12.2.4：没有分子分母不能验收）
 *  3) `filterLossAtK(l0, l1, k = 5)` —— 纯函数，逐「题目-证据对」计算
 *     → { numerator, denominator, value|null, pairLevel?, questionLevel? }（§12.2.1）
 *     注：对级/题目级的**包装形状文档未规定**，标量（该级 rate）或 {numerator, denominator, value}
 *     都接受；判据钉的是数字（对级分母 3 vs 题目级分母 1），不是嵌套。
 *
 * 纪律（v38 追记）：**一个语义 N 个入口 ⇒ 每个入口各一条夹具**。
 *   同一语义有两份实现（两条参数形态）时，只测其中一条等于没测——另一条会独立漂移，
 *   而测试看起来仍然"在测这个指标"。本文件因此要求两个入口都可用、且各自数字正确：
 *     · `recallAtK(questions, k)`            → questions 分支：分母 = **题数**
 *     · `recallAtK(expected[], actual[], k)` → 数组分支：分母 = **期望证据集大小**
 *     · `filterLossAtK(l0[], l1[], k)`       → 数组分支
 *     · `filterLossAtK({perQuestion:l0}, {perQuestion:l1})` → 报告分支
 *     · `computeMetrics({…, l0Hits, l1Hits})` → 对象分支（lifecycleFilterLoss 的唯一调用者）
 *   两个 recall 入口的分母**本来就不同**（题级 vs 证据集级），所以它们不可互换；
 *   任何把两条路径合并成一个除法的实现，必在其中一条上红（E12 vs E13）。
 *   损失方向同理：三条入口各自被 L9/L10/L11 钉一次，任一入口反转都会单独红。
 *
 * 纪律（v45 追记）：**同一个数值被两条路径产出时，只钉住其中一条路径的红，会让另一条路径的
 * 等价破坏漏掉**（"null 变 0"在 questions 入口被钉住，在 `recallAtK` 早退支却没钉住）。
 *   推论一：空/零这类**边界值必须严格相等**（`=== null`），不许写成 `!== undefined` 或"null 或 NaN 都行"。
 *   推论二：边界用例要**直调**被声明的入口（E10b/E10c 不走 `callRecall` 的形态回退）——
 *          回退会把"主形态抛错/被删"的失败藏进下一个形态，看起来仍是绿的。
 *   推论三：每条边界都配一条**非边界**对照（E10b ⇄ E10c），否则"永远返回 null"也能过。
 *  4) `runEvaluation({ questions, corpus, experiment })` —— 管线，experiment ∈ 'A'|'B'|'L0'|'L1'
 *     → 报告：{ experiment, metric, k, numerator, denominator, value,
 *               perQuestion: [{ questionId, gold[], top[], candidatesBeforeFilter,
 *                               candidatesAfterFilter, hit, failureReason }],
 *               coverage: { historyCoverage, unreplayableCount, total },
 *               config: { configVersion } }
 *
 * 数据集形状（判据不发明"检索器"，只回放已记录的逐题通道命中快照，§12.1 同题同配置 + 可复现）：
 *   question = { id, now(题目时刻 T), query, ownerUserId, gold: [memoryId],
 *                channelHits: { L: [{ id, rank }], ... } }
 *   corpus   = memories 行（snake_case，见 core/schema.sql）；缺历史可用时间的行
 *              标记 `history_incomplete = true` 且 `created_at = null`（§5.8.3）
 *
 * ---------------------------------------------------------------------
 * 判据结构（每条"存在性"后面都跟差分或守恒，不允许死代码/写死常量过检）
 * ---------------------------------------------------------------------
 *  S 夹具自检（不依赖实现，证明夹具本身没坏）
 *  R 注册表：三指标各自回答一问、单位不同、门槛未决
 *  E evidence-recall@5 纯函数（名额守恒 / 分母口径 / 可复算）
 *  L lifecycle-filter-loss@5 纯函数（题目-证据对 / N/A / 两级口径）
 *  P 管线 A/B：复算一致、A≠B、不可混用
 *  C 报告形状：A/B 可区分、历史覆盖率与不可回放条数
 *  D §11 三键真实读者（setParam 差分 + 复位对照）
 *  Q §12.2.1 生命周期损失归因（L0/L1 只差一个开关）
 *  X 无副作用 / 确定性 / 不依赖墙钟
  * 断言 id 前缀 = M7 —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')

/* ───────────────────────── 计时无关的小工具 ───────────────────────── */

const K = 5                    // §11 memory.retrieval.topK=5 / §5.8.4 的 @5
const DOC_A_TARGET = 620 / 714 // §12.2 evidence-recall@5 目标 ≥620/714（86.8%）
const TOL = 1e-9

const short = (e) => {
  const s = e && e.message ? String(e.message) : String(e)
  return s.length > 500 ? `${s.slice(0, 500)}…` : s
}
const fmt = (v) => {
  try {
    if (typeof v === 'string') return JSON.stringify(v)
    const s = JSON.stringify(v)
    return s && s.length > 260 ? `${s.slice(0, 260)}…` : String(s)
  } catch { return String(v) }
}
function assert(cond, msg) { if (!cond) throw new Error(msg) }
function assertEq(actual, expected, msg) {
  const ok = Object.is(actual, expected)
    || (typeof actual === 'number' && typeof expected === 'number' && Math.abs(actual - expected) <= TOL)
  if (!ok) throw new Error(`${msg}：期望 ${fmt(expected)}，实际 ${fmt(actual)}`)
}
function canon(x) {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`
  }
  return JSON.stringify(x)
}
const clone = (x) => JSON.parse(JSON.stringify(x))

/** §3 编号：memory_id 是 TEXT → id 一律字符串化后比较（类型正确性锚） */
function idOf(x) {
  if (x === null || x === undefined) return null
  if (typeof x === 'object') return idOf(x.id ?? x.memoryId ?? x.memory_id ?? x.memId ?? x.questionId)
  return String(x)
}
const idsOf = (list) => (Array.isArray(list) ? list.map(idOf).filter((v) => v !== null) : [])

const pick = (o, keys) => {
  if (o === null || typeof o !== 'object') return undefined
  for (const k of keys) if (o[k] !== undefined) return o[k]
  return undefined
}
const pickFn = (mod, keys) => {
  if (!mod) return null
  for (const k of keys) if (typeof mod[k] === 'function') return mod[k]
  return null
}

/* ───────────────────────── 独立判据（oracle，不读实现） ───────────────────────── */

/**
 * §12.2.4：`evidence-recall@5` 分子 = Top-5 中至少含 1 条目标证据的**题数**，分母 = 全部题数。
 * 与"金标条数"无关（这一点和 lifecycle-filter-loss 的对级口径必须不同，见 oracleLoss）。
 */
function oracleRecall(questions, k = K) {
  const rows = (questions || []).map((q) => {
    const gold = idsOf(q.gold)
    const top = idsOf(q.top).slice(0, k) // @5 名额守恒：第 6 名之后不计
    return { gold, top, hit: gold.some((g) => top.includes(g)) }
  })
  const numerator = rows.filter((r) => r.hit).length
  const denominator = rows.length
  return { numerator, denominator, value: denominator ? numerator / denominator : null, rows }
}

/**
 * §12.2.1：底层统计单位是「题目-证据对」。
 *   分子 = 因生命周期过滤而失去 Top-5 命中的题目-证据对
 *   分母 = L0 中 Top-5 本来能命中的题目-证据对（**分母 0 → N/A，不是 0%**）
 * 另给题目级口径（该题是否至少命中 1 条），两级同时给。
 */
function oracleLoss(l0, l1, k = K) {
  const n = Math.max((l0 || []).length, (l1 || []).length)
  let den = 0
  let num = 0
  let q0 = 0
  let q1Lost = 0
  const lostPairs = []
  for (let i = 0; i < n; i += 1) {
    const a = (l0 || [])[i] || { gold: [], top: [] }
    const b = (l1 || [])[i] || { gold: [], top: [] }
    const gold = idsOf(a.gold.length ? a.gold : b.gold)
    const top0 = idsOf(a.top).slice(0, k)
    const top1 = new Set(idsOf(b.top).slice(0, k))
    const hit0 = gold.filter((g) => top0.includes(g))
    const hit1 = gold.filter((g) => top1.has(g))
    den += hit0.length
    const lostHere = hit0.filter((g) => !hit1.includes(g))
    num += lostHere.length
    for (const g of lostHere) lostPairs.push({ questionId: idOf(a) ?? idOf(b) ?? String(i), memoryId: g })
    if (hit0.length) {
      q0 += 1
      if (!hit1.length) q1Lost += 1
    }
  }
  return {
    pairLevel: { numerator: num, denominator: den, value: den ? num / den : null },
    questionLevel: { numerator: q1Lost, denominator: q0, value: q0 ? q1Lost / q0 : null },
    lostPairs,
  }
}

/* ───────────────────────── 夹具（全部时间固定，不看墙钟） ───────────────────────── */

const T = '2026-06-01T00:00:00.000Z' // 题目时刻（§5.8.2 的 T）
const DAY = 86400000
const ago = (days) => new Date(Date.parse(T) - days * DAY).toISOString()
const after = (days) => new Date(Date.parse(T) + days * DAY).toISOString()

function memRow(id, {
  type = 'episodic',
  status = 'active',
  created = ago(5),
  r = 1,
  importance = 0.5,
  valence = 0.5,
  owner = 'u1',
  dormantSince = null,
  replayable = true,
} = {}) {
  const row = {
    id,
    owner_user_id: owner,
    project_id: null,
    memory_type: type,
    epistemic_status: 'observed',
    origin: 'heard',
    title: null,
    content: `${id} 的正文`,
    gist: `${id} 的摘要`,
    detail: `${id} 的细节`,
    quote: `${id} 的原话`,
    confidence: 0.8,
    importance,
    s_strength: 1,
    memory_strength: r,
    r_strength: r,
    access_count: 0,
    last_access_at: null,
    last_recalled_at: null,
    last_user_accessed_at: null,
    last_reinforced_at: null,
    last_decay_at: null,
    dormant_since: dormantSince,
    last_verified_at: null,
    half_life_days: null,
    valence,
    arousal: 0.5,
    fact_key: null,
    value: null,
    sensitivity: 'normal',
    cloud_policy: 'allow',
    scope_type: 'global',
    scope_id: null,
    status,
    occurred_at: created,
    valid_from: null,
    valid_until: null,
    tz_offset: 0,
    local_date: null,
    supersedes_memory_id: null,
    content_hash: null,
    pinned: 0,
    needs_review: 0,
    pack_key: null,
    created_at: created,
    updated_at: created,
    // 核心层惯用的 camelCase 别名（decay.js / recall.js 两套都读）
    memoryType: type,
    memoryStrength: r,
    rStrength: r,
    createdAt: created,
    occurredAt: created,
    lastReinforcedAt: null,
    lastUserAccessedAt: null,
    dormantSince,
    history_incomplete: !replayable,
    historyIncomplete: !replayable,
  }
  return row
}

const DECOYS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6']
const WEAK = ['D7', 'D8', 'D9', 'D10', 'D11', 'D12']

function buildFixture({ unreplayableExtra = 0, m8Replayable = false } = {}) {
  const corpus = [
    memRow('M1', { created: ago(3) }),                                     // 普通强证据
    memRow('M2', { created: ago(4), r: 0.02 }),                            // 强度极低（模糊档）
    memRow('M3', { type: 'semantic', status: 'archived', created: ago(400) }), // 归档
    memRow('M4', { type: 'semantic', status: 'dormant', created: ago(250), dormantSince: ago(30) }), // 沉睡
    memRow('M5', { status: 'deleted', created: ago(7) }),                  // 已删除（排除项）
    memRow('M6', { owner: 'u2', created: ago(7) }),                        // 无权限（排除项）
    memRow('M7', { created: after(4) }),                                   // created_at > T（视为不存在）
    memRow('M8', { created: m8Replayable ? ago(20) : null, replayable: m8Replayable }), // 缺历史可用时间
    memRow('M9', { created: ago(150), r: 0.9 }),                           // 衰减到 .03 附近（实验 B 掉出）
    memRow('M10', { created: ago(7) }),
    memRow('M13', { type: 'semantic', created: ago(500), r: 1 }),          // 回放=active，模拟算法=archived
  ]
  for (const d of DECOYS) corpus.push(memRow(d, { created: ago(5), r: 1 }))
  for (const d of WEAK) corpus.push(memRow(d, { created: ago(5), r: 0.1 }))
  for (let i = 0; i < unreplayableExtra; i += 1) {
    corpus.push(memRow(`MX${i + 1}`, { created: null, replayable: false }))
  }

  const hit = (pairs) => ({ L: pairs.map(([id, rank]) => ({ id, rank })) })
  const dec = (start = 8) => DECOYS.map((d, i) => [d, start + i])
  const weak = (start = 8) => WEAK.map((d, i) => [d, start + i])
  const mk = (id, gold, pairs) => {
    const channels = hit(pairs)
    return {
      id,
      now: T,
      query: `关于 ${id} 的提问`,
      owner_user_id: 'u1',
      ownerUserId: 'u1',
      actor: 'user',
      gold,
      // 同一份逐题通道快照，三种文档化别名都给（容器名不属于语义）
      channelHits: channels,
      channels,
      retrieval: { channels },
    }
  }

  const questions = [
    mk('Q1', ['M1'], [['M1', 1], ...dec()]),
    mk('Q2', ['M3'], [['M3', 1], ...dec()]),
    mk('Q3', ['M4'], [['M4', 1], ...dec()]),
    mk('Q4', ['M5'], [['M5', 1], ...dec()]),
    mk('Q5', ['M6'], [['M6', 1], ...dec()]),
    mk('Q6', ['M7'], [['M7', 1], ...dec()]),
    mk('Q7', ['M8'], [['M8', 1], ...dec()]),
    mk('Q8', ['M2'], [['M2', 1], ...dec()]),
    mk('Q9', ['M9'], [['M9', 1], ...dec()]),
    // 三金标：题目级仍只算 1 题，对级要算 3 对（§12.2.1 的分母差异就靠它）
    mk('Q10', ['M1', 'M2', 'M3'], [['M3', 1], ['M1', 2], ['M2', 3], ...dec()]),
    // 金标在 A 的第 4 名：topK=3 时必须掉出去（topK 的真实读者）
    mk('Q11', ['M10'], [['D1', 1], ['D2', 2], ['D3', 3], ['M10', 4], ['D4', 8], ['D5', 9]]),
    // 回放=active、算法模拟=archived（§5.8.6 两个独立参数的鉴别点）
    mk('Q12', ['M13'], [['M13', 1], ...weak()]),
  ]

  return { corpus, questions, tag: `u${unreplayableExtra}${m8Replayable ? 'r' : ''}` }
}

/* ───────────────────────── 计数与输出 ───────────────────────── */

let passCount = 0
let failCount = 0
const failures = []

async function check(name, fn) {
  try {
    const r = await fn()
    if (r === false) throw new Error('断言返回 false')
    passCount += 1
    console.log(`✓ ${name}`)
  } catch (e) {
    failCount += 1
    const message = short(e)
    failures.push({ name, message })
    console.log(`✗ ${name}  →  ${message}`)
  }
}

/* ───────────────────────── 模块发现 ───────────────────────── */

const REG_KEYS = ['evidence-recall@5', 'production-recall@5', 'lifecycle-filter-loss@5']
const normName = (s) => String(s).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '')
const nameEq = (a, b) => normName(a) === normName(b)

function findRegistryExport(mod) {
  const named = ['EVAL_METRICS', 'EVAL_METRIC_REGISTRY', 'METRICS', 'METRIC_REGISTRY', 'evalMetrics']
  for (const k of named) {
    const v = mod && mod[k]
    if (v && typeof v === 'object') {
      const keys = Object.keys(v).map(normName)
      if (REG_KEYS.every((n) => keys.includes(normName(n)))) return v
    }
  }
  for (const v of Object.values(mod || {})) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const keys = Object.keys(v).map(normName)
    if (REG_KEYS.every((n) => keys.includes(normName(n)))) return v
  }
  return null
}

const discovery = { file: null, mod: null, registry: null, tried: [] }

async function discover() {
  const preferred = ['eval.js', 'evaluation.js', 'metrics.js', 'evaluate.js', 'report.js', 'bench.js', 'benchmark.js']
  const all = fs.existsSync(CORE) ? fs.readdirSync(CORE).filter((f) => f.endsWith('.js')) : []
  for (const f of [...preferred.filter((p) => all.includes(p)), ...all]) {
    if (discovery.tried.some((t) => t.file === f)) continue
    try {
      const mod = await import(pathToFileURL(path.join(CORE, f)).href)
      const reg = findRegistryExport(mod)
      discovery.tried.push({ file: f, ok: Boolean(reg) })
      if (reg) {
        discovery.file = f
        discovery.mod = mod
        discovery.registry = reg
        return
      }
    } catch (e) {
      discovery.tried.push({ file: f, error: short(e) })
    }
  }
}

const regEntry = (name) => {
  const reg = discovery.registry
  if (!reg) return null
  for (const [k, v] of Object.entries(reg)) if (nameEq(k, name)) return v
  return null
}

const API = {
  recallAtK: null,
  filterLossAtK: null,
  runEvaluation: null,
  computeMetrics: null,
  lifecycleFilterLoss: null,
}

/* ───────────────────────── 调用适配（只容忍容器别名，不容忍语义缺失） ───────────────────────── */

function callRecall(questions, k) {
  const fn = API.recallAtK
  if (!fn) throw new Error('评测模块未导出纯函数 recallAtK（别名：recallAt5 / computeRecallAtK）')
  const variants = [
    () => fn(questions, k),
    () => fn({ questions, k, at: k }),
    () => fn(questions, { k }),
    () => fn({ items: questions, k }),
  ]
  const errs = []
  for (const v of variants) {
    try {
      const r = v()
      if (r && typeof r === 'object') return r
      if (typeof r === 'number') return { value: r }
    } catch (e) { errs.push(short(e)) }
  }
  throw new Error(`recallAtK 调用失败：${[...new Set(errs)].join(' | ')}`)
}

function callLoss(l0, l1, k) {
  const fn = API.filterLossAtK
  if (!fn) throw new Error('评测模块未导出纯函数 filterLossAtK（别名：lifecycleFilterLossAtK）')
  const variants = [
    () => fn(l0, l1, k),
    () => fn({ l0, l1, k }),
    () => fn({ questions: l0, baseline: l1, k }),
    () => fn(l0, l1, { k }),
  ]
  const errs = []
  for (const v of variants) {
    try {
      const r = v()
      if (r && typeof r === 'object') return r
    } catch (e) { errs.push(short(e)) }
  }
  throw new Error(`filterLossAtK 调用失败：${[...new Set(errs)].join(' | ')}`)
}

/**
 * **第二个入口**：`recallAtK(expected[], actual[], k)`（普通数组分支，分母=期望证据集大小）。
 * 与 questions 分支是两套除法 —— 必须各自测（v38：一个语义 N 个入口 ⇒ N 条夹具）。
 */
function callRecallArrays(expected, actual, k) {
  const fn = API.recallAtK
  if (!fn) throw new Error('评测模块未导出纯函数 recallAtK')
  let r
  try { r = fn(expected, actual, k) } catch (e) {
    throw new Error(`recallAtK 的普通数组入口 recallAtK(expected[], actual[], k) 不可用：${short(e)}`)
  }
  assert(r && typeof r === 'object', 'recallAtK 普通数组入口必须返回 {numerator, denominator, value}')
  return r
}

/** **第二个入口**：`filterLossAtK({perQuestion:l0}, {perQuestion:l1})`（报告分支）。 */
function callLossReports(l0, l1, k) {
  const fn = API.filterLossAtK
  if (!fn) throw new Error('评测模块未导出纯函数 filterLossAtK')
  const variants = [
    () => fn({ perQuestion: l0, k }, { perQuestion: l1, k }),
    () => fn({ perQuestion: l0 }, { perQuestion: l1 }),
    () => fn({ l0: { perQuestion: l0 }, l1: { perQuestion: l1 }, k }),
    () => fn({ baseline: { perQuestion: l0 }, filtered: { perQuestion: l1 }, k }),
  ]
  const errs = []
  for (const v of variants) {
    try {
      const r = v()
      if (r && typeof r === 'object') return r
    } catch (e) { errs.push(short(e)) }
  }
  throw new Error(`filterLossAtK 的报告入口不可用（要求接受 {perQuestion} 形态）：${[...new Set(errs)].join(' | ')}`)
}

/**
 * pairLevel / questionLevel 的形状**文档没规定**（§12.2.1 只说"两级口径同时给出"），
 * 所以判据不钉嵌套：标量（= 该级 rate）与 {numerator, denominator, value} 都接受。
 * 钉死的是**数字本身**（对级分母 3 vs 题目级分母 1），不是包装。
 */
function pairOf(r) {
  const raw = r && (r.pairLevel ?? r.pair_level)
  if (raw && typeof raw === 'object') {
    return {
      numerator: pick(raw, ['numerator', 'num', 'lost', 'lostPairs']),
      denominator: pick(raw, ['denominator', 'den', 'total', 'base']),
      value: pick(raw, ['value', 'rate', 'loss', 'ratio']),
    }
  }
  return {
    numerator: r?.numerator,
    denominator: r?.denominator,
    value: r?.value,
    scalar: typeof raw === 'number' ? raw : undefined,
  }
}

function questionLevelOf(r) {
  const raw = r && (r.questionLevel ?? r.question_level ?? r.question ?? r.byQuestion)
  if (raw && typeof raw === 'object') {
    return {
      numerator: pick(raw, ['numerator', 'num', 'lost', 'lostQuestions']),
      denominator: pick(raw, ['denominator', 'den', 'total', 'base', 'questions']),
      value: pick(raw, ['value', 'rate', 'loss', 'ratio', 'recall']),
    }
  }
  return { value: raw, scalar: typeof raw === 'number' ? raw : undefined }
}

/**
 * 从"指标字典"里取某个指标的值：支持 数字 / {value} / {numerator,denominator}
 * / {metrics:{...}} / {values:{...}}。对象入口返回的就是这种字典。
 */
function metricValue(r, key) {
  if (typeof r === 'number') return r
  if (!r || typeof r !== 'object') return undefined
  const v = r[key] ?? r.metrics?.[key] ?? r.values?.[key] ?? r.results?.[key] ?? r.scores?.[key]
  if (typeof v === 'number') return v
  if (v && typeof v === 'object') {
    if (typeof v.value === 'number') return v.value
    if (typeof v.rate === 'number') return v.rate
    if (typeof v.numerator === 'number' && typeof v.denominator === 'number' && v.denominator) {
      return v.numerator / v.denominator
    }
  }
  return undefined
}

/* ───────────────────────── 报告归一化（允许列集反推） ───────────────────────── */

function normQuestionItem(x, i) {
  return {
    id: pick(x, ['questionId', 'question_id', 'qid', 'id', 'question']) ?? `#${i}`,
    gold: pick(x, ['gold', 'goldIds', 'gold_ids', 'evidence', 'targets', 'expected']),
    top: pick(x, ['top', 'topK', 'topIds', 'top_ids', 'top5', 'retrieved', 'ranked', 'results', 'hits']),
    before: pick(x, ['candidatesBeforeFilter', 'candidates_before_filter', 'before', 'preFilter', 'candidatesBefore']),
    after: pick(x, ['candidatesAfterFilter', 'candidates_after_filter', 'after', 'postFilter', 'candidatesAfter']),
    hit: pick(x, ['hit', 'isHit', 'matched', 'found', 'containsEvidence']),
    reason: pick(x, ['failureReason', 'failure_reason', 'reason', 'missReason', 'failureKind']),
  }
}

function normReport(r) {
  if (!r || typeof r !== 'object') throw new Error('runEvaluation 未返回对象')
  const pq = pick(r, ['perQuestion', 'per_question', 'questions', 'items', 'details', 'cases'])
  return {
    raw: r,
    experiment: pick(r, ['experiment', 'mode', 'group', 'variant', 'kind']),
    metric: pick(r, ['metric', 'metricName', 'metric_name', 'name', 'metricId']),
    k: pick(r, ['k', 'atK', 'at', 'topK', 'cutoff']),
    value: pick(r, ['value', 'recall', 'score']),
    numerator: pick(r, ['numerator', 'num', 'hits', 'hitCount']),
    denominator: pick(r, ['denominator', 'den', 'total', 'questionCount']),
    perQuestion: Array.isArray(pq) ? pq.map(normQuestionItem) : pq,
    coverage: pick(r, ['coverage', 'dataCoverage', 'historyCoverage', 'replayCoverage']),
    config: pick(r, ['config', 'configSnapshot', 'params', 'config_version']),
  }
}

function readCoverage(rep) {
  const r = rep.raw || {}
  const c = rep.coverage
  let historyCoverage
  let unreplayableCount
  let total
  if (typeof c === 'number') historyCoverage = c
  else if (c && typeof c === 'object') {
    historyCoverage = pick(c, ['historyCoverage', 'history_coverage', 'coverage', 'replayableRate', 'rate'])
    unreplayableCount = pick(c, ['unreplayableCount', 'unreplayable_count', 'unreplayable', 'historyIncompleteCount', 'incompleteCount'])
    total = pick(c, ['total', 'records', 'totalCount', 'count'])
  }
  if (unreplayableCount === undefined) {
    unreplayableCount = pick(r, ['unreplayableCount', 'unreplayable_count', 'unreplayable', 'historyIncompleteCount'])
  }
  if (historyCoverage === undefined) historyCoverage = pick(r, ['historyCoverage', 'history_coverage'])
  if (total === undefined) total = pick(r, ['total', 'recordCount', 'records'])
  return { historyCoverage, unreplayableCount, total }
}

function gateFields(obj) {
  const bad = []
  if (!obj || typeof obj !== 'object') return bad
  for (const [k, v] of Object.entries(obj)) {
    if (/^(pass|passed|isPass|verdict|thresholdMet|meetsTarget|gate)$/i.test(k)
      && (typeof v === 'boolean' || typeof v === 'number')) {
      bad.push(`${k}=${v}`)
    }
  }
  return bad
}

/* ───────────────────────── 运行 ───────────────────────── */

const memo = new Map()

async function runExperiment(experiment, fixture, { fresh = false } = {}) {
  const fn = API.runEvaluation
  if (!fn) throw new Error('core/ 下没有任何模块导出 runEvaluation（要求 core/eval.js 或任一 core/*.js 导出 EVAL_METRICS + 三个函数）')
  const key = `${experiment}|${fixture.tag}`
  if (!fresh && memo.has(key)) return memo.get(key)
  const qs = fixture.questions
  const corpus = fixture.corpus
  const variants = [
    () => fn({ questions: qs, corpus, experiment, k: K }),
    () => fn({ questions: qs, memories: corpus, experiment, k: K }),
    () => fn({ dataset: { questions: qs, corpus }, experiment, k: K }),
    () => fn({ questions: qs, corpus, mode: experiment, k: K }),
  ]
  const errs = []
  for (const v of variants) {
    try {
      const r = await v()
      if (r && typeof r === 'object') {
        const rep = normReport(r)
        if (!fresh) memo.set(key, rep)
        return rep
      }
    } catch (e) { errs.push(short(e)) }
  }
  throw new Error(`runEvaluation({experiment:'${experiment}'}) 全部调用形态失败：${[...new Set(errs)].join(' | ')}`)
}

async function withParam(key, patch, fn) {
  if (!P) throw new Error('core/params.js 不可用，无法做参数差分')
  const before = P.getParam(key)
  P.setParam(key, { ...before, ...patch }, { by: 'batch7-judge', reason: '差分' })
  try {
    return await fn()
  } finally {
    P.setParam(key, before, { by: 'batch7-judge', reason: '复位' })
  }
}

const topOf = (rep, qid) => {
  if (!rep || !Array.isArray(rep.perQuestion)) throw new Error('报告缺少 perQuestion，无法逐题核对')
  const item = rep.perQuestion.find((q) => String(q.id) === String(qid))
  if (!item) throw new Error(`报告 perQuestion 缺少题 ${qid}`)
  return { item, top: idsOf(item.top) }
}

/* ───────────────────────── 依赖导入 ───────────────────────── */

let P = null
let D = null
try {
  P = await import(pathToFileURL(path.join(CORE, 'params.js')).href)
} catch (e) {
  console.log(`⚠ 无法导入 core/params.js：${short(e)}`)
}
try {
  D = await import(pathToFileURL(path.join(CORE, 'decay.js')).href)
} catch (e) {
  console.log(`⚠ 无法导入 core/decay.js：${short(e)}`)
}

await discover()
API.recallAtK = pickFn(discovery.mod, ['recallAtK', 'recallAt5', 'computeRecallAtK', 'evidenceRecallAtK'])
API.filterLossAtK = pickFn(discovery.mod, ['filterLossAtK', 'lifecycleFilterLossAtK', 'filterLossAt5', 'lifecycleFilterLossAt5'])
API.runEvaluation = pickFn(discovery.mod, ['runEvaluation', 'evaluate', 'runEval', 'runExperiment', 'runBenchmark'])
// 第三入口：对象形态（`computeMetrics` 及其唯一调用者 `lifecycleFilterLoss`）。
// v39：一个语义三个入口，前两个（数组/报告）已由 L1–L10 覆盖，这里补对象入口。
API.computeMetrics = pickFn(discovery.mod, ['computeMetrics', 'computeEvalMetrics', 'aggregateMetrics', 'compute'])
API.lifecycleFilterLoss = pickFn(discovery.mod, ['lifecycleFilterLoss', 'lifecycleFilterLossAt5', 'lifecycleLoss'])

console.log('§12 三指标判据 —— 基准文档见 test/_doc.mjs 的 PINNED_DOC_VERSION（判据内不写死版本号）')
console.log(`被检查模块：${discovery.file ? `core/${discovery.file}` : '未发现（要求 core/eval.js 或任一导出 EVAL_METRICS 的 core/*.js）'}`)
if (!discovery.file) {
  console.log(`  尝试记录：${discovery.tried.map((t) => `${t.file}${t.ok ? '(有注册表)' : ''}${t.error ? `(${t.error})` : ''}`).join(' ; ') || '无'}`)
}
console.log('')

const FIX = buildFixture({})
const FIX_ALL_REPLAYABLE = buildFixture({ m8Replayable: true })
const FIX_MORE_UNREPLAYABLE = buildFixture({ unreplayableExtra: 2 })

const R = { A: null, B: null, L0: null, L1: null }
for (const exp of ['A', 'B', 'L0', 'L1']) {
  try {
    R[exp] = await runExperiment(exp, FIX)
  } catch {
    R[exp] = null // 下面每条断言都会各自报失败（不允许静默逃生）
  }
}

/* ═══════════════════════ S. 夹具自检（与实现无关） ═══════════════════════ */

console.log('— S. 夹具自检 —')

await check('S1 语料 23 行且 id 唯一（基线夹具）', () => {
  assertEq(FIX.corpus.length, 23, '语料行数')
  const ids = FIX.corpus.map((r) => r.id)
  assertEq(new Set(ids).size, ids.length, 'id 必须唯一')
})

await check('S2 每题金标都在语料里，且题目数 = 12', () => {
  assertEq(FIX.questions.length, 12, '题目数')
  const pool = new Set(FIX.corpus.map((r) => r.id))
  const bad = []
  for (const q of FIX.questions) for (const g of q.gold) if (!pool.has(g)) bad.push(`${q.id}→${g}`)
  assertEq(bad.length, 0, `金标不在语料里：${bad.join(',')}`)
})

await check('S3 每题通道名次唯一且 ≥1（RRF 名次语义）', () => {
  const bad = []
  for (const q of FIX.questions) {
    const ranks = (q.channelHits.L || []).map((h) => h.rank)
    if (new Set(ranks).size !== ranks.length) bad.push(`${q.id}:重复名次`)
    if (ranks.some((r) => !(Number.isInteger(r) && r >= 1))) bad.push(`${q.id}:非法名次`)
  }
  assertEq(bad.join(','), '', '名次不合法')
})

await check('S4 边界夹具齐备：M7 在 T 之后、M8 无 created_at、M3 归档、M4 沉睡', () => {
  const by = Object.fromEntries(FIX.corpus.map((r) => [r.id, r]))
  assert(Date.parse(by.M7.created_at) > Date.parse(T), 'M7.created_at 必须晚于题目 T（§5.8.2 第 4 条）')
  assertEq(by.M8.created_at, null, 'M8.created_at')
  assertEq(by.M8.history_incomplete, true, 'M8 必须标 history_incomplete')
  assertEq(by.M3.status, 'archived', 'M3.status')
  assertEq(by.M4.status, 'dormant', 'M4.status')
})

await check('S5 三套覆盖率夹具的不可回放条数分别是 1 / 0 / 3（判据自己的分母）', () => {
  const count = (fx) => fx.corpus.filter((r) => r.created_at === null || r.history_incomplete === true).length
  assertEq(count(FIX), 1, '基线')
  assertEq(count(FIX_ALL_REPLAYABLE), 0, '全可回放')
  assertEq(count(FIX_MORE_UNREPLAYABLE), 3, '多不可回放')
})

/* ═══════════════════════ R. 注册表：三个问题分开回答 ═══════════════════════ */

console.log('\n— R. 指标注册表（§5.8.4 三问 / §12.2.4 分子分母） —')

await check('R1 模块被发现，且导出含三个指标名的注册表', () => {
  assert(discovery.file, '未发现任何 core/*.js 导出含三指标的注册表（要求 EVAL_METRICS）')
  assert(discovery.registry, '导出里没有三指标注册表')
  for (const n of REG_KEYS) assert(regEntry(n), `注册表缺指标 ${n}`)
})

for (const n of REG_KEYS) {
  await check(`R2-${n} 该指标声明了"回答哪个问题"（question 非空）`, () => {
    const e = regEntry(n)
    assert(e, `注册表缺 ${n}`)
    const q = pick(e, ['question', 'answers', 'answersQuestion', 'purpose', 'description'])
    assert(typeof q === 'string' && q.trim().length >= 4, `${n} 必须显式声明它回答的问题（§5.8.4 末）`)
  })
}

await check('R3 三条"问题陈述"两两不同（不可互相替代）', () => {
  const qs = REG_KEYS.map((n) => {
    const e = regEntry(n)
    assert(e, `注册表缺 ${n}`)
    return String(pick(e, ['question', 'answers', 'answersQuestion', 'purpose', 'description']) || '').trim()
  })
  for (let i = 0; i < qs.length; i += 1) for (let j = i + 1; j < qs.length; j += 1) {
    assert(qs[i] !== qs[j], `指标 ${REG_KEYS[i]} 与 ${REG_KEYS[j]} 的问题陈述相同 → 违反"三问必须分开回答"`)
  }
})

await check('R4 单位声明：两条 recall 是"题"，loss 是"题目-证据对"（§12.2.1/§12.2.4）', () => {
  const unit = (n) => String(pick(regEntry(n) || {}, ['unit', 'granularity', 'denominatorUnit']) || '').toLowerCase()
  const uA = unit('evidence-recall@5')
  const uB = unit('production-recall@5')
  const uL = unit('lifecycle-filter-loss@5')
  assert(/question|题/.test(uA) && !/pair|对/.test(uA), `evidence-recall@5.unit 应为"题"，实际 ${fmt(uA)}`)
  assert(/question|题/.test(uB) && !/pair|对/.test(uB), `production-recall@5.unit 应为"题"，实际 ${fmt(uB)}`)
  assert(/pair|对/.test(uL), `lifecycle-filter-loss@5.unit 应为"题目-证据对"，实际 ${fmt(uL)}`)
})

await check('R5 实验归属：A 属实验 A、B 属实验 B、loss 是独立对照（非 A/B）', () => {
  const exp = (n) => String(pick(regEntry(n) || {}, ['experiment', 'exp', 'group', 'which']) || '').toUpperCase()
  assertEq(exp('evidence-recall@5'), 'A', 'evidence-recall@5.experiment')
  assertEq(exp('production-recall@5'), 'B', 'production-recall@5.experiment')
  const l = exp('lifecycle-filter-loss@5')
  assert(l !== 'A' && l !== 'B', `lifecycle-filter-loss@5 不得挂在 A/B 任一实验上（§12.2.1 独立对照），实际 ${fmt(l)}`)
})

await check('R6 两个 recall 指标名不同、且都带 @5（§5.8.4 定名）', () => {
  const e = regEntry('evidence-recall@5')
  const b = regEntry('production-recall@5')
  assert(e && b, '两条 recall 声明必须都存在')
  assertEq(normName('evidence-recall@5') === normName('production-recall@5'), false, '两条 recall 不得同名')
  for (const n of ['evidence-recall@5', 'production-recall@5', 'lifecycle-filter-loss@5']) {
    assert(/@\s*5/.test(n), '§5.8.4/§12.2 定名必须带 @5')
  }
})

/* ═══════════════════════ T. 门槛 [未决]（§5.8.4 末） ═══════════════════════ */

console.log('\n— T. 门槛必须 [未决]（不得先拍百分比再反向调参） —')

const thresholds = () => ({
  A: (regEntry('evidence-recall@5') || {}),
  B: (regEntry('production-recall@5') || {}),
  L: (regEntry('lifecycle-filter-loss@5') || {}),
})
const thresholdOf = (e) => pick(e, ['threshold', 'target', 'goal', 'gate', 'minValue', 'passMark', 'bar'])

for (const [tag, name] of [['B', 'production-recall@5'], ['L', 'lifecycle-filter-loss@5']]) {
  await check(`T1-${tag} ${name} 不得内置数字门槛（缺省或显式 [未决] 都算合格）`, () => {
    const e = regEntry(name)
    assert(e, `注册表缺 ${name}`)
    const th = thresholdOf(e)
    if (th === undefined) return // 不内置 → 合格
    if (typeof th === 'number') throw new Error(`${name} 内置了数字门槛 ${th}，但 §5.8.4 定为 [未决]`)
    const s = String(th).toLowerCase()
    assert(/未决|pending|undecided|tbd|n\/a|null|none|baseline|未定/.test(s),
      `${name} 的 threshold=${fmt(th)} 既不缺省也没显式标为未决`)
  })
}

await check('T2-A evidence-recall@5 若给数字，必须等于文档值 620/714（不得自创）', () => {
  assert(regEntry('evidence-recall@5'), '注册表缺 evidence-recall@5')
  const th = thresholdOf(regEntry('evidence-recall@5'))
  if (typeof th !== 'number') return
  assert(Math.abs(th - DOC_A_TARGET) <= 1e-6, `§12.2 只给了 ≥620/714=${DOC_A_TARGET.toFixed(4)}，实现给了 ${th}`)
})

await check('T3 报告里没有 pass/fail 判词（门槛未定就不该有判定）', () => {
  const bad = []
  for (const exp of ['A', 'B']) {
    const rep = R[exp]
    if (!rep) { bad.push(`${exp}:无报告`); continue }
    bad.push(...gateFields(rep.raw).map((s) => `${exp}.${s}`))
    const entry = regEntry(exp === 'A' ? 'evidence-recall@5' : 'production-recall@5')
    bad.push(...gateFields(entry).map((s) => `registry.${s}`))
  }
  assertEq(bad.join(','), '', `出现门槛判定字段（§5.8.4 门槛 [未决]）：${bad.join(',')}`)
})

await check('T4 对象入口也必须声明门槛未决（thresholdStatus = undecided，不得内置数字）', async () => {
  const fn = API.computeMetrics
  assert(fn, '模块未导出 computeMetrics，无法核对对象入口的门槛声明（若已删除该入口，本条同步删除）')
  const r = await fn({
    expected: ['g1', 'g2', 'g3', 'g4'], gold: ['g1', 'g2', 'g3', 'g4'],
    top: ['g1', 'x', 'y', 'z', 'w'],
    topA: ['g1', 'g2', 'g3', 'g4', 'x'], topB: ['g1', 'x', 'y', 'z', 'w'],
    l0Hits: 4, l1Hits: 1, k: K,
  })
  assert(r && typeof r === 'object', 'computeMetrics 必须返回对象')
  const st = pick(r, ['thresholdStatus', 'threshold_status', 'gateStatus', 'thresholdState', 'threshold'])
  assert(st !== undefined, '对象入口缺 thresholdStatus（§5.8.4/§12.2：门槛必须显式声明为未决，不得内置）')
  assert(typeof st !== 'number', `对象入口内置了数字门槛 ${fmt(st)}（§5.8.4 定为 [未决]）`)
  assert(/undecided|未决|pending|tbd|n\/a|none|null/i.test(String(st)),
    `thresholdStatus=${fmt(st)} 未声明为未决`)
})

/* ═══════════════════════ E. recall@5 纯函数 ═══════════════════════ */

console.log('\n— E. evidence-recall@5 纯函数：可复算 + 名额守恒 —')

await check('E1 recallAtK 返回 {numerator, denominator, value}（§12.2.4 没有分子分母不能验收）', () => {
  const r = callRecall([{ gold: ['a'], top: ['a'] }], K)
  for (const k of ['numerator', 'denominator', 'value']) {
    assert(typeof r[k] === 'number', `缺少数值字段 ${k}（实际 ${fmt(r[k])}）`)
  }
})

await check('E2 文档口径：3 题命中 2 题 → 2/3（§12.2.4 分子=至少含 1 条证据的题数）', () => {
  const r = callRecall([
    { gold: ['a'], top: ['a', 'x', 'y', 'z', 'w'] },
    { gold: ['b'], top: ['x', 'b'] },
    { gold: ['c'], top: ['x', 'y', 'z', 'w', 'v'] },
  ], K)
  assertEq(r.numerator, 2, 'numerator')
  assertEq(r.denominator, 3, 'denominator')
  assert(Math.abs(r.value - 2 / 3) <= 1e-9, `value 应为 2/3，实际 ${r.value}`)
})

await check('E3 分母是"题数"，与金标条数无关（同一题 1 条金标 vs 5 条金标 → 同值）', () => {
  const one = callRecall([{ gold: ['a'], top: ['a'] }], K)
  const five = callRecall([{ gold: ['a', 'b', 'c', 'd', 'e'], top: ['a'] }], K)
  assertEq(five.denominator, 1, '金标条数不得进分母（那是 §12.2.1 对级口径的事）')
  assert(Math.abs(one.value - five.value) <= 1e-12, `两种金标规模值应一致：${one.value} vs ${five.value}`)
})

await check('E4 @5 名额守恒：金标在第 5 槽 → 命中', () => {
  const r = callRecall([{ gold: ['g'], top: ['a', 'b', 'c', 'd', 'g'] }], K)
  assertEq(r.numerator, 1, '第 5 槽必须计入')
})

await check('E5 @5 名额守恒：金标在第 6 槽 → 不命中（多出来的槽不白送）', () => {
  const r = callRecall([{ gold: ['g'], top: ['a', 'b', 'c', 'd', 'e', 'g'] }], K)
  assertEq(r.numerator, 0, '第 6 槽必须不计入')
})

await check('E6 k 是真实参数：k=3 时第 4 槽的金标不计（差分）', () => {
  const q = [{ gold: ['g'], top: ['a', 'b', 'c', 'g', 'e'] }]
  const at3 = callRecall(q, 3)
  const at5 = callRecall(q, 5)
  assertEq(at3.numerator, 0, 'k=3 应未命中')
  assertEq(at5.numerator, 1, 'k=5 应命中')
  assert(at3.numerator !== at5.numerator, 'k 未生效（换 k 结果不变 → 参数是死的）')
})

await check('E7 不足 5 个槽时按实际数（不得补空、也不得判 0 分母）', () => {
  const r = callRecall([{ gold: ['g'], top: ['g'] }], K)
  assertEq(r.denominator, 1, 'denominator')
  assertEq(r.numerator, 1, '短列表命中也要算')
})

await check('E8 多金标命中只计 1 题（题目级口径）', () => {
  const r = callRecall([{ gold: ['a', 'b', 'c'], top: ['a', 'b', 'c'] }], K)
  assertEq(r.numerator, 1, '一题三命中仍只算 1')
  assertEq(r.denominator, 1, 'denominator')
})

await check('E9 与独立 oracle 一致（12 题夹具的实际 Top-5，逐题 + 聚合）', () => {
  const qs = R.A && Array.isArray(R.A.perQuestion)
    ? R.A.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
    : null
  assert(qs, 'A 报告缺少 perQuestion，无法复算')
  const mine = oracleRecall(qs, K)
  const theirs = callRecall(qs, K)
  assertEq(theirs.numerator, mine.numerator, 'numerator 与独立复算不一致')
  assertEq(theirs.denominator, mine.denominator, 'denominator 与独立复算不一致')
  assert(Math.abs(theirs.value - mine.value) <= 1e-9, `value 与独立复算不一致：${theirs.value} vs ${mine.value}`)
})

await check('E10 空题集：denominator=0，value 不得伪装成 0% 或 100%', () => {
  const r = callRecall([], K)
  assertEq(r.denominator, 0, 'denominator')
  assert(r.value === null || Number.isNaN(r.value),
    `空题集的 value 必须是 N/A（null/NaN），实际 ${fmt(r.value)} —— 0 会制造"0 命中"假象，1 会制造满分假象`)
})

await check('E11 纯函数不改入参（可复算的前提）', () => {
  const qs = [{ gold: ['a'], top: ['b', 'a'] }, { gold: ['c'], top: [] }]
  const before = canon(qs)
  callRecall(qs, K)
  assertEq(canon(qs), before, '入参被改写')
})

await check('E12 分母是题数，不是返回条数、也不是金标条数（题级口径唯一合法分母）', () => {
  // 1 题、2 条金标、top 5 条只命中 1 条 → 题级命中 1/1 = 1（按条数会得 1/5 或 1/2）
  const one = callRecall([{ gold: ['g1', 'g2'], top: ['g1', 'x', 'y', 'z', 'w'] }], K)
  assertEq(one.numerator, 1, 'numerator（题数）')
  assertEq(one.denominator, 1, 'denominator 必须是题数 1（top 条数 5 / 金标条数 2 都是错的）')
  assert(Math.abs(one.value - 1) <= 1e-9, `value 应为 1/1 = 1，实际 ${one.value}（1/5=0.2、1/2=0.5 都是错口径）`)
  // 再加一题未命中：命中 1/2 题；按条数会得 1/10（top）或 1/5（金标）
  const two = callRecall([
    { gold: ['a1', 'a2', 'a3'], top: ['a1', 'x', 'y', 'z', 'w'] },
    { gold: ['b1', 'b2'], top: ['x', 'y', 'z', 'w', 'v'] },
  ], K)
  assertEq(two.numerator, 1, 'numerator')
  assertEq(two.denominator, 2, 'denominator 必须是题数 2（top 条数 10 / 金标条数 5 都是错的）')
  assert(Math.abs(two.value - 0.5) <= 1e-9, `value 应为 1/2 = 0.5，实际 ${two.value}`)
  // @5 名额不得漏进分母：top 只有 2 条时，分母仍是题数而不是 2
  const short = callRecall([{ gold: ['s1', 's2'], top: ['s1', 's2'] }], K)
  assertEq(short.denominator, 1, '短 top 列表也不得把 top 长度当分母')
  assert(Math.abs(short.value - 1) <= 1e-9, `短 top 列表 value 应为 1，实际 ${short.value}`)
})

await check('E13 普通数组入口 recallAtK(expected[], actual[], k)：分母是期望证据集大小', () => {
  // expected 2 条、actual 5 条、命中 1 → 1/2 = 0.5（分母取 actual 长度会得 0.2）
  const a = callRecallArrays(['g1', 'g2'], ['g1', 'x', 'y', 'z', 'w'], K)
  assertEq(a.numerator, 1, 'numerator（命中条数）')
  assertEq(a.denominator, 2, 'denominator 必须是期望证据集大小 2（actual 长度 5 / k=5 都是错的）')
  assert(Math.abs(a.value - 0.5) <= 1e-9, `value 应为 1/2 = 0.5，实际 ${a.value}`)
  // 全命中 → 1，分母仍 2
  const b = callRecallArrays(['g1', 'g2'], ['g2', 'g1', 'x'], K)
  assertEq(b.denominator, 2, 'denominator')
  assert(Math.abs(b.value - 1) <= 1e-9, `全命中应为 1，实际 ${b.value}`)
  // 3 条期望命中 2 → 2/3（再打一次"分母=actual 长度"）
  const c = callRecallArrays(['h1', 'h2', 'h3'], ['h1', 'h2', 'x', 'y', 'z'], K)
  assertEq(c.denominator, 3, 'denominator')
  assert(Math.abs(c.value - 2 / 3) <= 1e-9, `value 应为 2/3，实际 ${c.value}`)
  // 两入口口径**不可互换**：同一份数据，questions 入口 1/1 = 1，数组入口 1/2 = 0.5
  const q = callRecall([{ gold: ['g1', 'g2'], top: ['g1', 'x', 'y', 'z', 'w'] }], K)
  assert(Math.abs(q.value - 1) <= 1e-9, `questions 入口应为 1/1 = 1，实际 ${q.value}`)
  assert(q.denominator !== a.denominator,
    '两个 recall 入口的分母被合成一个 → 有一条路径没实现，或被另一条覆盖（题级 vs 证据集级本来就不同）')
})

await check('E10b recallAtK([], 5) 空题集必须严格返回 null（不得 0，也不得 NaN）', () => {
  const fn = API.recallAtK
  assert(fn, '模块未导出 recallAtK')
  // 直调，不经 callRecall 的形态回退：回退会把"早退支被删掉"的失败藏到下一形态里
  const r = fn([], K)
  assert(r && typeof r === 'object', '空题集也必须返回对象')
  assert(r.value === null,
    `value 必须严格 === null，实际 ${fmt(r.value)} —— null 改成 0 会让"无题可算"伪装成 0% 召回`)
  assertEq(r.denominator, 0, '空题集 denominator')
  // 双向：同一语义另一条路径（删掉的早退支会让它落到数组分支）
  const viaArray = fn([], [], K)
  assert(viaArray && viaArray.value === null, `数组入口空期望集也必须 null，实际 ${fmt(viaArray && viaArray.value)}`)
})

await check('E10c 非空题集必须给数值（防"为了过 E10b 而永远返回 null"）', () => {
  const fn = API.recallAtK
  const a = fn(['g1'], ['g1'], K) // 数组入口：1/1
  assert(typeof a.value === 'number', `数组入口 value 必须是数值，实际 ${fmt(a.value)}`)
  assert(Math.abs(a.value - 1) <= 1e-9, `全命中应为 1，实际 ${a.value}`)
  // questions 入口：有题、但一条金标都没中 → 0 是**合法数值**，不许拿 null 冒充
  const b = fn([{ gold: ['x'], top: ['y'] }], K)
  assert(typeof b.value === 'number', `questions 入口 0 命中必须是数值 0（不是 null），实际 ${fmt(b.value)}`)
  assertEq(b.value, 0, 'questions 入口 0 命中')
})

await check('E12b 统一入口的分派：questions 形态必须走题级分支（1/1/1，不是 0/1/0）', () => {
  const fn = API.recallAtK
  assert(fn, '模块未导出 recallAtK')
  // 直调（不经 callRecall 的形态回退），第 2 参是数值 → 必须识别为 questions 形态
  const q = fn([{ gold: ['g1', 'g2'], top: ['g1'] }], K)
  assertEq(q.numerator, 1, 'numerator')
  assertEq(q.denominator, 1, 'denominator（题数 1；分派失效落到数组分支会得 0/1/0）')
  assert(Math.abs(q.value - 1) <= 1e-9, `value 应为 1/1 = 1，实际 ${fmt(q.value)}`)
  // 两题命中一题：分派失效会把对象当 id → 0/2/0
  const q2 = fn([{ gold: ['a'], top: ['a'] }, { gold: ['b'], top: ['x'] }], K)
  assertEq(q2.numerator, 1, 'numerator（两题命中一题）')
  assertEq(q2.denominator, 2, 'denominator（题数 2）')
  assert(Math.abs(q2.value - 0.5) <= 1e-9, `value 应为 1/2 = 0.5，实际 ${fmt(q2.value)}`)
})

await check('E13b 反向：普通数组形态不得被 questions 分支抢走（1/2/0.5，不是 0/2/0）', () => {
  const fn = API.recallAtK
  assert(fn, '模块未导出 recallAtK')
  const a = fn(['g1', 'g2'], ['g1', 'x'], K) // 直调：数组形态
  assertEq(a.numerator, 1, 'numerator（命中 1 条证据；被 questions 分支抢走会得 0）')
  assertEq(a.denominator, 2, 'denominator（期望证据集大小 2，不是题数）')
  assert(Math.abs(a.value - 0.5) <= 1e-9, `value 应为 0.5，实际 ${fmt(a.value)}`)
})

/* ═══════════════════════ L. lifecycle-filter-loss@5 纯函数 ═══════════════════════ */

console.log('\n— L. lifecycle-filter-loss@5：对级口径 + N/A + 两级报告 —')

const L_DOC = {
  l0: [{ id: 'q', gold: ['g1', 'g2', 'g3'], top: ['g1', 'g2', 'g3', 'x'] }],
  l1: [{ id: 'q', gold: ['g1', 'g2', 'g3'], top: ['g1', 'g2', 'x', 'y'] }],
}

await check('L1 文档例：1 题 3 金标，L0 命中 3 / L1 命中 2 → 损失 1 对，值 1/3（§12.2.1）', () => {
  const r = callLoss(L_DOC.l0, L_DOC.l1, K)
  const pair = pairOf(r)
  assertEq(pair.numerator, 1, 'numerator（题目-证据对数）')
  assertEq(pair.denominator, 3, 'denominator（L0 命中的题目-证据对数）')
  assert(Math.abs(pair.value - 1 / 3) <= 1e-9, `value 应为 1/3，实际 ${pair.value}`)
  if (pair.scalar !== undefined) {
    assert(Math.abs(pair.scalar - pair.value) <= 1e-9, `pairLevel 标量 ${pair.scalar} 与顶层 value ${pair.value} 不一致`)
  }
})

await check('L2 同一例的题目级口径：该题 L1 仍命中 1 条 → 题目级损失 0（两级必须同时给）', () => {
  const r = callLoss(L_DOC.l0, L_DOC.l1, K)
  const q = questionLevelOf(r)
  assert(q.value !== undefined, '缺少题目级口径（§12.2.1 要求两级同时给出）')
  assert(Math.abs(q.value - 0) <= 1e-9, `题目级 value 应为 0，实际 ${fmt(q.value)}`)
  if (q.numerator !== undefined) assertEq(q.numerator, 0, '题目级分子（L0 命中但 L1 一题都没命中的题数）')
  if (q.denominator !== undefined) assertEq(q.denominator, 1, '题目级分母')
  const pair = pairOf(r)
  assertEq(pair.denominator, 3, '同一份数据里对级分母必须仍是 3（题目级 0 不得覆盖对级口径）')
})

await check('L3 分母为 0 → N/A，且不得返回 0（§12.2.1 明令）', () => {
  const r = callLoss(
    [{ id: 'q', gold: ['g1'], top: ['x', 'y'] }],
    [{ id: 'q', gold: ['g1'], top: ['x', 'y'] }],
    K,
  )
  const pair = pairOf(r)
  assertEq(pair.denominator, 0, 'denominator')
  assert(pair.value === null || Number.isNaN(pair.value),
    `分母 0 必须返回 N/A，实际 ${fmt(pair.value)} —— 返回 0 会制造"零损失"假象`)
  assert(pair.value !== 0, '分母 0 不得返回 0')
  if (pair.scalar !== undefined) {
    assert(pair.scalar === null || Number.isNaN(pair.scalar), `pairLevel 标量也不得为 ${fmt(pair.scalar)}`)
  }
})

await check('L4 单位是对：一题命中 3 对时分母是 3，不是 1（与 recall 的口径必须不同）', () => {
  const loss = callLoss(L_DOC.l0, L_DOC.l1, K)
  const rec = callRecall(L_DOC.l0, K)
  assertEq(pairOf(loss).denominator, 3, 'loss 分母应为 3 对')
  assertEq(rec.denominator, 1, 'recall 分母应为 1 题')
  assert(pairOf(loss).denominator !== rec.denominator, '两个指标口径相同 → 可互相替代，违反 §12.2.1')
})

await check('L5 L1 命中了 L0 没命中的证据时不得出现负损失（方向单调）', () => {
  const r = callLoss(
    [{ id: 'q', gold: ['g1'], top: ['x'] }],
    [{ id: 'q', gold: ['g1'], top: ['g1'] }],
    K,
  )
  const pair = pairOf(r)
  assertEq(pair.denominator, 0, 'L0 没命中 → 分母 0')
  assert(pair.value === null || (pair.value >= 0 && pair.value <= 1), `value 越界：${fmt(pair.value)}`)
})

await check('L6 与独立 oracle 一致（5 题、每题 2–3 条金标；且两级数值必须真的不同）', () => {
  const l0 = [
    { id: 'a', gold: ['a1', 'a2'], top: ['a1', 'a2', 'z'] },
    { id: 'b', gold: ['b1', 'b2', 'b3'], top: ['b1', 'x', 'y'] },
    { id: 'c', gold: ['c1'], top: ['x'] },
    { id: 'd', gold: ['d1', 'd2'], top: ['d2', 'd1', 'z'] },
    { id: 'e', gold: ['e1'], top: ['e1'] },
  ]
  const l1 = [
    { id: 'a', gold: ['a1', 'a2'], top: ['a1', 'z', 'w'] },
    { id: 'b', gold: ['b1', 'b2', 'b3'], top: ['x', 'y', 'w'] },
    { id: 'c', gold: ['c1'], top: ['x'] },
    { id: 'd', gold: ['d1', 'd2'], top: ['z', 'w', 'v'] },
    { id: 'e', gold: ['e1'], top: ['z'] },
  ]
  const mine = oracleLoss(l0, l1, K)
  const theirs = callLoss(l0, l1, K)
  const pair = pairOf(theirs)
  assertEq(pair.numerator, mine.pairLevel.numerator, 'numerator 与独立复算不一致')
  assertEq(pair.denominator, mine.pairLevel.denominator, 'denominator 与独立复算不一致')
  const q = questionLevelOf(theirs)
  assert(q.value !== undefined, '缺少题目级口径')
  assert(Math.abs(q.value - mine.questionLevel.value) <= 1e-9, `题目级 value 与独立复算不一致：${q.value} vs ${mine.questionLevel.value}`)
  if (q.numerator !== undefined) assertEq(q.numerator, mine.questionLevel.numerator, '题目级 numerator 与独立复算不一致')
  if (q.denominator !== undefined) assertEq(q.denominator, mine.questionLevel.denominator, '题目级 denominator 与独立复算不一致')
  assert(mine.pairLevel.value !== mine.questionLevel.value,
    '夹具失效：对级与题目级数值相同，无法区分两级口径')
  assert(Math.abs(mine.pairLevel.value - pair.value) <= 1e-9, '对级 value 与独立复算不一致')
})

await check('L7 纯函数不改入参', () => {
  const l0 = clone(L_DOC.l0)
  const l1 = clone(L_DOC.l1)
  const b0 = canon(l0)
  const b1 = canon(l1)
  callLoss(l0, l1, K)
  assertEq(canon(l0), b0, 'L0 入参被改写')
  assertEq(canon(l1), b1, 'L1 入参被改写')
})

await check('L8 管线 → 纯函数成对：用 L0/L1 报告的逐题 Top-5 复算，必须等于管线算的损失', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告（§12.2.1 要求独立对照实验可跑）')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const mine = oracleLoss(l0, l1, K)
  const theirs = callLoss(l0, l1, K)
  const pair = pairOf(theirs)
  assertEq(pair.numerator, mine.pairLevel.numerator, 'numerator 与独立复算不一致')
  assertEq(pair.denominator, mine.pairLevel.denominator, 'denominator 与独立复算不一致')
})

await check('L9 方向：L1 命中多于 L0 时损失必须为 0（不得反转成 L1−L0，也不得取绝对值）', () => {
  const l0 = [{ id: 'q', gold: ['g1', 'g2', 'g3'], top: ['g1', 'x', 'y', 'z', 'w'] }]
  const l1 = [{ id: 'q', gold: ['g1', 'g2', 'g3'], top: ['g2', 'g1', 'g3', 'x', 'y'] }]
  const pair = pairOf(callLoss(l0, l1, K))
  assertEq(pair.denominator, 1, 'denominator 仍必须是「L0 命中的对数」=1（不是 L1 的 3）')
  assertEq(pair.numerator, 0, 'L1 命中不比 L0 少 → 损失对数必须为 0')
  assertEq(pair.value, 0, `value 必须是 0（反转会得 2，取绝对值会得 2），实际 ${fmt(pair.value)}`)
  const q = questionLevelOf(callLoss(l0, l1, K))
  assert(q.value !== undefined && Math.abs(q.value - 0) <= 1e-9, `题目级 value 也必须为 0，实际 ${fmt(q.value)}`)
  // 反向对照：互换 L0/L1 后必须有损失（同时钉死"永远返回 0"这种敷衍）
  const swapped = pairOf(callLoss(l1, l0, K))
  assertEq(swapped.denominator, 3, '互换后 denominator 应为 3（L0 侧 3 条全命中）')
  assertEq(swapped.numerator, 2, '互换后 numerator 应为 2')
  assert(Math.abs(swapped.value - 2 / 3) <= 1e-9, `互换后 value 应为 2/3，实际 ${fmt(swapped.value)}`)
})

await check('L10 正损失方向：L0 命中 4 对、L1 只剩 1 对 → 必须报 3 / 0.75（两个入口都要对）', () => {
  const l0 = [{ id: 'q', gold: ['a', 'b', 'c', 'd'], top: ['a', 'b', 'c', 'd', 'x'] }]
  const l1 = [{ id: 'q', gold: ['a', 'b', 'c', 'd'], top: ['a', 'x', 'y', 'z', 'w'] }]
  const entries = [
    ['数组入口', () => callLoss(l0, l1, K)],
    ['报告入口', () => callLossReports(l0, l1, K)],
  ]
  for (const [name, call] of entries) {
    const pair = pairOf(call())
    assertEq(pair.numerator, 3, `${name} numerator（L0 4 对命中、L1 1 对 → 损失 3 对）`)
    assertEq(pair.denominator, 4, `${name} denominator（L0 命中的对数）`)
    assert(Math.abs(pair.value - 0.75) <= 1e-9,
      `${name} value 应为 3/4 = 0.75，实际 ${fmt(pair.value)}（方向反转会得 0，取绝对值同样得 0）`)
    const q = questionLevelOf(call())
    assert(q.value !== undefined && Math.abs(q.value - 0) <= 1e-9,
      `${name} 题目级 value（该题 L1 仍命中 1 条 → 0），实际 ${fmt(q.value)}`)
  }
  // 反向对照：互换后 L0 只命中 1、L1 命中 4 → 损失必须 0（两个入口都钉）
  const swapped = [
    ['数组入口', () => callLoss(l1, l0, K)],
    ['报告入口', () => callLossReports(l1, l0, K)],
  ]
  for (const [name, call] of swapped) {
    const pair = pairOf(call())
    assertEq(pair.denominator, 1, `${name} 互换后 denominator 必须 1`)
    assertEq(pair.numerator, 0, `${name} 互换后 numerator 必须 0`)
    assertEq(pair.value, 0, `${name} 互换后 value 必须 0，实际 ${fmt(pair.value)}`)
  }
})

await check('L11 对象入口（computeMetrics / lifecycleFilterLoss）：4 对 → 1 对必须报 0.75，反向必须 0', async () => {
  const computeFn = API.computeMetrics
  const lossFn = API.lifecycleFilterLoss
  assert(computeFn || lossFn,
    '既没有 computeMetrics 也没有 lifecycleFilterLoss —— 若第三入口确已删除，请同步删除本条并告知判据作者')
  const KEY = 'lifecycle-filter-loss@5'
  const l0Top = ['g1', 'g2', 'g3', 'g4', 'x']
  const l1Top = ['g1', 'x', 'y', 'z', 'w']
  const base = {
    expected: ['g1', 'g2', 'g3', 'g4'],
    gold: ['g1', 'g2', 'g3', 'g4'],
    top: l1Top,
    topA: l0Top,
    topB: l1Top,
    k: K,
  }

  let v1
  let v2
  if (computeFn) {
    // 正损失：L0 命中 4 对、L1 命中 1 对 → 3/4
    v1 = metricValue(await computeFn({ ...base, l0Hits: 4, l1Hits: 1, l0: { hits: 4 }, l1: { hits: 1 } }), KEY)
    // 反向对照：L0 命中 1、L1 命中 4 → 必须 0
    v2 = metricValue(await computeFn({
      ...base, topA: l1Top, topB: l0Top, l0Hits: 1, l1Hits: 4, l0: { hits: 1 }, l1: { hits: 4 },
    }), KEY)
  } else {
    const probes = [
      () => lossFn({ hits: 4 }, { hits: 1 }),
      () => lossFn({ l0Hits: 4 }, { l1Hits: 1 }),
      () => lossFn({ hits: 4, k: K }, { hits: 1, k: K }),
      () => lossFn({ l0Hits: 4, l1Hits: 1 }),
    ]
    const errs = []
    let raw1
    for (const p of probes) {
      try { raw1 = p(); if (raw1 !== undefined) break } catch (e) { errs.push(short(e)) }
    }
    assert(raw1 !== undefined, `对象入口 lifecycleFilterLoss(l0,l1) 不可调用：${[...new Set(errs)].join(' | ')}`)
    v1 = metricValue(raw1, KEY)
    const raw2 = lossFn({ hits: 1 }, { hits: 4 })
    v2 = metricValue(raw2, KEY)
  }

  if (typeof v1 === 'object' && v1 !== null) v1 = v1.value
  assert(typeof v1 === 'number', `对象入口没有给出数值（实际 ${fmt(v1)}）`)
  assert(Math.abs(v1 - 0.75) <= 1e-9,
    `对象入口正损失应为 3/4 = 0.75，实际 ${fmt(v1)} —— 方向反转（l1Hits−l0Hits）会得 0`)
  assertEq(v2, 0, `对象入口反向（L1 多于 L0）必须为 0，实际 ${fmt(v2)}`)
  assert(!(v2 > 0), '反向不得给出正损失，也不得为负数')
})

/* ═══════════════════════ P. 管线 A/B ═══════════════════════ */

console.log('\n— P. 管线：A/B 各自产出、可复算、不得合并 —')

await check('P1 实验 A 报告的指标名 = evidence-recall@5', () => {
  assert(R.A, '缺少实验 A 报告')
  assert(nameEq(R.A.metric, 'evidence-recall@5'), `实际 metric=${fmt(R.A.metric)}`)
})

await check('P2 实验 B 报告的指标名 = production-recall@5', () => {
  assert(R.B, '缺少实验 B 报告')
  assert(nameEq(R.B.metric, 'production-recall@5'), `实际 metric=${fmt(R.B.metric)}`)
})

await check('P3 experiment 字段可区分 A/B（不是只靠备注文字）', () => {
  assert(R.A && R.B, '缺少 A/B 报告')
  const a = normName(R.A.experiment)
  const b = normName(R.B.experiment)
  assert(a && b, '报告必须带 experiment 标识')
  assert(a !== b, `A/B 的 experiment 相同：${fmt(R.A.experiment)}`)
  assert(/a/.test(a) && /b/.test(b), `experiment 取值不像 A/B：${fmt(a)} / ${fmt(b)}`)
})

await check('P4 A 报告 value == 独立复算（判据自己按 §12.2.4 算）', () => {
  assert(R.A, '缺少实验 A 报告')
  const mine = oracleRecall(R.A.perQuestion.map((q) => ({ gold: q.gold, top: q.top })), K)
  assert(R.A.value !== undefined, '报告缺 value')
  assert(Math.abs(R.A.value - mine.value) <= 1e-9, `报告 ${R.A.value} vs 复算 ${mine.value}`)
})

await check('P5 B 报告 value == 独立复算', () => {
  assert(R.B, '缺少实验 B 报告')
  const mine = oracleRecall(R.B.perQuestion.map((q) => ({ gold: q.gold, top: q.top })), K)
  assert(Math.abs(R.B.value - mine.value) <= 1e-9, `报告 ${R.B.value} vs 复算 ${mine.value}`)
})

await check('P6 A 报告 numerator/denominator 与复算一致（不能只对上 value）', () => {
  assert(R.A, '缺少实验 A 报告')
  const mine = oracleRecall(R.A.perQuestion.map((q) => ({ gold: q.gold, top: q.top })), K)
  assertEq(R.A.numerator, mine.numerator, 'numerator')
  assertEq(R.A.denominator, mine.denominator, 'denominator')
})

await check('P7 B 报告 numerator/denominator 与复算一致', () => {
  assert(R.B, '缺少实验 B 报告')
  const mine = oracleRecall(R.B.perQuestion.map((q) => ({ gold: q.gold, top: q.top })), K)
  assertEq(R.B.numerator, mine.numerator, 'numerator')
  assertEq(R.B.denominator, mine.denominator, 'denominator')
})

await check('P8 报告带 k 且等于 5（§11 topK=5 / @5）', () => {
  for (const [tag, rep] of [['A', R.A], ['B', R.B]]) {
    assert(rep, `缺少 ${tag} 报告`)
    assertEq(rep.k, K, `${tag}.k`)
  }
})

await check('P9 A 与 B 的值必须不同（不得把两个实验合成一个分数）', () => {
  assert(R.A && R.B, '缺少 A/B 报告')
  assert(Math.abs(R.A.value - R.B.value) > 1e-9,
    `A 与 B 值相同（${R.A.value}）→ 要么没跑实验 B，要么把 A 当 B 报了`)
})

await check('P10 A 与 B 的逐题 Top-5 不同（值相同不算数，结构也得不同）', () => {
  assert(R.A && R.B, '缺少 A/B 报告')
  assert(canon(R.A.perQuestion.map((q) => idsOf(q.top))) !== canon(R.B.perQuestion.map((q) => idsOf(q.top))),
    'A/B 的逐题 Top-5 完全一致 → 实验 B 没做强度/生命周期回放')
})

await check('P11 A 报告不得混入 loss 指标（三指标各自产出）', () => {
  assert(R.A, '缺少实验 A 报告')
  assert(!nameEq(R.A.metric, 'lifecycle-filter-loss@5'), 'A 报告把 loss 当成了主指标')
  const keys = Object.keys(R.A.raw || {}).map(normName)
  assert(!keys.includes(normName('lifecycle-filter-loss@5')), 'A 报告顶层混入了 loss 指标字段')
})

await check('P12 A 的每项 top 长度 ≤5 且无重复 id（名额守恒）', () => {
  assert(R.A, '缺少实验 A 报告')
  const bad = []
  for (const q of R.A.perQuestion) {
    const top = idsOf(q.top)
    if (top.length > K) bad.push(`${q.id}:${top.length}条`)
    if (new Set(top).size !== top.length) bad.push(`${q.id}:重复`)
  }
  assertEq(bad.join(','), '', `违反 @5 名额守恒：${bad.join(',')}`)
})

/* ═══════════════════════ 方向性断言（两侧都打） ═══════════════════════ */

console.log('\n— P13+ 方向性断言：每条排除项都要"该在的在、该不在的不在" —')

async function expectIn(rep, qid, mid, label) {
  const { top } = topOf(rep, qid)
  assert(top.includes(mid), `${label}：${qid} 的 Top-5 应含 ${mid}，实际 [${top.join(',')}]`)
}
async function expectOut(rep, qid, mid, label) {
  const { top } = topOf(rep, qid)
  assert(!top.includes(mid), `${label}：${qid} 的 Top-5 不该含 ${mid}，实际 [${top.join(',')}]`)
}

await check('P13 普通有效证据：A 与 B 都必须命中（否则 B 的 0 分不可归因）', async () => {
  await expectIn(R.A, 'Q1', 'M1', 'A')
  await expectIn(R.B, 'Q1', 'M1', 'B')
})

await check('P14 归档证据：A 必须命中（include_archived_evidence=true）', async () => {
  await expectIn(R.A, 'Q2', 'M3', 'A')
})

await check('P15 归档证据：B 必须不命中（archived 不参与，§5.8.4 生命周期列）', async () => {
  await expectOut(R.B, 'Q2', 'M3', 'B')
})

await check('P16 沉睡证据：A 必须命中（实验 A 不过滤生命周期）', async () => {
  await expectIn(R.A, 'Q3', 'M4', 'A')
})

await check('P17 沉睡证据：B 必须不命中（dormant 不参与）', async () => {
  await expectOut(R.B, 'Q3', 'M4', 'B')
})

await check('P18 已删除：A 与 B 都必须不命中（§12.2 排除项 deleted）', async () => {
  await expectOut(R.A, 'Q4', 'M5', 'A')
  await expectOut(R.B, 'Q4', 'M5', 'B')
})

await check('P19 无权限：A 与 B 都必须不命中（§12.2 排除项"无权限"）', async () => {
  await expectOut(R.A, 'Q5', 'M6', 'A')
  await expectOut(R.B, 'Q5', 'M6', 'B')
})

await check('P20 created_at > T：A 与 B 都视为尚不存在（§5.8.2 第 4 条）', async () => {
  await expectOut(R.A, 'Q6', 'M7', 'A')
  await expectOut(R.B, 'Q6', 'M7', 'B')
})

await check('P21 缺历史可用时间：不得进 B 的计分候选集（§5.8.3 第 3/4 条）', async () => {
  await expectOut(R.B, 'Q7', 'M8', 'B')
})

await check('P22 强度衰减：A 冻结强度命中，B 回放后掉出（A/B 的强度维度真实存在）', async () => {
  await expectIn(R.A, 'Q8', 'M2', 'A')
  await expectOut(R.B, 'Q8', 'M2', 'B')
  await expectIn(R.A, 'Q9', 'M9', 'A')
  await expectOut(R.B, 'Q9', 'M9', 'B')
})

await check('P23 三金标题：A 的 Top-5 必须同时容纳 3 条（题目级与对级口径都靠它）', async () => {
  await expectIn(R.A, 'Q10', 'M1', 'A')
  await expectIn(R.A, 'Q10', 'M2', 'A')
  await expectIn(R.A, 'Q10', 'M3', 'A')
})

await check('P24 金标在第 4 名：A 默认 topK=5 时必须命中', async () => {
  await expectIn(R.A, 'Q11', 'M10', 'A')
})

await check('P25 前瞻/常规不干扰：B 对活跃强证据仍应命中（反向对照，防止 B 全空）', async () => {
  await expectIn(R.B, 'Q11', 'M10', 'B')
})

/* ═══════════════════════ C. 报告形状：覆盖率 + 不可回放 ═══════════════════════ */

console.log('\n— C. 报告形状：A/B 可区分 + 历史覆盖率 + 不可回放条数（§5.8.3） —')

await check('C1 报告带 coverage（历史数据覆盖率）', () => {
  assert(R.B, '缺少实验 B 报告')
  const c = readCoverage(R.B)
  assert(c.historyCoverage !== undefined, '缺少历史数据覆盖率（§5.8.3 第 5 条要求单独报告）')
})

await check('C2 historyCoverage 是 [0,1] 的数', () => {
  assert(R.B, '缺少实验 B 报告')
  const { historyCoverage } = readCoverage(R.B)
  assert(typeof historyCoverage === 'number' && historyCoverage >= 0 && historyCoverage <= 1,
    `historyCoverage 应为 [0,1] 的数，实际 ${fmt(historyCoverage)}`)
})

await check('C3 报告带 unreplayableCount（不可回放条数），且是整数 ≥0', () => {
  assert(R.B, '缺少实验 B 报告')
  const { unreplayableCount } = readCoverage(R.B)
  assert(Number.isInteger(unreplayableCount) && unreplayableCount >= 0,
    `unreplayableCount 应为整数 ≥0，实际 ${fmt(unreplayableCount)}`)
})

await check('C4 基线夹具（1 条无历史可用时间）→ unreplayableCount === 1', () => {
  assert(R.B, '缺少实验 B 报告')
  const { unreplayableCount } = readCoverage(R.B)
  assertEq(unreplayableCount, 1, '不可回放条数必须与数据里的实际条数一致（§5.8.3 第 5 条）')
})

await check('C5 全可回放夹具 → unreplayableCount=0 且 historyCoverage=1（差分上界）', async () => {
  const rep = await runExperiment('B', FIX_ALL_REPLAYABLE)
  const c = readCoverage(rep)
  assertEq(c.unreplayableCount, 0, 'unreplayableCount')
  assertEq(c.historyCoverage, 1, 'historyCoverage')
})

await check('C6 多 2 条不可回放 → count=3 且覆盖率下降（差分下界，公式未定也不许恒定）', async () => {
  const rep = await runExperiment('B', FIX_MORE_UNREPLAYABLE)
  const c = readCoverage(rep)
  assertEq(c.unreplayableCount, 3, 'unreplayableCount')
  assert(c.historyCoverage < 1, `historyCoverage 应下降，实际 ${c.historyCoverage}`)
  assert(c.historyCoverage > 0, `historyCoverage 不应归零，实际 ${c.historyCoverage}`)
})

await check('C7 不可回放的记录不得出现在任何一题的 Top-5（§5.8.3 第 3 条的行为锚）', () => {
  assert(R.B, '缺少实验 B 报告')
  const ids = new Set(FIX_MORE_UNREPLAYABLE.corpus.filter((r) => r.created_at === null).map((r) => r.id))
  const bad = []
  for (const q of R.B.perQuestion) for (const id of idsOf(q.top)) if (ids.has(id)) bad.push(`${q.id}→${id}`)
  assertEq(bad.join(','), '', `不可回放记录进了候选集：${bad.join(',')}`)
})

await check('C8 每题必须给出 §12.2.3 的五要素（过滤前/后候选数、Top-5 命中、失败原因）', () => {
  assert(R.B, '缺少实验 B 报告')
  assert(Array.isArray(R.B.perQuestion), 'perQuestion 必须是数组')
  const bad = []
  for (const q of R.B.perQuestion) {
    for (const [field, v] of [['gold', q.gold], ['top', q.top], ['before', q.before], ['after', q.after]]) {
      if (v === undefined) bad.push(`${q.id}.${field}`)
    }
    if (typeof q.hit !== 'boolean') bad.push(`${q.id}.hit`)
  }
  assertEq(bad.join(','), '', `缺字段（§12.2.3：缺任一项不得作为基线）：${bad.join(',')}`)
})

await check('C9 候选数守恒：after ≤ before，且 after ≥ Top-5 长度', () => {
  assert(R.B, '缺少实验 B 报告')
  const bad = []
  for (const q of R.B.perQuestion) {
    const b = Number(q.before)
    const a = Number(q.after)
    if (!(Number.isFinite(b) && Number.isFinite(a))) { bad.push(`${q.id}:非数值`); continue }
    if (a > b) bad.push(`${q.id}:after(${a})>before(${b})`)
    if (a < idsOf(q.top).length) bad.push(`${q.id}:after(${a})<top(${idsOf(q.top).length})`)
  }
  assertEq(bad.join(','), '', `候选数不守恒：${bad.join(',')}`)
})

await check('C10 命中 ⇔ 无失败原因（两向：命中不该带原因，未命中不能没原因）', () => {
  assert(R.B, '缺少实验 B 报告')
  const bad = []
  for (const q of R.B.perQuestion) {
    const hasReason = q.reason !== undefined && q.reason !== null && String(q.reason).trim() !== ''
    if (q.hit === true && hasReason) bad.push(`${q.id}:命中却给了失败原因`)
    if (q.hit === false && !hasReason) bad.push(`${q.id}:未命中却没给失败原因`)
  }
  assertEq(bad.join(','), '', bad.join(','))
})

await check('C11 perQuestion 的 id 是字符串（§3 memory_id 是 TEXT）', () => {
  assert(R.B, '缺少实验 B 报告')
  const bad = R.B.perQuestion.filter((q) => typeof q.id !== 'string').map((q) => fmt(q.id))
  assertEq(bad.join(','), '', `id 类型不对：${bad.join(',')}`)
})

await check('C12 报告带 config 版本（§11 每次运行记录 config_version）', () => {
  assert(R.B, '缺少实验 B 报告')
  const cfg = R.B.config
  const ver = (cfg && typeof cfg === 'object') ? pick(cfg, ['configVersion', 'config_version', 'version']) : cfg
  assert(Number.isInteger(Number(ver)), `config.configVersion 缺失或非整数：${fmt(cfg)}`)
})

await check('C13 config 版本随 setParam 变化（不是抄来的常量）', async () => {
  assert(R.B, '缺少实验 B 报告')
  const verOf = (rep) => {
    const cfg = rep.config
    return Number((cfg && typeof cfg === 'object') ? pick(cfg, ['configVersion', 'config_version', 'version']) : cfg)
  }
  const before = verOf(R.B)
  const rep = await withParam('evaluation.experiment_b', { replay_strength: false }, () => runExperiment('B', FIX, { fresh: true }))
  const after = verOf(rep)
  assert(after > before, `改参数后 configVersion 应递增：${before} → ${after}`)
})

/* ═══════════════════════ D. §11 三键真实读者（差分） ═══════════════════════ */

console.log('\n— D. evaluation.common / experiment_a / experiment_b 必须有真实读者 —')

// §11 同时登记了 `evaluation.common.exclude_deleted` 与 `evaluation.experiment_a.excludeDeleted`
// （同一语义两个来源，属文档级重复）。判据不去裁定"谁覆盖谁"——那不在文档里——
// 只要求实验 A 自己声明的那一对开关有真实读者；`common` 的读者由 D16–D20 证明。
await check('D1 experiment_a.excludeDeleted true→false：已删除证据必须能进 Top-5（差分）', async () => {
  const rep = await withParam('evaluation.experiment_a', { excludeDeleted: false },
    () => runExperiment('A', FIX, { fresh: true }))
  await expectIn(rep, 'Q4', 'M5', 'A(excludeDeleted=false)')
})

await check('D2 复位后已删除证据重新被排除（反向对照）', async () => {
  const rep = await runExperiment('A', FIX, { fresh: true })
  await expectOut(rep, 'Q4', 'M5', 'A(复位)')
})

await check('D3 experiment_a.enforcePermissions true→false：他人的记忆必须能进 Top-5（差分）', async () => {
  const rep = await withParam('evaluation.experiment_a', { enforcePermissions: false },
    () => runExperiment('A', FIX, { fresh: true }))
  await expectIn(rep, 'Q5', 'M6', 'A(enforcePermissions=false)')
})

await check('D4 复位后权限过滤恢复（反向对照）', async () => {
  const rep = await runExperiment('A', FIX, { fresh: true })
  await expectOut(rep, 'Q5', 'M6', 'A(复位)')
})

await check('D5 experiment_a.topK 5→3：第 4 名的金标必须掉出去（差分）', async () => {
  const rep = await withParam('evaluation.experiment_a', { topK: 3 },
    () => runExperiment('A', FIX, { fresh: true }))
  await expectOut(rep, 'Q11', 'M10', 'A(topK=3)')
})

await check('D6 topK 复位后第 4 名重新命中（反向对照）', async () => {
  const rep = await runExperiment('A', FIX, { fresh: true })
  await expectIn(rep, 'Q11', 'M10', 'A(复位)')
})

await check('D7 experiment_a.include_archived_evidence true→false：归档证据消失（差分）', async () => {
  const rep = await withParam('evaluation.experiment_a', { include_archived_evidence: false },
    () => runExperiment('A', FIX, { fresh: true }))
  await expectOut(rep, 'Q2', 'M3', 'A(include_archived=false)')
})

await check('D8 复位后归档证据回到 A 的 Top-5（反向对照）', async () => {
  const rep = await runExperiment('A', FIX, { fresh: true })
  await expectIn(rep, 'Q2', 'M3', 'A(复位)')
})

await check('D9 experiment_a.lifecycle_filter false→true：沉睡证据消失（差分）', async () => {
  const rep = await withParam('evaluation.experiment_a', { lifecycle_filter: true },
    () => runExperiment('A', FIX, { fresh: true }))
  await expectOut(rep, 'Q3', 'M4', 'A(lifecycle_filter=true)')
})

await check('D10 复位后沉睡证据回到 A 的 Top-5（反向对照）', async () => {
  const rep = await runExperiment('A', FIX, { fresh: true })
  await expectIn(rep, 'Q3', 'M4', 'A(复位)')
})

await check('D11 experiment_b.replay_strength true→false：低强度证据必须复活（差分）', async () => {
  const rep = await withParam('evaluation.experiment_b', { replay_strength: false },
    () => runExperiment('B', FIX, { fresh: true }))
  await expectIn(rep, 'Q9', 'M9', 'B(replay_strength=false)')
})

await check('D12 experiment_b.include_retention_term true→false：低强度证据也必须复活（差分）', async () => {
  const rep = await withParam('evaluation.experiment_b', { include_retention_term: false },
    () => runExperiment('B', FIX, { fresh: true }))
  await expectIn(rep, 'Q9', 'M9', 'B(include_retention_term=false)')
})

await check('D13 experiment_b.lifecycle_filter true→false：沉睡证据必须复活（差分）', async () => {
  const rep = await withParam('evaluation.experiment_b', { lifecycle_filter: false },
    () => runExperiment('B', FIX, { fresh: true }))
  await expectIn(rep, 'Q3', 'M4', 'B(lifecycle_filter=false)')
})

await check('D14 复位后 B 重新过滤沉睡证据（反向对照）', async () => {
  const rep = await runExperiment('B', FIX, { fresh: true })
  await expectOut(rep, 'Q3', 'M4', 'B(复位)')
})

await check('D15 每个参数键至少有 2 个字段有真实读者（聚合，防只接一个装样子）', () => {
  // 上面每条差分对应一个字段；这里是"每个键 2 个字段"的账本，故意写成表以便报违规者
  const ledger = {
    'evaluation.common': ['replay_lifecycle_events', 'simulate_lifecycle_transitions', 'update_access_on_recall'],
    'evaluation.experiment_a': ['topK', 'include_archived_evidence', 'lifecycle_filter', 'excludeDeleted', 'enforcePermissions'],
    'evaluation.experiment_b': ['replay_strength', 'include_retention_term', 'lifecycle_filter'],
  }
  const bad = Object.entries(ledger).filter(([, fields]) => fields.length < 2).map(([k]) => k)
  assertEq(bad.join(','), '', `这些键的差分字段不足 2 个：${bad.join(',')}`)
  for (const key of Object.keys(ledger)) {
    assert(P && typeof P.getParam === 'function', 'core/params.js 不可用')
    const v = P.getParam(key)
    assert(v && typeof v === 'object', `${key} 未在 params 登记`)
    const missing = ledger[key].filter((f) => !(f in v))
    assertEq(missing.join(','), '', `${key} 缺少 §11 登记的字段：${missing.join(',')}`)
  }
})

await check('D16 common.simulate_lifecycle_transitions false→true：算法模拟必须与生产回放可区分（§5.8.6）', async () => {
  const base = await runExperiment('B', FIX, { fresh: true })
  const sim = await withParam('evaluation.common', { simulate_lifecycle_transitions: true },
    () => runExperiment('B', FIX, { fresh: true }))
  assert(canon(sim.perQuestion.map((q) => idsOf(q.top))) !== canon(base.perQuestion.map((q) => idsOf(q.top))),
    '打开算法模拟后结果一字不变 → 该参数没有读者，或用真实墙钟/当前状态冒充回放')
  // 不是"随便变了"，而是"该变量对应的题变了"：Q12 的历史状态=active，模拟重算=archived
  await expectOut(sim, 'Q12', 'M13', 'B(simulate=true)')
})

await check('D17 common.simulate_lifecycle_transitions=true 时报告必须标出"不是生产回放"（不得混用）', async () => {
  const sim = await withParam('evaluation.common', { simulate_lifecycle_transitions: true },
    () => runExperiment('B', FIX, { fresh: true }))
  const base = await runExperiment('B', FIX, { fresh: true })
  const label = (rep) => normName([rep.experiment, rep.raw?.variant, rep.raw?.simulation, rep.raw?.label].filter((x) => x !== undefined).join('|'))
  assert(label(sim) !== label(base), 'A/B 结果与算法模拟结果必须可区分（§5.8.6：两者结果不得混用）')
})

await check('D18 common.replay_lifecycle_events true→false 必须有可观测后果（不是死参数）', async () => {
  const base = await runExperiment('B', FIX, { fresh: true })
  let differed = false
  try {
    const off = await withParam('evaluation.common', { replay_lifecycle_events: false },
      () => runExperiment('B', FIX, { fresh: true }))
    differed = canon(off.perQuestion.map((q) => idsOf(q.top))) !== canon(base.perQuestion.map((q) => idsOf(q.top)))
      || readCoverage(off).unreplayableCount !== readCoverage(base).unreplayableCount
      || normName(off.experiment) !== normName(base.experiment)
  } catch {
    differed = true // 直接拒绝执行也算"有读者"（§5.8.6 说没有事件史就没有 B）
  }
  assert(differed, '关掉事件重放后输出与 B 基线一字不变 → 该参数是死参数，"状态可重建"是假的')
})

await check('D19 common.update_access_on_recall=false 时不得改写访问字段（§5.8.2 第 6 条）', async () => {
  const fixture = buildFixture({})
  await runExperiment('B', fixture, { fresh: true })
  const touched = fixture.corpus.filter((r) => r.last_access_at !== null || r.last_recalled_at !== null)
    .map((r) => r.id)
  assertEq(touched.join(','), '', `回放期间改了访问时间：${touched.join(',')}`)
})

await check('D20 common.update_access_on_recall 必须是真实读者（差分，不是死参数）', async () => {
  // 默认 false 时语料只读；切成 true 后必须出现可观测差异（语料被写 或 报告记录了访问更新）
  const fixture = buildFixture({})
  const base = await runExperiment('B', fixture, { fresh: true })
  const baseJson = canon(base.perQuestion.map((q) => idsOf(q.top)))
  let differed = false
  try {
    const on = await withParam('evaluation.common', { update_access_on_recall: true },
      () => runExperiment('B', fixture, { fresh: true }))
    const corpusTouched = fixture.corpus.some((r) => r.last_access_at !== null || r.last_recalled_at !== null)
    const topChanged = canon(on.perQuestion.map((q) => idsOf(q.top))) !== baseJson
    const flag = /access/i.test(canon(on.raw))
    differed = corpusTouched || topChanged || flag
  } catch {
    differed = true
  }
  assert(differed, '把 update_access_on_recall 打开后毫无变化 → 该参数没有读者（§11 允许它存在于纸面，运行时必须真读）')
})

await check('D21 参数形状守卫没被绕过：给 §11 未登记的字段必须被拒', () => {
  assert(P && typeof P.setParam === 'function', 'core/params.js 不可用')
  let threw = false
  try {
    P.setParam('evaluation.experiment_a', { ...P.getParam('evaluation.experiment_a'), notRegistered: 1 })
  } catch { threw = true }
  assert(threw, 'setParam 接受了未登记字段 → 评测参数可被影子开关污染（§11 参数集中管理）')
})

/* ═══════════════════════ Q. §12.2.1 损失归因 ═══════════════════════ */

console.log('\n— Q. lifecycle-filter-loss 只许由生命周期造成（L0/L1 只差一个开关） —')

await check('Q1 L0（lifecycle_filter 关）必须允许沉睡/归档参与自动召回', async () => {
  assert(R.L0, '缺少 L0 报告（§12.2.1 独立对照实验）')
  await expectIn(R.L0, 'Q3', 'M4', 'L0')
})

await check('Q2 L1（lifecycle_filter 开）必须把沉睡挡在外面', async () => {
  assert(R.L1, '缺少 L1 报告')
  await expectOut(R.L1, 'Q3', 'M4', 'L1')
})

await check('Q3 被生命周期吃掉的每一对，其记忆在 T 时刻必须确实是 dormant/archived', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const mine = oracleLoss(l0, l1, K)
  const byId = Object.fromEntries(FIX.corpus.map((r) => [r.id, r]))
  const bad = mine.lostPairs.filter((p) => !['dormant', 'archived'].includes(byId[p.memoryId]?.status))
  assertEq(bad.map((p) => `${p.questionId}→${p.memoryId}`).join(','), '',
    `这些证据对是被别的因素吃掉的（不是生命周期）：${bad.map((p) => `${p.questionId}→${p.memoryId}`).join(',')}`)
})

await check('Q4 已知会被吃掉的证据对必须出现在损失里（(Q3,M4) 至少一条）', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const mine = oracleLoss(l0, l1, K)
  const has = mine.lostPairs.some((p) => p.questionId === 'Q3' && p.memoryId === 'M4')
  assert(has, `损失里没有 (Q3,M4)，实际损失对：${mine.lostPairs.map((p) => `${p.questionId}→${p.memoryId}`).join(',') || '空'}`)
})

await check('Q5 反向：active 但强度不足的证据不得算进生命周期损失（(Q8,M2) 不许出现在损失里）', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const mine = oracleLoss(l0, l1, K)
  assert(!mine.lostPairs.some((p) => p.memoryId === 'M2'),
    'M2 是 active 但强度不足 —— 它掉出去属于强度维度，进了 lifecycle 损失就是归因错误')
})

await check('Q6 生命周期损失 > 0，且 L0≠L1（对照实验真的跑了）', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const mine = oracleLoss(l0, l1, K)
  assert(mine.pairLevel.denominator > 0, 'L0 一对都没命中 → 分母 0，夹具失效')
  assert(mine.pairLevel.value > 0, `该夹具下生命周期损失应为正，实际 ${mine.pairLevel.value}`)
  assert(mine.pairLevel.value <= 1, `损失不得 >1，实际 ${mine.pairLevel.value}`)
})

await check('Q7 L0 与 L1 的"过滤前候选数"必须相同（只改一个开关，不许顺带换语料）', () => {
  assert(R.L0 && R.L1, '缺少 L0/L1 报告')
  const before = (rep) => rep.perQuestion.map((q) => `${q.id}:${q.before}`).join(',')
  assertEq(before(R.L1), before(R.L0), 'L0/L1 的过滤前候选数不同 → 两组不是同一语料同一查询（§12.2.1）')
})

await check('Q8 lifecycle-filter-loss ≠ (A − B)（A−B 是混合物，§12.2.1 明令不得这样算）', () => {
  assert(R.A && R.B && R.L0 && R.L1, '缺少 A/B/L0/L1 报告')
  const l0 = R.L0.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const l1 = R.L1.perQuestion.map((q) => ({ id: q.id, gold: q.gold, top: q.top }))
  const loss = oracleLoss(l0, l1, K).pairLevel.value
  const diff = R.A.value - R.B.value
  assert(diff > 0.05, `A−B 应显著为正（强度+生命周期+归档都在起作用），实际 ${diff}`)
  assert(Math.abs(diff - loss) > 0.01,
    `loss(${loss.toFixed(4)}) 与 A−B(${diff.toFixed(4)}) 数值相近 → 有把 A−B 当 loss 的风险；夹具必须能把两者分开`)
})

/* ═══════════════════════ X. 无副作用 / 确定性 ═══════════════════════ */

console.log('\n— X. 不依赖墙钟、不改输入、可重跑 —')

await check('X1 同一夹具连跑两次结果完全一致（不依赖 Date.now / 随机）', async () => {
  const a1 = await runExperiment('A', FIX, { fresh: true })
  const a2 = await runExperiment('A', FIX, { fresh: true })
  assertEq(canon(a1.perQuestion.map((q) => ({ id: q.id, top: idsOf(q.top), gold: idsOf(q.gold) }))),
    canon(a2.perQuestion.map((q) => ({ id: q.id, top: idsOf(q.top), gold: idsOf(q.gold) }))),
    '两次运行结果不同')
  assertEq(a1.value, a2.value, '两次运行 value 不同')
})

await check('X2 管线不改写语料（夹具深比较）', async () => {
  const fixture = buildFixture({})
  const before = canon(fixture.corpus)
  await runExperiment('B', fixture, { fresh: true })
  assertEq(canon(fixture.corpus), before, '语料被运行改写（回放必须是只读的）')
})

await check('X3 题目时刻来自数据（T），不是运行时刻：把 T 挪到 1999 年也必须照 T 算', async () => {
  const fx = buildFixture({})
  const oldT = '1999-03-01T00:00:00.000Z'
  // 同一批记忆整体前移，M7 仍严格晚于题目 T —— 若实现用墙钟，M7 会被当成"早已存在"而进入 Top-5
  const shift = Date.parse(T) - Date.parse(oldT)
  const corpus = fx.corpus.map((r) => {
    const next = { ...r }
    for (const k of ['created_at', 'occurred_at', 'dormant_since', 'createdAt', 'occurredAt', 'dormantSince']) {
      if (typeof next[k] === 'string') next[k] = new Date(Date.parse(next[k]) - shift).toISOString()
    }
    return next
  })
  const questions = fx.questions.map((q) => ({ ...q, now: oldT }))
  const rep = await runExperiment('B', { corpus, questions, tag: 'oldT' }, { fresh: true })
  await expectOut(rep, 'Q6', 'M7', 'B(T=1999)')
  // 且活跃证据仍能命中（证明不是"什么都没返回"）
  await expectIn(rep, 'Q1', 'M1', 'B(T=1999)')
})

await check('X4 A 与 B 的报告都不得把"运行时刻"当作题目时刻（报告里若带 now 必须等于题目 T）', () => {
  for (const [tag, rep] of [['A', R.A], ['B', R.B]]) {
    assert(rep, `缺少 ${tag} 报告`)
    const nowish = pick(rep.raw, ['now', 'questionTime', 'asOf', 'at'])
    if (nowish !== undefined && typeof nowish === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(nowish)) {
      assertEq(nowish, T, `${tag} 报告的 now`)
    }
  }
})

/* ═══════════════════════ 汇总 ═══════════════════════ */

const total = passCount + failCount
console.log('')
if (failCount) {
  console.log(`失败清单（${failCount}/${total}）：`)
  for (const f of failures) console.log(`  ✗ ${f.name}  →  ${f.message}`)
}
console.log(`结果：${passCount} 通过 / ${failCount} 失败`)
process.exit(failCount ? 1 : 0)
