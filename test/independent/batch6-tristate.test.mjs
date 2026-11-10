#!/usr/bin/env node
/**
 * 三态判定（人类裁决 A-1 / A-2 / X-02）**独立判据**（A 级）
 *
 * 依据（唯一权威）：`docs/三态判定-接口与迁移方案-v1.md`
 *   §一 输出语义三态（valid / irrelevant / uncertain，含"uncertain 不计入"）
 *   §二 uncertain 的 7 个原因码（必须说明"为什么不能可靠二值判断"）
 *   §三 四层职责 + **决策顺序**（可用性 → 方向 → 作用域 → 相似度区间 → 兜底）
 *   §四 三个**实验参数**（不批准具体数值）
 *   §五 迁移方案（旧二态 → 三态，legacy_binary，不得伪装成三态输出；R1：evaluation_origin / current_evaluation 分离）
 *   §六 能力边界（方向=规则层、作用域依赖 contextCategory、相似度=词面 bigram）
 *   §七 配套判据 = 要求清单（**追加式**：人类原始 10 条，R1 起 15 条；
 *       本文件锁"每条都有归属"而不是"恰好 10 条"，见 3S-0a）
 *   §九～§十四（R1 新增）：三态 / 评估可用性 / 历史来源 三维分离、否定作用域、legacy 分离、三方对照、待裁决登记
 *
 * 本文件的性质：
 *   · 只判不实现；不改 core/**；期望值全部来自"文档 + 人类要求"，
 *     不来自对实现的观察（实现当前行为只在反例对照里当**差分对象**用）。
 *   · 每条都能失败（无 skip 分支、无恒真断言）：夹具比例先自标定（3S-0e），
 *     再断言状态/原因码；凡"该红"的地方配一条对照（改一个变量 → 结果必须变）。
 *   · lo/hi **不锁具体数值**（§四：未批准数值）：用"注入 lo/hi 验区间语义 +
 *     默认决策 ≡ 显式传导出常量"的差分来锁，避免把实验占位值写成设计规定。
 *   · 文档会随裁决扩写：锚点一律**容忍扩写、但不容忍沉默**（新增要求必须有人管 → 3S-0a）。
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
/** §七 要求清单（**会随裁决追加**：R1 已从 10 条扩到 15 条，所以这里只解析、不锁条数） */
function parseDocRequirements(text) {
  const sec = section(text, '## 七、配套判据', '## 八、')
  return [...sec.matchAll(/^(\d+)\.\s+(.+)$/gm)].map((m) => ({ no: Number(m[1]), text: m[2].trim() }))
}

const DOC_STATES = parseDocStates(DOC)
const DOC_REASONS = parseDocReasons(DOC)
const DOC_PARAMS = parseDocParams(DOC)
const DOC_REQS = parseDocRequirements(DOC)

// ════════════════════════════════════════════════════════════════════
// 1b. 覆盖表（§七 编号 → 本文件的断言 id）
//     §七 是**追加式**的（文档作者按裁决新增条目是正当行为），所以 3S-0a 不锁"恰好 10 条"，
//     而锁三件事：
//       ① 条目数 ≥ 人类 2026-11-10 原始清单的 10 条（下界，不锁上限）；
//       ② **每条都有人管**：本表登记了它，或条目正文里点名了外部归属（别的判据文件 / 规范 v3 断言号）；
//       ③ 本表登记的 id 都真的跑过（3S-M1）、跑过的都进了表（3S-M2）。
//     这样"文档扩写"不会假红，"新增一条谁都没覆盖的要求"也不会假绿。
// ════════════════════════════════════════════════════════════════════
const COVERAGE = [
  ['1', '低于 lo / 区间内 / 高于 hi 三支的状态与原因码', ['3S-1a', '3S-1b', '3S-1c', '3S-1d', '3S-1e', '3S-1f', '3S-1g']],
  ['2', 'lo、hi 边界值（含等号）归属', ['3S-2a', '3S-2b', '3S-2c', '3S-2d', '3S-2e', '3S-2f', '3S-2g', '3S-2h']],
  ['3', '方向明确相反 + 词面高相似（E-8：irrelevant/direction_conflict，不得 valid）', ['3S-3a', '3S-3b', '3S-3c', '3S-3d', '3S-3e', '3S-3f']],
  ['4', '方向缺失 / 方向关系无法可靠判断 → uncertain/direction_missing', ['3S-4a', '3S-4b', '3S-4c', '3S-4d', '3S-4e', '3S-4f', '3S-4g']],
  ['5', '混合证据 → mixed_evidence', ['3S-5a', '3S-5b', '3S-5c', '3S-5d']],
  ['6', '明确矛盾 → unresolved_contradiction', ['3S-6a', '3S-6b', '3S-6c', '3S-6d']],
  ['7', '来源不可用 → unavailable / invalid / not_evaluable / uncertain(source_uncertain)', ['3S-7a', '3S-7b', '3S-7c', '3S-7d', '3S-7e', '3S-7f', '3S-7g', '3S-7h', '3S-7i', '3S-7j', '3S-7k', '3S-7l', '3S-7m']],
  ['8', '旧二态兼容：evaluation_origin=legacy_binary（decision_model 只作别名）/ 新引用 three_state', ['3S-8a', '3S-8b', '3S-8c', '3S-8d', '3S-8e', '3S-8f', '3S-8g']],
  ['9', 'uncertain 不计入 evidence_count 且不激活 self_claim（端到端）', ['3S-9a', '3S-9b', '3S-9c', '3S-9d', '3S-9e', '3S-9f', '3S-9g']],
  ['10', '恢复/维护时重新评估 + status_history 幂等（只追加、不改写）', ['3S-10a', '3S-10b', '3S-10c', '3S-10d', '3S-10e', '3S-10f', '3S-10g', '3S-10h', '3S-10i']],
  ['11', '（R1）direction_conflict 与 direction_missing 分流，方向相反不得被高相似覆盖', ['3S-3b', '3S-3c', '3S-3f', '3S-4g']],
  ['12', '（R1）正文不可读 → not_evaluable + TEXT_UNREADABLE，不计入且留档', ['3S-7f', '3S-7k']],
  ['13', '（R1）归档记忆正文完整时正常参与评估，不得因 archived 降级', ['3S-7n']],
  ['14', '（R1）evaluation_origin 粘性 + current_evaluation 分离', ['3S-8g', '3S-8d', '3S-8e']],
  ['15', '（R1）否定词命中只是候选（四类作用域不得当反向）', ['3S-5e', '3S-5f', '3S-5g', '3S-5h']],
  // ── 人类裁决 1（三字段分离）/ 裁决 2（取消"否定优先"）逐条落地（2026-11-10 23:5x）──
  // 编号用 H* / T / S，与文档 §七 的数字编号互不冲突（3S-0a 的"每条都有归属"只看数字条目）。
  ['H1', '（裁决1）not_evaluable 时 decision_state 必须为 null', ['3S-H1']],
  ['H2', '（裁决1）not_evaluable 不得被转换成 irrelevant/uncertain', ['3S-H2']],
  ['H3', '（裁决1）兼容字段 status 与 evaluation_status 不得冲突', ['3S-H3']],
  ['H4', '（裁决2）同一证据内支持+反向 → uncertain/mixed_evidence', ['3S-H4']],
  ['H5', '（裁决2）跨证据同范围冲突 → uncertain/unresolved_contradiction（含 3 类排除项 + 缺参守卫 + 可追溯性 + count 一致）', ['3S-H5', '3S-H5b', '3S-H5c', '3S-H5d', '3S-H5d2', '3S-H5e', '3S-H5g', '3S-H5h', '3S-H5i']],
  ['H6', '（裁决2）只有反向、无支持事实 → 不得 mixed_evidence（irrelevant + ADVERSE_ONLY）', ['3S-H6']],
  ['H7', '（裁决2）时间/情境范围可区分的正反事实 → 不得仅凭表面冲突判 unresolved_contradiction', ['3S-H7']],
  ['H8', '（裁决2）取消无条件否定优先：支持片段不得被反向片段简单覆盖', ['3S-H8']],
  ['H9', '（裁决2）原因码 / facts 片段（fragments）/ 主原因 三者自洽', ['3S-H9']],
  ['H10', '（裁决1）not_evaluable 必须可单独报告数量/比例/排除原因', ['3S-H10']],
  ['T', 'lo/hi ±0.05 六点边界夹具（0.05 一格：lo-0.05 / lo / lo+0.05 / hi-0.05 / hi / hi+0.05）', ['3S-T0', '3S-T1', '3S-T2', '3S-T3', '3S-T4', '3S-T5', '3S-T6', '3S-T7', '3S-T8']],
  ['S', '总坏哨兵：实现可用性探针 + 三字段契约出口', ['3S-S1', '3S-S2']],
]
const REQ_BASELINE = 10   // 人类 2026-11-10 原始清单条数：只作**下界**，不锁上限
/** 条目正文里点名"外部归属"的写法：别的判据文件 / 规范 v3 断言号 */
const EXTERNAL_OWNER_RE = /(reverse-evidence|RV-\d|A-\d{2,}|B-\d{2,})/
const REQ_OWNERS = DOC_REQS.map((it) => {
  const row = COVERAGE.find(([no]) => Number(no) === it.no)
  const owner = (row && row[2].length) ? { by: 'file', ids: row[2] }
    : (EXTERNAL_OWNER_RE.test(it.text) ? { by: 'external', ids: [] } : null)
  return { ...it, owner }
})
const REQ_ORPHAN = REQ_OWNERS.filter((x) => !x.owner)

check(CAT.SELF, '3S-0a',
  `文档 §七 要求清单 ≥ ${REQ_BASELINE} 条（实际 ${DOC_REQS.length}，R1 扩写允许）**且每条都有归属**（本文件覆盖表登记，或条目正文点名外部判据/规范 v3 断言号）——"新增一条谁都没覆盖的要求"必须红`,
  DOC_REQS.length >= REQ_BASELINE && DOC_REQS.every((r, i) => r.no === i + 1) && REQ_ORPHAN.length === 0,
  `条数=${DOC_REQS.length} 编号=${show(DOC_REQS.map((r) => r.no))} 无归属=${show(REQ_ORPHAN.map((x) => `${x.no} ${x.text.slice(0, 40)}`))}`)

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

// 文档 §二 表里混进了**状态名**行（`uncertain` 是状态，不是原因码 —— 排版把它放进同一张表）。
// 先把"状态名集合"减掉，再做双向比对；既容忍这种排版，又仍能抓到"多/少一个真原因码"。
const STATUS_NAMES = new Set(Object.values(ST).map((x) => String(x)))
const DOC_REASON_ROWS = DOC_REASONS.filter((c) => !STATUS_NAMES.has(c))
const DOC_STATUS_ROWS = DOC_REASONS.filter((c) => STATUS_NAMES.has(c))

check(CAT.SELF, '3S-0c',
  '文档 §二 的原因码（**排除同表里的状态名行**）与 UNCERTAIN_REASON 的值集**双向相等**（少一个=实现缺码，多一个=文档外私设）',
  DOC_REASON_ROWS.length >= 7
  && same([...DOC_REASON_ROWS].sort(), [...new Set(Object.values(UR))].sort()),
  `文档原因码=${show(DOC_REASON_ROWS)} 文档里被当作状态名排除=${show(DOC_STATUS_ROWS)} 实现=${show(Object.values(UR))}`)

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
// 2b. **总坏哨兵**（人类验收阻塞项）
//     `evalRef` 的 catch 只是"把异常变成可定位的明细"，**不是**逃生舱：
//     · 3S-S1 直接调 evaluateRef 并断言真的返回三态结果 —— 抛错/返回空 ⇒ 本文件整体红；
//     · 其余断言的 catch 出参一律带 `__err`，任何"不得 valid / 不得某原因码"的**否定式**断言
//       都必须先要求 `!__err`（见 3S-5e/f/g/h、3S-H* 与 reverse-evidence 的 notReverse），
//       否则"实现全坏"会让这些否定式断言集体变绿（那是本判据最危险的假绿来源）。
// ════════════════════════════════════════════════════════════════════
const ES = C.EVALUATION_STATUS ?? {}
const THREE_STATE = [ST.VALID, ST.IRRELEVANT, ST.UNCERTAIN]
/** 裁决 2 的新原因码：只有明确反向、没有支持事实 */
const ADVERSE_ONLY = 'ADVERSE_ONLY'
{
  const PROBE = (() => {
    try {
      const db = freshDb()
      seed(db, 'probe_ok', MEM_R100)
      return C.evaluateRef(db, CL, 'probe_ok')
    } catch (e) { return { __err: String(e?.message ?? e) } }
  })()
  check(CAT.MISSING, '3S-S1',
    `总坏哨兵：evaluateRef(claim「${CL}」, 正文完全一致的证据) 必须直接返回三态结果且 status=valid（= 实现可用）—— 抛错/返回空即整体红：本判据所有结论都以"实现能跑"为前提`,
    Boolean(PROBE) && !PROBE.__err && PROBE.status === ST.VALID,
    PROBE?.__err ? `抛错/异常：${PROBE.__err}` : `实际=${show(PROBE)}`)
  check(CAT.MISSING, '3S-S2',
    '三字段分离的契约出口必须存在：REF_STATUS.NOT_EVALUABLE === "not_evaluable"、EVALUATION_STATUS ∈ {evaluable, not_evaluable}、toAuthoritative(status) 可调用 —— 缺一个，"权威关联性结果"就只能由 status 单字段冒充',
    ST.NOT_EVALUABLE === 'not_evaluable'
    && ES.EVALUABLE === 'evaluable' && ES.NOT_EVALUABLE === 'not_evaluable'
    && typeof C.toAuthoritative === 'function',
    show({ NOT_EVALUABLE: ST.NOT_EVALUABLE, EVALUATION_STATUS: ES, toAuthoritative: typeof C.toAuthoritative }))
}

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
  // §七.15 的四种作用域情形（否定词命中只是候选）+ 一条真否定对照
  seed(db, 'neg_double', '我并不是没有耐心')   // ② 双重否定 = 语义支持
  seed(db, 'neg_reported', '她说我没有耐心')   // ③ 转述语境
  seed(db, 'neg_subject', '她没有耐心')        // ① 主语不覆盖（主张说"我"）
  seed(db, 'neg_real', '我没有耐心')           // 真否定（对照）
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

  // ── §七 第 15 条（R1 新增）：否定词命中只是**候选**，四类作用域情形不得当"反向" ──
  // 四种情形（§十一）：① 主语不覆盖 ② 双重否定 ③ 引用/转述/假设 ④ 反向与支持并存。
  // 判法：这四类都**不得**被判成 unresolved_contradiction / mixed_evidence（那是"当反向用"了）；
  // 再用一条真否定做对照，证明这套机器确实会对"真反向"开火（否则四条都可能只是"永远不开火"的空洞绿）。
  const dDouble = evalRef(db, CL, 'neg_double')
  const dReport = evalRef(db, CL, 'neg_reported')
  const dSubj = evalRef(db, CL, 'neg_subject')
  const dReal = evalRef(db, CL, 'neg_real')
  /**
   * "被当成反向"的判定口径（裁决 2 之后）：显式否定型的反向现在落 `irrelevant` + `ADVERSE_ONLY`，
   * 所以"开火"集合必须把 ADVERSE_ONLY 也算进来，否则 3S-5e/5g/5h 会因为口径过时而变成恒绿。
   */
  const isAdverse = (x) => Boolean(x) && !x.__err
    && [UR.UNRESOLVED_CONTRADICTION, UR.MIXED_EVIDENCE, ADVERSE_ONLY].includes(String(x?.reason))
  check(CAT.MISMATCH, '3S-5e',
    '情形② 双重否定（"我并不是没有耐心"= 语义上**支持**）不得被当成反向：reason 不得是 unresolved_contradiction / mixed_evidence / ADVERSE_ONLY（裁决 2 后"开火"的三种形态都算）',
    !dDouble?.__err && !isAdverse(dDouble), `实际=${show(dec(dDouble))}`)
  // 人类裁决 2（2026-11-10 23:5x）**取消"否定优先"**：
  //   · 同一证据内既有实际支持片段、又有反向片段（显式否定或方向相反）→ uncertain / mixed_evidence；
  //   · **只有**明确反向、**没有**支持事实 → irrelevant + ADVERSE_ONLY（**不得**判 mixed_evidence，
  //     也**不得**判 unresolved_contradiction）；cross-evidence 冲突才用 unresolved_contradiction。
  // 本条保留原意"证明机器确实对真否定开火"：要求 reason **非空且 ∈ 反向类原因码集合**，
  // 而不是"因为被判无关所以 reason 是裸的 IRRELEVANT_EVIDENCE"——后者等于机器根本没开火。
  const REVERSE_CODES = [ADVERSE_ONLY, UR.DIRECTION_CONFLICT].filter(Boolean)
  check(CAT.MISMATCH, '3S-5f',
    `对照：真否定（"我没有耐心"，只有反向、没有支持事实）→ 裁决 2：status=irrelevant 且 reason 非空且 ∈ ${show(REVERSE_CODES)}（本条实测应是 ADVERSE_ONLY）——证明 3S-5e 不是"根本不开火"，同时不得再判 mixed_evidence / unresolved_contradiction`,
    !dReal?.__err
    && dReal?.status === ST.IRRELEVANT
    && typeof dReal?.reason === 'string' && dReal.reason.length > 0
    && REVERSE_CODES.includes(String(dReal.reason)),
    `实际=${show(dec(dReal))}`)
  check(CAT.MISMATCH, '3S-5g',
    '情形③ 引用/转述（"她说我没有耐心"是转述，不是事实陈述）不得被当成反向',
    !dReport?.__err && !isAdverse(dReport), `实际=${show(dec(dReport))}`)
  check(CAT.MISMATCH, '3S-5h',
    '情形① 主语不覆盖（主张说"我"，证据说"她"）不得被当成对该主张的反向',
    !dSubj?.__err && !isAdverse(dSubj), `实际=${show(dec(dSubj))}`)
}

// ════════════════════════════════════════════════════════════════════
// 9. 要求 6：明确矛盾 → uncertain / mixed_evidence（裁决 2 之后的**同证据内**口径）
//    §二：`unresolved_contradiction` = 「存在未解决的实质矛盾」。
//    ⚠️ 人类裁决 2（2026-11-10 23:5x）取消了"否定优先"，并把两类分开：
//      · **同一证据内**既有实际支持片段、又有反向片段（显式否定或方向相反）→ `mixed_evidence`；
//      · **只有**反向、没有支持 → `irrelevant` + `ADVERSE_ONLY`（3S-5f / 3S-H6）；
//      · **跨证据**同范围冲突 → 才用 `unresolved_contradiction`（3S-H5，本轮**待实现**）。
//    本节夹具是"同一证据内 gist 支持 + detail 明确否定"，因此期望值 = uncertain/mixed_evidence。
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
    `前置 + 状态：同一证据内既有支持片段又有明确否定片段（覆盖率 ${show(r)} > hi）→ status 必须是 uncertain（支持与反向并存不得被当支持，矛盾未解不得判 valid）`,
    Number.isFinite(r) && r > HI && dc?.status === ST.UNCERTAIN,
    `ratio=${show(r)} 实际=${show(dec(dc))}`)
  eq(CAT.GAP, '3S-6c',
    '同一证据内"支持片段 + 明确否定片段"→ reason 必须是 mixed_evidence（裁决 2：同一证据内的支持+反向 = 混合证据；unresolved_contradiction 留给跨证据冲突）',
    dc?.reason, UR.MIXED_EVIDENCE)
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
  seed(db, 'archived_ok', MEM_R75, '', { status: 'archived' })   // 3S-7n：归档但正文完整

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
  // ── 人类新要求（E-3 情形② / §七.7 R1 补充）：`source_uncertain` 与**相似度无关** ──
  // 情形②的定义是"正文可读、来源链不可核验"——它与"词面像不像"是两个维度：
  //   · r > hi（本例 1.0，词面完全一致）也必须 uncertain/source_uncertain，**不得** valid；
  //   · r < lo（本例 0.25）也不得退化成 irrelevant（3S-7g 已锁）。
  // 对照 3S-7m 证明差异来自"来源标记"这一个变量（同一条证据、不给标记就 valid）。
  const dHiSrc = evalRef(db, CL, 'okbody', { sourceReliability: 'unverified' })
  const dHiNoSrc = evalRef(db, CL, 'okbody')
  const rHiSrc = relOf(CL, MEM_R75)
  check(CAT.MISMATCH, '3S-7l',
    `source_uncertain 与相似度无关：同一条 claim、证据词面 r=${show(rHiSrc)}（> hi）+ sourceReliability='unverified' → 必须 uncertain/source_uncertain，**不得** valid`,
    Number(rHiSrc) > HI && dHiSrc?.status === ST.UNCERTAIN && dHiSrc?.reason === UR.SOURCE_UNCERTAIN,
    `ratio=${show(rHiSrc)} 实际=${show(dec(dHiSrc))}`)
  check(CAT.MISMATCH, '3S-7m',
    '对照：同一条证据、不给 sourceReliability → valid（证明 3S-7l 的差异只来自"来源标记"，不是相似度）',
    dHiNoSrc?.status === ST.VALID, `实际=${show(dec(dHiNoSrc))}`)
  // ── §七 第 13 条（R1 新增）：`archived` 正文完整可读时**正常参与评估**，不得因归档降级 ──
  const dArch = evalRef(db, CL, 'archived_ok')
  check(CAT.MISMATCH, '3S-7n',
    '归档记忆（archived）正文完整可读 → 正常参与评估：r=0.75 应判 valid，且 refreshRefs 的 count 计入 1（归档 ≠ 失效）',
    dArch?.status === ST.VALID
    && (() => { const r = refresh(db, CL, [], [{ memory_id: 'archived_ok' }], { at: iso(T_A) }); return Number(r?.count) === 1 })(),
    `evaluateRef=${show(dec(dArch))}`)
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
  // ── §七 第 14 条（R1 新增）/ §十二：**来源身份粘性**与"本次评估"分离 ──
  // 旧记录重评之后：evaluation_origin 仍是 legacy_binary（粘性，不得被普通 maintain 改写），
  // current_evaluation 是 three_state（本次由三态算法产出）。decision_model 只作 evaluation_origin 的别名。
  check(CAT.MISMATCH, '3S-8g',
    '旧记录重评后：evaluation_origin === legacy_binary（粘性，普通维护不得改写成 three_state）、current_evaluation === three_state，且 decision_model ≡ evaluation_origin（别名不得各说一套）',
    lvRec?.evaluation_origin === 'legacy_binary'
    && lvRec?.current_evaluation === 'three_state'
    && lvRec?.decision_model === lvRec?.evaluation_origin,
    show({ origin: lvRec?.evaluation_origin ?? '(缺)', current: lvRec?.current_evaluation ?? '(缺)', alias: lvRec?.decision_model ?? '(缺)' }))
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

  // 幂等的强形式：不只是"条数不变"，而是**已有条目逐条不变**（历史只能追加，不得改写/抹字段）。
  // ⚠️ 口径说明（判据作者的归属判断）：
  //   · "第一次把缺的字段**补写上去**、第二次起稳定" = 补齐，本判据不算红（下面 10h 比的是**第二次之后**的两次）；
  //   · "上一轮写进去的字段在下一轮被**抹掉**" = 改写历史 = 红（那不是补齐，方向相反）。
  //   实测（commit 69308b3）：maintain 写入的历史条目带 algorithm_version，再跑一次 maintain 时
  //   该字段被归一化丢掉（claims.js:400-410 的 map 只保留 at/from/to/status/reason/trigger），
  //   所以下面是"第二次之后"的比较 —— 仍然红，那就不是补齐问题。
  api['memory.maintain'](T_A + 4 * HOUR, {})   // 先跑一次让"补齐"发生（如果有）
  check(CAT.MISMATCH, '3S-10h',
    '同一逻辑时刻再跑一次 maintain（此刻已非首次）→ 引用记录逐字节不变：status_history 已有条目**逐条不变**、last_checked_at 不随墙钟漂移（幂等的强形式）',
    (() => {
      const a = JSON.stringify(refsNow())
      api['memory.maintain'](T_A + 4 * HOUR, {})
      const b = JSON.stringify(refsNow())
      return a === b
    })(),
    (() => {
      const before = refsNow()[0]?.status_history ?? []
      api['memory.maintain'](T_A + 4 * HOUR, {})
      const after = refsNow()[0]?.status_history ?? []
      const diffs = []
      for (let i = 0; i < Math.max(before.length, after.length); i += 1) {
        const x = JSON.stringify(before[i]); const y = JSON.stringify(after[i])
        if (x !== y) diffs.push(`#${i} 前=${x} 后=${y}`)
      }
      return diffs.length ? diffs.join(' ｜ ') : `(history 无差异) last_checked_at=${show(refsNow()[0]?.last_checked_at)}`
    })())
  check(CAT.MISMATCH, '3S-10i',
    'A-151：encode / maintain 写入的每条历史条目都必须带 algorithm_version，且**重跑后仍在该条目上**（算法版本是审计依据，不能被下一次归一化抹掉；`migration` 起点是合成标记，豁免）',
    (() => {
      const h = refsNow()[0]?.status_history ?? []
      const evaluated = h.filter((x) => ['encode', 'maintain'].includes(String(x?.trigger)))
      return evaluated.length > 0 && evaluated.every((x) => typeof x?.algorithm_version === 'string' && x.algorithm_version.length > 0)
    })(),
    show((refsNow()[0]?.status_history ?? []).map((x) => `${x.trigger}:av=${x.algorithm_version ?? '(缺)'}`)))
}

// ════════════════════════════════════════════════════════════════════
// 14. 人类裁决 1（三字段分离）+ 裁决 2（取消"否定优先"）：逐条落地
//   三个维度**不得挤进一个枚举**：
//     · decision_state     —— 权威关联性结果（valid | irrelevant | uncertain | null）
//     · evaluation_status  —— 是否具备评估条件（evaluable | not_evaluable）
//     · evaluation_origin  —— 历史来源身份（three_state | legacy_binary，粘性）
//     · status             —— **兼容别名**（= decision_state；not_evaluable/unavailable/invalid 时为内部值），
//                            不得当成第二套真相
//   约束（人类原文）：not_evaluable 时 decision_state 必须为 null；不得伪装成 irrelevant/uncertain；
//   不进三态分类统计、不进误激活/漏激活分母，但必须单独报告数量/比例/排除原因。
//   期望值只来自人类原文，不来自对实现的观察。
// ════════════════════════════════════════════════════════════════════
{
  const db = freshDb()
  seed(db, 'h_not_eval', '', '')                              // 正文不可读 → not_evaluable
  seed(db, 'h_deleted', MEM_R75, '', { status: 'deleted' })    // 引用不可用
  seed(db, 'h_valid', MEM_R75)
  seed(db, 'h_irr', MEM_R0, '还买了猫粮')
  seed(db, 'h_unc', MEM_R50)
  const dNe = evalRef(db, CL, 'h_not_eval')
  const dDel = evalRef(db, CL, 'h_deleted')
  const dGhost = evalRef(db, CL, 'h_never_existed')
  const dVal = evalRef(db, CL, 'h_valid')
  const dIrr = evalRef(db, CL, 'h_irr')
  const dUnc = evalRef(db, CL, 'h_unc')

  // ── 第 1 款：not_evaluable ⇒ decision_state **必须** null ──
  check(CAT.MISSING, '3S-H1',
    `裁决1-①：not_evaluable（正文不可读，status=${show(dNe?.status)}）时 decision_state **必须 === null** —— 不得回填 irrelevant/uncertain 冒充"关联性结论"`,
    !dNe?.__err && dNe?.status === ST.NOT_EVALUABLE && dNe?.evaluation_status === ES.NOT_EVALUABLE && dNe?.decision_state === null,
    `实际=${show({ status: dNe?.status, reason: dNe?.reason, decision_state: dNe?.decision_state, evaluation_status: dNe?.evaluation_status })}`)

  // ── 第 2 款：not_evaluable **不得**被转换成 irrelevant / uncertain ──
  check(CAT.MISSING, '3S-H2',
    '裁决1-②：not_evaluable **不得**被转换成 irrelevant 或 uncertain —— 三者必须同时成立：evaluation_status === not_evaluable、decision_state === null、status（兼容字段）**不等于三态任一**（缺一即"无法评估"被塞进了三态分类）',
    !dNe?.__err
    && dNe?.evaluation_status === ES.NOT_EVALUABLE
    && dNe?.decision_state === null
    && !THREE_STATE.includes(String(dNe?.status)),
    `实际=${show({ evaluation_status: dNe?.evaluation_status, decision_state: dNe?.decision_state, status: dNe?.status })}`)

  // ── 第 3 款：兼容字段 status 与 evaluation_status **不得冲突**（双向，六种状态全验）──
  const SIX = [
    ['not_evaluable', dNe], ['unavailable', dDel], ['invalid', dGhost],
    ['valid', dVal], ['irrelevant', dIrr], ['uncertain', dUnc],
  ]
  const conflict = SIX.filter(([, d]) => {
    if (!d || d.__err) return true
    const es = String(d.evaluation_status ?? '')
    if (![ES.EVALUABLE, ES.NOT_EVALUABLE].includes(es)) return true
    if (es === ES.EVALUABLE) {
      // 可评估 ⇒ decision_state 必须是三态之一，且兼容别名与之相等
      return d.decision_state === null || !THREE_STATE.includes(String(d.decision_state)) || String(d.status) !== String(d.decision_state)
    }
    // 不可评估 ⇒ decision_state 必须 null，且 compatibility status 不得是三态
    return d.decision_state !== null || THREE_STATE.includes(String(d.status))
  })
  check(CAT.MISMATCH, '3S-H3',
    `裁决1-③：兼容字段 status 与 evaluation_status **不得冲突**（双向）：evaluable ⇒ status === decision_state ∈ 三态；not_evaluable ⇒ decision_state === null **且** status 不得是 valid/irrelevant/uncertain（六种状态逐一验，缺一支就说明"compat 别名被当成第二套真相"）`,
    conflict.length === 0,
    show({ 冲突: conflict.map(([k, d]) => [k, d?.status, d?.decision_state, d?.evaluation_status]), 全量: SIX.map(([k, d]) => [k, d?.status, d?.decision_state, d?.evaluation_status]) }))

  // ── 第 4 款：同一证据内支持 + 反向并存 → uncertain / mixed_evidence（两种形态各一条）──
  seed(db, 'h_mixed_neg', CL, '我没有耐心')                    // gist 支持 + detail 显式否定
  seed(db, 'h_mixed_dir', MEM_DIR_SAME, MEM_DIR_CONFLICT)      // gist 支持 + detail 方向相反
  const dMn = evalRef(db, CL, 'h_mixed_neg')
  const dMd = evalRef(db, DIR, 'h_mixed_dir')
  check(CAT.MISMATCH, '3S-H4',
    '裁决2-①：**同一证据内**既有实际支持片段、又有反向片段 → uncertain + mixed_evidence —— 两条夹具形态不同（显式否定 / 方向相反）**必须都成立**，只满足一种说明分类仍按旧口径',
    [dMn, dMd].every((d) => !d?.__err && d?.status === ST.UNCERTAIN && d?.reason === UR.MIXED_EVIDENCE),
    show([dec(dMn), dec(dMd)]))

  // ── 第 5 款：**跨证据**同范围冲突 → uncertain / unresolved_contradiction ──
  // 状态变更（2026-11-11）：实现已补 `resolveCrossEvidence`（范围 = 同一 claim 的引用集合），
  // 原先的"缺口跳过 + tripwire"按设计翻成**正向硬断言**；本节按人类给的 7 条要求逐条落地。
  seed(db, 'h_x_pos', CL)                 // 支持证据 → 单条判定 valid
  seed(db, 'h_x_neg', '我没有耐心')        // 同范围、同主语的明确反向证据 → 单条判定 irrelevant/ADVERSE_ONLY
  const cross1 = refresh(db, CL, [], [{ memory_id: 'h_x_pos' }, { memory_id: 'h_x_neg' }], { at: iso(T_A) })
  const xRefs = cross1?.__err ? [] : (cross1?.refs ?? [])
  const xTrace = cross1?.__err ? [] : (cross1?.cross_evidence_trace ?? [])
  const xPos = xRefs.find((r) => String(r?.memory_id) === 'h_x_pos') ?? {}
  const xNeg = xRefs.find((r) => String(r?.memory_id) === 'h_x_neg') ?? {}
  const traceVerdicts = (t) => (Array.isArray(t) ? t.map((x) => String(x?.verdict ?? '')) : [])
  // ① 同 claim + 同 context_category（都未标 ⇒ 同一适用范围）+ 一支持一反向 → 反向那条 uncertain/unresolved_contradiction
  check(CAT.MISSING, '3S-H5',
    '裁决2-③：同一 claim、同一适用范围（context_category 都未标）、一条支持 + 一条明确反向 → **反向那条**转发 uncertain + unresolved_contradiction（三字段同步：decision_state=uncertain、evaluation_status=evaluable、status=uncertain），支持那条保持 valid',
    !cross1?.__err
    && String(xNeg?.status) === ST.UNCERTAIN
    && String(xNeg?.reason) === UR.UNRESOLVED_CONTRADICTION
    && String(xNeg?.decision_state) === ST.UNCERTAIN
    && String(xNeg?.evaluation_status) === 'evaluable'
    && String(xPos?.status) === ST.VALID && String(xPos?.reason ?? 'null') === 'null',
    cross1?.__err ? `refreshRefs 抛错：${cross1.__err}` : show({ 支持: dec(xPos), 反向: dec(xNeg), ds: xNeg?.decision_state, trace: xTrace }))

  // ② context_category **不同** → 不同适用范围可同时成立，**不得**判矛盾
  const cross2 = refresh(db, CL, [
    { memory_id: 'h_x_pos', status: ST.VALID, reason: null, context: { claim_scope: null, context_category: '工作', source_reliability: null } },
    { memory_id: 'h_x_neg', status: ST.IRRELEVANT, reason: ADVERSE_ONLY, context: { claim_scope: null, context_category: '家务', source_reliability: null } },
  ], [], { at: iso(T_A + HOUR) })
  const yRefs = cross2?.__err ? [] : (cross2?.refs ?? [])
  const yNeg = yRefs.find((r) => String(r?.memory_id) === 'h_x_neg') ?? {}
  check(CAT.MISMATCH, '3S-H5b',
    '裁决2-③ 排除项①：两条证据的 context_category **不同**（工作 / 家务）→ 不同情境可同时成立，**不得**判跨证据矛盾（反向那条仍是 irrelevant/ADVERSE_ONLY），且 trace 必须记 different_scope_not_contradiction（判定理由可审计，不是"悄悄没判"）',
    !cross2?.__err
    && String(yNeg?.status) === ST.IRRELEVANT && String(yNeg?.reason) === ADVERSE_ONLY
    && traceVerdicts(cross2?.cross_evidence_trace).includes('different_scope_not_contradiction')
    && !traceVerdicts(cross2?.cross_evidence_trace).includes('contradiction_marked'),
    cross2?.__err ? `refreshRefs 抛错：${cross2.__err}` : show({ 反向: dec(yNeg), trace: cross2?.cross_evidence_trace }))

  // ③ 反向那条**来源不可核验**（source_reliability=unverified）→ 不得强行判矛盾
  const cross3 = refresh(db, CL, [
    { memory_id: 'h_x_pos', status: ST.VALID, reason: null, context: { claim_scope: null, context_category: '工作', source_reliability: null } },
    { memory_id: 'h_x_neg', status: ST.IRRELEVANT, reason: ADVERSE_ONLY, context: { claim_scope: null, context_category: '工作', source_reliability: 'unverified' } },
  ], [], { at: iso(T_A + 2 * HOUR) })
  const zRefs = cross3?.__err ? [] : (cross3?.refs ?? [])
  const zNeg = zRefs.find((r) => String(r?.memory_id) === 'h_x_neg') ?? {}
  check(CAT.MISMATCH, '3S-H5c',
    '裁决2-③ 排除项②：反向那条 `context.source_reliability = "unverified"` → **不得**判跨证据矛盾（来源不可核验的事实不足以推翻支持事实），trace 必须记 source_unverified_not_contradiction',
    !cross3?.__err
    && String(zNeg?.status) === ST.IRRELEVANT && String(zNeg?.reason) === ADVERSE_ONLY
    && traceVerdicts(cross3?.cross_evidence_trace).includes('source_unverified_not_contradiction')
    && !traceVerdicts(cross3?.cross_evidence_trace).includes('contradiction_marked'),
    cross3?.__err ? `refreshRefs 抛错：${cross3.__err}` : show({ 反向: dec(zNeg), trace: cross3?.cross_evidence_trace }))

  // ④ 反向那条是**同一事件转述**（fact_identity.independence_status='same_event_restatement'）→ 不得判矛盾
  //    ✅ 已升级为**端到端**：commit 2b4f90d 把 `fact_identity` 落库（refs.push 里 `raw.fact_identity ?? null`），
  //    这条规则不再只活在单元层。链路：memory.encode 传 evidence_refs（带 fact_identity）
  //      → 落库 → memory.maintain 按库里记录重评 → 读回 evidence_refs → 断言"没被判矛盾"且 fact_identity 仍在。
  const dbFi = freshDb()
  const apiFi = APIMOD.createApi({ db: dbFi })
  seed(dbFi, 'h_fi_pos', CL)
  seed(dbFi, 'h_fi_neg', '我没有耐心')
  const fiErr = (() => {
    try {
      apiFi['memory.encode']({
        gist: CL, text: CL, selfClaim: CL,
        evidence_refs: [
          { memory_id: 'h_fi_pos' },
          { memory_id: 'h_fi_neg', fact_identity: { independence_status: 'same_event_restatement' } },
        ],
      }, { timestamp: iso(T_A), idempotency_key: 'k_h5d' }, {})
      return null
    } catch (e) { return String(e?.message ?? e) }
  })()
  const fiRefsAfterEncode = (() => {
    try { return JSON.parse(String(dbFi.prepare('SELECT evidence_refs FROM self_claims').get()?.evidence_refs ?? '[]')) } catch { return [] }
  })()
  const fiNegEnc = fiRefsAfterEncode.find((r) => String(r?.memory_id) === 'h_fi_neg') ?? {}
  const fiMaintErr = (() => { try { apiFi['memory.maintain'](T_A + HOUR, {}); return null } catch (e) { return String(e?.message ?? e) } })()
  const fiRefs = (() => {
    try { return JSON.parse(String(dbFi.prepare('SELECT evidence_refs FROM self_claims').get()?.evidence_refs ?? '[]')) } catch { return [] }
  })()
  const fiPos = fiRefs.find((r) => String(r?.memory_id) === 'h_fi_pos') ?? {}
  const fiNeg = fiRefs.find((r) => String(r?.memory_id) === 'h_fi_neg') ?? {}
  check(CAT.MISSING, '3S-H5d',
    '裁决2-③ 排除项③（**端到端·落库**）：反向那条带 `fact_identity.independence_status === "same_event_restatement"`（同一事件的转述，不是独立来源）→ 经 encode 落库、maintain 按库记录重评、读回 evidence_refs 后：**不得**判跨证据矛盾（仍是 irrelevant/ADVERSE_ONLY、无 cross_evidence、decision_state 不是 uncertain），`fact_identity` 必须随引用**落库**（否则这条规则在生产路径不可达），支持那条仍 valid',
    fiErr === null && fiMaintErr === null
    && String(fiNegEnc?.fact_identity?.independence_status) === 'same_event_restatement'
    && String(fiNeg?.status) === ST.IRRELEVANT && String(fiNeg?.reason) === ADVERSE_ONLY
    && fiNeg?.cross_evidence === undefined && String(fiNeg?.decision_state ?? '') !== ST.UNCERTAIN
    && String(fiNeg?.fact_identity?.independence_status) === 'same_event_restatement'
    && String(fiPos?.status) === ST.VALID,
    fiErr || fiMaintErr ? `抛错：${fiErr ?? fiMaintErr}` : show({ 落库后: fiRefsAfterEncode.map((r) => [r.memory_id, r.status, r.fact_identity ?? '(缺)']), maintain后: fiRefs.map((r) => [r.memory_id, r.status, r.reason, r.decision_state ?? '-', r.fact_identity?.independence_status ?? '(缺)']) }))

  // ④b trace 条目（trace 只在 refreshRefs 出参里，不落库 → 用同一入参形状的纯函数调用补这一半）
  const fiExisting = [
    { memory_id: 'h_fi_pos', status: ST.VALID, reason: null, context: { claim_scope: null, context_category: null, source_reliability: null }, fact_identity: null },
    { memory_id: 'h_fi_neg', status: ST.IRRELEVANT, reason: ADVERSE_ONLY, context: { claim_scope: null, context_category: null, source_reliability: null }, fact_identity: { independence_status: 'same_event_restatement' } },
  ]
  const fiTrace = refresh(dbFi, CL, fiExisting, [], { at: iso(T_A + 2 * HOUR) })
  const fiTraceNeg = (fiTrace?.__err ? [] : (fiTrace?.refs ?? [])).find((r) => String(r?.memory_id) === 'h_fi_neg') ?? {}
  check(CAT.MISMATCH, '3S-H5d2',
    '裁决2-③ 排除项③ 的**可审计理由**：同一事件转述那一对必须在 `cross_evidence_trace` 里留 `same_fact_not_contradiction`（不是"悄悄没判矛盾"——trace 是判定过程的一部分），且不得出现 contradiction_marked',
    !fiTrace?.__err
    && traceVerdicts(fiTrace?.cross_evidence_trace).includes('same_fact_not_contradiction')
    && !traceVerdicts(fiTrace?.cross_evidence_trace).includes('contradiction_marked')
    && String(fiTraceNeg?.status) === ST.IRRELEVANT && String(fiTraceNeg?.reason) === ADVERSE_ONLY,
    fiTrace?.__err ? `refreshRefs 抛错：${fiTrace.__err}` : show({ 反向: dec(fiTraceNeg), trace: fiTrace?.cross_evidence_trace }))

  // ⑤ 只有反向、没有支持（单条）→ 仍 irrelevant/ADVERSE_ONLY，**不得**被跨证据层改成矛盾
  const cross5 = refresh(db, CL, [], [{ memory_id: 'h_x_neg' }], { at: iso(T_A + 3 * HOUR) })
  const wRefs = cross5?.__err ? [] : (cross5?.refs ?? [])
  const wNeg = wRefs.find((r) => String(r?.memory_id) === 'h_x_neg') ?? {}
  check(CAT.MISMATCH, '3S-H5e',
    '裁决2 边界：只有反向、没有支持事实（单条引用）→ 仍必须是 irrelevant + ADVERSE_ONLY（**不得**因为没有比较对手就被改成矛盾），count = 0，且 trace 里没有任何 contradiction_marked',
    !cross5?.__err
    && String(wNeg?.status) === ST.IRRELEVANT && String(wNeg?.reason) === ADVERSE_ONLY
    && Number(cross5?.count) === 0
    && !traceVerdicts(cross5?.cross_evidence_trace).includes('contradiction_marked'),
    cross5?.__err ? `refreshRefs 抛错：${cross5.__err}` : show({ 反向: dec(wNeg), count: cross5?.count, trace: cross5?.cross_evidence_trace }))

  // ⑤b 缺参守卫：`fact_identity` 缺参（null）**不得**被当成"同一事实"
  //    人类裁决口径："如实缺参"不等于"已知是同一事件"——缺参时该判的矛盾必须照判，
  //    否则只要上游不传 fact_identity 就能把全部矛盾"洗白"（把"未知"当"同一事实"）。
  const missGuard = refresh(db, CL, [], [{ memory_id: 'h_x_pos' }, { memory_id: 'h_x_neg' }], { at: iso(T_A + 4 * HOUR) })
  const mgRefs = missGuard?.__err ? [] : (missGuard?.refs ?? [])
  const mgNeg = mgRefs.find((r) => String(r?.memory_id) === 'h_x_neg') ?? {}
  check(CAT.MISMATCH, '3S-H5i',
    '缺参守卫：`fact_identity` 缺参时**必须**如实落 `null`（不得编造 independence_status），且**不得**触发 same_fact_not_contradiction —— 同范围支持+反向仍要判矛盾（reason=unresolved_contradiction、带 cross_evidence），trace 里不得出现 same_fact_not_contradiction',
    !missGuard?.__err
    && mgRefs.length === 2
    && mgRefs.every((r) => Object.prototype.hasOwnProperty.call(r, 'fact_identity') && r.fact_identity === null)
    && String(mgNeg?.status) === ST.UNCERTAIN
    && String(mgNeg?.reason) === UR.UNRESOLVED_CONTRADICTION
    && mgNeg?.cross_evidence?.verdict === 'same_scope_unresolvable_conflict'
    && !traceVerdicts(missGuard?.cross_evidence_trace).includes('same_fact_not_contradiction'),
    missGuard?.__err ? `refreshRefs 抛错：${missGuard.__err}` : show({ 反向: dec(mgNeg), fact_identity: mgRefs.map((r) => [r.memory_id, r.fact_identity ?? '(字段缺)']), trace: missGuard?.cross_evidence_trace }))

  // ⑥ 可追溯性：判定为矛盾时必须带完整结构 + status_history 追加 cross_evidence 条目（含算法版本）
  const ce = xNeg?.cross_evidence ?? {}
  const ceHist = (Array.isArray(xNeg?.status_history) ? xNeg.status_history : []).filter((h) => String(h?.trigger) === 'cross_evidence')
  check(CAT.MISMATCH, '3S-H5g',
    '裁决2-③ 可追溯性：判为矛盾的反向引用必须带 cross_evidence.{compared_with, scope, verdict, support_ref, adverse_ref, basis} 六个字段（verdict=same_scope_unresolvable_conflict），且 status_history 里追加 `trigger === "cross_evidence"` 的条目（from=irrelevant→to=uncertain，并带 algorithm_version）—— 只给一个字符串等于不可审计',
    ['compared_with', 'scope', 'verdict', 'support_ref', 'adverse_ref', 'basis'].every((k) => ce?.[k] !== undefined)
    && String(ce?.verdict) === 'same_scope_unresolvable_conflict'
    && same(ce?.compared_with, ['h_x_pos', 'h_x_neg'])
    && String(ce?.support_ref) === 'h_x_pos' && String(ce?.adverse_ref) === 'h_x_neg'
    && ceHist.length === 1
    && String(ceHist[0]?.from) === ST.IRRELEVANT && String(ceHist[0]?.to) === ST.UNCERTAIN
    && typeof ceHist[0]?.algorithm_version === 'string' && ceHist[0].algorithm_version.length > 0,
    show({ cross_evidence: ce, crossHist: ceHist }))

  // ⑦ count 一致性：被判矛盾的引用**不计入** evidence_count
  const cross7 = (() => {
    const d7 = freshDb()
    for (const id of ['h_c1', 'h_c2', 'h_c3']) seed(d7, id, MEM_R75)
    seed(d7, 'h_cneg', '我没有耐心')
    return refresh(d7, CL, [], ['h_c1', 'h_c2', 'h_c3', 'h_cneg'].map((memory_id) => ({ memory_id })), { at: iso(T_A) })
  })()
  const c7Refs = cross7?.__err ? [] : (cross7?.refs ?? [])
  const c7Neg = c7Refs.find((r) => String(r?.memory_id) === 'h_cneg') ?? {}
  check(CAT.MISMATCH, '3S-H5h',
    '裁决2-③ count 一致：3 条支持 + 1 条被判矛盾的引用 → evidence_count = 3（矛盾那条 decision_state=uncertain **不计入**；若 number 变 4 = 矛盾证据被当成支持，变 2 = 矛盾把支持也拖下水）',
    !cross7?.__err
    && Number(cross7?.count) === 3
    && String(c7Neg?.decision_state) === ST.UNCERTAIN
    && c7Refs.filter((r) => String(r?.decision_state ?? r?.status) === ST.VALID).length === 3,
    cross7?.__err ? `refreshRefs 抛错：${cross7.__err}` : show({ count: cross7?.count, refs: c7Refs.map((r) => `${r.memory_id}:${r.decision_state ?? r.status}/${r.reason}`) }))

  // ── 第 6 款：只有反向、没有支持 → **不得** mixed_evidence ──
  seed(db, 'h_adv_only', '我没有耐心')
  const dAo = evalRef(db, CL, 'h_adv_only')
  check(CAT.MISMATCH, '3S-H6',
    `裁决2-②：只有明确反向、**没有**支持事实 → reason **不得**是 mixed_evidence（也**不得**是 unresolved_contradiction）；必须是 irrelevant + reason=${ADVERSE_ONLY}（本条锁 status=irrelevant 且 reason 恰为 ADVERSE_ONLY）`,
    !dAo?.__err
    && dAo?.status === ST.IRRELEVANT
    && dAo?.reason === ADVERSE_ONLY
    && dAo?.reason !== UR.MIXED_EVIDENCE
    && dAo?.reason !== UR.UNRESOLVED_CONTRADICTION,
    `实际=${show(dec(dAo))}`)

  // ── 第 7 款：时间/情境范围**可区分**的正反事实 → 不得仅凭表面冲突判 unresolved_contradiction ──
  const SCOPED_MEM = '我周一到周五很有耐心，但周末没有耐心'
  seed(db, 'h_scoped', CL, SCOPED_MEM)
  const dSc = evalRef(db, CL, 'h_scoped')
  const frSc = (() => { try { return C.fragmentRelation(CL, `${CL}\n${SCOPED_MEM}`) } catch (e) { return { __err: String(e?.message ?? e) } } })()
  check(CAT.MISMATCH, '3S-H7',
    '裁决2-②补充：时间/情境范围**可区分**的正反事实（"周一到周五很有耐心 / 周末没有耐心"）**不得**仅凭表面冲突判 unresolved_contradiction（前置：该证据里确实**并存**支持片段与反向片段，否则这条测的是空的）',
    !frSc?.__err && Number(frSc?.support) > 0 && Number(frSc?.negation) > 0
    && !dSc?.__err && String(dSc?.reason ?? '') !== UR.UNRESOLVED_CONTRADICTION,
    `fragments=${show(frSc)} 实际=${show(dec(dSc))}`)

  // ── 第 8 款：取消无条件否定优先 —— 支持片段不得被反向片段简单覆盖 ──
  seed(db, 'h_priority', CL, '我没有耐心')   // 支持片段 + 反向片段（同一证据）
  const dPri = evalRef(db, CL, 'h_priority')
  check(CAT.MISMATCH, '3S-H8',
    `裁决2（取消"否定优先"）：同一证据内"支持片段 + 反向片段"不得被反向片段简单覆盖 —— 结果必须是 uncertain/${UR.MIXED_EVIDENCE}，**不得**是 irrelevant/${ADVERSE_ONLY}（"见了否定就判矛盾/判无关、不看有没有支持事实"正是被取消的旧口径）`,
    !dPri?.__err
    && dPri?.status === ST.UNCERTAIN
    && dPri?.reason === UR.MIXED_EVIDENCE
    && dPri?.status !== ST.IRRELEVANT
    && dPri?.reason !== ADVERSE_ONLY,
    `实际=${show(dec(dPri))}`)

  // ── 第 9 款：原因码 / facts 片段（fragments）/ 主原因 **自洽** ──
  // 实现只给**单一** reason，因此按人类允许的第二种判法：断言出参 fragments 与原因码互相自洽，
  // 且"主原因"是单一非空字符串（不得靠多原因并列含糊过去）。
  const FR = (claimText, memText) => { try { return C.fragmentRelation(claimText, memText) } catch (e) { return { __err: String(e?.message ?? e) } } }
  const H9 = [
    ['只有反向', dAo, FR(CL, '我没有耐心')],
    ['支持+反向（否定型）', dMn, FR(CL, `${CL}\n我没有耐心`)],
    ['支持+反向（方向型）', dMd, FR(DIR, `${MEM_DIR_SAME}\n${MEM_DIR_CONFLICT}`)],
  ].map(([k, d, fr]) => {
    if (!d || d.__err || !fr || fr.__err) return { k, ok: false, why: '缺出参（抛错/未返回）' }
    const echo = JSON.stringify(d.fragments ?? null)
    const recomputed = JSON.stringify(fr ?? null)
    const reasonOk = d.reason === ADVERSE_ONLY
      ? (fr.verdict === 'adverse_only' && Number(fr.support) === 0 && Number(fr.negation) >= 1)
      : d.reason === UR.MIXED_EVIDENCE
        ? (fr.verdict === 'mixed' && Number(fr.support) >= 1 && (Number(fr.negation) >= 1 || Number(fr.dirConflict) >= 1))
        : false
    const mainReasonOk = typeof d.reason === 'string' && d.reason.length > 0 && !String(d.reason).includes(',') && !String(d.reason).includes('|')
    return { k, ok: echo === recomputed && reasonOk && mainReasonOk, why: show({ reason: d.reason, fragments: d.fragments, recomputed: fr }) }
  })
  check(CAT.MISMATCH, '3S-H9',
    '裁决2-④（一致性）：原因码、事实片段（fragments）与**主原因**必须自洽 —— 同一入参重算 fragmentRelation 与决策出参里的 fragments 逐字段相等；且 reason=ADVERSE_ONLY ⇒ verdict=adverse_only/support=0/negation≥1，reason=mixed_evidence ⇒ verdict=mixed/support≥1 且（negation≥1 或 dirConflict≥1）；主原因必须是**单一非空**字符串',
    H9.every((x) => x.ok),
    show(H9.map((x) => [x.k, x.ok, x.why])))

  // ── 第 10 款（裁决 1 的"必须单独报告"）：not_evaluable 的数量/比例/排除原因可单独报告 ──
  const rep = (() => {
    const r = refresh(db, CL, [], [{ memory_id: 'h_valid' }, { memory_id: 'h_not_eval' }], { at: iso(T_A) })
    if (r?.__err) return { __err: r.__err }
    const refs = Array.isArray(r?.refs) ? r.refs : []
    const excluded = refs.filter((x) => String(x?.status ?? '') === ST.NOT_EVALUABLE)
    const dsOf = (s) => { try { return C.toAuthoritative(s)?.decision_state } catch { return undefined } }
    return {
      count: Number(r?.count),
      total: refs.length,
      excluded: excluded.length,
      ratio: refs.length ? excluded.length / refs.length : null,
      reasons: excluded.map((x) => x?.reason),
      excludedDecisionStates: excluded.map((x) => dsOf(x?.status)),
      excludedInCount: excluded.filter((x) => x?.status === ST.VALID).length,
    }
  })()
  check(CAT.MISSING, '3S-H10',
    '裁决1（"必须单独报告数量/比例/排除原因"）：1 条 valid + 1 条 not_evaluable 的引用集合里，not_evaluable 必须**可被单独数出来**（excluded=1、比例=0.5、原因=TEXT_UNREADABLE 保留），同时**不进** evidence_count（count=1）且其 decision_state 为 null —— "排除分母"≠"静默消失"',
    !rep.__err && rep.count === 1 && rep.total === 2 && rep.excluded === 1
    && Math.abs(Number(rep.ratio) - 0.5) < 1e-12
    && rep.reasons.every((x) => x === 'TEXT_UNREADABLE')
    && rep.excludedDecisionStates.every((x) => x === null)
    && rep.excludedInCount === 0,
    show(rep))
}

// ════════════════════════════════════════════════════════════════════
// 15. lo / hi **±0.05 六点夹具**（人类验收阻塞项）
//   旧夹具只有 0 / 0.25 / 0.5 / 0.75 / 1（步长 0.25）：阈值整体挪 0.05 时**行为断言零红**，
//   等于"边界语义"根本没被守住（3S-2 只靠注入精确值，不检验**默认**常量是否被挪动）。
//   做法：用一条 21 字 / 20 个互不相同 bigram 的句子，证据取它的前 k+1 个字 ⇒ 覆盖率**恰好 k/20**，
//   于是 0.30 / 0.35 / 0.40 / 0.55 / 0.60 / 0.65 六个点能精确造出（0.05 一格）。
//   ⚠️ 六个比例是**固定夹具基线**（= 2026-11-11 的 lo-0.05 / lo / lo+0.05 / hi-0.05 / hi / hi+0.05），
//      而**不是**跟着 LO/HI 现算 —— 否则夹具会跟着常量一起漂，0.05 敏感度归零（本条第一版的真实教训：
//      lo 从 0.35 改到 0.40 时只有文档锚 3S-0d 红、6 条行为断言全绿 = 假判据）。
//      3S-T0 因此额外把"夹具基线 ≡ 当前导出常量"作为一个**可失败的锚**锁住：常量改动属正当（§四 未批准数值），
//      但必须同步重做六点夹具并更新本行（红 → 人看消息 → 重标定），不得让夹具悄悄跟着漂。
// ════════════════════════════════════════════════════════════════════
const SPLIT_CLAIM = '春风又绿江南岸何时照我还乡山重水复柳暗花明'   // 21 字（无方向词/无否定词）
{
  const SIX_RATIOS = [0.30, 0.35, 0.40, 0.55, 0.60, 0.65]   // 固定夹具基线（不随常量漂）
  const SPLIT_N = (() => { try { return C.tokensOf(SPLIT_CLAIM).length } catch { return NaN } })()
  const sliceFor = (t) => SPLIT_CLAIM.slice(0, Math.round(t * SPLIT_N) + 1)
  const measured = SIX_RATIOS.map((t) => { try { return Number(C.relevanceOf(SPLIT_CLAIM, sliceFor(t)).ratio) } catch { return NaN } })
  const exact = SIX_RATIOS.map((t) => Math.abs(t * SPLIT_N - Math.round(t * SPLIT_N)) < 1e-6)
  check(CAT.SELF, '3S-T0',
    `六点夹具标定 + 基线锚：长句「${SPLIT_CLAIM}」必须给出 ${show(SPLIT_N)} 个互不相同的 bigram（=20，保证 0.05 一格可切），六个切片实测覆盖率必须等于固定基线 ${show(SIX_RATIOS)}（+5e-3 内），且**基线中间两点 == 当前导出常量**（lo=${show(LO)} 应 = 0.35、hi=${show(HI)} 应 = 0.60）。常量被改动（哪怕 0.05）⇒ 本条红：请按新常量重做六点夹具并更新本行，别让夹具跟着漂（§四：数值未批准，但夹具必须钉住）`,
    Number.isFinite(SPLIT_N) && SPLIT_N === 20 && exact.every(Boolean)
    && SIX_RATIOS.every((t, i) => Math.abs(measured[i] - t) < 5e-3)
    && Math.abs(LO - SIX_RATIOS[1]) < 1e-9 && Math.abs(HI - SIX_RATIOS[4]) < 1e-9,
    `tokens=${show(SPLIT_N)} 实测=${show(measured)} 基线=${show(SIX_RATIOS)} 可整除=${show(exact)} lo=${show(LO)} hi=${show(HI)}`)

  const db = freshDb()
  const ids = SIX_RATIOS.map((t, i) => { const id = `t_${i}`; seed(db, id, sliceFor(t)); return id })
  const ds = ids.map((id) => evalRef(db, SPLIT_CLAIM, id))
  const decs = ds.map(dec)
  const BELOW = `${ST.IRRELEVANT}/IRRELEVANT_EVIDENCE`
  const INBAND = `${ST.UNCERTAIN}/${UR.INSUFFICIENT_EVIDENCE}`
  const ABOVE = `${ST.VALID}/null`
  const label = ['lo-0.05', 'lo', 'lo+0.05', 'hi-0.05', 'hi', 'hi+0.05']

  eq(CAT.MISMATCH, '3S-T1', `${label[0]}（r=${show(SIX_RATIOS[0])} < lo=${show(LO)}）→ ${BELOW}（低于下界的第一支）`, decs[0], BELOW)
  eq(CAT.MISMATCH, '3S-T2', `${label[1]}（r=${show(SIX_RATIOS[1])} 应恰等于 lo）→ ${INBAND}（下界含等号；判成 irrelevant = 把闭区间写成开区间）`, decs[1], INBAND)
  eq(CAT.MISMATCH, '3S-T3', `${label[2]}（r=${show(SIX_RATIOS[2])} 比 lo 高 0.05 的量级）→ ${INBAND}（区间内）`, decs[2], INBAND)
  eq(CAT.MISMATCH, '3S-T4', `${label[3]}（r=${show(SIX_RATIOS[3])} 比 hi=${show(HI)} 低 0.05 的量级）→ ${INBAND}（区间内；判成 valid = 上界左移）`, decs[3], INBAND)
  eq(CAT.MISMATCH, '3S-T5', `${label[4]}（r=${show(SIX_RATIOS[4])} 应恰等于 hi）→ ${INBAND}（上界含等号；判成 valid = 把右端写成开区间）`, decs[4], INBAND)
  eq(CAT.MISMATCH, '3S-T6', `${label[5]}（r=${show(SIX_RATIOS[5])} 比 hi 高 0.05 的量级）→ ${ABOVE}（高于上界才 valid，且 reason=null）`, decs[5], ABOVE)
  check(CAT.MISMATCH, '3S-T7',
    '六点判定按比例**单调不减**且只在 0.05 的两处交界变档（档序 irrelevant→uncertain→valid；变档位置必须恰在 lo-0.05↔lo 与 hi↔hi+0.05 之间）—— 阈值整体挪 0.05 会让变档位置错位，这条必须红',
    (() => {
      const rank = { [ST.IRRELEVANT]: 0, [ST.UNCERTAIN]: 1, [ST.VALID]: 2 }
      const rs = ds.map((d) => (d && !d.__err ? rank[String(d.status)] : undefined))
      if (rs.some((x) => x === undefined)) return false
      const nonDecreasing = rs.every((x, i) => i === 0 || x >= rs[i - 1])
      const jumps = rs.slice(1).map((x, i) => x !== rs[i])
      return nonDecreasing && same(jumps, [true, false, false, false, true])
    })(),
    show(decs))
  check(CAT.MISMATCH, '3S-T8',
    '六点的 ratio 字段如实回填六个精确比例（0.30 / 0.35 / 0.40 / 0.55 / 0.60 / 0.65，不四舍五入到 0.25 档）——状态对但比例编造同样是错',
    same(ds.map((d) => (d?.__err ? 'ERR' : Number(d?.ratio))), SIX_RATIOS),
    `实际=${show(ds.map((d) => d?.ratio))} 期望=${show(SIX_RATIOS)}`)
}

// ════════════════════════════════════════════════════════════════════
// 16. 覆盖表自检 + 汇总（COVERAGE 定义见 §1b，3S-0a 已用它核对"每条要求都有人管"）
// ════════════════════════════════════════════════════════════════════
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

console.log('\n═══ 覆盖表（§七 要求 ↔ 断言 id；条数随文档 R1 扩写；H*/T/S 为人类裁决 1/2 与验收阻塞项）═══')
for (const [no, what, ids] of COVERAGE) console.log(` ${String(no).padStart(2)}. ${what}\n     → ${ids.join(' ')}`)
console.log(`\n═══ 按类别统计 ═══`)
for (const [cat, c] of BY_CAT) console.log(` ${cat}：${c.pass} 通过 / ${c.fail} 失败`)
console.log('\n═══ 无法判定的点（已按"实现必须显式声明/能力边界"处理）═══')
const UNDECIDED = [
  '【已关闭·R1 回写】E-8（方向相反 → `irrelevant` + `direction_conflict`）与 E-3（正文不可读 → `not_evaluable`）**已回写文档**（§〇 修订索引 / §二 / §二.1 / §三 / §七 / §九 / §十 / §十二）。原登记的两条"文档漂移"已失效：3S-3b / 3S-3f / 3S-7f / 3S-7k / 3S-8g 与文档现行口径一致。',
  '【已关闭·人类裁决 2（2026-11-10 23:5x）】原登记"支持 + 否定并存到底落 mixed 还是 unresolved_contradiction、文档两条口径重叠未给优先级"已由裁决关闭：**同一证据内**支持+反向 = `mixed_evidence`（3S-6c / 3S-H4 / 3S-H8）；**只有**反向无支持 = `irrelevant` + `ADVERSE_ONLY`（3S-5f / 3S-H6）；**跨证据**同范围冲突才用 `unresolved_contradiction`。"否定优先"这一旧优先级被明确取消。',
  '【已关闭·人类裁决 1（2026-11-10 23:5x）】三字段分离落地：`decision_state`（权威关联性结果）/ `evaluation_status`（是否具备评估条件）/ `evaluation_origin`（历史来源身份，粘性）；`status` 降级为**兼容别名**（= decision_state）。判据在 3S-H1～H3、H10 上锁"not_evaluable 时 decision_state 必须 null、不得伪装成 irrelevant/uncertain、compat 字段不得与之冲突、且必须可单独报告数量/比例/原因"。',
  '【已关闭·跨证据缺口（2026-11-11，commit ba06f2c）】原"本轮实现没有跨证据比对层 ⇒ 3S-H5 跳过 + 3S-H5t tripwire"的处置已随实现落地而关闭：`resolveCrossEvidence(refs)` 在 `refreshRefs` 内对**同一 claim 的引用集合**做同适用范围比对，判矛盾时把反向那条降为 `uncertain` + `unresolved_contradiction` 并写 `cross_evidence` 结构与 `trigger: cross_evidence` 历史条目。本判据已翻成 8 条正向硬断言（3S-H5 / H5b / H5c / H5d / H5e / H5f / H5g / H5h），**不再有跳过分支**。',
  '【已关闭·接线缺口（2b4f90d）】`refreshRefs` 落库的引用记录原先**不含 `fact_identity`**（refs.push 只拷 status/reason/ratio/context/status_history）⇒ "同一事件转述不得判矛盾"在生产路径不可达，当时登记为 3S-H5f 静态自检。现已修复（`fact_identity: raw.fact_identity ?? null`），3S-H5f 删除、`3S-H5d` 升级为**端到端**（encode 落库 → maintain 重评 → 读回断言），并新增 3S-H5i 的**缺参守卫**（缺参不得被当成"同一事实"）。',
  '【文档漂移·未回写，判据跟裁决走】`docs/三态判定-接口与迁移方案-v1.md` 尚未回写裁决 1（三字段）与裁决 2（取消否定优先）：§二 仍把 `mixed_evidence`/`unresolved_contradiction` 写成同层并列、§九/§十二 仍只描述 status 单字段。3S-6c / 3S-H1～H9 的期望值取自**人类原文**；文档回写后本条应删除（若文档改回旧口径，只需回退 3S-6c 与 3S-H5～H8）。',
  '§二 只给 mixed_evidence / unresolved_contradiction 的**语义描述**，没给检测规则；本判据的夹具取最字面口径：4/5/8 用「同一证据内 gist 支持 + detail 反向」，6 用「片段含显式否定且触及主张关键词」。实现如何归类"否定型反向"与"方向型反向"属实现自由，判据不规定算法。',
  '§五 / §十二 未定"重评之后 `evaluation_origin` 是否可变"：判据只锁"旧记录首读 = legacy_binary（3S-8d）、粘性仍为 legacy_binary（3S-8g）、本次新引用 = three_state（3S-8e）"，不规定重评后的取值时机。',
  '§四：lo / hi / minRatio **都是实验参数、未批准数值** → 判据不锁数字，只锁区间语义（注入 lo/hi）+ "默认 ≡ 导出常量"（3S-2h）+ 0.5 不得当三态门槛（3S-1f）+ **±0.05 六点边界**（3S-T0～T8：六个比例由 LO/HI 推出，阈值挪 0.05 必然变档错位）。',
  '§六.2：作用域检查依赖 context_category，生产路径来源不稳定 → 判据以纯函数注入为主（3S-7 的 scope 相关断言只在注入下可达）。',
  '§六.1：方向识别是规则层（只认「我/她/他/你/对方 + 陪」）→ 判据不要求语义级方向识别（3S-4f 只锁"识别不到按缺失处理"）。',
  '§一：uncertain 与人工标签 boundary 是**映射**不是等价（实现里 BOUNDARY 保留为历史别名）→ 判据只锁三态名与别名关系（3S-0b），不要求 boundary 可被 evaluateRef 产出。',
  '【已关闭·commit 69308b3】3S-4g（方向关系 unknown 支）与「我很少有耐心 → valid」两处当时登记的问题已修：unknown 并入 missing 支、NEG_MARKER_RE 已补 很少/不太/不怎么/几乎不/并不/偶尔才。',
  '【已关闭·commit e071a61】3S-10i（历史条目归一化丢 `algorithm_version`）已修：归一化补 `algorithm_version: h?.algorithm_version ?? null`，本条现为绿（重跑 maintain 后 audit 字段仍在条目上）。',
  '【口径来源】3S-3b / 3S-7f 的期望值来自人类裁决 E-8 / E-3，§七 第 3 条原文写的是 `uncertain` —— R1 已在 §七 第 3 条下加注"现行口径按 E-8 执行、原文保留"，判据与现行口径一致；若人类重申原文，只需回退这两条断言。',
]
for (const u of UNDECIDED) console.log(` · ${u}`)
if (FAILS.length) {
  console.log('\n═══ 失败明细 ═══')
  for (const f of FAILS) console.log(` ✗ [${f.cat}] ${f.id} ${f.name}${f.detail ? `  ← ${f.detail}` : ''}`)
}
console.log(`\n结果：${CNT.pass} 通过 / ${CNT.fail} 失败`)
process.exit(CNT.fail ? 1 : 0)
