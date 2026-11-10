#!/usr/bin/env node
/**
 * 第 5 批 · 独立判据（A 级）：§7.2 稳定前缀 + §7.3 预算分配
 * ════════════════════════════════════════════════════════════════════════
 * 唯一权威：`心智系统-总体设计-<PINNED_DOC_VERSION>.md`（版本由 `test/_doc.mjs` 的
 * `PINNED_DOC_VERSION` 钉死；判据内不写死版本号，换基准只改 `_doc.mjs` 一处）
 *
 * 本文件**只判**，不实现、不修改 next/core/ 下任何文件。
 *
 * ── 期望值从哪来（纪律 1）──────────────────────────────────────────────
 *   · §7.3 代码块：七段配额 600/120/250/400/300/200/180、内容合计 2050、
 *     工具 schema 600（另算）、合计目标 2650 —— 全部由 `.md` 正则解析，不写死
 *   · §7.2 表格：稳定身份锚 ≤120 字、动态偏好 ≤180 字 —— 解析
 *   · §2.3 第 4 步：状态卡 ≤250 字 —— 解析
 *   · §11 `dlcm.budget` / `dlcm.toolSchema` 行 —— 解析后与 §7.3 交叉比对
 *   · §12.6 第 4/5/13 项：动态偏好三处 180、2050/600/2650、CUT-P0–P5 连续 —— 解析
 *   · §7.3 CUT-P 裁剪表：段 → 裁剪优先级 —— 解析（memory 允许 P3/P4，文档两行都落在记忆包预算内）
 *   段名（constitution/anchor/stateCard/memory/task/overview/prefs）**不是本判据发明**：
 *   它们是 §11 参数键在批 1 已落地的既有契约（`params.js` / `values.js`）。
 *
 * ── 文档未定义、因此只要求"实现必须显式声明"的点（纪律 12）────────────
 *   · token 估算口径（§7 全文没有字符→token 规则）→ 须导出估算器 + 稳定 id + 在
 *     `doc-ambiguities.md` 登记（本判据双向核对：代码里的 id ↔ 文档登记里的 id）
 *   · 某段用不完的预算能否让给别人 → 须显式声明借用策略（文档未定义）
 *   · 锚 >120 字时的处理（§15 真未决第 4 条）→ 必须"非静默"（抛错或显式 overflow/告警）
 *
 * ── 被检查实现应提供的机读接口（契约摘要）──────────────────────────────
 *   （模块位置不限，判据扫描 `core/*.js`；建议 `core/dlcm.js`）
 *   PREFIX_SEGMENTS : string[]   可缓存前缀的段名序列（顺序 = §7.3 出现顺序）
 *   TAIL_SEGMENTS   : string[]   每轮可变段的段名序列
 *   或者 SEGMENT 声明表：BUDGET_SEGMENTS = [{ key, quota, cached, cutPriority, ... }]
 *   ESTIMATOR       : { id, unit:'token'|'char', rule|method, docStatus? } + estimateTokens(text) -> int
 *   BORROW_POLICY   : { id, ... }  或每段 `borrow` 字段（文档未定义 → 必须显式）
 *   ANCHOR_SOURCES  : string[]   身份锚的数据来源（每个声明的来源都要能被夹具触发）
 *   allocateBudget(available) -> { perSegment:{七段固定上限}, total(内容预算), quotaSum, toolSchema, grandTotal }
 *     —— E-1 裁决：配额是**段自身上限**，不随 available 等比缩小；available 只决定 total（内容预算）。
 *   assembleContext({ db, now, nowMs, at, query, budget/available, sessionId, privacyMode, turn })
 *     -> { snapshotId, layers, refs, prefix, tail, text,
 *          segments:[{key,text,tokens,chars,quota,cutPriority,cached,truncated?}],
 *          prefixHash, tailHash, tokensUsed,
 *          budget:{perSegment, total, quotaSum, toolSchema, grandTotal},
 *          budgetSplit:{quotaSum, contentBudget, used}, cutSummary:{protected,kept,compressed,
 *            emptiedByCompression,dropped,quotaSum,contentBudget,used},
 *          cutTrace:[{key,cutPriority,action,before,after,budgetAt,reason,emptyAfterCompression,overflow}],
 *            action ∈ protected | protected_over_quota | quota_trimmed | kept
 *                   | compressed | dropped_by_compression | dropped（另有一条 forced_prefix 伪记录）
 *          budgetStatus:'within'|'overflow', budgetOk, contentBudgetExceeded,
 *          segmentQuotaExceeded:[{key,cutPriority,quota,before}],
 *          protectedIntact, protectedDisplayTruncated[], snapshotCommitted, snapshotItemFailures,
 *          overflow?:{declared:true,segments:['forced_prefix'|段名]}, truncated?:[{key,...}], separator? }
 *     （也接受 fn(db, payload) 的位置参数写法；`now` 必须由载荷传入，禁止读墙钟）
 *   A-5 双状态（2026-11-10 追认裁决）：展示截断与预算裁剪**分开表达、允许同时成立**——
 *     `protectedIntact`（比较基准=进入阶梯前的展示文本，不是库里原文）
 *     + `segments[anchor].truncatedInfo{originalLength,displayLength,limit,reason:'display_limit_A5',
 *       fullText(完整锚，约束 5 的显式入口), isVerbatim:false}`
 *     + `protectedDisplayTruncated[{key,limit,originalLength,displayLength,reason}]`。
 *     A-5 截断**不得**回写库、**不得**计入 cutSummary 的 compressed/dropped/emptiedByCompression。
 *   E-1 语义：P0/P1 永不裁剪（自身超预算 → overflow 点名）；P2 压缩后**重算**；P3+ 整段裁并留痕；
 *   配额（quotaSum）与内容预算（contentBudget）必须分别记录，不得混成一个数。
 *   **段级超限 ≠ 总预算超载**：`quota_trimmed` 单独记账，`budgetStatus` 只由总预算/受保护装不下决定。
 *   上述形状中 `prefix/tail/text/segments/cuts` 是"边界必须可机器核对"的落点（§7.3 只追加范围）。
 *   `separator`：段与段之间若有连接符就显式声明（缺省按空串判）；判据允许"无分隔符"或"声明的分隔符"。
 *   切分**别名**（如同时导出 `PREFIX_SEGMENTS` / `SEGMENTS.prefix` / `SEGMENT_SPLIT.prefix` /
 *   `BUDGET_SEGMENTS` 上挂的 `prefix` / `TAIL_BLOCKS`）：别名可以有多个，**语义只能有一个来源** ——
 *   每一份都必须与 `cached` 标记同构（集合 + 顺序），任何一份被改坏都会被点名（S-36..S-41 / D5-01）。
 *
 * ── 写法纪律（前 4 批 25 轮变异检验沉淀，逐条对应实现）─────────────────
 *   2 双向：凡"该有的有"必配"多出来的"→ 见 S-01/S-03/S-16/S-21 与全部 `集合` 断言
 *   3 单向检查：声明↔行为（S-18↔P-18、S-19↔B-13、S-33↔B-07）、常量↔使用（S-05）、
 *     返回↔库（N-08）、锚源↔夹具（P-07），每对的**反向夹具**在断言注释里写明
 *   4 数组：`checkArraySet` 固定产出 3 条（类型 / 无重复 / 排序后逐元素相等）
 *   5 对象：快照行字段从 `PRAGMA table_info(context_snapshots)` 反推允许集（N-10）
 *   6 纯函数 vs 管线成对：allocateBudget ↔ 实际段配额（B-07/B-08）
 *   7 守卫对照：GF 组对每个守卫都跑"该触发/不该触发"两向
 *   8 夹具可达性：锚源声明的每一源都必须有可执行夹具，声明了却造不出夹具 = 红（P-07）
 *   9 声明有行为锚：期望值由声明换算（S-22/B-13），声明+行为一起改时自动放行
 *  10 不依赖墙钟：时间基准 FIX.nowMs 写死经载荷传入；每个用例重建内存库
 *  11 同一常量多处重复：用聚合 every + 违规者清单，不靠"无重复"（S-02/S-20/B-01）
 *  12 文档未定义 → 只判"必须显式声明"（S-24..S-31）
 *  13 单文件自带计数，末尾 `结果：N 通过 / M 失败`
 *
 * 运行：node next/test/independent/batch5-prefix.test.mjs
  * 断言 id 前缀 = PF —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NEXT = path.resolve(HERE, '..', '..')             // mind-persona/next
const ROOT = path.resolve(HERE, '..', '..', '..', '..')  // DshMemory（设计文档所在）
const CORE = path.join(NEXT, 'core')
const DOC_NAME = `心智系统-总体设计-${PINNED_DOC_VERSION}.md` // 钉死（期望值来自 _doc.mjs）；不许"挑目录里最大版本"
const DOC_PATH = loadPinnedDoc().path
const AMB_PATH = path.join(CORE, 'doc-ambiguities.md')
const SCHEMA_PATH = path.join(CORE, 'schema.sql')

/* ════════════════════════════════════════════════════════════════════
 * 0. 计数框架
 * ════════════════════════════════════════════════════════════════════ */

const CAT = {
  DOC: '文档解析', DECL: '声明层', PREFIX: '前缀不变', BUDGET: '预算分配',
  SNAP: '快照版本', LEDGER: '台账', GUARD: '守卫自检', SHAPE: '返回形状',
}
const ROWS = []
function record(ok, id, desc, detail, cat, missing = false) {
  ROWS.push({ ok, id, desc, detail: detail || '', cat: cat || CAT.DECL, missing })
}
function asFail(r) {
  if (typeof r === 'string') return r
  try { return '断言失败（返回 ' + JSON.stringify(r) + '）' } catch { return '断言失败' }
}
async function check(id, desc, cat, fn) {
  let r
  try {
    r = fn()
    if (r && typeof r.then === 'function') r = await r
  } catch (e) {
    record(false, id, desc, '抛错：' + ((e && e.message) || String(e)), cat)
    return false
  }
  if (r === true) { record(true, id, desc, '', cat); return true }
  record(false, id, desc, asFail(r), cat)
  return false
}
function missing(id, desc, cat, needs) {
  record(false, id, desc, '[实现缺失] 未找到导出：' + needs.join(' / '), cat, true)
}
/** 依赖某符号的断言：符号缺失时记一条"实现缺失"，不静默跳过（纪律 8：不许假通过） */
async function checkApi(id, desc, cat, needs, fn) {
  const lack = needs.filter((n) => !HAS[n])
  if (lack.length) { missing(id, desc, cat, lack); return false }
  return check(id, desc, cat, fn)
}
/** 数组三连：类型 / 无重复 / 排序后逐元素相等（纪律 4）——固定产出 3 条断言 */
async function checkArraySet(id, desc, cat, actual, expected) {
  if (actual === undefined || actual === null) {
    // 声明根本不存在 → 记为"实现缺失"，而不是让三条断言去报"不是数组"的噪声
    for (const sfx of ['a', 'b', 'c']) record(false, id + sfx, desc + '〔元素类型/无重复/集合〕', '[实现缺失] 声明不存在（null/undefined）', cat, true)
    return
  }
  await check(id + 'a', desc + '〔元素类型〕', cat, () => {
    if (!Array.isArray(actual)) return `不是数组（收到 ${typeof actual}）`
    const bad = actual.filter((x) => typeof x !== 'string')
    return bad.length ? `元素类型错误：${JSON.stringify(bad)}` : true
  })
  await check(id + 'b', desc + '〔无重复〕', cat, () => {
    if (!Array.isArray(actual)) return '不是数组'
    const dups = [...new Set(actual.filter((x, i) => actual.indexOf(x) !== i))]
    return dups.length ? `重复元素：${dups.join(',')}` : true
  })
  await check(id + 'c', desc + '〔集合=排序后逐元素相等〕', cat, () => {
    if (!Array.isArray(actual)) return '不是数组'
    const a = [...actual].sort()
    const b = [...expected].sort()
    if (a.join('\u0000') === b.join('\u0000')) return true
    const lack = b.filter((x) => !a.includes(x))
    const extra = a.filter((x) => !b.includes(x))
    return `集合不等；缺 [${lack.join(',') || '—'}]；多 [${extra.join(',') || '—'}]`
  })
}
/** 聚合 every + 违规者清单（纪律 11：同一常量重复出现时不用"无重复"） */
function everyOf(items, pred, label) {
  const bad = []
  for (const it of items) {
    const r = pred(it)
    if (r !== true) bad.push(`${label(it)}: ${r === false ? '不满足' : r}`)
  }
  return bad.length ? `${bad.length} 处违规 → ${bad.slice(0, 8).join(' | ')}${bad.length > 8 ? ' …' : ''}` : true
}
const j = (v) => { try { return JSON.stringify(v) } catch { return String(v) } }

/**
 * 优先级解析：**无法解析即判红**（A5 静态审查修复）。
 * 旧写法 `Number(String(x).replace(...)) <= 1` 在字段缺失时得 NaN，而 `NaN <= 1` 为 false，
 * 于是"未知优先级"被静默当成柔性段——正是最容易被骗过的方向。现在统一走 parsePrio。
 */
const PRIO_RE = /^(?:CUT-P|cutP)?([0-5])$/
function parsePrio(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 5 ? v : null
  if (typeof v === 'string') { const m = PRIO_RE.exec(v.trim()); return m ? Number(m[1]) : null }
  return null
}
/** 取记录/段的优先级；不可解析返回 null（调用方必须判红，不得默认档位） */
function prioOf(obj) {
  if (!obj || typeof obj !== 'object') return null
  return parsePrio(obj.cutPriority ?? obj.priority ?? obj.cut)
}

/* ════════════════════════════════════════════════════════════════════
 * 1. 文档加载与解析（期望值的唯一来源）
 * ════════════════════════════════════════════════════════════════════ */

let DOC = ''
let DOC_ERR = null
try { DOC = fs.readFileSync(DOC_PATH, 'utf8') } catch (e) { DOC_ERR = e }

function sect(startMarker, endMarker) {
  const i = DOC.indexOf(startMarker)
  if (i < 0) return ''
  const jj = endMarker ? DOC.indexOf(endMarker, i + startMarker.length) : -1
  return DOC.slice(i, jj > 0 ? jj : DOC.length)
}
const S23 = sect('### 2.3 一次请求的 12 步', '## 3. 命名规范')
const S72 = sect('### 7.2 用户档案：拆两段', '### 7.3 预算')
const S73 = sect('### 7.3 预算', '### 7.4 组装 11 步')
const S11 = sect('## 11. 参数体系', '## 12. 评测')
const S126 = sect('### 12.6 文档一致性自动检查', '### 12.7 ')

/** 文档中文标签 → §11 参数键（映射表在判据里显式列出；标签本身来自 §7.3 原文） */
const LABEL2KEY = {
  宪法: 'constitution', 身份锚: 'anchor', 状态卡: 'stateCard',
  记忆包: 'memory', 任务: 'task', 概览: 'overview', 动态偏好: 'prefs',
}
const CUT_KEYWORDS = {
  constitution: ['宪法'], anchor: ['身份锚'], task: ['任务'],
  overview: ['概览'], prefs: ['动态偏好'], memory: ['证据记忆', '近期详细记忆'],
}

const parsed = (() => {
  const blockM = /```([\s\S]*?)```/.exec(S73)
  const block = blockM ? blockM[1] : S73
  const lineOf = (re) => { const m = re.exec(block); return m ? m[0] : '' }
  const prefixLine = lineOf(/稳定前缀[^\n]*/)
  const tailLine = lineOf(/可变尾部[^\n]*/)
  const pairs = (s) => [...s.matchAll(/([\u4e00-\u9fa5]+)\s*≤\s*(\d+)/g)].map((m) => ({ label: m[1], quota: Number(m[2]) }))
  const pfx = pairs(prefixLine)
  const tls = pairs(tailLine)
  const toolM = /工具\s*schema\s*[：:]\s*[≤]?\s*(\d+)/.exec(block)
  const sumM = /内容预算\s*=\s*([0-9\s+]+?)\s*=\s*(\d+)/.exec(block)
  const grandM = /合计目标\s*=\s*(\d+)\s*\+\s*(\d+)\s*=\s*(\d+)/.exec(block)
  const terms = sumM ? sumM[1].split('+').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n)) : []
  // §7.2 字符上限（≤120 字 / ≤180 字）
  const charLimits = [...S72.matchAll(/≤\s*(\d+)\s*字/g)].map((m) => Number(m[1]))
  // §2.3 状态卡 ≤250 字
  const stateCardM = /合成状态卡（≤\s*(\d+)\s*字）/.exec(S23) || /状态卡（≤\s*(\d+)\s*字）/.exec(DOC)
  // §11 两行
  const lineWith = (needle) => (S11.split('\n').find((l) => l.includes(needle)) || '')
  const bRow = lineWith('`dlcm.budget`')
  const tRow = lineWith('`dlcm.toolSchema`')
  const bPairs = [...bRow.matchAll(/(宪法|身份锚|状态卡|记忆包|记忆|任务|概览|动态偏好)\s*(\d+)/g)]
    .map((m) => ({ label: m[1] === '记忆' ? '记忆包' : m[1], quota: Number(m[2]) }))
  const bTotalM = /内容合计\s*\**\s*(\d+)/.exec(bRow)
  const tMaxM = /`dlcm\.toolSchema`\s*\|\s*(\d+)/.exec(tRow)
  const tGrandM = /合计目标\s*\**\s*(\d+)/.exec(tRow)
  // §12.6 第 4/5/13 项
  const c4Row = (S126.split('\n').find((l) => l.includes('动态偏好预算')) || '')
  const c4M = /三处均为\s*\**\s*(\d+)/.exec(c4Row)
  const c5Row = (S126.split('\n').find((l) => l.includes('预算总和')) || '')
  const c5M = /内容\s*(\d+)；工具\s*(\d+)；合计\s*(\d+)/.exec(c5Row)
  const c13Row = (S126.split('\n').find((l) => l.includes('裁剪优先级')) || '')
  const c13M = /CUT-P(\d+)[^\d]+CUT-P(\d+)/.exec(c13Row)
  // §7.3 CUT-P 表：优先级 → 内容
  const cutTable = [...S73.matchAll(/\*\*CUT-P(\d)\*\*\s*\|\s*([^|]+?)\s*\|/g)]
    .map((m) => ({ p: Number(m[1]), content: m[2] }))
  return {
    block, prefixLine, tailLine, pfx, tls,
    toolSchema: toolM ? Number(toolM[1]) : null,
    terms, sumDoc: sumM ? Number(sumM[2]) : null,
    grandDoc: grandM ? { a: Number(grandM[1]), b: Number(grandM[2]), sum: Number(grandM[3]) } : null,
    charLimits, stateCardCharLimit: stateCardM ? Number(stateCardM[1]) : null,
    budgetRowPairs: bPairs, budgetRowTotal: bTotalM ? Number(bTotalM[1]) : null,
    toolRowMax: tMaxM ? Number(tMaxM[1]) : null, toolRowGrand: tGrandM ? Number(tGrandM[1]) : null,
    c4: c4M ? Number(c4M[1]) : null,
    c5: c5M ? { content: Number(c5M[1]), tool: Number(c5M[2]), grand: Number(c5M[3]) } : null,
    c13: c13M ? { from: Number(c13M[1]), to: Number(c13M[2]) } : null,
    cutTable,
    // 段名 + 配额，按文档出现顺序
    docSegments: [...pfx, ...tls].map((x) => ({ key: LABEL2KEY[x.label], label: x.label, quota: x.quota })),
  }
})()

const DOC_SEGS = parsed.docSegments.filter((s) => s.key) // 顺序 = §7.3 出现顺序
const DOC_PREFIX_KEYS = parsed.pfx.map((x) => LABEL2KEY[x.label]).filter(Boolean)
const DOC_TAIL_KEYS = parsed.tls.map((x) => LABEL2KEY[x.label]).filter(Boolean)
const DOC_QUOTA = Object.fromEntries(DOC_SEGS.map((s) => [s.key, s.quota]))
const DOC_CONTENT_TOTAL = parsed.sumDoc
const DOC_GRAND = parsed.grandDoc ? parsed.grandDoc.sum : null
const DOC_TOOL = parsed.toolSchema
/** 文档 CUT 表 → 每段允许的裁剪优先级（由解析结果换算，不写死） */
const DOC_CUT_ALLOWED = (() => {
  const out = {}
  for (const key of Object.keys(CUT_KEYWORDS)) {
    const rows = parsed.cutTable.filter((r) => CUT_KEYWORDS[key].some((kw) => r.content.includes(kw)))
    out[key] = rows.map((r) => r.p)
  }
  return out
})()

/* ════════════════════════════════════════════════════════════════════
 * 2. core 既有声明（只读导入；失败也只记为一条"实现缺失/导入失败"）
 * ════════════════════════════════════════════════════════════════════ */

async function safeImport(p) {
  try { return await import(pathToFileURL(p).href) } catch (e) { return { __error: e } }
}
const M_values = await safeImport(path.join(CORE, 'values.js'))
const M_const = await safeImport(path.join(CORE, 'constants.js'))
const M_params = await safeImport(path.join(CORE, 'params.js'))
const M_pending = await safeImport(path.join(CORE, 'pending.js'))
const M_errors = await safeImport(path.join(CORE, 'errors.js'))
const M_memory = await safeImport(path.join(CORE, 'memory.js'))

const SCHEMA_SQL = (() => { try { return fs.readFileSync(SCHEMA_PATH, 'utf8') } catch { return '' } })()

/* ════════════════════════════════════════════════════════════════════
 * 3. 找第 5 批的实现（模块位置不限；按导出符号识别，不认文件名）
 * ════════════════════════════════════════════════════════════════════ */

const ALIASES = {
  prefixSegments: ['PREFIX_SEGMENTS', 'STABLE_PREFIX_SEGMENTS', 'PREFIX_SEGMENT_NAMES'],
  tailSegments: ['TAIL_SEGMENTS', 'VARIABLE_SEGMENTS', 'DYNAMIC_SEGMENTS', 'TAIL_SEGMENT_NAMES'],
  segmentTable: ['BUDGET_SEGMENTS', 'SEGMENTS', 'SEGMENT_TABLE', 'SEGMENT_SPECS'],
  assemble: ['assembleContext', 'assemble', 'buildContext', 'assembleDLCM'],
  estimate: ['estimateTokens', 'countTokens', 'estimateTokenCount'],
  estimator: ['ESTIMATOR', 'TOKEN_ESTIMATOR', 'ESTIMATE_RULE', 'TOKEN_ESTIMATE_RULE'],
  allocate: ['allocateBudget', 'planBudget', 'budgetPlan', 'allocate'],
  borrow: ['BORROW_POLICY', 'BUDGET_BORROW', 'BORROW_RULE'],
  anchorSources: ['ANCHOR_SOURCES', 'STABLE_ANCHOR_SOURCES', 'ANCHOR_FIELDS'],
  available: ['availableBudget', 'computeAvailableBudget', 'AVAILABLE_BUDGET_RULE'],
}
const MARKER_RE = /PREFIX_SEGMENTS|assembl[ey]|estimateTokens|BUDGET_SEGMENTS|TAIL_SEGMENTS/

const coreFiles = (() => { try { return fs.readdirSync(CORE).filter((f) => f.endsWith('.js')) } catch { return [] } })()
const candidates = coreFiles
  .filter((f) => { try { return MARKER_RE.test(fs.readFileSync(path.join(CORE, f), 'utf8')) } catch { return false } })
  .sort((a, b) => {
    const score = (f) => (/(dlcm|context|assemble|prefix|budget|inject)/i.test(f) ? 0 : 1)
    return score(a) - score(b) || a.localeCompare(b)
  })

let API = null
async function resolveApi() {
  for (const f of candidates) {
    const m = await safeImport(path.join(CORE, f))
    if (m.__error) continue
    const keys = Object.keys(ALIASES).filter((k) => ALIASES[k].some((n) => m[n] !== undefined))
    if (keys.length >= 2) return { file: f, mod: m, keys }
  }
  return null
}
API = await resolveApi()
const MOD = API ? API.mod : {}
function pick(nameList) {
  for (const n of nameList) if (MOD[n] !== undefined) return MOD[n]
  return undefined
}
const sym = (k) => pick(ALIASES[k])
const HAS = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, sym(k) !== undefined]))

/* ════════════════════════════════════════════════════════════════════
 * 4. 夹具：时间基准写死，每个用例重建内存库（纪律 10）
 * ════════════════════════════════════════════════════════════════════ */

const FIX = {
  nowMs: Date.parse('2026-11-09T15:04:18+08:00'),
  nowIso: '2026-11-09T15:04:18+08:00',
  sessionId: 'SESS-ALPHA-8842',
  query: '上周去西湖那件事你还记得吗',
  // 宪法：首尾 sentinel 用来判"是否被静默截断"
  constitution:
    '【CONST-SENTINEL-HEAD】你是小樱，不得冒充他人，不得泄露他人信息。\n' +
    '安全规则：拒绝伤害性请求。\n' +
    '【CONST-SENTINEL-TAIL】',
  // 身份锚：默认夹具**故意压在 120 字以内**（正常态不该触发超限分支）
  personName: '小樱-ANCHOR-NAME',
  personRelation: 'ANCHOR-REL',
  stateMood: 'MOOD-SENTINEL-平静',
  goalTitle: 'GOAL-SENTINEL-完成第 5 批注入组装',
}
const MEMBERS = [
  { id: 'm-address', type: 'semantic', factKey: 'user.address_name', gist: 'ANCHOR-FACTKEY 叫我小樱' },
  { id: 'm-taboo', type: 'semantic', factKey: 'user.taboo', gist: 'TABOO-SENTINEL 别提旧事' },
  { id: 'm-agreement', type: 'semantic', factKey: 'user.agreement', gist: 'AGREE 每周日复盘' },
  { id: 'm-ep1', type: 'episodic', gist: 'MEM-SENTINEL-zzz 上次去西湖是阴天', detail: 'MEM-SENTINEL-zzz 详情：风很大，走完了苏堤。', importance: 0.9 },
  { id: 'm-pin', type: 'semantic', gist: 'PIN-SENTINEL-凌晨别打扰', pinned: 1 },
]

function makeDb(o = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA_SQL)
  const at = '2026-11-01T00:00:00.000Z'
  db.prepare('INSERT INTO constitution(id,text,hash,version,updated_at) VALUES(?,?,?,?,?)')
    .run('const', o.constitution ?? FIX.constitution, null, o.constitutionVersion ?? 3, at)
  db.prepare('INSERT INTO persons(id,name,relation,stage,updated_at) VALUES(?,?,?,?,?)')
    .run('p1', o.personName ?? FIX.personName, o.personRelation ?? FIX.personRelation, 'close', at)
  db.prepare('INSERT INTO state_kv(k,v,updated_at) VALUES(?,?,?)')
    .run('mood', o.stateMood ?? FIX.stateMood, at)
  db.prepare('INSERT INTO goals(id,title,horizon,progress,status,created_at) VALUES(?,?,?,?,?,?)')
    .run('g1', o.goalTitle ?? FIX.goalTitle, 'now', 0.4, 'active', at)
  const mems = o.memories === undefined ? MEMBERS : o.memories
  const ins = db.prepare(
    'INSERT INTO memories(id,owner_user_id,memory_type,gist,detail,status,sensitivity,cloud_policy,created_at,fact_key,pinned,importance,last_reinforced_at) ' +
    'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)'
  )
  for (const m of mems) {
    ins.run(m.id, 'p1', m.type || 'semantic', m.gist, m.detail ?? null, 'active', 'normal', 'allow',
      at, m.factKey ?? null, m.pinned ?? 0, m.importance ?? 0.5, at)
  }
  return db
}

/** 锚源变更夹具（P-07 的反向：每个"声明了的"锚源都必须有一条可执行变更） */
const SOURCE_MUTATORS = {
  'constitution.text': (db) => db.prepare("UPDATE constitution SET text = text || '【CONST-SENTINEL-MUT】', version = version + 1, updated_at = '2026-11-02T00:00:00.000Z' WHERE id='const'").run(),
  'persons.name': (db) => db.prepare("UPDATE persons SET name = name || '-MUT', updated_at = '2026-11-02T00:00:00.000Z' WHERE id='p1'").run(),
  'persons.relation': (db) => db.prepare("UPDATE persons SET relation = relation || '-MUT', updated_at = '2026-11-02T00:00:00.000Z' WHERE id='p1'").run(),
  'persons.stage': (db) => db.prepare("UPDATE persons SET stage = 'familiar', updated_at = '2026-11-02T00:00:00.000Z' WHERE id='p1'").run(),
  'memories.fact_key': (db) => db.prepare("UPDATE memories SET gist = gist || '-MUT' WHERE id='m-address'").run(),
}
function mutatorFor(src) {
  const s = String(src).toLowerCase()
  if (s.startsWith('constitution')) return SOURCE_MUTATORS['constitution.text']
  if (s === 'persons' || s.startsWith('persons.name') || s.includes('name')) return SOURCE_MUTATORS['persons.name']
  if (s.startsWith('persons.relation')) return SOURCE_MUTATORS['persons.relation']
  if (s.startsWith('persons.stage')) return SOURCE_MUTATORS['persons.stage']
  if (s.includes('fact_key') || s.startsWith('memories')) return SOURCE_MUTATORS['memories.fact_key']
  return null
}

/* ── 组装的统一调用口（形状容忍；时间由载荷传入）────────────────── */
let SHAPE = null
function buildPayload(db, o = {}) {
  const now = o.now ?? FIX.nowMs
  const payload = {
    db, now, nowMs: now, at: new Date(now).toISOString(),
    query: o.query ?? FIX.query,
    budget: o.budget ?? 2050, available: o.budget ?? 2050,
    sessionId: o.sessionId ?? FIX.sessionId,
    privacyMode: 'local', turn: o.turn ?? 1, model: 'fixture-model',
    ...(o.extra || {}),
  }
  if (o.omitBudget) { delete payload.budget; delete payload.available } // B-31：默认入口
  return payload
}
async function assemble(db, o = {}) {
  const fn = sym('assemble')
  if (typeof fn !== 'function') return { ok: false, error: new Error('assemble 未导出'), shape: null }
  const payload = buildPayload(db, o)
  const tryCall = async (how) => (how === 'positional' ? fn(db, payload) : fn(payload))
  if (SHAPE) {
    try { return { ok: true, value: await tryCall(SHAPE), shape: SHAPE } }
    catch (e) { return { ok: false, error: e, shape: SHAPE } }
  }
  try {
    const value = await tryCall('object')
    SHAPE = 'object'
    return { ok: true, value, shape: SHAPE }
  } catch (e1) {
    try {
      const value = await tryCall('positional')
      SHAPE = 'positional'
      return { ok: true, value, shape: SHAPE }
    } catch (e2) {
      return { ok: false, error: e2, shape: null, firstError: e1 }
    }
  }
}
/** 取组装结果的关键字段（形状容忍，但缺了就红） */
function norm(res) {
  const r = res && res.value ? res.value : {}
  const segsRaw = r.segments ?? r.seg ?? r.parts
  const segs = Array.isArray(segsRaw) ? segsRaw.map((s) => {
    const key = s.key ?? s.name ?? s.segment ?? s.id
    const text = s.text ?? s.content ?? s.value ?? ''
    return {
      key, text,
      tokens: s.tokens ?? s.tokenCount ?? s.token ?? s.estimated ?? null,
      chars: s.chars ?? s.charsCount ?? s.length ?? (typeof text === 'string' ? [...text].length : null),
      quota: s.quota ?? s.max ?? s.budget ?? s.limit ?? null,
      cutPriority: s.cutPriority ?? s.priority ?? s.cut ?? s.cutP ?? null,
      cached: s.cached ?? s.prefix ?? s.stable ?? null,
      truncatedInfo: s.truncatedInfo ?? null,
      raw: s,
    }
  }) : []
  return {
    raw: r, segments: segs,
    prefix: r.prefix ?? r.prefixText ?? r.stablePrefix,
    tail: r.tail ?? r.tailText ?? r.variableTail,
    text: r.text ?? r.body ?? r.full,
    prefixHash: r.prefixHash ?? r.prefix_hash,
    tailHash: r.tailHash ?? r.tail_hash,
    tokensUsed: r.tokensUsed ?? r.tokens_used,
    cuts: Array.isArray(r.cuts) ? r.cuts : (Array.isArray(r.cut) ? r.cut : null),
    budget: r.budget ?? null,
    overflow: r.overflow ?? null,
    versions: r.versions ?? null,
    separator: r.separator ?? r.join ?? r.segmentSeparator ?? null,
    toolSchemaText: r.toolSchema ?? r.tools ?? null,
    cutTrace: Array.isArray(r.cutTrace) ? r.cutTrace : (Array.isArray(r.cut_trace) ? r.cut_trace : null),
    budgetSplit: r.budgetSplit ?? r.budget_split ?? null,
    cutSummary: r.cutSummary ?? null,
    budgetStatus: r.budgetStatus ?? null,    contentBudgetExceeded: r.contentBudgetExceeded,
    segmentQuotaExceeded: Array.isArray(r.segmentQuotaExceeded) ? r.segmentQuotaExceeded : null,
    protectedIntact: r.protectedIntact,
    protectedDisplayTruncated: Array.isArray(r.protectedDisplayTruncated) ? r.protectedDisplayTruncated : null,
    snapshotCommitted: r.snapshotCommitted,
    snapshotItemFailures: r.snapshotItemFailures,
    truncated: Array.isArray(r.truncated) ? r.truncated : null,
    cutsOut: Array.isArray(r.cuts) ? r.cuts : null,
    snapshotId: r.snapshotId ?? r.snapshot_id,
    layers: r.layers, refs: r.refs,
  }
}
const segText = (n, key) => { const s = n.segments.find((x) => x.key === key); return s ? s.text : '' }
const segOf = (n, key) => n.segments.find((x) => x.key === key) || null

function snapshotRows(db) {
  try { return db.prepare('SELECT * FROM context_snapshots ORDER BY rowid ASC').all() } catch { return [] }
}
function snapshotColumns(db) {
  try { return db.prepare('PRAGMA table_info(context_snapshots)').all().map((r) => r.name) } catch { return [] }
}

/* ── 守卫（纯函数；GF 组对每个都跑"该触发/不该触发"两向，纪律 7）──── */
const guards = {
  timeLeak(text, iso) {
    const day = iso.slice(0, 10)
    const hhmm = iso.slice(11, 16)
    return [day, hhmm].filter((s) => text.includes(s))
  },
  sessionLeak(text, sid) { return text.includes(sid) ? [sid] : [] },
  uuidLeak(text) { return [...text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/gi)].map((m) => m[0]) },
  truncated(text, sentinel) { return text.includes(sentinel) ? [] : [sentinel] },
  /**
   * 边界判定：切点 = prefix.length。
   * 允许实现用显式分隔符连接（\n\n 之类），但**不允许**前缀不在开头 / 尾部不在结尾，
   * 也不允许中间夹着"既不是前缀也不是尾部"的内容（那说明切点不可信）。
   */
  boundaryOk(text, prefix, tail, separator = null) {
    if (typeof text !== 'string' || typeof prefix !== 'string' || typeof tail !== 'string') return ['类型不对']
    if (!text.startsWith(prefix)) return ['text 不是以 prefix 开头（切点不可信）']
    if (!text.endsWith(tail)) return ['text 不是以 tail 结尾（切点不可信）']
    if (typeof separator === 'string') {
      return text === prefix + separator + tail ? [] : [`中间段 ≠ 声明的 separator（${JSON.stringify(separator)}）`]
    }
    if (text === prefix + tail) return []
    const gap = text.slice(prefix.length, text.length - tail.length)
    if (gap.trim() === '') return [] // 纯空白分隔，可接受
    return [`prefix 与 tail 之间夹了非空白内容：${JSON.stringify(gap.slice(0, 40))}`]
  },
  setDiff(actual, expected) {
    const a = [...(actual || [])]
    const b = [...(expected || [])]
    return {
      missing: b.filter((x) => !a.includes(x)),
      extra: a.filter((x) => !b.includes(x)),
      dups: [...new Set(a.filter((x, i) => a.indexOf(x) !== i))],
    }
  },
}

/* ════════════════════════════════════════════════════════════════════
 * G0 · 文档解析自检（判据自己先"能失败"，纪律 8）
 * ════════════════════════════════════════════════════════════════════ */

await check('D-01', `[§7] 设计文档按 ${PINNED_DOC_VERSION} 钉死可读`, CAT.DOC, () => {
  if (DOC_ERR) return `读不到 ${DOC_PATH}：${DOC_ERR.message}`
  // 只看**首行 H1**，且期望版本号来自 `_doc.mjs` 的 pin（不写死）。
  // 取全文 `includes` 会被"版本格里引用上一版"带成假绿：v3.2.8 的首段就写着"在 v3.2.7 基础上追加 R8-2"。
  const firstLine = (DOC.replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim()) || '')
  return firstLine.includes(`心智系统 · 总体设计 ${PINNED_DOC_VERSION}`)
    ? true
    : `文档首行不是 ${PINNED_DOC_VERSION}：${JSON.stringify(firstLine.slice(0, 60))}`
})
await check('D-02', '[§7.3] 代码块解析出 7 段配额', CAT.DOC, () => {
  const got = DOC_SEGS.map((s) => `${s.label}=${s.quota}`)
  if (DOC_SEGS.length !== 7) return `解析到 ${DOC_SEGS.length} 段：${got.join(',')}`
  const bad = DOC_SEGS.filter((s) => !Number.isInteger(s.quota))
  return bad.length ? `配额非整数：${bad.map((s) => s.label).join(',')}` : true
})
await check('D-03', '[§7.3] 每个中文标签都能映射到 §11 参数键', CAT.DOC, () => {
  const all = [...parsed.pfx, ...parsed.tls]
  const unmapped = all.filter((x) => !LABEL2KEY[x.label]).map((x) => x.label)
  return unmapped.length ? `有未映射标签：${unmapped.join(',')}` : true
})
await check('D-04', '[§7.3] 文档条款项和 == 文档写的 2050（双向）', CAT.DOC, () => {
  const sumTerms = parsed.terms.reduce((a, b) => a + b, 0)
  const sumSegs = DOC_SEGS.reduce((a, s) => a + s.quota, 0)
  if (sumTerms !== parsed.sumDoc) return `项 ${parsed.terms.join('+')} = ${sumTerms} ≠ 文档右侧 ${parsed.sumDoc}`
  if (sumSegs !== parsed.sumDoc) return `7 段和 ${sumSegs} ≠ 文档 ${parsed.sumDoc}`
  const sortedA = [...parsed.terms].sort().join(','), sortedB = DOC_SEGS.map((s) => s.quota).sort().join(',')
  return sortedA === sortedB ? true : `加数集合不一致：${sortedA} vs ${sortedB}`
})
await check('D-05', '[§7.3] 合计目标 2650 == 2050 + 600（双向）', CAT.DOC, () => {
  if (!parsed.grandDoc) return '解析不到"合计目标 = a + b = c"'
  const { a, b, sum } = parsed.grandDoc
  if (a + b !== sum) return `文档自身加法不成立：${a}+${b}≠${sum}`
  if (a !== parsed.sumDoc) return `合计里的内容预算 ${a} ≠ 2050 行 ${parsed.sumDoc}`
  if (b !== parsed.toolSchema) return `合计里的工具 schema ${b} ≠ 工具行 ${parsed.toolSchema}`
  return sum === 2650 ? true : `合计目标 ${sum} ≠ 2650`
})
await check('D-06', '[§7.3] 工具 schema 600 且标注"另算"', CAT.DOC, () => {
  if (parsed.toolSchema !== 600) return `解析到 ${parsed.toolSchema}`
  return /另算/.test(parsed.block) ? true : '文档未标注"另算"（工具 schema 归属不可判）'
})
await check('D-07', '[§7.3] 前缀 2 段 / 尾部 5 段（由解析换算）', CAT.DOC, () =>
  (DOC_PREFIX_KEYS.length === 2 && DOC_TAIL_KEYS.length === 5)
    ? true : `前缀 ${DOC_PREFIX_KEYS.length} 段、尾部 ${DOC_TAIL_KEYS.length} 段`)
await check('D-08', '[§7.2] 身份锚 ≤120 字 / 动态偏好 ≤180 字 可解析', CAT.DOC, () =>
  (parsed.charLimits.length === 2 && parsed.charLimits[0] === 120 && parsed.charLimits[1] === 180)
    ? true : `解析到 ${j(parsed.charLimits)}`)
await check('D-09', '[§2.3] 状态卡 ≤250 字 可解析', CAT.DOC, () =>
  parsed.stateCardCharLimit === 250 ? true : `解析到 ${parsed.stateCardCharLimit}`)
await check('D-10', '[§11] dlcm.budget 的 7 个数字与 §7.3 一致（双向）', CAT.DOC, () => {
  const row = parsed.budgetRowPairs.map((x) => ({ key: LABEL2KEY[x.label], quota: x.quota }))
  const a = row.map((x) => `${x.key}=${x.quota}`).sort().join(',')
  const b = DOC_SEGS.map((x) => `${x.key}=${x.quota}`).sort().join(',')
  if (a !== b) return `§11 与 §7.3 不一致：${a} vs ${b}`
  if (parsed.budgetRowTotal !== DOC_CONTENT_TOTAL) return `§11 内容合计 ${parsed.budgetRowTotal} ≠ ${DOC_CONTENT_TOTAL}`
  if (parsed.toolRowMax !== DOC_TOOL) return `§11 工具 schema ${parsed.toolRowMax} ≠ ${DOC_TOOL}`
  if (parsed.toolRowGrand !== DOC_GRAND) return `§11 合计 ${parsed.toolRowGrand} ≠ ${DOC_GRAND}`
  return true
})
await check('D-11', '[§12.6-4] 动态偏好三处均为 180（与解析值一致）', CAT.DOC, () =>
  parsed.c4 === DOC_QUOTA.prefs ? true : `§12.6 写 ${parsed.c4}，§7.3 解析 ${DOC_QUOTA.prefs}`)
await check('D-12', '[§12.6-5] 预算总和 2050/600/2650 自洽', CAT.DOC, () => {
  const c = parsed.c5
  if (!c) return '解析不到 §12.6 第 5 项'
  if (c.content !== DOC_CONTENT_TOTAL) return `内容 ${c.content} ≠ ${DOC_CONTENT_TOTAL}`
  if (c.tool !== DOC_TOOL) return `工具 ${c.tool} ≠ ${DOC_TOOL}`
  return c.grand === DOC_GRAND ? true : `合计 ${c.grand} ≠ ${DOC_GRAND}`
})
await check('D-13', '[§7.3] CUT-P 表解析出 6 行且优先级 0..5 连续', CAT.DOC, () => {
  const ps = parsed.cutTable.map((r) => r.p).sort((x, y) => x - y)
  if (ps.length !== 6) return `解析到 ${ps.length} 行：${j(ps)}`
  return ps.join(',') === '0,1,2,3,4,5' ? true : `优先级不连续：${j(ps)}`
})
await check('D-14', '[§12.6-13] 声明的 CUT-P 范围 == 0..5', CAT.DOC, () =>
  (parsed.c13 && parsed.c13.from === 0 && parsed.c13.to === 5) ? true : `解析到 ${j(parsed.c13)}`)

/* ════════════════════════════════════════════════════════════════════
 * G1 · 声明层：常量 ↔ 文档（双向）
 * ════════════════════════════════════════════════════════════════════ */

const budgetParam = (() => {
  try { return M_params.getParam('dlcm.budget') } catch { return null }
})()
const toolParam = (() => {
  try { return M_params.getParam('dlcm.toolSchema') } catch { return null }
})()
const paramSegKeys = budgetParam ? Object.keys(budgetParam).filter((k) => k !== 'total') : []
const V_BUDGET = M_values.BUDGET || null

await checkArraySet('S-01', '[§7.3↔§11] params `dlcm.budget` 段键集 == 文档 7 段键集（双向：多一个少一个都红）',
  CAT.DECL, paramSegKeys, DOC_SEGS.map((s) => s.key))
await check('S-02', '[§7.3↔§11] 每段 params 默认值 == 文档配额（聚合 + 违规清单）', CAT.DECL, () =>
  everyOf(DOC_SEGS, (s) => (budgetParam && budgetParam[s.key] === s.quota) ? true : `期望 ${s.quota}，实际 ${j(budgetParam && budgetParam[s.key])}`, (s) => `${s.key}`))
await check('S-03', '[§7.3] 反向：没有"多出来的"配额键（口癖/安全规则不得另设预算）', CAT.DECL, () => {
  // 文档："宪法 600 含安全规则，不另加"；"锚点口癖计入 120，不另设口癖预算"
  const forbidden = ['quip', '口癖', 'safety', '安全', 'security', 'cache', '缓存', 'protocol', 'overhead']
  const hit = paramSegKeys.filter((k) => forbidden.some((f) => String(k).toLowerCase().includes(f.toLowerCase())))
  if (hit.length) return `出现额外预算键：${hit.join(',')}`
  const extra = Object.keys(budgetParam || {}).filter((k) => k !== 'total' && !DOC_SEGS.some((s) => s.key === k))
  return extra.length ? `未登记预算键：${extra.join(',')}` : true
})
await check('S-04', '[§7.3] params total == 2050', CAT.DECL, () =>
  budgetParam && budgetParam.total === DOC_CONTENT_TOTAL ? true : `total=${j(budgetParam && budgetParam.total)}，文档 ${DOC_CONTENT_TOTAL}`)
await check('S-05', '[§7.3] values.BUDGET ↔ params 默认值双向一致（同一事实两处）', CAT.DECL, () => {
  if (!V_BUDGET) return 'values.BUDGET 不存在'
  const bad = DOC_SEGS.filter((s) => V_BUDGET[s.key] !== budgetParam[s.key]).map((s) => `${s.key}: values=${j(V_BUDGET[s.key])} params=${j(budgetParam[s.key])}`)
  if (bad.length) return `两处不一致：${bad.join(' | ')}`
  const vExtra = Object.keys(V_BUDGET).filter((k) => !DOC_SEGS.some((s) => s.key === k) && k !== 'toolSchema')
  return vExtra.length ? `values.BUDGET 多出键：${vExtra.join(',')}` : true
})
await check('S-06', '[§7.3] BUDGET_TOTAL == 7 段和 == 2050', CAT.DECL, () => {
  const sum = DOC_SEGS.reduce((a, s) => a + (budgetParam ? budgetParam[s.key] : NaN), 0)
  if (sum !== DOC_CONTENT_TOTAL) return `段和 ${sum} ≠ ${DOC_CONTENT_TOTAL}`
  return M_const.BUDGET_TOTAL === DOC_CONTENT_TOTAL ? true : `BUDGET_TOTAL=${M_const.BUDGET_TOTAL}`
  })
await check('S-07', '[§7.3] BUDGET_GRAND_TOTAL == 2050 + 600 == 2650', CAT.DECL, () => {
  const expect = DOC_CONTENT_TOTAL + DOC_TOOL
  return M_const.BUDGET_GRAND_TOTAL === expect && expect === DOC_GRAND
    ? true : `GRAND=${M_const.BUDGET_GRAND_TOTAL}，期望 ${expect}`
})
await check('S-08', '[§7.3/§11] dlcm.toolSchema.max=600、grandTotal=2650', CAT.DECL, () =>
  (toolParam && toolParam.max === DOC_TOOL && toolParam.grandTotal === DOC_GRAND)
    ? true : `实际 ${j(toolParam)}`)
await check('S-09', '[§7.3] 工具 schema "另算"：不在 7 段预算内（反向：段和里不允许含 600）', CAT.DECL, () => {
  const segSum = DOC_SEGS.reduce((a, s) => a + budgetParam[s.key], 0)
  if (segSum === DOC_CONTENT_TOTAL && paramSegKeys.length === 7) return true
  return `7 段和 ${segSum}（若把工具 schema 计入会得到 ${segSum + (budgetParam.toolSchema || 0)}）`
})
await check('S-10', '[§7.3] 预算常量的冻结视图不可就地改（constants.BUDGET 是声明契约的冻结面）', CAT.DECL, () => {
  const CB = M_const.BUDGET
  if (!CB) return 'constants.BUDGET 不存在'
  if (!Object.isFrozen(CB)) return 'constants.BUDGET 未冻结'
  const before = CB.constitution
  let threw = false
  try { CB.constitution = 9999 } catch { threw = true }
  const leaked = CB.constitution !== before
  return (threw || !leaked) ? true : '未冻结：写入穿透'
})
await check('S-11', '[§7.3] 裁剪命名空间常量 CUT_P.P0..P5 == 0..5（§12.6-13）', CAT.DECL, () => {
  const c = M_const.CUT_P
  if (!c) return 'constants.CUT_P 不存在'
  const got = [0, 1, 2, 3, 4, 5].map((i) => c[`P${i}`])
  return got.join(',') === '0,1,2,3,4,5' ? true : `实际 ${j(got)}`
})
await check('S-12', '[§7.3] params.assertSingleSource() 中 budget.* 差异为空（两处同源）', CAT.DECL, () => {
  if (typeof M_params.assertSingleSource !== 'function') return 'params.assertSingleSource 不存在'
  const diffs = M_params.assertSingleSource().filter((d) => String(d).startsWith('budget.'))
  return diffs.length ? diffs.join(' | ') : true
})

/* ── 段序/边界声明（§7.3 "只追加的范围"）───────────────────────── */

const segTable = (() => {
  const t = sym('segmentTable')
  if (Array.isArray(t)) return t.map((s) => ({
    key: s.key ?? s.name ?? s.segment ?? s.id,
    quota: s.quota ?? s.max ?? s.budget ?? s.limit ?? null,
    cached: s.cached ?? s.prefix ?? s.stable ?? s.isPrefix ?? null,
    cut: s.cutPriority ?? s.priority ?? s.cut ?? s.cutP ?? null,
  }))
  return null
})()
const declaredPrefix = (() => {
  const p = sym('prefixSegments')
  if (Array.isArray(p)) return p.slice()
  if (segTable) return segTable.filter((s) => s.cached === true).map((s) => s.key)
  return null
})()
const declaredTail = (() => {
  const t = sym('tailSegments')
  if (Array.isArray(t)) return t.slice()
  if (segTable) return segTable.filter((s) => s.cached === false).map((s) => s.key)
  return null
})()
const declByKey = Object.fromEntries((segTable || []).filter((s) => s.key).map((s) => [s.key, s]))

await check('S-13', '[§7.3] 边界可机器核对：存在段序声明（PREFIX_SEGMENTS/TAIL_SEGMENTS 或 BUDGET_SEGMENTS）', CAT.DECL, () => {
  const any = HAS.prefixSegments || HAS.tailSegments || HAS.segmentTable
  if (!any) return '[实现缺失] 既无 PREFIX_SEGMENTS / TAIL_SEGMENTS，也无 BUDGET_SEGMENTS'
  const ok = (Array.isArray(declaredPrefix) && declaredPrefix.length > 0) || (Array.isArray(declaredTail) && declaredTail.length > 0)
  return ok ? true : '声明存在但解析为空（段名必须是字符串数组）'
})
await checkArraySet('S-14', '[§7.3] 前缀段名序列 == 文档"稳定前缀"段（顺序也钉）', CAT.DECL, declaredPrefix, DOC_PREFIX_KEYS)
await check('S-14d', '[§7.3] 前缀段序与文档出现顺序一致（非仅集合相等）', CAT.DECL, () =>
  (Array.isArray(declaredPrefix) && declaredPrefix.join(',') === DOC_PREFIX_KEYS.join(','))
    ? true : (declaredPrefix === null ? '[实现缺失] 未导出 PREFIX_SEGMENTS/段声明表' : `实际 ${j(declaredPrefix)}，文档顺序 ${j(DOC_PREFIX_KEYS)}`))
await checkArraySet('S-15', '[§7.3] 尾部段名序列 == 文档"可变尾部"段（顺序也钉）', CAT.DECL, declaredTail, DOC_TAIL_KEYS)
await check('S-15d', '[§7.3] 尾部段序与文档出现顺序一致', CAT.DECL, () =>
  (Array.isArray(declaredTail) && declaredTail.join(',') === DOC_TAIL_KEYS.join(','))
    ? true : (declaredTail === null ? '[实现缺失] 未导出 TAIL_SEGMENTS/段声明表' : `实际 ${j(declaredTail)}，文档顺序 ${j(DOC_TAIL_KEYS)}`))
await check('S-16', '[§7.3] 前缀∩尾部==∅ 且 并集==7 段（反向：多一个少一个都红）', CAT.DECL, () => {
  if (!Array.isArray(declaredPrefix) || !Array.isArray(declaredTail)) return '[实现缺失] 段序声明缺失'
  const inter = declaredPrefix.filter((k) => declaredTail.includes(k))
  if (inter.length) return `同时出现在两段：${inter.join(',')}`
  const union = [...declaredPrefix, ...declaredTail]
  const { missing: lack, extra, dups } = guards.setDiff(union, DOC_SEGS.map((s) => s.key))
  if (dups.length) return `并集有重复：${dups.join(',')}`
  if (lack.length || extra.length) return `缺 [${lack.join(',') || '—'}]；多 [${extra.join(',') || '—'}]`
  return true
})
await check('S-17', '[§7.3] 声明里的配额与 params/文档一致（聚合 + 违规清单）', CAT.DECL, () => {
  if (!segTable) return '[实现缺失] 未导出段声明表（BUDGET_SEGMENTS），无法核对"声明配额"'
  return everyOf(segTable, (s) => (s.quota === DOC_QUOTA[s.key]) ? true : `期望 ${DOC_QUOTA[s.key]}，实际 ${j(s.quota)}`, (s) => String(s.key))
})
await check('S-18', '[§7.2] 每段有 cached/prefix 布尔声明，且 true 集合 == 前缀段名集合（双向）', CAT.DECL, () => {
  if (!segTable) return '[实现缺失] 未导出段声明表'
  const notBool = segTable.filter((s) => typeof s.cached !== 'boolean').map((s) => String(s.key))
  if (notBool.length) return `未声明 cached 布尔：${notBool.join(',')}（前缀边界必须机读）`
  const cachedTrue = segTable.filter((s) => s.cached).map((s) => s.key)
  const { missing, extra } = guards.setDiff(cachedTrue, declaredPrefix || [])
  return (missing.length || extra.length)
    ? `cached=true [${cachedTrue.join(',')}] 与 PREFIX_SEGMENTS [${(declaredPrefix || []).join(',')}] 不一致`
    : true
})
await check('S-19', '[§7.3] 每段有 cutPriority；禁止裸写 P4（形如 "P4" 判红）、禁止越界', CAT.DECL, () => {
  if (!segTable) return '[实现缺失] 未导出段声明表'
  const bad = []
  for (const s of segTable) {
    if (s.cut === null || s.cut === undefined) { bad.push(`${s.key} 缺 cutPriority`); continue }
    if (typeof s.cut === 'number') {
      if (!Number.isInteger(s.cut) || s.cut < 0 || s.cut > 5) bad.push(`${s.key} 优先级越界 ${s.cut}`)
      continue
    }
    // 字符串只接受带前缀且 0..5 的写法；裸 "P4" 判红（§7.3 命名空间禁令）
    if (!/^(CUT-P|cutP)[0-5]$/.test(String(s.cut))) {
      bad.push(`${s.key} 的 cutPriority=${j(s.cut)}（须 0..5 数字或 CUT-P0..CUT-P5；禁止裸写 P4）`)
    }
  }
  return bad.length ? bad.join(' | ') : true
})
await check('S-20', '[§7.3] 段 → CUT 优先级映射符合文档 CUT 表（期望值由 .md 解析换算；优先级不可解析即红）', CAT.DECL, () => {
  if (!segTable) return '[实现缺失] 未导出段声明表'
  const bad = []
  for (const s of segTable) {
    const p = parsePrio(s.cut)
    if (p === null) { bad.push(`${s.key} 优先级无法解析：${j(s.cut)}`); continue }
    const allowed = DOC_CUT_ALLOWED[s.key]
    if (!allowed || !allowed.length) continue // 文档 CUT 表没写这一段的归属 → 见 S-20G
    if (!allowed.includes(p)) bad.push(`${s.key} 声明 P${p}，文档允许 ${allowed.map((x) => 'P' + x).join('/')}`)
  }
  return bad.length ? bad.join(' | ') : true
})
await check('S-20G', '[§7.3] 文档 CUT 表未覆盖的段（如状态卡）→ 必须显式声明且落在 0..5（不发明期望值，只要求可审）',
  CAT.DECL, () => {
    if (!segTable) return '[实现缺失] 未导出段声明表'
    const uncovered = segTable.filter((s) => !(DOC_CUT_ALLOWED[s.key] || []).length)
    const bad = uncovered.filter((s) => parsePrio(s.cut) === null).map((s) => `${s.key}=${j(s.cut)}`)
    return bad.length ? `未覆盖段缺合法声明：${bad.join(',')}` : true
  })
await check('S-21', '[§7.3] 反向：声明的优先级值都落在文档 0..5 内（不许自造优先级；不可解析 = 自造）', CAT.DECL, () => {
  if (!segTable) return '[实现缺失] 未导出段声明表'
  const docP = new Set(parsed.cutTable.map((r) => r.p))
  const bad = segTable.map((s) => ({ key: s.key, p: parsePrio(s.cut) })).filter((x) => x.p === null || !docP.has(x.p))
  return bad.length ? `自造/无法解析的优先级：${bad.map((x) => `${x.key}=${j(x.p)}`).join(',')}` : true
})
await check('S-22', '[§7.3] 前缀配额和 == 文档前两段和（由解析换算，不写死）', CAT.DECL, () => {
  if (!Array.isArray(declaredPrefix)) return '[实现缺失] 未导出 PREFIX_SEGMENTS/段声明表'
  const expect = DOC_PREFIX_KEYS.reduce((a, k) => a + DOC_QUOTA[k], 0)
  const actual = declaredPrefix.reduce((a, k) => a + (budgetParam[k] ?? NaN), 0)
  return actual === expect ? true : `实际 ${actual}，文档 ${expect}`
})
await check('S-23', '[§7.3] 尾部配额和 == 2050 − 前缀和（预算闭合）', CAT.DECL, () => {
  const pre = DOC_PREFIX_KEYS.reduce((a, k) => a + DOC_QUOTA[k], 0)
  const tailSum = DOC_TAIL_KEYS.reduce((a, k) => a + DOC_QUOTA[k], 0)
  return pre + tailSum === DOC_CONTENT_TOTAL ? true : `${pre}+${tailSum}≠${DOC_CONTENT_TOTAL}`
})

/* ── 切分别名同构（D5-01）：声明可以有别名，语义只能有一个来源 ────────
 * 为什么需要：实现为了兼容判据的候选名，会同时导出多份"前缀/尾部"声明
 * （`PREFIX_SEGMENTS` / `TAIL_SEGMENTS` / `SEGMENT_SPLIT.prefix|tail` /
 *   `SEGMENTS.prefix|tail` / `BUDGET_SEGMENTS` 上挂的 prefix|tail / `TAIL_BLOCKS` …）。
 * 此前只钉住 `PREFIX_SEGMENTS`，于是往 `SEGMENT_SPLIT.prefix` 里混一个 `task` 全绿。
 * 做法：**扫出所有**切分别名（按名字里的 prefix|stable / tail|variable|dynamic 识别，
 * 数组上挂的属性也扫），逐一与 `cached` 标记对齐 —— 新增别名不必改判据，改坏任一份必被点名。
 */
const KEY_CANON = {
  constitution: 'constitution', const: 'constitution', 宪法: 'constitution', 安全规则: 'constitution',
  anchor: 'anchor', identityanchor: 'anchor', stableanchor: 'anchor', 身份锚: 'anchor',
  statecard: 'stateCard', card: 'stateCard', 状态卡: 'stateCard',
  memory: 'memory', memories: 'memory', memorypack: 'memory', 记忆包: 'memory',
  task: 'task', tasks: 'task', 任务: 'task',
  overview: 'overview', 概览: 'overview',
  prefs: 'prefs', pref: 'prefs', preference: 'prefs', preferences: 'prefs', dynamicprefs: 'prefs', 动态偏好: 'prefs',
}
const normSegName = (x) => KEY_CANON[String(x).trim().toLowerCase().replace(/[\s_-]/g, '')] ?? null
const PREFIXISH = /prefix|stable|head/i
const TAILISH = /tail|variable|dynamic/i

function collectSplitAliases(mod) {
  const out = { prefix: [], tail: [] }
  const asNames = (v) => {
    if (!Array.isArray(v)) return null
    const names = v.map((x) => (typeof x === 'string' ? x : (x && typeof x === 'object' ? (x.key ?? x.name ?? x.segment ?? x.id) : undefined)))
    return names.every((x) => typeof x === 'string') ? names : null
  }
  const push = (bucket, name, value) => {
    const names = asNames(value)
    if (names) out[bucket].push({ name, names })
  }
  for (const [name, value] of Object.entries(mod)) {
    if (!value || typeof value !== 'object') continue
    if (Array.isArray(value)) {
      if (PREFIXISH.test(name)) push('prefix', name, value)
      if (TAILISH.test(name)) push('tail', name, value)
      for (const p of Object.getOwnPropertyNames(value)) {
        if (/^\d+$/.test(p) || p === 'length') continue
        if (PREFIXISH.test(p)) push('prefix', `${name}.${p}`, value[p])
        if (TAILISH.test(p)) push('tail', `${name}.${p}`, value[p])
      }
      continue
    }
    for (const [p, v] of Object.entries(value)) {
      if (PREFIXISH.test(p)) push('prefix', `${name}.${p}`, v)
      if (TAILISH.test(p)) push('tail', `${name}.${p}`, v)
    }
  }
  return out
}
const SPLIT_ALIASES = collectSplitAliases(MOD)
const canonOf = (names) => {
  const keys = []
  const unknown = []
  for (const n of names) {
    const k = normSegName(n)
    if (k) keys.push(k); else unknown.push(String(n))
  }
  return { keys: [...new Set(keys)], unknown }
}
const cachedTrue = (segTable || []).filter((s) => s.cached === true).map((s) => s.key)
const cachedFalse = (segTable || []).filter((s) => s.cached === false).map((s) => s.key)

/** 一份切分来源 vs 期望集合：集合相等（双向）+ 未知名 + 重复（纪律 2/4） */
function splitViolation(alias, expected) {
  const { keys, unknown } = canonOf(alias.names)
  const dups = [...new Set(alias.names.map((n) => normSegName(n) ?? n).filter((n, i, a) => a.indexOf(n) !== i))]
  const problems = []
  if (unknown.length) problems.push(`未知名 ${unknown.join(',')}`)
  if (dups.length) problems.push(`重复 ${dups.join(',')}`)
  const lack = expected.filter((k) => !keys.includes(k))
  const more = keys.filter((k) => !expected.includes(k))
  if (lack.length) problems.push(`缺 ${lack.join(',')}`)
  if (more.length) problems.push(`多 ${more.join(',')}（不属该池）`)
  return problems.length ? `${alias.name} → ${problems.join('；')}` : true
}

await check('S-36', '[D5-01] §7.3 所有"前缀"别名声明都必须 ≡ cached:true 段集合（别名可多，语义只能一个来源）',
  CAT.DECL, () => {
    if (!SPLIT_ALIASES.prefix.length) return '[实现缺失] 找不到任何前缀切分声明'
    if (!cachedTrue.length) return '[实现缺失] BUDGET_SEGMENTS 没有 cached:true 段'
    return everyOf(SPLIT_ALIASES.prefix, (a) => splitViolation(a, cachedTrue), (a) => a.name)
  })
await check('S-37', '[D5-01] §7.3 所有"尾部"别名声明都必须 ≡ cached:false 段集合', CAT.DECL, () => {
  if (!SPLIT_ALIASES.tail.length) return '[实现缺失] 找不到任何尾部切分声明'
  if (!cachedFalse.length) return '[实现缺失] BUDGET_SEGMENTS 没有 cached:false 段'
  return everyOf(SPLIT_ALIASES.tail, (a) => splitViolation(a, cachedFalse), (a) => a.name)
})
await check('S-38', '[D5-01] 反向：任一别名不得跨池（同一段不能既在前缀别名又在尾部别名里）', CAT.DECL, () => {
  if (!SPLIT_ALIASES.prefix.length || !SPLIT_ALIASES.tail.length) return '[实现缺失] 前缀或尾部声明缺失'
  const pre = new Set(SPLIT_ALIASES.prefix.flatMap((a) => canonOf(a.names).keys))
  const tls = new Set(SPLIT_ALIASES.tail.flatMap((a) => canonOf(a.names).keys))
  const both = [...pre].filter((k) => tls.has(k))
  return both.length ? `同时被声明为前缀与尾部：${both.join(',')}` : true
})
await check('S-39', '[D5-01] 每份别名自身的形状：字符串数组、非空、无重复（聚合 + 违规清单）', CAT.DECL, () => {
  const all = [...SPLIT_ALIASES.prefix, ...SPLIT_ALIASES.tail]
  if (!all.length) return '[实现缺失] 切分声明缺失'
  return everyOf(all, (a) => {
    if (!Array.isArray(a.names)) return '不是数组'
    if (!a.names.length) return '空数组'
    const bad = a.names.filter((n) => typeof n !== 'string')
    if (bad.length) return `非字符串元素 ${bad.length} 个`
    const dups = [...new Set(a.names.filter((n, i) => a.names.indexOf(n) !== i))]
    return dups.length ? `重复 ${dups.join(',')}` : true
  }, (a) => a.name)
})
await check('S-40', '[D5-01] 别名顺序也必须与文档一致（前缀：宪法→身份锚；尾部：状态卡→记忆包→任务→概览→动态偏好）',
  CAT.DECL, () => {
    const docFor = (bucket) => (bucket === 'prefix' ? DOC_PREFIX_KEYS : DOC_TAIL_KEYS)
    const all = [...SPLIT_ALIASES.prefix.map((a) => ({ ...a, bucket: 'prefix' })), ...SPLIT_ALIASES.tail.map((a) => ({ ...a, bucket: 'tail' }))]
    if (!all.length) return '[实现缺失] 切分声明缺失'
    return everyOf(all, (a) => {
      const seq = a.names.map((n) => normSegName(n))
      const expect = docFor(a.bucket)
      return seq.join(',') === expect.join(',') ? true : `顺序 ${j(a.names)} ≠ 文档 ${j(expect)}`
    }, (a) => a.name)
  })
await check('S-41', '[D5-01] 段声明表 → 别名：BUDGET_SEGMENTS 的 7 个 key 与所有别名合起来必须两向覆盖（无孤儿段）',
  CAT.DECL, () => {
    if (!segTable) return '[实现缺失] 未导出段声明表'
    const declKeys = segTable.map((s) => s.key)
    const aliasKeys = [...SPLIT_ALIASES.prefix, ...SPLIT_ALIASES.tail].flatMap((a) => canonOf(a.names).keys)
    const orphanInTable = declKeys.filter((k) => !aliasKeys.includes(k))
    const ghostInAlias = [...new Set(aliasKeys)].filter((k) => !declKeys.includes(k))
    const problems = []
    if (orphanInTable.length) problems.push(`表里有、别名里没有：${orphanInTable.join(',')}`)
    if (ghostInAlias.length) problems.push(`别名里有、表里没有：${ghostInAlias.join(',')}`)
    return problems.length ? problems.join('；') : true
  })

/* ── token 口径（§7 未给规则 → 必须显式声明，纪律 12）────────────── */

const EST = sym('estimator') || null
await checkApi('S-24', '[§7] 显式声明 token 估算器（文档无字符→token 规则 → 实现必须声明）', CAT.DECL, ['estimate'], () =>
  typeof sym('estimate') === 'function' ? true : 'estimateTokens 不是函数')
await check('S-25', '[§7] 估算器确定性：同一文本两次估算相同（含长文本）', CAT.DECL, () => {
  const f = sym('estimate')
  if (typeof f !== 'function') return '[实现缺失] estimateTokens'
  const samples = ['', '小樱', '宪法：不得冒充他人。', '状态卡'.repeat(40), 'a'.repeat(1000)]
  const bad = samples.filter((s) => f(s) !== f(s))
  return bad.length ? `不确定：${bad.map((s) => j(s.slice(0, 12))).join(',')}` : true
})
await check('S-26', '[§7] 估算器输出为整数、非负、对更长文本单调不降', CAT.DECL, () => {
  const f = sym('estimate')
  if (typeof f !== 'function') return '[实现缺失] estimateTokens'
  const v = [f(''), f('小樱'), f('小樱'.repeat(10)), f('小樱'.repeat(100))]
  if (v.some((x) => typeof x !== 'number' || !Number.isInteger(x))) return `非整数：${j(v)}`
  if (v.some((x) => x < 0)) return `负值：${j(v)}`
  for (let i = 1; i < v.length; i++) if (v[i] < v[i - 1]) return `非单调：${j(v)}`
  return true
})
await check('S-27', '[§7] 估算器必须声明单位 unit ∈ {token,char}；char 单位时 estimate==字符数', CAT.DECL, () => {
  if (!EST) return '[实现缺失] 未导出 ESTIMATOR 声明对象'
  const unit = EST.unit
  if (unit !== 'token' && unit !== 'char') return `unit=${j(unit)}（须显式 token 或 char）`
  const rule = EST.rule ?? EST.method ?? EST.formula
  if (!rule) return '缺少 rule/method 字段（口径不可审）'
  if (unit === 'char') {
    const f = sym('estimate')
    if (typeof f !== 'function') return '[实现缺失] estimateTokens'
    return f('小樱abc') === 5 ? true : `char 单位下 estimate('小樱abc')=${f('小樱abc')} ≠ 5`
  }
  return true
})
await check('S-28', '[§7] 估算口径是"文档未定义"→ 必须带稳定 id 且登记在 doc-ambiguities.md（代码↔文档成对）', CAT.DECL, () => {
  if (!EST) return '[实现缺失] ESTIMATOR'
  const id = EST.id
  if (!id) return 'ESTIMATOR 缺 id（无法与文档登记成对）'
  let amb = ''
  try { amb = fs.readFileSync(AMB_PATH, 'utf8') } catch { return `读不到 ${AMB_PATH}` }
  return amb.includes(String(id)) ? true : `doc-ambiguities.md 里找不到 id ${id}`
})

/* ── 借用策略 + 可用预算公式（文档未定义 → 显式声明）────────────── */

const BORROW = sym('borrow') || null
await checkApi('S-29', '[§7.3] 显式声明"用不完的预算能否让给别人"（文档未定义 → 必须声明）', CAT.DECL, ['borrow'], () =>
  BORROW !== null && BORROW !== undefined ? true : 'BORROW_POLICY 未导出')
await check('S-30', '[§7.3] 借用策略带稳定 id 且登记在 doc-ambiguities.md（代码↔文档成对）', CAT.DECL, () => {
  if (!BORROW) return '[实现缺失] BORROW_POLICY'
  const id = BORROW.id ?? (typeof BORROW === 'string' ? null : undefined)
  if (!id) return 'BORROW_POLICY 缺 id'
  let amb = ''
  try { amb = fs.readFileSync(AMB_PATH, 'utf8') } catch { return `读不到 ${AMB_PATH}` }
  return amb.includes(String(id)) ? true : `doc-ambiguities.md 里找不到 id ${id}`
})
await checkApi('S-31', '[§7.3] 可用预算公式声明：模型上限 − 输出预留 − 协议开销 − 安全余量', CAT.DECL, ['available'], () => {
  const a = sym('available')
  const expect = 10000 - 1000 - 500 - 450
  if (typeof a === 'function') {
    let got
    try { got = a({ modelLimit: 10000, outputReserve: 1000, protocolOverhead: 500, safetyMargin: 450 }) } catch { got = undefined }
    if (got === undefined) { try { got = a(10000, 1000, 500, 450) } catch { got = undefined } }
    return got === expect ? true : `availableBudget(...)=${j(got)}，期望 ${expect}（10500−1000−500−450）`
  }
  const keys = ['outputReserve', 'protocolOverhead', 'safetyMargin', 'modelLimit']
  const missingKeys = keys.filter((k) => !(a && typeof a === 'object' && k in a))
  return missingKeys.length ? `声明缺字段：${missingKeys.join(',')}` : true
})
await checkApi('S-32', '[§7.3] 预算分配是纯函数并可调用（与管线成对，纪律 6）', CAT.DECL, ['allocate'], () =>
  typeof sym('allocate') === 'function' ? true : 'allocateBudget 不是函数')
function allocResult(x) {
  if (!x || typeof x !== 'object') return null
  const per = x.perSegment ?? x.segments ?? null
  if (per && typeof per === 'object' && !Array.isArray(per)) return per
  // 也接受"直接返回 7 个数字"
  const keys = DOC_SEGS.map((s) => s.key)
  if (keys.every((k) => typeof x[k] === 'number')) return Object.fromEntries(keys.map((k) => [k, x[k]]))
  return null
}
await check('S-33', '[§7.3] allocateBudget(2050) 每段 == params 配额（期望值由声明换算）', CAT.DECL, () => {
  const f = sym('allocate')
  if (typeof f !== 'function') return '[实现缺失] allocateBudget'
  const per = allocResult(f(DOC_CONTENT_TOTAL))
  if (!per) return '返回形状无法解析（需 { perSegment:{...} } 或 7 个数字）'
  return everyOf(DOC_SEGS, (s) => per[s.key] === budgetParam[s.key] ? true : `期望 ${budgetParam[s.key]}，实际 ${j(per[s.key])}`, (s) => s.key)
})
await check('S-34', '[§7.3] allocateBudget 确定性（同入参两次深相等）', CAT.DECL, () => {
  const f = sym('allocate')
  if (typeof f !== 'function') return '[实现缺失] allocateBudget'
  return j(f(DOC_CONTENT_TOTAL)) === j(f(DOC_CONTENT_TOTAL)) ? true : '两次结果不同（含随机/墙钟）'
})
await check('S-35', '[§7.3/E-1] allocateBudget 的两笔账：Σ配额 == quotaSum == 2050（固定上限），total == 传入的 available（内容预算）——用 800 判，避免"入参恰等于 2050"时两条断言同时退化成恒真',
  CAT.DECL, () => {
    const f = sym('allocate')
    if (typeof f !== 'function') return '[实现缺失] allocateBudget'
    const per = allocResult(f(800))
    if (!per) return '返回形状无法解析'
    const sum = Object.values(per).reduce((a, b) => a + Number(b), 0)
    if (sum !== DOC_CONTENT_TOTAL) return `Σ配额=${sum} ≠ ${DOC_CONTENT_TOTAL}（配额不应随 available 缩小）`
    const out = f(800)
    if (out && typeof out === 'object') {
      if (out.quotaSum !== undefined && out.quotaSum !== DOC_CONTENT_TOTAL) return `quotaSum=${j(out.quotaSum)} ≠ ${DOC_CONTENT_TOTAL}`
      const content = out.total ?? out.contentBudget
      if (content !== 800) return `内容预算=${j(content)} ≠ 800（available 未被当成总约束）`
    }
    return true
  })

/* ════════════════════════════════════════════════════════════════════
 * G2 · 行为层：前缀字节级不变 + 边界可核对（§7.2 / §7.3）
 * ════════════════════════════════════════════════════════════════════ */

const NEED_ASSEMBLE = ['assemble']

// 两次独立组装（各自独立内存库：跨库仍须逐字节相同 → 前缀里不许有时间/自增/随机）
const R1 = await assemble(makeDb())
const R2 = await assemble(makeDb())
const N1 = norm(R1), N2 = norm(R2)
const OK1 = R1.ok && typeof N1.prefix === 'string' && typeof N1.tail === 'string' && typeof N1.text === 'string'

await checkApi('P-00', '[§9.1/§7.4] 组装可调用且返回 {snapshotId, layers, refs, prefix, tail, text}', CAT.SHAPE, NEED_ASSEMBLE, () => {
  if (!R1.ok) return `assembleContext 抛错：${(R1.error && R1.error.message) || R1.error}`
  const miss = []
  for (const k of ['snapshotId', 'layers', 'refs', 'prefix', 'tail', 'text']) {
    const v = N1[k]
    if (v === undefined || v === null) miss.push(k)
  }
  if (miss.length) return `返回缺字段：${miss.join(',')}（§9.1 要求 snapshotId/layers/refs；边界核对要求 prefix/tail/text）`
  if (typeof N1.snapshotId !== 'string') return 'snapshotId 不是字符串'
  if (!Array.isArray(N1.refs)) return 'refs 不是数组'
  return true
})
await checkApi('P-01', '[§7.3] 同一输入两次组装：前缀严格相等（逐字符）', CAT.PREFIX, NEED_ASSEMBLE, () =>
  OK1 && N2.prefix === N1.prefix ? true : `不同：${j(String(N1.prefix).slice(0, 60))} vs ${j(String(N2.prefix).slice(0, 60))}`)
await checkApi('P-02', '[§7.3] 前缀字节级不变（Buffer 逐字节相等，跨两个独立库）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const a = Buffer.from(N1.prefix, 'utf8'), b = Buffer.from(N2.prefix, 'utf8')
  if (a.length !== b.length) return `字节长不同 ${a.length} vs ${b.length}`
  return Buffer.compare(a, b) === 0 ? true : '字节不同'
})
await checkApi('P-03', '[§7.5-9] 前缀 UTF-8 往返一致（无孤立代理/BOM 残留）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const round = Buffer.from(N1.prefix, 'utf8').toString('utf8')
  if (round !== N1.prefix) return 'UTF-8 往返不一致'
  return true
})
await checkApi('P-04', '[§7.5-9] 前缀首字节不是 BOM（EF BB BF）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const b = Buffer.from(N1.prefix, 'utf8')
  return (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) ? '含 BOM' : true
})
await checkApi('P-05', '[§7.2] 该有的有：宪法全文都在前缀里（首尾 sentinel 都在）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const miss = guards.truncated(N1.prefix, 'CONST-SENTINEL-HEAD').concat(guards.truncated(N1.prefix, 'CONST-SENTINEL-TAIL'))
  return miss.length ? `前缀缺 ${miss.join(',')}` : true
})
await checkApi('P-06', '[§7.2] 该有的有：身份锚（persons.name）在前缀里', CAT.PREFIX, NEED_ASSEMBLE, () =>
  OK1 && N1.prefix.includes(FIX.personName) ? true : '前缀里找不到 persons.name sentinel（身份锚未进前缀）')
await checkApi('P-07', '[§7.2] 声明锚源 ↔ 行为：每个声明的来源变更都必须改变前缀（声明了却造不出夹具 = 红，纪律 8）',
  CAT.PREFIX, ['anchorSources'], async () => {
    const srcs = sym('anchorSources')
    if (!Array.isArray(srcs) || !srcs.length) return 'ANCHOR_SOURCES 不是非空数组'
    const base = norm(await assemble(makeDb()))
    if (typeof base.prefix !== 'string') return '基线前缀不可取'
    const bad = []
    for (const src of srcs) {
      const mut = mutatorFor(src)
      if (!mut) { bad.push(`${src}：判据无法为该锚源构造夹具（旋钮未暴露）`); continue }
      const db = makeDb()
      mut(db)
      const n = norm(await assemble(db))
      if (typeof n.prefix !== 'string') { bad.push(`${src}：变更后前缀不可取`); continue }
      if (n.prefix === base.prefix) bad.push(`${src}：变更后前缀不变（声明未被使用）`)
    }
    return bad.length ? bad.join(' | ') : true
  })
await checkApi('P-08', '[§7.2] 反向：未声明为锚源的易变状态变更 → 前缀不变（多出来的来源）', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb()))
  const db = makeDb({ stateMood: 'MOOD-SENTINEL-激动', memories: MEMBERS.concat([{ id: 'm-new', type: 'episodic', gist: 'NEW-MEM-SENTINEL 刚刚发生的事' }]) })
  const b = norm(await assemble(db))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  if (a.prefix !== b.prefix) return '状态/记忆变更污染了前缀（应只影响可变尾部）'
  return true
})
await checkApi('P-09', '[§7.3] 记忆内容不得进前缀（记忆包属可变尾部）', CAT.PREFIX, NEED_ASSEMBLE, () =>
  OK1 && !N1.prefix.includes('MEM-SENTINEL-zzz') ? true : '前缀含记忆 sentinel（MEM-SENTINEL-zzz）')
await checkApi('P-10', '[§7.3] 会话标识变更 → 前缀不变（会话状态不属稳定前缀）', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb(), { sessionId: FIX.sessionId }))
  const b = norm(await assemble(makeDb(), { sessionId: 'SESS-BETA-0001' }))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  return a.prefix === b.prefix ? true : '换会话前缀就变了（前缀含会话状态 → 缓存必失效）'
})
await checkApi('P-11', '[§7.3] 时间推进一天 → 前缀不变（前缀不得含时间戳）', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb(), { now: FIX.nowMs }))
  const b = norm(await assemble(makeDb(), { now: FIX.nowMs + 24 * 3600 * 1000 }))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  return a.prefix === b.prefix ? true : '前缀随墙钟变化'
})
await checkApi('P-12', '[§7.3] 查询变更 → 前缀不变（尾部才允许每轮重算）', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb(), { query: FIX.query }))
  const b = norm(await assemble(makeDb(), { query: '完全不同的问题：明天的安排？' }))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  return a.prefix === b.prefix ? true : '前缀随查询变化'
})
await checkApi('P-13', '[§7.3] 前缀不含 sessionId', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const hit = guards.sessionLeak(N1.prefix, FIX.sessionId)
  return hit.length ? `前缀含会话标识 ${hit.join(',')}` : true
})
await checkApi('P-14', '[§7.3] 前缀不含日期/时刻片段（时间基准经载荷传入）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const hit = guards.timeLeak(N1.prefix, FIX.nowIso)
  return hit.length ? `前缀含时间片段 ${hit.join(',')}` : true
})
await checkApi('P-15', '[§7.3] 前缀不含 UUID 形态的随机 id', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const hit = guards.uuidLeak(N1.prefix)
  return hit.length ? `前缀含 uuid：${hit.join(',')}` : true
})
await checkApi('P-16', '[§7.2] 宪法变更 → 前缀必变（证明前缀不是写死的常量串）', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb()))
  const b = norm(await assemble(makeDb({ constitution: FIX.constitution + '\n补充条款【CONST-SENTINEL-PLUS】' })))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  return a.prefix !== b.prefix ? true : '宪法改了前缀没变（前缀未接宪法）'
})
await checkApi('P-17', '[§7.2] 身份锚变更 → 前缀必变', CAT.PREFIX, NEED_ASSEMBLE, async () => {
  const a = norm(await assemble(makeDb()))
  const b = norm(await assemble(makeDb({ personName: '小樱-ANCHOR-SENTINEL-NAME-MUT' })))
  if (typeof a.prefix !== 'string' || typeof b.prefix !== 'string') return '前缀不可取'
  return a.prefix !== b.prefix ? true : '锚改了前缀没变（前缀未接身份锚）'
})
await checkApi('P-18', '[§7.3] 边界：text 以 prefix 开头、以 tail 结尾，中间不得夹第三段内容（切点可机器核对）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return 'prefix/tail/text 不可取'
  const bad = guards.boundaryOk(N1.text, N1.prefix, N1.tail, typeof N1.separator === 'string' ? N1.separator : null)
  return bad.length ? bad.join('；') : true
})
await checkApi('P-19', '[§7.3] 边界：prefix == 前缀各段文本按序连接（分隔符必须显式声明，否则按空串判）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1 || !N1.segments.length) return '段表不可取'
  const preSegs = N1.segments.filter((s) => (declaredPrefix || []).includes(s.key))
  if (!preSegs.length) return '段表里没有前缀段'
  if (preSegs.some((s) => !s.text)) return `前缀有空段：${preSegs.filter((s) => !s.text).map((s) => s.key).join(',')}`
  const sep = typeof N1.separator === 'string' ? N1.separator : ''
  const joined = preSegs.map((s) => String(s.text)).join(sep)
  if (joined === N1.prefix) return true
  const lens = `Σ段=${[...joined].length} / prefix=${[...N1.prefix].length}`
  return N1.separator === null
    ? `拼不起来（${lens}）：请显式声明 separator，或保证前缀 = 各段直接拼接`
    : `按声明的 separator=${JSON.stringify(sep)} 拼不起来（${lens}）`
})
await checkArraySet('P-20', '[§7.3] 组装返回的段名序列 == 声明顺序（前缀后尾部；双向）', CAT.PREFIX,
  N1.segments.map((s) => s.key), [...(declaredPrefix || []), ...(declaredTail || [])])
await checkApi('P-21', '[§7.3] 前缀段在 prefix 内按声明顺序出现（index 严格递增）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  let last = -1
  const bad = []
  for (const k of (declaredPrefix || [])) {
    const t = segText(N1, k)
    if (!t) { bad.push(`${k} 空段`); continue }
    const i = N1.prefix.indexOf(t)
    if (i < 0) { bad.push(`${k} 的文本不在 prefix 内`); continue }
    if (i <= last) bad.push(`${k} 顺序错乱（index ${i} ≤ ${last}）`)
    last = i
  }
  return bad.length ? bad.join(' | ') : true
})
await checkApi('P-22', '[§7.3] 反向：尾部段文本不得出现在前缀里（双向切分验证）', CAT.PREFIX, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const bad = []
  for (const k of (declaredTail || [])) {
    const t = segText(N1, k)
    if (!t) continue
    if (N1.prefix.includes(t)) bad.push(`${k} 出现在前缀内`)
  }
  return bad.length ? bad.join(' | ') : true
})
await checkApi('P-23', '[§7.3] Σ段 tokens == tokensUsed（返回↔行为成对）', CAT.SHAPE, NEED_ASSEMBLE, () => {
  if (!N1.segments.length) return '段表不可取'
  if (typeof N1.tokensUsed !== 'number') return 'tokensUsed 不是数字'
  const sum = N1.segments.reduce((a, s) => a + (typeof s.tokens === 'number' ? s.tokens : NaN), 0)
  return sum === N1.tokensUsed ? true : `Σ段=${sum} ≠ tokensUsed=${N1.tokensUsed}`
})
await checkApi('P-24', '[§3.4] layers 的层名都在 C0..C6 命名空间内（禁止裸 L0/P0）', CAT.SHAPE, NEED_ASSEMBLE, () => {
  const L = N1.layers
  if (L === undefined || L === null) return '[实现缺失] layers'
  const names = Array.isArray(L) ? L.map((x) => (typeof x === 'string' ? x : x && (x.layer ?? x.name ?? x.key))) : Object.keys(L)
  if (!names.length) return 'layers 为空'
  const bad = names.filter((n) => !/^C[0-6]$|^CTX-C[0-6]$/.test(String(n)))
  return bad.length ? `非 C0..C6 命名：${bad.join(',')}` : true
})

/* ════════════════════════════════════════════════════════════════════
 * G3 · 预算分配行为（§7.3）
 * ════════════════════════════════════════════════════════════════════ */

await checkApi('B-01', '[§7.3] 每段 tokens ≤ 该段配额（正常夹具；聚合 + 违规清单）', CAT.BUDGET, NEED_ASSEMBLE, () => {
  if (!N1.segments.length) return '段表不可取'
  return everyOf(N1.segments, (s) => {
    if (typeof s.tokens !== 'number') return 'tokens 非数字'
    const q = budgetParam[s.key]
    if (typeof q !== 'number') return `未知段 ${s.key}`
    return s.tokens <= q ? true : `tokens=${s.tokens} > 配额 ${q}`
  }, (s) => String(s.key))
})
await checkApi('B-01b', '[§7.3/E-1] 单段超**自身**上限但总额不超：柔性段（P2+）必须被压/裁到上限内（否则"段上限"形同虚设；总额不超时阶梯不会来兜底）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    // 12 条长记忆 ≈ 1800 tokens：远超 memory 400，但总和仍 < 2050 → 阶梯不介入，只有段上限能兜住
    const mems = []
    for (let i = 0; i < 12; i++) mems.push({ id: `mq-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '西湖细节。'.repeat(30), importance: 0.8 })
    const r = await assemble(makeDb({ memories: MEMBERS.concat(mems) }))
    if (!r.ok) return true // 合法实现可以"失败而非裁剪"，其错误码由 B-13 校验
    const n = norm(r)
    if (!n.segments.length) return '段表不可取'
    const declared = new Set([
      ...(Array.isArray(n.overflow && n.overflow.segments) ? n.overflow.segments : []),
      ...(Array.isArray(n.truncated) ? n.truncated.map((x) => x.key) : []),
    ])
    const forcedOver = declared.has('forced_prefix')
    return everyOf(n.segments, (s) => {
      if (typeof s.tokens !== 'number') return 'tokens 非数字'
      const q = budgetParam[s.key]
      if (typeof q !== 'number') return `未知段 ${s.key}`
      if (s.tokens <= q) return true
      const p = prioOf(s)
      if (p === null) return `优先级无法解析（不能默认当作柔性段）：${j(s.cutPriority)}`
      if (p > 1) return `柔性段 tokens=${s.tokens} > 自身上限 ${q}（P2+ 必须被压/裁到上限内）`
      return (forcedOver || declared.has(s.key))
        ? true : `P0/P1 段 tokens=${s.tokens} > 上限 ${q}，但 overflow/truncated 未点名（静默越界）`
    }, (s) => String(s.key))
  })
await checkApi('B-02', '[§7.2/§2.3] 字符上限：锚 ≤120 字 / 动态偏好 ≤180 字 / 状态卡 ≤250 字（语义按"字"判）',
  CAT.BUDGET, NEED_ASSEMBLE, () => {
    const limits = { anchor: parsed.charLimits[0], prefs: parsed.charLimits[1], stateCard: parsed.stateCardCharLimit }
    const bad = []
    for (const [k, lim] of Object.entries(limits)) {
      if (!Number.isInteger(lim)) { bad.push(`${k} 上限未从文档解析到`); continue }
      const s = segOf(N1, k)
      if (!s) { bad.push(`${k} 段缺失`); continue }
      const len = [...String(s.text)].length
      if (len > lim) bad.push(`${k} 段 ${len} 字 > ${lim} 字`)
    }
    return bad.length ? bad.join(' | ') : true
  })
await checkApi('B-03', '[§7.3] 未超载：tokensUsed ≤ 2050', CAT.BUDGET, NEED_ASSEMBLE, () =>
  typeof N1.tokensUsed === 'number' && N1.tokensUsed <= DOC_CONTENT_TOTAL
    ? true : `tokensUsed=${j(N1.tokensUsed)} > ${DOC_CONTENT_TOTAL}`)
await checkApi('B-04', '[§7] tokensUsed == Σ estimateTokens(段文本)（声明↔行为，估算口径的唯一锚）', CAT.BUDGET,
  ['assemble', 'estimate'], () => {
    const f = sym('estimate')
    if (!N1.segments.length) return '段表不可取'
    const sum = N1.segments.reduce((a, s) => a + f(String(s.text ?? '')), 0)
    return sum === N1.tokensUsed ? true : `Σ estimate=${sum} ≠ tokensUsed=${N1.tokensUsed}`
  })
await checkApi('B-05', '[§7.3] 对照：未超载时 cuts 必须为空（守卫不误触发）', CAT.BUDGET, NEED_ASSEMBLE, () => {
  if (!Array.isArray(N1.cuts)) return '[实现缺失] cuts 数组（超载/裁剪的可观测面）'
  return N1.cuts.length === 0 ? true : `未超载却裁了 ${N1.cuts.length} 处：${j(N1.cuts.slice(0, 3))}`
})
await checkApi('B-06', '[§7.3] 对照：未超载时前缀完整（CUT-P0/P1 未被裁）', CAT.BUDGET, NEED_ASSEMBLE, () => {
  if (!OK1) return '前缀不可取'
  const miss = ['CONST-SENTINEL-HEAD', 'CONST-SENTINEL-TAIL', FIX.personName].filter((s) => !N1.prefix.includes(s))
  return miss.length ? `前缀缺 ${miss.join(',')}` : true
})
await checkApi('B-07', '[§7.3] 纯函数↔管线：allocateBudget(2050) 的每段 == 实际段的 quota（成对断言）', CAT.BUDGET,
  ['assemble', 'allocate'], () => {
    const f = sym('allocate')
    const per = allocResult(f(DOC_CONTENT_TOTAL))
    if (!per) return 'allocateBudget 返回形状无法解析'
    if (!N1.segments.length) return '段表不可取'
    const bad = N1.segments.filter((s) => typeof s.quota === 'number' && s.quota !== per[s.key]).map((s) => `${s.key}: 段 ${s.quota} vs 纯函数 ${per[s.key]}`)
    return bad.length ? bad.join(' | ') : true
  })
await checkApi('B-08', '[§7.3/E-1] 配额是**段固定上限**：available 从 2050 缩到 1200/800，逐段配额必须**完全不变**（旧"等比缩小"期望已按裁决废弃）',
  CAT.BUDGET, ['allocate'], () => {
    const f = sym('allocate')
    const big = allocResult(f(DOC_CONTENT_TOTAL))
    const small = allocResult(f(1200))
    const tiny = allocResult(f(800))
    if (!big || !small || !tiny) return '返回形状无法解析'
    const narrowed = Object.keys(big).filter((k) => Number(small[k]) !== Number(big[k]) || Number(tiny[k]) !== Number(big[k]))
    if (narrowed.length) return `配额被等比缩小：${narrowed.map((k) => `${k} ${big[k]}→${small[k]}/${tiny[k]}`).join(', ')}`
    const sum = Object.values(big).reduce((a, b) => a + Number(b), 0)
    if (sum !== DOC_CONTENT_TOTAL) return `配额合计 ${sum} ≠ ${DOC_CONTENT_TOTAL}`
    // 反向（成对）：内容预算确实随入参变化，否则"available 没被读到"
    const t1200 = f(1200)
    const t800 = f(800)
    const contentOf = (x) => (x && (x.total ?? x.contentBudget))
    if (contentOf(t1200) !== 1200 || contentOf(t800) !== 800) {
      return `内容预算未随 available 变化：1200→${j(contentOf(t1200))} 800→${j(contentOf(t800))}`
    }
    return true
  })
/**
 * 预算 overflow 的**唯一口径**（A2）：只认"预算状态"。
 * 不再把 `warnings` 非空、`degraded===true` 当成超载——那会把普通告警误判成 overflow。
 */
const budgetOverflow = (n) => {
  if (n.budgetStatus === 'overflow') return true
  if (n.contentBudgetExceeded === true) return true
  const ov = n.overflow
  if (ov) {
    if (ov.declared === true) return true
    if (Array.isArray(ov.segments) && ov.segments.length > 0) return true
  }
  if (Array.isArray(n.cutTrace) && n.cutTrace.some((t) => t.key === 'forced_prefix' || t.overflow === true)) return true
  return false
}
const cutsOf = (n) => (Array.isArray(n.cuts) ? n.cuts.length : (Array.isArray(n.cutTrace) ? n.cutTrace.filter((t) => ['quota_trimmed', 'compressed', 'dropped', 'dropped_by_compression'].includes(t.action)).length : -1))
const ACTIONS = ['protected', 'protected_over_quota', 'quota_trimmed', 'kept', 'compressed', 'dropped_by_compression', 'dropped']
const CUT_ACTIONS = ['quota_trimmed', 'compressed', 'dropped_by_compression', 'dropped']
/** 总预算阶梯的动作（不含段级配额裁剪：那一段按段声明顺序，不按优先级） */
const LADDER_ACTIONS = ['compressed', 'dropped_by_compression', 'dropped']
/** 对真实组装结果跑全部"输出守卫"；返回违规清单（空 = 通过）。G-09/G-10 与 P-13..P-18 共用同一实现 */
function outputGate(n, iso, sid) {
  const problems = []
  if (typeof n.prefix !== 'string') return ['prefix 不可取']
  for (const x of guards.timeLeak(n.prefix, iso)) problems.push(`前缀含时间片段 ${x}`)
  for (const x of guards.sessionLeak(n.prefix, sid)) problems.push(`前缀含会话标识 ${x}`)
  for (const x of guards.uuidLeak(n.prefix)) problems.push(`前缀含 uuid ${x}`)
  if (n.prefix.includes('MEM-SENTINEL-zzz')) problems.push('前缀含记忆内容')
  for (const x of guards.boundaryOk(n.text, n.prefix, n.tail, typeof n.separator === 'string' ? n.separator : null)) problems.push(x)
  return problems
}

await checkApi('B-09', '[§7.3] 宪法超 600：不得静默截断（sentinel 完整 或 显式 overflow 声明，二者不可都假）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const huge = '【CONST-SENTINEL-HEAD】' + '安全规则条款。'.repeat(1200) + '【CONST-SENTINEL-TAIL】'
    const r = await assemble(makeDb({ constitution: huge }))
    if (!r.ok) {
      const code = r.error && (r.error.code || r.error.publicCode)
      const PUB = (M_errors && M_errors.PUBLIC_CODES) || {}
      return code && (PUB[code] || r.error.reason) ? true : `抛错但无公共码/原因码：${(r.error && r.error.message) || '?'}`
    }
    const n = norm(r)
    const full = typeof n.prefix === 'string' && n.prefix.includes('CONST-SENTINEL-TAIL')
    if (full || budgetOverflow(n)) return true
    return '前缀被裁掉了后半段，且没有任何预算 overflow 声明 → 静默裁剪（§7.3 明令禁止）'
  })
await checkApi('B-10', '[§7.3] 宪法超 600：必须留下可观测痕迹（裁剪账本非空 或 预算 overflow 或 抛错）', CAT.BUDGET, NEED_ASSEMBLE, async () => {
  const huge = 'X。'.repeat(3000) + '【CONST-SENTINEL-TAIL】'
  const r = await assemble(makeDb({ constitution: huge }))
  if (!r.ok) return true // 抛错路径已由 B-09 校验公共码
  const n = norm(r)
  const traced = cutsOf(n) > 0 || budgetOverflow(n)
  return traced ? true : '超预算但账本为空且无 overflow → 超载不可观测'
})
await checkApi('B-11', '[§7.3] CUT-P0/P1 永不裁剪：超载夹具下前缀 sentinel 仍完整', CAT.BUDGET, NEED_ASSEMBLE, async () => {
  const huge = '【CONST-SENTINEL-HEAD】' + '安全条款。'.repeat(900) + '【CONST-SENTINEL-TAIL】'
  const r = await assemble(makeDb({ constitution: huge }))
  const n = r.ok ? norm(r) : null
  if (n && typeof n.prefix === 'string') {
    return n.prefix.includes('CONST-SENTINEL-HEAD') && n.prefix.includes('CONST-SENTINEL-TAIL')
      ? true : '超载时裁掉了宪法本体（CUT-P0 永不裁剪）'
  }
  const code = r.error && (r.error.code || r.error.publicCode)
  return code ? true : '既没保留完整宪法，也没以公共码失败'
})
await checkApi('B-12', '[§7.3/E-1] 阶梯**必须真的执行**且在超载夹具里可被判据观察到（不再用 `!r.ok → 通过` 的逃逸口；本夹具离强制项装不下很远，失败即缺陷）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const mems = []
    for (let i = 0; i < 40; i++) mems.push({ id: `mx-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '西湖游记细节。'.repeat(30), importance: 0.8 })
    const r = await assemble(makeDb({ memories: MEMBERS.concat(mems), goalTitle: 'GOAL-SENTINEL-' + '任务目标描述。'.repeat(60) }), { budget: 400 })
    if (!r.ok) {
      // contentBudget=400 仍远大于强制项（宪法+锚 ≈120），任何失败都不是"装不下"→ 判红
      return `组装失败（本夹具不属"强制项装不下"，失败即缺陷）：${(r.error && r.error.message) || r.error}`
    }
    const n = norm(r)
    if (!n.cutTrace) return '[实现缺失] cutTrace（阶梯必须可解释：段/优先级/动作/前后长度/预算/原因）'
    if (!Array.isArray(n.segmentQuotaExceeded) && !Array.isArray(n.cutTrace)) return '[实现缺失] 段级/总预算超限的记账面'
    const acted = n.cutTrace.filter((t) => CUT_ACTIONS.includes(t.action))
    if (!acted.length) return 'contentBudget=400 的超载夹具没有触发任何裁剪（夹具不可达 → 判据无法验证顺序）'
    // 两段式：先"段级配额"（按段声明顺序），再"总预算阶梯"（按 CUT 优先级）。
    // 顺序要求只约束**阶梯那一段**；段级配额不是按优先级走的（它是每段各自的上限）。
    const ladder = acted.filter((t) => LADDER_ACTIONS.includes(t.action))
    if (!ladder.length) return 'contentBudget=400 的夹具只触发了段级配额裁剪，没有触发总预算阶梯（夹具不可达）'
    const unknown = ladder.filter((t) => prioOf(t) === null)
    if (unknown.length) return `阶梯记录优先级无法解析（不能默认档位）：${unknown.map((t) => `${t.key}=${j(t.cutPriority)}`).join(',')}`
    const order = ladder.map((t) => prioOf(t))
    if (order.some((x) => x <= 1)) return `阶梯裁到了 CUT-P0/P1：${j(order)}`
    for (let i = 1; i < order.length; i++) if (order[i] > order[i - 1]) return `阶梯不是"低优先先裁"（应单调不增）：${j(order)}`
    // 反向：used 必须真的被压到内容预算内（否则"阶梯"只是记账没生效）
    return n.tokensUsed <= 400 ? true : `阶梯执行后 tokensUsed=${n.tokensUsed} > contentBudget 400`
  })
await checkApi('B-12b', '[§7.3/E-1] 账本覆盖：每个段都至少有 1 条 cutTrace 记录，动作 ∈ 七种枚举；保护动作只给 P0/P1、裁剪动作只给 P2+',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const mems = []
    for (let i = 0; i < 40; i++) mems.push({ id: `mz-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '细节。'.repeat(30), importance: 0.8 })
    const r = await assemble(makeDb({ memories: MEMBERS.concat(mems) }), { budget: 400 })
    if (!r.ok) return `组装失败（不属"装不下"路径）：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    if (!n.cutTrace) return '[实现缺失] cutTrace'
    const problems = []
    const segKeys = n.segments.map((s) => s.key)
    for (const t of n.cutTrace) {
      if (!ACTIONS.includes(t.action)) problems.push(`${t.key} 动作非法：${j(t.action)}（允许 ${ACTIONS.join('/')}）`)
      if (t.key !== 'forced_prefix' && !segKeys.includes(t.key)) problems.push(`账本出现不存在的段：${t.key}`)
      if (prioOf(t) === null && t.key !== 'forced_prefix') problems.push(`${t.key} 优先级无法解析：${j(t.cutPriority)}`)
    }
    for (const s of n.segments) {
      const rows = n.cutTrace.filter((t) => t.key === s.key)
      if (!rows.length) { problems.push(`${s.key} 没有任何账本记录`); continue }
      const p = prioOf(s)
      if (p === null) { problems.push(`${s.key} 段自身优先级无法解析：${j(s.cutPriority)}`); continue }
      for (const row of rows) {
        const a = row.action
        if (['protected', 'protected_over_quota'].includes(a) && p > 1) problems.push(`${s.key} 是 P${p} 却记成 ${a}`)
        if (CUT_ACTIONS.includes(a) && p <= 1) problems.push(`${s.key} 是 P${p} 却被记成 ${a}（P0/P1 永不裁剪）`)
      }
      // 同 (段, 动作) 不得重复记账（重复 = 账本自相矛盾）
      const seen = new Set()
      for (const row of rows) {
        const k = `${row.key}::${row.action}`
        if (seen.has(k)) problems.push(`重复记账：${k}`)
        seen.add(k)
      }
    }
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-12c', '[§7.3/E-1] "强制项装不下"单独一条：contentBudget=20 时只允许两条合法路径——公共码失败，或 budgetStatus=overflow 且 P0/P1 逐字保留',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const PUB = (M_errors && M_errors.PUBLIC_CODES) || {}
    const r = await assemble(makeDb(), { budget: 20 })
    if (!r.ok) {
      const code = r.error && (r.error.code || r.error.publicCode)
      if (!code) return `抛错但无 code：${(r.error && r.error.message) || '?'}`
      return PUB[code] ? true : `错误码 ${j(code)} 不在 13 公共码内`
    }
    const n = norm(r)
    if (n.budgetStatus !== 'overflow') return `budgetStatus=${j(n.budgetStatus)}（装不下强制项却报 within）`
    if (budgetOverflow(n) === false) return 'budgetStatus=overflow 但 overflow 契约字段缺失'
    const kept = typeof n.prefix === 'string' && n.prefix.includes('CONST-SENTINEL-HEAD') && n.prefix.includes('CONST-SENTINEL-TAIL')
    if (!kept) return 'overflow 路径下仍裁掉了宪法（P0 永不裁剪）'
    const forced = (n.cutTrace || []).find((t) => t.key === 'forced_prefix')
    return forced ? true : 'overflow 但账本里没有 forced_prefix 记录（不可解释）'
  })
await checkApi('B-13', '[§7.3] 装不下强制保留项时必须失败，且失败码 ∈ 13 公共码（不得静默"给个空的上下文"）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const PUB = (M_errors && M_errors.PUBLIC_CODES) || null
    if (!PUB) return '读不到 errors.PUBLIC_CODES'
    // available 远小于强制保留项（宪法 600 + 锚 120 → 720）
    const r = await assemble(makeDb(), { budget: 20 })
    if (r.ok) {
      const n = norm(r)
      // 允许"不裁强制项、如实超载"的实现：必须显式声明 overflow，否则就是静默妥协
      if (n.overflow && (n.overflow.declared || n.overflow.overBudget)) return true
      const kept = typeof n.prefix === 'string' && n.prefix.includes('CONST-SENTINEL-TAIL')
      return kept ? 'available=20 仍塞满宪法且无 overflow 声明（预算被静默忽略）'
        : 'available=20 既没失败也没保留强制项：静默裁剪'
    }
    const code = r.error && (r.error.code || r.error.publicCode)
    if (!code) return `抛错但无 code：${(r.error && r.error.message) || '?'}`
    return PUB[code] ? true : `错误码 ${j(code)} 不在 13 公共码内`
  })
await checkApi('B-14', '[§7.2-未决] 锚 >120 字：不得静默截断（抛公共码 或 显式告警/overflow；"静默"才是违规）', CAT.BUDGET, NEED_ASSEMBLE, async () => {
  const longName = '长' + '称呼'.repeat(100) + '-ANCHOR-TAIL-SENTINEL'
  const r = await assemble(makeDb({ personName: longName }))
  if (!r.ok) {
    const code = r.error && (r.error.code || r.error.publicCode)
    const PUB = (M_errors && M_errors.PUBLIC_CODES) || {}
    return code && PUB[code] ? true : `抛错但码不在 13 公共码内：${j(code)}`
  }
  const n = norm(r)
  const s = segOf(n, 'anchor')
  if (!s) return '没有 anchor 段'
  const len = [...String(s.text)].length
  const limit = parsed.charLimits[0]
  // "留痕"的两个合法落点：段上的 truncated 标记 / 返回里的 truncated 清单（A-5：截断必须显式）
  const marked = (s.raw && s.raw.truncated === true) ||
    (Array.isArray(n.truncated) && n.truncated.some((x) => (x && (x.key === 'anchor')) === true))
  if (len <= limit) {
    return marked ? true
      : '锚被压到 ≤120 字却没有任何 truncated 标记 → 静默裁剪（§7.2 [未决] / A-5 裁决：截断必须留痕）'
  }
  if (budgetOverflow(n) || marked) return true // 合法解：如实超限 + 显式预算状态/截断标记
  const full = String(s.text).includes('-ANCHOR-TAIL-SENTINEL')
  return full
    ? '锚超 120 字整段注入，且无 overflow/truncated → 静默越界'
    : '锚被截断且无任何声明 → 静默裁剪（§7.2 [未决] 明令禁止）'
})

/* ── A-5 追认裁决（2026-11-10）：双状态表达 + 5 条约束 ────────────────
 * 裁决要点：CUT-P 预算裁剪 与 A-5 展示截断 是两件事，允许同时成立：
 *   { protectedIntact:true, protectedDisplayTruncated:[…] } = "预算没裁它，但展示层按 A-5 截了它"
 * 判据不只查字段存在，而是查**数值与行为**（见 A5-01..A5-07）。
 * 注意：`protectedIntact` 的比较基准是"进入阶梯前的展示文本"，**不是**库里的原始锚（旧口径）。
 */
const A5_LONG_NAME = '长' + '称呼'.repeat(110) + '尾' // 恰好 222 字（BMP 字符，1 字 = 1 code unit）
const a5LongDb = () => makeDb({ personName: A5_LONG_NAME, personRelation: '' })
const dbNameLen = (db) => {
  const row = db.prepare("SELECT length(name) AS l FROM persons WHERE id='p1'").get()
  return row ? row.l : null
}
await checkApi('A5-01', '[A-5 约束1] 展示截断不得改写库内原始锚：组装后 persons.name 仍是 222 字，而 anchor 段展示文本只有 120 字',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const db = a5LongDb()
    const r = await assemble(db)
    if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const s = segOf(n, 'anchor')
    if (!s) return '没有 anchor 段'
    const problems = []
    if ([...A5_LONG_NAME].length !== 222) problems.push(`夹具名不是 222 字（${[...A5_LONG_NAME].length}）`)
    if (dbNameLen(db) !== 222) problems.push(`库内 name 变成 ${j(dbNameLen(db))} 字（被回写/截断）`)
    if ([...String(s.text)].length !== 120) problems.push(`anchor 展示文本 ${[...String(s.text)].length} 字（应 120）`)
    if (!n.prefix.includes(String(s.text))) problems.push('展示文本没有进入 prefix')
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-02', '[A-5 约束2] truncatedInfo 三要素**数值正确**：originalLength==原文长、displayLength==120、reason==display_limit_A5，且 fullText 逐字等于库内完整锚',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const db = a5LongDb()
    const r = await assemble(db)
    if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const s = segOf(n, 'anchor')
    const ti = s && s.truncatedInfo
    if (!ti) return '[实现缺失] segments[anchor].truncatedInfo（A-5 截断必须留痕）'
    const problems = []
    if (typeof ti.originalLength !== 'number' || ti.originalLength <= 120) problems.push(`originalLength=${j(ti.originalLength)} 未超过 120`)
    if (typeof ti.fullText !== 'string') return problems.concat('缺 fullText（约束 5 的显式入口）').join(' | ')
    if (ti.originalLength !== [...ti.fullText].length) problems.push(`originalLength=${ti.originalLength} ≠ fullText 长度 ${[...ti.fullText].length}`)
    if (ti.displayLength !== 120) problems.push(`displayLength=${j(ti.displayLength)} ≠ 120`)
    if ([...String(s.text)].length !== ti.displayLength) problems.push(`展示长度=${[...String(s.text)].length} ≠ displayLength=${ti.displayLength}`)
    if (ti.reason !== 'display_limit_A5') problems.push(`reason=${j(ti.reason)} ≠ display_limit_A5`)
    // 完整原文与库里逐字一致：222 字的名字必须整段出现在 fullText 里
    if (!ti.fullText.includes(A5_LONG_NAME)) problems.push('fullText 里找不到库内完整锚（被二次截断/替换）')
    if (!ti.fullText.includes(String(db.prepare("SELECT name FROM persons WHERE id='p1'").get().name))) problems.push('fullText 与库内原文不是同一份文本')
    if (ti.truncated !== true) problems.push(`truncated=${j(ti.truncated)}（应为 true）`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-03', '[A-5 约束3] 双状态必须同时成立且不得互相冒充：protectedIntact===true 且 protectedDisplayTruncated.length>0，同时 anchor 展示文本 ≠ fullText',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(a5LongDb()))
    const s = segOf(n, 'anchor')
    if (!s) return '没有 anchor 段'
    const pdt = Array.isArray(n.protectedDisplayTruncated) ? n.protectedDisplayTruncated : null
    if (!pdt) return '[实现缺失] protectedDisplayTruncated'
    const problems = []
    if (n.protectedIntact !== true) problems.push(`protectedIntact=${j(n.protectedIntact)}（预算裁剪没动它，应为 true）`)
    if (!pdt.length) problems.push('protectedDisplayTruncated 为空（长锚场景必须登记）')
    const row = pdt.find((x) => x && x.key === 'anchor')
    if (!row) problems.push('PDT 里没有 anchor')
    else {
      if (row.originalLength <= 120) problems.push(`PDT.originalLength=${j(row.originalLength)} 未超过 120`)
      if (row.displayLength !== 120) problems.push(`PDT.displayLength=${j(row.displayLength)} ≠ 120`)
      if (row.reason !== 'display_limit_A5') problems.push(`PDT.reason=${j(row.reason)}`)
    }
    // 约束 3 的核心：intact=true 不能被当"正文里锚完整"
    const ti = s.truncatedInfo
    if (!ti) problems.push('[实现缺失] truncatedInfo')
    else if (String(s.text) === String(ti.fullText)) problems.push('展示文本 == 完整锚（那就不该有截断记录）')
    if (String(s.text).length >= 222) problems.push(`展示文本 ${String(s.text).length} 字，未体现 A-5 截断`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-04', '[A-5 约束4] 展示截断不得计入 CUT-P 统计：cutSummary 的 compressed/dropped/emptiedByCompression 全 0，且 anchor 账本动作是 protected 而非 compressed/dropped',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(a5LongDb()))
    const cs = n.cutSummary
    if (!cs) return '[实现缺失] cutSummary'
    const problems = []
    for (const k of ['compressed', 'dropped', 'emptiedByCompression']) {
      if (cs[k] !== 0) problems.push(`cutSummary.${k}=${j(cs[k])}（展示截断被算成 CUT-P）`)
    }
    const rows = (n.cutTrace || []).filter((t) => t.key === 'anchor')
    if (!rows.length) problems.push('anchor 没有账本记录')
    const bad = rows.filter((t) => LADDER_ACTIONS.includes(t.action) || t.action === 'quota_trimmed')
    if (bad.length) problems.push(`anchor 被记成 ${bad.map((t) => t.action).join('/')}（P1 不该被裁）`)
    const last = rows[rows.length - 1]
    if (last && !['protected', 'protected_over_quota'].includes(last.action)) problems.push(`anchor 末条动作=${j(last.action)}（应为 protected*）`)
    // 双向：截断也没有被塞进 budget 侧
    if (n.budgetStatus !== 'within') problems.push(`长锚（未超预算）却 budgetStatus=${j(n.budgetStatus)}`)
    if (n.contentBudgetExceeded === true) problems.push('长锚被当成总预算超载')
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-05', '[A-5 约束5] 要完整锚只能显式取 fullText：它逐字等于库内原文；展示文本不得冒充完整（长度与内容都不同）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const db = a5LongDb()
    const n = norm(await assemble(db))
    const s = segOf(n, 'anchor')
    const ti = s && s.truncatedInfo
    if (!ti) return '[实现缺失] truncatedInfo.fullText'
    const dbName = String(db.prepare("SELECT name FROM persons WHERE id='p1'").get().name)
    const problems = []
    if (!ti.fullText.includes(dbName)) problems.push('fullText 不含库内完整锚')
    if ([...ti.fullText].length <= [...String(s.text)].length) problems.push('fullText 不比展示文本长（无法作为"完整入口"）')
    if (String(s.text) === ti.fullText) problems.push('展示文本 == fullText（用截断冒充完整）')
    if (ti.isVerbatim === true) problems.push('isVerbatim=true 但文本是截断的（标记与事实矛盾）')
    if (!String(s.text).startsWith(ti.fullText.slice(0, 20))) problems.push('展示文本不是完整锚的前缀（截断方式不可解释）')
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-06', '[A-5/反向控制] 短锚（≤120 字）不得"蹭"截断状态：protectedIntact===true 且 protectedDisplayTruncated==[] 且 truncatedInfo 不存在',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(makeDb())) // 默认短锚
    const s = segOf(n, 'anchor')
    if (!s) return '没有 anchor 段'
    const pdt = Array.isArray(n.protectedDisplayTruncated) ? n.protectedDisplayTruncated : null
    if (!pdt) return '[实现缺失] protectedDisplayTruncated'
    const problems = []
    if (n.protectedIntact !== true) problems.push(`protectedIntact=${j(n.protectedIntact)}`)
    if (pdt.length !== 0) problems.push(`短锚却有截断记录：${j(pdt)}`)
    if (s.truncatedInfo !== null && s.truncatedInfo !== undefined) problems.push('短锚却带 truncatedInfo')
    if ([...String(s.text)].length > parsed.charLimits[0]) problems.push('短锚展示长度反而超过 120')
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('A5-07', '[A-5×E-1] 预算压到 50（受保护内容装不下）不得绕过 E-1：budgetStatus=overflow、含 forced_prefix、且 P0/P1 展示文本未被 CUT-P 缩短',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const db = a5LongDb()
    const r = await assemble(db, { budget: 50 })
    if (!r.ok) {
      const code = r.error && (r.error.code || r.error.publicCode)
      return code ? true : `抛错但无公共码：${(r.error && r.error.message) || '?'}`
    }
    const n = norm(r)
    const s = segOf(n, 'anchor')
    const problems = []
    if (n.budgetStatus !== 'overflow') problems.push(`budgetStatus=${j(n.budgetStatus)}（装不下强制项必须 overflow）`)
    const segs = Array.isArray(n.overflow && n.overflow.segments) ? n.overflow.segments : []
    if (!segs.includes('forced_prefix')) problems.push(`overflow.segments=${j(segs)} 缺 forced_prefix`)
    if (!s) problems.push('没有 anchor 段')
    else if ([...String(s.text)].length !== 120) problems.push(`受保护段展示文本被改成 ${[...String(s.text)].length} 字（CUT-P 不该动它）`)
    if (n.protectedIntact !== true) problems.push(`protectedIntact=${j(n.protectedIntact)}（预算不足也不能"裁"受保护内容）`)
    if (dbNameLen(db) !== 222) problems.push(`库内 name 变成 ${j(dbNameLen(db))}`)
    return problems.length ? problems.join(' | ') : true
  })
/*
 * B-15（人类裁决：**方案 A —— 严格上限，不允许借用**）
 * 依据：文档全文 grep「借用」= 0 命中；§7.3 只说"某段预算"是各自上限。
 * 因此：声明必须落在**精确枚举**里（不用正则猜），且 forbid 型必须"空 task 也不让 memory 越界"。
 * allow 型保留为防谎报的对照（若将来真声明允许，就必须看得到越界；看不到 = 声明是空话）。
 */
const BORROW_FORBID = new Set(['no_borrow', 'forbid', 'forbidden', 'none', 'strict'])
const BORROW_ALLOW = new Set(['allow', 'borrow', 'allow_borrow'])
await checkApi('B-15', '[§7.3] 借用策略（方案 A：严格上限）↔ 行为双向：forbid → 空 task 也不得让 memory 越界；allow → 必须真的越界；枚举外的策略值判红',
  CAT.BUDGET, ['assemble', 'borrow'], async () => {
    const policy = BORROW
    const raw = typeof policy === 'string' ? policy : (policy && (policy.id ?? policy.mode ?? policy.policy ?? policy.kind))
    const p = String(raw ?? '').trim().toLowerCase()
    if (!BORROW_FORBID.has(p) && !BORROW_ALLOW.has(p)) {
      return `借用策略值 ${j(raw)} 不在登记枚举内（forbid: ${[...BORROW_FORBID].join('/')}；allow: ${[...BORROW_ALLOW].join('/')}）`
    }
    const mems = []
    for (let i = 0; i < 40; i++) mems.push({ id: `mb-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '细节。'.repeat(40), importance: 0.8 })
    const n = norm(await assemble(makeDb({ memories: MEMBERS.concat(mems), goalTitle: '' })))
    if (!n.segments.length) return '段表不可取'
    const m = segOf(n, 'memory')
    if (!m) return '没有 memory 段'
    if (BORROW_FORBID.has(p)) {
      // 双向：不仅 memory，任何柔性段都不得越过自身上限（含空 task 这个"最容易借用"的场景）
      const over = n.segments.filter((s) => {
        const pr = prioOf(s)
        return pr !== null && pr > 1 && typeof s.tokens === 'number' && s.tokens > budgetParam[s.key]
      }).map((s) => `${s.key}=${s.tokens}>${budgetParam[s.key]}`)
      return over.length ? `声明 ${p}（禁借用）却越界：${over.join(',')}` : true
    }
    const taskTokens = (segOf(n, 'task') || {}).tokens || 0
    if (taskTokens > 0) return `夹具未能让 task 空出来（task=${taskTokens}）→ 无法验证借用`
    return m.tokens > budgetParam.memory ? true : `声明可借用（${p}）但 memory 仍 ≤ 自身上限 ${budgetParam.memory}（声明是空话）`
  })
await checkApi('B-16', '[§7.3] 不填充：空输入段不得用空白撑满配额（预算不是必须花完）', CAT.BUDGET, NEED_ASSEMBLE, async () => {
  const r = await assemble(makeDb({ goalTitle: '', memories: MEMBERS.slice(0, 1) }))
  if (!r.ok) return true
  const n = norm(r)
  const bad = []
  for (const k of ['task', 'overview']) {
    const s = segOf(n, k)
    if (!s) continue
    if (typeof s.tokens === 'number' && s.tokens === budgetParam[k] && String(s.text || '').trim() === '') {
      bad.push(`${k} 段用空白填满 ${s.tokens}`)
    }
  }
  return bad.length ? bad.join(' | ') : true
})
await checkApi('B-17', '[§7.3] 工具 schema 另算：content + toolSchema == grandTotal（双向）', CAT.BUDGET, NEED_ASSEMBLE, () => {
  const b = N1.budget
  if (!b || typeof b !== 'object') return '[实现缺失] 返回里的 budget 报告'
  const content = b.content ?? b.contentTotal ?? b.available ?? b.total
  const tool = b.toolSchema ?? b.tool ?? b.toolSchemaMax
  const grand = b.grandTotal ?? b.grand
  if ([content, tool, grand].some((x) => typeof x !== 'number')) return `budget 报告字段不全：${j(b)}`
  if (content + tool !== grand) return `${content}+${tool}≠${grand}`
  if (content !== DOC_CONTENT_TOTAL || tool !== DOC_TOOL || grand !== DOC_GRAND) return `与文档不符：${j(b)}`
  return true
})
await checkApi('B-18', '[§7.3] 反向：工具 schema 不得作为"内容段"混进七段（另算 ≠ 内容预算）', CAT.BUDGET, NEED_ASSEMBLE, () => {
  if (!N1.segments.length) return '段表不可取'
  const bad = N1.segments.filter((s) => /tool|schema/i.test(String(s.key)))
  return bad.length ? `段表出现工具 schema 段：${bad.map((s) => s.key).join(',')}` : true
})

/* ── E-1 裁决落点：配额=段固定上限、内容预算独立、阶梯可解释 ──────────
 * 人类裁决原文要点：七段配额是各段**固定上限**，不随总内容预算等比缩小；
 * P0/P1 永不裁剪；P2 压缩；P3+ 整段裁；P0/P1 自身超预算 → 明确 overflow；
 * 同一输入/预算/配置必须确定性。下面 4 条把这几句变成可判定的。 */

await checkApi('B-19', '[E-1/§7.3] 段上限不随 contentBudget 变：同一段在 available=800 与 2050 下 quota 完全相同（管线侧；纯函数侧由 B-08 成对）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const A = norm(await assemble(makeDb(), { budget: 2050 }))
    const B = norm(await assemble(makeDb(), { budget: 800 }))
    if (!A.segments.length || !B.segments.length) return '段表不可取'
    const bad = []
    for (const s of A.segments) {
      const t = B.segments.find((x) => x.key === s.key)
      if (!t) { bad.push(`${s.key} 在 available=800 时不存在`); continue }
      if (s.quota !== t.quota) bad.push(`${s.key}: 2050→${j(s.quota)} 800→${j(t.quota)}`)
    }
    return bad.length ? `配额随内容预算缩小：${bad.join(' | ')}` : true
  })
await checkApi('B-20', '[E-1/§7.3] 阶梯生效时 P0/P1 仍完整：contentBudget 压到 300 后，宪法首尾 sentinel 与身份锚仍逐字在 prefix 里',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const mems = []
    for (let i = 0; i < 30; i++) mems.push({ id: `mc-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '细节。'.repeat(30), importance: 0.8 })
    const r = await assemble(makeDb({ memories: MEMBERS.concat(mems) }), { budget: 300 })
    if (!r.ok) {
      const code = r.error && (r.error.code || r.error.publicCode)
      return code ? true : '抛错但无公共码'
    }
    const n = norm(r)
    if (typeof n.prefix !== 'string') return '前缀不可取'
    const miss = ['CONST-SENTINEL-HEAD', 'CONST-SENTINEL-TAIL', FIX.personName].filter((x) => !n.prefix.includes(x))
    if (miss.length) return `阶梯生效时前缀缺 ${miss.join(',')}（P0/P1 永不裁剪）`
    // 反向：被裁掉的只能是 P2+，且优先级必须可解析（不可解析不能默认当柔性段）
    const acted = (n.cutTrace || []).filter((t) => CUT_ACTIONS.includes(t.action))
    const unknown = acted.filter((t) => prioOf(t) === null)
    if (unknown.length) return `账本优先级无法解析：${unknown.map((t) => `${t.key}=${j(t.cutPriority)}`).join(',')}`
    const bad = acted.filter((t) => prioOf(t) <= 1)
    return bad.length ? `P0/P1 被裁：${bad.map((t) => t.key).join(',')}` : true
  })
await checkApi('B-21', '[E-1③] 配额与内容预算**分别记账**：budgetSplit.quotaSum=2050、contentBudget=800、used=tokensUsed；且 budget.quotaSum/budget.total 与之同值',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const r = await assemble(makeDb(), { budget: 800 })
    if (!r.ok) return `组装抛错：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const bs = n.budgetSplit
    if (!bs || typeof bs !== 'object') return '[实现缺失] budgetSplit（配额/内容预算/已用三者必须分别记录）'
    const problems = []
    if (bs.quotaSum !== DOC_CONTENT_TOTAL) problems.push(`quotaSum=${j(bs.quotaSum)}（应为段上限合计 ${DOC_CONTENT_TOTAL}）`)
    if (bs.contentBudget !== 800) problems.push(`contentBudget=${j(bs.contentBudget)}（应等于调用方 available 800）`)
    if (bs.used !== n.tokensUsed) problems.push(`used=${j(bs.used)} ≠ tokensUsed=${j(n.tokensUsed)}`)
    if (bs.used > 800) problems.push(`used=${j(bs.used)} > contentBudget 800（阶梯没生效）`)
    const b = n.budget
    if (b && typeof b === 'object') {
      if (b.quotaSum !== undefined && b.quotaSum !== bs.quotaSum) problems.push(`budget.quotaSum=${j(b.quotaSum)} ≠ budgetSplit.quotaSum=${j(bs.quotaSum)}`)
      if (b.total !== undefined && b.total !== bs.contentBudget) problems.push(`budget.total=${j(b.total)} ≠ budgetSplit.contentBudget=${j(bs.contentBudget)}`)
    }
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-22', '[E-1] 对照：未超载时 budgetStatus 必须 within、不得"假报"overflow、不得出现任何裁剪动作（守卫不误触发）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(makeDb()))
    const problems = []
    if (n.budgetStatus !== undefined && n.budgetStatus !== 'within') problems.push(`未超载却 budgetStatus=${j(n.budgetStatus)}`)
    if (n.contentBudgetExceeded === true) problems.push('未超载却 contentBudgetExceeded=true')
    if (budgetOverflow(n)) problems.push(`未超载却声明 overflow=${j(n.overflow && n.overflow.segments)}`)
    const acted = (n.cutTrace || []).filter((t) => CUT_ACTIONS.includes(t.action))
    if (acted.length) problems.push(`未超载却裁了 ${acted.length} 段：${acted.map((t) => t.key).join(',')}`)
    return problems.length ? problems.join(' | ') : true
  })

/* ── B-23..B-31：人类静态审查要求的交叉验证 ──────────────────────────
 * 基准（baseline）= 同一夹具 + 很大的内容预算（3000 > quotaSum 2050）→ 不发生任何裁剪，
 * 因此 baseline 的段文本就是"本次组装实际选用的原始文本"；final = 同一夹具 + 紧预算。
 * 逐段比较 baseline/final，就能抓住"内容变了但账本没记"（前置截断绕过阶梯）。
 */
/** 让"段级配额裁剪 + 阶梯压缩 + 阶梯整段裁 + 未被动过的段"四条支路都可达的夹具（否则断言只在记账上空转） */
const richCutDb = (opts = {}) => {
  const mems = []
  for (let i = 0; i < 12; i++) mems.push({ id: `mr-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '西湖细节。'.repeat(30), importance: 0.8 })
  return makeDb({ memories: MEMBERS.concat(mems), goalTitle: 'GOAL-' + '任务描述。'.repeat(40), ...opts })
}
/** baseline 必须与 final 用同一夹具（只有内容预算不同），否则"原始段"无从谈起 */
const baselineRich = async () => norm(await assemble(richCutDb(), { budget: 3000 }))

await checkApi('B-23', '[审查] 原始段 vs 最终段逐段比较（双向）：内容变了 ⇒ 必须有裁剪记录解释；账本声称变了（before≠after）⇒ 文本必须真的变了（无变化的空段记账允许，但不得谎报）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const A = await baselineRich()
    const F = norm(await assemble(richCutDb(), { budget: 200 }))
    if (!A.segments.length || !F.segments.length) return '段表不可取'
    if (!F.cutTrace) return '[实现缺失] cutTrace'
    const problems = []
    let changedCount = 0
    for (const fs of F.segments) {
      const bs = A.segments.find((x) => x.key === fs.key)
      if (!bs) { problems.push(`${fs.key} 在 baseline 里不存在`); continue }
      const changed = String(bs.text) !== String(fs.text)
      if (changed) changedCount++
      const rows = F.cutTrace.filter((t) => t.key === fs.key)
      const cutting = rows.filter((t) => CUT_ACTIONS.includes(t.action))
      const claiming = rows.filter((t) => typeof t.before === 'number' && typeof t.after === 'number' && t.before !== t.after)
      if (changed && !cutting.length) {
        problems.push(`${fs.key} 内容变了（${bs.tokens}→${fs.tokens}）却没有裁剪记录 → 绕过阶梯/静默截断`)
      }
      if (!changed && claiming.length) {
        problems.push(`${fs.key} 文本没变，账本却声称 ${claiming.map((t) => `${t.action} ${t.before}→${t.after}`).join('/')}（谎报）`)
      }
    }
    if (!changedCount) return 'contentBudget=200 的夹具没有任何段发生变化（夹具不可达 → 抓不到前置截断）'
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-24', '[审查] cutTrace 段集合 ↔ 最终段集合双向相等（缺记录红；多出不存在的段红；forced_prefix 除外）。两种预算各跑一遍：200 触发压缩、350 留下"未被动过"的段',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const problems = []
    for (const budget of [200, 350]) {
      const n = norm(await assemble(richCutDb(), { budget }))
      if (!n.segments.length) { problems.push(`${budget}: 段表不可取`); continue }
      if (!n.cutTrace) { problems.push(`${budget}: [实现缺失] cutTrace`); continue }
      const traceKeys = [...new Set(n.cutTrace.map((t) => t.key).filter((k) => k !== 'forced_prefix'))]
      const segKeys = n.segments.map((s) => s.key)
      const lack = segKeys.filter((k) => !traceKeys.includes(k))
      const extra = traceKeys.filter((k) => !segKeys.includes(k))
      if (lack.length) problems.push(`${budget}: 段没记录 ${lack.join(',')}`)
      if (extra.length) problems.push(`${budget}: 记录里有多余段 ${extra.join(',')}`)
    }
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-25', '[审查] 账本 before/after 与真实文本一致（防伪造账本）：同段记录必须首尾相接（before==上一条 after）、末条 after==最终 tokens、各动作长度关系成立（200/350 两种预算各跑）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const problems = []
    for (const budget of [200, 350]) {
      const n = norm(await assemble(richCutDb(), { budget }))
      if (!n.cutTrace) { problems.push(`${budget}: [实现缺失] cutTrace`); continue }
      const keys = [...new Set(n.cutTrace.map((t) => t.key).filter((k) => k !== 'forced_prefix'))]
      for (const key of keys) {
        const chain = n.cutTrace.filter((t) => t.key === key)
        const seg = segOf(n, key)
        let prevAfter = null
        for (const t of chain) {
          if (typeof t.before !== 'number' || typeof t.after !== 'number') { problems.push(`${budget}:${key} 的 before/after 不是数字`); prevAfter = null; continue }
          if (t.before < t.after) problems.push(`${budget}:${key} before=${t.before} < after=${t.after}`)
          if (prevAfter !== null && t.before !== prevAfter) problems.push(`${budget}:${key} 记录链断开：before=${t.before} ≠ 上一条 after=${prevAfter}`)
          if (['kept', 'protected', 'protected_over_quota'].includes(t.action) && t.before !== t.after) problems.push(`${budget}:${key} ${t.action} 却 before=${t.before}≠after=${t.after}`)
          if (['dropped', 'dropped_by_compression'].includes(t.action) && t.after !== 0) problems.push(`${budget}:${key} ${t.action} 却 after=${t.after}`)
          if (t.action === 'compressed' && !(t.after > 0 && t.after < t.before)) problems.push(`${budget}:${key} compressed 却 after=${t.after}/before=${t.before}`)
          if (t.action === 'quota_trimmed') {
            if (!seg) problems.push(`${budget}:${key} 段缺失`)
            else {
              if (!(t.after < t.before)) problems.push(`${budget}:${key} quota_trimmed 却没变短（${t.before}→${t.after}）`)
              if (t.after > seg.quota) problems.push(`${budget}:${key} quota_trimmed 后 ${t.after} > 自身上限 ${seg.quota}`)
            }
          }
          prevAfter = t.after
        }
        const last = chain[chain.length - 1]
        if (seg && typeof last.after === 'number' && last.after !== seg.tokens) {
          problems.push(`${budget}:${key} 末条 after=${last.after} ≠ 最终 tokens=${seg.tokens}`)
        }
      }
    }
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-26', '[审查] 账本记 kept/protected 的段，最终文本必须与 baseline **完全一致**（截断后记 kept = 红）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const A = await baselineRich()
    const n = norm(await assemble(richCutDb(), { budget: 200 }))
    if (!n.cutTrace) return '[实现缺失] cutTrace'
    const kept = n.cutTrace.filter((t) => ['kept', 'protected'].includes(t.action))
    if (!kept.length) return '夹具里没有 kept/protected 段（无法验证）'
    const bad = []
    for (const t of kept) {
      const seg = segOf(n, t.key)
      const base = A.segments.find((x) => x.key === t.key)
      if (!seg || !base) { bad.push(`${t.key} 段缺失`); continue }
      if (String(seg.text) !== String(base.text)) bad.push(`${t.key} 记 ${t.action} 但文本变了（${base.tokens}→${seg.tokens}）`)
    }
    return bad.length ? bad.join(' | ') : true
  })
await checkApi('B-27', '[审查] 动作 ↔ 最终文本状态一致（按"每段末条记录"判）：compressed 非空、dropped* 为空、末条为 quota_trimmed 时变短且非空',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(richCutDb(), { budget: 200 }))
    if (!n.cutTrace) return '[实现缺失] cutTrace'
    const problems = []
    let sawCompressed = false, sawDropped = false
    const keys = [...new Set(n.cutTrace.map((t) => t.key).filter((k) => k !== 'forced_prefix'))]
    for (const key of keys) {
      const chain = n.cutTrace.filter((t) => t.key === key)
      const last = chain[chain.length - 1]
      const seg = segOf(n, key)
      if (!seg) continue
      const text = String(seg.text ?? '')
      if (last.action === 'compressed') { sawCompressed = true; if (!text.length) problems.push(`${key} 末条 compressed 但文本为空`) }
      if (['dropped', 'dropped_by_compression'].includes(last.action)) { sawDropped = true; if (text.length) problems.push(`${key} 末条 ${last.action} 但文本非空（${text.length} 字）`) }
      if (last.action === 'quota_trimmed') {
        if (!text.length && seg.quota > 0) problems.push(`${key} 末条 quota_trimmed 但文本为空（quota=${seg.quota}）`)
        if (typeof last.before === 'number' && [...text].length >= last.before) problems.push(`${key} 末条 quota_trimmed 却没变短`)
      }
    }
    if (!sawCompressed || !sawDropped) return `夹具未同时触发 compressed 与 dropped（compressed=${sawCompressed} dropped=${sawDropped}）→ 分支不可达`
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-28', '[审查] 所有段 cutPriority 可解析且与段定义一致（双向：段表说 P3，组装就不能是 P5）',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const n = norm(await assemble(richCutDb(), { budget: 200 }))
    if (!n.segments.length) return '段表不可取'
    const problems = []
    for (const s of n.segments) {
      const p = prioOf(s)
      if (p === null) { problems.push(`${s.key} 段优先级无法解析：${j(s.cutPriority)}`); continue }
      const decl = declByKey[s.key]
      const dp = decl ? parsePrio(decl.cut) : null
      if (dp === null) problems.push(`${s.key} 段表里没有可解析的优先级`)
      else if (dp !== p) problems.push(`${s.key} 组装 P${p} ≠ 声明 P${dp}`)
    }
    const tracedUnknown = (n.cutTrace || []).filter((t) => t.key !== 'forced_prefix' && prioOf(t) === null)
    if (tracedUnknown.length) problems.push(`账本优先级无法解析：${tracedUnknown.map((t) => t.key).join(',')}`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-29', '[审查] 段级超限 ≠ 总预算超载：段超自身配额但总额够 → budgetStatus 必须 within，且单独登记 segmentQuotaExceeded',
  CAT.BUDGET, NEED_ASSEMBLE, async () => {
    const mems = []
    for (let i = 0; i < 12; i++) mems.push({ id: `mq-${i}`, type: 'episodic', gist: `MEM-BULK-${i} ` + '西湖细节。'.repeat(30), importance: 0.8 })
    const r = await assemble(makeDb({ memories: MEMBERS.concat(mems) }))
    if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const problems = []
    if (n.contentBudgetExceeded === true) problems.push('总额未超却 contentBudgetExceeded=true')
    if (n.budgetStatus !== 'within') problems.push(`段级超限被误报为 budgetStatus=${j(n.budgetStatus)}`)
    if (budgetOverflow(n)) problems.push('段级超限被误报成 overflow')
    const sq = Array.isArray(n.segmentQuotaExceeded) ? n.segmentQuotaExceeded : null
    if (!sq) return '[实现缺失] segmentQuotaExceeded'
    const memRow = sq.find((x) => x && x.key === 'memory')
    if (!memRow) return '段级超限没登记 memory（夹具里 memory 原文远超 400）'
    if (memRow.quota !== budgetParam.memory) problems.push(`登记 quota=${j(memRow.quota)} ≠ ${budgetParam.memory}`)
    if (!(typeof memRow.before === 'number' && memRow.before > memRow.quota)) problems.push(`登记 before=${j(memRow.before)} 未超过配额`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-30', '[审查] 最终 used 全链路一致：tokensUsed === Σestimate(最终段文本) === budgetSplit.used === cutSummary.used === 快照 tokens_used',
  CAT.BUDGET, ['assemble', 'estimate'], async () => {
    const f = sym('estimate')
    const db = makeDb()
    const r = await assemble(db)
    if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const sum = n.segments.reduce((a, s) => a + f(String(s.text ?? '')), 0)
    const row = snapshotRows(db).slice(-1)[0]
    const problems = []
    if (n.tokensUsed !== sum) problems.push(`tokensUsed=${j(n.tokensUsed)} ≠ Σestimate=${sum}`)
    if (n.budgetSplit && n.budgetSplit.used !== n.tokensUsed) problems.push(`budgetSplit.used=${j(n.budgetSplit.used)} ≠ tokensUsed=${j(n.tokensUsed)}`)
    if (n.cutSummary && n.cutSummary.used !== n.tokensUsed) problems.push(`cutSummary.used=${j(n.cutSummary.used)} ≠ tokensUsed=${j(n.tokensUsed)}`)
    if (!row) problems.push('没有快照行，无法核对 tokens_used')
    else if (row.tokens_used !== n.tokensUsed) problems.push(`快照 tokens_used=${j(row.tokens_used)} ≠ tokensUsed=${j(n.tokensUsed)}`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('B-31', '[审查] 入口一致性：默认 / 2050 / 1200 / 800 四种入口的段配额完全相同，quotaSum 恒 2050，contentBudget 随入参；allocateBudget() 与之同构',
  CAT.BUDGET, ['assemble', 'allocate'], async () => {
    const entries = [
      ['默认（不传 budget/available）', await assemble(makeDb(), { omitBudget: true })],
      ['显式 2050', await assemble(makeDb(), { budget: 2050 })],
      ['显式 1200', await assemble(makeDb(), { budget: 1200 })],
      ['显式 800', await assemble(makeDb(), { budget: 800 })],
    ]
    for (const [label, r] of entries) if (!r.ok) return `${label} 组装失败：${(r.error && r.error.message) || r.error}`
    const norms = entries.map(([label, r]) => [label, norm(r)])
    const ref = norms[0][1]
    const problems = []
    for (const [label, n] of norms) {
      if (!n.segments.length) { problems.push(`${label} 段表不可取`); continue }
      const q = n.segments.map((s) => `${s.key}=${s.quota}`).sort().join(',')
      const rq = ref.segments.map((s) => `${s.key}=${s.quota}`).sort().join(',')
      if (q !== rq) problems.push(`${label} 段配额不同：${q}`)
      const qs = n.budget && n.budget.quotaSum
      if (qs !== DOC_CONTENT_TOTAL) problems.push(`${label} budget.quotaSum=${j(qs)}`)
    }
    const expectBudget = { '默认（不传 budget/available）': DOC_CONTENT_TOTAL, '显式 2050': 2050, '显式 1200': 1200, '显式 800': 800 }
    for (const [label, n] of norms) {
      const cb = n.budgetSplit && n.budgetSplit.contentBudget
      if (cb !== expectBudget[label]) problems.push(`${label} contentBudget=${j(cb)}，期望 ${expectBudget[label]}`)
    }
    const alloc = allocResult(sym('allocate')())
    if (!alloc) problems.push('allocateBudget() 返回形状无法解析')
    else {
      const a = Object.keys(alloc).map((k) => `${k}=${alloc[k]}`).sort().join(',')
      const b = ref.segments.map((s) => `${s.key}=${s.quota}`).sort().join(',')
      if (a !== b) problems.push(`allocateBudget() 与管线配额不同构：${a} vs ${b}`)
    }
    return problems.length ? problems.join(' | ') : true
  })

/* ── B-31b / B-31b2（B5 追加）：参数表 `dlcm.budget.total` 是**第三个**预算来源 ─────────────
 * 实现侧钉死的优先级：显式入参 `available` > 参数表 `dlcm.budget.total` > 七段配额之和(2050)。
 * B-31 只覆盖"四个入口（默认 / 2050 / 1200 / 800）"，而**默认那一格恰好同值**：参数表 total 的默认就是
 * 2050 == quotaSum，于是"参数表 total 被完全忽略"这个缺陷在 B-31 里**不可观测**（两条路径算出同一个数）。
 * 本条把 total 改成 900（≠ 2050）：只按 quotaSum 算的实现会给出 2050 → 必红。
 * 两笔账必须分开看：total 变、**配额不许跟着变**（E-1 裁决：配额是段自身上限，不因内容预算缩小而等比缩）。
 */
const patchBudgetTotal = (total) => {
  if (!M_params || typeof M_params.setParam !== 'function' || typeof M_params.resetParams !== 'function') return { ok: false }
  const cur = M_params.getParam('dlcm.budget')
  try {
    M_params.setParam('dlcm.budget', { ...cur, total }, { by: 'test', reason: 'B-31b' })
    return { ok: true, applied: M_params.getParam('dlcm.budget') }
  } catch (e) { return { ok: false, err: e } }
}
await check('B-31b', '[B5 追加] 参数表 dlcm.budget.total 真的被读到：不传 available 时 contentBudget/total == 900（≠ quotaSum 2050），且七段配额不被削',
  CAT.BUDGET, async () => {
    const p = patchBudgetTotal(900)
    if (!p.ok) return '[实现缺失] params.setParam / resetParams（没有覆盖参数表的测试钩子，本靶不可造）'
    try {
      if (!p.applied || Number(p.applied.total) !== 900) return `参数覆盖未生效：total=${j(p.applied && p.applied.total)}`
      const r = await assemble(makeDb(), { omitBudget: true })
      if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
      const n = norm(r)
      const problems = []
      const total = n.budget && n.budget.total
      const cb = n.budgetSplit && n.budgetSplit.contentBudget
      const qs = n.budget && n.budget.quotaSum
      if (total !== 900) problems.push(`budget.total=${j(total)}（期望参数表 900，2050 说明参数表被忽略）`)
      if (cb !== 900) problems.push(`budgetSplit.contentBudget=${j(cb)}（期望 900）`)
      if (qs !== DOC_CONTENT_TOTAL) problems.push(`budget.quotaSum=${j(qs)}（期望 ${DOC_CONTENT_TOTAL}：total 变了，配额不得跟着缩）`)
      const got = n.segments.map((s) => `${s.key}=${s.quota}`).sort().join(',')
      const want = DOC_SEGS.map((s) => `${s.key}=${s.quota}`).sort().join(',')
      if (got !== want) problems.push(`段配额被 total 连带改动：${got}（期望 ${want}）`)
      return problems.length ? problems.join(' | ') : true
    } finally { M_params.resetParams() }
  })
await check('B-31b2', '[B5 追加] 优先级：显式 available/budget 必须**压过**参数表 total（参数表 900 + 显式 1200 → 1200）',
  CAT.BUDGET, async () => {
    const p = patchBudgetTotal(900)
    if (!p.ok) return '[实现缺失] params.setParam / resetParams（没有覆盖参数表的测试钩子，本靶不可造）'
    try {
      const r = await assemble(makeDb(), { budget: 1200 })
      if (!r.ok) return `组装失败：${(r.error && r.error.message) || r.error}`
      const n = norm(r)
      const problems = []
      if (n.budget?.total !== 1200) problems.push(`budget.total=${j(n.budget?.total)}（显式 1200 必须压过参数表 900）`)
      if (n.budgetSplit?.contentBudget !== 1200) problems.push(`budgetSplit.contentBudget=${j(n.budgetSplit?.contentBudget)}（期望 1200）`)
      return problems.length ? problems.join(' | ') : true
    } finally { M_params.resetParams() }
  })

/* ════════════════════════════════════════════════════════════════════
 * G4 · 快照与版本钉（§7.4 支撑：前缀/尾部哈希是"字节级不变"的落库面）
 * ════════════════════════════════════════════════════════════════════ */

await checkApi('N-01', '[§7.4-11] 组装后 context_snapshots 恰新增 1 行', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb()
  const before = snapshotRows(db).length
  const r = await assemble(db)
  if (!r.ok) return `组装抛错：${(r.error && r.error.message) || r.error}`
  const after = snapshotRows(db).length
  return after - before === 1 ? true : `新增 ${after - before} 行`
})
await checkApi('N-02', '[§7.4] 快照行 prefix_hash 非空且为字符串', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb()
  const r = await assemble(db)
  if (!r.ok) return '组装抛错'
  const rows = snapshotRows(db)
  if (!rows.length) return '没有快照行'
  const last = rows[rows.length - 1]
  return typeof last.prefix_hash === 'string' && last.prefix_hash.length >= 8 ? true : `prefix_hash=${j(last.prefix_hash)}`
})
await checkApi('N-03', '[§7.4] 同一输入两次组装 → prefix_hash 相同（CI 断言稳定段哈希不变，§14 风险 5）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const a = await assemble(makeDb()), b = await assemble(makeDb())
  if (!a.ok || !b.ok) return '组装抛错'
  const ha = norm(a).prefixHash, hb = norm(b).prefixHash
  if (typeof ha !== 'string' || typeof hb !== 'string') return '[实现缺失] 返回值里的 prefixHash'
  return ha === hb ? true : `前缀哈希不同：${ha} vs ${hb}`
})
await checkApi('N-04', '[§7.4] 只改尾部 → prefix_hash 不变、tail_hash 变（成对；先证明存在能改 tail 的夹具）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const base = await assemble(makeDb())
  if (!base.ok) return '组装抛错'
  const nb = norm(base)
  if (typeof nb.prefixHash !== 'string' || typeof nb.tailHash !== 'string') return '[实现缺失] prefixHash/tailHash'
  const variants = [
    () => makeDb({ stateMood: 'MOOD-MUT-激动' }),
    () => makeDb({ memories: MEMBERS.concat([{ id: 'm-x', type: 'episodic', gist: 'TAIL-MUT-SENTINEL 新发生的事' }]) }),
    () => makeDb({ goalTitle: 'GOAL-MUT-新的任务目标' }),
  ]
  const changed = []
  for (const v of variants) {
    const r = await assemble(v())
    if (!r.ok) continue
    const n = norm(r)
    if (n.tailHash !== nb.tailHash) changed.push({ n, r })
  }
  if (!changed.length) return '三种尾部变更都没改变 tail_hash（tail_hash 可能是常量或只覆盖了前缀）'
  const bad = changed.filter(({ n }) => n.prefixHash !== nb.prefixHash)
  if (bad.length) return `尾部变更污染了 prefix_hash：${bad.map(({ n }) => `${n.prefixHash}`).join(',')}`
  return true
})
await checkApi('N-05', '[§7.4] 宪法变更 → prefix_hash 变（哈希对前缀有分辨力，不是常量）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const a = await assemble(makeDb()), b = await assemble(makeDb({ constitution: FIX.constitution + '\n【CONST-SENTINEL-PLUS】' }))
  if (!a.ok || !b.ok) return '组装抛错'
  const ha = norm(a).prefixHash, hb = norm(b).prefixHash
  if (typeof ha !== 'string' || typeof hb !== 'string') return '[实现缺失] prefixHash'
  return ha !== hb ? true : '宪法变了 prefix_hash 没变'
})
await checkApi('N-06', '[§7.2] 锚变更 → 档案版本递增（更新即递增档案版本并使前缀缓存失效）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb()
  const r1 = await assemble(db)
  if (!r1.ok) return '组装抛错'
  db.prepare("UPDATE persons SET name = name || '-MUT', updated_at = '2026-11-02T00:00:00.000Z' WHERE id='p1'").run()
  const r2 = await assemble(db)
  if (!r2.ok) return `组装抛错（第二次）：${(r2.error && r2.error.message) || r2.error}`
  const rows = snapshotRows(db)
  if (rows.length < 2) return '快照行不足 2 条'
  const v1 = rows[0].profile_ver, v2 = rows[rows.length - 1].profile_ver
  if (typeof v1 !== 'number' || typeof v2 !== 'number') return `profile_ver 不是数字：${j(v1)} / ${j(v2)}`
  return v2 > v1 ? true : `锚变更后 profile_ver 未递增：${v1} → ${v2}`
})
await checkApi('N-07', '[§7.4] constitution_ver == constitution.version（版本钉）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb({ constitutionVersion: 7 })
  const r = await assemble(db)
  if (!r.ok) return '组装抛错'
  const rows = snapshotRows(db)
  const last = rows[rows.length - 1] || {}
  return last.constitution_ver === 7 ? true : `快照 constitution_ver=${j(last.constitution_ver)}，库内 version=7`
})
await checkApi('N-08', '[§7.4] 快照 tokens_used == 返回 tokensUsed（返回↔库成对）', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb()
  const r = await assemble(db)
  if (!r.ok) return '组装抛错'
  const last = snapshotRows(db).slice(-1)[0]
  if (!last) return '没有快照行'
  return last.tokens_used === norm(r).tokensUsed ? true : `库 ${j(last.tokens_used)} vs 返回 ${j(norm(r).tokensUsed)}`
})
await checkApi('N-09', '[§7.4] 快照 token_budget==2050、total_budget==2650', CAT.SNAP, NEED_ASSEMBLE, async () => {
  const db = makeDb()
  await assemble(db)
  const last = snapshotRows(db).slice(-1)[0]
  if (!last) return '没有快照行'
  const bad = []
  if (last.token_budget !== DOC_CONTENT_TOTAL) bad.push(`token_budget=${j(last.token_budget)}`)
  if (last.total_budget !== DOC_GRAND) bad.push(`total_budget=${j(last.total_budget)}`)
  return bad.length ? bad.join(' | ') : true
})
await check('N-10', '[§7.4] 快照字段：PRAGMA 反推允许集（缺一即红）+ 每个字段写入后能原样读回（成对）', CAT.SNAP, () => {
  const db = makeDbForColumns()
  const cols = snapshotColumns(db)
  if (!cols.length) return 'PRAGMA table_info(context_snapshots) 取不到列'
  const need = ['prefix_hash', 'tail_hash', 'tokens_used', 'token_budget', 'total_budget', 'profile_ver', 'constitution_ver', 'policy_applied', 'body_hash']
  const miss = need.filter((c) => !cols.includes(c))
  if (miss.length) return `库缺 §7.4 快照字段：${miss.join(',')}`
  // 反向：判据读的每一列都必须真实存在且可往返（防"读了不存在的列还静默变 undefined"）
  const row = {
    snapshot_id: 's-probe', session_id: 's1', model: 'm', created_at: '2026-11-09T00:00:00.000Z', text: 't',
    prefix_hash: 'PH', tail_hash: 'TH', persona_ver: 1, constitution_ver: 2, profile_ver: 3,
    policy_applied: 'local', body_hash: 'BH', tokens_used: 7, token_budget: 2050, total_budget: 2650,
  }
  const keys = Object.keys(row)
  const badKeys = keys.filter((k) => !cols.includes(k))
  if (badKeys.length) return `判据写了库里没有的列：${badKeys.join(',')}`
  db.prepare(`INSERT INTO context_snapshots(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]))
  const back = db.prepare('SELECT * FROM context_snapshots WHERE snapshot_id = ?').get('s-probe')
  const mismatched = keys.filter((k) => back[k] !== row[k])
  return mismatched.length ? `字段往返不一致：${mismatched.map((k) => `${k}(${j(back[k])}≠${j(row[k])})`).join(',')}` : true
})
function makeDbForColumns() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA_SQL)
  return db
}
/* ── N-11/N-12：快照主记录 + 七层明细的原子性 ─────────────────────── */
await checkApi('N-11', '[§7.4] 快照原子性：成功路径 snapshotCommitted=true、明细失败数=0、七层明细 C0..C6 各一条且与主记录同 snapshot_id',
  CAT.SNAP, NEED_ASSEMBLE, async () => {
    const db = makeDb()
    const r = await assemble(db)
    if (!r.ok) return `组装抛错：${(r.error && r.error.message) || r.error}`
    const n = norm(r)
    const problems = []
    if (n.snapshotId === null || n.snapshotId === undefined) problems.push('snapshotId 为空')
    if (n.snapshotCommitted !== true) problems.push(`snapshotCommitted=${j(n.snapshotCommitted)}`)
    if (n.snapshotItemFailures !== 0) problems.push(`snapshotItemFailures=${j(n.snapshotItemFailures)}`)
    const sid = snapshotRows(db).slice(-1)[0]?.snapshot_id
    if (!sid) return problems.concat('没有快照行').join(' | ')
    const items = db.prepare('SELECT layer, COUNT(*) c FROM context_snapshot_items WHERE snapshot_id = ? GROUP BY layer').all(sid)
    const layers = items.map((x) => x.layer).sort()
    const expectLayers = ['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']
    if (layers.join(',') !== expectLayers.join(',')) problems.push(`明细层=${j(layers)}，应为 C0..C6 各一条`)
    if (items.some((x) => x.c !== 1)) problems.push('同一层出现多条明细')
    if (n.snapshotItemFailures === 0 && items.length !== 7) problems.push(`明细只落 ${items.length} 层`)
    return problems.length ? problems.join(' | ') : true
  })
await checkApi('N-12', '[§7.4/审查] 明细写入失败 → 主记录必须回滚：snapshotId=null、snapshotCommitted=false、库中无半成品行',
  CAT.SNAP, NEED_ASSEMBLE, async () => {
    const db = makeDb()
    // 让明细表不可写（改名为不存在）→ 明细插入全部失败
    db.exec('ALTER TABLE context_snapshot_items RENAME TO context_snapshot_items_broken')
    const r = await assemble(db)
    if (!r.ok) {
      // 也允许"直接抛错"的实现，但错误必须可识别；此时同样不得留半成品
      const rowsAfterThrow = snapshotRows(db).length
      return rowsAfterThrow === 0 ? true : `抛错但留下了 ${rowsAfterThrow} 行快照（半成品）`
    }
    const n = norm(r)
    const rows = snapshotRows(db).length
    const problems = []
    if (rows !== 0) problems.push(`明细失败却留下 ${rows} 行主记录（未回滚）`)
    if (n.snapshotId !== null && n.snapshotId !== undefined) problems.push(`snapshotId=${j(n.snapshotId)}（应 null）`)
    if (n.snapshotCommitted !== false) problems.push(`snapshotCommitted=${j(n.snapshotCommitted)}（应 false）`)
    if (!(typeof n.snapshotItemFailures === 'number' && n.snapshotItemFailures > 0)) problems.push(`snapshotItemFailures=${j(n.snapshotItemFailures)}（应 >0，否则失败被掩盖）`)
    return problems.length ? problems.join(' | ') : true
  })

/* ════════════════════════════════════════════════════════════════════
 * G5 · 台账一致性（声明↔台账，双向）
 * ════════════════════════════════════════════════════════════════════ */

await check('L-01', '[§7.2/§7.3] 小节归属表：§7.2 与 §7.3 都在且都归第 5 批', CAT.LEDGER, () => {
  const own = M_pending.SECTION_OWNERSHIP
  if (!Array.isArray(own)) return 'pending.SECTION_OWNERSHIP 不存在'
  const a = own.find((x) => x.section === '§7.2'), b = own.find((x) => x.section === '§7.3')
  if (!a) return '§7.2 未登记归属'
  if (!b) return '§7.3 未登记归属'
  return (a.batch === 5 && b.batch === 5) ? true : `§7.2=${a.batch} §7.3=${b.batch}`
})
await check('L-02', '[§7.2/§7.3] 待批条目的 docAnchor 仍在文档中（文档改了就必须同步台账）', CAT.LEDGER, () => {
  if (typeof M_pending.anchorMissingIds !== 'function') return 'pending.anchorMissingIds 不存在'
  const mine = (M_pending.PENDING_IMPLEMENTATIONS || []).filter((p) => p.docRef === '§7.2' || p.docRef === '§7.3')
  if (!mine.length) return true // 已实现并从待批表移走 → 无锚可校验（另一方向由 L-03 兜）
  const miss = M_pending.anchorMissingIds(DOC).filter((id) => mine.some((p) => p.id === id))
  return miss.length ? `锚失效：${miss.join(',')}` : true
})
await check('L-03', '[§7.2] 实现↔台账反向：若组装已实现，P5-STABLE-PREFIX 不得仍留在待批表（"没做"不许看着像"做完"）',
  CAT.LEDGER, () => {
    const implemented = HAS.assemble && HAS.prefixSegments
    const stillPending = typeof M_pending.pendingById === 'function' ? !!M_pending.pendingById('P5-STABLE-PREFIX') : null
    if (stillPending === null) return 'pending.pendingById 不存在'
    if (!implemented && stillPending) return true // 当前合法状态：未实现且已登记
    if (implemented && !stillPending) return true // 未来合法状态：已实现且已移走
    return implemented ? '组装已存在但 P5-STABLE-PREFIX 仍在待批表（台账未清）'
      : '组装不存在但 P5-STABLE-PREFIX 已从待批表移走（假完成）'
  })
await check('L-04', '[§7] 待批台账自身卫生（缺字段/重复 id/非整数 batch）', CAT.LEDGER, () => {
  if (typeof M_pending.ledgerProblems !== 'function') return 'pending.ledgerProblems 不存在'
  const p = M_pending.ledgerProblems()
  return p.length ? p.join(' | ') : true
})
await check('L-05', '[§7/L-05 性质] 反向**文本存在性**检查：doc-ambiguities.md 里用反引号登记的每个 B5-* id 都能在 core 源码里找到（文档→代码）。注意：本条只证明"登记 ID 与源码文本能对上"，**不计入行为覆盖**——行为是否真的落实由 S-28/S-30 等行为断言负责',
  CAT.LEDGER, () => {
    let amb = ''
    try { amb = fs.readFileSync(AMB_PATH, 'utf8') } catch { return `读不到 ${AMB_PATH}` }
    // 约定：登记条目里 id 必须写在反引号中（`B5-...`），章节标题里的 B5-A 这类不算实现 id
    const ids = [...new Set([...amb.matchAll(/`(B5-[A-Z0-9-]+)`/g)].map((m) => m[1]))]
    if (!ids.length) return true // 实现尚未登记（正向由 S-28/S-30 判）
    const src = coreFiles.map((f) => { try { return fs.readFileSync(path.join(CORE, f), 'utf8') } catch { return '' } }).join('\n')
    const missingIds = ids.filter((id) => !src.includes(id))
    return missingIds.length ? `文档有登记但代码里找不到：${missingIds.join(',')}` : true
  })

/* ════════════════════════════════════════════════════════════════════
 * GF · 守卫自检：每个守卫都必须"能失败"，且"不该触发时确实没触发"（纪律 7）
 * ════════════════════════════════════════════════════════════════════ */

await check('G-01', '[守卫] 时间泄漏守卫命中合成样本', CAT.GUARD, () =>
  guards.timeLeak('状态卡 2026-11-09 15:04 生成', FIX.nowIso).length === 2 ? true : '未命中日期/时刻')
await check('G-02', '[守卫] 时间泄漏守卫不误报干净样本（对照）', CAT.GUARD, () =>
  guards.timeLeak('你是小樱，不得冒充他人。', FIX.nowIso).length === 0 ? true : '误报')
await check('G-03', '[守卫] 会话泄漏守卫：命中/不误报（两向）', CAT.GUARD, () => {
  const hit = guards.sessionLeak('session=SESS-ALPHA-8842', FIX.sessionId).length === 1
  const clean = guards.sessionLeak('宪法正文', FIX.sessionId).length === 0
  return hit && clean ? true : `hit=${hit} clean=${clean}`
})
await check('G-04', '[守卫] UUID 守卫：命中/不误报（两向）', CAT.GUARD, () => {
  const hit = guards.uuidLeak('snap 0f8b2c1d-9e3a-4b5c-8d7e-1234567890ab').length === 1
  const clean = guards.uuidLeak('snapshot-1 / 2026-11-09').length === 0
  return hit && clean ? true : `hit=${hit} clean=${clean}`
})
await check('G-05', '[守卫] 截断守卫：截断被检出、完整不误报（两向）', CAT.GUARD, () => {
  const bad = guards.truncated('头……（被截）', 'CONST-SENTINEL-TAIL').length === 1
  const good = guards.truncated('头……CONST-SENTINEL-TAIL', 'CONST-SENTINEL-TAIL').length === 0
  return bad && good ? true : `bad=${bad} good=${good}`
})
await check('G-06', '[守卫] 边界守卫：拼接不一致被检出、一致不误报（两向）', CAT.GUARD, () => {
  const bad = guards.boundaryOk('ABCD', 'AB', 'CDX').length === 1
  const good = guards.boundaryOk('ABCD', 'AB', 'CD').length === 0
  return bad && good ? true : `bad=${bad} good=${good}`
})
await check('G-07', '[守卫] 集合比较守卫：缺一个、多一个都能检出（两向）', CAT.GUARD, () => {
  const miss = guards.setDiff(['a', 'b'], ['a', 'b', 'c']).missing.join(',') === 'c'
  const extra = guards.setDiff(['a', 'b', 'z'], ['a', 'b']).extra.join(',') === 'z'
  return miss && extra ? true : `miss=${miss} extra=${extra}`
})
await check('G-08', '[守卫] 重复守卫：重复元素能检出', CAT.GUARD, () =>
  guards.setDiff(['a', 'a', 'b'], ['a', 'b']).dups.join(',') === 'a' ? true : '未检出重复')

/* ── G-09/G-10：守卫不只在"合成样本"上好看，还要接进真实管线且**阻断** ──
 * 人类静态审查：G-01..G-08 只证了"守卫函数在指定样本上的行为"。
 * G-09：把同一组守卫作为**一道闸**跑真实组装输出，必须零命中（不是各断言各管一段）。
 * G-10：这道闸命中后必须**阻断**（返回非空 = 判红），不是 warning；用受污染的结果做对照。
 */
await checkApi('G-09', '[审查] 守卫接入真实管线：对真实组装结果整体跑 outputGate（时间/会话/uuid/记忆泄漏/边界），必须零命中',
  CAT.GUARD, NEED_ASSEMBLE, () => {
    const problems = outputGate(N1, FIX.nowIso, FIX.sessionId)
    return problems.length ? problems.join(' | ') : true
  })
await check('G-10', '[审查] 守卫命中即**阻断**：同一道闸对受污染结果必须返回违规（非空 → 由 check() 判红），且逐项可指名',
  CAT.GUARD, () => {
    const polluted = {
      prefix: `${N1.prefix || ''} ${FIX.sessionId} 2026-11-09 15:04 0f8b2c1d-9e3a-4b5c-8d7e-1234567890ab MEM-SENTINEL-zzz`,
      tail: N1.tail || '',
      text: `${N1.prefix || ''} ${FIX.sessionId} 2026-11-09 15:04 0f8b2c1d-9e3a-4b5c-8d7e-1234567890ab MEM-SENTINEL-zzz` + (N1.tail || ''),
      separator: N1.separator,
    }
    const problems = outputGate(polluted, FIX.nowIso, FIX.sessionId)
    const kinds = ['时间片段', '会话标识', 'uuid', '记忆内容']
    const missing = kinds.filter((k) => !problems.some((p) => p.includes(k)))
    if (problems.length < 4) return `受污染结果只命中 ${problems.length} 类：${problems.join(' | ')}`
    return missing.length ? `守卫漏检：${missing.join(',')}` : true
  })

/* ════════════════════════════════════════════════════════════════════
 * 汇总
 * ════════════════════════════════════════════════════════════════════ */

const pass = ROWS.filter((r) => r.ok).length
const fails = ROWS.filter((r) => !r.ok)
const byCat = {}
for (const r of ROWS) {
  const c = r.cat
  byCat[c] = byCat[c] || { p: 0, f: 0 }
  if (r.ok) byCat[c].p++; else byCat[c].f++
}
/** 文档未定义、判据只要求"实现必须显式声明"的断言 id（分类统计用，不参与判定） */
const UNDEF_IDS = new Set(['S-24', 'S-25', 'S-26', 'S-27', 'S-28', 'S-29', 'S-30', 'S-20G', 'B-14'])
const idOf = (r) => String(r.id).replace(/(-\d+)[abc]$/, '$1')
const isMissingRow = (r) => r.missing || /\[实现缺失\]/.test(r.detail)
const docUndefRows = fails.filter((r) => UNDEF_IDS.has(idOf(r)))
const missRows = fails.filter((r) => !UNDEF_IDS.has(idOf(r)) && isMissingRow(r))
const mismatchRows = fails.filter((r) => !UNDEF_IDS.has(idOf(r)) && !isMissingRow(r))

const out = []
out.push('第 5 批 · §7.2 稳定前缀 + §7.3 预算分配 · 独立判据')
out.push(`基准文档：${DOC_NAME}（钉死）`)
out.push(`被判实现：${API ? `core/${API.file}（导出 ${API.keys.join('/')}）` : '未找到（判据已按契约摘要探测 core/*.js）'}`)
out.push(`解析到的七段配额：${DOC_SEGS.map((s) => `${s.key}=${s.quota}`).join(' ')}；内容 ${DOC_CONTENT_TOTAL}；工具 ${DOC_TOOL}；合计 ${DOC_GRAND}`)
out.push(`前缀段（文档序）：${DOC_PREFIX_KEYS.join(',')}；尾部段：${DOC_TAIL_KEYS.join(',')}`)
out.push('')
for (const [c, v] of Object.entries(byCat)) out.push(`  ${c.padEnd(6, '　')} ${String(v.p).padStart(3)} 通过 / ${v.f} 失败`)
out.push('')
out.push(`失败构成：实现缺失 ${missRows.length} · 文档未定义(须显式声明) ${docUndefRows.length} · 实现不符 ${mismatchRows.length}`)
if (docUndefRows.length) {
  out.push(`  文档未定义→须显式声明：${[...new Set(docUndefRows.map((r) => r.id))].join(', ')}`)
}
if (fails.length) {
  out.push('')
  out.push('失败明细（实现缺失类只列计数，其余逐条列）：')
  const detail = fails.filter((r) => !r.missing)
  for (const r of detail.slice(0, 60)) {
    out.push(`  ✗ ${r.id} ${r.desc}\n      ${r.detail}`)
  }
  if (detail.length > 60) out.push(`  … 其余 ${detail.length - 60} 条同类`)
}
out.push('')
out.push(`结果：${pass} 通过 / ${fails.length} 失败`)
console.log(out.join('\n'))
process.exit(fails.length ? 1 : 0)
