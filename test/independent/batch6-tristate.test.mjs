#!/usr/bin/env node
/**
 * 三态判定（人类裁决 A-1 / A-2 / X-02）**独立判据**（A 级）
 *
 * 依据（唯一权威）：`docs/三态判定-接口与迁移方案-v1.md`
 *   §一 输出语义三态（valid / irrelevant / uncertain，含"uncertain 不计入"）
 *   §二 uncertain 的 7 个原因码（必须说明"为什么不能可靠二值判断"）
 *   §三 四层职责 + **决策顺序**（可用性 → 方向 → 作用域 → 相似度区间 → 兜底）
 *   §四 三个**实验参数**（不批准具体数值）
 *   §五 迁移方案（旧二态 → 三态，legacy_binary，不得伪装成三态输出）
 *   §六 能力边界（方向=规则层、作用域依赖 contextCategory、相似度=词面 bigram）
 *   §七 配套判据 = **10 条要求清单**（本文件的覆盖目标；3S-0a 逐字核对条目数）
 *
 * 本文件的性质：
 *   · 只判不实现；不改 core/**；期望值全部来自"文档 + 人类 10 条要求"，
 *     不来自对实现的观察（实现当前行为只在反例对照里当**差分对象**用）。
 *   · 每条都能失败（无 skip 分支、无恒真断言）：夹具比例先自标定（3S-0e），
 *     再断言状态/原因码；凡"该红"的地方配一条对照（改一个变量 → 结果必须变）。
 *   · lo/hi **不锁具体数值**（§四：未批准数值）：用"注入 lo/hi 验区间语义 +
 *     默认决策 ≡ 显式传导出常量"的差分来锁，避免把实验占位值写成设计规定。
 *
 * 断言 id：`3S-<要求序号><字母>`。3S-0x = 判据自检/文档锚，3S-M = 覆盖表。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..')
const CORE = path.join(REPO, 'core')
const SCHEMA = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
const DOC_PATH = path.join(REPO, 'docs', '三态判定-接口与迁移方案-v1.md')
const imp = (f) => import(pathToFileURL(path.join(CORE, f)).href)

const C = await imp('claims.js')
const APIMOD = await imp('api.js')

// ════════════════════════════════════════════════════════════════════
// 0. 断言骨架（自带计数；失败 exit 1）
// ════════════════════════════════════════════════════════════════════
const CAT = {
  SELF: '判据自检（文档锚/夹具标定）',
  MISSING: '实现缺失',
  MISMATCH: '实现不符',
  GAP: '要求清单未实现（§七 有要求，实现无对应分支）',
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
    return s.length > 200 ? `${s.slice(0, 200)}…` : s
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
  if (cond) {
    CNT.pass += 1
    bucket.pass += 1
  } else {
    CNT.fail += 1
    bucket.fail += 1
    FAILS.push({ cat, id, name, detail })
    console.log(`✗ [${cat}] ${id} ${name}${detail ? `  ← ${detail}` : ''}`)
  }
}
/** 断言的具体内容放在 name 里；id 是稳定引用（覆盖表用它） */
const eq = (cat, id, name, actual, expected) =>
  check(cat, id, name, same(actual, expected), `实际=${show(actual)} 期望=${show(expected)}`)

// ════════════════════════════════════════════════════════════════════
// 1. 文档锚（期望值来源；缺文档/条目数变化 → 判据自检红，不静默换锚）
// ════════════════════════════════════════════════════════════════════
const DOC = fs.existsSync(DOC_PATH) ? fs.readFileSync(DOC_PATH, 'utf8') : ''
function section(text, start, end) {
  const i = text.indexOf(start)
  if (i < 0) return ''
  const j = end ? text.indexOf(end, i + start.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}
/** §一 三态表（到"关键区分"为止，排除后面的映射表） */
function parseDocStates(text) {
  const sec = section(text, '## 一、输出语义', '**关键区分')
  return [...sec.matchAll(/^\|\s*`([a-z]+)`\s*\|/gm)].map((m) => m[1])
}
/** §二 原因码表 */
function parseDocReasons(text) {
  const sec = section(text, '## 二、', '## 三、')
  return [...sec.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[1])
}
/** §四 三个实验参数（文档写的是数值，但只作为"默认≡导出常量"的锚，不升为设计规定） */
function parseDocParams(text) {
  const sec = section(text, '## 四、实验参数', '## 五、')
  const num = (k) => {
    const m = new RegExp(`${k}\\s*=\\s*([0-9.]+)`).exec(sec)
    return m ? Number(m[1]) : null
  }
  return {
    lo: num('RELEVANCE_LOWER_BOUND_EXPERIMENTAL'),
    hi: num('RELEVANCE_UPPER_BOUND_EXPERIMENTAL'),
    minRatio: num('RELEVANCE_MIN_RATIO_EXPERIMENTAL'),
  }
}
/** §七 要求清单（10 条） */
function parseDocRequirements(text) {
  const sec = section(text, '## 七、配套判据', '## 八、')
  return [...sec.matchAll(/^(\d+)\.\s+(.+)$/gm)].map((m) => ({ no: Number(m[1]), text: m[2].trim() }))
}

const DOC_STATES = parseDocStates(DOC)
const DOC_REASONS = parseDocReasons(DOC)
const DOC_PARAMS = parseDocParams(DOC)
const DOC_REQS = parseDocRequirements(DOC)

check(CAT.SELF, '3S-0a',
  `文档 §七 要求清单恰好 10 条（本判据的覆盖目标；实际 ${DOC_REQS.length} 条）——条数变了必须重新核对覆盖表`,
  DOC_REQS.length === 10 && DOC_REQS.every((r, i) => r.no === i + 1),
  `解析到 ${show(DOC_REQS.map((r) => r.no))}`)

// ── 实现侧契约（三态名 / 原因码 / 三个实验常量）──
const ST = C.REF_STATUS ?? {}
const UR = C.UNCERTAIN_REASON ?? {}
const LO = Number(C.RELEVANCE_LOWER_BOUND_EXPERIMENTAL)
const HI = Number(C.RELEVANCE_UPPER_BOUND_EXPERIMENTAL)
const MINR = Number(C.RELEVANCE_MIN_RATIO_EXPERIMENTAL)

check(CAT.SELF, '3S-0b',
  '文档 §一 的三态名与 REF_STATUS 三值逐字一致（valid / irrelevant / uncertain），且 BOUNDARY 只是历史别名 ≠ uncertain',
  DOC_STATES.length === 3
  && same(DOC_STATES, [ST.VALID, ST.IRRELEVANT, ST.UNCERTAIN])
  && ST.BOUNDARY === 'boundary' && ST.BOUNDARY !== ST.UNCERTAIN,
  `文档=${show(DOC_STATES)} 实现=${show({ V: ST.VALID, I: ST.IRRELEVANT, U: ST.UNCERTAIN, B: ST.BOUNDARY })}`)

check(CAT.SELF, '3S-0c',
  '文档 §二 的 7 个原因码与 UNCERTAIN_REASON 的值集**双向相等**（少一个=实现缺码，多一个=文档外私设）',
  DOC_REASONS.length === 7
  && same([...DOC_REASONS].sort(), [...new Set(Object.values(UR))].sort()),
  `文档=${show(DOC_REASONS)} 实现=${show(Object.values(UR))}`)

check(CAT.SELF, '3S-0d',
  '三个实验参数：文档写的 0.35 / 0.6 / 0.5 与导出常量相等，且 lo < hi（§四：未批准数值，只锁"默认≡导出"这一锚）',
  DOC_PARAMS.lo !== null && DOC_PARAMS.hi !== null && DOC_PARAMS.minRatio !== null
  && Number(DOC_PARAMS.lo) === LO && Number(DOC_PARAMS.hi) === HI && Number(DOC_PARAMS.minRatio) === MINR
  && LO < HI,
  `文档=${show(DOC_PARAMS)} 导出={lo:${show(LO)}, hi:${show(HI)}, minRatio:${show(MINR)}}`)

// ════════════════════════════════════════════════════════════════════
// 2. 夹具
//    ⚠️ 相似度是 CJK bigram 覆盖率（§六.3：词面，不是语义）。
//    所以夹具用"claim 的 4 个 bigram 命中几个"来精确构造 ratio：
//      claim「我很有耐心」→ {我很, 很有, 有耐, 耐心}
//      证据「耐心」=1/4=0.25 ｜「有耐心」=2/4=0.5 ｜「很有耐心」=3/4=0.75 ｜「我很有耐心」=4/4=1
//    这些比例在 3S-0e 先自标定；标定不过（实现改了口径）→ 判据自检红，
//    避免"比例悄悄漂了但断言仍绿"（那会变成假判据）。
// ════════════════════════════════════════════════════════════════════
const T0 = '2026-01-01T00:00:00.000Z'
const T0MS = Date.parse(T0)
const DAY = 86400000
const HOUR = 3600000
const iso = (ms) => new Date(ms).toISOString()
const T_A = T0MS               // 首次
const T_B = T0MS + 8 * DAY     // 末次（跨 8 天，满足 §6.6 的"≥7 天"）

function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return db
}
function insertMemory(db, over = {}) {
  const row = {
    id: 'm1', memory_type: 'semantic', gist: 'x', detail: 'y',
    quote: 'q', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9,
    status: 'active', sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null, ...over,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
  return row.id
}
/** 夹具统一入口：claim + 证据文本 → 一条记忆 */
function seed(db, id, gist, detail = '', over = {}) {
  return insertMemory(db, { id, gist, detail, created_at: iso(T_A), updated_at: iso(T_A), ...over })
}
/** 包一层：实现抛错/返回 undefined 时不要炸掉整个文件，而是让断言红 */
function evalRef(db, claim, mid, opts) {
  try { return C.evaluateRef(db, claim, mid, opts) ?? { __err: 'undefined' } } catch (e) { return { __err: String(e?.message ?? e) } }
}
function refresh(db, claim, existing, incoming, opts) {
  try { return C.refreshRefs(db, claim, existing, incoming, opts) ?? { __err: 'undefined' } } catch (e) { return { __err: String(e?.message ?? e) } }
}
/** 决策的稳定指纹：状态/原因码（比对象全等更耐"多一个可选字段"的实现演进） */
const dec = (r) => (r && r.__err ? `ERR:${r.__err}` : `${r?.status}/${r?.reason ?? 'null'}`)
/**
 * 词面覆盖率单独取（不走决策出参）：方向类分支**早于**相似度返回，出参里 ratio=null。
 * 「词面高度相似」这个前置必须由相似度层自己证明，不能拿决策出参里的空值冒充。
 */
function relOf(claim, memText) {
  try { return Number(C.relevanceOf(claim, memText).ratio) } catch { return NaN }
}

// ── 夹具常量 ──
const CL = '我很有耐心'                 // 无方向词的 claim（方向检查不介入）
const DIR = '我陪她去公园散步看花'        // 带方向词「我陪她」的 claim
const DIR_NONE = '去公园散步看花'         // 同一句话去掉方向词（对照用）
const MEM_R25 = '耐心'
const MEM_R50 = '有耐心'
const MEM_R75 = '很有耐心'
const MEM_R100 = '我很有耐心'
const MEM_R0 = '今天喝了咖啡'
const MEM_DIR_CONFLICT = '她陪我去公园散步看花'   // 主体/客体互换 → 明确相反
const MEM_DIR_MISSING = '去公园散步看花'          // 证据里读不出方向
const MEM_DIR_SAME = '我陪她去公园散步看花'
const MEM_DIR_OTHER = '他陪她去公园散步看花'      // 主体不同（我 vs 他）、客体相同 → 方向关系无法可靠判断（verdict=unknown）
const CLAIM_HOME = '我住在杭州'
const MEM_CONTRADICT = '我住在杭州'
const DETAIL_CONTRADICT = '但我以前说过我不住在杭州，我住在北京'

// ════════════════════════════════════════════════════════════════════
// 3. 3S-0e/0f：夹具标定 + id 纪律
// ════════════════════════════════════════════════════════════════════
{
  const rel = (t) => { try { return Number(C.relevanceOf(CL, t).ratio) } catch (e) { return NaN } }
  const rows = [
    [MEM_R0, 0], [MEM_R25, 0.25], [MEM_R50, 0.5], [MEM_R75, 0.75], [MEM_R100, 1],
  ]
  const bad = rows.filter(([t, want]) => !same(rel(t), want)).map(([t, want]) => `${t}: 实际 ${show(rel(t))} 期望 ${want}`)
  check(CAT.SELF, '3S-0e',
    '夹具标定：claim「我很有耐心」对 5 条证据的 bigram 覆盖率恰好是 0 / 0.25 / 0.5 / 0.75 / 1（比例口径漂了就必须重做夹具）',
    bad.length === 0, bad.join(' ｜ '))

  // 方向型夹具的比例也必须"高"（> hi），否则"高相似度掩盖方向矛盾"这条根本没有被考到
  const relD = (t) => { try { return Number(C.relevanceOf(DIR, t).ratio) } catch (e) { return NaN } }
  check(CAT.SELF, '3S-0f',
    `方向型夹具的高相似度前置：conflict/mixed/same 三条证据对 claim「${DIR}」的覆盖率都必须 > hi(${show(HI)})，missing 证据也 > hi`,
    [MEM_DIR_CONFLICT, MEM_DIR_SAME, MEM_DIR_MISSING].every((t) => relD(t) > HI),
    show({ conflict: relD(MEM_DIR_CONFLICT), same: relD(MEM_DIR_SAME), missing: relD(MEM_DIR_MISSING), hi: HI }))
}

// ════════════════════════════════════════════════════════════════════
// 4. 要求 1：低于 lo / 区间内 / 高于 hi —— 三支各自的状态与原因码
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'r0', MEM_R0, '还买了猫粮')
  seed(db, 'r25', MEM_R25)
  seed(db, 'r50', MEM_R50)
  seed(db, 'r75', MEM_R75)
  seed(db, 'r100', MEM_R100)
  const d0 = evalRef(db, CL, 'r0')
  const d25 = evalRef(db, CL, 'r25')
  const d50 = evalRef(db, CL, 'r50')
  const d75 = evalRef(db, CL, 'r75')
  const d100 = evalRef(db, CL, 'r100')

  eq(CAT.MISMATCH, '3S-1a',
    `r < lo(${show(LO)})：r=0.25 → status=irrelevant 且 reason 为"关联性不通过"（不是 uncertain、不是 valid）`,
    dec(d25), `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE`)
  eq(CAT.MISMATCH, '3S-1b',
    `lo ≤ r ≤ hi：r=0.5 → status=uncertain 且 reason=insufficient_evidence（§二 最后一行：区间内）`,
    dec(d50), `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`)
  eq(CAT.MISMATCH, '3S-1c',
    `r > hi(${show(HI)})：r=0.75 → status=valid 且 reason=null（有支持关系就不该再挂原因码）`,
    dec(d75), `${ST.VALID}/null`)
  eq(CAT.MISMATCH, '3S-1d',
    '上端不封顶：r=1 → valid（否则"完全命中"反而被判不确定 = 荒谬）',
    dec(d100), `${ST.VALID}/null`)
  eq(CAT.MISMATCH, '3S-1e',
    'r=0（零命中）→ irrelevant（低于下界的第一支，与"部分命中但不足"必须分开）',
    dec(d0), `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE`)
  check(CAT.MISMATCH, '3S-1f',
    `0.5 恰是历史关联性阈值 RELEVANCE_MIN_RATIO_EXPERIMENTAL=${show(MINR)}：r=0.5 必须 **uncertain 而不是 valid**（"关联性通过"≠"证据充分"；§四：0.5 不得当作 lo 或 hi，更不得当三态的 valid 门槛）`,
    d50?.status !== ST.VALID && d50?.status === ST.UNCERTAIN,
    `实际=${show(dec(d50))}`)
  check(CAT.MISMATCH, '3S-1g',
    '三支的 ratio 字段如实回填（0.25 / 0.5 / 0.75）——状态对但比例编造同样是错',
    same([d25?.ratio, d50?.ratio, d75?.ratio].map(Number), [0.25, 0.5, 0.75]),
    `实际=${show([d25?.ratio, d50?.ratio, d75?.ratio])}`)
}

// ════════════════════════════════════════════════════════════════════
// 5. 要求 2：lo / hi 边界值（含等号）的归属
//    §三 第 4 步原文：`r < lo → irrelevant`；`lo ≤ r ≤ hi → uncertain`；`r > hi → valid`
//    → 等号在 **uncertain** 这一侧（左端归 uncertain，右端也归 uncertain）。
//    lo/hi 是实验参数（未批准数值），因此**注入**能精确命中的值来验语义，
//    再用 3S-2h 的差分锁"默认 ≡ 导出常量"，不锁数字本身。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'b25', MEM_R25)
  seed(db, 'b50', MEM_R50)
  seed(db, 'b75', MEM_R75)
  const at = (id, opts) => dec(evalRef(db, CL, id, opts))

  eq(CAT.MISMATCH, '3S-2a',
    '左端等号：lo=0.25 且 r=0.25 → uncertain（`lo ≤ r` 含等号；判成 irrelevant 就是把闭区间写成开区间）',
    at('b25', { lo: 0.25, hi: 0.5 }), `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`)
  eq(CAT.MISMATCH, '3S-2b',
    '右端等号：hi=0.5 且 r=0.5 → uncertain（`r ≤ hi` 含等号；判成 valid 就是右端开区间）',
    at('b50', { lo: 0.25, hi: 0.5 }), `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`)
  eq(CAT.MISMATCH, '3S-2c',
    '左端严格：lo=0.2501 且 r=0.25 → irrelevant（差 0.0001 也必须掉到"低于下界"，证明是严格小于）',
    at('b25', { lo: 0.2501, hi: 0.5 }), `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE`)
  eq(CAT.MISMATCH, '3S-2d',
    '右端严格：hi=0.4999 且 r=0.5 → valid（差 0.0001 也必须升到"高于上界"，证明是严格大于）',
    at('b50', { lo: 0.25, hi: 0.4999 }), `${ST.VALID}/null`)
  check(CAT.MISMATCH, '3S-2e',
    '闭区间三值齐验：同一组 lo=0.25 / hi=0.5 下，r=0.25→uncertain、r=0.5→uncertain、r=0.75→valid（三支同时成立才算区间语义对）',
    same([at('b25', { lo: 0.25, hi: 0.5 }), at('b50', { lo: 0.25, hi: 0.5 }), at('b75', { lo: 0.25, hi: 0.5 })],
      [`${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`, `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`, `${ST.VALID}/null`]),
    show([at('b25', { lo: 0.25, hi: 0.5 }), at('b50', { lo: 0.25, hi: 0.5 }), at('b75', { lo: 0.25, hi: 0.5 })]))
  check(CAT.MISMATCH, '3S-2f',
    '默认下界真的来自导出常量：r=0.25 默认 → irrelevant，而显式传 lo=0.25 → uncertain（默认 lo 必须 > 0.25 且等于导出值）',
    at('b25') === `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE` && at('b25', { lo: 0.25 }) === `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`,
    `默认=${show(at('b25'))} 显式lo=0.25=${show(at('b25', { lo: 0.25 }))}`)
  check(CAT.MISMATCH, '3S-2g',
    '默认上界真的来自导出常量：r=0.75 默认 → valid，而显式传 hi=0.75 → uncertain（默认 hi 必须 < 0.75 且等于导出值）',
    at('b75') === `${ST.VALID}/null` && at('b75', { hi: 0.75 }) === `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`,
    `默认=${show(at('b75'))} 显式hi=0.75=${show(at('b75', { hi: 0.75 }))}`)
  check(CAT.MISMATCH, '3S-2h',
    '差分：不传 lo/hi 的决策 ≡ 显式传 {lo:LO, hi:HI} 的决策（三个比例逐一相等；把默认值改掉必须红）',
    same(
      ['b25', 'b50', 'b75'].map((id) => at(id)),
      ['b25', 'b50', 'b75'].map((id) => at(id, { lo: LO, hi: HI })),
    ),
    `默认=${show(['b25', 'b50', 'b75'].map((id) => at(id)))} 显式=${show(['b25', 'b50', 'b75'].map((id) => at(id, { lo: LO, hi: HI })))}`)
}

// ════════════════════════════════════════════════════════════════════
// 6. 要求 3：方向明确相反 + 词面高度相似（**不得** valid）
//    ⚠️ 状态口径以**人类裁决 E-8**（2026-11-10 22:5x，原文）为准：
//      「方向明确相反且不存在其他支持关系时，**通常应输出 `irrelevant` + `direction_conflict`**；
//        如果方向关系本身无法可靠判断，则输出 `uncertain` + `direction_missing`。」
//    本条的**强度**（人类点名的反例，X-01）是：词面相似度再高也不得判 `valid`。
//    文档 `三态判定-接口与迁移方案-v1.md` §三/§七.3 仍写 `uncertain/direction_conflict`（**未回写 E-8**），
//    该漂移登记在文末「无法判定的点」第 1 条；判据跟裁决走，不跟过时文档走。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'conflict', MEM_DIR_CONFLICT)
  seed(db, 'same', MEM_DIR_SAME)
  seed(db, 'miss3', MEM_DIR_MISSING)
  const dc = evalRef(db, DIR, 'conflict')
  const ds = evalRef(db, DIR, 'same')
  const dm = evalRef(db, DIR, 'miss3')
  const r = relOf(DIR, MEM_DIR_CONFLICT)

  check(CAT.MISMATCH, '3S-3a',
    `前置：冲突证据的词面覆盖率确实高于 hi（实测 ${show(r)} > ${show(HI)}）——不满足就说明考的其实不是"高相似度被方向否决"`,
    Number.isFinite(r) && r > HI, `ratio=${show(r)} hi=${show(HI)}`)
  check(CAT.MISMATCH, '3S-3b',
    '方向明确相反 + 无其他支持关系 + 高相似 → status = irrelevant（E-8 口径）**且不得 valid**（r > hi 不得压过方向，这是 X-01 的强度）',
    dc?.status === ST.IRRELEVANT && dc?.status !== ST.VALID, `实际=${show(dec(dc))}`)
  eq(CAT.MISMATCH, '3S-3c',
    '方向明确相反 → reason 必须是 direction_conflict（不得只给一个笼统 irrelevant 或裸 IRRELEVANT_EVIDENCE）',
    dc?.reason, UR.DIRECTION_CONFLICT)
  eq(CAT.MISMATCH, '3S-3d',
    '方向裁决可追溯：direction 字段 = conflict（审计要能看出"为什么"）',
    dc?.direction, 'conflict')
  check(CAT.MISMATCH, '3S-3e',
    '对照：同一句话、只把主体/客体换回同向 → valid（证明拦下它的是方向，不是相似度；否则 3S-3b 可能只是"永远不 valid"的空洞绿）',
    ds?.status === ST.VALID && ds?.reason === null, `实际=${show(dec(ds))}`)
  check(CAT.MISMATCH, '3S-3f',
    'E-8 的两支必须分流：同一 claim、证据方向**读不出**（不是"明确相反"）→ uncertain/direction_missing，**不得**也判 irrelevant（否则两种方向问题被塞进同一个桶，E-8 的区分就失效了）',
    dm?.status === ST.UNCERTAIN && dm?.reason === UR.DIRECTION_MISSING,
    `实际=${show(dec(dm))}（对照 3b 的 ${show(dec(dc))}）`)
}

// ════════════════════════════════════════════════════════════════════
// 7. 要求 4：方向缺失但词面高度相似 → uncertain/direction_missing（**不得** valid）
//    §六.1：方向识别是规则层，识别不到按"缺失"处理（保守，不猜）。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'miss', MEM_DIR_MISSING)
  seed(db, 'miss_nodir', MEM_DIR_MISSING)
  const dm = evalRef(db, DIR, 'miss')
  const r = Math.max(Number(dm?.ratio ?? NaN), relOf(DIR, MEM_DIR_MISSING))
  // 对照：**同一证据**、只把主张的方向词去掉 → 方向层不介入，应判 valid
  const dCtrl = evalRef(db, DIR_NONE, 'miss_nodir')

  check(CAT.MISMATCH, '3S-4a',
    `前置：缺失方向证据的词面覆盖率高于 hi（实测 ${show(r)} > ${show(HI)}）`,
    Number.isFinite(r) && r > HI, `ratio=${show(dm?.ratio)} hi=${show(HI)}`)
  check(CAT.MISMATCH, '3S-4b',
    '主张带方向词、证据读不出方向 + 高相似 → status 必须是 uncertain（**不得** valid）',
    dm?.status === ST.UNCERTAIN, `实际=${show(dec(dm))}`)
  eq(CAT.MISMATCH, '3S-4c',
    '方向缺失 → reason 必须是 direction_missing（与 direction_conflict 分开，两者处理方式不同）',
    dm?.reason, UR.DIRECTION_MISSING)
  eq(CAT.MISMATCH, '3S-4d',
    '方向裁决可追溯：direction 字段 = missing',
    dm?.direction, 'missing')
  check(CAT.MISMATCH, '3S-4e',
    '对照：**同一证据文本**、只把主张的方向词去掉（"我陪她…"→"…"）→ valid（证明触发原因是"主张带方向而证据读不出"，不是相似度不够）',
    dCtrl?.status === ST.VALID && dCtrl?.reason === null, `实际=${show(dec(dCtrl))}`)
  check(CAT.SELF, '3S-4f',
    '能力边界如实登记（§六.1）：方向识别只认「我/她/他/你/对方 + 陪 + …」结构 —— 非该结构的方向词（如"喜欢/讨厌"）识别不到 → directionOf 返回 null，按"缺失"处理，判据不要求语义级方向识别',
    (() => { try { return C.directionOf('我喜欢独处') === null && C.directionOf('我陪她散步')?.from === '我' } catch (e) { return false } })(),
    `directionOf('我喜欢独处')=${show((() => { try { return C.directionOf('我喜欢独处') } catch (e) { return String(e?.message) } })())}`)

  // ── 3S-4g 方向关系"无法可靠判断"这一支（E-8 第二句 + §六.1「识别不到按缺失处理，保守，不猜」）──
  // 夹具：主张「我陪她去公园散步看花」，证据「他陪她去公园散步看花」——主体不同（我 vs 他）、客体相同，
  // 既不是 same 也不是 swapped（directionRelation = unknown），但词面覆盖率 0.889（远高于 hi）。
  // 规则层读不出方向关系时**不得**默默回落到相似度区间判 valid（那正是"高相似度掩盖方向问题"这一类洞），
  // 必须按 E-8 第二句 → uncertain + direction_missing。
  seed(db, 'other_subject', MEM_DIR_OTHER)
  const dOther = evalRef(db, DIR, 'other_subject')
  const verOther = (() => { try { return C.directionRelation(DIR, MEM_DIR_OTHER)?.verdict } catch (e) { return String(e?.message ?? e) } })()
  const rOther = relOf(DIR, MEM_DIR_OTHER)
  check(CAT.GAP, '3S-4g',
    `E-8 第二句：方向关系**本身无法可靠判断**（${show(verOther)}：主张"我陪她"、证据"他陪她"，词面 ${show(rOther)} > hi）→ 必须 uncertain/direction_missing，**不得** valid（当前落到相似度区间判 valid = "高相似度掩盖方向不确定"）`,
    verOther === 'unknown' && Number(rOther) > HI
    && dOther?.status === ST.UNCERTAIN && dOther?.reason === UR.DIRECTION_MISSING,
    `verdict=${show(verOther)} ratio=${show(rOther)} 实际=${show(dec(dOther))}`)
}

// ════════════════════════════════════════════════════════════════════
// 8. 要求 5：混合证据 → uncertain/mixed_evidence
//    §二：`mixed_evidence` = 「同一证据内同时含支持与反向片段（保留待人工/后续判断）」。
//    最字面口径的夹具：一条证据（gist+detail 合起来）里既有"我陪她…"也有"她陪我…"。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  // 一条证据内同时含支持与反向片段
  seed(db, 'mixed', MEM_DIR_SAME, MEM_DIR_CONFLICT)
  // 对照：同一 gist，只删掉反向片段
  seed(db, 'mixed_ctrl', MEM_DIR_SAME)
  const dm = evalRef(db, DIR, 'mixed')
  const dCtrl = evalRef(db, DIR, 'mixed_ctrl')
  const r = relOf(DIR, `${MEM_DIR_SAME}\n${MEM_DIR_CONFLICT}`)

  check(CAT.SELF, '3S-5a',
    `契约层：UNCERTAIN_REASON.MIXED_EVIDENCE === 'mixed_evidence' 且 ∈ 文档 §二 码集`,
    UR.MIXED_EVIDENCE === 'mixed_evidence' && DOC_REASONS.includes('mixed_evidence'),
    `实际=${show(UR.MIXED_EVIDENCE)}`)
  check(CAT.GAP, '3S-5b',
    `前置 + 状态：混合证据（支持片段 + 反向片段，覆盖率 ${show(r)} > hi）→ status 必须是 uncertain（既不能 valid，也不能被"高相似"掩盖）`,
    Number.isFinite(r) && r > HI && dm?.status === ST.UNCERTAIN,
    `ratio=${show(r)} 实际=${show(dec(dm))}`)
  eq(CAT.GAP, '3S-5c',
    '混合证据 → reason 必须是 mixed_evidence（§二 专码；不得退化成 insufficient_evidence/valid）',
    dm?.reason, UR.MIXED_EVIDENCE)
  check(CAT.MISMATCH, '3S-5d',
    '对照：同一 gist、只删掉反向片段 → valid（证明 3S-5b 的差异来自"反向片段"，不是夹具本身判不出 valid）',
    dCtrl?.status === ST.VALID, `实际=${show(dec(dCtrl))}`)
}

// ════════════════════════════════════════════════════════════════════
// 9. 要求 6：明确矛盾 → uncertain/unresolved_contradiction
//    §二：`unresolved_contradiction` = 「存在未解决的实质矛盾」。
//    最字面口径的夹具：一条证据对同一事实同时给出肯定与否定（"住在杭州 / 不住在杭州，住在北京"）。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'contra', MEM_CONTRADICT, DETAIL_CONTRADICT)
  seed(db, 'contra_ctrl', MEM_CONTRADICT)
  const dc = evalRef(db, CLAIM_HOME, 'contra')
  const dCtrl = evalRef(db, CLAIM_HOME, 'contra_ctrl')
  const r = relOf(CLAIM_HOME, `${MEM_CONTRADICT}\n${DETAIL_CONTRADICT}`)

  check(CAT.SELF, '3S-6a',
    `契约层：UNCERTAIN_REASON.UNRESOLVED_CONTRADICTION === 'unresolved_contradiction' 且 ∈ 文档 §二 码集`,
    UR.UNRESOLVED_CONTRADICTION === 'unresolved_contradiction' && DOC_REASONS.includes('unresolved_contradiction'),
    `实际=${show(UR.UNRESOLVED_CONTRADICTION)}`)
  check(CAT.GAP, '3S-6b',
    `前置 + 状态：同一证据内含互相否定的片段（覆盖率 ${show(r)} > hi）→ status 必须是 uncertain（矛盾未解不得当支持）`,
    Number.isFinite(r) && r > HI && dc?.status === ST.UNCERTAIN,
    `ratio=${show(r)} 实际=${show(dec(dc))}`)
  eq(CAT.GAP, '3S-6c',
    '明确矛盾 → reason 必须是 unresolved_contradiction',
    dc?.reason, UR.UNRESOLVED_CONTRADICTION)
  check(CAT.MISMATCH, '3S-6d',
    '对照：同一 gist、去掉矛盾片段 → valid（证明 3S-6b 的差异来自矛盾，不是夹具本身）',
    dCtrl?.status === ST.VALID, `实际=${show(dec(dCtrl))}`)
}

// ════════════════════════════════════════════════════════════════════
// 10. 要求 7：来源不可用 → unavailable / invalid / uncertain(source_uncertain) 按情形
//     §三 第 1 步：不存在/已删/隔离 → invalid / unavailable，**不进入三态**。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'del', MEM_R75, '', { status: 'deleted' })
  seed(db, 'sup', MEM_R75, '', { status: 'superseded' })
  seed(db, 'cand', MEM_R75, '', { status: 'candidate' })
  seed(db, 'weak', MEM_R25)
  seed(db, 'emptybody', '', '')
  seed(db, 'okbody', MEM_R75)   // 3S-7k 的"分子"对照：正文完整、可判 valid

  const dDel = evalRef(db, CL, 'del')
  const dSup = evalRef(db, CL, 'sup')
  const dCand = evalRef(db, CL, 'cand')
  const dGhost = evalRef(db, CL, 'never-existed')
  const dEmpty = evalRef(db, CL, '')
  const dBody = evalRef(db, CL, 'emptybody')
  const dWeak = evalRef(db, CL, 'weak')
  const dWeakSrc = evalRef(db, CL, 'weak', { sourceReliability: 'unverified' })

  eq(CAT.MISMATCH, '3S-7a', '已删除的记忆 → status=unavailable + reason=MEMORY_DELETED（不得进三态）',
    dec(dDel), `${ST.UNAVAILABLE}/MEMORY_DELETED`)
  eq(CAT.MISMATCH, '3S-7b', '已被纠正（superseded）的记忆 → unavailable（旧事实不得当证据）',
    dec(dSup), `${ST.UNAVAILABLE}/MEMORY_SUPERSEDED`)
  eq(CAT.MISMATCH, '3S-7c', '尚未成立（candidate）的记忆 → unavailable',
    dec(dCand), `${ST.UNAVAILABLE}/MEMORY_CANDIDATE`)
  eq(CAT.MISMATCH, '3S-7d', '引用指向不存在的记忆 → invalid + MEMORY_NOT_FOUND（与"存在但不可用"分开）',
    dec(dGhost), `${ST.INVALID}/MEMORY_NOT_FOUND`)
  eq(CAT.MISMATCH, '3S-7e', '空引用（没有 memory_id）→ invalid + EMPTY_REF',
    dec(dEmpty), `${ST.INVALID}/EMPTY_REF`)
  // ⚠️ 正文为空的处理以**人类裁决 E-3**（2026-11-10 22:5x，原文）为准：
  //   「正文不可读、缺失或损坏，无法形成可评估事实 → `not_evaluable`，从对应指标分母排除并记录原因。」
  //   并配合裁决 A-4 / B-40：「不得为让分母完整而把 not_evaluable 判成 irrelevant，也不得判成 uncertain 的某个原因码来消化它。」
  //   文档 `三态判定-接口与迁移方案-v1.md` §二 仍把"正文为空"写在 insufficient_evidence 下（**未回写 E-3**），
  //   该漂移登记在文末「无法判定的点」第 2 条；判据跟裁决走。
  eq(CAT.MISMATCH, '3S-7f', '来源可用但正文为空/不可读 → status=not_evaluable + reason=TEXT_UNREADABLE（E-3；不得判 irrelevant、也不得塞进 uncertain 的原因码来消化）',
    dec(dBody), `${ST.NOT_EVALUABLE}/TEXT_UNREADABLE`)
  eq(CAT.MISMATCH, '3S-7g', '来源不可核实 + 低于下界但有词面痕迹（r=0.25>0）→ uncertain + source_uncertain',
    dec(dWeakSrc), `${ST.UNCERTAIN}/${UR.SOURCE_UNCERTAIN}`)
  eq(CAT.MISMATCH, '3S-7h', '对照：同一证据、不给 sourceReliability → irrelevant（证明 source_uncertain 是"来源标记"触发的，不是相似度）',
    dec(dWeak), `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE`)
  check(CAT.MISMATCH, '3S-7i',
    '四种不可用/无效引用都不得计入 evidence_count（refreshRefs count = 0）',
    (() => {
      const r = refresh(db, CL, [], [{ memory_id: 'del' }, { memory_id: 'sup' }, { memory_id: 'cand' }, { memory_id: 'never-existed' }, { memory_id: '' }], { at: iso(T_A) })
      return Number(r?.count) === 0 && Array.isArray(r?.refs)
    })(),
    (() => {
      const r = refresh(db, CL, [], [{ memory_id: 'del' }, { memory_id: 'sup' }, { memory_id: 'cand' }, { memory_id: 'never-existed' }, { memory_id: '' }], { at: iso(T_A) })
      return show({ count: r?.count, refs: (r?.refs ?? []).map((x) => [x.memory_id, x.status, x.reason]) })
    })())
  check(CAT.MISMATCH, '3S-7j',
    'unavailable / invalid / not_evaluable 三者都不得被写成三态之一（两套命名混用会让"不在三态里"这件事消失）',
    [dDel, dSup, dCand].every((x) => x?.status === ST.UNAVAILABLE) && [dGhost, dEmpty].every((x) => x?.status === ST.INVALID)
    && dBody?.status === ST.NOT_EVALUABLE
    && ![ST.VALID, ST.IRRELEVANT, ST.UNCERTAIN].includes(dDel?.status)
    && ![ST.VALID, ST.IRRELEVANT, ST.UNCERTAIN].includes(dBody?.status),
    show([dec(dDel), dec(dSup), dec(dCand), dec(dGhost), dec(dEmpty), dec(dBody)]))
  // 人类 A-4 / B-39：not_evaluable 必须从**分子与分母**里排除 —— 这条此前没人守。
  // 判法：一条 valid + 一条 not_evaluable 同时引用 → count 只数 valid（=1），且 not_evaluable 仍以自身状态留档（可单列条数）。
  check(CAT.MISMATCH, '3S-7k',
    'not_evaluable 不计入 evidence_count：1 条 valid(0.75) + 1 条 not_evaluable(正文空) → count=1（不是 2），且 not_evaluable 那条必须留在 refs 里并带原因（"排除分母"不等于"静默消失"）',
    (() => {
      const r = refresh(db, CL, [], [{ memory_id: 'okbody' }, { memory_id: 'emptybody' }], { at: iso(T_A) })
      const be = (r?.refs ?? []).find((x) => String(x?.memory_id) === 'emptybody') ?? {}
      return Number(r?.count) === 1 && be.status === ST.NOT_EVALUABLE && be.reason === 'TEXT_UNREADABLE'
    })(),
    (() => {
      const r = refresh(db, CL, [], [{ memory_id: 'okbody' }, { memory_id: 'emptybody' }], { at: iso(T_A) })
      return show({ count: r?.count, refs: (r?.refs ?? []).map((x) => [x.memory_id, x.status, x.reason]) })
    })())
}

// ════════════════════════════════════════════════════════════════════
// 11. 要求 8：旧二态结果兼容 —— 缺 decision_model 的记录必须被标 legacy_binary，
//     **不得**被当成三态输出（§五 实现方式 ①②③）
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'lv', MEM_R75)              // 旧记录当初 relevance 也高 → 旧 valid
  seed(db, 'li', MEM_R0, '还买了猫粮')  // 旧记录当初 relevance 也高，但**现在**判不出关联

  // ── 旧格式（v1：只有 memory_id / at / relevance，没有 status、没有 decision_model）──
  const legacyRaw = [
    { memory_id: 'lv', at: iso(T_A), relevance: 1 },
    { memory_id: 'li', at: iso(T_A), relevance: 1 },
  ]
  check(CAT.MISMATCH, '3S-8a',
    '旧记录（无 status）不得被"按 valid 读"：只数 status===\'valid\' 的读取器，对旧格式的计数必须是 0（缺 decision_model 的记录不得被当成三态输出）',
    (() => { try { return same(C.validIdsOf(legacyRaw), []) } catch (e) { return false } })(),
    show({ validIdsOf: (() => { try { return C.validIdsOf(legacyRaw) } catch (e) { return String(e?.message) } })() }))

  const first = refresh(db, CL, legacyRaw, [], { at: iso(T_A + DAY), trigger: 'migration' })
  const lvRec = (first?.refs ?? []).find((r) => String(r?.memory_id) === 'lv') ?? {}
  const liRec = (first?.refs ?? []).find((r) => String(r?.memory_id) === 'li') ?? {}
  // 起点按 `to === 'legacy'` 定位（不能按 trigger 过滤：同一次调用里"迁移起点"与"重评结果"共用 trigger）
  const legacyStarts = (lvRec.status_history ?? []).filter((h) => h?.to === 'legacy')
  const reEvalEntry = (lvRec.status_history ?? []).filter((h) => h?.to === lvRec.status && h?.to !== 'legacy')

  check(CAT.MISMATCH, '3S-8b',
    '旧记录首次被读：必须留下 from=null → legacy 的迁移起点（trigger=migration），且 first_seen_at 保留旧 at；同一次还必须有"重评后状态"的独立条目（旧值只能追加、不得覆盖）',
    legacyStarts.length === 1 && legacyStarts[0]?.from === null && legacyStarts[0]?.trigger === 'migration'
    && lvRec.first_seen_at === iso(T_A) && reEvalEntry.length >= 1,
    show({ legacyStarts, reEval: reEvalEntry, first_seen_at: lvRec.first_seen_at, status: lvRec.status }))
  check(CAT.MISMATCH, '3S-8c',
    '旧记录迁移时必须**重新评估**：旧 relevance=1 的老 valid 不得直接沿用 —— 现在判不出关联的那条必须变 irrelevant 且不计入（count=1 而不是 2）',
    liRec?.status === ST.IRRELEVANT && Number(first?.count) === 1,
    show({ li: [liRec?.status, liRec?.reason], count: first?.count }))
  eq(CAT.MISMATCH, '3S-8d',
    '缺 decision_model 的旧记录被读到时必须被标记 decision_model=legacy_binary（§五 原文；"不得伪装成三态输出"）',
    lvRec?.decision_model, 'legacy_binary')
  check(CAT.MISMATCH, '3S-8e',
    '反向：**新写入**的引用记录必须标 decision_model=three_state（否则"一律标 legacy_binary"也能让 3S-8d 变绿 = 假绿）',
    (() => {
      const r = refresh(db, CL, [], [{ memory_id: 'lv' }], { at: iso(T_A), trigger: 'encode' })
      return r?.refs?.[0]?.decision_model === 'three_state'
    })(),
    show((() => { const r = refresh(db, CL, [], [{ memory_id: 'lv' }], { at: iso(T_A), trigger: 'encode' }); return r?.refs?.[0] })()))
  check(CAT.MISMATCH, '3S-8f',
    '端到端（落库）：库里旧行（evidence_refs 无 decision_model）经 maintain 重评后，读回的每条引用都必须带 decision_model 字符串（旧记录不允许"没有出处标记"地混在三态记录里）',
    (() => {
      try {
        const api = APIMOD.createApi({ db })
        db.prepare(`INSERT INTO self_claims (id, text, evidence_refs, evidence_count, first_seen_at, last_seen_at, weight, active)
                    VALUES (?,?,?,?,?,?,0,0)`)
          .run('sc_legacy_8f', CL, JSON.stringify(legacyRaw), 2, iso(T_A), iso(T_A))
        api['memory.maintain'](T_A + 2 * DAY, {})
        const row = db.prepare("SELECT evidence_refs FROM self_claims WHERE id = 'sc_legacy_8f'").get()
        const refs = JSON.parse(String(row?.evidence_refs ?? '[]'))
        return refs.length > 0 && refs.every((r) => typeof r?.decision_model === 'string' && r.decision_model.length > 0)
      } catch (e) { return false }
    })(),
    (() => {
      try {
        const row = db.prepare("SELECT evidence_refs FROM self_claims WHERE id = 'sc_legacy_8f'").get()
        return show(JSON.parse(String(row?.evidence_refs ?? '[]')).map((r) => [r.memory_id, r.status, r.decision_model ?? '(缺)']))
      } catch (e) { return String(e?.message ?? e) }
    })())
}

// ════════════════════════════════════════════════════════════════════
// 12. 要求 9：uncertain **不计入** evidence_count，且**不得**激活 self_claim
//     端到端：encode → maintain → active=0
// ════════════════════════════════════════════════════════════════════
{
  /** claim=「我很有耐心」；证据可指定 ratio → 决定三态 */
  const mkApi = (db) => APIMOD.createApi({ db })
  const turn = (refs) => ({ gist: CL, text: CL, selfClaim: CL, evidence: refs })

  // ── 场景 A：3 条**uncertain**（r=0.5 落在 [lo,hi]），跨 8 天 ──
  const dbA = freshDb()
  const apiA = mkApi(dbA)
  for (const id of ['u1', 'u2', 'u3']) seed(dbA, id, MEM_R50)
  apiA['memory.encode'](turn([{ memory_id: 'u1' }, { memory_id: 'u2' }]), { timestamp: iso(T_A), idempotency_key: 'k9a1' }, {})
  apiA['memory.encode'](turn([{ memory_id: 'u3' }]), { timestamp: iso(T_B), idempotency_key: 'k9a2' }, {})
  const mA = apiA['memory.maintain'](T_B + HOUR, {})
  const rowA = dbA.prepare('SELECT * FROM self_claims').get()
  const refsA = (() => { try { return JSON.parse(String(rowA?.evidence_refs ?? '[]')) } catch { return [] } })()

  check(CAT.MISMATCH, '3S-9a',
    '3 条 uncertain 引用（每条都过了可用性、关联性不足）→ evidence_count = 0（只数 valid）',
    Number(rowA?.evidence_count) === 0, `evidence_count=${show(rowA?.evidence_count)}`)
  check(CAT.MISMATCH, '3S-9b',
    '3 条 uncertain + 跨度 8 天（本可满足 "≥3 条 且 ≥7 天"）→ active = 0（**不得**激活；否则 uncertain 等于被当成支持）',
    Number(rowA?.active) === 0, `active=${show(rowA?.active)}`)

  check(CAT.MISMATCH, '3S-9c',
    'maintain 的 claimsActivated = 0（激活计数不得把 uncertain 算进"新激活"）',
    Number(mA?.data?.claimsActivated) === 0, `claimsActivated=${show(mA?.data?.claimsActivated)}`)
  check(CAT.MISMATCH, '3S-9d',
    'uncertain 必须**保留为待判断的引用尝试**（§一）：refs 里 3 条都在、status=uncertain、且各带原因码（不是被丢弃）',
    refsA.length === 3 && refsA.every((r) => r?.status === ST.UNCERTAIN && typeof r?.reason === 'string' && r.reason.length > 0),
    show(refsA.map((r) => [r.memory_id, r.status, r.reason])))

  // ── 场景 B（对照）：同结构换成 3 条 valid（r=0.75）→ 必须真的激活 ──
  const dbB = freshDb()
  const apiB = mkApi(dbB)
  for (const id of ['v1', 'v2', 'v3']) seed(dbB, id, MEM_R75)
  apiB['memory.encode'](turn([{ memory_id: 'v1' }, { memory_id: 'v2' }]), { timestamp: iso(T_A), idempotency_key: 'k9b1' }, {})
  apiB['memory.encode'](turn([{ memory_id: 'v3' }]), { timestamp: iso(T_B), idempotency_key: 'k9b2' }, {})
  const mB = apiB['memory.maintain'](T_B + HOUR, {})
  const rowB = dbB.prepare('SELECT * FROM self_claims').get()
  check(CAT.MISMATCH, '3S-9e',
    '对照：同结构换成 3 条 valid（r=0.75，跨 8 天）→ evidence_count=3 且 active=1（证明 3S-9b 不是"永远不激活"的空洞绿）',
    Number(rowB?.evidence_count) === 3 && Number(rowB?.active) === 1 && Number(mB?.data?.claimsActivated) === 1,
    show({ evidence_count: rowB?.evidence_count, active: rowB?.active, claimsActivated: mB?.data?.claimsActivated }))

  // ── 场景 C：3 valid + 1 uncertain → 只数 3 ──
  const dbC = freshDb()
  const apiC = mkApi(dbC)
  for (const id of ['w1', 'w2', 'w3']) seed(dbC, id, MEM_R75)
  seed(dbC, 'w4', MEM_R50)
  apiC['memory.encode'](turn([{ memory_id: 'w1' }, { memory_id: 'w2' }]), { timestamp: iso(T_A), idempotency_key: 'k9c1' }, {})
  apiC['memory.encode'](turn([{ memory_id: 'w3' }, { memory_id: 'w4' }]), { timestamp: iso(T_B), idempotency_key: 'k9c2' }, {})
  apiC['memory.maintain'](T_B + HOUR, {})
  const rowC = dbC.prepare('SELECT * FROM self_claims').get()
  check(CAT.MISMATCH, '3S-9f',
    '3 条 valid + 1 条 uncertain → evidence_count = 3（4 条引用只数 3 条；"uncertain 也计入"会让这里变 4）',
    Number(rowC?.evidence_count) === 3, `evidence_count=${show(rowC?.evidence_count)}`)

  // ── 场景 D：纯函数层（refreshRefs）只数 valid ──
  const dbD = freshDb()
  seed(dbD, 'd1', MEM_R75)
  seed(dbD, 'd2', MEM_R50)
  seed(dbD, 'd3', MEM_R25)
  seed(dbD, 'd4', MEM_R75, '', { status: 'deleted' })
  const rD = refresh(dbD, CL, [], [{ memory_id: 'd1' }, { memory_id: 'd2' }, { memory_id: 'd3' }, { memory_id: 'd4' }], { at: iso(T_A) })
  check(CAT.MISMATCH, '3S-9g',
    'refreshRefs 的 count 只数 valid（4 条引用：valid / uncertain / irrelevant / unavailable 各一 → count=1）',
    Number(rD?.count) === 1, show({ count: rD?.count, refs: (rD?.refs ?? []).map((x) => [x.memory_id, x.status]) }))
}

// ════════════════════════════════════════════════════════════════════
// 13. 要求 10：恢复/维护时**重新评估**状态，且 status_history **幂等**（状态不变不追加）
//     端到端：encode(valid) → maintain → 删除 → maintain → 再 maintain → 恢复 → maintain
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  const api = APIMOD.createApi({ db })
  seed(db, 'g1', MEM_R75)
  const turn = { gist: CL, text: CL, selfClaim: CL, evidence: [{ memory_id: 'g1' }] }
  api['memory.encode'](turn, { timestamp: iso(T_A), idempotency_key: 'k10' }, {})
  const refsNow = () => { try { return JSON.parse(String(db.prepare('SELECT evidence_refs FROM self_claims').get()?.evidence_refs ?? '[]')) } catch { return [] } }
  const countNow = () => Number(db.prepare('SELECT evidence_count FROM self_claims').get()?.evidence_count)
  const activeNow = () => Number(db.prepare('SELECT active FROM self_claims').get()?.active)
  const histLen = () => (refsNow()[0]?.status_history ?? []).length

  eq(CAT.MISMATCH, '3S-10a', '写入后：引用 status=valid、count=1、历史 1 条（记录起点，trigger=encode）',
    [refsNow()[0]?.status, countNow(), histLen()], [ST.VALID, 1, 1])

  api['memory.maintain'](T_A + HOUR, {})
  check(CAT.MISMATCH, '3S-10b',
    'maintain 且状态未变（仍 valid）→ status_history **不追加**（幂等：长度仍是 1；"每次 maintain 都追加"会让这里变 2）',
    histLen() === 1, `history 长度=${show(histLen())}`)

  // 删除走 deletion_jobs（schema 触发器要求），再 maintain → 必须重评为 unavailable
  db.prepare(`INSERT INTO deletion_jobs (id, target_type, target_id, reason, status, steps_json, created_at)
              VALUES ('dj_g1','memory','g1','fixture','completed','{}',?)`).run(iso(T_A + 2 * HOUR))
  db.prepare("UPDATE memories SET status = 'deleted' WHERE id = 'g1'").run()
  api['memory.maintain'](T_A + 2 * HOUR, {})
  check(CAT.MISMATCH, '3S-10c',
    '维护时**重新评估**：证据被删 → 该引用 status=unavailable、count 由 1 降为 0（不得沿用写入时的 valid）',
    refsNow()[0]?.status === ST.UNAVAILABLE && countNow() === 0 && activeNow() === 0,
    show({ status: refsNow()[0]?.status, count: countNow(), active: activeNow() }))
  check(CAT.MISMATCH, '3S-10d',
    '状态变化时**追加**历史且**不覆盖**旧条目：长度 1→2，第 1 条仍是 from=null→valid(trigger=encode)，第 2 条是 valid→unavailable(trigger=maintain)',
    (() => {
      const h = refsNow()[0]?.status_history ?? []
      return h.length === 2
        && h[0]?.from === null && h[0]?.to === ST.VALID && h[0]?.trigger === 'encode'
        && h[1]?.from === ST.VALID && h[1]?.to === ST.UNAVAILABLE && h[1]?.trigger === 'maintain'
    })(),
    show(refsNow()[0]?.status_history))

  api['memory.maintain'](T_A + 3 * HOUR, {})
  check(CAT.MISMATCH, '3S-10e',
    '再 maintain（时刻推进、状态仍 unavailable）→ status_history 长度仍是 2（幂等不许按时间追加）',
    histLen() === 2, `history 长度=${show(histLen())}`)

  db.prepare("UPDATE memories SET status = 'active' WHERE id = 'g1'").run()
  api['memory.maintain'](T_A + 4 * HOUR, {})
  check(CAT.MISMATCH, '3S-10f',
    '恢复后维护**重新评估回来**：status 回到 valid、count 回到 1（unavailable 必须可逆，否则"恢复"这个词没有意义）',
    refsNow()[0]?.status === ST.VALID && countNow() === 1,
    show({ status: refsNow()[0]?.status, count: countNow() }))
  check(CAT.MISMATCH, '3S-10g',
    '恢复也追加历史（长度 2→3，新增 unavailable→valid），且旧条目一条不少（append-only）',
    (() => {
      const h = refsNow()[0]?.status_history ?? []
      return h.length === 3 && h[2]?.from === ST.UNAVAILABLE && h[2]?.to === ST.VALID && h[2]?.trigger === 'maintain'
        && h[0]?.to === ST.VALID && h[1]?.to === ST.UNAVAILABLE
    })(),
    show(refsNow()[0]?.status_history))

  check(CAT.MISMATCH, '3S-10h',
    '共同一个逻辑时刻跑两次 maintain → 引用记录逐字节不变（幂等的强形式：不只是"长度不变"，而是没有随墙钟漂移）',
    (() => {
      const a = JSON.stringify(refsNow())
      api['memory.maintain'](T_A + 4 * HOUR, {})
      const b = JSON.stringify(refsNow())
      return a === b
    })(),
    show({ a: refsNow()[0]?.last_checked_at }))
}

// ════════════════════════════════════════════════════════════════════
// 14. 覆盖表自检 + 汇总
// ════════════════════════════════════════════════════════════════════
const COVERAGE = [
  ['1', '低于 lo / 区间内 / 高于 hi 三支的状态与原因码', ['3S-1a', '3S-1b', '3S-1c', '3S-1d', '3S-1e', '3S-1f', '3S-1g']],
  ['2', 'lo、hi 边界值（含等号）归属', ['3S-2a', '3S-2b', '3S-2c', '3S-2d', '3S-2e', '3S-2f', '3S-2g', '3S-2h']],
  ['3', '方向明确相反 + 词面高相似 → irrelevant/direction_conflict（E-8；不得 valid），与 direction_missing 分流', ['3S-3a', '3S-3b', '3S-3c', '3S-3d', '3S-3e', '3S-3f']],
  ['4', '方向缺失 / 方向关系无法可靠判断 + 词面高相似 → uncertain/direction_missing', ['3S-4a', '3S-4b', '3S-4c', '3S-4d', '3S-4e', '3S-4f', '3S-4g']],
  ['5', '混合证据 → mixed_evidence', ['3S-5a', '3S-5b', '3S-5c', '3S-5d']],
  ['6', '明确矛盾 → unresolved_contradiction', ['3S-6a', '3S-6b', '3S-6c', '3S-6d']],
  ['7', '来源不可用 → unavailable / invalid / not_evaluable / uncertain(source_uncertain)', ['3S-7a', '3S-7b', '3S-7c', '3S-7d', '3S-7e', '3S-7f', '3S-7g', '3S-7h', '3S-7i', '3S-7j', '3S-7k']],
  ['8', '旧二态兼容：缺 decision_model → legacy_binary，不得伪装三态', ['3S-8a', '3S-8b', '3S-8c', '3S-8d', '3S-8e', '3S-8f']],
  ['9', 'uncertain 不计入 evidence_count 且不激活 self_claim（端到端）', ['3S-9a', '3S-9b', '3S-9c', '3S-9d', '3S-9e', '3S-9f', '3S-9g']],
  ['10', '恢复/维护时重新评估 + status_history 幂等', ['3S-10a', '3S-10b', '3S-10c', '3S-10d', '3S-10e', '3S-10f', '3S-10g', '3S-10h']],
]
{
  const declared = COVERAGE.flatMap(([, , ids]) => ids)
  const missing = declared.filter((id) => !SEEN_IDS.includes(id))
  const unclaimed = SEEN_IDS.filter((id) => !declared.includes(id) && !id.startsWith('3S-0'))
  check(CAT.SELF, '3S-M1',
    '覆盖表自检：表里列的每条 id 都真的跑过（写进表却没跑 = 假覆盖）',
    missing.length === 0, `缺=${show(missing)}`)
  check(CAT.SELF, '3S-M2',
    '覆盖表自检：除了 3S-0x 自检，没有"跑了但没进表"的断言（漏登记 = 覆盖表说谎）',
    unclaimed.length === 0, `未登记=${show(unclaimed)}`)
  check(CAT.SELF, '3S-M3',
    '断言 id 全局唯一（重复 id 会让"红了哪条"不可定位）',
    ID_DUP.length === 0, `重复=${show([...new Set(ID_DUP)])}`)
}

console.log('\n═══ 覆盖表（§七 10 条 ↔ 断言 id）═══')
for (const [no, what, ids] of COVERAGE) console.log(` ${String(no).padStart(2)}. ${what}\n     → ${ids.join(' ')}`)
console.log(`\n═══ 按类别统计 ═══`)
for (const [cat, c] of BY_CAT) console.log(` ${cat}：${c.pass} 通过 / ${c.fail} 失败`)
console.log('\n═══ 无法判定的点（已按"实现必须显式声明/能力边界"处理）═══')
const UNDECIDED = [
  '【文档漂移·待回写】裁决 E-8（方向明确相反 → `irrelevant` + `direction_conflict`）**未回写文档**：`docs/三态判定-接口与迁移方案-v1.md` §三 第 2 步、§七 第 3 条仍写 `uncertain/direction_conflict`；`docs/关联性标注规范-修订v3.md` 的核对清单也仍写 `uncertain`。判据按 E-8 裁决口径断言（3S-3b），并要求文档二选一：回写 E-8 或撤销该裁决 —— 现状是"代码与文档各说一套"。',
  '【文档漂移·待回写】裁决 E-3（正文不可读 → `not_evaluable` + `TEXT_UNREADABLE`，从分母排除）**未回写文档**：`三态判定-接口与迁移方案-v1.md` §二 仍把"记忆正文为空"列在 `insufficient_evidence` 下；`关联性标注规范-修订v3.md`（A-4 / B-39 / B-40）支持 not_evaluable，但那是**标注/报告侧**口径。判据按 E-3 断言（3S-7f/7k），并要求把 v1 §二 那一行改掉，否则"三态"实际是"三态 + not_evaluable"而文档只承认三态。',
  '§二 只给 mixed_evidence / unresolved_contradiction 的**语义描述**（"同一证据内同时含支持与反向片段" / "存在未解决的实质矛盾"），没给检测规则；本判据的夹具取最字面口径：5 用「gist 支持 + detail 方向相反」，6 用「片段含显式否定且触及主张关键词」。实现如何区分"否定型反向"与"方向型反向"属实现自由，判据不规定算法。',
  '§五 未定 decision_model 的**取值时机**：旧记录重评之后是 legacy_binary 还是 three_state？判据只锁"旧记录首读 = legacy_binary"（3S-8d）与"本次新引用 = three_state"（3S-8e），不规定重评后的取值。',
  '§四：lo / hi / minRatio **都是实验参数、未批准数值** → 判据不锁数字，只锁区间语义（注入 lo/hi）+ "默认 ≡ 导出常量"（3S-2h）+ 0.5 不得当三态门槛（3S-1f）。',
  '§六.2：作用域检查依赖 context_category，生产路径无稳定来源 → 判据只在纯函数层注入该入参，不要求编码路径能造出域信息。',
  '§六.1：方向识别是规则层（只认「我/她/他/你/对方 + 陪」）→ 判据不要求语义级方向识别（3S-4f 只锁"识别不到按缺失处理"）。',
  '§一：uncertain 与人工标签 boundary 是**映射**不是等价（实现里 BOUNDARY 保留为历史别名）→ 判据只锁三态名与别名关系（3S-0b），不要求 boundary 可被 evaluateRef 产出。',
  '【新发现·未裁决，3S-4g】directionRelation 的第三态 unknown（双方都有方向结构，但既不 same 也不 swapped，例：主张"我陪她" vs 证据"他陪她"）当前**没有任何专门分支**，直接落到相似度区间 → 词面 0.889 判 valid。按 E-8 第二句（"方向关系本身无法可靠判断 → uncertain + direction_missing"）与 §六.1（"识别不到按缺失处理，保守，不猜"）都应是 uncertain。要修只需把 verdict=unknown 且主张带方向的情况与 missing 同一支处理；若人类认为"主体不同"可放宽，则把 3S-4g 降为登记项。',
  '【风险·规则层词表漏判（未列为红，需裁决）】否定/反向表达靠固定词表（NEG_MARKER_RE），词表外的程度否定识别不到：claim「我很有耐心」vs 证据「我很少有耐心」→ 当前 **valid（ratio 0.75）**，"反向证据"被当成"支持证据"。这不是保守降级，而是**误判为支持**，直接关系误激活率。是否把"很少/并不太/几乎不"等纳入词表属裁决项，判据不替实现定词表。',
  '【口径来源】3S-3b / 3S-7f 的期望值来自人类裁决 E-8 / E-3 的**原文**（2026-11-10 交办方转述），而 §七 要求清单第 3 条原文写的是 `uncertain`。两者冲突时本判据按**后出的裁决**断言，并把冲突登记在此；若人类重申 §七 原文，只需回退这两条断言。',
]
for (const u of UNDECIDED) console.log(` · ${u}`)
if (FAILS.length) {
  console.log('\n═══ 失败明细 ═══')
  for (const f of FAILS) console.log(` ✗ [${f.cat}] ${f.id} ${f.name}${f.detail ? `  ← ${f.detail}` : ''}`)
}
console.log(`\n结果：${CNT.pass} 通过 / ${CNT.fail} 失败`)
process.exit(CNT.fail ? 1 : 0)
