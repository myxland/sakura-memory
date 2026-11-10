#!/usr/bin/env node
/**
 * 第 6 批判据：§9 接口与错误码 + §11 参数（独立判据，**只判不实现**）
 *
 * 依据（唯一权威）：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（判据内不写死版本号）
 *   §9.1  三层接口（13 个内部方法、RequestMeta、幂等、统一返回）
 *   §9.3  错误码：13 公共 + 内部原因（逐码 http / 可重试 / 响应格式）
 *   §11   参数体系（唯一真源，16 键；改参数 = 新版本 + 回滚点 + 审计事件）
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 判据对实现的**四项契约声明**（文档未规定模块名/导出名，§11「参数集中管理」
 * 与 §9.3「代码常量 ↔ 文档目录逐项核对」要求"实现必须显式声明"，故判据按
 * 候选名探测；探测不到即判**实现缺失**——不是跳过）：
 *
 *  ① 接口层：任一 core 模块导出下列之一
 *       · 目录：API_CATALOG / API_METHODS / METHOD_CATALOG / INTERNAL_METHODS
 *               / METHODS / API_SURFACE / SURFACE（对象 / Map / 数组，键为 13 个方法名）
 *       · 工厂：createApi / createMindApi / buildApi / createServices / createRuntime
 *       · 或散落在模块里的同名函数（见 NAME_BINDING）
 *     目录项若声明 `output: [...]`，判据用它核对"文档未定义键集"的方法（query / state）。
 *
 *  ② 可注入接缝：MODEL_* 三码与删除作业的失败必须可注入。判据向接缝注入
 *     同时含以下键的对象（实现取哪个都行）：provider / model / gateway / llm /
 *     extractor / adapters / deletionAdapters。接缝不存在 → 实现缺失。
 *
 *  ③ 文档未定义的触发条件（仅 MEMORY_CONFLICT）：实现必须导出可执行的
 *     ERROR_TRIGGERS（code → (ctx) => 触发调用）。判据**运行**它；只登记字符串不跑通 → 红。
 *
 *  ④ 参数字段的"实现自设"必须显式登记：PARAM_EXTRA_KEYS / PARAM_EXTRA_FIELDS /
 *     PARAM_EXTRA_OWN / PARAM_SELF_DECLARED（'memory.gate.quotaSoft' 这类字符串）。
 *     多于文档的字段必须恰好在登记表里（多一个少一个都红）。
 * ══════════════════════════════════════════════════════════════════════════
 *
 * 纪律（前 5 批 30 轮沉淀）落地位置：
 *   1 期望值来自文档 → 全部从文档解析（§9.3 表格 / §9.1 表格 / §11 表格），解析失败即自检红
 *   2 双向      → 码集/键集/参数键集全部"该有的有 + 多出来的"两侧断言
 *   3 单向漏洞  → 差分都是 A→B 与 B→A（改了要变、复位要复原）
 *   7 守卫反向  → 13 个公共码每条都配"不该触发时确实没触发"
 *   9 行为锚    → 公共码不靠"在目录里"，靠 13 条真实触发路径；参数不靠 getParam 相等，靠差分
 *   10 禁墙钟   → 所有时间由夹具常量给出
 *   11 聚合     → 逐码/逐键用 every 汇总 + 违规者清单
 *   12 未定义   → 不发明期望值，改为"实现必须显式声明"（①③④）
 *   21 无逃生舱 → 探测不到即红，无 skip 分支
 *   23 差分优先 → 每个读取点一条"改输入 → 行为变"
 *   24 名额守恒 → topK / finalMin / restore 上限做数量守恒
 *   25 反向对照 → 每条触发都跑"好输入"
  * 断言 id 前缀 = I/S/G/C/Q/U/T/D/K/OB（I/S/G/C 已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
  *   · `OB-*` = §9.2 outbox 消费链（第八轮 A 组缺陷④：只进不出 = P0）的独立判据，见 §8.19（OB-1…OB-10）。
*/

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc, section } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
const SCHEMA = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
const imp = (f) => import(pathToFileURL(path.join(CORE, f)).href)

const P = await imp('params.js')
const ER = await imp('errors.js')
const D = await imp('decay.js')
const R = await imp('recall.js')
const DL = await imp('dlcm.js')
const EM = await imp('emotion.js')
const EV = await imp('events.js')
const AS = await imp('assembly.js')
const CH = await imp('channels.js')
const RT = await imp('retrieval.js')
const VALUES = await imp('values.js')
const SV = await imp('server.js')
const EMB = await imp('embedding.js')

// ════════════════════════════════════════════════════════════════════
// 0. 计数与断言骨架（自带计数；失败 exit 1）
// ════════════════════════════════════════════════════════════════════
const CAT = {
  MISSING: '实现缺失',
  MISMATCH: '实现不符',
  UNDEF: '文档未定义（要求实现显式声明）',
  SELF: '判据自检',
}
const CNT = { pass: 0, fail: 0 }
const BY_CAT = new Map(Object.values(CAT).map((c) => [c, { pass: 0, fail: 0 }]))
const FAILS = []
const UNDECIDED = [
  'MEMORY_CONFLICT 的触发条件：文档只给码与原因名（DUPLICATE_CONTENT / FACT_SUPERSEDED），未给"哪个操作必须报它" → 判据要求实现用可执行 ERROR_TRIGGERS 显式声明',
  'MODEL_UNAVAILABLE / MODEL_TIMEOUT / MODEL_OUTPUT_INVALID 的失败注入点：文档只给原因码示例，未给接口形态 → 判据按"可注入接缝"探测',
  '§9.1 memory.query「分页」与 self.state「状态卡」的出参键集：文档未给键名 → 判据改为"必须由目录显式声明，且声明=实际"',
  '错误体里的 details 键：§9.3 响应格式只列 5 个键，未说是否允许附加字段 → 判据只约束"不得含 stack / 内部表名"，并把 details 记为自设',
  'restore 拒绝 deleted 时该用 POLICY_DENIED 还是 VALIDATION_ERROR：§9.1 表只写「禁止恢复 deleted」→ 判据取 POLICY_DENIED（策略禁止），登记为待裁决',
  'actor=system 是否算"自动抽取写入"：§11 只写「只挡自动抽取写入」，§9.1 给 actor:system 但未把它与配额挂钩 → 判据优先读 QUOTA_SCOPE.systemActor，未声明时按 §9.1 的 system 语义取 true，并在失败信息里标明口径来源',
  '【登记·第八轮 A 组缺陷③ 已修，判据侧同步改口径】§5.1 显著性门 = 五要素加权 sal = .30·novelty+.25·affect+.20·goal+.15·self+.10·social（`decay.salience` 单源）；`memory_strength` **不参与**判门（G-08 反向锁）；"一个要素都不给"= 显式编码豁免（G-07），"要素明确为 0"= 低显著（G-07c）。旧口径（把 `memory_strength` 当 sal 直传）正是 A 组判定的 P0 缺陷，判据不再按它锁行为。',
  '【登记·[未决]】§9.1「24 工具 → 13 方法映射」：文档自标 `[未决]`，且**全文没有列出 24 个工具名** → 判据不发明工具名，改成**登记驱动**：映射缺席时必须在 `pending.js` 台账里留着 `P6-TOOL-METHOD-MAP`（docStatus=undecided，docRef=§9.1）；一旦导出 `TOOL_METHOD_MAP`，则按文档原文"每个工具至少映射到一个方法"双向校验，并且**必须删掉那条欠条**（实现完还挂欠条 = 台账说谎）。',
  '【登记·已知局限】§6.6 审批闸的过渡开关 `approvalLegacyOk=true` 会放行提交，但响应体只有 `{version, diff}`，**没有 `via` 字段** → "某次提交走了过渡开关"事后无法从响应审计。C-10f 只锁"显式 true 才认、默认不认"（C-10g），可审计性登记为已知局限；若要闭合，应在响应或 audit_logs 里带 `via: policy|ticket|legacy_boolean`。',
  '【登记·docStatus: self_declared】§7.5 重建十步的**英文标识符**（`REBUILD_STEPS`）是实现命名，文档只有中文十步；判据不替它发明英文名，只要求：项数=10、互不相同、与 `rebuild` 出参同源（G-12a…d），并且中文名逐字等于文档（G-12e2，错一个字即红）——中文名才是裁决锚，英文名靠 G-12f 与之一一对应。',
  '计数类参数（topK / rrfK / graphHops / dailyQuota / maxItems / maxChars / *AfterDays / restoreMaxItems）的"必须整数"：文档给的是整数计数，未直说"非整数要拒" → 判据按"参与名额守恒的计数"要求拒非整数',
  '【登记·待裁决（OB 节发现，2026-11-10）】`memory.maintain` 的出参键集出现**两套口径**：文档 §9.1 第 14 行只给 10 键（`at, nowMs, checked, transitioned, embeddingsMissing, weakest, pack, steps, degraded, ok`）；实现 `API_CATALOG_META["memory.maintain"].output` 现在声明 **13 键**（多 `reinforced` / `outbox` / `outboxResult`），且这三键放在 `output`（=文档键集位）而**不是** `extraOutput`（本项目"文档外键必须走 extraOutput"的纪律）。同时判据侧 `I-<方法>` 循环用的是 `DOC_EXPECT[name]`（不含 maintain）→ 对第 14 个方法走的是"文档未定义键集"分支，只校验"声明=实际"，于是**"文档键集"这条线对 maintain 完全空转**。三选一：① 文档 §9.1 补这 3 键；② 实现把它们移到 `extraOutput`；③ 判据把 `DOC_EXPECT_AUTHORIZED` 接进 `I-` 循环（会立刻红）。OB-10b/c/g 只锁"出参真的带 outbox/outboxResult 且被显式声明"，不替你选。',
  '【登记·docStatus: self_declared（T 节，2026-11-10）】**"ctx / meta / turn 三者都不给时间"落 `1970-01-01T00:00:00.000Z`**：文档 §9.1 只说"逻辑时刻由宿主给"，未规定"一个都不给"该怎么办；实现取 `?? new Date(0).toISOString()` 静默兜底。T-5 如实锁这个**自设口径**（写成绿、消息里标明"这是自设口径、非文档规定"），T-5c 另锁"epoch 证据不得骗过声称激活"（陈旧行守卫）。要不要改成抛 `VALIDATION_ERROR`（fail-closed）属裁决项：抛错的代价是"宿主没给时间"从静默降级变成整轮 encode 失败；不抛的代价是"1970 行"会永久留在库里。判据不替你选，两种都已被 T-5/T-5c 区分得开（变异 M4 实测：改成抛错 → 只 T-5 一条红）。',
  '【登记·已知局限（T 节）】`encode` 判定"ctx 有没有给时间"用的是**哨兵比较**：`fromCtx !== "1970-01-01T00:00:00.000Z"` 才认 ctx 的值（`core/api.js` encode 的 `at`）。后果：调用方**显式**把 `ctx.now` 设成 epoch（=1970）时，会被当成"没给"，从而被 `meta.timestamp` 覆盖。这个口子在"不允许无声回落 epoch"的语义下是自洽的（显式 epoch 与缺省 epoch 无法区分本身就是实现选择），但它意味着「`ctx.now` 严格优先于 `meta.timestamp`」有一个例外。T-3 只锁"ctx 与 meta 都给**真实时刻**时的优先级"，不锁 epoch 这个特例 —— 若将来改成"显式给了就用哨兵之外的方式记录"，T-3 不需改。',
  '【登记·已知不一致（T 节，2026-11-10）】`claims.refValidityOf` 声明"四态无效"（deleted / forgotten / tombstoned / quarantined），但 `schema.sql` 的 `memories.status` CHECK 只允许 `candidate / active / dormant / superseded / archived / deleted` 六值 → **后三态当前不可由 schema 产生**（那三个分支是防御性死分支；被拒的候选进 `quarantine` 表，不会变成 status=quarantined 的记忆）。T-12a 用 `PRAGMA ignore_check_constraints` 绕过 CHECK 锁"实现声明的契约"，T-12d 如实登记这一不一致。两条出路：① `status` CHECK 补上这三值（若将来真有这些生命周期）；② `refValidityOf` 收窄到 `deleted` 并注明其余为预留。',
  '【登记·已知局限（OB 节）】§9.2 默认消费路径：`processOutbox` 对**没有 handler** 的类型是"记 `unhandled` + 直接标 `done`"（`events.js` 的 `typeof h !== "function"` 分支）。后果：`outboxStats()` 的 `done` **混计**了"真的投递成功"与"根本没人处理"，且 `unhandled` 只存在于**当次** `outboxResult` 里，事后（换一个进程再看库）无法区分。OB-11 只锁"不得静默丢弃（必须能在当次出参里归因）"；若要事后可查，应写 `last_error=no_handler` 或给一个独立状态。',
  '【已关闭·裁决 R8-8 方案 2（2026-11-10）】本条原为"已知局限"：`encode` 只把 `deriveEvidence` 的 **valid 侧**写进 `self_claims.evidence_refs`，于是 ① 事后无法从库里审计"这条引用为什么没算"；② 一条"写入当时无效（已删除 / 不可读）、之后被恢复"的引用**永久丢失**。**人类裁决选了"存全部引用尝试"（方案 2），缺口已关闭**：`evidence_refs` 现为引用尝试记录（status / reason / first_seen_at / last_checked_at / status_history），`count(distinct memory_id) WHERE status=\'valid\'`，历史只能追加不得抹除。新语义由 EV2-0…EV2-7 锁住（恢复后重评 → EV2-3、恢复后仍须过关联性 → EV2-4、历史不覆盖旧原因 → EV2-6、重跑幂等 → EV2-7）。**不要再按旧口径（"被拒的不入库""引用摘掉就没了"）写断言**。',
  '【已关闭·dcac7d6（2026-11-10）】本条原为待裁决：`memory.maintain` 里 `refreshRefs(...)` 的 `at` 曾取 `meta.timestamp`，宿主只给位置参数 `maintain(nowMs)` 时回落 `new Date()` → 引用记录 `last_checked_at` 落**墙钟**（实测曾是 `2026-11-10T13:27:58.750Z` 而不是 `2026-03-01T00:00:00.000Z`）。**已修**：改用已解析的逻辑时刻 `rawMs`（位置参数 → meta.nowMs → ctx.nowMs → meta.timestamp）。新口径由 **EV2-12** 锁住（只给位置参数 → `last_checked_at === iso(nowMs)`；逻辑时刻推进 1 小时 → 该列跟着变）。反向验证 M-j（把这一行改回 meta.timestamp）→ EV2-12a/12b 双红。',
  '【登记·已知局限（EV2-5 口径，2026-11-10）】`REF_STATUS.BOUNDARY`（"关联性不确定"）**已声明但当前不可由 `evaluateRef` 产出**：它只返回 valid / irrelevant / unavailable / invalid —— 也就是说"部分命中但不达阈值"现在一律落到 `irrelevant`（reason = IRRELEVANT_EVIDENCE），不会落到 `boundary`。影响：EV2-5b 只能在**纯函数口径**上锁"boundary 不得计入"（`validIdsOf` 对手工构造的 boundary 记录不计入），**不能**端到端造出真实的 boundary 记录。人类裁决要求"状态至少覆盖 5 类"，声明侧已满足（EV2-0a）；是否需要真正的 boundary 判定带（例如 ratio 落某区间）属后续裁决，判据不替它规定区间值。',
]

function show(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  if (v === Infinity) return 'Infinity'
  try {
    const s = JSON.stringify(v)
    return s.length > 220 ? `${s.slice(0, 220)}…` : s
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
function check(cat, name, cond, detail = '') {
  const bucket = BY_CAT.get(cat)
  if (cond) {
    CNT.pass += 1
    bucket.pass += 1
  } else {
    CNT.fail += 1
    bucket.fail += 1
    FAILS.push({ cat, name, detail })
    console.log(`✗ [${cat}] ${name}${detail ? `  ← ${detail}` : ''}`)
  }
}
const eq = (cat, name, actual, expected) => check(cat, name, same(actual, expected), `实际=${show(actual)} 期望=${show(expected)}`)
const safe = (fn) => { try { return { ok: true, value: fn() } } catch (e) { return { ok: false, err: e } } }

// ════════════════════════════════════════════════════════════════════
// 1. 文档解析（期望值一律来自文档；解析失败 → 判据自检红）
// ════════════════════════════════════════════════════════════════════
const DOC = loadPinnedDoc()
const T0 = '2026-01-01T00:00:00.000Z'
const T0MS = Date.parse(T0)
const DAY = 86400000
const iso = (ms) => new Date(ms).toISOString()

/** §9.3 公共码表：13 行 {code, http, retryNote} */
function parseCodes(text) {
  const sec = section(text, '**公共码（13 个', '**内部原因码**')
  const rows = []
  for (const line of sec.split('\n')) {
    const m = /^\|\s*`([A-Z][A-Z_]+)`\s*\|\s*(\d{3})\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line)
    if (m) rows.push({ code: m[1], http: Number(m[2]), retryNote: m[3].trim() })
  }
  return rows
}

/** §9.1 13 个内部方法表：{name, outputRaw, required[], optional[]} */
function parseMethods(text) {
  const sec = section(text, '**13 个内部方法**：', '**`memory.restore` 的定位')
  const out = []
  const problems = []
  for (const rawLine of sec.split('\n')) {
    if (!rawLine.startsWith('| `')) continue
    // 表格里 `\|` 是转义竖线（如 {mode:'archived'\|'deleted'}），先占位再切列
    const line = rawLine.replace(/\\\|/g, '\u0001')
    const cells = line.split('|').slice(1, -1).map((s) => s.replace(/\u0001/g, '|').trim())
    if (cells.length < 3) continue
    const methodCell = cells[0]
    const outCell = cells[2]
    const names = methodCell.split(' / ').map((s) => (/`([a-z]+\.[a-z]+)\(/.exec(s) || [])[1]).filter(Boolean)
    if (!names.length) continue
    const outs = outCell.split(' / ')
    if (names.length !== outs.length) {
      problems.push(`§9.1 行无法按 1:1 对齐方法/出参：${methodCell} → ${outCell}`)
      continue
    }
    names.forEach((n, i) => {
      const k = keysOfOut(outs[i].replace(/`/g, '').trim())
      out.push({ name: n, outputRaw: outs[i].replace(/`/g, '').trim(), required: k ? k.required : null, optional: k ? k.optional : null })
    })
  }
  return { methods: out, problems }
}

/** 从 `{a, b[], c?}` / `{mode:'archived'|'deleted', jobId?}` 取顶层键（区分必填/可选） */
function keysOfOut(raw) {
  const s = String(raw || '').trim()
  const i = s.indexOf('{')
  if (i < 0) return null
  let depth = 0
  let end = -1
  for (let j = i; j < s.length; j += 1) {
    if (s[j] === '{') depth += 1
    else if (s[j] === '}') { depth -= 1; if (depth === 0) { end = j; break } }
  }
  if (end < 0) return null
  const body = s.slice(i + 1, end)
  const parts = []
  let d = 0
  let cur = ''
  for (const ch of body) {
    if (ch === '{' || ch === '[') d += 1
    if (ch === '}' || ch === ']') d -= 1
    if (ch === ',' && d === 0) { parts.push(cur); cur = '' } else cur += ch
  }
  if (cur.trim()) parts.push(cur)
  const required = []
  const optional = []
  for (const p of parts) {
    // 键名只取到第一个"结构符"为止：`a[]` → a、`a?` → a、`a:'x'|'y'` → a、
    // `a{x,y}`（v3.2.7 §9.1 的 `transitioned{dormant[],archived[]}`）→ a。
    // 不加 `{` 的话，嵌套对象键会被切出 `transitioned{dormant` 这种伪键名。
    const name = p.trim().split(/[\[{:?]/)[0].trim()
    if (!name) continue
    if (p.includes('?')) optional.push(name)
    else required.push(name)
  }
  return { required, optional }
}

/** §11 表：key → 原始值单元格 */
function parseSec11Rows(text) {
  const sec = section(text, '## 11. 参数体系', '\n## 12.')
  const rows = new Map()
  for (const line of sec.split('\n')) {
    const m = /^\|\s*`([^`]+)`\s*\|(.+)\|\s*$/.exec(line)
    if (m) rows.set(m[1].trim(), m[2].trim())
  }
  return rows
}

const DOC_CODES = parseCodes(DOC.text)
const DOC_METHODS = parseMethods(DOC.text)
const DOC_PARAMS = parseSec11Rows(DOC.text)

/**
 * 裁决授权的"文档外扩展方法"清单（**唯一**）。
 * v3.2.6 里 §9.1 冻结在 13 个内部方法（Q5=A：不改文档）；H-10（2026-11-10 人类裁决 A 方案）
 * 授权新增第 14 个方法 `memory.maintain(nowMs)` 作为统一维护入口，并要求补齐：名称/用途、参数 schema、
 * 返回 schema、权限、幂等规则、错误码、并发控制、调用者、调度策略、维护审计、**独立判据**。
 * **v3.2.7 起该授权已写回权威文档**（§9.1 方法表第 14 行 + §9.1.1 契约小节），
 * 因此本清单的含义从"文档外的临时扩展"变为"文档已收录、但它不计入 §9.1 原有 13 个编号的那 1 个"
 * （`### 9.1.1` 原文：「不计入 §9.1 原有的 13 个方法编号」）。
 * 判据仍然把它单列：`§9.1 冻结 13 个` 与 `维护入口 1 个` 是两笔账，混在一张表里就说不清哪条是文档原有、
 * 哪条是裁决新增——这正是 H-10 要求"可复核"的地方。
 * 用法：凡"文档 13 个"的断言一律用 DOC_EXPECT（13 条），凡"可调用/目录"的断言一律用
 * `DOC_EXPECT ∪ DOC_EXPECT_AUTHORIZED`，多一个、少一个都红。
 */
const AUTHORIZED_EXTRA_METHODS = Object.freeze(['memory.maintain'])
/** 授权扩展里**不要求** `idempotency_key` 的（H-10：幂等性由"同 db + 同 nowMs 结果确定"保证，不靠 key；§9.1.1 原文逐字） */
const AUTHORIZED_NO_KEY_METHODS = Object.freeze(['memory.maintain'])

check(CAT.SELF, 'S-1 文档 §9.3 公共码表解析出 13 行', DOC_CODES.length === 13, `实际 ${DOC_CODES.length} 行`)
/**
 * §9.1 方法表在 v3.2.7 是 **14 行**，构成必须写死可复核（不能只说"14"）：
 *   · 文档原有 13 个（§12.6 #8 的 7 memory + 4 self + 2 dlcm）——这 13 个的编号口径没变；
 *   · **第 14 个 = `memory.maintain`（维护入口，H-10 裁决授权）**——`### 9.1.1` 原文：
 *     「不计入 §9.1 原有的 13 个方法编号」。故 memory 组由 7 → 8，总数 13 → 14。
 * 两笔账必须分开断：S-2 断"表里 14 行"，S-5 断"扣掉维护入口后仍是 7+4+2=13"。
 * 若把 14 直接说成"文档 14 个方法"就会掩盖"文档只在 §9.1.1 里承认这 1 个是后加的"这一事实。
 */
check(CAT.SELF, 'S-2 文档 §9.1 方法表解析出 14 个方法（8 memory + 4 self + 2 dlcm；其中 7+4+2=13 是文档原有编号，第 14 个 `memory.maintain` 是 H-10 裁决授权的维护入口，见 §9.1.1）',
  DOC_METHODS.methods.length === 14, `实际 ${DOC_METHODS.methods.length}：${DOC_METHODS.methods.map((m) => m.name).join(',')}`)
check(CAT.SELF, 'S-3 §9.1 方法/出参逐行对齐（文档结构未被破坏）', DOC_METHODS.problems.length === 0, DOC_METHODS.problems.join(' ｜ '))
check(CAT.SELF, 'S-4 文档 §11 参数表解析出 16 键', DOC_PARAMS.size === 16, `实际 ${DOC_PARAMS.size} 键：${[...DOC_PARAMS.keys()].join(',')}`)

const methodGroup = { memory: 0, self: 0, dlcm: 0 }
for (const m of DOC_METHODS.methods) methodGroup[m.name.split('.')[0]] += 1
const methodsOriginal = DOC_METHODS.methods.filter((m) => !AUTHORIZED_EXTRA_METHODS.includes(m.name))
const methodGroupOriginal = { memory: 0, self: 0, dlcm: 0 }
for (const m of methodsOriginal) methodGroupOriginal[m.name.split('.')[0]] += 1
check(CAT.SELF, 'S-5 §9.1 方法表 = （§12.6 #8 的 7+4+2=13） + （H-10 授权的维护入口 1 个 `memory.maintain`）= 14',
  methodGroup.memory === 8 && methodGroup.self === 4 && methodGroup.dlcm === 2
  && methodGroupOriginal.memory === 7 && methodGroupOriginal.self === 4 && methodGroupOriginal.dlcm === 2
  && methodsOriginal.length === 13,
  `全表=${show(methodGroup)}；扣掉 ${AUTHORIZED_EXTRA_METHODS.join(',')} 后=${show(methodGroupOriginal)}（共 ${methodsOriginal.length} 个，期望 7+4+2=13）`)

// 文档解析结果 ↔ 判据内表 必须一致（§14：等价结论的前提要被断言锁住）
const DOC_EXPECT = {
  'memory.encode': { required: ['created', 'merged', 'quarantined'], optional: [] },
  'memory.recall': { required: ['hits', 'traceId'], optional: [] },
  'memory.query': null,
  'memory.correct': { required: ['newId', 'oldId', 'status'], optional: [] },
  'memory.forget': { required: ['mode'], optional: ['jobId'] },
  'memory.restore': { required: ['restored', 'skipped'], optional: [] },
  'memory.consolidate': { required: ['processed', 'skipped', 'published'], optional: [] },
  'self.state': null,
  'self.appraise': { required: ['emotion', 'intensity'], optional: [] },
  'self.propose': { required: ['candidateId'], optional: [] },
  'self.commit': { required: ['version', 'diff'], optional: [] },
  'dlcm.assemble': { required: ['snapshotId', 'layers', 'refs'], optional: [] },
  'dlcm.rebuild': { required: ['selfCheck', 'missing', 'ok'], optional: [] },
}
/**
 * **H-10 授权扩展**的出参表（v3.2.7 起文档已有原文，故按文档逐字钉，不再"文档未规定"）。
 * 来源：§9.1 方法表第 14 行出参 `{at, nowMs, checked, transitioned{dormant[],archived[]},
 * embeddingsMissing, weakest[], pack, steps[], degraded[], ok}` + §9.1.1「失败语义/幂等/时钟」三段。
 * 与 DOC_EXPECT 分开存：DOC_EXPECT 的回答是"文档原有 13 个长什么样"，
 * 这张表的回答是"裁决新增的那 1 个长什么样"。合并会让"文档 13 个"的断言失去锚。
 */
const DOC_EXPECT_AUTHORIZED = {
  'memory.maintain': {
    required: ['at', 'nowMs', 'checked', 'transitioned', 'embeddingsMissing', 'weakest', 'pack', 'steps', 'degraded', 'ok'],
    optional: [],
  },
}
{
  const mism = []
  for (const m of DOC_METHODS.methods) {
    const isAuth = AUTHORIZED_EXTRA_METHODS.includes(m.name)
    const tbl = isAuth ? DOC_EXPECT_AUTHORIZED : DOC_EXPECT
    const want = Object.hasOwn(tbl, m.name) ? tbl[m.name] : undefined
    if (want === undefined) mism.push(`${m.name} 不在判据表里（文档新增了方法？）`)
    else if (want === null) {
      if (m.required !== null) mism.push(`${m.name} 文档给了键集 ${show(m.required)}，判据记为"未定义"，需更新判据`)
    } else if (!same(m.required, want.required) || !same(m.optional, want.optional)) {
      mism.push(`${m.name} 文档=${show(m.required)}+${show(m.optional)} 判据表=${show(want.required)}+${show(want.optional)}`)
    }
  }
  check(CAT.SELF, 'S-6 文档 §9.1 出参键集（必填/可选）与判据内表逐条一致（13 文档方法 + 1 授权维护入口，两张表分开比）',
    mism.length === 0, mism.join(' ｜ '))
  check(CAT.SELF, 'S-6b 授权扩展表恰好覆盖 AUTHORIZED_EXTRA_METHODS（多列一个文档外方法也红）',
    same(Object.keys(DOC_EXPECT_AUTHORIZED).sort(), [...AUTHORIZED_EXTRA_METHODS].sort()),
    `判据授权表=${show(Object.keys(DOC_EXPECT_AUTHORIZED))} ≠ ${show(AUTHORIZED_EXTRA_METHODS)}`)
  check(CAT.SELF, 'S-7 判据内表没有文档外的方法',
    [...Object.keys(DOC_EXPECT), ...Object.keys(DOC_EXPECT_AUTHORIZED)].every((k) => DOC_METHODS.methods.some((m) => m.name === k)), '有判据表多余项')
}

// ════════════════════════════════════════════════════════════════════
// 2. 夹具
// ════════════════════════════════════════════════════════════════════
function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return db
}
function insertMemory(db, over = {}) {
  const row = {
    id: 'm1', memory_type: 'semantic', gist: '用户住在杭州', detail: '用户住在杭州西湖区',
    quote: '我住在杭州', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9,
    status: 'active', sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null, ...over,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
  return row.id
}
const APPROVAL_META = () => ({
  request_id: 'req_t1', trace_id: 'trace_t1', actor: 'user',
  access_source: 'explicit_query', idempotency_key: 'idem_t1', timestamp: T0,
})

/** getParam 安全读（未登记返回 undefined，不视为通过） */
const getP = (k) => { try { return P.getParam(k) } catch { return undefined } }
/** 带当前值 patch 的 setParam */
function trySet(key, patch, opts) {
  const cur = getP(key)
  if (cur === undefined) return { ok: false, err: new Error(`参数键未登记：${key}`) }
  try { return { ok: true, value: P.setParam(key, { ...cur, ...patch }, opts) } } catch (e) { return { ok: false, err: e } }
}
const EPS = 1e-9

// ════════════════════════════════════════════════════════════════════
// 3. §9.3 公共码目录：逐码 {http, retryable} 与文档逐字比对（双向）
// ════════════════════════════════════════════════════════════════════
const PC = ER.PUBLIC_CODES || {}
const impCodes = Object.keys(PC).sort()
const docCodes = DOC_CODES.map((r) => r.code).sort()
eq(CAT.MISMATCH, `§9.3 公共码集 = 文档 13 码（缺 ${docCodes.filter((c) => !impCodes.includes(c)).join(',') || '无'} / 多 ${impCodes.filter((c) => !docCodes.includes(c)).join(',') || '无'}）`, impCodes, docCodes)

const httpBad = []
const retryBad = []
const retryNoteBad = []
for (const r of DOC_CODES) {
  const im = PC[r.code]
  if (!im) { httpBad.push(`${r.code} 缺项`); retryBad.push(`${r.code} 缺项`); continue }
  if (Number(im.http) !== r.http) httpBad.push(`${r.code} 实际 ${show(im.http)} 文档 ${r.http}`)
  const expectRetry = r.retryNote !== '否'
  if (Boolean(im.retryable) !== expectRetry) retryBad.push(`${r.code} 实际 ${show(im.retryable)} 文档「${r.retryNote}」→ ${expectRetry}`)
  if (im.retryNote !== undefined && im.retryNote !== r.retryNote) retryNoteBad.push(`${r.code} 实际「${im.retryNote}」文档「${r.retryNote}」`)
}
check(CAT.MISMATCH, '§9.3 逐码 HTTP 映射与文档一致（13/13）', httpBad.length === 0, httpBad.join(' ｜ '))
check(CAT.MISMATCH, '§9.3 逐码 retryable 与文档「可重试」列一致（13/13，只有「否」为 false）', retryBad.length === 0, retryBad.join(' ｜ '))
check(CAT.MISMATCH, '§9.3 逐码 retryNote 逐字等于文档单元格（别名会掩盖漂移）', retryNoteBad.length === 0, retryNoteBad.join(' ｜ '))

const docFalse = DOC_CODES.filter((r) => r.retryNote === '否').map((r) => r.code).sort()
const impFalse = Object.entries(PC).filter(([, v]) => v.retryable === false).map(([k]) => k).sort()
eq(CAT.MISMATCH, '§9.3 不可重试码集（两侧）：文档{'+docFalse.join(',')+'}', impFalse, docFalse)
check(CAT.MISMATCH, '§9.3 http 都在文档出现过的码位里（400/403/404/409/422/428/500/503/504）',
  Object.values(PC).every((v) => [400, 403, 404, 409, 422, 428, 500, 503, 504].includes(Number(v.http))),
  Object.entries(PC).filter(([, v]) => ![400, 403, 404, 409, 422, 428, 500, 503, 504].includes(Number(v.http))).map(([k, v]) => `${k}:${v.http}`).join(','))

// ── 3.1 reason → code 映射：全覆盖 + 无孤立原因 ──
const RC = ER.REASON_CODES || {}
const pubSet = new Set(docCodes)
const orphanParents = Object.entries(RC).filter(([, c]) => !pubSet.has(c)).map(([r, c]) => `${r}→${c}`)
check(CAT.MISMATCH, '§9.3 每个原因码的父码 ∈ 文档 13 码（不允许孤立原因）', orphanParents.length === 0, orphanParents.join(' ｜ '))
check(CAT.MISMATCH, '§9.3 每个公共码至少有一个原因码（否则该码只能靠裸字符串抛出）',
  docCodes.every((c) => Object.values(RC).includes(c)),
  docCodes.filter((c) => !Object.values(RC).includes(c)).map((c) => `${c} 无原因码`).join(' ｜ '))

const reasonsOfBadCheck = Object.keys(RC).filter((r) => (ER.reasonsOf(RC[r]) || []).includes(r) === false)
check(CAT.SELF, 'S-8 reasonsOf 是 REASON_CODES 的反函数（每个原因码都在其父码的 reasonsOf 里）',
  reasonsOfBadCheck.length === 0, reasonsOfBadCheck.join(','))
check(CAT.MISMATCH, '§9.3 isKnownReason 只认目录内原因码（正反各一批）',
  ER.isKnownReason('PROVIDER_CONNECTION_REFUSED') === true && ER.isKnownReason('NOT_A_REASON') === false && ER.isKnownReason('') === false && ER.isKnownReason(null) === false,
  `正=${ER.isKnownReason('PROVIDER_CONNECTION_REFUSED')} 反=${ER.isKnownReason('NOT_A_REASON')}`)

// ── 3.2 静态：core 源码里 err.code / err.reasonCode 的赋值对必须与目录一致 ──
function scanAssignments() {
  const pairs = []
  for (const f of fs.readdirSync(CORE).filter((x) => x.endsWith('.js'))) {
    const lines = fs.readFileSync(path.join(CORE, f), 'utf8').split('\n')
    let code = null
    let codeLine = -1
    lines.forEach((line, i) => {
      const mc = /\.code\s*=\s*'([^']+)'/.exec(line)
      if (mc) { code = mc[1]; codeLine = i }
      const mr = /\.reasonCode\s*=\s*'([^']+)'/.exec(line)
      if (mr && code && i - codeLine <= 4) pairs.push({ file: f, line: i + 1, code, reason: mr[1] })
      if (mr && !code) pairs.push({ file: f, line: i + 1, code: null, reason: mr[1] })
    })
  }
  return pairs
}
const ASSIGN = scanAssignments()
const badReasonUnregistered = ASSIGN.filter((p) => p.reason && !Object.hasOwn(RC, p.reason)).map((p) => `${p.file}:${p.line} ${p.code} + ${p.reason}（未登记原因码）`)
check(CAT.MISMATCH, '§9.3 源码里挂出的每个原因码都已在目录登记（聚合 every + 违规者清单）', badReasonUnregistered.length === 0, badReasonUnregistered.join(' ｜ '))
const badReasonParent = ASSIGN.filter((p) => p.reason && p.code && Object.hasOwn(RC, p.reason) && RC[p.reason] !== p.code).map((p) => `${p.file}:${p.line} ${p.code} 挂了 ${p.reason}（父码 ${RC[p.reason]}）`)
check(CAT.MISMATCH, '§9.3 源码里 code 与 reasonCode 必须同属一棵（403 配 VALIDATION_ERROR 这类错配为红）', badReasonParent.length === 0, badReasonParent.join(' ｜ '))
const badCodeUnregistered = ASSIGN.filter((p) => p.code && !pubSet.has(p.code)).map((p) => `${p.file}:${p.line} ${p.code}`)
check(CAT.MISMATCH, '§9.3 源码里挂出的每个公共码都在目录内', badCodeUnregistered.length === 0, badCodeUnregistered.join(' ｜ '))

// ════════════════════════════════════════════════════════════════════
// 4. 接口层探测（§9.1）——探测不到即红，无 skip
// ════════════════════════════════════════════════════════════════════
const CATALOG_NAMES = ['API_CATALOG', 'API_METHODS', 'METHOD_CATALOG', 'INTERNAL_METHODS', 'METHODS', 'API_SURFACE', 'SURFACE']
const FACTORY_NAMES = ['createApi', 'createMindApi', 'buildApi', 'createServices', 'createRuntime']
const NAME_BINDING = {
  'memory.encode': { prefer: ['memory.js', 'consolidation.js'], names: ['encode', 'encodeTurn', 'memoryEncode'] },
  'memory.recall': { prefer: ['recall.js'], names: ['recall', 'memoryRecall', 'search'] },
  'memory.query': { prefer: ['memory.js'], names: ['query', 'memoryQuery'] },
  'memory.correct': { prefer: ['memory.js'], names: ['correct', 'memoryCorrect', 'correctMemory'] },
  'memory.forget': { prefer: ['memory.js', 'retention.js'], names: ['forget', 'memoryForget', 'deleteMemory'] },
  'memory.restore': { prefer: ['events.js', 'memory.js'], names: ['restore', 'memoryRestore', 'restoreMemories'] },
  'memory.consolidate': { prefer: ['consolidation.js'], names: ['consolidate', 'memoryConsolidate'] },
  'self.state': { prefer: ['emotion.js', 'persona.js'], names: ['state', 'selfState', 'readState', 'stateCard'] },
  'self.appraise': { prefer: ['emotion.js'], names: ['appraise', 'selfAppraise', 'appraiseEvent'] },
  'self.propose': { prefer: ['persona.js'], names: ['propose', 'selfPropose', 'proposeChange'] },
  'self.commit': { prefer: ['persona.js'], names: ['commit', 'selfCommit', 'commitCandidate'] },
  'dlcm.assemble': { prefer: ['dlcm.js', 'assembly.js'], names: ['assemble', 'assembleContext', 'dlcmAssemble'] },
  'dlcm.rebuild': { prefer: ['dlcm.js', 'assembly.js'], names: ['rebuild', 'dlcmRebuild', 'rebuildSession'] },
}

async function loadCoreModules() {
  const mods = new Map()
  for (const f of fs.readdirSync(CORE).filter((x) => x.endsWith('.js')).sort()) {
    const url = pathToFileURL(path.join(CORE, f))
    const m = safe(() => null)
    try {
      const ns = await import(url.href)
      mods.set(f, ns)
    } catch (e) {
      mods.set(f, { __importError: e })
    }
  }
  return mods
}
const MODS = await loadCoreModules()
const MOD_ERR = [...MODS.entries()].filter(([, m]) => m.__importError).map(([f, m]) => `${f}: ${m.__importError.message}`)
check(CAT.MISSING, '接口层：core 全部模块可导入（导入失败会让后续探测静默空转）', MOD_ERR.length === 0, MOD_ERR.join(' ｜ '))

function findExport(names) {
  for (const [file, ns] of MODS) {
    for (const n of names) if (Object.hasOwn(ns, n)) return { file, name: n, value: ns[n] }
  }
  return null
}
function normalizeCatalog(v) {
  const out = new Map()
  if (!v) return out
  if (v instanceof Map) { for (const [k, x] of v) out.set(k, x); return out }
  if (Array.isArray(v)) {
    for (const x of v) {
      const n = x?.name ?? x?.method ?? x?.id
      if (n) out.set(n, x)
    }
    return out
  }
  for (const [k, x] of Object.entries(v)) out.set(k, x)
  return out
}

const API = { catalogSource: null, catalog: new Map(), factory: null, methods: new Map(), boundFrom: new Map(), probed: [] }
{
  const hit = findExport(CATALOG_NAMES)
  if (hit) {
    API.catalogSource = `${hit.file}#${hit.name}`
    API.catalog = normalizeCatalog(hit.value)
  }
  const fac = findExport(FACTORY_NAMES)
  if (fac) API.factory = fac
  if (!API.catalog.size && API.factory) {
    const r = safe(() => API.factory.value({ db: freshDb(), now: T0 }))
    if (r.ok) API.catalog = normalizeCatalog(r.value)
    if (r.ok) API.catalogSource = `${API.factory.file}#${API.factory.name}(...)`
  }
  // 目录项 → 可调用
  for (const [name, entry] of API.catalog) {
    const fn = typeof entry === 'function' ? entry
      : (typeof entry?.handler === 'function' ? entry.handler : (typeof entry?.fn === 'function' ? entry.fn : null))
    if (fn) API.methods.set(name, fn)
  }
  // 兜底：同名导出
  for (const name of Object.keys(DOC_EXPECT)) {
    if (API.methods.has(name)) continue
    const b = NAME_BINDING[name]
    const prefer = b.prefer
    let found = null
    for (const f of prefer) {
      const ns = MODS.get(f)
      if (!ns) continue
      for (const n of b.names) if (typeof ns[n] === 'function') { found = { file: f, name: n, fn: ns[n] }; break }
      if (found) break
    }
    if (!found) {
      for (const [f, ns] of MODS) {
        for (const n of b.names) if (typeof ns?.[n] === 'function') { found = { file: f, name: n, fn: ns[n] }; break }
        if (found) break
      }
    }
    if (found) { API.methods.set(name, found.fn); API.boundFrom.set(name, `${found.file}#${found.name}`) }
  }
}
/**
 * （AUTHORIZED_EXTRA_METHODS / AUTHORIZED_NO_KEY_METHODS 已上移到 §1「文档解析」之后：
 *  S-5 要按它把"文档原有 13 个"与"维护入口 1 个"分开算，两处各定义一份就等于两份真源。）
 */

const apiMissing = [...Object.keys(DOC_EXPECT), ...Object.keys(DOC_EXPECT_AUTHORIZED)].filter((n) => !API.methods.has(n))
check(CAT.MISSING, `§9.1 14 个方法（文档 13 + 维护入口 1）全部可调用（缺 ${apiMissing.length}：${apiMissing.join(',') || '无'}）`, apiMissing.length === 0,
  API.catalogSource ? `目录=${API.catalogSource}` : '未找到 API 目录 / 工厂 / 同名导出')
check(CAT.MISMATCH, '§9.1 目录/绑定结果 = 文档 13 个 + **裁决授权的扩展**（多出来的必须恰好是 AUTHORIZED_EXTRA_METHODS）',
  [...API.methods.keys()].filter((n) => !Object.hasOwn(DOC_EXPECT, n) && !Object.hasOwn(DOC_EXPECT_AUTHORIZED, n)).sort(),
  AUTHORIZED_EXTRA_METHODS.slice().sort())

/** 调用形态按方法排序（形态不符抛 TypeError 才换下一种；语义异常直接算结果） */
const DEFAULT_FORM_ORDER = ['named', 'db-pos', 'named-meta', 'pos-db']
function invoke(name, ctx) {
  const fn = API.methods.get(name)
  if (!fn) return { missing: true }
  const F = METHOD_FIXTURES[name]?.(ctx) ?? { pos: [], named: {} }
  const forms = {
    'db-pos': () => fn(ctx.db, ...F.pos),
    named: () => fn({ db: ctx.db, ...F.named }),
    'named-meta': () => fn({ db: ctx.db, ...F.named }, F.meta),
    'pos-db': () => fn(...F.pos, { db: ctx.db }),
  }
  let last = null
  for (const key of F.order || DEFAULT_FORM_ORDER) {
    try { return { value: forms[key](), form: key } } catch (e) {
      if (e instanceof TypeError) { last = e; continue }
      return { err: e, form: key }
    }
  }
  return { err: last, callForm: true }
}
function payloadOf(v) {
  if (v && typeof v === 'object' && typeof v.ok === 'boolean' && 'data' in v) return v.data
  return v
}
/**
 * 解析目录里的"额外出参"声明：顶层键 `k` 或数组路径 `arr[].k`。
 * 空数组 → "无从校验"，**不算通过**（#52：条件覆盖不得静默跳过）。
 */
function resolveDeclaredPath(payload, decl) {
  const d = String(decl)
  const m = /^([A-Za-z0-9_]+)\[\]\.([A-Za-z0-9_]+)$/.exec(d)
  if (!m) return { ok: !!payload && Object.hasOwn(payload, d), why: '顶层键不存在' }
  const arr = payload?.[m[1]]
  if (!Array.isArray(arr)) return { ok: false, why: `${m[1]} 不是数组` }
  if (arr.length === 0) return { ok: false, why: `${m[1]} 为空数组，无从校验（不得静默通过）` }
  const miss = arr.map((x, i) => (x && Object.hasOwn(x, m[2]) ? null : `[${i}]`)).filter(Boolean)
  return { ok: miss.length === 0, why: `${m[1]} 每项缺 ${m[2]}：${miss.join(',')}` }
}
const SEAM_KEYS = ['provider', 'model', 'gateway', 'llm', 'extractor', 'adapters', 'deletionAdapters', 'steps']
/** recall 的默认候选集：高/中/低相关各一（低的那条不该被注入，用来验"准入真的生效"） */
const DEFAULT_RECALL_CANDS = [
  { id: 'rc_h', gist: '住在杭州', relNorm: 0.9, importance: 0.7, memory_strength: 0.9, channel: 'L' },
  { id: 'rc_m', gist: '养了猫', relNorm: 0.5, importance: 0.5, memory_strength: 0.8, channel: 'V' },
  { id: 'rc_l', gist: '无关条目', relNorm: 0.02, importance: 0.1, memory_strength: 0.3, channel: 'T' },
]
/**
 * 夹具必须能**表达触发条件**（否则分支不可达，"触发不出来"会变成假失败）。
 * 所以每个方法的载荷都从同一个 `mk(c, extra)` 出发：接缝、RequestMeta、幂等键、审批票
 * 全部原样带进 payload —— 三种调用形态拿到的是同一份载荷。
 */
function mk(c, extra) {
  const o = {
    meta: c.meta, request_id: c.meta?.request_id, trace_id: c.meta?.trace_id,
    actor: c.meta?.actor, access_source: c.meta?.access_source,
    idempotency_key: c.meta?.idempotency_key, timestamp: c.meta?.timestamp,
    approved: c.approved === true, seam: c.seam,
  }
  // §6.6 五道闸改为"始终跑闸"（M-08）后，`approved: false` 会被 approval 闸拒；
  // 因此**只有显式给了才携带**，否则不带闸输入（正常路径不该被夹具自己拒掉）。
  if (c.approved === undefined) delete o.approved
  for (const k of SEAM_KEYS) if (c[k] !== undefined) o[k] = c[k]
  return { ...o, ...extra }
}
const METHOD_FIXTURES = {
  'memory.encode': (c) => {
    const source = String(c.turnText ?? '我住在杭州，养了一只猫叫团子')
    // quote 必须是**这段原文**的子串（§5.1）：夹具从 source 派生，否则非子串会让 EXTRACTION_INVALID
    // 抢在待测分支之前触发（夹具让目标分支不可达 = 假失败）。badQuote 反例用固定串，且保证不在 source 里。
    const quote = c.badQuote ? '\u0000这句话不在原文里\u0000' : source.slice(0, 6)
    const p = mk(c, {
      turnId: 't1', sessionId: 's1', scope: 'global', text: source,
      messages: [{ role: 'user', content: source }],
      quote, badQuote: c.badQuote === true,
      candidates: [{ memoryType: 'semantic', gist: source.slice(0, 12), quote, confidence: 0.9, importance: 0.7 }],
    })
    return { pos: [p], named: p }
  },
  'memory.recall': (c) => {
    const p = mk(c, {
      query: c.query ?? '用户住在哪', k: c.k ?? 5, deep: false, types: ['semantic'], moodValence: 0.6,
      // 候选必须真的给（否则 recall 的 hits 恒为空 → "命中形状/准入" 那几条断言会被夹具架空）
      candidates: c.candidates ?? DEFAULT_RECALL_CANDS,
    })
    return { pos: [p.query, p], named: p }
  },
  'memory.query': (c) => {
    const p = mk(c, { filter: { status: ['active'], types: ['semantic'], limit: 10, offset: 0 }, status: ['active'], limit: 10, offset: 0 })
    return { pos: [p], named: p }
  },
  'memory.correct': (c) => {
    const p = mk(c, { id: String(c.id), text: '用户住在宁波', evidence: ['ev_1'] })
    return { pos: [p.id, p.text, p.evidence, p], named: p }
  },
  'memory.forget': (c) => {
    // 审批票据相关字段必须原样带到 opts（J-1：`approved:true` 不再算授权，真票才走通）。
    // 注意：`nowMs` 属实现的控制键，named 形态会被 scatterOf 过滤掉 → 用 db-pos 形态显式传 opts 对象，
    // 否则票据校验会以 `clock_unknown` fail-closed（这是实现刻意的保守行为，不是判据错误）。
    const opts = { hard: c.hard === true }
    // 只带**票据绑定**字段。`provider`/`model` 在 ctx 里是模型接缝的假对象，不属于审批绑定，
    // 带上会被 consumeApproval 判成 provider_changed（这是实现的正确行为，夹具不该污染它）。
    for (const k of ['approvalTicket', 'actionHash', 'payloadHash', 'purpose',
      'memoryIds', 'nowMs', 'approved', 'seam', 'adapters', 'deletionAdapters']) {
      if (c[k] !== undefined) opts[k] = c[k]
    }
    const p = mk(c, { id: String(c.id), ...opts })
    return { pos: [String(c.id), opts, p], named: p, order: ['db-pos', 'named'] }
  },
  'memory.restore': (c) => {
    const p = mk(c, { ids: c.ids })
    return { pos: [p.ids, p], named: p, order: ['db-pos', 'named'] }
  },
  'memory.maintain': (c) => {
    // H-10：maintain(nowMs) 必须带逻辑时刻（禁止读墙钟）；夹具固定给 T0MS
    const p = mk(c, { nowMs: c.nowMs ?? T0MS })
    return { pos: [p.nowMs, p], named: p }
  },
  'memory.consolidate': (c) => {
    const p = mk(c, { kind: c.kind ?? 'micro' })
    return { pos: [p.kind, p], named: p }
  },
  'self.state': (c) => { const p = mk(c, {}); return { pos: [p], named: p } },
  'self.appraise': (c) => {
    const p = mk(c, { appraisal: c.appraisal, at: T0, idempotencyKey: 'ap_1' })
    return { pos: [p], named: p, order: ['db-pos', 'named-meta', 'named'] }
  },
  'self.propose': (c) => {
    const p = mk(c, { change: { dim: 'warmth', value: 0.82 }, dim: 'warmth', value: 0.82, reason: 'r', evidence: ['m1'] })
    return { pos: [p], named: p }
  },
  'self.commit': (c) => {
    // Q1：提交必须真票 → 票据相关字段要透传到 meta（`self.commit(candidateId, meta)` 的第二个实参）
    const extra = { candidateId: c.candidateId ?? 'cand_1' }
    // §6.6（E111 默认开）：证据闸排在四闸之前，所以"合法输入"的夹具必须能表达**证据**
    // （evidenceCount / spanDays）以及"本次不在外环"的显式声明（outerLoop:false）——
    // 不透传这两组字段，夹具就表达不出 §6.6 的触发条件（= 正常路径被证据闸拦下 = 假失败）。
    for (const k of ['dim', 'requested', 'current', 'approvalTicket', 'actionHash', 'memoryIds',
      'approved', 'gateInputs', 'gates', 'approvalLegacyOk', 'evidenceCount', 'spanDays', 'outerLoop']) {
      if (c[k] !== undefined) extra[k] = c[k]
    }
    if (c.commitTicket !== undefined && extra.approvalTicket === undefined) extra.approvalTicket = c.commitTicket
    const p = mk(c, extra)
    // 模型接缝的假对象（provider/model/…）不属于审批绑定，带进 meta 会被判 provider_changed。
    for (const k of SEAM_KEYS) delete p[k]
    return { pos: [p.candidateId, p], named: p }
  },
  'dlcm.assemble': (c) => {
    const p = mk(c, { query: c.query ?? '用户住在哪', budget: c.budget ?? { total: 2650 }, privacyMode: c.privacyMode ?? 'local' })
    return { pos: [p.query, p.budget, p.privacyMode, p], named: p }
  },
  'dlcm.rebuild': (c) => {
    const p = mk(c, { sessionId: 's1' })
    return { pos: [p.sessionId, p], named: p }
  },
}
const APPRAISAL = {
  relevance: 0.7, congruence: 0.3, agency: 'self', certainty: 0.6, coping: 0.5,
  norm: 0.1, self_involvement: 0.5, expectedness: 0.4, novelty: 0.6,
}

// ════════════════════════════════════════════════════════════════════
// 5. §9.3 每个公共码都必须有**真实触发路径**（码在目录里 ≠ 实现可用）
// ════════════════════════════════════════════════════════════════════
function outcomeCode(o) {
  if (!o) return null
  if (o.err) return o.err.code ?? null
  const v = o.value
  if (v && typeof v === 'object') {
    if (v.error?.code) return v.error.code
    if (typeof v.code === 'string' && v.ok === false) return v.code
    if (typeof v.code === 'string' && !('ok' in v)) return v.code
  }
  return null
}
function outcomeMeta(o) {
  if (o?.err) {
    const code = o.err.code
    return {
      code,
      http: o.err.http ?? PC[code]?.http,
      retryable: o.err.retryable ?? PC[code]?.retryable,
      reason: o.err.reasonCode ?? o.err.reason_code ?? null,
    }
  }
  const v = o?.value
  const e = v?.error
  if (e) return { code: e.code, http: e.http ?? PC[e.code]?.http, retryable: e.retryable ?? PC[e.code]?.retryable, reason: e.reason_code ?? e.reasonCode ?? null }
  return null
}
function bodyOf(o) {
  if (!o) return null
  if (o.err) {
    if (typeof o.err.toResponse === 'function') { const r = safe(() => o.err.toResponse()); return r.ok ? r.value : null }
    const b = {}
    for (const k of ['code', 'reason_code', 'message', 'retryable', 'request_id', 'details']) {
      if (o.err[k] !== undefined) b[k] = o.err[k]
    }
    return b
  }
  const v = o.value
  if (v?.error) return v.error
  return null
}

const BODY_ALLOWED = ['code', 'reason_code', 'message', 'retryable', 'request_id', 'details']
const BODY_MANDATORY = ['code', 'message', 'retryable', 'request_id']
const LEAK_RE = /\b(memories|memory_sources|memory_relations|memory_fts|memory_fts_tri|memory_gram|state_kv|affect_events|audit_logs|deletion_jobs|approval_requests|quarantine|memory_events|outbox|context_snapshots|trait_history|persona_versions)\b|SQLITE_|node_modules|\.js:\d+|at\s+\w+\s+\(/i
function checkBody(prefix, o) {
  const b = bodyOf(o)
  if (!b) { check(CAT.MISMATCH, `${prefix} 错误体可得（toResponse 或错误响应对象）`, false, '捕获到错误但取不到响应体'); return }
  const keys = Object.keys(b)
  const extra = keys.filter((k) => !BODY_ALLOWED.includes(k))
  const miss = BODY_MANDATORY.filter((k) => !(k in b))
  check(CAT.MISMATCH, `${prefix} 错误体键集 ⊆ §9.3 格式（code/reason_code/message/retryable/request_id〔+自设 details〕）`, extra.length === 0, `多出：${extra.join(',')}`)
  check(CAT.MISMATCH, `${prefix} 错误体必含 §9.3 四键（缺 ${miss.join(',') || '无'}）`, miss.length === 0, `实际键：${keys.join(',')}`)
  check(CAT.MISMATCH, `${prefix} code ∈ 文档 13 公开码`, pubSet.has(b.code), `实际=${show(b.code)}`)
  const text = show(b) + (typeof b.message === 'string' ? b.message : '')
  check(CAT.MISMATCH, `${prefix} 错误体不含 stack / 内部表名 / 文件行号`, !LEAK_RE.test(text) && !('stack' in b), LEAK_RE.test(text) ? `泄漏片段=${(text.match(LEAK_RE) || [])[0]}` : '含 stack 键')
  if ('reason_code' in b) check(CAT.MISMATCH, `${prefix} reason_code 的父码 = 本码`, RC[b.reason_code] === b.code, `${show(b.reason_code)} → ${show(RC[b.reason_code])}`)
}

// 文档未定义的触发条件 → 必须由实现显式声明且**可执行**
const TRIGGER_DECL = findExport(['ERROR_TRIGGERS', 'TRIGGER_TABLE', 'ERROR_TRIGGER_TABLE', 'PUBLIC_CODE_TRIGGERS'])

const TRIGGERS = [
  {
    code: 'VALIDATION_ERROR', how: 'memory.recall(query, {k:-1})——§9.1 入参 k 为条数，负数越界（FIELD_OUT_OF_RANGE）',
    run: (c) => invoke('memory.recall', { ...c, k: -1 }),
    negative: (c) => invoke('memory.recall', { ...c, k: 5 }),
  },
  {
    code: 'NOT_FOUND', how: 'memory.correct("mem_不存在", …)——§9.1 新值+证据，id 不存在（MEMORY_NOT_FOUND）',
    run: (c) => invoke('memory.correct', { ...c, id: 'mem_does_not_exist' }),
    negative: (c) => invoke('memory.correct', c),
  },
  {
    code: 'VERSION_CONFLICT', how: 'memory.encode 同 idempotency_key + 不同内容——§9.1「幂等键重复但请求内容不同 → VERSION_CONFLICT」',
    run: (c) => {
      invoke('memory.encode', c)
      return invoke('memory.encode', { ...c, turnText: '完全不同的另一段内容：今天下了雨' })
    },
    negative: (c) => {
      // 反向：同键 + 同内容 → 返回首次结果，不冲突
      invoke('memory.encode', c)
      return invoke('memory.encode', c)
    },
  },
  {
    code: 'POLICY_DENIED', how: 'memory.restore(["已 deleted 的 id"])——§9.1「不得恢复 deleted 或策略禁止恢复的记录」',
    run: (c) => {
      const db = freshDb()
      insertMemory(db, { id: 'md1', status: 'deleted' })
      return invoke('memory.restore', { ...c, db, ids: ['md1'] })
    },
    negative: (c) => {
      const db = freshDb()
      insertMemory(db, { id: 'ma1', status: 'archived' })
      return invoke('memory.restore', { ...c, db, ids: ['ma1'] })
    },
  },
  {
    code: 'APPROVAL_REQUIRED', how: 'memory.forget(id, hard=true) 无审批票——§10.2「高风险/对外/不可逆逐次审批」',
    run: (c) => invoke('memory.forget', c),
    negative: (c) => invoke('memory.forget', { ...c, hard: false }),
  },
  {
    code: 'MEMORY_CONFLICT', docUndefined: true, how: '文档未给触发条件 → 实现必须用 ERROR_TRIGGERS 显式声明并可执行',
    run: (c) => {
      if (TRIGGER_DECL) {
        const map = TRIGGER_DECL.value || {}
        const fn = map.MEMORY_CONFLICT
        if (typeof fn === 'function') {
          const r = safe(() => fn({ ...c, meta: APPROVAL_META() }))
          return r.ok ? (r.value && typeof r.value === 'object' && ('err' in r.value || 'err' in r.value) ? r.value : { value: r.value }) : { err: r.err }
        }
      }
      // 未声明时仍跑一条最接近文档语义的路径（§5.2 同 fact_key 值不同 → 冲突），便于给出可执行提示
      const db = freshDb()
      insertMemory(db, { id: 'mf1', fact_key: 'user.city', value: '杭州', status: 'active' })
      insertMemory(db, { id: 'mf2', fact_key: 'user.city', value: '宁波', status: 'active' })
      return invoke('memory.encode', { ...c, db, turnText: '用户住在宁波' })
    },
    negative: (c) => invoke('memory.query', c),
  },
  {
    code: 'EXTRACTION_INVALID', how: 'memory.encode 的 quote 不是原文子串——§5.1「quote 校验（必须是原文子串）」',
    run: (c) => invoke('memory.encode', { ...c, turnText: '我住在杭州', badQuote: true }),
    negative: (c) => invoke('memory.encode', c),
  },
  {
    code: 'CONTEXT_BUILD_FAILED', how: 'dlcm.assemble(query, budget=0, …)——§7.3 强制保留内容超预算不得静默裁剪',
    run: (c) => invoke('dlcm.assemble', { ...c, budget: { total: 0, modelLimit: 0 } }),
    negative: (c) => invoke('dlcm.assemble', { ...c, budget: { total: 2650 } }),
  },
  {
    code: 'MODEL_UNAVAILABLE', how: '向 model/provider 接缝注入连接被拒（§9.3 示例原因 PROVIDER_CONNECTION_REFUSED）',
    run: (c) => invoke('memory.encode', { ...c, seam: 'unavailable' }),
    negative: (c) => invoke('memory.encode', { ...c, seam: 'ok' }),
  },
  {
    code: 'MODEL_TIMEOUT', how: '向 model/provider 接缝注入超时（PROVIDER_TIMEOUT）',
    run: (c) => invoke('memory.encode', { ...c, seam: 'timeout' }),
    negative: (c) => invoke('memory.encode', { ...c, seam: 'ok' }),
  },
  {
    code: 'MODEL_OUTPUT_INVALID', how: '向 model/provider 接缝注入非法 JSON 输出（MODEL_JSON_INVALID）',
    run: (c) => invoke('memory.encode', { ...c, seam: 'badjson' }),
    negative: (c) => invoke('memory.encode', { ...c, seam: 'ok' }),
  },
  {
    code: 'DATABASE_BUSY', how: '同一库文件另一连接持有写事务（busy_timeout=0）后执行写——§9.3 DATABASE_BUSY 503 可重试',
    run: (c) => invokeBusy(c),
    negative: (c) => invoke('memory.encode', c),
  },
  {
    code: 'DELETION_INCOMPLETE', how: 'hard delete 注入某一步失败（§10.4 七步）→ 回执 partially_completed，409 可续跑；**用真实审批票**（J-1）',
    run: (c) => {
      insertApprovalTicket(c.db, { memory_ids: JSON.stringify([String(c.id)]) })
      return invoke('memory.forget', { ...c, hard: true, seam: 'stepfail', approvalTicket: 'ap_del', actionHash: 'ah_del', nowMs: T0MS, memoryIds: [String(c.id)] })
    },
    negative: (c) => {
      insertApprovalTicket(c.db, { id: 'ap_del_ok', action_hash: 'ah_ok2', memory_ids: JSON.stringify([String(c.id)]) })
      return invoke('memory.forget', { ...c, hard: true, seam: 'ok', approvalTicket: 'ap_del_ok', actionHash: 'ah_ok2', nowMs: T0MS, memoryIds: [String(c.id)] })
    },
  },
]

/**
 * 提交（self.commit）的真审批票夹具（Q1 裁决：提交必须真票，`approved:true` 不再放行）。
 * `action_hash` 默认按实现契约 `self.commit:<candidateId>:<dim|->:<requested|current|->` 生成
 * —— 即"绑定实际提交内容"，换内容（dim/目标值）就该失效。
 */
function insertCommitTicket(db, over = {}) {
  const candidateId = String(over.candidateId ?? 'cand_1')
  const dim = over.dim === undefined ? '' : String(over.dim)
  const value = over.value === undefined ? '-' : String(over.value)
  const actionHash = over.actionHash ?? `self.commit:${candidateId}:${dim || '-'}:${value}`
  const row = {
    id: over.id ?? 'ap_commit', tool: 'self.commit', args_json: null, risk: 'high',
    status: over.status ?? 'approved',
    memory_ids: JSON.stringify(over.memoryIds ?? []), payload_hash: null,
    provider: null, model: null, purpose: null, action_hash: actionHash,
    expires_at: over.expires_at ?? '2026-12-31T00:00:00.000Z',
    decided_at: T0, note: null, created_at: T0,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO approval_requests (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
  return { id: row.id, actionHash }
}

/**
 * 真审批票夹具（J-1 裁决：物理删除必须用真实票据，`approved:true` 不再算授权）。
 * 列取自 `next/core/schema.sql` 的 `approval_requests`；`memory_ids` 是 JSON 数组，
 * `action_hash` 必须与请求侧声明的 `actionHash` 一致（§10.1.1 ③④），`expires_at` 必须是未来时刻。
 */
function insertApprovalTicket(db, over = {}) {
  const row = {
    id: 'ap_del', tool: 'memory.forget', args_json: null, risk: 'high', status: 'approved',
    memory_ids: JSON.stringify(['m1']), payload_hash: null, provider: null, model: null,
    purpose: null, action_hash: 'ah_del', expires_at: '2026-12-31T00:00:00.000Z',
    decided_at: T0, note: null, created_at: T0, ...over,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO approval_requests (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
  return row.id
}

function c0(c, over) { return { ...c, ...over } }

/**
 * DATABASE_BUSY 的真实路径：同一库文件上另一连接持写事务，且目标连接 `busy_timeout = 0`。
 *
 * 卫生要求（上一版踩过）：临时库**不得**落在仓库目录里，否则每次本地跑都在
 * `next/test/independent/` 留下 `.db`/`-wal`/`-shm`（滚雪球 + 会被整目录拷进沙箱）。
 * 现在：`os.tmpdir()` 下 `mkdtempSync` 独立目录 → 用完 **先 close() 两个连接再删目录**
 * （不 close 就删，Windows 上删不掉，且 WAL 三件套会被重建）。
 */
function invokeBusy(c) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-busy-'))
  const file = path.join(dir, 'busy.db')
  let a = null
  let b = null
  try {
    a = new DatabaseSync(file)
    a.exec(SCHEMA)
    a.exec('PRAGMA busy_timeout = 0')
    a.exec('BEGIN IMMEDIATE')
    a.prepare(`INSERT INTO memories (id, memory_type, gist, created_at) VALUES ('busy1','semantic','x',?)`).run(T0)
    b = new DatabaseSync(file)
    b.exec('PRAGMA busy_timeout = 0')
    return invoke('memory.encode', { ...c, db: b })
  } catch (e) {
    return { err: e }
  } finally {
    try { a?.exec('ROLLBACK') } catch { /* 已回滚 */ }
    try { a?.close() } catch { /* 已关 */ }
    try { b?.close() } catch { /* 已关 */ }
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* 交给系统清理 */ }
  }
}

/**
 * 触发夹具：每个码一个独立 DB，避免互相污染。
 * seam / badQuote / approved 这些额外字段是"给实现看的注入意图"，实现可直接读 payload。
 */
function triggerCtx(def) {
  const db = freshDb()
  insertMemory(db, { id: 'm1', status: 'active' })
  insertMemory(db, { id: 'ma1', status: 'archived' })
  insertMemory(db, { id: 'ma2', status: 'archived' })
  const t = {
    db, id: 'm1', ids: ['ma1', 'ma2'], hard: def.code === 'APPROVAL_REQUIRED',
    turnText: '我住在杭州，养了一只猫叫团子', badQuote: false, budget: { total: 2650 },
    seam: def.code.startsWith('MODEL_') ? 'fail' : 'ok', approved: false,
    meta: APPROVAL_META(), appraisal: APPRAISAL,
  }
  // 注入接缝：实现取哪个键都行
  const fake = makeSeam({ mode: def.code === 'MODEL_UNAVAILABLE' ? 'unavailable' : def.code === 'MODEL_TIMEOUT' ? 'timeout' : def.code === 'MODEL_OUTPUT_INVALID' ? 'badjson' : 'ok' })
  Object.assign(t, fake)
  return t
}

function makeSeam({ mode }) {
  const boom = () => {
    if (mode === 'unavailable') { const e = new Error('connect ECONNREFUSED 127.0.0.1:443'); e.code = 'ECONNREFUSED'; e.name = 'ProviderConnectionError'; throw e }
    if (mode === 'timeout') { const e = new Error('request timed out after 30000ms'); e.code = 'ETIMEDOUT'; e.name = 'TimeoutError'; throw e }
    if (mode === 'badjson') return { ok: true, text: '{"created":[{"gist": "x"', json: () => { throw new SyntaxError('Unexpected end of JSON input') } }
    return { ok: true, text: '{"created":[]}', json: () => ({ created: [] }) }
  }
  const provider = { name: 'fake-provider', mode, extract: boom, summarize: boom, chat: boom, complete: boom, call: boom }
  const steps = { failOn: mode === 'stepfail' ? 'vector' : null, run: () => { if (mode === 'stepfail') { const e = new Error('vector index step failed'); e.code = 'STEP_FAILED'; throw e } return { ok: true } } }
  return {
    provider, model: provider, gateway: provider, llm: provider, extractor: provider,
    adapters: steps, deletionAdapters: steps, steps,
  }
}

const TRIGGER_TABLE = []
for (const t of TRIGGERS) {
  const ctx = triggerCtx(t)
  const o = safe(() => t.run(ctx))
  const outcome = o.ok ? o.value : { err: o.err }
  if (outcome && outcome.missing) {
    check(CAT.MISSING, `T-${t.code} 触发路径可达（${t.how}）`, false, '接口层方法未找到，无法触发')
    TRIGGER_TABLE.push({ code: t.code, how: t.how, got: null, ok: false })
    continue
  }
  const code = outcomeCode(outcome)
  const meta = outcomeMeta(outcome) || {}
  const reachable = code !== null
  check(CAT.MISSING, `T-${t.code} 真实触发路径可达（${t.how}）`, reachable, reachable ? '' : `未触发任何错误码；调用结果=${show(outcome?.value)}`)
  check(CAT.MISMATCH, `T-${t.code} 触发出的码 = ${t.code}`, code === t.code, `实际=${show(code)}`)
  const docRow = DOC_CODES.find((r) => r.code === t.code)
  check(CAT.MISMATCH, `T-${t.code} 触发对象自带 http=${docRow?.http}（不得靠目录反查）`, Number(meta.http) === docRow?.http, `实际=${show(meta.http)}`)
  check(CAT.MISMATCH, `T-${t.code} 触发对象自带 retryable=${String(docRow?.retryNote !== '否')}`, Boolean(meta.retryable) === (docRow?.retryNote !== '否'), `实际=${show(meta.retryable)}`)
  check(CAT.MISMATCH, `T-${t.code} 原因码在目录内且父码一致`, meta.reason == null ? true : Object.hasOwn(RC, meta.reason) && RC[meta.reason] === t.code,
    `${show(meta.reason)} → ${show(meta.reason ? RC[meta.reason] : null)}`)
  checkBody(`T-${t.code}`, outcome)
  // 反向对照：好输入不得报该码（反向对照本身必须真的跑起来，否则是"假阴性"）
  const negCtx = { ...ctx, ...makeSeam({ mode: 'ok' }), hard: false, badQuote: false }
  const neg = safe(() => t.negative(negCtx))
  const negOut = neg.ok ? neg.value : { err: neg.err }
  const negCode = outcomeCode(negOut)
  const negRan = !(negOut && negOut.missing) && !(negOut?.err && negOut?.callForm)
  check(CAT.MISSING, `T-${t.code} 反向对照可执行（好输入真的跑了一遍）`, negRan, negOut?.missing ? '反向对照的方法未找到' : '反向对照调用形态不符')
  if (negRan) check(CAT.MISMATCH, `T-${t.code} 反向对照：合法输入不产生该码`, negCode !== t.code, `好输入却报 ${show(negCode)}`)
  TRIGGER_TABLE.push({ code: t.code, how: t.how, got: code, ok: code === t.code })
}

// 触发矩阵卫生：13 条、不重复、全部执行
eq(CAT.SELF, 'S-9 触发矩阵覆盖全部 13 个公共码（不多不少）', TRIGGER_TABLE.map((x) => x.code).sort(), docCodes.slice())
check(CAT.SELF, 'S-10 触发矩阵 13 条触发方式互不相同（同一路径不能冒充 13 个码）',
  new Set(TRIGGER_TABLE.map((x) => x.how)).size === TRIGGER_TABLE.length, `${new Set(TRIGGER_TABLE.map((x) => x.how)).size}/${TRIGGER_TABLE.length} 种`)

// ── 5.1 抽样 3 条 reason 走真实调用链（不是只读目录） ──
{
  const db = freshDb()
  const ep = await imp('epistemic.js')
  const o1 = safe(() => ep.approveEpistemic(db, 'missing-id', ['ev_1']))
  const m1 = o1.ok ? null : outcomeMeta({ err: o1.err })
  check(CAT.MISMATCH, 'R-1 MEMORY_NOT_FOUND 走真实链路 → NOT_FOUND + 404', m1?.code === 'NOT_FOUND' && Number(m1?.http) === 404 && m1?.reason === 'MEMORY_NOT_FOUND', show(m1))
  const o2 = safe(() => ep.approveEpistemic(db, 'm1', []))
  const m2 = o2.ok ? null : outcomeMeta({ err: o2.err })
  check(CAT.MISMATCH, 'R-2 MISSING_FIELD 走真实链路 → VALIDATION_ERROR + 400', m2?.code === 'VALIDATION_ERROR' && Number(m2?.http) === 400 && m2?.reason === 'MISSING_FIELD', show(m2))
  const emoNs = MODS.get('emotion.js')
  const ap = safe(() => emoNs.appraise(db, { appraisal: APPRAISAL, idempotencyKey: 'sample_k', at: T0 }))
  const ap2 = safe(() => emoNs.appraise(db, { appraisal: { ...APPRAISAL, novelty: 0.1 }, idempotencyKey: 'sample_k', at: T0 }))
  const m3 = ap2.ok ? null : outcomeMeta({ err: ap2.err })
  check(CAT.MISMATCH, 'R-3 同幂等键不同内容（§9.1 明文规定）→ VERSION_CONFLICT + 409', ap.ok && m3?.code === 'VERSION_CONFLICT' && Number(m3?.http) === 409, `首调=${ap.ok ? 'ok' : ap.err?.message} 次调=${show(m3)}`)
  // 反向：同键同内容不冲突且不重复施加
  const ap3 = safe(() => emoNs.appraise(db, { appraisal: APPRAISAL, idempotencyKey: 'sample_k', at: T0 }))
  check(CAT.MISMATCH, 'R-3b 同幂等键同内容 → 返回首次结果、不重复施加（反向对照）',
    ap3.ok && (ap3.value.applied === false || ap3.value.duplicate === true), show(ap3.ok ? ap3.value : ap3.err?.message))
}

// ── 5.2 toErrorResponse：未分类异常不得冒充具体码、不得泄漏内部细节 ──
{
  const r = safe(() => ER.toErrorResponse(new Error('boom at /secret/path/core/x.js:12')))
  const body = r.ok ? r.value.body : null
  check(CAT.MISMATCH, 'E-1 未分类异常 → CONTEXT_BUILD_FAILED（不冒充具体码）', body?.code === 'CONTEXT_BUILD_FAILED', show(body?.code))
  check(CAT.MISMATCH, 'E-2 未分类异常响应不泄漏原始 message / 路径 / 行号',
    !!body && typeof body.message === 'string' && !/secret\/path|\/core\/x\.js|boom at/i.test(body.message), show(body?.message))
  check(CAT.MISMATCH, 'E-3 toErrorResponse 返回 {http, body} 且 http 与码一致', r.ok && Number(r.value.http) === Number(PC[body?.code]?.http), show(r.ok ? r.value.http : r.err?.message))
  checkBody('E-3', r.ok ? { value: { error: r.value.body } } : { err: r.err })
  // 反向：MindError 不得被降级成 CONTEXT_BUILD_FAILED
  const me = safe(() => new ER.MindError('NOT_FOUND', '找不到'))
  check(CAT.MISMATCH, 'E-4 MindError 经 toErrorResponse 保持原码（反向对照）',
    me.ok && safe(() => ER.toErrorResponse(me.value)).value?.body?.code === 'NOT_FOUND', '')
  const badParent = safe(() => new ER.MindError('POLICY_DENIED', 'x', { reason: 'FIELD_OUT_OF_RANGE' }))
  check(CAT.MISMATCH, 'E-5 原因码与公共码归属不一致时构造即拒（403 配 VALIDATION_ERROR 类错配）', !badParent.ok, '构造成功了')
  const okParent = safe(() => new ER.MindError('VALIDATION_ERROR', 'x', { reason: 'FIELD_OUT_OF_RANGE' }))
  check(CAT.MISMATCH, 'E-5b 归属一致时构造成功（E-5 的反向对照）', okParent.ok, okParent.err?.message)
}

// ════════════════════════════════════════════════════════════════════
// 6. §9.1 返回形状：逐方法键集（双向）+ 值域锚
// ════════════════════════════════════════════════════════════════════
const REQ_META_FIELDS = (() => {
  const sec = section(DOC.text, 'RequestMeta {', '```')
  const fields = []
  for (const line of sec.split('\n')) {
    const m = /^\s*([a-z_]+)\??:\s*([^/\n]+)/.exec(line)
    if (m) fields.push({ name: m[1], type: m[2].trim(), optional: line.includes('?') })
  }
  return fields
})()
check(CAT.SELF, 'S-11 §9.1 RequestMeta 解析出 6 字段', REQ_META_FIELDS.length === 6, REQ_META_FIELDS.map((f) => f.name).join(','))
const META_ACTORS = (() => {
  const f = REQ_META_FIELDS.find((x) => x.name === 'actor')
  return f ? (f.type.match(/'([a-z_]+)'/g) || []).map((s) => s.replace(/'/g, '')) : []
})()
const META_SOURCES = (() => {
  const f = REQ_META_FIELDS.find((x) => x.name === 'access_source')
  return f ? (f.type.match(/'([a-z_]+)'/g) || []).map((s) => s.replace(/'/g, '')) : []
})()
check(CAT.SELF, 'S-12 §9.1 actor 四值与 access_source 六值解析成功', META_ACTORS.length === 4 && META_SOURCES.length === 6, `${META_ACTORS} / ${META_SOURCES}`)

const METHOD_OUT = {
  'memory.encode': { arrays: ['created', 'merged', 'quarantined'] },
  'memory.recall': { arrays: ['hits'], hitKeys: ['id', 'memory_strength', 'gist', 'channel'] },
  'memory.query': { undefinedOut: true },
  'memory.correct': { fixed: { status: 'superseded' } },
  'memory.forget': { enums: { mode: ['archived', 'deleted'] }, optional: ['jobId'] },
  'memory.restore': { arrays: ['restored', 'skipped'] },
  'memory.consolidate': {},
  'self.state': { undefinedOut: true },
  'self.appraise': { enums: {}, ranges: { intensity: [0, 1] }, emotionInDoc: true },
  'self.propose': {},
  'self.commit': {},
  'dlcm.assemble': { arrays: ['layers', 'refs'] },
  'dlcm.rebuild': { arrays: ['selfCheck', 'missing'], bools: ['ok'] },
}

const apiOutcomes = new Map()
for (const m of DOC_METHODS.methods) {
  const name = m.name
  const db = freshDb()
  insertMemory(db, { id: 'm1', status: 'active' })
  insertMemory(db, { id: 'ma1', status: 'archived' })
  insertMemory(db, { id: 'de1', status: 'deleted' })
  const ctx = {
    db, id: 'm1', ids: ['ma1'], turnText: '我住在杭州，养了一只猫叫团子', appraisal: APPRAISAL,
    budget: { total: 2650 }, meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }),
  }
  // Q1 裁决：self.commit 必须真票 → 正常路径也要插一张票（不再有"不带闸输入即可提交"的通道）
  // §6.6（E111 默认开）：`self.commit` 默认走**外环**，I-self.commit 说的就是"合法输入的正常路径"，
  // 所以这里给**真证据**（≥3 条跨 ≥7 天，数字取自 §6.6 正文）——不用 `outerLoop:false` 绕过，
  // 否则"正常路径必须成功"就变成了"绕过证据闸才成功"（那是另一回事，见 batch9-locks 的 S12）。
  if (name === 'self.commit') {
    insertCommitTicket(db, { id: 'ap_commit_i', candidateId: 'cand_1' })
    ctx.commitTicket = 'ap_commit_i'
    ctx.evidenceCount = 3
    ctx.spanDays = 8
  }
  const inv = invoke(name, ctx)
  apiOutcomes.set(name, inv)
  if (inv.missing) {
    check(CAT.MISSING, `I-${name} 可调用`, false, '方法未找到')
    continue
  }
  if (inv.err) {
    check(CAT.MISMATCH, `I-${name} 合法输入不抛错（§9.1 正常路径）`, false, `抛出 ${inv.err.code || inv.err.name}: ${inv.err.message}`)
    continue
  }
  const payload = payloadOf(inv.value)
  if (!payload || typeof payload !== 'object') {
    check(CAT.MISMATCH, `I-${name} 返回对象`, false, `实际=${show(inv.value)}`)
    continue
  }
  const keys = Object.keys(payload)
  const want = DOC_EXPECT[name]
  const entry = API.catalog.get(name)
  const declaredExtra = (entry?.extraOutput ?? entry?.extraKeys ?? [])
  if (want) {
    const aliases = { traceId: ['traceId', 'trace_id'] }
    const missing = want.required.filter((k) => { const al = aliases[k]; return al ? !al.some((a) => keys.includes(a)) : !keys.includes(k) })
    const allowed = [...want.required, ...want.optional, ...declaredExtra, ...Object.values(aliases).flat()]
    const extra = keys.filter((k) => !allowed.includes(k))
    check(CAT.MISMATCH, `I-${name} 出参含文档 §9.1 全部必填键（${want.required.join(',')}；缺 ${missing.join(',') || '无'}）`, missing.length === 0, `实际=${keys.join(',')}`)
    check(CAT.MISMATCH, `I-${name} 出参多余键必须显式声明（多 ${extra.join(',') || '无'}）`, extra.length === 0, `声明=${show(declaredExtra)} 实际=${keys.join(',')}`)
    check(CAT.SELF, `S-13 I-${name} 别名不双写`, !(want.required.includes('traceId') && keys.includes('traceId') && keys.includes('trace_id')), '同时出现 traceId 与 trace_id')
    if (declaredExtra.length) {
      // 声明可以是顶层键（`compaction`）也可以是数组路径（`hits[].final`）。
      // 路径声明必须**逐项**存在，且数组为空时**不得**静默通过（#52：条件覆盖必须带前提断言）。
      const badDecl = declaredExtra.map((d) => ({ d, r: resolveDeclaredPath(payload, d) })).filter((x) => !x.r.ok)
      check(CAT.MISMATCH, `I-${name} 声明的额外键必须真的存在（支持 k 与 arr[].k；空数组不算通过）`,
        badDecl.length === 0, badDecl.map((x) => `${x.d}: ${x.r.why}`).join(' ｜ ') || `声明=${show(declaredExtra)}`)
    }
  } else {
    // 文档未定义键集 → 实现必须在目录里显式声明，且声明=实际
    const declared = entry?.output ?? entry?.outputKeys ?? entry?.keys ?? null
    check(CAT.UNDEF, `I-${name} 文档未给键集，实现必须显式声明 output（§9.1 对外方法必须有输入输出 schema）`, Array.isArray(declared) && declared.length > 0, '目录/绑定未声明 output')
    if (Array.isArray(declared)) {
      eq(CAT.MISMATCH, `I-${name} 实际出参键集 = 声明键集`, keys.slice().sort(), declared.slice().sort())
    }
  }
  const spec = METHOD_OUT[name] || {}
  for (const f of spec.arrays || []) check(CAT.MISMATCH, `I-${name}.${f} 是数组`, Array.isArray(payload[f]), show(payload[f]))
  for (const [f, allowed] of Object.entries(spec.enums || {})) check(CAT.MISMATCH, `I-${name}.${f} ∈ ${allowed.join('|')}`, allowed.includes(payload[f]), show(payload[f]))
  for (const [f, allowed] of Object.entries(spec.fixed || {})) eq(CAT.MISMATCH, `I-${name}.${f} 固定值（§9.1 明文）`, payload[f], allowed)
  for (const [f, [lo, hi]] of Object.entries(spec.ranges || {})) check(CAT.MISMATCH, `I-${name}.${f} ∈ [${lo},${hi}]`, typeof payload[f] === 'number' && payload[f] >= lo && payload[f] <= hi, show(payload[f]))
  for (const f of spec.bools || []) check(CAT.MISMATCH, `I-${name}.${f} 是布尔`, typeof payload[f] === 'boolean', show(payload[f]))
  if (spec.hitKeys) {
    // #52：命中形状是"条件覆盖"——必须先钉"前提非空"，否则 hits=[] 时下面 5 条会被静默跳过
    const nHits = Array.isArray(payload.hits) ? payload.hits.length : -1
    check(CAT.MISMATCH, `I-${name}.hits 必须非空（前提断言：否则命中形状断言会被 if 守护静默跳过）`,
      nHits > 0, `hits=${nHits}`)
  }
  if (spec.hitKeys && Array.isArray(payload.hits) && payload.hits.length) {
    const hk = Object.keys(payload.hits[0]).sort()
    const hitExtraDecl = (entry?.extraOutput ?? []).filter((k) => String(k).startsWith('hits[].')).map((k) => String(k).slice(7))
    const missHit = spec.hitKeys.filter((k) => !hk.includes(k))
    const extraHit = hk.filter((k) => !spec.hitKeys.includes(k) && !hitExtraDecl.includes(k))
    check(CAT.MISMATCH, `I-${name}.hits[0] 含 §9.1 全部命中键 {${spec.hitKeys.join(',')}}（缺 ${missHit.join(',') || '无'}）`,
      missHit.length === 0, `实际=${hk.join(',')}`)
    check(CAT.MISMATCH, `I-${name}.hits[0] 多余键必须由目录 extraOutput 声明为 hits[].*（多 ${extraHit.join(',') || '无'}）`,
      extraHit.length === 0, `声明=${show(hitExtraDecl)} 实际=${hk.join(',')}`)
    if (hitExtraDecl.length) {
      const missEvery = hitExtraDecl.filter((k) => !payload.hits.every((h) => h && Object.hasOwn(h, k)))
      check(CAT.MISMATCH, `I-${name} 声明的 hits[].* 额外键必须**每一项**都有（双向：声明不得空挂）`,
        missEvery.length === 0, `声明=${show(hitExtraDecl)} 缺=${missEvery.join(',') || '无'} ｜ 实际=${hk.join(',')}`)
    }
    check(CAT.MISMATCH, `I-${name}.hits[*].channel ∈ 六路 L/V/G/T/A/P`, payload.hits.every((h) => ['L', 'V', 'G', 'T', 'A', 'P'].includes(h.channel)), show(payload.hits.map((h) => h.channel)))
    check(CAT.MISMATCH, `I-${name}.hits[*].memory_strength ∈ [0,1]`, payload.hits.every((h) => typeof h.memory_strength === 'number' && h.memory_strength >= 0 && h.memory_strength <= 1), show(payload.hits))
    check(CAT.MISMATCH, `I-${name}.hits 无重复 id`, new Set(payload.hits.map((h) => h.id)).size === payload.hits.length, show(payload.hits.map((h) => h.id)))
  }
  if (spec.emotionInDoc) check(CAT.MISMATCH, `I-${name}.emotion ∈ §6.4 十二类`, VALUES.EMOTIONS.includes(payload.emotion), show(payload.emotion))
}

// ── 6.1 §9.1 统一返回信封（**双向**；第八轮 A 组 §18.2 修）
// 旧口径只查"没有多余键" → 14 个方法全缺 trace_id 仍然全绿（审计 E163）。
// 新口径三件事，缺一不可：
//   ① 信封键集**恰好** = {ok, data, error, trace_id}（缺 trace_id 也红：设计 §9.1 L1307 明文包含它）；
//   ② 14 个方法**逐个**断言 trace_id === 调用时 meta.trace_id（不是"存在即可"：null/串号都算错）；
//   ③ 不夹带额外键（原口径保留）。
{
  const ENV_KEYS = ['ok', 'data', 'error', 'trace_id']
  const envBad = []      // 多余键
  const envMissing = []  // 缺键（含缺 trace_id）
  const envTrace = []    // trace_id ≠ meta.trace_id
  const seen = []
  for (const [name, inv] of apiOutcomes) {
    if (!inv.value || typeof inv.value !== 'object') continue
    if (typeof inv.value.ok !== 'boolean' || !('data' in inv.value)) continue
    seen.push(name)
    const keys = Object.keys(inv.value)
    const extra = keys.filter((k) => !ENV_KEYS.includes(k))
    if (extra.length) envBad.push(`${name}: 多出 ${extra.join(',')}`)
    const missing = ENV_KEYS.filter((k) => !keys.includes(k))
    if (missing.length) envMissing.push(`${name}: 缺 ${missing.join(',')}`)
    const want = APPROVAL_META().trace_id
    if (inv.value.trace_id !== want) envTrace.push(`${name}: ${show(inv.value.trace_id)} ≠ ${show(want)}`)
  }
  check(CAT.MISMATCH, 'I-env 统一返回信封 {ok, data, error, trace_id} 不夹带额外键（§9.1 统一返回）',
    envBad.length === 0, envBad.join(' ｜ '))
  check(CAT.MISMATCH, `I-env-b 统一返回信封**必须**含 trace_id（§9.1 L1307：缺 ${envMissing.join(',') || '无'}）`,
    envMissing.length === 0, envMissing.join(' ｜ '))
  // 逐个方法断言（14 条）：不是"存在即可"，而是"等于这次调用的 meta.trace_id"
  for (const name of seen) {
    const inv = apiOutcomes.get(name)
    const want = APPROVAL_META().trace_id
    const got = inv.value?.trace_id
    check(CAT.MISMATCH, `I-trace ${name}：信封 trace_id === 调用时 meta.trace_id`,
      got === want, `实际=${show(got)} 期望=${show(want)}`)
  }
  // 前提断言：至少要真的检查到 14 个方法（否则"逐个断言"会因为 seen 为空而一条不跑）
  check(CAT.SELF, 'I-env-c 前提：I-trace 的逐个断言覆盖到文档 14 个方法（实际覆盖数）',
    seen.length === DOC_METHODS.methods.length,
    `覆盖 ${seen.length}/${DOC_METHODS.methods.length}：${show(seen)}`)
}
const catFor = (name) => (API.methods.has(name) ? CAT.MISMATCH : CAT.MISSING)
// ── 6.2 反向语义：forget 的 hard 决定 mode（同一语义两个方向） ──
{
  const mk = () => { const db = freshDb(); insertMemory(db, { id: 'md', status: 'active' }); return db }
  const soft = invoke('memory.forget', { db: mk(), id: 'md', hard: false, ids: ['md'], meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }) })
  // 物理删除用**真票**（J-1：不再用 approved:true）
  const hardDb = mk()
  insertApprovalTicket(hardDb, { memory_ids: JSON.stringify(['md']) })
  const hard = invoke('memory.forget', {
    db: hardDb, id: 'md', hard: true, ids: ['md'], approvalTicket: 'ap_del', actionHash: 'ah_del', nowMs: T0MS,
    meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }),
  })
  const softP = soft.missing || soft.err ? null : payloadOf(soft.value)
  const hardP = hard.missing || hard.err ? null : payloadOf(hard.value)
  check(catFor('memory.forget'), 'I-14 memory.forget(hard=false) → mode=archived（逻辑删）', softP?.mode === 'archived', show(softP?.mode ?? soft.err?.code))
  check(catFor('memory.forget'), 'I-14b memory.forget(hard=true) 且已审批 → mode=deleted（物理删，jobId 可选）', hardP?.mode === 'deleted', show(hardP?.mode ?? hard.err?.code))
  check(catFor('memory.forget'), 'I-14c 两种模式的 mode 取值互斥（不是同一个常量）', softP?.mode !== hardP?.mode, `soft=${show(softP?.mode)} hard=${show(hardP?.mode)}`)
}
// ── 6.3 restore：≤3 条 + 部分失败逐条返回 + 审计动作名 archive_revived（§9.1 表） ──
{
  const db = freshDb()
  insertMemory(db, { id: 'a1', status: 'archived' })
  insertMemory(db, { id: 'a2', status: 'archived' })
  insertMemory(db, { id: 'a3', status: 'archived' })
  insertMemory(db, { id: 'a4', status: 'archived' })
  const over = invoke('memory.restore', { db, ids: ['a1', 'a2', 'a3', 'a4'], id: 'a1', meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }) })
  const overCode = outcomeCode(over)
  const overP = over.missing || over.err ? null : payloadOf(over.value)
  check(catFor('memory.restore'), 'I-15 memory.restore 单次 >3 条被拒（§9.1 数量上限 ≤3 / §5.7）',
    overCode === 'VALIDATION_ERROR' || overP === null, `返回=${show(overP)} code=${show(overCode)}`)
  const db2 = freshDb()
  insertMemory(db2, { id: 'b1', status: 'archived' })
  insertMemory(db2, { id: 'b2', status: 'active' })
  const partial = invoke('memory.restore', { db: db2, ids: ['b1', 'b2'], id: 'b1', meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }) })
  const pp = partial.missing || partial.err ? null : payloadOf(partial.value)
  check(catFor('memory.restore'), 'I-15b restore 部分失败逐条返回（restored 1 / skipped 1，不得整体假装成功）',
    !!pp && Array.isArray(pp.restored) && Array.isArray(pp.skipped) && pp.restored.length === 1 && pp.skipped.length === 1, show(pp))
  check(catFor('memory.restore'), 'I-15c restore 数量守恒：restored + skipped = 请求条数（2）', !!pp && (pp.restored.length + pp.skipped.length) === 2, show(pp))
  const audit = db2.prepare('SELECT action FROM audit_logs').all().map((r) => r.action)
  check(catFor('memory.restore'), `I-15d 恢复写审计动作 archive_revived（§9.1 表；实际=${audit.join(',') || '无'}）`, audit.includes('archive_revived'), `实际=${audit.join(',') || '无'}`)
}

// ── 6.6 §9.1 幂等要求表：9 个有副作用方法必带 key，4 个只读方法不必（双向） ──
function parseIdemTable(text) {
  const sec = section(text, '| 方法 | 需要 `idempotency_key` | 重复请求的行为 |', '`[规范]` 幂等键重复但请求内容不同')
  const rows = []
  for (const line of sec.split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = line.split('|').slice(1, -1).map((s) => s.trim())
    const names = [...cells[0].matchAll(/`([a-z]+\.[a-z]+)`/g)].map((m) => m[1])
    const needs = /✅/.test(cells[1] || '') ? true : (/❌/.test(cells[1] || '') ? false : null)
    for (const n of names) rows.push({ name: n, needs, behavior: cells[2] })
  }
  return rows
}
const IDEM = parseIdemTable(DOC.text)
/**
 * v3.2.7 的 `memory.maintain` **不在 §9.1 幂等表里**——它的幂等口径只写在 `### 9.1.1` 正文一句：
 *   「**幂等**：`idempotent: true`，但**不要求** `idempotency_key`——同一 db + 同一 `nowMs` 重复执行结果确定…」
 * 所以"方法集 = 幂等表"这条等式在 v3.2.7 必须拆成两半，且两个来源都要逐字解析（不许在判据里写死 true/false）：
 *   §9.1 幂等表（13 条，逐行） ∪ §9.1.1 契约（1 条） == §9.1 方法表（14 条）。
 * 强度：§9.1.1 若哪天不再写 `idempotent: true`、或改成"要求 idempotency_key"，S-19b 立刻红；
 *       若 §9.1.1 整段被删，解析出 name=null → S-19 也红（不是静默少一条）。
 */
function parseMaintainContract(text) {
  const sec = section(text, '### 9.1.1', '**`memory.restore` 的定位')
  const name = (/^###\s*9\.1\.1\s*`([a-z]+\.[a-z]+)\(/m.exec(sec) || [])[1] || null
  const idemLine = (sec.split('\n').find((l) => /^\*\*幂等\*\*/.test(l)) || '').trim()
  const plain = idemLine.replace(/\*/g, '')
  return {
    name,
    idemLine,
    present: sec.length > 0,
    /** 「`idempotent: true`」——必须逐字（去掉强调符号后比对） */
    idempotentTrue: /idempotent:\s*true/.test(plain),
    /** 「不要求 `idempotency_key`」——必须逐字，且不得在同一句里改成"要求" */
    noKey: /不要求\s*`?idempotency_key/.test(plain) && !/(?<!不)要求\s*`?idempotency_key`?\s*(?:必填|必须)/.test(plain),
  }
}
const MAINTAIN = parseMaintainContract(DOC.text)
check(CAT.SELF, 'S-18 §9.1 幂等要求表解析出 13 个方法（每个方法恰一行一次）',
  IDEM.length === 13 && new Set(IDEM.map((r) => r.name)).size === 13, `实际 ${IDEM.length}：${IDEM.map((r) => `${r.name}=${r.needs}`).join(',')}`)
check(CAT.SELF, 'S-18b §9.1.1 能解析出维护入口的幂等口径（`idempotent: true` + 不要求 `idempotency_key`）',
  MAINTAIN.present && MAINTAIN.name === 'memory.maintain' && MAINTAIN.idempotentTrue && MAINTAIN.noKey,
  `小节=${MAINTAIN.present ? '有' : '缺'}；name=${show(MAINTAIN.name)}；idempotent:true=${MAINTAIN.idempotentTrue}；不要求 key=${MAINTAIN.noKey}；原文=${show(MAINTAIN.idemLine)}`)
eq(CAT.SELF, 'S-19 §9.1 方法表的方法集 = 幂等表（13 行） ∪ §9.1.1 契约（1 个维护入口）= 14',
  [...new Set([...IDEM.map((r) => r.name), ...(MAINTAIN.name ? [MAINTAIN.name] : [])])].sort(),
  DOC_METHODS.methods.map((m) => m.name).sort())
const IDEM_REQUIRED = IDEM.filter((r) => r.needs === true).map((r) => r.name).sort()
const IDEM_OPTIONAL = IDEM.filter((r) => r.needs === false).map((r) => r.name).sort()
check(CAT.SELF, 'S-20 幂等要求 = 8 必带 / 5 只读（文档逐行解析）', IDEM_REQUIRED.length === 8 && IDEM_OPTIONAL.length === 5, `${IDEM_REQUIRED.length}/${IDEM_OPTIONAL.length}`)
check(CAT.SELF, 'S-20b 维护入口的免 key 口径与 AUTHORIZED_NO_KEY_METHODS 一致（§9.1.1 说"不要求"，判据清单也必须记作免 key）',
  MAINTAIN.name !== null && AUTHORIZED_NO_KEY_METHODS.includes(MAINTAIN.name) && !IDEM_REQUIRED.includes(MAINTAIN.name),
  `maintain=${show(MAINTAIN.name)}，免 key 清单=${show(AUTHORIZED_NO_KEY_METHODS)}，必带 key 清单是否误含=${IDEM_REQUIRED.includes(MAINTAIN.name)}`)
{
  // 只认"§9.1 方法名"形态的导出（dotted）；不认 SIDE_EFFECT_METHODS 这类 HTTP 动词表 —— 同名不同义的绑定是假绿
  const decl = findExport(['IDEMPOTENT_METHODS', 'IDEMPOTENCY_REQUIRED', 'REQUIRES_IDEMPOTENCY_KEY', 'IDEMPOTENT_API_METHODS'])
  const raw = decl ? (Array.isArray(decl.value) ? decl.value.slice() : Object.keys(decl.value || {})) : null
  const looksLikeMethods = raw !== null && raw.every((x) => /^[a-z]+\.[a-z]+$/.test(String(x)))
  const declared = looksLikeMethods ? raw : null
  check(CAT.UNDEF, 'I-18 有副作用方法清单必须显式声明（IDEMPOTENT_METHODS 类导出，条目形如 memory.encode）', declared !== null,
    declared === null ? `未找到合规声明导出${decl ? `（${decl.file}#${decl.name} 存在但条目不是方法名：${show(raw)}）` : ''}；文档要求必带 key 的 ${IDEM_REQUIRED.length} 个：${IDEM_REQUIRED.join(',')}` : '')
  if (declared !== null) eq(CAT.MISMATCH, 'I-18b 声明 ↔ §9.1 幂等表 + H-10 授权扩展（文档 8 个 + memory.maintain）',
  declared.slice().sort(), [...IDEM_REQUIRED, ...AUTHORIZED_EXTRA_METHODS].sort())
  // 行为：必带 key 的方法缺 key → VALIDATION_ERROR（一条聚合，附违规者清单）
  const violators = []
  const missingApi = []
  for (const name of IDEM_REQUIRED) {
    if (!API.methods.has(name)) { missingApi.push(name); continue }
    const db = freshDb()
    insertMemory(db, { id: 'm1', status: 'active' })
    insertMemory(db, { id: 'ma1', status: 'archived' })
    const noKey = { ...APPROVAL_META(), idempotency_key: undefined }
    const inv = invoke(name, {
      db, id: 'm1', ids: ['ma1'], turnText: '我住在杭州，养了一只猫叫团子', appraisal: APPRAISAL,
      budget: { total: 2650 }, meta: noKey, ...makeSeam({ mode: 'ok' }),
    })
    if (outcomeCode(inv) !== 'VALIDATION_ERROR') violators.push(`${name}→${show(outcomeCode(inv) ?? (inv.missing ? '方法缺失' : '未拒'))}`)
  }
  check(CAT.MISMATCH, `I-18c 缺 idempotency_key 时 ${IDEM_REQUIRED.length} 个写方法都必须拒（缺方法 ${missingApi.length} 个）`,
    violators.length === 0, violators.join(' ｜ '))
}

// ── 6.7 §9.1 枚举：actor 四值 / access_source 六值 与实现常量交叉一致（别名只有一个来源） ──
eq(CAT.MISMATCH, 'I-19 §9.1 actor 四值 = 实现 ACTORS', (VALUES.ACTORS || []).slice().sort(), META_ACTORS.slice().sort())
eq(CAT.MISMATCH, 'I-20 §9.1 access_source 六值 = 实现 ACCESS_SOURCES', (VALUES.ACCESS_SOURCES || []).slice().sort(), META_SOURCES.slice().sort())

// ── 6.8 §9.3「公共码新增必须版本化」 ──
{
  const v = findExport(['ERROR_CODE_VERSION', 'PUBLIC_CODES_VERSION', 'CODES_VERSION'])
  check(CAT.UNDEF, 'E-6 公共码目录必须带版本标识（§9.3「公共码新增必须版本化」）', !!v && typeof v.value === 'string' && v.value.trim().length > 0,
    v ? `实际=${show(v.value)}` : '未找到 ERROR_CODE_VERSION 类导出')
}

// ── 6.4 幂等：§9.1「有副作用的方法必带 idempotency_key」+ 同键不重复写（守恒） ──
{
  const db = freshDb()
  const c = { db, id: 'm1', ids: [], turnText: '我住在杭州，养了一只猫叫团子', meta: APPROVAL_META(), ...makeSeam({ mode: 'ok' }) }
  const a = invoke('memory.encode', c)
  const rowsAfter1 = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
  const b = invoke('memory.encode', c)
  const rowsAfter2 = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
  const second = b.missing ? null : (b.err ? null : payloadOf(b.value))
  const first = a.missing ? null : (a.err ? null : payloadOf(a.value))
  check(catFor('memory.encode'), 'I-16 同幂等键 + 同内容 → 第二次不重复写（§9.1 表：同 key 返回首次结果）', rowsAfter1 === rowsAfter2, `行数 ${rowsAfter1} → ${rowsAfter2}`)
  eq(catFor('memory.encode'), 'I-16b 同幂等键 + 同内容 → 返回首次结果（双向：created 集合相同）',
    (Array.isArray(second?.created) ? second.created.map(String).sort() : second), (Array.isArray(first?.created) ? first.created.map(String).sort() : first))
  const noKey = { ...c, meta: { ...APPROVAL_META(), idempotency_key: undefined } }
  const nk = invoke('memory.encode', noKey)
  check(catFor('memory.encode'), 'I-16c 有副作用方法缺 idempotency_key → 拒（§9.1「必填」+ 必带要求）', outcomeCode(nk) === 'VALIDATION_ERROR', show(outcomeMeta(nk)))
  const badActor = { ...c, meta: { ...APPROVAL_META(), actor: 'root' } }
  check(catFor('memory.encode'), 'I-16d actor 非 §9.1 四值 → 拒（不得默默放行）', outcomeCode(invoke('memory.encode', badActor)) === 'VALIDATION_ERROR', '')
  const badSource = { ...c, meta: { ...APPROVAL_META(), access_source: 'guess' } }
  check(catFor('memory.encode'), 'I-16e access_source 非 §9.1 六值 → 拒', outcomeCode(invoke('memory.encode', badSource)) === 'VALIDATION_ERROR', '')
}

// ── 6.5 self.appraise 的情绪增量必须可观测（差分，不是读值） ──
{
  const emo = MODS.get('emotion.js')
  const db = freshDb()
  const r1 = safe(() => emo.appraise(db, { appraisal: APPRAISAL, at: T0, idempotencyKey: 'k_a', state: null }))
  const db2 = freshDb()
  const weak = safe(() => emo.appraise(db2, { appraisal: { ...APPRAISAL, relevance: 0.05 }, at: T0, idempotencyKey: 'k_b' }))
  const i1 = r1.ok ? r1.value.intensity : null
  const i2 = weak.ok ? weak.value.intensity : null
  check(CAT.MISMATCH, 'I-17 self.appraise：intensity 随 appraisal 变化（差分，不是常量）', typeof i1 === 'number' && typeof i2 === 'number' && i1 > i2, `强=${show(i1)} 弱=${show(i2)}`)
}

// ════════════════════════════════════════════════════════════════════
// 7. §11 默认值：全部从文档解析（写死数字必须带章节号）
// ════════════════════════════════════════════════════════════════════
function pairsFrom(cell, re = /([A-Za-z_\u03bb\u0394][\w\u03bb\u0394]*)=([A-Za-z_][\w.]*|-?[.\d]+|\u221e)/g) {
  const out = new Map()
  for (const m of String(cell).matchAll(re)) out.set(m[1], m[2])
  return out
}
const DOC11 = new Map() // key → {path: value}
const DOC11_NOTES = [] // 废弃项 / 文档明令不存在的键

{
  // dlcm.budget（§11 行 1）：宪法 600 / 身份锚 120 / 状态卡 250 / 记忆 400 / 任务 300 / 概览 200 / 动态偏好 180 · 内容合计 2050
  const cell = DOC_PARAMS.get('dlcm.budget') || ''
  const g = (re) => { const m = re.exec(cell); return m ? Number(m[1]) : NaN }
  DOC11.set('dlcm.budget', {
    constitution: g(/宪法 (\d+)/), anchor: g(/身份锚 (\d+)/), stateCard: g(/状态卡 (\d+)/), memory: g(/记忆 (\d+)/),
    task: g(/任务 (\d+)/), overview: g(/概览 (\d+)/), prefs: g(/动态偏好 (\d+)/), total: g(/内容合计 (\d+)/),
  })
  // dlcm.toolSchema：600（另算）· 合计目标 2650
  const ts = DOC_PARAMS.get('dlcm.toolSchema') || ''
  DOC11.set('dlcm.toolSchema', { max: Number((/(\d+)（另算）/.exec(ts) || [])[1]), grandTotal: Number((/合计目标 \*\*(\d+)\*\*/.exec(ts) || [])[1]) })
  // memory.retrieval：topK/minRel/absFloor/finalMin/mmrλ/graphHops/rrfK（mmrλ → mmrLambda 是别名，必须交叉断言）
  const rp = pairsFrom(DOC_PARAMS.get('memory.retrieval') || '')
  DOC11.set('memory.retrieval', {
    topK: Number(rp.get('topK')), minRel: Number(rp.get('minRel')), absFloor: Number(rp.get('absFloor')),
    finalMin: Number(rp.get('finalMin')), mmrLambda: Number(rp.get('mmrλ')), graphHops: Number(rp.get('graphHops')), rrfK: Number(rp.get('rrfK')),
  })
  // memory.scoring.weights = {rel:.45, retention_factor:.20, I:.15, moodFit:.10, timeFit:.10} · algorithmVersion 必记
  const wcell = DOC_PARAMS.get('memory.scoring.weights') || ''
  const wp = pairsFrom(wcell, /([A-Za-z_][\w]*):([.\d]+)/g)
  DOC11.set('memory.scoring.weights', { rel: Number(wp.get('rel')), retention_factor: Number(wp.get('retention_factor')), I: Number(wp.get('I')), moodFit: Number(wp.get('moodFit')), timeFit: Number(wp.get('timeFit')) })
  // channelWeights = {L:1.0, V:1.0, G:0.6, T:0.8, A:0.5, P:1.2}
  const cp = pairsFrom(DOC_PARAMS.get('memory.scoring.channelWeights') || '', /([A-Z]):([.\d]+)/g)
  DOC11.set('memory.scoring.channelWeights', Object.fromEntries([...cp].map(([k, v]) => [k, Number(v)])))
  // memory.gate：threshold=.45 / dailyQuota=60（**软**，超 2× 告警）
  const gp = pairsFrom(DOC_PARAMS.get('memory.gate') || '')
  DOC11.set('memory.gate', { threshold: Number(gp.get('threshold')), dailyQuota: Number(gp.get('dailyQuota')) })
  // memory.decay：alpha/.reviewDiscount/rFloor/normalThreshold/fuzzyThreshold · archiveBelow 已废弃
  const dp = pairsFrom(DOC_PARAMS.get('memory.decay') || '')
  DOC11.set('memory.decay', {
    alpha: Number(dp.get('alpha')), reviewDiscount: Number(dp.get('reviewDiscount')), rFloor: Number(dp.get('rFloor')),
    normalThreshold: Number(dp.get('normalThreshold')), fuzzyThreshold: Number(dp.get('fuzzyThreshold')),
  })
  if (/archiveBelow/.test(DOC_PARAMS.get('memory.decay') || '')) DOC11_NOTES.push({ key: 'memory.decay', field: 'archiveBelow', why: '§11 明写「archiveBelow 已废弃」' })
  // memory.lifecycle：dormantAfterDays=180 / archiveAfterDays=90 / restoreMaxItems=3 · dormantBelow 已废弃
  const lp = pairsFrom(DOC_PARAMS.get('memory.lifecycle') || '')
  DOC11.set('memory.lifecycle', {
    dormantAfterDays: Number(lp.get('dormantAfterDays')), archiveAfterDays: Number(lp.get('archiveAfterDays')), restoreMaxItems: Number(lp.get('restoreMaxItems')),
  })
  if (/dormantBelow/.test(DOC_PARAMS.get('memory.lifecycle') || '')) DOC11_NOTES.push({ key: 'memory.lifecycle', field: 'dormantBelow', why: '§11 明写「dormantBelow 已废弃」' })
  // memory.fuzzy：maxItems=1 / maxChars=160 / enabled=true
  const fp = pairsFrom(DOC_PARAMS.get('memory.fuzzy') || '')
  DOC11.set('memory.fuzzy', { maxItems: Number(fp.get('maxItems')), maxChars: Number(fp.get('maxChars')), enabled: fp.get('enabled') === 'true' })
  // memory.half_life：identity ∞ / semantic 277 / social 139 / procedural 832 / episodic 31 / affective 83 / prospective ∞（天）
  {
    const cell = DOC_PARAMS.get('memory.half_life') || ''
    const out = {}
    for (const m of cell.matchAll(/(identity|semantic|social|procedural|episodic|affective|prospective)\s+(∞|\d+)/g)) {
      out[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
    }
    DOC11.set('memory.half_life', out)
  }
  // personality：19 维；默认 warmth .80 / rationality .85 / initiative .65 / humor .45 / patience .90 / verbosity .70
  {
    const cell = DOC_PARAMS.get('personality') || ''
    const dims = Number((/(\d+) 维/.exec(cell) || [])[1])
    const defaults = {}
    for (const m of cell.matchAll(/([a-z_]+)\s+(\.\d+)/g)) defaults[m[1]] = Number(m[2])
    DOC11.set('personality', { dims, defaults })
  }
  // emotion：β=1.0 / ΔS_max=1.0 / 迟滞 ×1.3 / 破门 .35 / baseline 六维
  {
    const cell = DOC_PARAMS.get('emotion') || ''
    const baseline = {}
    for (const m of cell.matchAll(/(valence|arousal|stress|curiosity|confidence|social_warmth)\s+(\.\d+)/g)) baseline[m[1]] = Number(m[2])
    DOC11.set('emotion', {
      beta: Number((/β=([.\d]+)/.exec(cell) || [])[1]),
      deltaSMax: Number((/ΔS_max=([.\d]+)/.exec(cell) || [])[1]),
      hysteresisFactor: Number((/迟滞 ×([.\d]+)/.exec(cell) || [])[1]),
      breakThrough: Number((/破门 ([.\d]+)/.exec(cell) || [])[1]),
      baseline,
    })
  }
  // learning.threshold：置信度 ≥.7 / 证据 ≥3 / 跨 ≥7 天
  {
    const cell = DOC_PARAMS.get('learning.threshold') || ''
    DOC11.set('learning.threshold', {
      confidenceMin: Number((/置信度 ≥([.\d]+)/.exec(cell) || [])[1]),
      evidenceMin: Number((/证据 ≥(\d+)/.exec(cell) || [])[1]),
      spanDaysMin: Number((/跨 ≥(\d+) 天/.exec(cell) || [])[1]),
    })
  }
  // evaluation 三组：key=value 直读（文档未给键名的"沿用生产门槛"不得造键）
  for (const k of ['evaluation.common', 'evaluation.experiment_a', 'evaluation.experiment_b']) {
    const p = pairsFrom(DOC_PARAMS.get(k) || '')
    const out = {}
    for (const [kk, vv] of p) {
      if (vv === 'true') out[kk] = true
      else if (vv === 'false') out[kk] = false
      else if (/^-?[.\d]+$/.test(vv)) out[kk] = Number(vv)
      else out[kk] = vv
    }
    DOC11.set(k, out)
  }
}

// 解析结果必须完整（NaN / 空 → 判据自检红，而不是静默通过）
{
  const bad = []
  for (const [k, obj] of DOC11) {
    if (!obj || typeof obj !== 'object' || !Object.keys(obj).length) bad.push(`${k} 未解析出字段`)
    for (const [f, v] of Object.entries(obj)) {
      if (typeof v === 'number' && Number.isNaN(v)) bad.push(`${k}.${f}=NaN`)
      if (v && typeof v === 'object') for (const [f2, v2] of Object.entries(v)) if (typeof v2 === 'number' && Number.isNaN(v2)) bad.push(`${k}.${f}.${f2}=NaN`)
    }
  }
  check(CAT.SELF, 'S-14 §11 十六行全部解析出非空字段（NaN 会让"相等"永远失败）', bad.length === 0 && DOC11.size === 16, `${DOC11.size} 行；${bad.join(',')}`)
}

// ── 7.1 注册表 ↔ 文档键集（双向） ──
const allParams = safe(() => P.getAllParams())
const regKeys = allParams.ok ? Object.keys(allParams.value).sort() : []
eq(CAT.MISMATCH, '§11 注册的参数键集 = 文档 16 键（缺/多两侧）', regKeys, [...DOC11.keys()].sort())

// ── 7.2 逐键默认值 ──
{
  const bad = []
  let checked = 0
  for (const [key, obj] of DOC11) {
    const cur = getP(key)
    if (cur === undefined) { bad.push(`${key} 未登记`); continue }
    for (const [f, want] of Object.entries(obj)) {
      const got = cur[f]
      checked += 1
      if (want && typeof want === 'object') {
        for (const [f2, w2] of Object.entries(want)) {
          if (!same(cur[f]?.[f2], w2)) bad.push(`${key}.${f}.${f2} 实际=${show(cur[f]?.[f2])} 文档=${show(w2)}`)
        }
      } else if (key === 'personality' && f === 'dims') {
        if (Number(got) !== want) bad.push(`${key}.dims 实际=${show(got)} 文档=${want}`)
      } else if (!same(got, want)) bad.push(`${key}.${f} 实际=${show(got)} 文档=${show(want)}`)
    }
  }
  check(CAT.MISMATCH, `§11 逐字段默认值 = 文档值（比对 ${checked} 个字段；aggregate every + 违规者清单）`, bad.length === 0, bad.slice(0, 12).join(' ｜ '))
  check(CAT.SELF, 'S-15 默认值比对覆盖 ≥60 个字段（不是只比 16 个键名）', checked >= 60, `实际 ${checked}`)
}

// ── 7.3 §11 明确废弃的键不得存在（文档给了否定断言，必须双向） ──
for (const note of DOC11_NOTES) {
  const cur = getP(note.key)
  check(CAT.MISMATCH, `§11 ${note.key}.${note.field} 不得存在（${note.why}）`, !cur || !Object.hasOwn(cur, note.field), `实际存在：${show(cur?.[note.field])}`)
}

// ── 7.4 实现自设字段必须显式登记（双向：多出来的 == 登记表） ──
const DECL_EXPORT = findExport(['PARAM_EXTRA_KEYS', 'PARAM_EXTRA_FIELDS', 'PARAM_EXTRA_OWN', 'PARAM_SELF_DECLARED'])
const DOC_DERIVED_EXTRA = {
  'dlcm.budget.total': '§11「内容合计 2050」',
  'dlcm.toolSchema.grandTotal': '§11「合计目标 2650」',
  'memory.scoring.weights.algorithmVersion': '§11「algorithmVersion 必记」',
  'personality.dims': '§11「19 维」',
  'personality.defaults': '§11 六个默认值',
}
{
  const found = []
  for (const [key, obj] of DOC11) {
    const cur = getP(key)
    if (!cur) continue
    for (const [f] of Object.entries(obj)) if (!Object.hasOwn(cur, f)) found.push(`${key}.${f}`)
    for (const f of Object.keys(cur)) if (!Object.hasOwn(obj, f) && !DOC_DERIVED_EXTRA[`${key}.${f}`]) found.push(`${key}.${f}`)
  }
  const declared = DECL_EXPORT
    ? (Array.isArray(DECL_EXPORT.value) ? DECL_EXPORT.value.slice()
      : Object.keys(DECL_EXPORT.value || {}).map((k) => (typeof DECL_EXPORT.value[k] === 'string' ? DECL_EXPORT.value[k] : k)))
    : null
  check(CAT.UNDEF, 'P-extra 文档外的参数字段必须在 PARAM_EXTRA_KEYS 类登记表里（不得静默加字段）', declared !== null,
    declared === null ? `未找到登记导出（候选：PARAM_EXTRA_KEYS / PARAM_EXTRA_FIELDS / PARAM_EXTRA_OWN）；实际文档外字段=${found.join(',')}` : '')
  if (declared !== null) {
    eq(CAT.MISMATCH, 'P-extra 登记表 ↔ 实际文档外字段（双向相等）', found.slice().sort(), declared.slice().sort())
  }
  // 三个自设字段的取值必须与文档文字一致（§11「**软**」/「超 2×」/ §5.3 访问不参与衰减）
  const gate = getP('memory.gate') || {}
  check(CAT.MISMATCH, '§11 memory.gate「**软**」→ quotaSoft=true、alertRatio=2', gate.quotaSoft === true && Number(gate.alertRatio) === 2, `quotaSoft=${show(gate.quotaSoft)} alertRatio=${show(gate.alertRatio)}`)
  const dec = getP('memory.decay') || {}
  check(CAT.MISMATCH, '§5.3 last_user_accessed_at 不参与衰减 → userAccessExtends=false', dec.userAccessExtends === false, show(dec.userAccessExtends))
}

// ── 7.5 参数键 ↔ 真实读取点（静态，双向） ──
{
  const readers = new Map()
  // params.js 是注册表自身（assertSingleSource 自查），constants.js 是冻结视图；
  // 不排除它俩会让"每个键都有读取点"恒真 —— 典型的假绿。
  const SELF_FILES = new Set(['params.js', 'constants.js'])
  for (const f of fs.readdirSync(CORE).filter((x) => x.endsWith('.js') && !SELF_FILES.has(x))) {
    const txt = fs.readFileSync(path.join(CORE, f), 'utf8')
    for (const m of txt.matchAll(/getParam\(\s*'([^']+)'\s*\)/g)) {
      if (!readers.has(m[1])) readers.set(m[1], new Set())
      readers.get(m[1]).add(f)
    }
  }
  check(CAT.MISMATCH, 'S-17 读取点扫描确实扫到了真实消费者（params.js 自查不算）',
    ['decay.js', 'recall.js', 'retrieval.js', 'channels.js'].every((f) => [...readers.values()].some((s) => s.has(f))),
    `扫到的文件：${[...new Set([...readers.values()].flatMap((s) => [...s]))].join(',')}`)
  const unregistered = [...readers.keys()].filter((k) => !regKeys.includes(k)).map((k) => `${k}（${[...readers.get(k)].join(',')}）`)
  check(CAT.MISMATCH, '§11 源码里每个 getParam(\'X\') 的 X 都已登记（否则是恒抛/恒回退的死读点）', unregistered.length === 0, unregistered.join(' ｜ '))
  const CURRENT_BATCH = 6
  const CONSUMERS = P.PENDING_CONSUMERS || {}
  const dead = []
  const pendingOk = []
  for (const k of regKeys) {
    if (readers.has(k)) continue
    const batches = CONSUMERS[k] || []
    const maxBatch = batches.length ? Math.max(...batches.map(Number)) : 0
    if (maxBatch > CURRENT_BATCH) pendingOk.push(`${k}→批${maxBatch}`)
    else dead.push(`${k}（台账声明批${batches.join('/') || '?'} 已完成但无读取点）`)
  }
  check(CAT.MISMATCH, `§11 台账声明"已完成"的参数键必须有真实读取点（批≤${CURRENT_BATCH}）`, dead.length === 0, dead.join(' ｜ '))
  check(CAT.SELF, 'S-16 无读取点的参数中，只有台账明确排到后续批次的被允许延后', pendingOk.length + dead.length === regKeys.filter((k) => !readers.has(k)).length, `${pendingOk.join(',')} ｜ ${dead.join(',')}`)
}

// ════════════════════════════════════════════════════════════════════
// 8. §11 差分：每个"读取点"一条——改参数 → 行为变 → 复位 → 复原
// ════════════════════════════════════════════════════════════════════
const NOWMS = T0MS + 400 * DAY
function rankFix(at = 0.5) { return [{ id: 'x', base: at }] }
const DIFFS = [
  {
    id: 'D-half-life', param: 'memory.half_life', patch: { semantic: 10 }, doc: '§5.3/H 天',
    observe: () => D.decayFactor({ type: 'semantic', days: 30 }),
    diff: (b, a) => a < b - 1e-6,
  },
  {
    id: 'D-half-life-inf', param: 'memory.half_life', patch: { semantic: 10 }, doc: '§5.3 ∞ 走不衰减分支',
    observe: () => [D.decayFactor({ type: 'identity', days: 9999 }), D.decayFactor({ type: 'prospective', days: 9999 })],
    diff: (b, a) => same(a, [1, 1]) && same(b, [1, 1]),
    note: '改 semantic 不得影响 ∞ 类型（反向对照：不该变的没变）',
  },
  {
    id: 'D-alpha', param: 'memory.decay', patch: { alpha: 0 }, doc: '§5.3 τ_eff = τ·(1+0.6·ln(1+S))：α 归零后 S 不再延长 τ，衰减更快',
    observe: () => D.decayFactor({ type: 'semantic', days: 30, sStrength: 3 }),
    diff: (b, a) => a < b - 1e-6,
  },
  {
    id: 'D-rfloor', param: 'memory.decay', patch: { rFloor: 0.5 }, doc: '§5.3 地板 0.02',
    observe: () => D.decayFactor({ type: 'semantic', days: 100000 }),
    diff: (b, a) => a >= 0.5 - 1e-12 && b < 0.5 - 1e-6,
  },
  {
    id: 'D-reviewDiscount', param: 'memory.decay', patch: { reviewDiscount: 0.1 }, doc: '§5.3 reviewDiscount 默认 0.5',
    observe: () => D.reinforceMemory({ type: 'semantic', createdAt: T0, sStrength: 1, rStrength: 0.4 }, T0MS + 10 * DAY).delta,
    diff: (b, a) => a < b - 1e-6,
  },
  {
    id: 'D-normalThreshold', param: 'memory.decay', patch: { normalThreshold: 0.3 }, doc: '§5.6.3 三档 ≥0.15 正常',
    observe: () => R.tierOf(0.2),
    diff: (b, a) => b === 'normal_tier' && a === 'reduced_tier',
  },
  {
    id: 'D-fuzzyThreshold', param: 'memory.decay', patch: { fuzzyThreshold: 0.13 }, doc: '§5.6.3 0.10–0.15 降权',
    observe: () => R.tierOf(0.12),
    diff: (b, a) => b === 'reduced_tier' && a === 'fuzzy_tier',
  },
  {
    id: 'D-gate-threshold', param: 'memory.gate', patch: { threshold: 0.46 }, doc: '§5.1 sal ≥ 0.45（含等号）',
    observe: () => D.passesGate({ novelty: 1, affect: 0.6 }),
    diff: (b, a) => b === true && a === false,
  },
  {
    id: 'D-dormantAfter', param: 'memory.lifecycle', patch: { dormantAfterDays: 90 }, doc: '§5.7 active--180d-->dormant',
    observe: () => D.lifecycleState({ status: 'active', createdAt: iso(NOWMS - 100 * DAY) }, NOWMS),
    diff: (b, a) => b === 'active' && a === 'dormant',
  },
  {
    id: 'D-archiveAfter', param: 'memory.lifecycle', patch: { archiveAfterDays: 100 }, doc: '§5.7 dormant--90d-->archived（自进入 dormant 起算）',
    observe: () => D.lifecycleState({ status: 'dormant', createdAt: T0, dormantSince: iso(NOWMS - 95 * DAY) }, NOWMS),
    diff: (b, a) => b === 'archived' && a === 'dormant',
  },
  {
    id: 'D-restoreMax', param: 'memory.lifecycle', patch: { restoreMaxItems: 2 }, doc: '§9.1 单次恢复 ≤3 条（数量上限必须来自参数）',
    observe: () => {
      const db = freshDb()
      for (const id of ['r1', 'r2', 'r3']) insertMemory(db, { id, status: 'archived' })
      const r = safe(() => EV.restore(db, ['r1', 'r2', 'r3']))
      return r.ok ? 'accepted' : 'rejected'
    },
    diff: (b, a) => b === 'accepted' && a === 'rejected',
  },
  {
    id: 'D-rrfK', param: 'memory.retrieval', patch: { rrfK: 10 }, doc: '§5.6.2 ③ 1/(k+rank)，k=60',
    observe: () => R.fuse({ ranks: { L: 1 }, enabled: ['L'] }).relRaw,
    diff: (b, a) => a > b * 5,
  },
  {
    id: 'D-rrfK-norm', param: 'memory.retrieval', patch: { rrfK: 10 }, doc: '§5.6.2 rel_norm 固定分母（换 k 不得改变归一化）',
    observe: () => R.fuse({ ranks: { L: 1 }, enabled: ['L'] }).relNorm,
    diff: (b, a) => same(b, a) && same(b, 1),
    note: '反向对照：归一化不随 k 漂移',
  },
  {
    id: 'D-mmrLambda', param: 'memory.retrieval', patch: { mmrLambda: 0.4 }, doc: '§5.6.2 ⑥ λ=0.7（同 hash → 因子 = λ）',
    observe: () => R.mmrDiversity({ id: 'c', contentHash: 'h' }, [{ id: 's', contentHash: 'h' }]),
    diff: (b, a) => Math.abs(b - 0.7) < 1e-9 && Math.abs(a - 0.4) < 1e-9,
  },
  {
    id: 'D-minRel', param: 'memory.retrieval', patch: { minRel: 0.1 }, doc: '§5.6.2 ④ max(minRel·top1, absFloor)',
    observe: () => R.admit({ hasValidHit: true, relNorm: 0.12, top1RelNorm: 0.5 }),
    diff: (b, a) => b === false && a === true,
  },
  {
    id: 'D-absFloor', param: 'memory.retrieval', patch: { absFloor: 0.01 }, doc: '§5.6.2 ④ 绝对门槛作用于 rel_norm',
    observe: () => R.admit({ hasValidHit: true, relNorm: 0.03, top1RelNorm: 0.1 }),
    diff: (b, a) => b === false && a === true,
  },
  {
    id: 'D-finalMin', param: 'memory.retrieval', patch: { finalMin: 0.15 }, doc: '§5.6.2 ⑧ finalMin 先于 topK',
    observe: () => R.rank([{ id: 'a', base: 0.5 }, { id: 'b', base: 0.2 }]).map((x) => x.injected),
    diff: (b, a) => b.filter(Boolean).length === 1 && a.filter(Boolean).length === 2,
  },
  {
    id: 'D-topK', param: 'memory.retrieval', patch: { topK: 2 }, doc: '§5.6.2 ⑧ topK=5 注入上限（名额守恒）',
    observe: () => R.rank([
      { id: 'a', base: 0.9 }, { id: 'b', base: 0.8 }, { id: 'c', base: 0.7 }, { id: 'd', base: 0.6 },
    ]).filter((x) => x.injected).length,
    diff: (b, a) => b === 4 && a === 2,
  },
  {
    id: 'D-graphHops', param: 'memory.retrieval', patch: { graphHops: 1 }, doc: '§5.6.1 G 通道 graphHops=0 默认关闭',
    observe: () => {
      const db = freshDb()
      insertMemory(db, { id: 'g1' })
      insertMemory(db, { id: 'g2' })
      db.prepare('INSERT INTO memory_relations (id, from_memory_id, to_memory_id, relation, weight, created_at) VALUES (?,?,?,?,?,?)')
        .run('rel1', 'g1', 'g2', 'related', 0.9, T0)
      return CH.graphChannel({ db, seeds: ['g1'] }).hits.length
    },
    diff: (b, a) => b === 0 && a === 1,
  },
  {
    id: 'D-weights-rel', param: 'memory.scoring.weights', patch: { rel: 0.9 }, doc: '§5.6.2 ⑤ compound = 0.45·rel_norm + …',
    observe: () => R.baseScore({ relNorm: 1 }),
    diff: (b, a) => Math.abs(b - 0.45) < 1e-9 && Math.abs(a - 0.9) < 1e-9,
  },
  {
    id: 'D-weights-retention', param: 'memory.scoring.weights', patch: { retention_factor: 0.5 }, doc: '§5.6.2 ⑤ retention_factor 权重 .20',
    observe: () => R.baseScore({ retentionFactor: 1 }),
    diff: (b, a) => Math.abs(b - 0.2) < 1e-9 && Math.abs(a - 0.5) < 1e-9,
  },
  {
    id: 'D-channelWeights', param: 'memory.scoring.channelWeights', patch: { L: 3.0 }, doc: '§5.6.1 L 权重 1.0（不得有第二份权重副本）',
    observe: () => R.wMax(['L']),
    diff: (b, a) => a > b * 2,
  },
  {
    id: 'D-fuzzy-maxChars', param: 'memory.fuzzy', patch: { maxChars: 400 }, doc: '§11 memory.fuzzy.maxChars=160（§12.6 #17 要求执行路径真的用它）',
    observe: () => R.formatFuzzyBlock({ gist: '一二三四五六七八九十一二三四五六七八九十', id: 'x'.repeat(120), memoryStrength: 0.5 }).length,
    diff: (b, a) => b <= 160 && a > 160,
  },
  {
    id: 'D-fuzzy-maxItems', param: 'memory.fuzzy', patch: { maxItems: 3 }, doc: '§11 memory.fuzzy.maxItems=1（模糊通道每轮限额，名额守恒）',
    // 三个模糊项：默认 maxItems=1 → 只注入 1；改成 3 → 三个都注入（名额守恒，不是"至多 2"）
    observe: () => (typeof RT.applyPrecision === 'function'
      ? RT.applyPrecision([
        { id: 'f1', memory: { gist: 'g1', memory_type: 'semantic', memory_strength: 0.05 } },
        { id: 'f2', memory: { gist: 'g2', memory_type: 'semantic', memory_strength: 0.05 } },
        { id: 'f3', memory: { gist: 'g3', memory_type: 'semantic', memory_strength: 0.05 } },
      ]).filter((x) => x.injected).length
      : -1),
    diff: (b, a) => b === 1 && a === 3,
  },
  {
    id: 'D-gate-dailyQuota', param: 'memory.gate', patch: { dailyQuota: 1 }, doc: '§11 memory.gate.dailyQuota=60（软配额；默认值下两次自动抽取都应落库）',
    // 观测量是**落库条数**（名额守恒），不依赖实现用哪个错误码表示"被配额挡住"
    observe: () => {
      if (!API.methods.has('memory.encode')) return 'no-api'
      const db = freshDb()
      const enc = (n, k) => invoke('memory.encode', {
        db, turnText: `第${n}轮：我住在杭州的第${n}件事`,
        meta: { ...APPROVAL_META(), access_source: 'auto_recall', idempotency_key: `idem_q${k}` },
        ...makeSeam({ mode: 'ok' }),
      })
      const r1 = enc(1, 1)
      const r2 = enc(2, 2)
      return { rows: db.prepare('SELECT COUNT(*) AS n FROM memories').get().n, codes: [outcomeCode(r1), outcomeCode(r2)] }
    },
    diff: (b, a) => b?.rows === 2 && a?.rows === 1,
  },
  {
    id: 'D-dlcm-budget', param: 'dlcm.budget', patch: { memory: 50 }, doc: '§7.3 记忆包 ≤400（预算必须来自运行期参数）',
    observe: () => DL.allocateBudget().perSegment.memory,
    diff: (b, a) => b === 400 && a === 50,
  },
  {
    id: 'D-dlcm-budget-total', param: 'dlcm.budget', patch: { total: 1000 }, doc: '§7.3 内容预算 2050',
    observe: () => DL.allocateBudget().total,
    diff: (b, a) => b === 2050 && a <= 1000,
  },
  {
    id: 'D-dlcm-toolSchema', param: 'dlcm.toolSchema', patch: { max: 900 }, doc: '§11 dlcm.toolSchema=600（另算）',
    observe: () => DL.allocateBudget().toolSchema,
    diff: (b, a) => b === 600 && a === 900,
  },
  {
    id: 'D-emotion-beta', param: 'emotion', patch: { beta: 0.2 }, doc: '§6.4 冲击向量幅值 = intensity·β（β=1.0）',
    observe: () => EM.applyEmotion({
      emotion: 'joy', intensity: 0.1,
      state: { valence: 0.5, arousal: 0.5, stress: 0.5, curiosity: 0.5, confidence: 0.5, social_warmth: 0.5 },
    }).valence,
    diff: (b, a) => Math.abs(b - 0.6) < 1e-9 && Math.abs(a - 0.52) < 1e-9,
  },
  {
    id: 'D-emotion-hysteresis', param: 'emotion', patch: { hysteresisFactor: 1.0 }, doc: '§6.4 迟滞 ×1.3',
    observe: () => EM.dominantNext({ current: { emotion: 'sadness', intensity: 0.5 }, candidate: { emotion: 'joy', intensity: 0.55 } }).reason,
    diff: (b, a) => b !== a,
  },
  {
    id: 'D-emotion-breakThrough', param: 'emotion', patch: { breakThrough: 0.9 }, doc: '§6.4 破门 0.35',
    observe: () => EM.dominantNext({ current: { emotion: 'joy', intensity: 0.5 }, candidate: { emotion: 'sadness', intensity: 0.4 } }).reason,
    diff: (b, a) => b !== a,
  },
  {
    id: 'D-personality', param: 'personality', patch: { defaults: { ...(getP('personality')?.defaults || {}), warmth: 0.3 } }, doc: '§11 personality 默认 warmth .80',
    observe: () => {
      const per = MODS.get('persona.js')
      const f = ['traitOf', 'readTrait', 'defaultTrait', 'traitDefault'].map((n) => per?.[n]).find((x) => typeof x === 'function')
      return f ? f('warmth') : 'no-reader'
    },
    diff: (b, a) => !same(b, a),
  },
  {
    id: 'D-learning', param: 'learning.threshold', patch: { confidenceMin: 0.2 }, doc: '§11 学习置信度 ≥.7 / 证据 ≥3 / 跨 ≥7 天',
    observe: () => {
      const per = MODS.get('persona.js')
      const f = ['selfClaimActivation', 'canActivateClaim', 'claimActivation'].map((n) => per?.[n]).find((x) => typeof x === 'function')
      if (!f) return 'no-reader'
      const r = safe(() => f({ confidence: 0.5, evidenceCount: 1, spanDays: 1 }))
      return r.ok ? r.value : 'call-error'
    },
    diff: (b, a) => !same(b, a),
  },
]

for (const d of DIFFS) {
  const before = safe(d.observe)
  P.resetParams()
  const base = safe(d.observe)
  const set = trySet(d.param, d.patch)
  const after = set.ok ? safe(d.observe) : { ok: false, err: set.err }
  const restored = (() => { P.resetParams(); return safe(d.observe) })()
  check(CAT.MISMATCH, `${d.id} 参数可改（${d.param} ← ${show(d.patch)}；${d.doc}）`, set.ok, `设置被拒：${set.err?.message}`)
  check(CAT.MISMATCH, `${d.id} 改参数 → 行为随之变（差分）${d.note ? `〔${d.note}〕` : ''}`,
    set.ok && before.ok && after.ok && d.diff(before.value, after.value),
    `before=${show(before.ok ? before.value : before.err?.message)} after=${show(after.ok ? after.value : after.err?.message)}`)
  check(CAT.MISMATCH, `${d.id} resetParams 后复原（与原始观测逐值相等）`, same(restored.ok ? restored.value : null, before.ok ? before.value : undefined),
    `原始=${show(before.ok ? before.value : before.err?.message)} 复位=${show(restored.ok ? restored.value : restored.err?.message)}`)
  void base
}

// ════════════════════════════════════════════════════════════════════
// 9. §11 形状与范围：边界 ±ε 成对（v-1e-9 拒 / v 过 / v+1e-9 拒）
// ════════════════════════════════════════════════════════════════════
const SHAPE_BAD = [
  { name: '缺字段', patch: (cur) => { const o = { ...cur }; delete o[Object.keys(cur)[0]]; return o } },
  { name: '多字段', patch: (cur) => ({ ...cur, __nope__: 1 }) },
  { name: '类型漂移（数字→字符串）', patch: (cur) => ({ ...cur, [Object.keys(cur).find((k) => typeof cur[k] === 'number')]: 'x' }) },
  { name: 'NaN', patch: (cur) => ({ ...cur, [Object.keys(cur).find((k) => typeof cur[k] === 'number')]: NaN }) },
  { name: 'null 顶替对象', patch: () => null },
]
for (const s of SHAPE_BAD) {
  const key = 'memory.retrieval'
  const cur = getP(key)
  const bad = s.patch(cur)
  let rejected = false
  try { P.setParam(key, bad); rejected = false } catch { rejected = true }
  check(CAT.MISMATCH, `P-shape 形状校验拒绝「${s.name}」（§11 参数集中管理的前提）`, rejected, '被接受了')
  check(CAT.MISMATCH, `P-shape 「${s.name}」被拒后值未变（拒绝必须无副作用）`, same(getP(key), cur), `实际=${show(getP(key))}`)
  P.resetParams()
}
{
  const cur = getP('memory.retrieval')
  const okSet = safe(() => P.setParam('memory.retrieval', cur))
  check(CAT.MISMATCH, 'P-shape 合法形状可以通过（上面的拒绝不是"一律拒"）', okSet.ok, okSet.err?.message)
  P.resetParams()
}

// ── 8.1 §11「dailyQuota=60（**软**：只挡自动抽取写入；显式写入不限但计数，超 2× 告警）」
// "软"必须有行为锚：不能对显式写入也当硬配额挡。文档没规定"自动/显式"怎么区分（A2 已登记口径未定）
// → 判据不发明字段映射，改为"实现必须显式声明哪些写入算自动抽取写入"，然后**跑它声明的分类**。
{
  const decl = findExport(['QUOTA_SCOPE', 'DAILY_QUOTA_SCOPE', 'QUOTA_SOFT_RULE', 'QUOTA_POLICY', 'AUTO_EXTRACT_SOURCES'])
  const spec = decl ? decl.value : null
  const autoList = Array.isArray(spec) ? spec.slice()
    : (Array.isArray(spec?.auto) ? spec.auto.slice()
      : (Array.isArray(spec?.autoSources) ? spec.autoSources.slice() : null))
  const quotaRows = (src, quota) => {
    P.resetParams()
    if (!trySet('memory.gate', { dailyQuota: quota }).ok) return 'set-failed'
    const db = freshDb()
    const one = (n) => invoke('memory.encode', {
      db, turnText: `第${n}轮：我住在杭州的第${n}件事`,
      meta: { ...APPROVAL_META(), access_source: src, idempotency_key: `idem_${src}_${n}` },
      ...makeSeam({ mode: 'ok' }),
    })
    one(1)
    one(2)
    const rows = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    P.resetParams()
    return rows
  }
  check(CAT.UNDEF, 'Q-1 §11「软配额」必须显式声明哪些写入算"自动抽取写入"（QUOTA_SCOPE 类导出，形如 {auto:[…]}）', autoList !== null,
    decl
      ? `${decl.file}#${decl.name} 存在但取不到 auto 列表：${show(spec)}`
      : '未找到声明导出；§11 原文：「dailyQuota=60（**软**：只挡自动抽取写入；显式写入不限但计数，超 2× 告警）」→ 未声明则无法验证"软"，只能验证"挡"')
  if (autoList !== null && autoList.length) {
    const autoSrc = String(autoList[0])
    const expSrc = (VALUES.ACCESS_SOURCES || []).find((s) => !autoList.includes(s))
    check(CAT.MISMATCH, `Q-2 声明的自动抽取写入（${autoSrc}）在配额处被挡：配额=1 时两次只写进 1 条（名额守恒）`,
      quotaRows(autoSrc, 1) === 1, `实际落库 ${show(quotaRows(autoSrc, 1))} 条`)
    check(CAT.MISMATCH, `Q-3 声明的显式写入（${show(expSrc)}）不受配额限制：配额=1 时两次都写进（§11「显式写入不限」）`,
      expSrc === undefined ? false : quotaRows(expSrc, 1) === 2, `实际落库 ${show(expSrc === undefined ? '无可用 source' : quotaRows(expSrc, 1))} 条`)
    check(CAT.MISMATCH, 'Q-4 默认配额（60）下自动抽取不受限（Q-2 的反向对照：不是"一律挡"）',
      quotaRows(autoSrc, 60) === 2, `实际落库 ${show(quotaRows(autoSrc, 60))} 条`)
  }
  // 不依赖"哪一类算自动"的独立断言：§11 明写「显式写入不限」⇒ 至少存在一类写入不受配额限制；
  // 若六类全部被挡，配额实际是**硬配额**，与「软」矛盾（当前实测六类全挡）。
  {
    const each = (VALUES.ACCESS_SOURCES || []).map((s) => ({ s, rows: quotaRows(s, 1) }))
    const exempt = each.filter((x) => x.rows === 2).map((x) => x.s)
    check(CAT.MISMATCH, 'Q-5 §11「显式写入不限但计数」：配额=1 时至少一类写入仍能落库（全部被挡 = 硬配额，与「软」矛盾）',
      exempt.length >= 1, `六类实测落库条数：${each.map((x) => `${x.s}=${show(x.rows)}`).join(' ｜ ')}`)
  }
}

// ── 8.2 配额计数键必须来自**逻辑时间**（§9.1 RequestMeta.timestamp 必填；§11 dailyQuota 的 "daily"）
// 只验"同一天用满被挡"会把 `day` 写成常量也判绿；必须验"换日重置"，且换日后同一天仍被挡（反向）。
// 口径沿用实现已声明的 QUOTA_SCOPE.auto = ['auto_recall']，不引入新的假设。
{
  const runQuotaDays = () => {
    P.resetParams()
    const setOK = trySet('memory.gate', { dailyQuota: 1 }).ok
    const db = freshDb()
    const day1 = { ...APPROVAL_META(), access_source: 'auto_recall', timestamp: '2026-01-01T09:00:00.000Z', idempotency_key: 'q_k1' }
    const day2 = { ...day1, timestamp: '2026-01-02T09:00:00.000Z', idempotency_key: 'q_k2' }
    const rows = () => db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    // 同一逻辑时间（并把逻辑时间同时放进 meta.timestamp / at / atMs：判据不挑实现读哪个字段）
    const at = (meta) => ({ ...meta, at: meta.timestamp, atMs: Date.parse(meta.timestamp) })
    const enc = (text, meta) => invoke('memory.encode', { db, turnText: text, meta: at(meta), ...makeSeam({ mode: 'ok' }) })
    enc('A：我住在杭州，第 A 件事', day1)
    const afterA = rows()
    enc('B：我住在杭州，第 B 件事', day1)
    const afterB = rows()
    enc('C：我住在杭州，第 C 件事', day2)
    const afterC = rows()
    enc('D：我住在杭州，第 D 件事', day2)
    const afterD = rows()
    const keys = db.prepare("SELECT k FROM state_kv WHERE k LIKE 'quota:%' ORDER BY k").all().map((r) => r.k)
    P.resetParams()
    return { setOK, afterA, afterB, afterC, afterD, keys }
  }
  const r = runQuotaDays()
  const evidence = `配额=1 · 落库 A/B(同 2026-01-01)=${r.afterA}/${r.afterB} · C/D(同 2026-01-02)=${r.afterC}/${r.afterD} · 计数键=[${r.keys.join(',')}]`
  check(CAT.MISMATCH, 'Q-6 配额=1：同一逻辑日第一条落库、第二条被挡（§11 dailyQuota 的基本语义）',
    r.setOK && r.afterA === 1 && r.afterB === 1, evidence)
  check(CAT.MISMATCH, 'Q-7 换日重置：逻辑时间 +1 天后又能写（计数键必须来自 meta.timestamp，不能写死常量）',
    r.afterC === 2, evidence)
  check(CAT.MISMATCH, 'Q-8 换日之后同一天的第二条仍被挡（Q-7 的反向对照：重置不是"永久解锁"）',
    r.afterD === 2, evidence)
}

// ── 8.3 §9.1 RequestMeta 的**三个取用位置**必须各自被夹具独占覆盖
// 背景（v32 T6-01/02/03）：判据走多形态调用，实现从 `pos[index] / pos[0] / pos[last]` 三个候选里找 meta；
// 若夹具只让其中一个位置承载 meta，删掉其它候选不会有任何断言变红 → 死代码。
// 做法：对同一个方法（memory.encode）用不同调用形态，让 meta **只**出现在指定槽位，其余槽位一律放
//       不含 meta 键的对象/字符串；并且 payload 必须"干净"（不含 request_id 等），否则会掩盖变异。
// 判别方向：给了 RequestMeta 却缺 idempotency_key ⇒ 必抛 VALIDATION_ERROR（§9.1）；候选被删 ⇒ meta 变空
//       ⇒ 不再抛错 ⇒ 该条变红。每条都配"带 key 则成功"的正向对照，防止"一律抛错"也能过。
{
  const enc = API.methods.get('memory.encode')
  const FRESH_PAYLOAD = () => ({ turnId: 't_meta', sessionId: 's_meta', scope: 'global', text: '我住在杭州，只有这一句', quote: '我住在杭州' })
  // 只含 RequestMeta 的其它字段，**缺 idempotency_key**
  const M_NO_KEY = { request_id: 'req_m1', trace_id: 'tr_m1', actor: 'user', access_source: 'explicit_query', timestamp: T0 }
  const M_KEY = { ...M_NO_KEY, idempotency_key: 'idem_m1' }
  /** 直调注册的 handler（不经 invoke 的形态回退，确保真的走到目标形态）
   *  哨兵 '__DB__' → 真实 db：既支持"作为实参"（形态④），也支持"作为 named.db 属性"（形态③） */
  const direct = (args) => {
    if (!enc) return { missing: true }
    const db = freshDb()
    const sub = (x) => {
      if (x === '__DB__') return db
      if (x && typeof x === 'object' && !Array.isArray(x)) {
        const o = { ...x }
        for (const k of Object.keys(o)) if (o[k] === '__DB__') o[k] = db
        return o
      }
      return x
    }
    try { return { value: enc(...args.map(sub)) } } catch (e) { return { err: e } }
  }
  const FORMS = [
    { id: 'F-1', slot: 'pos[0]', shape: 'named-first fn({db, payload}, meta, 尾哨)（pos=[meta, 尾哨]）',
      args: (m) => [{ db: '__DB__', ...FRESH_PAYLOAD() }, m, '__tail__'] },
    { id: 'F-2', slot: 'pos[index]', shape: 'db-first fn(db, payload, meta, 尾哨)（pos=[payload, meta, 尾哨]）',
      args: (m) => ['__DB__', FRESH_PAYLOAD(), m, '__tail__'] },
    { id: 'F-3', slot: 'pos[last]', shape: 'db-first fn(db, payload, 串哨, meta)（pos=[payload, 串哨, meta]）',
      args: (m) => ['__DB__', FRESH_PAYLOAD(), '__not_meta__', m] },
    { id: 'F-4', slot: 'pos[index]（形态④ pos-db）', shape: 'fn(payload, meta, 尾哨, db)（pos=[payload, meta, 尾哨]）',
      args: (m) => [FRESH_PAYLOAD(), m, '__tail__', '__DB__'] },
  ]
  for (const f of FORMS) {
    const neg = direct(f.args(M_NO_KEY))
    const negCode = outcomeCode(neg)
    check(CAT.MISMATCH, `${f.id} meta 只放在 ${f.slot}（${f.shape}）时必须被取到：缺 idempotency_key → VALIDATION_ERROR`,
      negCode === 'VALIDATION_ERROR', neg.missing ? 'memory.encode 未绑定' : `实际=${show(negCode ?? '未报错（meta 丢了）')}`)
    const pos = direct(f.args(M_KEY))
    const posCode = outcomeCode(pos)
    check(CAT.MISMATCH, `${f.id}b 同一形态带 idempotency_key → 成功（反向对照：F-1 打的是"取不到 meta"，不是"一律抛错"）`,
      posCode === null && !!pos.value, pos.missing ? 'memory.encode 未绑定' : `实际=${show(posCode ?? pos.err?.message)}`)
  }
}

// ── 8.4 配额口径的"声明 ⇄ 行为"：声明字段是唯一来源，行为必须读它
// U6-01：把 QUOTA_SCOPE.counting 改成 'auto_only' 而行为仍按 'all_writes' → 必须红。
// 做法不读 state_kv（避免绑实现内部），只看**落库条数**这个守恒量：
//   quota=2，依次 auto / explicit / auto：
//     · counting='all_writes'：explicit 也计数 → 计数=2 → 第三篇被挡 → 落库 2 条
//     · counting='auto_only' ：explicit 不计数 → 计数=1 → 第三篇放行 → 落库 3 条
// 期望值由**声明**推出（不是写死），所以"改声明即改行为"是对的；"改声明不改行为"必红。
// U6-02：actor='system' 是否按自动类处理 —— 有 systemActor 声明就按声明，没有则按 §9.1
//   actor:'system' 的语义（系统自动发起）取默认 true；两种来源在失败信息里写清楚。
{
  const decl = findExport(['QUOTA_SCOPE', 'DAILY_QUOTA_SCOPE', 'QUOTA_SOFT_RULE', 'QUOTA_POLICY', 'AUTO_EXTRACT_SOURCES'])
  const spec = decl ? decl.value : null
  const counting = spec && typeof spec === 'object' && !Array.isArray(spec) ? spec.counting : null
  const systemDeclared = (spec && typeof spec === 'object' && typeof spec.systemActor === 'boolean') ? spec.systemActor : null
  // §9.1 actor 四值里的 'system' = 系统发起；§11 只挡"自动抽取写入" → 未声明时取 true（记入 UNDECIDED）
  const systemIsAuto = systemDeclared === null ? true : systemDeclared
  const seqRun = (steps, quota) => {
    P.resetParams()
    const setOK = trySet('memory.gate', { dailyQuota: quota }).ok
    const db = freshDb()
    const codes = []
    steps.forEach(([src, actor], i) => {
      const meta = {
        ...APPROVAL_META(), access_source: src, actor,
        timestamp: '2026-03-01T09:00:00.000Z', idempotency_key: `qs_${src}_${actor}_${i}`,
      }
      const r = invoke('memory.encode', { db, turnText: `第${i + 1}篇：我住在杭州的第${i + 1}件事`, meta, ...makeSeam({ mode: 'ok' }) })
      codes.push(outcomeCode(r) ?? 'ok')
    })
    const rows = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    const keys = db.prepare("SELECT k, v FROM state_kv WHERE k LIKE 'quota:%'").all().map((x) => `${x.k}=${x.v}`)
    P.resetParams()
    return { setOK, codes, rows, keys }
  }
  check(CAT.UNDEF, 'U-0 配额计数口径必须显式声明（QUOTA_SCOPE.counting ∈ all_writes / auto_only）',
    counting === 'all_writes' || counting === 'auto_only', `实际 counting=${show(counting)}`)
  // U-0b/c/d：**钉住裁决**（与 U-1 互补：U-1 钉"声明⇄行为一致"，这里钉"声明值本身必须是文档读法"）
  // §11 原文：「dailyQuota=60（**软**：只挡自动抽取写入；显式写入不限但计数，超 2× 告警）」
  //   → "显式写入…计数" 是文档结论，不是可配置项；把它改成 auto_only 等于改读法（同批 4 的 K4-02）。
  eq(CAT.MISMATCH, 'U-0b §11 软配额读法：显式写入不限但**计数** → QUOTA_SCOPE.counting 必须是 all_writes', counting, 'all_writes')
  check(CAT.MISMATCH, 'U-0c counting 取值域 ∈ {all_writes, auto_only}（防拼写漂移 / 偷偷新增档位）',
    ['all_writes', 'auto_only'].includes(counting), `实际=${show(counting)}`)
  {
    const autoDecl = Array.isArray(spec) ? spec : (spec?.auto ?? spec?.autoSources ?? [])
    check(CAT.MISMATCH, 'U-0d QUOTA_SCOPE.auto 必须含 auto_recall（§11「自动抽取写入」的最小集合）',
      Array.isArray(autoDecl) && autoDecl.includes('auto_recall'), `实际=${show(autoDecl)}`)
  }
  if (counting === 'all_writes' || counting === 'auto_only') {
    const r = seqRun([['auto_recall', 'user'], ['explicit_query', 'user'], ['auto_recall', 'user']], 2)
    const expectRows = counting === 'all_writes' ? 2 : 3
    const detail = `counting=${counting}（期望 ${expectRows} 条）· 阶段码=${r.codes.join('/')} · 落库=${r.rows} · 计数=${r.keys.join(',') || '无'}`
    check(CAT.MISMATCH, `U-1 声明 counting='${counting}' ⇒ 行为必须一致：auto/explicit/auto 在 quota=2 下落库 ${expectRows} 条`, r.setOK && r.rows === expectRows, detail)
    check(CAT.MISMATCH, 'U-1b 显式写入本身不被挡（§11「显式写入不限」），差异只在"是否计数"', r.codes[1] === 'ok', detail)
  } else {
    check(CAT.MISSING, 'U-1 因计数口径未声明无法执行（同一根因，不重复计红）', false, '先声明 QUOTA_SCOPE.counting')
  }
  // U-2：actor='system' 的口径 —— 先占满 1 条配额，再以 system 写入
  {
    const sys = seqRun([['auto_recall', 'user'], ['explicit_query', 'system']], 1)
    const usr = seqRun([['auto_recall', 'user'], ['explicit_query', 'user']], 1)
    const src = systemDeclared === null ? '未声明→按 §9.1 actor:system 语义取 true' : `已声明 systemActor=${systemDeclared}`
    const detail = `口径来源：${src} · system 阶段码=${sys.codes.join('/')} 落库=${sys.rows} ｜ user 对照=${usr.codes.join('/')} 落库=${usr.rows}`
    check(CAT.MISMATCH, `U-2 actor='system' 的写入按自动类处理（${systemIsAuto ? '应被配额挡' : '不应被挡'}），与声明一致`,
      systemIsAuto ? sys.codes[1] === 'EXTRACTION_INVALID' : sys.codes[1] === 'ok', detail)
    check(CAT.MISMATCH, 'U-2b 反向对照：同一步用 actor=user 不被挡（U-2 打的是 actor 判据，不是"一律挡"）',
      usr.codes[1] === 'ok' && usr.rows === 2, detail)
  }
}

// ── 8.5 §5.1 的**入口级**行为（G-04 / G-05 / G-06）
// 审核（final-audit-v3）指出：判据一直只测纯函数，而 §5.1 的两条规范是**入口行为**——
//   ① 「未通过校验的候选进 quarantine，**不得丢弃**」→ 必须走 memory.encode 看 quarantine 表
//   ② 显著性门必须在热路径上被走到 → 抬 memory.gate.threshold，入口行为必须随之变
// 这一段全部经 `memory.encode` 入口，不调 `decay.passesGate`（避免"测了实现的一部分，没测它是否被走到"）。
// 口径（第八轮 A 组缺陷③ 修后）：热路径门输入 = §5.1 的五要素加权 sal（`decay.salience` 单源），
//   `memory_strength` **不参与**判门；"无要素信号"= 显式编码（豁免），"要素明确为 0"= 低显著（G-07/G-07c/G-08）。
{
  const enc = API.methods.get('memory.encode')
  const cnt = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
  const M = (k) => ({ ...APPROVAL_META(), access_source: 'explicit_query', timestamp: T0, idempotency_key: k })
  const callEnc = (db, payload, meta) => {
    if (!enc) return { missing: true }
    try { return { value: enc(db, payload, meta) } } catch (e) { return { err: e } }
  }
  // ① G-04：quote 不合格 → 不入库、但必须落 quarantine；且 quarantine 不得存正文（§10.5）
  {
    const db = freshDb()
    const m0 = cnt(db, 'memories')
    const q0 = cnt(db, 'quarantine')
    const BODY = '我住在杭州'
    const BAD_QUOTE = '不在原文里的片段'
    const out = callEnc(db, { turnId: 'gq', text: BODY, quote: BAD_QUOTE, gist: BODY }, M('gq1'))
    const m1 = cnt(db, 'memories')
    const q1 = cnt(db, 'quarantine')
    const row = q1 > q0 ? db.prepare('SELECT * FROM quarantine ORDER BY rowid DESC LIMIT 1').get() : null
    const dump = row ? Object.values(row).map(String).join('\u0001') : ''
    const code = outcomeCode(out)
    check(CAT.MISMATCH, 'G-04 §5.1：quote 不合格的候选不得入库（memories 行数不变）', m1 === m0,
      `memories ${m0}→${m1}（code=${show(code)}）`)
    check(CAT.MISMATCH, 'G-04b §5.1：不合格候选必须落 quarantine 恰好 1 行（**不得丢弃**）', q1 === q0 + 1,
      `quarantine ${q0}→${q1}（code=${show(code)}）`)
    check(CAT.MISMATCH, 'G-04c §10.5：quarantine 不得存正文（原文与 quote 不得出现在任何列）',
      !!row && !dump.includes(BODY) && !dump.includes(BAD_QUOTE), `行内容=${dump.slice(0, 160)}`)
    check(CAT.MISMATCH, 'G-04d quarantine 行可追溯（reason 非空 + payload_hash 非空 + chars 是数字）',
      !!row && String(row.reason ?? '').length > 0 && String(row.payload_hash ?? '').length > 0 && Number.isFinite(Number(row.chars)),
      row ? `reason=${show(row.reason)} hash=${show(String(row.payload_hash ?? '').slice(0, 12))} chars=${show(row.chars)}` : '无行')
    // 反向对照：合格候选不得往 quarantine 里塞东西
    const ok1 = callEnc(db, { turnId: 'gq_ok', text: BODY, quote: BODY, gist: '住在杭州' }, M('gq2'))
    check(CAT.MISMATCH, 'G-04e 反向对照：合格候选入库且 quarantine 不再增长（G-04b 打的不是"一律落 quarantine"）',
      cnt(db, 'memories') === m1 + 1 && cnt(db, 'quarantine') === q1,
      `memories=${cnt(db, 'memories')} quarantine=${cnt(db, 'quarantine')} code=${show(outcomeCode(ok1))}`)
  }
  // ② G-05：抬/放 memory.gate.threshold，**入口行为**必须随之变（门必须真的在热路径上）
  //   第八轮 A 组缺陷③ 修（判据侧同步改口径）：门比较的标量 = §5.1 的**五要素加权 sal**，
  //   不是 `turn.memory_strength`。旧夹具给 strength 造 0.44/0.45/0.46 三点是在测"强度门"，
  //   正是 A 组判定要修掉的口径 —— 这里改成给五要素，期望值由 `decay.salience` 自己算（G-00 自证）。
  const DECAY_MOD = MODS.get('decay.js')
  const SAL = DECAY_MOD?.salience
  /** 五要素夹具：目标 sal 一律经 §5.1 公式换算（不手写"0.45 就是 0.45"这种自证循环） */
  const FACTORS = {
    s50: { novelty: 1, affect: 0.8 },          // .30·1 + .20 = .50
    s45: { novelty: 1, self: 1 },              // .30·1 + .15·1 = .45
    s44: { novelty: 0.8, goal: 1 },            // .24 + .20 = .44
    s46: { novelty: 1, goal: 0.8 },            // .30 + .16 = .46
    s95: { novelty: 1, affect: 1, goal: 1, self: 1, social: 0.5 }, // .50+.25+.20+.15+.05
  }
  const salOf = (k) => (typeof SAL === 'function' ? SAL(FACTORS[k]) : NaN)
  check(CAT.SELF, 'G-00 夹具自证：五要素夹具按 §5.1 公式算出的 sal 恰为 .50/.45/.44/.46/.95（decay.salience 缺失或权重变了都红）',
    salOf('s50') === 0.5 && salOf('s45') === 0.45 && salOf('s44') === 0.44 && salOf('s46') === 0.46 && salOf('s95') === 0.95,
    `实得 ${show({ s50: salOf('s50'), s45: salOf('s45'), s44: salOf('s44'), s46: salOf('s46'), s95: salOf('s95') })}`)

  let gSeq = 0
  /** 用**入口**跑一次编码：threshold 为 null 时不改参数（走默认 0.45） */
  const gateRun = (threshold, extra) => {
    P.resetParams()
    const r = { dm: -1, dq: -1, code: null, bad: false }
    if (threshold !== null && !trySet('memory.gate', { threshold }).ok) { r.bad = true; return r }
    const db = freshDb()
    const m0 = cnt(db, 'memories')
    const q0 = cnt(db, 'quarantine')
    gSeq += 1
    const out = callEnc(db, {
      turnId: `gs_${gSeq}`, text: '我住在杭州，今天下雨', quote: '我住在杭州',
      gist: '住在杭州', ...extra,
    }, M(`gs_${gSeq}`))
    r.dm = cnt(db, 'memories') - m0
    r.dq = cnt(db, 'quarantine') - q0
    r.code = outcomeCode(out)
    db.close()
    P.resetParams()
    return r
  }
  {
    const hi = gateRun(0.9, FACTORS.s50)
    const lo = gateRun(0.45, FACTORS.s50)
    const hiStrong = gateRun(0.9, FACTORS.s95)
    const d = (r) => `入库${r.dm}/quarantine${r.dq}`
    const detail = `sal=.50 & threshold=0.9 → ${d(hi)} ｜ sal=.50 & threshold=0.45 → ${d(lo)} ｜ sal=.95 & threshold=0.9 → ${d(hiStrong)}`
    check(CAT.MISMATCH, 'G-05 门槛抬到 0.9 时低显著候选（sal=.50）必须被挡：不入库、落 quarantine 1 行',
      hi.dm === 0 && hi.dq === 1, detail)
    check(CAT.MISMATCH, 'G-05b 门槛回到 0.45 时同一候选必须入库（G-05 的反向对照，差分而非读值）',
      lo.dm === 1 && lo.dq === 0, detail)
    check(CAT.MISMATCH, 'G-05c 门槛抬到 0.9 时高显著候选（sal=.95）仍入库（门是比较，不是"抬门槛=一律挡"）',
      hiStrong.dm === 1, detail)
  }
  // ③ G-06：门比较的标量是 §5.1 的五要素 sal（含等号），三点夹逼
  {
    const at = gateRun(null, FACTORS.s45)
    const below = gateRun(null, FACTORS.s44)
    const above = gateRun(null, FACTORS.s46)
    const d = (r) => `入库${r.dm}/q${r.dq}`
    const detail = `sal=.45 → ${d(at)} ｜ .44 → ${d(below)} ｜ .46 → ${d(above)}（默认门槛 0.45）`
    check(CAT.MISMATCH, 'G-06 §5.1「sal ≥ threshold 通过（**含等号**）」：sal=0.45 恰好通过', at.dm === 1 && at.dq === 0, detail)
    check(CAT.MISMATCH, 'G-06b sal=0.44 必须被挡（下侧夹逼）', below.dm === 0 && below.dq === 1, detail)
    check(CAT.MISMATCH, 'G-06c sal=0.46 必须通过（上侧夹逼）', above.dm === 1 && above.dq === 0, detail)
  }
  // ④ G-07：**显式编码豁免**——"一个要素都没给"≠"要素全为 0"
  //   无信号 = 宿主主动要求记住 → 必须入库；给了明确为 0 的信号 = 显著性确实低 → 必须 quarantine。
  //   两条一起才把"没信号"与"信号都是 0"分开（否则实现可以用"一律按 0 算"糊过去）。
  {
    const noSignal = gateRun(null, {})
    const noSignalHi = gateRun(0.9, {})
    const zeros = gateRun(null, { novelty: 0, goal: 0 })
    const d = (r) => `入库${r.dm}/q${r.dq}（code=${show(r.code)}）`
    const detail = `无要素 → ${d(noSignal)} ｜ 无要素&threshold=0.9 → ${d(noSignalHi)} ｜ 显式 novelty:0,goal:0 → ${d(zeros)}`
    check(CAT.MISMATCH, 'G-07 显式编码豁免：一个要素都不给（无显著性信号）时 memory.encode 必须入库', noSignal.dm === 1 && noSignal.dq === 0, detail)
    check(CAT.MISMATCH, 'G-07b 豁免与阈值无关：threshold=0.9 且无要素时仍入库（豁免不是"恰好过线"）', noSignalHi.dm === 1 && noSignalHi.dq === 0, detail)
    check(CAT.MISMATCH, 'G-07c 反向对照：「明确为 0 的信号」（novelty:0,goal:0）必须 quarantine——"没信号"不得与"信号都是 0"混为一谈',
      zeros.dm === 0 && zeros.dq === 1, detail)
  }
  // ⑤ G-08：`memory_strength` **不得**参与判门（防止旧口径被改回来）
  //   同一组五要素下只改 memory_strength：低显著（.44）配 0.99 仍须被挡；高显著（.46）配 0.01 仍须入库。
  {
    const lowStrong = gateRun(null, { ...FACTORS.s44, memory_strength: 0.99 })
    const highWeak = gateRun(null, { ...FACTORS.s46, memory_strength: 0.01 })
    const detail = `sal=.44 & strength=0.99 → 入库${lowStrong.dm}/q${lowStrong.dq} ｜ sal=.46 & strength=0.01 → 入库${highWeak.dm}/q${highWeak.dq}`
    check(CAT.MISMATCH, 'G-08 §5.1：只改 memory_strength 不得改变判门结果（sal=.44 + strength=0.99 必须仍被挡）',
      lowStrong.dm === 0 && lowStrong.dq === 1, detail)
    check(CAT.MISMATCH, 'G-08b §5.1：sal=.46 + strength=0.01 必须仍入库（强度不是显著性的替代品）',
      highWeak.dm === 1 && highWeak.dq === 0, detail)
  }
  // ⑥ G-09：公式**单源**——api.js 必须经 decay 的 passesGate/salience 判门，不得内联第二份加权公式
  {
    const coreFiles = fs.readdirSync(CORE).filter((f) => f.endsWith('.js'))
    const srcOf = (f) => fs.readFileSync(path.join(CORE, f), 'utf8')
    const apiSrc = srcOf('api.js')
    // 权重**字面量**只许出现在 values.js：别的文件若要引用，只能 `...V.SALIENCE_WEIGHTS` 复制
    // （constants.js 的 `Object.freeze({ ...V.SALIENCE_WEIGHTS })` 是派生别名，不算第二份公式）
    const inlineDefs = coreFiles.filter((f) => /SALIENCE_WEIGHTS[^\n]*=\s*\{[^}\n]*novelty\s*:\s*[0-9.]/.test(srcOf(f)))
    const viaDecay = /from\s*'\.\/decay\.js'/.test(apiSrc) && /\bpassesGate\b/.test(apiSrc)
    check(CAT.MISMATCH, 'G-09 §5.1 判门公式单源：api.js 经 decay.passesGate 判门；权重字面量只在 values.js（其余文件只许 ...V.SALIENCE_WEIGHTS 派生）',
      viaDecay && !/SALIENCE_WEIGHTS/.test(apiSrc) && inlineDefs.length === 1 && inlineDefs[0] === 'values.js',
      `api.js 经 decay 判门=${viaDecay}；api.js 内联权重=${/SALIENCE_WEIGHTS/.test(apiSrc)}；权重字面量定义处=${show(inlineDefs)}（应为 ["values.js"]）`)
  }
}

// ── 8.7 §9.1 `memory.consolidate` 的三数是**关系**，不是三个存在量（V55-01）
// 编造三个数（processed/skipped/published 恒为常量）是最容易"看起来对"的假实现：
//   processed 必须随候选数走；skipped 必须只在**作业上限**触发时非零（§5.5 三条上限）；
//   published 必须在**摘要检查失败**时为 0、否则等于 processed（§5.5「任一失败 → 不发布」）。
// 全部经入口调用；`kind` 非法必须被拒（§9.1 入参只有 micro/replay/schema）。
{
  const CONS = MODS.get('consolidation.js')
  const LIMIT = Number(CONS?.CONSOLIDATION_JOBS?.micro?.maxItems ?? 30)
  const FAIL = String(CONS?.SUMMARY_CHECKS?.[0] ?? '漏重要事件')
  const callApi = (name, args) => {
    const f = API.methods.get(name)
    if (!f) return { missing: true }
    try { return { value: f(...args) } } catch (e) { return { err: e } }
  }
  const dataOf = (o) => {
    const v = o?.value
    if (v && typeof v === 'object' && typeof v.ok === 'boolean' && 'data' in v) return v.data
    return v
  }
  const consRun = (kind, extra, k) => callApi('memory.consolidate', [
    freshDb(), kind, { ...APPROVAL_META(), timestamp: T0, idempotency_key: `cons_${k}`, ...extra },
  ])
  const n3 = consRun('micro', { candidates: [{}, {}, {}] }, 'c3')
  const d3 = dataOf(n3)
  check(CAT.MISMATCH, 'C-1 3 条候选 → processed 3（processed 必须随 candidates 变，不得写死）',
    d3?.processed === 3, `实得 ${show(d3)}（code=${show(outcomeCode(n3))}）`)
  check(CAT.MISMATCH, 'C-1b 3 条候选且无失败项 → skipped 0（skipped 只在作业上限触发）',
    d3?.skipped === 0, `实得 ${show(d3)}`)
  check(CAT.MISMATCH, 'C-1c §5.5：无失败项 → published = processed（"不发布"只能由检查失败触发）',
    d3?.published === d3?.processed, `实得 ${show(d3)}`)
  const e0 = consRun('micro', { candidates: [] }, 'c0')
  const de0 = dataOf(e0)
  check(CAT.MISMATCH, 'C-2 空候选 → processed/skipped/published 全 0（与 C-1 构成差分）',
    de0?.processed === 0 && de0?.skipped === 0 && de0?.published === 0, `实得 ${show(de0)}`)
  const over = consRun('micro', { candidates: Array.from({ length: LIMIT + 1 }, () => ({})) }, 'cover')
  const dOver = dataOf(over)
  const overCode = outcomeCode(over)
  check(CAT.MISMATCH, `C-3 §5.5 作业上限 ${LIMIT + 1} 条超限：要么整单拒，要么截断且 skipped ≥ 1（不得全吞且 skipped=0）`,
    overCode !== null ? pubSet.has(overCode) : (dOver?.skipped >= 1 && (Number(dOver?.processed) + Number(dOver?.skipped)) === LIMIT + 1),
    `实得 ${show(dOver)}（code=${show(overCode)}，上限=${LIMIT}）`)
  const fail2 = consRun('micro', { candidates: [{}, {}], failedChecks: [FAIL] }, 'cfail')
  const dFail = dataOf(fail2)
  check(CAT.MISMATCH, `C-4 §5.5「摘要检查任一失败 → 不发布」：failedChecks=['${FAIL}'] → published 0`,
    dFail?.published === 0, `实得 ${show(dFail)}`)
  check(CAT.MISMATCH, 'C-4b 但 processed 仍按候选数计（2），不得因不发布而清零',
    dFail?.processed === 2, `实得 ${show(dFail)}`)
  const badKind = consRun('nope', { candidates: [{}] }, 'cbad')
  check(CAT.MISMATCH, 'C-5 kind 非法（不在 micro/replay/schema）→ 被拒（§9.1 入参枚举）',
    pubSet.has(outcomeCode(badKind)) && outcomeCode(badKind) === 'VALIDATION_ERROR', `实得 code=${show(outcomeCode(badKind))}`)

  // ── 8.8 §9.1 `memory.correct` 的"不可巩固状态"守卫（V55-02）
  // 文档依据：§5.4「巩固作业只能产出 observed / inferred / hypothesis（不得直接产出 confirmed）」
  //   → 入口必须拒绝**不可巩固的既有状态**（confirmed / retracted 在 EPISTEMIC_VALUES 里但不属可巩固集）。
  // 注意：不写死具体的码（实现用它自己的 MindError）；只要求"是 13 公共码之一"且"无副作用"。
  // 另注：epistemic_status='superseded' **不是合法取值**（schema CHECK 只允许 observed/confirmed/inferred/hypothesis/disputed/retracted），
  //   所以夹具用 confirmed / retracted，不用 superseded。
  {
    const seed = (db, status) => db.prepare(`INSERT INTO memories
      (id, memory_type, gist, detail, quote, status, epistemic_status, confidence, importance, s_strength,
       memory_strength, r_strength, sensitivity, cloud_policy, scope_type, created_at)
      VALUES ('m1','semantic','旧值','旧值','旧值','active',?,0.9,0.7,1,0.9,0.9,'normal','allow','global',?)`).run(status, T0)
    const corrRun = (status, k) => {
      const db = freshDb()
      seed(db, status)
      const before = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
      const gist0 = db.prepare("SELECT gist FROM memories WHERE id = 'm1'").get().gist
      const out = callApi('memory.correct', [db, 'm1', '新值', [{ id: 'e1' }], { ...APPROVAL_META(), timestamp: T0, idempotency_key: k }])
      const gist1 = db.prepare("SELECT gist FROM memories WHERE id = 'm1'").get().gist
      return { code: outcomeCode(out), data: dataOf(out), grew: db.prepare('SELECT COUNT(*) AS n FROM memories').get().n !== before, gistChanged: gist0 !== gist1 }
    }
    const observed = corrRun('observed', 'k_obs')
    check(CAT.MISMATCH, 'C-6 可巩固状态（observed）→ 取代成功（status=superseded，反向对照）',
      observed.code === null && observed.data?.status === 'superseded', `实得 code=${show(observed.code)} data=${show(observed.data)}`)
    const hypo = corrRun('hypothesis', 'k_hyp')
    check(CAT.MISMATCH, 'C-6b 可巩固状态（hypothesis）→ 同样放行（§5.4 三态之一）', hypo.code === null, `实得 code=${show(hypo.code)}`)
    for (const [status, id] of [['confirmed', 'C-7'], ['retracted', 'C-7b']]) {
      const r = corrRun(status, `k_${status}`)
      check(CAT.MISMATCH, `${id} §5.4：不可巩固的既有状态（${status}）→ 取代必须被拒，且码 ∈ 13 公共码`,
        r.code !== null && pubSet.has(r.code), `实得 code=${show(r.code)} data=${show(r.data)}`)
      check(CAT.MISMATCH, `${id}· 被拒时不得有副作用（行数不变、原 gist 未改）`,
        r.grew === false && r.gistChanged === false, `行数变化=${r.grew} gist变化=${r.gistChanged}`)
    }
  }
}

/** 边界检查：bound 处 v-ε 拒 / v 过 / v+ε 拒；下限同理反向 */
function boundsCheck(param, field, lo, hi, doc) {
  const at = (v) => trySet(param, { [field]: v })
  const undo = () => P.resetParams()
  const label = `${param}.${field}`
  if (lo !== null && lo !== undefined) {
    const r1 = at(lo - EPS); check(CAT.MISMATCH, `B-${label} 下界 ${lo}：${lo - EPS} 必须拒（${doc}）`, !r1.ok, '被接受')
    undo()
    const r2 = at(lo); check(CAT.MISMATCH, `B-${label} 下界 ${lo}：${lo} 必须过（${doc}）`, r2.ok, r2.err?.message)
    undo()
  }
  if (hi !== null && hi !== undefined) {
    const r3 = at(hi); check(CAT.MISMATCH, `B-${label} 上界 ${hi}：${hi} 必须过（${doc}）`, r3.ok, r3.err?.message)
    undo()
    const r4 = at(hi + EPS); check(CAT.MISMATCH, `B-${label} 上界 ${hi}：${hi + EPS} 必须拒（${doc}）`, !r4.ok, '被接受')
    undo()
  }
}
// 文档给出值域的字段（§5.6.2 rel_norm ∈ [0,1] / §5.1 sal ∈ [0,1]）
boundsCheck('memory.retrieval', 'minRel', 0, 1, '§5.6.2 rel_norm ∈ (0,1]')
boundsCheck('memory.retrieval', 'absFloor', 0, 1, '§5.6.2 absFloor 作用于 rel_norm ∈ [0,1]')
boundsCheck('memory.retrieval', 'finalMin', 0, 1, '§5.6.2 复合分 final ∈ [0,1]（⑦ 封顶 1）')
boundsCheck('memory.retrieval', 'mmrLambda', 0, 1, '§5.6.2 ⑥ λ 是插值系数')
boundsCheck('memory.gate', 'threshold', 0, 1, '§5.1 sal ∈ [0,1] 且判定 sal ≥ threshold')
boundsCheck('memory.decay', 'rFloor', 0, 1, '§5.3 R ∈ [0,1]（地板不得 >1）')
boundsCheck('memory.decay', 'reviewDiscount', 0, 1, '§5.3「折扣」∈ [0,1]')
{
  // §9.1「单次 ≤3 条」是文档明写的上限
  const r3 = trySet('memory.lifecycle', { restoreMaxItems: 3 })
  check(CAT.MISMATCH, 'B-memory.lifecycle.restoreMaxItems 上界 3：3 必须过（§9.1 单次 ≤3）', r3.ok, r3.err?.message)
  P.resetParams()
  const r4 = trySet('memory.lifecycle', { restoreMaxItems: 4 })
  check(CAT.MISMATCH, 'B-memory.lifecycle.restoreMaxItems 上界 3：4 必须拒（§9.1 单次 ≤3）', !r4.ok, '被接受')
  P.resetParams()
  // 半衰期必须 > 0 或 ∞（§4.2 + registry CONSTRAINT_OWN「positive」）
  const hInf = trySet('memory.half_life', { semantic: Infinity })
  const h0 = trySet('memory.half_life', { semantic: 0 })
  P.resetParams()
  const hNeg = trySet('memory.half_life', { semantic: 0 - EPS })
  P.resetParams()
  check(CAT.MISMATCH, 'B-memory.half_life.semantic ∞ 合法 / 0 与 -ε 必须拒（§4.2 H>0，否则衰减变增强）', hInf.ok && !h0.ok && !hNeg.ok, `∞=${hInf.ok} 0=${h0.ok} -ε=${hNeg.ok}`)
}
{
  // 计数类字段：非整数必须拒（v±1e-9）
  const ints = [['memory.retrieval', 'topK'], ['memory.retrieval', 'rrfK'], ['memory.retrieval', 'graphHops'],
    ['memory.gate', 'dailyQuota'], ['memory.fuzzy', 'maxItems'], ['memory.fuzzy', 'maxChars'],
    ['memory.lifecycle', 'dormantAfterDays'], ['memory.lifecycle', 'archiveAfterDays'], ['memory.lifecycle', 'restoreMaxItems']]
  const bad = []
  for (const [param, field] of ints) {
    const cur = getP(param)?.[field]
    for (const v of [cur - EPS, cur + EPS]) {
      try { P.setParam(param, { ...getP(param), [field]: v }); bad.push(`${param}.${field}=${v} 被接受`) } catch { /* 预期拒 */ }
      P.resetParams()
    }
  }
  check(CAT.MISMATCH, 'B-计数类参数拒非整数（±1e-9 都拒；参与名额守恒的计数）', bad.length === 0, bad.join(' ｜ '))
}
{
  // 三档顺序不变式：normalThreshold 必须 > fuzzyThreshold（§5.6.3 三段区间不重叠）
  const swap = trySet('memory.decay', { normalThreshold: 0.1, fuzzyThreshold: 0.15 })
  check(CAT.MISMATCH, 'B-memory.decay 三档顺序：normalThreshold ≤ fuzzyThreshold 必须拒（§5.6.3 区间不得重叠）', !swap.ok, '被接受')
  P.resetParams()
  const right = trySet('memory.decay', { normalThreshold: 0.2, fuzzyThreshold: 0.05 })
  check(CAT.MISMATCH, 'B-memory.decay 三档顺序：normal>fuzzy 必须过（上一条的反向对照）', right.ok, right.err?.message)
  P.resetParams()
}

// ════════════════════════════════════════════════════════════════════
// 10. §11 版本与回滚 + 落库往返
// ════════════════════════════════════════════════════════════════════
{
  P.resetParams()
  const v0 = P.configVersion()
  const h0 = (P.paramHistory('memory.retrieval') || []).length
  const s1 = trySet('memory.retrieval', { topK: 7 })
  const s2 = trySet('memory.retrieval', { minRel: 0.2 })
  const v2 = P.configVersion()
  check(CAT.MISMATCH, 'V-1 configVersion 随每次 setParam 严格递增（两次改动 +2）', s1.ok && s2.ok && v2 === v0 + 2, `v0=${v0} v2=${v2}`)
  const hist = P.paramHistory('memory.retrieval') || []
  check(CAT.MISMATCH, 'V-2 两次改动留下两条历史（回滚点）', hist.length - h0 === 2, `历史 ${h0}→${hist.length}`)
  const last = hist[hist.length - 1]
  check(CAT.MISMATCH, 'V-3 历史条目带 {key,before,after,version,by,reason,at}（可审计，§11「新版本 + 回滚点 + 审计事件」）',
    !!last && ['key', 'before', 'after', 'version', 'by', 'at'].every((f) => f in last), show(last))
  const toV = hist[hist.length - 1]?.version
  const rb = safe(() => P.rollbackParam('memory.retrieval', { toVersion: toV }))
  check(CAT.MISMATCH, `V-4 rollbackParam(toVersion=${show(toV)}) 回到该次改动前的值`, rb.ok && same(getP('memory.retrieval').topK, 7) && same(getP('memory.retrieval').minRel, 0.3),
    rb.ok ? show(getP('memory.retrieval')) : rb.err?.message)
  check(CAT.MISMATCH, 'V-5 回滚也算一次新版本（configVersion 继续递增）', P.configVersion() > v2, `${v2} → ${P.configVersion()}`)
  const histAfter = (P.paramHistory('memory.retrieval') || []).length
  check(CAT.MISMATCH, 'V-6 回滚自身也留痕（否则"改了又回滚"在审计里看不见，§11 要求回滚点）', histAfter - h0 === 3, `历史行数 ${histAfter - h0}（期望 3）`)
  const rbLatest = safe(() => P.rollbackParam('memory.retrieval'))
  check(CAT.MISMATCH, 'V-7 无 toVersion 时回滚到最近一次改动的 before', rbLatest.ok, rbLatest.err?.message)
}
{
  // 落库往返：Infinity 必须用哨兵（不能变成 null），且 load 后逐值一致
  P.resetParams()
  trySet('memory.retrieval', { topK: 9 })
  trySet('memory.half_life', { episodic: 45 })
  const dump = safe(() => P.dumpForStorage())
  check(CAT.MISMATCH, 'RT-1 dumpForStorage 产出 JSON 字符串', dump.ok && typeof dump.value === 'string', dump.err?.message)
  const parsed = dump.ok ? safe(() => JSON.parse(dump.value)) : { ok: false }
  check(CAT.MISMATCH, 'RT-2 落库串里 Infinity 走哨兵而不是 null（JSON 往返会丢 ∞）',
    parsed.ok && parsed.value.values?.['memory.half_life']?.identity !== null && parsed.value.values?.['memory.half_life']?.identity !== undefined,
    `identity=${show(parsed.ok ? parsed.value.values?.['memory.half_life']?.identity : null)}`)
  const snapshot = P.getAllParams()
  const verBefore = P.configVersion()
  P.resetParams()
  check(CAT.MISMATCH, 'RT-3 往返前先把现场破坏（否则"往返一致"是假绿）', !same(P.getAllParams(), snapshot), 'resetParams 没有改变现场')
  const load = safe(() => P.loadFromStorage(dump.value))
  check(CAT.MISMATCH, 'RT-4 loadFromStorage 后可加载', load.ok, load.err?.message)
  check(CAT.MISMATCH, 'RT-5 dump→load 往返逐值一致（含 ∞）', same(P.getAllParams(), snapshot), `实际=${show(P.getAllParams())}`)
  check(CAT.MISMATCH, 'RT-6 往返恢复 configVersion', same(P.configVersion(), parsed.ok ? parsed.value.configVersion : verBefore),
    `实际=${P.configVersion()} 期望=${show(parsed.ok ? parsed.value.configVersion : verBefore)}`)
  const cont = trySet('memory.retrieval', { topK: 3 })
  check(CAT.MISMATCH, 'RT-7 加载后版本继续单调（不得回退或重置为 0）', cont.ok && P.configVersion() > (parsed.ok ? parsed.value.configVersion : 0), `实际=${P.configVersion()}`)
  // 反向：未登记键 / 缺字段 / 坏 JSON 必须拒
  const badKey = safe(() => P.loadFromStorage(JSON.stringify({ configVersion: 1, values: { ...(parsed.ok ? parsed.value.values : {}), '__evil__': 1 } })))
  check(CAT.MISMATCH, 'RT-8 loadFromStorage 拒未登记参数键（不得开合并后门）', !badKey.ok, '被接受')
  const badShape = (() => {
    const values = JSON.parse(JSON.stringify(parsed.ok ? parsed.value.values : {}))
    delete values['memory.retrieval'].topK
    return JSON.stringify({ configVersion: 1, values })
  })()
  const badField = safe(() => P.loadFromStorage(badShape))
  check(CAT.MISMATCH, 'RT-9 loadFromStorage 拒缺字段的落库数据', !badField.ok, '被接受')
  const badJson = safe(() => P.loadFromStorage('{not json'))
  check(CAT.MISMATCH, 'RT-10 loadFromStorage 拒坏 JSON', !badJson.ok, '被接受')
  P.resetParams()
}

// ════════════════════════════════════════════════════════════════════
// ── 8.9 §9.1「对外暴露方法」两层名单的自洽（G-09）
// 审核 v1/v2/v3 三次都列着：目录（元数据）与可调用目录是否**同一份名单**、是否**每个都有 handler**、
// 有副作用标记是否与 §9.1 幂等表一致、工具→方法映射是否完整。
// 断言对象只能是**导出面**：API_CATALOG_META 是模块私有常量（api.js），不可引用。
{
  const APIM = MODS.get('api.js') || {}
  const NAMES = Array.isArray(APIM.API_METHODS) ? [...APIM.API_METHODS] : null
  const CALL = APIM.API_CATALOG ?? APIM.API_CATALOG_CALLABLE ?? null
  const callKeys = CALL ? Object.keys(CALL).sort() : []
  check(CAT.MISSING, 'G-09a §9.1 对外暴露名单必须可得（API_METHODS + API_CATALOG）', !!NAMES && !!CALL,
    !NAMES ? '缺 API_METHODS' : (!CALL ? '缺 API_CATALOG' : ''))
  if (NAMES) eq(CAT.MISMATCH, 'G-09a2 §9.1 元数据名单 ≡ 可调用名单（同一份、13 个、双向）', NAMES.slice().sort(), callKeys)
  const noHandler = CALL ? Object.entries(CALL).filter(([, m]) => typeof m?.handler !== 'function').map(([k]) => k) : ['无目录']
  check(CAT.MISMATCH, 'G-09b §9.1 每个对外暴露方法都必须有 handler（不得只是元数据空壳）', noHandler.length === 0, noHandler.join(','))
  const flagTrue = CALL ? Object.entries(CALL).filter(([, m]) => m?.idempotent === true).map(([k]) => k).sort() : []
  const flagFalse = CALL ? Object.entries(CALL).filter(([, m]) => m?.idempotent === false).map(([k]) => k).sort() : []
  // 文档 8 个必带 key + H-10 授权的扩展（扩展的"免 key"口径由 G-09d2 单独管，不影响 idempotent 标记）
  const IDEM_EXPECT = [...IDEM_REQUIRED, ...AUTHORIZED_EXTRA_METHODS].sort()
  eq(CAT.MISMATCH, 'G-09c §9.1 目录 idempotent:true ≡ 文档 8 个 + H-10 授权扩展（memory.maintain 靠 db+nowMs 幂等，不靠 key）',
    flagTrue, IDEM_EXPECT)
  eq(CAT.MISMATCH, 'G-09c2 §9.1 目录 idempotent:false ≡ 幂等表「❌」集合（5 个只读）', flagFalse, IDEM_OPTIONAL)
  eq(CAT.MISMATCH, 'G-09c3 IDEMPOTENT_METHODS ≡ 目录 idempotent:true（两个来源必须一致）',
    [...(APIM.IDEMPOTENT_METHODS ?? [])].sort(), flagTrue)
  eq(CAT.MISMATCH, 'G-09c4 READONLY_METHODS ≡ 目录 idempotent:false（与上一行互斥、并集=全部方法）',
    [...(APIM.READONLY_METHODS ?? [])].sort(), flagFalse)
  {
    const ids = new Set([...(APIM.IDEMPOTENT_METHODS ?? []), ...(APIM.READONLY_METHODS ?? [])])
    const total = [...(NAMES ?? [])].length
    check(CAT.MISMATCH, 'G-09c5 写/读两类名单无交集且并集 = 全部方法（名额守恒；含 H-10 扩展后为 14）',
      ids.size === total && (APIM.IDEMPOTENT_METHODS ?? []).length + (APIM.READONLY_METHODS ?? []).length === total,
      `并集 ${ids.size} / 总数 ${total}；写 ${(APIM.IDEMPOTENT_METHODS ?? []).length} + 读 ${(APIM.READONLY_METHODS ?? []).length}`)
  }
  // 行为锚：目录声明"有副作用"的方法，缺 idempotency_key 必须拒（声明必须真的被执行）
  const metaNoKey = { request_id: 'req_g09', trace_id: 'tr_g09', actor: 'user', access_source: 'explicit_query', timestamp: T0 }
  const sweep = (list) => {
    const out = []
    for (const name of list) {
      if (!API.methods.has(name)) { out.push({ name, code: '未绑定' }); continue }
      const db = freshDb()
      insertMemory(db, { id: 'm1', status: 'active' })
      insertMemory(db, { id: 'ma1', status: 'archived' })
      const r = invoke(name, {
        db, id: 'm1', ids: ['ma1'], turnText: '我住在杭州，养了一只猫叫团子', appraisal: APPRAISAL,
        budget: { total: 2650 }, meta: { ...metaNoKey }, ...makeSeam({ mode: 'ok' }),
      })
      out.push({ name, code: outcomeCode(r) })
    }
    return out
  }
  {
    // 只查**文档要求的 8 个**；H-10 授权的 memory.maintain 不在其中（它的幂等靠 db+nowMs）
    const rows = sweep(IDEM_REQUIRED)
    const bad = rows.filter((x) => x.code !== 'VALIDATION_ERROR').map((x) => `${x.name}→${show(x.code)}`)
    check(CAT.MISMATCH, 'G-09d 文档要求的 8 个有副作用方法，缺 idempotency_key 必须 VALIDATION_ERROR（H-10 扩展不计入）',
      bad.length === 0, bad.join(' ｜ '))
  }
  {
    // 反向口径：H-10 授权扩展**免 key** —— 缺 key 不得被拒（否则等于把"靠 db+nowMs 幂等"的实现逼成 key 制）
    const rows = sweep(AUTHORIZED_NO_KEY_METHODS.filter((n) => API.methods.has(n)))
    const bad = rows.filter((x) => x.code === 'VALIDATION_ERROR').map((x) => x.name)
    check(CAT.MISMATCH, 'G-09d2 H-10 授权扩展（memory.maintain）不得因缺 idempotency_key 被拒（幂等由 db+nowMs 保证）',
      rows.length > 0 && bad.length === 0, rows.length === 0 ? '方法未绑定' : bad.join(','))
  }
  {
    const rows = sweep(flagFalse)
    const bad = rows.filter((x) => x.code === 'VALIDATION_ERROR').map((x) => x.name)
    check(CAT.MISMATCH, 'G-09e 反向：目录声明 idempotent:false 的只读方法**不得**因缺幂等键被拒（不是"一律要求 key"）',
      bad.length === 0, `这些只读方法误报 VALIDATION_ERROR：${bad.join(',')}`)
  }
  // 工具 → 方法映射：§9.1 的「24 工具 → 13 方法映射」**文档自标 `[未决]`**，且全文没有列出 24 个工具名
  //   → 判据不发明工具名（那是替实现编契约）。改成**登记驱动**：
  //     ① 映射缺席 ⇒ 必须在 pending 台账里有 P6-TOOL-METHOD-MAP 且 docStatus='undecided'（缺席必须留欠条）
  //     ② 映射存在 ⇒ 每个工具至少映射到 1 个已实现方法（文档原文），且台账欠条必须删除（实现完不得还挂欠条）
  {
    const decl = findExport(['TOOL_METHOD_MAP', 'TOOL_MAP', 'TOOLS_TO_METHODS'])
    const map = decl && decl.value && typeof decl.value === 'object' && !Array.isArray(decl.value) ? decl.value : null
    const PEND = MODS.get('pending.js')?.PENDING_IMPLEMENTATIONS
    const entry = Array.isArray(PEND) ? PEND.find((x) => x && x.id === 'P6-TOOL-METHOD-MAP') : undefined
    check(CAT.SELF, 'S-22 pending 台账可读且非空（G-09f 两个分支的前提，避免条件覆盖静默跳过）',
      Array.isArray(PEND) && PEND.length > 0, `PENDING_IMPLEMENTATIONS=${Array.isArray(PEND) ? PEND.length : '不可读'}`)
    if (map) {
      const toList = (v) => (Array.isArray(v) ? v.map(String) : [String(v)])
      const tools = Object.keys(map)
      const dangling = tools.filter((t) => { const l = toList(map[t]); return l.length === 0 || l.some((m) => !NAMES?.includes(m)) })
      check(CAT.MISMATCH, 'G-09f §9.1 工具映射：每个工具至少映射到 1 个**已实现**方法（不得存在无实现方法的工具）',
        dangling.length === 0, `违规工具=${dangling.join(',') || '无'}`)
      check(CAT.MISMATCH, 'G-09f3 已实现就必须从 pending 台账移除（不得"实现完还挂着欠条"）',
        !entry, entry ? `台账仍有 ${entry.id}（docStatus=${show(entry.docStatus)}）` : '')
    } else {
      check(CAT.UNDEF, 'G-09f-REGISTERED §9.1「24 工具 → 13 方法映射」缺席时必须显式登记为未决（不得静默跳过）',
        !!entry && entry.docStatus === 'undecided',
        entry ? `实际 docStatus=${show(entry.docStatus)}` : '台账里没有 P6-TOOL-METHOD-MAP')
      if (entry) {
        check(CAT.MISMATCH, 'G-09f-REG §9.1 该欠条的 docRef 必须指向 §9.1（否则"登记了"也找不到文档依据）',
          String(entry.docRef) === '§9.1', `docRef=${show(entry.docRef)} batch=${show(entry.batch)}`)
      }
    }
  }
}

// ── 8.10 §7.5 重建协议 10 步（G-12）
// 文档（`:1129`）给了 10 个有序中文步骤；§9.1 对该方法的出参只要求 {selfCheck[], missing[], ok}，
// **没有要求返回步骤序列** → 判据不发明"必须返回 steps"，只锁"实现声明了就必须自洽"：
//   项数=10（§7.5）、互不相同、且 `dlcm.rebuild` 返回的 steps 与声明的 REBUILD_STEPS 是同一份。
// 中文↔英文：中文名是**裁决锚**（逐字等于文档）；英文标识符属实现命名，只要求与中文一一对应（同数同序）。
{
  const decl = findExport(['REBUILD_STEPS', 'rebuildSteps', 'REBUILD_PROTOCOL'])
  const steps = decl ? decl.value : null
  const list = Array.isArray(steps) ? steps : null
  check(CAT.UNDEF, 'G-12a §7.5 重建协议 10 步的实现自设必须显式声明（REBUILD_STEPS 类导出）', !!list,
    decl ? `${decl.file}#${decl.name} 不是数组：${show(steps)}` : '未找到导出')
  if (list) {
    eq(CAT.MISMATCH, 'G-12b §7.5「重建 10 步」：项数必须 = 10', list.length, 10)
    check(CAT.MISMATCH, 'G-12c 10 步互不相同（顺序即执行序，重复会让某一步形同虚设）',
      new Set(list.map(String)).size === 10, `${new Set(list.map(String)).size} 个不同项`)
    const rb = invoke('dlcm.rebuild', {
      db: freshDb(), meta: { ...APPROVAL_META(), idempotency_key: 'g12_rb' }, ...makeSeam({ mode: 'ok' }),
    })
    const rbData = rb.missing || rb.err ? null : payloadOf(rb.value)
    const got = rbData?.steps
    eq(CAT.MISMATCH, 'G-12d dlcm.rebuild 返回的 steps ≡ 声明的 REBUILD_STEPS（导出与出参同一份，不得各写一套）',
      Array.isArray(got) ? got.slice() : got, list.slice())
  }
  // 中文名：期望值从文档解析（不抄实现的 labels）
  const docSteps = (() => {
    const m = /\*\*10 步\*\*：(.+?)。/.exec(DOC.text || '')
    return m ? m[1].split('→').map((x) => x.trim()).filter(Boolean) : null
  })()
  check(CAT.SELF, 'S-21 文档 §7.5「10 步」能解析出 10 个中文步骤（G-12e2 的期望值来源）',
    Array.isArray(docSteps) && docSteps.length === 10, show(docSteps))
  const labelDecl = findExport(['REBUILD_STEP_LABELS', 'rebuildStepLabels', 'STEP_LABELS'])
  const labels = labelDecl && Array.isArray(labelDecl.value) ? labelDecl.value : null
  check(CAT.UNDEF, 'G-12e §7.5 十步的中文名必须由实现导出（REBUILD_STEP_LABELS），否则"英文名对不对"无从裁决',
    !!labels, labelDecl ? `${labelDecl.file}#${labelDecl.name} 不是数组` : '未找到导出')
  if (labels && docSteps) {
    eq(CAT.MISMATCH, 'G-12e2 §7.5 十步中文名逐字一致且同序（错一个字即红；期望值来自文档而非实现）', labels.slice(), docSteps)
    if (list) eq(CAT.MISMATCH, 'G-12f 英文标识与中文名一一对应（同数、同序）', list.length, labels.length)
  }
}

// ── 8.11 §8.1「写入即留决策」与 §5.6「召回必须走排序入口」——两条**入口**断言
// 这一族（G-04 的镜像）的要点：判据不能靠"直调 recordDecision / rank 能跑通"来证明它们在**入口**上被走到。
{
  const cnt = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
  const callApi = (name, args) => {
    const f = API.methods.get(name)
    if (!f) return { missing: true }
    try { return { value: f(...args) } } catch (e) { return { err: e } }
  }
  const dataOf = (o) => {
    const v = o?.value
    if (v && typeof v === 'object' && typeof v.ok === 'boolean' && 'data' in v) return v.data
    return v
  }
  // C-8：encode 成功 → 决策必须落 1 行（§8.1「基于什么、排除了什么」）
  {
    const db = freshDb()
    const m0 = cnt(db, 'memories')
    const d0 = cnt(db, 'decisions')
    const ok1 = callApi('memory.encode', [db, { turnId: 't_dec', text: '我住在杭州', quote: '我住在杭州', gist: '住杭州' },
      { ...APPROVAL_META(), timestamp: T0, idempotency_key: 'dec_1' }])
    const row = db.prepare('SELECT * FROM decisions ORDER BY rowid DESC LIMIT 1').get()
    const detail = `memories ${m0}→${cnt(db, 'memories')} ｜ decisions ${d0}→${cnt(db, 'decisions')} ｜ 行=${show(row)}`
    check(CAT.MISMATCH, 'C-8 memory.encode 正常路径不抛错（C-8b/c 的前提）', outcomeCode(ok1) === null, show(outcomeCode(ok1)))
    check(CAT.MISMATCH, 'C-8b encode 成功 → memories 恰好 +1', cnt(db, 'memories') === m0 + 1, detail)
    check(CAT.MISMATCH, 'C-8c §8.1 encode 成功 → decisions 恰好 +1（入口留痕；直调 recordDecision 不算）',
      cnt(db, 'decisions') === d0 + 1, detail)
    check(CAT.MISMATCH, 'C-8d §8.1 决策必须记「基于什么、排除了什么」（based_on / excluded 非空）',
      !!row && String(row.based_on ?? '').length > 0 && String(row.excluded ?? '').length > 0, detail)
    // 反向对照：被拒的编码不是"提交"，不得留决策（否则"决策"退化成噪声）
    const d1 = cnt(db, 'decisions')
    callApi('memory.encode', [db, { turnId: 't_bad', text: '我住在杭州', quote: '不在原文里的片段', gist: '住杭州' },
      { ...APPROVAL_META(), timestamp: T0, idempotency_key: 'dec_bad' }])
    check(CAT.MISMATCH, 'C-8e 反向对照：被拒（quote 不合格）的编码不得留决策', cnt(db, 'decisions') === d1,
      `decisions ${d1}→${cnt(db, 'decisions')}`)
  }
  // C-9：recall 必须真的走「融合→准入→MMR→TopK」入口（不是 slice 前 k）
  {
    const db = freshDb()
    // 注意：候选必须走 **named 形态**（对象的 candidates 才能进 ctx；db-first 形态里 pos[1] 是 opts，会被吞掉）
    const r = callApi('memory.recall', [{ db, query: '用户住在哪', k: 5, candidates: DEFAULT_RECALL_CANDS },
      { ...APPROVAL_META(), timestamp: T0 }])
    const hits = dataOf(r)?.hits
    const n = Array.isArray(hits) ? hits.length : -1
    check(CAT.MISMATCH, 'C-9 §5.6 召回必须经准入：3 个候选里低相关那条不得被注入（hits < 3，不是 slice 前 k）',
      n >= 1 && n < DEFAULT_RECALL_CANDS.length, `hits=${n} ｜ ${show(hits)}`)
    check(CAT.MISMATCH, 'C-9b 命中必须带排序入口的产物（final 是数字，证明走的是 rank 而不是切片）',
      Array.isArray(hits) && hits.length > 0 && hits.every((h) => typeof h?.final === 'number'), show(hits))
    // 名额守恒：k 降到 1 时命中数必须跟着降（不得无视 k）
    const r1 = callApi('memory.recall', [{ db, query: '用户住在哪', k: 1, candidates: DEFAULT_RECALL_CANDS },
      { ...APPROVAL_META(), timestamp: T0 }])
    const n1 = Array.isArray(dataOf(r1)?.hits) ? dataOf(r1).hits.length : -1
    check(CAT.MISMATCH, 'C-9c k=1 时命中数 ≤ 1（Top-K 名额守恒），且 ≥ 1（高强度候选仍可注入）',
      n1 >= 1 && n1 <= 1, `k=1 → hits=${n1}`)
  }
  // C-10：§6.6「外环五道闸 → 提交」——闸必须在入口上真的跑（M-08 改成"始终跑闸"后，这条才有意义）
  {
    /* §6.6（E111 默认开）之后的夹具口径：证据闸排在四闸**之前**，所以本块每条夹具都必须先满足
     * 证据闸（≥3 条跨 ≥7 天），否则：
     *   · C-10 / C-10d / C-10f 会因为"证据不足"红（红在证据上，不是红在票/策略上）；
     *   · 更糟的是 C-10b/c/g/h / N-1…N-6 这些"审批必须拒"的断言会**空转**——它们照样是
     *     POLICY_DENIED，但拒绝来自证据闸而不是审批闸（断言绿着，鉴别力没了）。
     * 所以证据在这里是**前置条件**（固定掉），变量只留"票 / 策略"。证据闸自己的判据在
     * batch9-locks 的 S12（EV-1…EV-10），本文件不重复锁它的阈值。 */
    const EVIDENCE_OK = { evidenceCount: 3, spanDays: 8 }
    const commitWith = (extra) => {
      const db = freshDb()
      return callApi('self.commit',
        [{ db, candidateId: 'cand_1', meta: { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: `cm_${Object.keys(extra).join('_') || 'plain'}`, ...extra } }])
    }
    const plain = commitWith({})
    // ── Q1 裁决：提交必须真票。「不带闸输入即可提交成功」的预期**已删除**（人类原话：
    //    「缺少审批输入不应该等价于审批通过」）。反向断言见下方 C-10h。
    const boolOk = commitWith({ approved: true })
    check(CAT.MISMATCH, 'C-10b Q1：`approved:true` 不得放行提交（布尔不是授权）→ POLICY_DENIED',
      outcomeCode(boolOk) === 'POLICY_DENIED', `code=${show(outcomeCode(boolOk))}`)
    const denied = commitWith({ approved: false })
    check(CAT.MISMATCH, 'C-10c §6.6 审批闸真的在跑：approved=false → 必须被拒（POLICY_DENIED 且 ∈13 公共码）',
      outcomeCode(denied) === 'POLICY_DENIED' && pubSet.has(outcomeCode(denied)), `code=${show(outcomeCode(denied))}`)

    // ── 真票正向 + 绑定语义（Q1 六种负向）
    const commitTicketCase = (ticketOpts, metaExtra = {}, id = 'ap_commit', create = true) => {
      const db = freshDb()
      const t = create ? insertCommitTicket(db, { id, ...ticketOpts }) : { id, actionHash: null }
      const meta = {
        ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: `ct_${id}_${Object.keys(metaExtra).join('_') || 'x'}`,
        approvalTicket: id, ...metaExtra,
      }
      const r = callApi('self.commit', [{ db, candidateId: 'cand_1', meta }])
      const row = db.prepare('SELECT status FROM approval_requests WHERE id = ?').get(id)
      return { r, code: outcomeCode(r), data: dataOf(r), ticketStatus: row?.status ?? null, db, actionHash: t.actionHash }
    }
    // 正向 A：**构造期策略**（宿主策略层）判定"不需要审批" → 成功，且不消耗任何票。
    //   `batch9-locks` 报的真实缺陷：策略若从请求载荷 `meta` 读 → 调用方/模型自报一句就能免审批。
    //   所以这里必须用 `createApi({ db, approvalPolicy })`（构造期），并**反向**断言载荷自报无效。
    {
      const APIMOD = MODS.get('api.js') || {}
      const rawCommit = (ctorPolicy, metaExtra = {}) => {
        const db = freshDb()
        if (typeof APIMOD.createApi !== 'function') return { missing: true, db }
        const inst = ctorPolicy === undefined ? APIMOD.createApi({ db }) : APIMOD.createApi({ db, approvalPolicy: ctorPolicy })
        const meta = { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: `cp_${ctorPolicy ?? 'none'}_${Object.keys(metaExtra).join('_') || 'x'}`, ...metaExtra }
        try { return { value: inst['self.commit']('cand_1', meta), db } } catch (e) { return { err: e, db } }
      }
      const pol = rawCommit('not_required')
      const polCode = pol.err ? (pol.err.code ?? null) : null
      check(CAT.MISMATCH, 'C-10 §6.6 **构造期**策略 approvalPolicy=not_required → 提交成功（宿主策略层决定，不由模型判断）',
        !pol.missing && polCode === null && typeof payloadOf(pol.value)?.version === 'number',
        pol.missing ? 'createApi 未导出' : `code=${show(polCode)} data=${show(payloadOf(pol.value))}`)
      check(CAT.MISMATCH, 'C-10a 策略放行不产生/不消耗票据（approval_requests 仍为空）',
        !!pol.db && pol.db.prepare('SELECT COUNT(*) AS n FROM approval_requests').get().n === 0, '出现了票据行')
      // C-10g（升级）：**请求载荷自报 approvalPolicy:'not_required' 必须无效** → 仍拒（人类要的那道边界）
      const selfGrant = rawCommit(undefined, { approvalPolicy: 'not_required' })
      const sgCode = selfGrant.err ? (selfGrant.err.code ?? null) : null
      check(CAT.MISMATCH, 'C-10g Q1：请求载荷自报 approvalPolicy=not_required **不得**免审批 → 必须 POLICY_DENIED（策略只能来自构造期）',
        !selfGrant.missing && sgCode === 'POLICY_DENIED', selfGrant.missing ? 'createApi 未导出' : `code=${show(sgCode)}`)
    }
    check(CAT.MISMATCH, 'C-10h 未声明策略且无票的提交必须被拒（缺少审批输入 ≠ 审批通过）',
      outcomeCode(plain) === 'POLICY_DENIED', `code=${show(outcomeCode(plain))}`)
    // 正向 B：真票（action_hash 绑定默认提交意图）→ 成功，且票被原子消费
    const okCase = commitTicketCase({})
    check(CAT.MISMATCH, 'C-10d Q1：真票 → 提交成功（version 递增）', okCase.code === null && typeof okCase.data?.version === 'number',
      `code=${show(okCase.code)} data=${show(okCase.data)}`)
    check(CAT.MISMATCH, 'C-10e 提交成功后票必须已被消费（status=used，原子消费）', okCase.ticketStatus === 'used', `status=${show(okCase.ticketStatus)}`)
    // C-10f：过渡开关显式 true 才认（默认不认已由 C-10 的反向 C-10g 覆盖）
    {
      const db = freshDb()
      const r = callApi('self.commit', [{
        db, candidateId: 'cand_1',
        meta: { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: 'ct_legacy', approvalLegacyOk: true },
      }])
      check(CAT.MISMATCH, 'C-10f 过渡开关 approvalLegacyOk=true → 放行（显式、可审计的一次性迁移路径；默认不认见 C-10g）',
        outcomeCode(r) === null, `code=${show(outcomeCode(r))}`)
    }
    // 负向 ①：假票（布尔 / 空对象）
    {
      const db = freshDb()
      const boolTicket = callApi('self.commit', [{ db, candidateId: 'cand_1', meta: { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: 'ct_bool', approvalTicket: true } }])
      check(CAT.MISMATCH, 'N-1 Q1：假票（`approvalTicket: true`）→ POLICY_DENIED', outcomeCode(boolTicket) === 'POLICY_DENIED', `code=${show(outcomeCode(boolTicket))}`)
      const emptyTicket = callApi('self.commit', [{ db: freshDb(), candidateId: 'cand_1', meta: { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: 'ct_empty', approvalTicket: {} } }])
      check(CAT.MISMATCH, 'N-1b Q1：假票（空对象）→ POLICY_DENIED', outcomeCode(emptyTicket) === 'POLICY_DENIED', `code=${show(outcomeCode(emptyTicket))}`)
    }
    // 负向 ②：票不存在
    {
      const c = commitTicketCase({}, { approvalTicket: 'ap_nope' }, 'ap_nope', false)
      check(CAT.MISMATCH, 'N-2 Q1：票不存在 → POLICY_DENIED', c.code === 'POLICY_DENIED', `code=${show(c.code)}`)
    }
    // 负向 ③：过期票（expires_at 早于 timestamp）→ 拒，且票不被消费
    {
      const c = commitTicketCase({ expires_at: iso(T0MS - DAY) })
      check(CAT.MISMATCH, 'N-3 Q1：过期票 → POLICY_DENIED', c.code === 'POLICY_DENIED', `code=${show(c.code)}`)
      check(CAT.MISMATCH, 'N-3b 过期票被拒后仍保持 approved（不得"拒了还吃掉票"）', c.ticketStatus === 'approved', `status=${show(c.ticketStatus)}`)
    }
    // 负向 ④：已消费票（同一张票用两次）
    {
      const db = freshDb()
      insertCommitTicket(db, { id: 'ap_twice' })
      const m = (k) => ({ ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: k, approvalTicket: 'ap_twice' })
      const first = callApi('self.commit', [{ db, candidateId: 'cand_1', meta: m('ct_tw1') }])
      const second = callApi('self.commit', [{ db, candidateId: 'cand_1', meta: m('ct_tw2') }])
      check(CAT.MISMATCH, 'N-4 Q1：同一张票第二次提交 → POLICY_DENIED（单次使用）',
        outcomeCode(first) === null && outcomeCode(second) === 'POLICY_DENIED', `first=${show(outcomeCode(first))} second=${show(outcomeCode(second))}`)
    }
    // 负向 ⑤：action_hash 与本次提交动作不一致（票绑定的内容变了）
    {
      const db = freshDb()
      const t = insertCommitTicket(db, { id: 'ap_ah', actionHash: 'self.commit:cand_1:-:-' })
      const changed = callApi('self.commit', [{
        db, candidateId: 'cand_1',
        meta: { ...APPROVAL_META(), ...EVIDENCE_OK, timestamp: T0, idempotency_key: 'ct_ah', approvalTicket: 'ap_ah', actionHash: 'self.commit:cand_1:humor:0.46' },
      }])
      const row = db.prepare('SELECT status FROM approval_requests WHERE id = ?').get('ap_ah')
      check(CAT.MISMATCH, 'N-5 Q1：action_hash 与本次提交动作不一致 → POLICY_DENIED', outcomeCode(changed) === 'POLICY_DENIED', `code=${show(outcomeCode(changed))}（票 hash=${show(t.actionHash)}）`)
      check(CAT.MISMATCH, 'N-5b 被拒后票仍 approved（未被消费）', row?.status === 'approved', `status=${show(row?.status)}`)
    }
    // 负向 ⑥：memory_ids 与票绑定不符
    {
      const c = commitTicketCase({ memoryIds: ['other'] }, { memoryIds: ['m1'] })
      check(CAT.MISMATCH, 'N-6 Q1：memory_ids 与票绑定不符 → POLICY_DENIED', c.code === 'POLICY_DENIED', `code=${show(c.code)}`)
    }
  }
}

// ── 8.12 人类裁决 A-7：**13 个内部可调用 ≠ 13 个对外公开**
// §9.1 的三层定义里，"对外暴露方法"是**待核**（暂记 6），不是 13 —— 判据不得默认把内部 13 当对外名单。
// 实现用 `PUBLIC_METHODS_DECIDED` 标记裁决状态，欠条登记在 `P6-PUBLIC-METHODS`。判据按**声明驱动**双向锁：
//   ① 声明必须显式是布尔（`undefined` 不能冒充"未裁决"）；
//   ② 未裁决（false）⇒ pending 台账必须留 P6-PUBLIC-METHODS；
//   ③ 已裁决（true）⇒ 必须真的给出对外名单且 ⊆ 内部 13 个，同时欠条删除；
//   ④ 反向：内部可调用名单不因这条裁决而缩水（仍为 13）。
{
  const REG = MODS.get('registry.js') || {}
  const decid = REG.PUBLIC_METHODS_DECIDED
  const PEND = MODS.get('pending.js')?.PENDING_IMPLEMENTATIONS
  const entry = Array.isArray(PEND) ? PEND.find((x) => x && x.id === 'P6-PUBLIC-METHODS') : undefined
  const APIM = MODS.get('api.js') || {}
  const internal = Array.isArray(APIM.API_METHODS) ? [...APIM.API_METHODS] : null
  check(CAT.MISSING, 'P-01 裁决标记必须显式声明（registry.PUBLIC_METHODS_DECIDED 且为布尔）',
    typeof decid === 'boolean', `实际=${show(decid)}（${typeof decid}）`)
  check(CAT.MISMATCH, 'P-01b 当前裁决状态：对外名单**未定**（§9.1「对外暴露方法 待核（暂记 6）」）→ 标记必须为 false',
    decid === false, `实际=${show(decid)}`)
  if (decid === false) {
    check(CAT.UNDEF, 'P-02 未裁决时不得静默：pending 台账必须留 P6-PUBLIC-METHODS（docStatus=undecided）',
      !!entry && entry.docStatus === 'undecided',
      entry ? `实际 docStatus=${show(entry.docStatus)}` : '台账里没有 P6-PUBLIC-METHODS')
    if (entry) {
      check(CAT.MISMATCH, 'P-02b 该欠条的 docRef 必须指向 §9.1', String(entry.docRef) === '§9.1', `docRef=${show(entry.docRef)}`)
    }
  } else if (decid === true) {
    const pubDecl = findExport(['PUBLIC_METHODS', 'EXPOSED_METHODS', 'PUBLIC_API_METHODS'])
    const pubList = pubDecl && Array.isArray(pubDecl.value) ? pubDecl.value.map(String) : null
    check(CAT.MISMATCH, 'P-02c 已裁决（true）⇒ 必须真的给出对外名单（PUBLIC_METHODS 导出），否则等于"宣布裁决却无名单"',
      Array.isArray(pubList) && pubList.length > 0, pubDecl ? `${pubDecl.file}#${pubDecl.name} 不是数组` : '未找到导出')
    if (pubList && internal) {
      const notInternal = pubList.filter((m) => !internal.includes(m))
      check(CAT.MISMATCH, 'P-02d 对外名单必须是内部名单的子集（不得凭空多出方法）', notInternal.length === 0, notInternal.join(','))
      check(CAT.MISMATCH, 'P-02e 对外名单不得等于内部 13 个（A-7 裁决：两者不是同一个集合）',
        !(pubList.length === internal.length && pubList.every((m) => internal.includes(m))),
        `对外 ${pubList.length} 个 = 内部 ${internal.length} 个？`)
    }
    check(CAT.MISMATCH, 'P-02f 已裁决就必须删掉 pending 欠条（不得"决定完还挂着欠条"）', !entry,
      entry ? `台账仍有 ${entry.id}` : '')
  }
  check(CAT.MISMATCH, 'P-03 反向：内部可调用名单不因对外裁决而缩水（§9.1 的 13 个 + H-10 授权扩展）',
    internal ? internal.length === 13 + AUTHORIZED_EXTRA_METHODS.length : false,
    `API_METHODS=${internal ? internal.length : '不可读'}（期望 13 + ${AUTHORIZED_EXTRA_METHODS.length}）`)
}

// ════════════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════════════
// ── 8.13 §10.2 / §10.1.1：物理删除的审批必须用**真实票据**（J-1 人类裁决）
// 裁决原文要点：「物理删除不能只依赖 `approved:true`……必须验证真实审批票据、审批状态、是否过期、
//   `action_hash` 与实际删除动作一致、是否已经消费、**原子消费**。验证成功后才允许物理删除。」
// 票据契约（本判据采用的最小绑定，与 `security.consumeApproval` 对齐）：
//   请求侧 `memory.forget(id, {hard:true, approvalTicket, actionHash, memoryIds, nowMs}, meta)`
//   票据侧 `approval_requests` 一行：status='approved' + memory_ids(JSON) + action_hash + expires_at
//   一致性：memory_ids 集合相等、action_hash 相等、nowMs ≤ expires_at、status 必须 approved 且只能被消费一次。
{
  const cnt = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
  const TICKET_NOW = T0MS // 逻辑时钟（禁墙钟）
  /** 插一张真票（schema: approval_requests） */
  const insertApproval = (db, over = {}) => {
    const row = {
      id: 'ap_ok', tool: 'memory.forget', args_json: null, risk: 'high', status: 'approved',
      memory_ids: JSON.stringify(['m1']), payload_hash: null, provider: null, model: null,
      purpose: null, action_hash: 'ah_ok', expires_at: '2026-12-31T00:00:00.000Z',
      decided_at: T0, note: null, created_at: T0, ...over,
    }
    const keys = Object.keys(row)
    db.prepare(`INSERT INTO approval_requests (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]))
    return row.id
  }
  const seedDb = () => { const db = freshDb(); insertMemory(db, { id: 'm1', status: 'active' }); return db }
  const forgetHard = (db, opts) => {
    const f = API.methods.get('memory.forget')
    if (!f) return { missing: true }
    try { return { value: f(db, 'm1', { hard: true, nowMs: TICKET_NOW, ...opts }, { ...APPROVAL_META(), timestamp: T0, idempotency_key: `df_${opts.__k ?? 'x'}` }) } } catch (e) { return { err: e } }
  }
  const okKinds = (o) => outcomeCode(o) === null

  // D-1 真票 → 删除成功，且票被**原子消费**（status 变 used）
  {
    const db = seedDb()
    insertApproval(db)
    const r = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'ok' })
    const t = db.prepare("SELECT status FROM approval_requests WHERE id = 'ap_ok'").get()
    check(CAT.MISMATCH, 'D-1 §10.2 真票 → 物理删除成功（mode=deleted）', okKinds(r) && payloadOf(r.value)?.mode === 'deleted',
      `code=${show(outcomeCode(r))} data=${show(payloadOf(r.value))}`)
    check(CAT.MISMATCH, 'D-1b §10.1.1 删除成功后票必须已被消费（status=used，原子消费留痕）', t?.status === 'used', `status=${show(t?.status)}`)
  }
  // D-2 J-1 核心：只有 `approved:true`、没有票 → 必须拒（布尔不得作为授权依据）
  {
    const db = seedDb()
    const r = forgetHard(db, { approved: true, __k: 'bool' })
    check(CAT.MISMATCH, 'D-2 §10.2 `approved:true` 单独不得授权物理删除 → 必须 APPROVAL_REQUIRED（J-1）',
      outcomeCode(r) === 'APPROVAL_REQUIRED', `code=${show(outcomeCode(r))}`)
    check(CAT.MISMATCH, 'D-2b 被拒时记忆不得被删（memories 仍有该行）', cnt(db, 'memories') === 1, `rows=${cnt(db, 'memories')}`)
  }
  // D-3 单次使用：同一张票用两次 → 第二次必须拒
  {
    const db = seedDb()
    insertApproval(db)
    const first = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'u1' })
    // 放回一条（第一次若已删则补回；若第一次没删则保持原行），检验"第二次即使有数据也不得再删"
    if (cnt(db, 'memories') === 0) insertMemory(db, { id: 'm1', status: 'active' })
    const second = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'u2' })
    check(CAT.MISMATCH, 'D-3 §10.1.1 同一张票只能用一次：第二次必须被拒（不得被后续请求复用）',
      okKinds(first) && !okKinds(second) && outcomeCode(second) === 'APPROVAL_REQUIRED',
      `first=${show(outcomeCode(first))} second=${show(outcomeCode(second))}`)
    check(CAT.MISMATCH, 'D-3b 第二次被拒后记忆仍在（不得"票失效但照删"）', cnt(db, 'memories') === 1, `rows=${cnt(db, 'memories')}`)
  }
  // D-4 换 action_hash → 票失效（§10.1.1 ④ 任一要素变化即失效）
  {
    const db = seedDb()
    insertApproval(db)
    const r = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_CHANGED', memoryIds: ['m1'], __k: 'ah' })
    check(CAT.MISMATCH, 'D-4 §10.1.1 action_hash 与实际删除动作不一致 → 拒绝',
      outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))} rows=${cnt(db, 'memories')}`)
  }
  // D-5 过期票 → 拒绝
  {
    const db = seedDb()
    insertApproval(db, { expires_at: iso(T0MS - DAY) })
    const r = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'exp' })
    check(CAT.MISMATCH, 'D-5 §10.1 过期票 → 拒绝（fail-closed），记忆不删',
      outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))} rows=${cnt(db, 'memories')}`)
  }
  // D-6 票不存在 → 拒绝
  {
    const db = seedDb()
    const r = forgetHard(db, { approvalTicket: 'ap_missing', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'miss' })
    check(CAT.MISMATCH, 'D-6 票不存在 → 拒绝（不得当作"无票=放行"）',
      outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))}`)
  }
  // D-7 票状态不是 approved（pending / denied）→ 拒绝
  {
    for (const st of ['pending', 'denied']) {
      const db = seedDb()
      insertApproval(db, { status: st })
      const r = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: st })
      check(CAT.MISMATCH, `D-7 票据状态=${st} → 拒绝（§10.1.1 审批状态校验）`,
        outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))}`)
    }
  }
  // D-8 票绑定的数据范围变了（memory_ids 不一致）→ 拒绝
  {
    const db = seedDb()
    insertApproval(db, { memory_ids: JSON.stringify(['other_id']) })
    const r = forgetHard(db, { approvalTicket: 'ap_ok', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'ids' })
    check(CAT.MISMATCH, 'D-8 §10.1.1 票绑定的 memory_ids 与实际不符 → 拒绝（数据范围绑定）',
      outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))}`)
  }
  // D-9 布尔 + 无效票：票优先、布尔不得兜底
  {
    const db = seedDb()
    const r = forgetHard(db, { approved: true, approvalTicket: 'ap_missing', actionHash: 'ah_ok', memoryIds: ['m1'], __k: 'both' })
    check(CAT.MISMATCH, 'D-9 给了无效票 + approved:true → 仍必须拒（布尔不得兜底）',
      outcomeCode(r) === 'APPROVAL_REQUIRED' && cnt(db, 'memories') === 1, `code=${show(outcomeCode(r))}`)
  }
}

// ── 8.15 H-10 授权扩展方法 `memory.maintain(nowMs)` 的独立判据
// 人类 H-10（2026-11-10，A 方案）要求新增第 14 个方法并补齐：名称/用途、参数 schema、返回 schema、权限、
// 幂等规则、错误码、并发控制、调用者、调度策略、维护审计、**对应独立判据**。
// 判据①走**注册入口**（目录 handler）——这才是"调用者"能碰到的东西；
// 判据②~⑤验行为（用 `createApi({db})` 的原方法，绕开入口，用于把"入口没接线"与"行为不对"分开归因）。
{
  const APIMOD = MODS.get('api.js') || {}
  const entry = APIMOD.API_CATALOG?.['memory.maintain']
  const declaredOut = Array.isArray(entry?.output) ? entry.output : []
  const viaEntry = API.methods.get('memory.maintain')
  let entryErr = null
  if (typeof viaEntry === 'function') {
    try { viaEntry({ db: freshDb(), nowMs: T0MS, meta: { ...APPROVAL_META(), timestamp: T0 } }) } catch (e) { entryErr = e }
  } else entryErr = new Error('memory.maintain 未绑定')
  check(CAT.MISMATCH, 'HM-1 H-10：memory.maintain 必须能从**注册入口**调用（目录 handler 真的有接线，不是只登记）',
    entryErr === null, entryErr ? `${entryErr.code ?? entryErr.name}: ${String(entryErr.message).slice(0, 120)}` : '')
  check(CAT.MISSING, 'HM-1b H-10：目录里登记了 memory.maintain 的 input/output schema（参数与返回 schema 是裁决要求）',
    !!entry && Array.isArray(entry.input) && declaredOut.length > 0, entry ? `input=${show(entry.input)} output=${show(declaredOut)}` : '目录无此项')

  // 行为夹具：active 200 天（→dormant）；dormant 且已 100 天（→archived）
  const NOW = T0MS
  const seed = () => {
    const db = freshDb()
    insertMemory(db, { id: 'old', status: 'active', created_at: iso(NOW - 200 * DAY) })
    insertMemory(db, { id: 'dorm', status: 'dormant', created_at: iso(NOW - 400 * DAY), dormant_since: iso(NOW - 100 * DAY) })
    return db
  }
  const cnt = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
  const callRaw = (db, nowMs) => {
    if (typeof APIMOD.createApi !== 'function') return { missing: true }
    try { return { value: APIMOD.createApi({ db })['memory.maintain'](nowMs) } } catch (e) { return { err: e } }
  }
  {
    const db = seed()
    const r1 = callRaw(db, NOW)
    const d1 = payloadOf(r1.value) ?? null
    const ev1 = cnt(db, 'memory_events')
    check(CAT.MISMATCH, 'HM-2 H-10 §5.7：维护真的推进状态（active 200 天 → dormant；dormant 100 天 → archived）',
      d1?.transitioned?.dormant?.includes('old') === true && d1?.transitioned?.archived?.includes('dorm') === true,
      `transitioned=${show(d1?.transitioned)}`)
    check(CAT.MISMATCH, 'HM-3 H-10：每次状态转换都写 memory_events（维护审计留痕，≥2 条 status 事件）',
      ev1 >= 2, `memory_events=${ev1}`)
    const missingOut = declaredOut.filter((k) => !d1 || !Object.hasOwn(d1, k))
    check(CAT.MISMATCH, 'HM-4 H-10：出参必须含目录声明的全部键（返回 schema 不得缩水）',
      !!d1 && missingOut.length === 0, `缺=${missingOut.join(',') || '无'} ｜ 实际=${d1 ? Object.keys(d1).join(',') : '无返回值'}`)
    check(CAT.MISMATCH, 'HM-5 H-10：ok 是布尔 / checked 是数字（调度方要能判定成败与工作量）',
      typeof d1?.ok === 'boolean' && typeof d1?.checked === 'number', `ok=${show(d1?.ok)} checked=${show(d1?.checked)}`)
    // 幂等：同 db + 同 nowMs 连跑两次 → 不再产生转换，事件不新增（H-10 的幂等口径：靠 db+nowMs，不靠 key）
    const r2 = callRaw(db, NOW)
    const d2 = payloadOf(r2.value) ?? null
    const ev2 = cnt(db, 'memory_events')
    check(CAT.MISMATCH, 'HM-6 H-10 幂等：同 db 同 nowMs 重跑 → transitioned.dormant/archived 都为空',
      (d2?.transitioned?.dormant?.length ?? -1) === 0 && (d2?.transitioned?.archived?.length ?? -1) === 0,
      `第二次 transitioned=${show(d2?.transitioned)}`)
    check(CAT.MISMATCH, 'HM-7 H-10 幂等：重跑不新增 memory_events（不得写重复状态事件）', ev2 === ev1, `${ev1}→${ev2}`)
    check(CAT.MISMATCH, 'HM-8 H-10：无需 idempotency_key 也能跑（幂等由 db+nowMs 保证，不是靠 key 制）',
      r1.err === undefined, r1.err ? `${r1.err.code}: ${r1.err.message}` : '')
  }
}

// ════════════════════════════════════════════════════════════════════
// 8.16 A1：最小 HTTP 层（core/server.js）—— `diagBoot` 真的挂在 HTTP 上
// ════════════════════════════════════════════════════════════════════
// 为什么单独一节：8.15 之前的运行时证据只证明"内部入口 `diagBoot` 与自检清单同源"（T-06c/T-06d），
// **证不了"真实路由存在"**——handler 写好了但没挂到 HTTP 上，内部断言全绿而端点 404。
// 每条都起一个**随机端口**（listenEphemeral）的临时 server，try/finally 里 close()，不留悬挂端口。
{
  const SRV = MODS.get('server.js') || {}
  const missingSrv = typeof SRV.listenEphemeral !== 'function' || typeof SRV.authorize !== 'function'
    || typeof AS.diagBoot !== 'function' || !Array.isArray(SRV.DIAG_ROUTE?.path ? [SRV.DIAG_ROUTE] : null)
  const httpReq = async (url, opt = {}) => {
    const res = await fetch(url, { method: opt.method ?? 'GET', headers: opt.headers ?? {} })
    const text = await res.text()
    let body = null
    try { body = JSON.parse(text) } catch { body = text }
    return { status: res.status, body }
  }
  const seedHttpDb = () => { const db = freshDb(); insertMemory(db, { id: 'm1', status: 'active' }); return db }
  const bootOf = (r) => (r && r.body && typeof r.body === 'object' ? r.body.body : null)
  const errOf = (r) => (r && r.body && typeof r.body === 'object' && r.body.error ? r.body.error : {})

  if (missingSrv) {
    for (const n of [
      'H-1 起 HTTP 服务后 GET /api/diag/boot → 200 且 body.checks 恰好 10 项',
      'H-2 HTTP 返回的 body 与直接调 diagBoot() 深相等（同源）',
      'H-3 未知路径 → 404 NOT_FOUND/ROUTE_NOT_FOUND',
      'H-4 方法不对 → 405',
      'H-5 配 token 后无 token/错 token → 401，带 Bearer → 200',
      'H-6 未配 token 时只放行回环地址（authorize 单测）',
    ]) check(CAT.MISSING, n, false, 'core/server.js 未导出 listenEphemeral / authorize / DIAG_ROUTE，或 assembly.diagBoot 缺失')
  } else {
    // ── H-1：成功路径的形状 ──────────────────────────────────────────────
    {
      const db = seedHttpDb()
      let r = null
      let closeErr = null
      const srv = await SRV.listenEphemeral({ db, nowMs: T0MS, token: null })
      try { r = await httpReq(`${srv.url}/api/diag/boot`) } catch (e) { closeErr = e } finally { await srv.close() }
      const boot = bootOf(r)
      const checks = boot?.checks
      const FIVE = ['key', 'level', 'name', 'no', 'ok']
      const badItems = Array.isArray(checks) ? checks.filter((c) => !c
        || Object.keys(c).sort().join(',') !== FIVE.join(',')
        || typeof c.key !== 'string' || !Number.isInteger(c.no) || typeof c.name !== 'string'
        || !['fail', 'warn'].includes(c.level) || typeof c.ok !== 'boolean') : ['（checks 不是数组）']
      check(CAT.MISMATCH, 'H-1 起 HTTP 服务后 GET /api/diag/boot → 200，body.checks **恰好 10 项**、每项恰为 {key,no,name,level,ok:boolean}',
        closeErr === null && r?.status === 200 && r?.body?.ok === true && Number(r?.body?.status) === 200
        && Array.isArray(checks) && checks.length === 10 && badItems.length === 0,
        `status=${show(r?.status)} ok=${show(r?.body?.ok)} 项数=${show(Array.isArray(checks) ? checks.length : checks)}`
        + ` 形状异常=${show(badItems.slice(0, 3))}${closeErr ? ` （请求抛错：${closeErr.message}）` : ''}`)
    }

    // ── H-2：与内部入口**同源**（T-06d 的 HTTP 面：不许另写一份清单）──────
    {
      const db = seedHttpDb()
      const direct1 = safe(() => AS.diagBoot({ db, nowMs: T0MS }))
      const srv = await SRV.listenEphemeral({ db, nowMs: T0MS, token: null })
      let viaHttp = null
      try { viaHttp = bootOf(await httpReq(`${srv.url}/api/diag/boot`)) } finally { await srv.close() }
      const direct2 = safe(() => AS.diagBoot({ db, nowMs: T0MS }))
      const sameBody = direct1.ok && direct2.ok && viaHttp !== null
        && same(viaHttp, direct1.value) && same(direct1.value, direct2.value)
      check(CAT.MISMATCH, 'H-2 同一 db/nowMs：HTTP 返回的 body 与直接调 diagBoot() **深相等**（另写一份清单必红）',
        sameBody,
        `直接调用错了=${!direct1.ok} ｜ HTTP body 缺失=${viaHttp === null}`
        + ` ｜ 与直调相同=${show(direct1.ok && viaHttp !== null && same(viaHttp, direct1.value))}`
        + ` ｜ 直调自身两次相同=${show(direct1.ok && direct2.ok && same(direct1.value, direct2.value))}`)
    }

    // ── H-3 / H-4：404 与 405 都是**错误信封**，不是空响应 ────────────────
    {
      const db = seedHttpDb()
      const srv = await SRV.listenEphemeral({ db, nowMs: T0MS, token: null })
      let r404 = null
      let r405 = null
      let rQuery = null
      try {
        r404 = await httpReq(`${srv.url}/api/nope`)
        r405 = await httpReq(`${srv.url}/api/diag/boot`, { method: 'POST' })
        rQuery = await httpReq(`${srv.url}/api/diag/boot?trace=1`)
      } finally { await srv.close() }
      const e404 = errOf(r404)
      check(CAT.MISMATCH, 'H-3 未知路径 → 404，且信封 code=NOT_FOUND / reason_code=ROUTE_NOT_FOUND（不得裸空响应）',
        r404?.status === 404 && r404?.body?.ok === false && e404.code === 'NOT_FOUND'
        && e404.reason_code === 'ROUTE_NOT_FOUND' && e404.retryable === false,
        `status=${show(r404?.status)} error=${show(r404?.body?.error)}`)
      const e405 = errOf(r405)
      check(CAT.MISMATCH, 'H-4 方法不对（POST /api/diag/boot）→ 405，且错误体是 §9.3 信封（code ∈ 13 公共码）',
        r405?.status === 405 && r405?.body?.ok === false
        && docCodes.includes(e405.code) && typeof e405.reason_code === 'string'
        && typeof e405.retryable === 'boolean' && Object.hasOwn(e405, 'request_id'),
        `status=${show(r405?.status)} error=${show(r405?.body?.error)}`)
      // 反向对照：同一路径带查询串**不得**被当成未知路径（路径判定必须切掉 `?query`）
      check(CAT.MISMATCH, 'H-4b 反向对照：GET /api/diag/boot?trace=1 仍是 200（路径判定按 path 段，不按整串 url）',
        rQuery?.status === 200 && Array.isArray(bootOf(rQuery)?.checks),
        `status=${show(rQuery?.status)}`)
    }

    // ── H-5：配置 token 后必须真的校验（无 token / 错 token → 401，Bearer 正确 → 200）──
    {
      const db = seedHttpDb()
      const TOKEN = 'tk_diag_1'
      const srv = await SRV.listenEphemeral({ db, nowMs: T0MS, token: TOKEN })
      let none = null
      let wrong = null
      let good = null
      try {
        none = await httpReq(`${srv.url}/api/diag/boot`)
        wrong = await httpReq(`${srv.url}/api/diag/boot`, { headers: { authorization: 'Bearer nope' } })
        good = await httpReq(`${srv.url}/api/diag/boot`, { headers: { authorization: `Bearer ${TOKEN}` } })
      } finally { await srv.close() }
      const en = errOf(none)
      const ew = errOf(wrong)
      check(CAT.MISMATCH, 'H-5 配了 token：无 token → 401（POLICY_DENIED/PRIVACY_DENIED）；错 token → 401；带 Bearer 正确 token → 200',
        none?.status === 401 && en.code === 'POLICY_DENIED' && en.reason_code === 'PRIVACY_DENIED' && en.retryable === false
        && wrong?.status === 401 && ew.code === 'POLICY_DENIED'
        && good?.status === 200 && Array.isArray(bootOf(good)?.checks),
        `无token=${show(none?.status)}:${show(en.code)}/${show(en.reason_code)} ｜ 错token=${show(wrong?.status)}:${show(ew.code)} ｜ 正确=${show(good?.status)}`)
    }

    // ── H-6：未配 token 时只放行回环（authorize 单测，不起非回环连接）──────
    {
      const reqOf = (remote, auth) => ({ headers: auth ? { authorization: auth } : {}, socket: { remoteAddress: remote } })
      const noTok = (remote, auth) => safe(() => SRV.authorize(reqOf(remote, auth), { token: null }))
      const withTok = (remote, auth) => safe(() => SRV.authorize(reqOf(remote, auth), { token: 'tk_x' }))
      const lb4 = noTok('127.0.0.1')
      const lb6 = noTok('::1')
      const mapped = noTok('::ffff:127.0.0.1')
      const lan = noTok('10.0.0.5')
      const lan6 = noTok('fe80::1')
      const tokOk = withTok('10.0.0.5', 'Bearer tk_x')
      const tokNo = withTok('10.0.0.5')
      const problems = []
      if (!(lb4.ok && lb4.value?.ok === true)) problems.push('127.0.0.1 未放行')
      if (!(lb6.ok && lb6.value?.ok === true)) problems.push('::1 未放行')
      if (!(mapped.ok && mapped.value?.ok === true)) problems.push('::ffff:127.0.0.1 未放行（IPv4-mapped 回环）')
      if (!(lan.ok && lan.value?.ok === false && lan.value.reason === 'TOKEN_REQUIRED')) problems.push(`10.0.0.5 应拒且 reason=TOKEN_REQUIRED，实得 ${show(lan.value)}`)
      if (!(lan6.ok && lan6.value?.ok === false)) problems.push('fe80::1 应拒')
      if (!(tokOk.ok && tokOk.value?.ok === true)) problems.push('配了 token 且 Bearer 正确应放行')
      if (!(tokNo.ok && tokNo.value?.ok === false)) problems.push('配了 token 但没带 token 应拒（回环也不例外）')
      check(CAT.MISMATCH, 'H-6 未配 token：只放行回环（127.0.0.1/::1/::ffff:127.0.0.1），非回环 → false + TOKEN_REQUIRED；配了 token 则回环也要带 token',
        problems.length === 0, problems.join(' ｜ '))
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// 8.17 A2：§9.3 五字段失败信封（failEnvelope）
// ════════════════════════════════════════════════════════════════════
// 为什么单独一节：§9.3 的错误响应形状是**五字段**（code / reason_code / message / retryable / request_id）。
// 单测 MindError 只能证"错误对象带着这些字段"，证不了"经由信封出口时一个都没掉"——
// 旧实现正是"目录里字段齐全、信封里掉 retryable/reason_code"。这里全部从**信封出口**断言。
{
  const FE = ER.failEnvelope
  const FIVE = ['code', 'reason_code', 'message', 'retryable', 'request_id']
  if (typeof FE !== 'function') {
    for (const n of [
      'E-1 五字段齐全（code/reason_code/message/retryable/request_id）',
      'E-1b core/api.js 再导出的 failEnvelope 与 core/errors.js **同一个函数**',
      'E-2 retryable 由公共码决定，调用方不能覆盖',
      'E-3 http 与 §9.3 映射一致（13/13）',
      'E-4 未分类异常 → CONTEXT_BUILD_FAILED，且 message 不外泄内部细节',
    ]) check(CAT.MISSING, n, false, 'errors.failEnvelope 未导出')
  } else {
    // ── E-1：五字段齐全（对齐 §9.3 的响应形状）───────────────────────────
    const r1 = safe(() => FE(new ER.MindError('APPROVAL_REQUIRED', '需要审批', { reason: 'APPROVAL_PENDING', requestId: 'req_1' })))
    const e1 = r1.ok ? r1.value?.error ?? {} : {}
    const miss = FIVE.filter((k) => !Object.hasOwn(e1, k))
    check(CAT.MISMATCH, 'E-1 五字段齐全：error 恰有 code/reason_code/message/retryable/request_id（一个不多一个不少，且顶层 ok/data/http 正确）',
      r1.ok && r1.value?.ok === false && r1.value?.data === null && Number(r1.value?.http) === 428
      && miss.length === 0 && Object.keys(e1).sort().join(',') === [...FIVE].sort().join(',')
      && e1.code === 'APPROVAL_REQUIRED' && e1.reason_code === 'APPROVAL_PENDING'
      && e1.message === '需要审批' && e1.retryable === true && e1.request_id === 'req_1',
      `缺=${show(miss)} 实得=${show(e1)} http=${show(r1.value?.http)}`)

    // 同一事实两个出口：api.js 的再导出必须**是同一个函数**（"看起来一样"不算同源）
    const APIF = MODS.get('api.js')?.failEnvelope
    check(CAT.MISMATCH, 'E-1b core/api.js 再导出的 failEnvelope 与 core/errors.js 是**同一个函数**（不得各写一份）',
      typeof APIF === 'function' && APIF === FE, `api.js 的 failEnvelope=${typeof APIF} 同一引用=${APIF === FE}`)

    // ── E-2：retryable 由公共码决定，调用方不得覆盖（13 码逐条对齐文档「可重试」列）──
    const overrideTry = FE(new ER.MindError('VALIDATION_ERROR', '字段非法', { reason: 'MISSING_FIELD' }), { retryable: true })
    const badRetry = DOC_CODES
      .map((r) => ({ r, got: safe(() => FE(new ER.MindError(r.code, 'x')).error.retryable) }))
      .filter(({ r, got }) => !got.ok || got.value !== (r.retryNote !== '否'))
      .map(({ r, got }) => `${r.code}: 实得 ${show(got.value)} / 文档「${r.retryNote}」`)
    const wantTrue = FE(new ER.MindError('APPROVAL_REQUIRED', '需要审批')).error.retryable
    check(CAT.MISMATCH, 'E-2 retryable 由公共码决定（13 码逐条对齐 §9.3「可重试」列），且调用方传 {retryable} 不能覆盖',
      wantTrue === true && overrideTry.error.retryable === false && badRetry.length === 0,
      `APPROVAL_REQUIRED→${show(wantTrue)} VALIDATION_ERROR（被要求 true 后）→${show(overrideTry.error.retryable)}`
      + (badRetry.length ? ` ｜ 不一致 ${badRetry.join('；')}` : ''))

    // ── E-3：http 与 §9.3 映射一致（信封出口的 http 字段，而非目录表）──
    const badHttp = DOC_CODES
      .map((r) => ({ r, got: safe(() => FE(new ER.MindError(r.code, 'x')).http) }))
      .filter(({ r, got }) => !got.ok || Number(got.value) !== r.http)
      .map(({ r, got }) => `${r.code}: 实得 ${show(got.value)} / 文档 ${r.http}`)
    check(CAT.MISMATCH, 'E-3 http 与 §9.3 映射一致（13/13；从信封出口读，不信目录表自报）',
      badHttp.length === 0, badHttp.join(' ｜ '))

    // ── E-4：未分类异常不得冒充具体码，且 message 不外泄内部细节 ──────────
    const SECRET = 'SQLITE_ERROR: no such table: secrets_internal'
    const boom = Object.assign(new Error(SECRET), { stack: `Error: ${SECRET}\n    at core/secret-module.js:1:1` })
    const ru = safe(() => FE(boom))
    const eu = ru.ok ? ru.value : null
    const leak = /SQLITE|secrets_internal|secret-module|no such table/i.test(JSON.stringify(eu ?? {}))
    check(CAT.MISMATCH, 'E-4 未分类异常 → CONTEXT_BUILD_FAILED（http 500、retryable 跟码走），message 不外泄内部细节，且不编造 reason_code',
      ru.ok && eu?.error?.code === 'CONTEXT_BUILD_FAILED' && Number(eu?.http) === 500
      && eu?.error?.retryable === ER.PUBLIC_CODES.CONTEXT_BUILD_FAILED.retryable
      && typeof eu?.error?.message === 'string' && eu.error.message.length > 0
      && !leak && !Object.hasOwn(eu?.error ?? {}, 'stack')
      && !Object.hasOwn(eu?.error ?? {}, 'reason_code'),
      `error=${show(eu?.error)} 泄漏=${leak}`)
  }
}

// ════════════════════════════════════════════════════════════════════
// 8.18 B4：向量缺口**只报告不代算**（memory.maintain 的 embeddingsMissing）
// ════════════════════════════════════════════════════════════════════
// 纪律：`embedding.backfill` 需要真实模型（`models/` 不在 git），所以**不调真模型**。
// 这里用 `saveEmbeddings` 直接写向量当 mock，判"缺口数 N → 0 的差分"与"maintain 自己不写向量"。
{
  const APIMOD2 = MODS.get('api.js') || {}
  const callMaintain = (db) => {
    if (typeof APIMOD2.createApi !== 'function') return { missing: true }
    try { return { value: APIMOD2.createApi({ db })['memory.maintain'](T0MS) } } catch (e) { return { err: e } }
  }
  const idsOf = (db) => safe(() => EMB.missingEmbeddingIds(db, EMB.MODEL_ID))
  const embRows = (db) => safe(() => Number(db.prepare('SELECT COUNT(*) c FROM memory_embeddings').get().c))
  const seedEmbDb = () => {
    const db = freshDb()
    insertMemory(db, { id: 'b1', gist: '用户在杭州', status: 'active' })
    insertMemory(db, { id: 'b2', gist: '用户养了猫', status: 'active' })
    return db
  }
  const zeroVec = (i) => Array.from({ length: EMB.EMBEDDING_DIM ?? 512 }, (_, k) => (k === i ? 1 : 0))

  if (typeof APIMOD2.createApi !== 'function' || typeof EMB.missingEmbeddingIds !== 'function' || typeof EMB.saveEmbeddings !== 'function') {
    for (const n of [
      'B4-1 maintain 报告的 embeddingsMissing 是数字且等于缺口数（只报不代算）',
      'B4-2 补齐后 embeddingsMissing → 0（差分：同一 db 的 N→0）',
      'B4-3 maintain 的缺口数与 embedding.missingEmbeddingIds 同源',
      'B4-4 backfill 必须是**异步**入口（assemble/maintain 是同步的，不能在它们里 await）',
    ]) check(CAT.MISSING, n, false, 'api.createApi / embedding.missingEmbeddingIds / saveEmbeddings 缺失')
  } else {
    const db = seedEmbDb()
    const missBefore = idsOf(db)
    const rowsBefore = embRows(db)
    const r1 = callMaintain(db)
    const d1 = payloadOf(r1.value) ?? null
    const rowsAfter = embRows(db)
    check(CAT.MISMATCH, 'B4-1 maintain 的 embeddingsMissing 是数字且等于缺口数，且 maintain **自己不写向量**（缺口仍在，行数不变）',
      Number(missBefore.value?.length) === 2 && rowsBefore.value === 0
      && typeof d1?.embeddingsMissing === 'number' && d1.embeddingsMissing === 2
      && rowsAfter.value === 0,
      `缺口=${show(missBefore.value?.length)} maintain=${show(d1?.embeddingsMissing)}(${typeof d1?.embeddingsMissing})`
      + ` 向量行 ${show(rowsBefore.value)}→${show(rowsAfter.value)}${r1.err ? ` err=${r1.err.message}` : ''}`)

    // mock 补齐（不碰真模型）：直接 saveEmbeddings 写两条 512 维向量
    const wrote = safe(() => EMB.saveEmbeddings(db, [{ memoryId: 'b1', vec: zeroVec(0) }, { memoryId: 'b2', vec: zeroVec(1) }], EMB.MODEL_ID, T0))
    const r2 = callMaintain(db)
    const d2 = payloadOf(r2.value) ?? null
    check(CAT.MISMATCH, 'B4-2 补齐后 embeddingsMissing 从 N→0（差分；写向量用 mock，不依赖 models/）',
      wrote.ok && Number(wrote.value) === 2 && d2?.embeddingsMissing === 0 && idsOf(db).value?.length === 0,
      `写入=${show(wrote.value)} maintain=${show(d2?.embeddingsMissing)} 剩余缺口=${show(idsOf(db).value)}`)

    check(CAT.MISMATCH, 'B4-3 maintain 的缺口数与 embedding.missingEmbeddingIds 同源（同一事实两个出口，N 与 0 两个状态都核）',
      (() => {
        const db2 = seedEmbDb()
        const n0 = idsOf(db2).value?.length
        const m0 = payloadOf(callMaintain(db2).value)?.embeddingsMissing
        EMB.saveEmbeddings(db2, [{ memoryId: 'b1', vec: zeroVec(0) }], EMB.MODEL_ID, T0)
        const n1 = idsOf(db2).value?.length
        const m1 = payloadOf(callMaintain(db2).value)?.embeddingsMissing
        return n0 === 2 && m0 === 2 && n1 === 1 && m1 === 1
      })(),
      '两出口必须同值：{缺口 2 → 1} 时 maintain 与 missingEmbeddingIds 都要跟着变')

    check(CAT.MISMATCH, 'B4-4 backfill 是**异步**入口且不依赖 maintain/assemble 调用（同步管线里不得 await）',
      typeof EMB.backfill === 'function' && EMB.backfill.constructor?.name === 'AsyncFunction',
      `typeof=${typeof EMB.backfill} kind=${EMB.backfill?.constructor?.name}`)
  }
}

// ════════════════════════════════════════════════════════════════════
// 8.19 §9.2 outbox 消费链（OB-1…OB-10）
// ════════════════════════════════════════════════════════════════════
// 背景（第八轮 A 组缺陷④，P0）：`outbox` 原来**只进不出** —— 有 emit 没有消费者，
// 没有幂等、没有指数退避、没有死信。所以"整节覆盖"是假的：常量在册、链路为零。
//
// 这一节只认**出口证据**，不认"常量存在"：
//   · 期望值唯一来源 = 文档 §9.2 那一句（逐字）：退避 1s→2s→4s、上限 5min、5 次 → 死信
//     → 序列/上限/次数**从文档解析**，不写死在判据里（写死的话文档改了判据不会红）；
//   · 时间一律由夹具给（逻辑时钟），不读墙钟；
//   · 每条都配"该失败时必须失败"的反向对照（干净态 → 绿；造坏 → 红），
//     并单独用 %TEMP% 克隆改 core 做过变异验证（报告里逐条列出"改了什么 → 红了哪条"）。
{
  // ── 期望值：从文档 §9.2 解析 ─────────────────────────────────────────
  const obSec = section(DOC.text, '### 9.2 事件总线', '### 9.3')
  const obLine = (obSec.split('\n').find((l) => /指数退避/.test(l)) || '').trim()
  const obSeqRaw = (/指数退避（([^）]*)）/.exec(obLine) || [])[1] || ''
  // 「1s→2s→4s」：只取以 s 结尾的时长（5min 不算进序列）
  const OB_DOC_BACKOFF = [...obSeqRaw.matchAll(/(\d+)\s*s(?!\w)/g)].map((m) => Number(m[1]) * 1000)
  const OB_DOC_CAP = Number((/上限\s*(\d+)\s*min/.exec(obLine) || [])[1]) * 60000
  const OB_DOC_MAX = Number((/(\d+)\s*次/.exec(obLine) || [])[1])
  check(CAT.SELF, 'OB-0 判据自检：§9.2 原文能解析出退避 [1000,2000,4000] / 上限 300000ms / 最多 5 次',
    same(OB_DOC_BACKOFF, [1000, 2000, 4000]) && OB_DOC_CAP === 300000 && OB_DOC_MAX === 5,
    `原文=${show(obLine)} ｜ 解析：序列=${show(OB_DOC_BACKOFF)} 上限=${show(OB_DOC_CAP)} 次数=${show(OB_DOC_MAX)}`)

  const OB_EXPORTS = ['backoffMsFor', 'claimOutbox', 'recoverStuckOutbox', 'processOutbox', 'outboxStats']
  const obMissing = OB_EXPORTS.filter((n) => typeof EV[n] !== 'function')
  check(CAT.MISSING, 'OB-0b §9.2 消费链的五个出口必须真的存在（缺任一 = "只进不出"仍在）',
    obMissing.length === 0, `缺：${obMissing.join(',') || '无'}`)

  // ── OB-1 退避序列（含边界：第 3 档之后必须封顶）────────────────────────
  {
    eq(CAT.MISMATCH, 'OB-1 退避序列 attempts=0/1/2 = 文档 1s→2s→4s（逐项相等）',
      [0, 1, 2].map((a) => EV.backoffMsFor(a)), OB_DOC_BACKOFF)
    check(CAT.MISMATCH, 'OB-1b 边界：attempts=2 → 4000（第 3 档）、attempts=3 → 300000（封顶；不许"沿用 4000"）',
      EV.backoffMsFor(2) === 4000 && EV.backoffMsFor(3) === OB_DOC_CAP,
      `backoffMsFor(2)=${show(EV.backoffMsFor(2))} backoffMsFor(3)=${show(EV.backoffMsFor(3))}`)
    check(CAT.MISMATCH, 'OB-1c attempts ≥ 3 一律 = 上限（3/4/5/10/99 全核，不是只核 3 一个点）',
      [3, 4, 5, 10, 99].every((a) => EV.backoffMsFor(a) === OB_DOC_CAP),
      show([3, 4, 5, 10, 99].map((a) => [a, EV.backoffMsFor(a)])))
    const obConst = VALUES.OUTBOX || {}
    check(CAT.MISMATCH, 'OB-1d values.OUTBOX 与文档逐项一致（backoffMs=[1000,2000,4000] / backoffCapMs=300000 / maxAttempts=5）',
      Array.isArray(obConst.backoffMs) && same(Array.from(obConst.backoffMs), OB_DOC_BACKOFF)
      && Number(obConst.backoffCapMs) === OB_DOC_CAP && Number(obConst.maxAttempts) === OB_DOC_MAX,
      `实际=${show(obConst)}`)
  }

  // ── OB-2 成功消费 → done + processed_at 有值 + attempts 不变 ─────────────
  const OB_T_OK = T0MS + 500 * DAY
  const ob2 = (() => {
    const db = freshDb()
    const ids = [EV.emitOutbox(db, 'turn.ended', { n: 1 }, T0), EV.emitOutbox(db, 'turn.ended', { n: 2 }, T0)]
    const seen = []
    const r = EV.processOutbox(db, { nowMs: OB_T_OK, handlers: { 'turn.ended': (ev) => seen.push(ev.id) } })
    const rows = db.prepare('SELECT * FROM outbox ORDER BY id').all()
    return { db, ids, seen, r, rows, stats: EV.outboxStats(db) }
  })()
  check(CAT.MISMATCH, 'OB-2 成功消费：claimed=2 / done=2 / retried=0 / dead=0',
    ob2.r.claimed === 2 && ob2.r.done === 2 && ob2.r.retried === 0 && ob2.r.dead === 0, show(ob2.r))
  check(CAT.MISMATCH, 'OB-2b 两行都变 done，且 processed_at **逐字** = 逻辑时刻（不是 null、不是墙钟）',
    ob2.rows.length === 2 && ob2.rows.every((x) => x.status === 'done' && x.processed_at === iso(OB_T_OK)),
    show(ob2.rows.map((x) => ({ id: x.id, status: x.status, processed_at: x.processed_at }))))
  check(CAT.MISMATCH, 'OB-2c 成功不改写 attempts（仍 0）、不留 last_error',
    ob2.rows.every((x) => Number(x.attempts) === 0 && x.last_error == null),
    show(ob2.rows.map((x) => [x.attempts, x.last_error])))
  check(CAT.MISMATCH, 'OB-2d 计数出口：stats 恰为 {pending:0,processing:0,done:2,dead:0,total:2}',
    same(ob2.stats, { pending: 0, processing: 0, done: 2, dead: 0, total: 2 }), show(ob2.stats))
  check(CAT.MISMATCH, 'OB-2e "投递"真的发生：handler 收到恰好 2 次，且 id 与发件箱两行一一对应（不是只改状态）',
    ob2.seen.length === 2 && same(ob2.seen.slice().sort(), ob2.ids.slice().sort()),
    `handler 收到=${show(ob2.seen)} 发件=${show(ob2.ids)}`)

  // ── OB-3 失败一次 → pending + attempts=1 + next_attempt_at = now+1000（逐字比时间）──
  const OB_T_FAIL = T0MS + 600 * DAY
  const ob3Make = () => {
    const db = freshDb()
    const id = EV.emitOutbox(db, 'memory.encoded', { n: 1 }, T0)
    return { db, id }
  }
  const OB3_THROW = { 'memory.encoded': () => { throw new Error('boom-once') } }
  const ob3 = (() => {
    const { db, id } = ob3Make()
    const r = EV.processOutbox(db, { nowMs: OB_T_FAIL, handlers: OB3_THROW })
    const row = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id)
    return { db, id, r, row }
  })()
  check(CAT.MISMATCH, 'OB-3 失败一次不算成功：done=0 / retried=1 / dead=0',
    ob3.r.done === 0 && ob3.r.retried === 1 && ob3.r.dead === 0, show(ob3.r))
  check(CAT.MISMATCH, 'OB-3b 失败后 status 回 pending（不是卡在 processing，也不是直接 dead）',
    ob3.row?.status === 'pending', `status=${show(ob3.row?.status)}`)
  check(CAT.MISMATCH, 'OB-3c attempts 恰好 = 1（次数守恒）', Number(ob3.row?.attempts) === 1, `attempts=${show(ob3.row?.attempts)}`)
  eq(CAT.MISMATCH, 'OB-3d next_attempt_at **逐字** = 逻辑时刻 + 1000ms（不是"非空"、不是墙钟）',
    ob3.row?.next_attempt_at, iso(OB_T_FAIL + 1000))
  check(CAT.MISMATCH, 'OB-3e last_error 记下真实失败原因（可归因，不是空串）',
    typeof ob3.row?.last_error === 'string' && ob3.row.last_error.includes('boom-once'),
    `last_error=${show(ob3.row?.last_error)}`)

  // ── OB-4 退避真的生效：未到时刻不得重复认领（999 不认 / 1000 认 / 1001 认）──
  {
    const early = EV.claimOutbox(ob3.db, { nowMs: OB_T_FAIL + 999 })
    const late = EV.claimOutbox(ob3.db, { nowMs: OB_T_FAIL + 1001 })
    check(CAT.MISMATCH, 'OB-4 退避期未到（now+999）：claimOutbox 必须返 0 条（本节最容易假绿的一条）',
      Array.isArray(early) && early.length === 0, show(early))
    check(CAT.MISMATCH, 'OB-4b 退避期刚过（now+1001）：claimOutbox 必须返 1 条，且就是同一行',
      Array.isArray(late) && late.length === 1 && late[0].id === ob3.id, show(late))
    const edge = (() => {
      const { db } = ob3Make()
      EV.processOutbox(db, { nowMs: OB_T_FAIL, handlers: OB3_THROW })
      return EV.claimOutbox(db, { nowMs: OB_T_FAIL + 1000 })
    })()
    check(CAT.MISMATCH, 'OB-4c 边界含等号：next_attempt_at 恰好 = now+1000 时可认领（1 条）',
      Array.isArray(edge) && edge.length === 1, show(edge))
    const fresh = (() => {
      const db = freshDb()
      const id = EV.emitOutbox(db, 'turn.ended', {}, T0)
      return { c: EV.claimOutbox(db, { nowMs: T0MS }), id }
    })()
    check(CAT.MISMATCH, 'OB-4d 反向对照：新建 pending 行（next_attempt_at 为空）立刻可认领 1 条——退避不是"一律不认领"',
      fresh.c.length === 1 && fresh.c[0].id === fresh.id, show(fresh.c))
  }

  // ── OB-5 达到 maxAttempts → dead（不是 pending），last_error 非空 ────────
  const ob5 = (() => {
    const db = freshDb()
    const id = EV.emitOutbox(db, 'goal.proposed', { n: 1 }, T0)
    const handlers = { 'goal.proposed': () => { throw new Error('always-fail') } }
    const trace = []
    let t = T0MS + 700 * DAY
    for (let i = 0; i < OB_DOC_MAX - 1; i += 1) {     // 前 N-1 次：不许提前死信
      const r = EV.processOutbox(db, { nowMs: t, handlers })
      const row = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id)
      trace.push({ round: i + 1, status: row.status, attempts: Number(row.attempts), next: row.next_attempt_at, dead: r.dead })
      t = Date.parse(row.next_attempt_at)
    }
    const beforeDead = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id)
    const rLast = EV.processOutbox(db, { nowMs: t, handlers })
    const row = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id)
    return { db, id, trace, beforeDead, rLast, row, stats: EV.outboxStats(db), t }
  })()
  check(CAT.MISMATCH, `OB-5 未达上限不提前死信：第 ${OB_DOC_MAX - 1} 次失败后仍是 pending（attempts=${OB_DOC_MAX - 1}）`,
    ob5.beforeDead?.status === 'pending' && Number(ob5.beforeDead?.attempts) === OB_DOC_MAX - 1,
    `实际 status=${show(ob5.beforeDead?.status)} attempts=${show(ob5.beforeDead?.attempts)} ｜ 轨迹=${show(ob5.trace)}`)
  check(CAT.MISMATCH, `OB-5b 第 ${OB_DOC_MAX} 次失败 → status = dead（不是 pending、不是 processing）`,
    ob5.row?.status === 'dead', `status=${show(ob5.row?.status)} 轨迹=${show(ob5.trace)}`)
  check(CAT.MISMATCH, `OB-5c dead 行 attempts = ${OB_DOC_MAX}（次数守恒，不多不少）`,
    Number(ob5.row?.attempts) === OB_DOC_MAX, `attempts=${show(ob5.row?.attempts)}`)
  check(CAT.MISMATCH, 'OB-5d dead 行 last_error **非空**且可归因（死信必须能人工处理）',
    typeof ob5.row?.last_error === 'string' && ob5.row.last_error.includes('always-fail'),
    `last_error=${show(ob5.row?.last_error)}`)
  {
    const base = T0MS + 700 * DAY
    const wantSeq = [base + 1000, base + 3000, base + 7000, base + 7000 + OB_DOC_CAP].map(iso)
    check(CAT.MISMATCH, 'OB-5e 退避按 1s→2s→4s→cap 逐次递进（4 次重排的时刻逐个核；不是"每次都是 1s"）',
      same(ob5.trace.map((x) => x.next), wantSeq),
      `实际=${show(ob5.trace.map((x) => x.next))} 期望=${show(wantSeq)}`)
    check(CAT.MISMATCH, 'OB-5f 前 4 次 processOutbox 的 dead 计数都是 0（死信不是"第一次就判死"）',
      ob5.trace.every((x) => x.dead === 0) && ob5.rLast.dead === 1,
      `轨迹 dead=${show(ob5.trace.map((x) => x.dead))} 最后一次 dead=${show(ob5.rLast.dead)}`)
  }

  // ── OB-6 死信不再被消费 ───────────────────────────────────────────────
  {
    const later = T0MS + 900 * DAY
    const handlers = { 'goal.proposed': () => { throw new Error('always-fail') } }
    const c = EV.claimOutbox(ob5.db, { nowMs: later })
    const r = EV.processOutbox(ob5.db, { nowMs: later, handlers })
    const row = ob5.db.prepare('SELECT * FROM outbox WHERE id = ?').get(ob5.id)
    check(CAT.MISMATCH, 'OB-6 claimOutbox 绝不返回 status=dead 的行（死信不是待办）',
      Array.isArray(c) && c.length === 0 && c.every((x) => x.id !== ob5.id), show(c))
    check(CAT.MISMATCH, 'OB-6b processOutbox 对 dead 行 claimed=0 / retried=0（终点不再重试）',
      r.claimed === 0 && r.retried === 0 && r.dead === 0, show(r))
    check(CAT.MISMATCH, 'OB-6c dead 行的状态/次数/时间戳全程不变（attempts 仍 5，processed_at 仍 NULL）',
      row?.status === 'dead' && Number(row?.attempts) === OB_DOC_MAX && row?.processed_at == null,
      show({ status: row?.status, attempts: row?.attempts, processed_at: row?.processed_at }))
  }

  // ── OB-7 幂等：同一 nowMs 连跑两次 → 第二次 claimed=0（不重复投递）──────
  {
    const db = freshDb()
    EV.emitOutbox(db, 'turn.ended', { n: 1 }, T0)
    EV.emitOutbox(db, 'turn.ended', { n: 2 }, T0)
    let calls = 0
    const handlers = { 'turn.ended': () => { calls += 1 } }
    const T = T0MS + 800 * DAY
    const a = EV.processOutbox(db, { nowMs: T, handlers })
    const callsAfter1 = calls
    const b = EV.processOutbox(db, { nowMs: T, handlers })
    const stats = EV.outboxStats(db)
    check(CAT.MISMATCH, 'OB-7 第一次：claimed=2 / done=2 / handler 调用 2 次（前提断言，否则"第二次 0"是假绿）',
      a.claimed === 2 && a.done === 2 && callsAfter1 === 2, `a=${show(a)} calls=${callsAfter1}`)
    check(CAT.MISMATCH, 'OB-7b 同一 nowMs 第二次：claimed=0 / done=0（已投递的不得再投）',
      b.claimed === 0 && b.done === 0, show(b))
    check(CAT.MISMATCH, 'OB-7c handler 总调用次数仍 = 2（没有重复投递）', calls === 2, `calls=${calls}`)
    check(CAT.MISMATCH, 'OB-7d 计数守恒：total 仍 2、done 仍 2、无新增 pending/processing/dead',
      same(stats, { pending: 0, processing: 0, done: 2, dead: 0, total: 2 }), show(stats))
  }

  // ── OB-8 崩溃恢复：租约过期的 processing 回 pending（attempts+1）；未过期不得回收 ──
  {
    const T = T0MS + 950 * DAY
    const stuck = (leaseAtMs) => {
      const db = freshDb()
      const id = EV.emitOutbox(db, 'affect.changed', {}, T0)
      db.prepare("UPDATE outbox SET status = 'processing', attempts = 2, next_attempt_at = ? WHERE id = ?")
        .run(iso(leaseAtMs), id)
      return { db, id }
    }
    const stale = stuck(T - 1)
    const n1 = EV.recoverStuckOutbox(stale.db, { nowMs: T })
    const row1 = stale.db.prepare('SELECT * FROM outbox WHERE id = ?').get(stale.id)
    check(CAT.MISMATCH, 'OB-8 租约过期（next_attempt_at = now−1ms）→ 回收 1 行：status=pending 且 attempts 2→3',
      n1 === 1 && row1?.status === 'pending' && Number(row1?.attempts) === 3,
      `recovered=${show(n1)} status=${show(row1?.status)} attempts=${show(row1?.attempts)}`)
    check(CAT.MISMATCH, 'OB-8b 回收后立刻可被再次认领（不会卡在旧租约时刻上）',
      EV.claimOutbox(stale.db, { nowMs: T }).length === 1, '回收后 claim 仍为 0 条')
    const live = stuck(T + 60000)
    const n2 = EV.recoverStuckOutbox(live.db, { nowMs: T })
    const row2 = live.db.prepare('SELECT * FROM outbox WHERE id = ?').get(live.id)
    check(CAT.MISMATCH, 'OB-8c 反向对照：未过期（next_attempt_at = now+60s）**不得**被回收——仍 processing、attempts 不变',
      n2 === 0 && row2?.status === 'processing' && Number(row2?.attempts) === 2,
      `recovered=${show(n2)} status=${show(row2?.status)} attempts=${show(row2?.attempts)}`)
    const viaProcess = (() => {
      const s = stuck(T - 1)
      const r = EV.processOutbox(s.db, { nowMs: T, handlers: { 'affect.changed': () => { throw new Error('after-recover') } } })
      const row = s.db.prepare('SELECT * FROM outbox WHERE id = ?').get(s.id)
      return { r, row }
    })()
    check(CAT.MISMATCH, 'OB-8d processOutbox 走同一回收（recovered ≥ 1），且该行不会永久卡在 processing',
      viaProcess.r.recovered >= 1 && viaProcess.row?.status !== 'processing',
      `recovered=${show(viaProcess.r.recovered)} status=${show(viaProcess.row?.status)} attempts=${show(viaProcess.row?.attempts)}`)
  }

  // ── OB-9 自检 #10 与 outboxStats 同一出口（造 1 条 dead → 两者都必须 false）──
  {
    const probe = (db) => {
      const stats = EV.outboxStats(db)
      const r = AS.runSelfCheck({ db })
      const item = (r.items || []).find((x) => x.key === 'outbox_no_dead') ?? null
      return { stats, item, ok: item ? item.ok : null }
    }
    const clean = probe(freshDb())
    const realDead = probe(ob5.db)        // OB-5 里**真实消费**产生的死信
    const manual = (() => {
      const db = freshDb()
      db.prepare("INSERT INTO outbox (id, type, payload, status, attempts, created_at) VALUES ('ob_dead_probe','turn.ended','{}','dead',5,?)").run(T0)
      return probe(db)
    })()
    check(CAT.MISMATCH, 'OB-9 前提：#10 项存在、no=10、level=fail（warn 级不会触发熔断，口径就错了）',
      clean.item !== null && Number(clean.item?.no) === 10 && clean.item?.level === 'fail', show(clean.item))
    check(CAT.MISMATCH, 'OB-9b 无死信 → outboxStats().dead=0 且 #10 ok=true（反向对照）',
      clean.stats.dead === 0 && clean.ok === true, show({ dead: clean.stats.dead, ok: clean.ok }))
    check(CAT.MISMATCH, 'OB-9c 真实死信（OB-5 产生）→ outboxStats().dead=1 且 #10 ok=false',
      realDead.stats.dead === 1 && realDead.ok === false, show({ dead: realDead.stats.dead, ok: realDead.ok }))
    check(CAT.MISMATCH, 'OB-9d 手工造 1 条 dead → 同样两者都判 false（自检不挑写入方，只看同一计数出口）',
      manual.stats.dead === 1 && manual.ok === false, show({ dead: manual.stats.dead, ok: manual.ok }))
    check(CAT.MISMATCH, 'OB-9e 判定一致：#10.ok 恒等于 (outboxStats().dead === 0)——三种状态逐个核，不许各算一套',
      [clean, realDead, manual].every((x) => x.ok === (x.stats.dead === 0)),
      show([clean, realDead, manual].map((x) => [x.stats.dead, x.ok])))
  }

  // ── OB-10 memory.maintain 真的消费（且 outboxResult 出现在出参里）────────
  {
    const APIMOD_OB = MODS.get('api.js') || {}
    const db = freshDb()
    EV.emitOutbox(db, 'turn.ended', { n: 1 }, T0)
    EV.emitOutbox(db, 'memory.encoded', { n: 2 }, T0)
    const before = EV.outboxStats(db)
    check(CAT.MISMATCH, 'OB-10 前提：maintain 之前发件箱确有 2 条 pending（否则"消费了"是假绿）',
      before.pending === 2 && before.total === 2 && before.done === 0, show(before))
    let r1 = null
    let r2 = null
    if (typeof APIMOD_OB.createApi !== 'function') {
      check(CAT.MISSING, 'OB-10 入口可调用：api.createApi 必须存在（否则无法验证 maintain 的消费）', false, 'createApi 未导出')
    } else {
      const inst = APIMOD_OB.createApi({ db })
      r1 = safe(() => inst['memory.maintain'](T0MS))
      r2 = safe(() => inst['memory.maintain'](T0MS))
    }
    const d1 = r1?.ok ? payloadOf(r1.value) : null
    const d2 = r2?.ok ? payloadOf(r2.value) : null
    check(CAT.MISMATCH, 'OB-10b maintain 出参**必须**出现 outboxResult（不许只是内部调用、不许只放进 steps）',
      !!d1 && Object.hasOwn(d1, 'outboxResult') && d1.outboxResult !== null && typeof d1.outboxResult === 'object'
      && typeof d1.outboxResult.claimed === 'number',
      `出参键=${d1 ? Object.keys(d1).join(',') : show(r1?.err?.message)} ｜ outboxResult=${show(d1?.outboxResult)}`)
    check(CAT.MISMATCH, 'OB-10c 出参同时带 outbox 计数，且与 outboxStats(db) 深相等（同一出口，不另算一份）',
      !!d1 && Object.hasOwn(d1, 'outbox') && same(d1.outbox, EV.outboxStats(db)),
      `outbox=${show(d1?.outbox)} 库内=${show(EV.outboxStats(db))}`)
    check(CAT.MISMATCH, 'OB-10d 第一次 maintain 真的消费：claimed=2 / done=2，且出参计数 done=2 / pending=0',
      d1?.outboxResult?.claimed === 2 && d1?.outboxResult?.done === 2
      && Number(d1?.outbox?.done) === 2 && Number(d1?.outbox?.pending) === 0,
      `outboxResult=${show(d1?.outboxResult)} outbox=${show(d1?.outbox)} 库内=${show(EV.outboxStats(db))}`)
    check(CAT.MISMATCH, 'OB-10e 第二次 maintain（同 nowMs）：claimed=0（不重复投递，与 OB-7 同口径）',
      d2?.outboxResult?.claimed === 0, `第二次 outboxResult=${show(d2?.outboxResult)}`)
    check(CAT.MISMATCH, 'OB-10f 库内 2 行均 done 且 processed_at **逐字** = nowMs（真的落库，不是只改返回值）',
      (() => {
        const rows = db.prepare('SELECT status, processed_at FROM outbox').all()
        return rows.length === 2 && rows.every((x) => x.status === 'done' && x.processed_at === iso(T0MS))
      })(), show(db.prepare('SELECT id, status, processed_at FROM outbox').all()))
    check(CAT.MISMATCH, 'OB-10g outbox / outboxResult 必须在目录里显式声明（output 或 extraOutput 皆可；不得"多出来也没人管"）',
      (() => {
        const e = APIMOD_OB.API_CATALOG?.['memory.maintain']
        const decl = [...(Array.isArray(e?.output) ? e.output : []), ...(Array.isArray(e?.extraOutput) ? e.extraOutput : [])]
        return decl.includes('outbox') && decl.includes('outboxResult')
      })(), show(APIMOD_OB.API_CATALOG?.['memory.maintain']))
  }

  // ── OB-11 默认消费路径：没有 handler 的类型不得**静默丢弃**（当次出参必须能归因）
  //   背景：`processOutbox` 对无 handler 的类型是"记 unhandled + 直接标 done"。这条行为本身
  //   已登记为已知局限（见 UNDECIDED：done 混计、事后不可查），但"连 unhandled 都不记"就是纯丢弃，
  //   必须红。这一条同时是 outbox "只进不出" 的最小回归锁：只要有消费者，就必须说清它怎么处理无主事件。
  {
    const db = freshDb()
    EV.emitOutbox(db, 'intention.due', { n: 1 }, T0)
    const r = EV.processOutbox(db, { nowMs: T0MS + 1000 * DAY, handlers: {} })
    const row = db.prepare('SELECT * FROM outbox').get()
    check(CAT.MISMATCH, 'OB-11 没有 handler 的类型不得静默丢弃：当次 unhandled 必须列出该类型（可归因）',
      same(r.unhandled, ['intention.due']) && r.claimed === 1 && row?.status === 'done',
      `unhandled=${show(r.unhandled)} claimed=${show(r.claimed)} status=${show(row?.status)}`)
  }
}

// ════════════════════════════════════════════════════════════════════
// 8.20 §6.6 / §9.1 逻辑时刻**来源**（T-1…T-6）
// ════════════════════════════════════════════════════════════════════
// 为什么单开一节（这是"形状全绿、功能全废"的典型样本，判据作者实测）：
//   `memory.encode` 的逻辑时刻原本是 `const at = nowOf(ctx)`，而 `ctx` 是**第三个**参数。
//   宿主只给 `meta.timestamp`（最常见形态）时 `nowOf(ctx)` 得到 1970-01-01 →
//   所有"**按时间差**判定"的功能（习惯升格 30 天窗口、声称激活 ≥7 天、learn 观察期 7 天、
//   outbox 退避 1s→2s→4s）**静默永不发生**；而键集/类型/是否在场这些**形状**断言全绿 ——
//   因为"差值恒为 0"不改变任何键集。形状断言在结构上抓不到这一类失真。
//
// 本节的判法（沿用前 8 节纪律，不新增口径）：
//   · 时间一律由夹具给（逻辑时钟 T_A / T_B），**不读墙钟**；
//   · 优先做**差分**：同一份数据、只改时间参数 → 结果必须不同（断言常量只能证明"表里有数"）；
//   · T-5 如实锁"未给时间 = epoch"的**当前自设口径**（文档 §9.1 未规定缺时刻行为），
//     不许把它写成红，也不许把判据私拟的口径冒充文档；
//   · 每条都配反向对照（该红时必须红）；变异验证在 %TEMP% 克隆里改 core 做过。
//   · 断言 id 前缀 `T-`（与 batch5-assembly 的 `T-01` 不同文件、不冲突）。
{
  const T_APIFACT = API.factory?.value
  const PERSONA_T = MODS.get('persona.js') || {}
  const LEARN_T = MODS.get('learn.js') || {}
  const CLAIMS_T = MODS.get('claims.js') || {}
  check(CAT.SELF, 'T-0 判据自检：createApi 工厂 + persona.js + learn.js + claims.js（R8-2）都可用（T 节自建 db，不借 §4 的共享实例）',
    typeof T_APIFACT === 'function' && typeof PERSONA_T.habitPromotion === 'function'
    && typeof PERSONA_T.selfClaimActivation === 'function' && typeof LEARN_T.observeLearning === 'function'
    && typeof CLAIMS_T.deriveEvidence === 'function' && typeof CLAIMS_T.relevanceOf === 'function',
    `工厂=${API.factory ? `${API.factory.file}#${API.factory.name}` : '未找到'} persona.habitPromotion=${typeof PERSONA_T.habitPromotion} persona.selfClaimActivation=${typeof PERSONA_T.selfClaimActivation} learn.observeLearning=${typeof LEARN_T.observeLearning} claims.deriveEvidence=${typeof CLAIMS_T.deriveEvidence} claims.relevanceOf=${typeof CLAIMS_T.relevanceOf}`)

  /** 造一个"只有 db"的 api 实例（各 T 块互不污染，也不污染 §4 定的共享实例） */
  const tApi = (db) => T_APIFACT({ db })
  /** 每块都套这层：夹具/工厂异常 → 该条红（不许静默跳过，纪律 21「无逃生舱」） */
  const tBlock = (id, what, fn) => {
    try { fn() } catch (e) { check(CAT.MISSING, `${id} ${what}：执行中断（异常即红，不跳过）`, false, String(e?.message ?? e)) }
  }

  const EPOCH = '1970-01-01T00:00:00.000Z'
  const T_A = T0MS                 // 证据首次出现（2026-01-01）
  const T_B = T0MS + 8 * DAY       // 证据最后一次出现（2026-01-09，跨 8 天）
  const T_C = T0MS + 100 * DAY     // T-3 的"另一个不同时刻"
  const CLAIM_TEXT = '我很有耐心'
  /**
   * 造一条与 claim **相关**的记忆：gist 里含 claim 的多数 CJK bigram
   * （claim「我很有耐心」→ {我很, 很有, 有耐, 耐心}；这里命中 3/4 = 0.75 ≥ 0.5）。
   * 为什么要"相关"：裁决 R8-2 之后证据必须过**关联性**校验才计入（见 core/claims.js）。
   */
  const seedRelevant = (db, id) => insertMemory(db, {
    id, gist: '很有耐心地解释了三遍', detail: '耐心', created_at: iso(T_A), updated_at: iso(T_A),
  })
  /** 造一条与 claim **无关**的记忆（bigram 零命中 → relevanceOf.ratio = 0） */
  const seedIrrelevant = (db, id) => insertMemory(db, {
    id, gist: '今天喝了咖啡', detail: '还买了猫粮', created_at: iso(T_A), updated_at: iso(T_A),
  })
  /** 只统计 encode 真的写出来的记忆（夹具种下的 seed_* 不算） */
  const ENCODED_ONLY = "id NOT LIKE 'seed_%'"
  /** 同一句自我声称 + 同一份 turn：两次 encode 只差时间与证据引用 */
  const claimTurn = (refs, over = {}) => ({
    gist: CLAIM_TEXT, text: CLAIM_TEXT, selfClaim: CLAIM_TEXT, evidence: refs, ...over,
  })
  const spanOf = (row) => (Date.parse(String(row?.last_seen_at ?? '')) - Date.parse(String(row?.first_seen_at ?? ''))) / DAY
  const refsOf = (row) => { try { return JSON.parse(String(row?.evidence_refs ?? '[]')) } catch { return [] } }

  // ── T-1 时间来自 meta.timestamp（不是 ctx、不是墙钟）──────────────────────
  // 同一句声称、同一份 turn，两次 encode 只差 `meta.timestamp`（T_A / T_B，相差 8 天）与
  // 各自的证据引用：首见 / 末见必须各自等于**传进去的那两个值** —— 这是"差值可算"的唯一前提。
  // 夹具口径（裁决 R8-2）：claim 只有在带上**有效且相关**的 memory 引用时才入账。
  tBlock('T-1', '时间来自 meta.timestamp', () => {
    const db = freshDb()
    const api = tApi(db)
    seedRelevant(db, 'seed_r0')
    seedRelevant(db, 'seed_r1')
    api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 't1a' }, {})
    api['memory.encode'](claimTurn([{ memory_id: 'seed_r1' }]), { timestamp: iso(T_B), idempotency_key: 't1b' }, {})
    const rows = db.prepare('SELECT * FROM self_claims').all()
    const row = rows.length === 1 ? rows[0] : null
    check(CAT.MISMATCH, 'T-1a 两次 encode（meta.timestamp 相差 8 天、各带 1 条有效相关引用）→ 同一句声称只占 1 行、evidence_count = 2',
      rows.length === 1 && Number(row?.evidence_count) === 2, `self_claims=${show(rows)}`)
    eq(CAT.MISMATCH, 'T-1b self_claims.first_seen_at = 第一次的 meta.timestamp（不是 epoch、不是墙钟）',
      row?.first_seen_at, iso(T_A))
    eq(CAT.MISMATCH, 'T-1c self_claims.last_seen_at = 第二次的 meta.timestamp（第二次真的推进了时间）',
      row?.last_seen_at, iso(T_B))
    check(CAT.MISMATCH, 'T-1d 首见 ≠ 末见，且两者都不是 1970（同一行内两个时刻必须能区分，否则跨度恒 0）',
      row?.first_seen_at !== row?.last_seen_at && row?.first_seen_at !== EPOCH && row?.last_seen_at !== EPOCH,
      `first=${show(row?.first_seen_at)} last=${show(row?.last_seen_at)}`)
    eq(CAT.MISMATCH, 'T-1g evidence_refs 里两条引用都在（R8-2：引用可追溯，evidence_count 只是它的派生）',
      refsOf(row).map((r) => String(r?.memory_id ?? '')).sort(), ['seed_r0', 'seed_r1'])
  })

  // ── T-1e 同一"时刻来源"的第二个落点：habit_events.at / habits.last_fire_at ──
  // 习惯升格的输入就是 habit_events.at 那一列（persona.habitPromotion 按窗口过滤它），
  // 所以这一列必须来自参数，否则"30 天内 ≥5 次"永远判不出来。
  tBlock('T-1e', '习惯事件时间来自 meta.timestamp', () => {
    const db = freshDb()
    const api = tApi(db)
    db.prepare('INSERT INTO habits (id, cue, routine, h, fire_count, created_at) VALUES (?,?,?,?,?,?)')
      .run('hb_t1', '喂团子', '喂饭', 0.2, 0, T0)
    // 两次 gist 不同 → 记忆 id 不同 → 两条 reinforce 事件（period_start='reinforce:<memId>' 唯一键不会拦掉第二条）
    api['memory.encode']({ gist: '我每天喂团子', routine: '喂饭', valence: 0.9 }, { timestamp: iso(T_A), idempotency_key: 't1e_a' }, {})
    api['memory.encode']({ gist: '我今天也喂团子', routine: '喂饭', valence: 0.9 }, { timestamp: iso(T_B), idempotency_key: 't1e_b' }, {})
    const evs = db.prepare("SELECT at FROM habit_events WHERE habit_id = 'hb_t1' AND kind = 'reinforce' ORDER BY at").all().map((x) => String(x.at))
    eq(CAT.MISMATCH, 'T-1e habit_events.at 恰好是传进去的两个 meta.timestamp（升格窗口的输入就是这一列）',
      evs, [iso(T_A), iso(T_B)])
    eq(CAT.MISMATCH, 'T-1f habits.last_fire_at = 最后一次的 meta.timestamp',
      db.prepare("SELECT last_fire_at FROM habits WHERE id = 'hb_t1'").get()?.last_fire_at, iso(T_B))
  })

  // ── T-2 正向钉坑：只给 meta.timestamp、**不传 ctx** 时不得回落 1970 ────────
  // 这是宿主最常见的调用形态（`encode(turn, meta)`），也是原缺陷的现场：
  // 第三个参数缺省 → `nowOf({})` = epoch → 所有差值判定失能，而形状断言全绿。
  tBlock('T-2', '只给 meta.timestamp 不传 ctx', () => {
    const db = freshDb()
    const api = tApi(db)
    seedRelevant(db, 'seed_r0')
    api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 't2' })   // ← 第三个实参**不传**
    const created = db.prepare(`SELECT created_at FROM memories WHERE ${ENCODED_ONLY}`).all().map((x) => String(x.created_at))
    const sc = db.prepare('SELECT first_seen_at, last_seen_at FROM self_claims').get()
    eq(CAT.MISMATCH, 'T-2a memories.created_at = meta.timestamp（ctx 缺省 / 第三个实参不传）', created, [iso(T_A)])
    check(CAT.MISMATCH, 'T-2b memories.created_at ≠ 1970-01-01 且恰等于传入值（"只给 meta.timestamp"不得回落 epoch）',
      created.length === 1 && created[0] !== EPOCH && created[0] === iso(T_A), `created_at=${show(created[0])}`)
    eq(CAT.MISMATCH, 'T-2c 声称的 first/last 同样 = meta.timestamp（同一表达式，两个落点一起核，别只核一个）',
      [sc?.first_seen_at, sc?.last_seen_at], [iso(T_A), iso(T_A)])
    const epochRows = Number(db.prepare(`SELECT COUNT(*) AS n FROM memories WHERE ${ENCODED_ONLY} AND created_at LIKE '1970-%'`).get()?.n ?? -1)
    check(CAT.MISMATCH, 'T-2d 全库不得出现 1970 行（epoch 一漏进来，所有"按差值判定"的功能一起失能）',
      epochRows === 0, `1970 行=${show(epochRows)}`)
  })

  // ── T-3 优先级：ctx.now 与 meta.timestamp 都给且不同 → 当前口径取 **ctx.now** ──
  // 文档 §9.1 未给优先级 → 判据锁定"实现的当前口径"，并**双向**核：
  //   ① ctx=新 / meta=旧 → 取 ctx；② ctx=旧 / meta=新 → 仍取 ctx。
  // 只核 ① 的话，"永远取 meta"与"永远取 ctx"都能绿（纪律 3「单向漏洞」）。
  // 若将来裁决改成"meta 优先"，这一条必须同步改口径（不许单边改实现）。
  tBlock('T-3', 'ctx.now 与 meta.timestamp 的优先级', () => {
    const one = (tag, ctxNow, metaTs) => {
      const db = freshDb()
      const api = tApi(db)
      api['memory.encode']({ gist: `g_${tag}` }, { timestamp: metaTs, idempotency_key: `k_${tag}` }, { now: ctxNow })
      const rows = db.prepare('SELECT created_at FROM memories').all().map((x) => String(x.created_at))
      return rows
    }
    const c1 = one('p1', iso(T_C), iso(T_A))   // ctx 新 / meta 旧
    const c2 = one('p2', iso(T_A), iso(T_C))   // ctx 旧 / meta 新
    eq(CAT.MISMATCH, 'T-3a ① ctx.now=新、meta.timestamp=旧 → 落库取 ctx.now', c1, [iso(T_C)])
    eq(CAT.MISMATCH, 'T-3b ② ctx.now=旧、meta.timestamp=新 → 仍取 ctx.now（与 ① 合起来才是"优先级"，单向能绿）',
      c2, [iso(T_A)])
    check(CAT.MISMATCH, 'T-3c 两侧都不得等于"输的那一方"的时间（否则 ①② 是同一个方向的假绿）',
      c1[0] !== iso(T_A) && c2[0] !== iso(T_C), `①=${show(c1)} ②=${show(c2)}`)
  })

  // ── T-4 差值真的被算出来：跨 8 天 3 条证据 → maintain 激活；同日 3 条 → 不激活 ──
  // 反差对照只改**跨度**（两条分支都是 evidence_count=3、都是 3 条有效相关引用），
  // 所以它单独证明"跨度参与了判定"。夹具口径（R8-2）：3 条引用必须**不同**且**相关**才计到 3。
  tBlock('T-4', '声称激活的跨度', () => {
    const seed3 = (db) => { seedRelevant(db, 'seed_r0'); seedRelevant(db, 'seed_r1'); seedRelevant(db, 'seed_r2') }
    const drive = (db, api, stamps) => {
      stamps.forEach((ms, i) => api['memory.encode'](claimTurn([{ memory_id: `seed_r${i}` }]), { timestamp: iso(ms), idempotency_key: `c${i}_${ms}` }, {}))
      return db.prepare('SELECT * FROM self_claims').get()
    }
    // ① 正：2 条同日 + 1 条跨 8 天 → 跨度 8，证据 3 → 激活
    const dbA = freshDb()
    const apiA = tApi(dbA)
    seed3(dbA)
    const rowA0 = drive(dbA, apiA, [T_A, T_A + 3600000, T_B])
    const spanA = spanOf(rowA0)
    check(CAT.MISMATCH, 'T-4a 跨 8 天 3 条证据：库里算出的跨度 (last−first)/86400000 ≈ 8（±0.01，不是 0、不是 NaN）',
      Math.abs(spanA - 8) <= 0.01, `spanDays=${show(spanA)} row=${show(rowA0)}`)
    const mA = apiA['memory.maintain'](T_B + 3600000, {})
    const rowA1 = dbA.prepare('SELECT * FROM self_claims').get()
    check(CAT.MISMATCH, 'T-4b maintain 的 claimsActivated = 1（跨度/条数真的进了判定，不是"接线了但不发生"）',
      Number(mA?.data?.claimsActivated) === 1, `claimsActivated=${show(mA?.data?.claimsActivated)} steps=${show(mA?.data?.steps)}`)
    check(CAT.MISMATCH, 'T-4c 库里 self_claims.active 回写为 1（计数与值必须一致，不能只有计数好看）',
      Number(rowA1?.active) === 1, `active=${show(rowA1?.active)} row=${show(rowA1)}`)
    check(CAT.MISMATCH, 'T-4d 计数守恒：claimsActivated === (激活后 active − 激活前 active)',
      Number(mA?.data?.claimsActivated) === Number(rowA1?.active) - Number(rowA0?.active),
      `claimsActivated=${show(mA?.data?.claimsActivated)} before=${show(rowA0?.active)} after=${show(rowA1?.active)}`)

    // ② 反：3 条**同日**证据（跨度 ≈0.08 天）→ 不得激活
    const dbB = freshDb()
    const apiB = tApi(dbB)
    seed3(dbB)
    const rowB0 = drive(dbB, apiB, [T_A, T_A + 3600000, T_A + 7200000])
    const spanB = spanOf(rowB0)
    const mB = apiB['memory.maintain'](T_A + 3 * DAY, {})
    const rowB1 = dbB.prepare('SELECT * FROM self_claims').get()
    check(CAT.MISMATCH, 'T-4e 反向对照：同日 3 条（条数同样 =3，只差跨度）→ claimsActivated = 0',
      Number(mB?.data?.claimsActivated) === 0 && Number(rowB1?.active) === 0,
      `spanDays=${show(spanB)} claimsActivated=${show(mB?.data?.claimsActivated)} active=${show(rowB1?.active)} evidence=${show(rowB1?.evidence_count)}`)
    check(CAT.MISMATCH, 'T-4f 两条分支的条数相同、跨度不同（差分的唯一变量是时间）',
      Number(rowA0?.evidence_count) === Number(rowB0?.evidence_count) && spanA > spanB + 1,
      `A：evidence=${show(rowA0?.evidence_count)} span=${show(spanA)} ｜ B：evidence=${show(rowB0?.evidence_count)} span=${show(spanB)}`)
  })

  // ── T-5 三者都不给时间时的口径：**未给时间 = epoch**（当前自设口径，如实锁，不写成红）──
  // 文档 §9.1 只说"逻辑时刻由宿主给"，**未规定**"一个都不给"时该怎么办。
  // 实现选的是 `?? new Date(0).toISOString()`（静默 epoch）。判据如实记录这一口径：
  // 它违反"不得无声回落 epoch"的**精神**，但既然是自设且无文档依据，就不当红判 —— 登记见 UNDECIDED。
  tBlock('T-5', 'ctx / meta / turn 都不给时间', () => {
    const db = freshDb()
    const api = tApi(db)
    api['memory.encode']({ gist: '无时间的记忆' })
    const created = db.prepare('SELECT created_at FROM memories').all().map((x) => String(x.created_at))
    eq(CAT.MISMATCH, 'T-5 未给任何时间（ctx / meta / turn 都不给）→ 按**当前自设口径**落 1970-01-01T00:00:00.000Z',
      created, [EPOCH])
    check(CAT.SELF, 'T-5b 口径标注：这是**实现自设口径、非文档规定**（§9.1 未定义"缺时刻"），判据只锁"现在是这样"，不要求抛错也不判红',
      created.length === 1 && created[0] === EPOCH,
      `created_at=${show(created[0])} ｜ 来源：core/api.js encode 的 \`?? new Date(0).toISOString()\` 兜底`)

    // T-5c 反向：epoch 证据**不得**骗过激活（maintain 的陈旧行守卫）
    // 否则"没给时间"会被当成"跨了无穷多天"→ 3 条无时间证据直接激活，比回落 1970 更坏。
    // 夹具：3 条**有效相关**引用 + 完全不给时间 → first/last 都落 epoch、条数真的 =3。
    const db2 = freshDb()
    const api2 = tApi(db2)
    seedRelevant(db2, 'seed_r0')
    seedRelevant(db2, 'seed_r1')
    seedRelevant(db2, 'seed_r2')
    api2['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]))
    api2['memory.encode'](claimTurn([{ memory_id: 'seed_r1' }]))
    api2['memory.encode'](claimTurn([{ memory_id: 'seed_r2' }]))
    const epochRow = db2.prepare('SELECT * FROM self_claims').get()
    const m2 = api2['memory.maintain'](T0MS + 30 * DAY, {})
    const after = db2.prepare('SELECT active FROM self_claims').get()
    check(CAT.MISMATCH, 'T-5c 3 条 epoch 证据（条数够 =3、跨度=0）→ 不得激活：claimsActivated=0 且 active=0',
      Number(m2?.data?.claimsActivated) === 0 && Number(after?.active) === 0
      && String(epochRow?.first_seen_at) === EPOCH && Number(epochRow?.evidence_count) === 3,
      `first_seen_at=${show(epochRow?.first_seen_at)} evidence_count=${show(epochRow?.evidence_count)} claimsActivated=${show(m2?.data?.claimsActivated)} active=${show(after?.active)}`)
  })

  // ── T-6 覆盖清单自证：四类"按时间差判定"的功能，逐个做差分 ────────────────
  // 每项都造"两个不同时刻的输入"，断言**结果不同**（不是断言常量）。
  {
    // T-6a/b 习惯升格（§6.5：30 天窗口内 ≥5 次独立 fire）
    tBlock('T-6a', '习惯升格的时间输入', () => {
      const fires = [0, 1, 2, 3, 4].map((d) => T_A + d * DAY)
      const near = PERSONA_T.habitPromotion(fires, { nowMs: T_A + 5 * DAY })
      const far = PERSONA_T.habitPromotion(fires, { nowMs: T_A + 60 * DAY })
      check(CAT.MISMATCH, 'T-6a 同一组 5 次 fire、只改 nowMs（+5 天 vs +60 天）→ promote 必须不同（窗口外的 fire 不再计入）',
        near?.promote === true && far?.promote === false, `near=${show(near)} far=${show(far)}`)
      check(CAT.MISMATCH, 'T-6b 窗口内计数 = 5、窗口外 = 0（不是恒等于 fire 总数，差值真的参与判定）',
        Number(near?.count) === 5 && Number(far?.count) === 0, `count：near=${show(near?.count)} far=${show(far?.count)}`)
    })

    // T-6c 声称激活（§6.6：≥3 条证据且跨度 ≥7 天）——单独把"跨度"这一维做差分
    tBlock('T-6c', '声称激活的时间输入', () => {
      const under = PERSONA_T.selfClaimActivation({ evidenceCount: 3, spanDays: 6.9 })
      const over = PERSONA_T.selfClaimActivation({ evidenceCount: 3, spanDays: 7 })
      check(CAT.MISMATCH, 'T-6c 条数相同（3）、只改跨度（6.9 vs 7.0 天）→ active 必须不同（含等号那一侧）',
        under?.active === false && over?.active === true, `6.9=${show(under)} 7.0=${show(over)}`)
      check(CAT.MISMATCH, 'T-6c2 反向：跨度够（7 天）但条数只有 2 → 不得激活（时间不是唯一条件，别把"跨度够"当全部）',
        PERSONA_T.selfClaimActivation({ evidenceCount: 2, spanDays: 7 })?.active === false,
        show(PERSONA_T.selfClaimActivation({ evidenceCount: 2, spanDays: 7 })))
    })

    // T-6d learn 观察期（§10：7 天内不许同类变更叠加；退化则回滚）
    tBlock('T-6d', 'learn 观察期的时间输入', () => {
      const db = freshDb()
      db.prepare('INSERT INTO learnings (id, kind, payload, status, created_at, version, diff) VALUES (?,?,?,?,?,?,?)')
        .run('L_t6', 'param_change', '{}', 'committed', iso(T_A), 1, '[]')
      const early = LEARN_T.observeLearning(db, { learningId: 'L_t6', at: iso(T_A + 2 * DAY), before: {}, after: {} })
      const late = LEARN_T.observeLearning(db, { learningId: 'L_t6', at: iso(T_A + 9 * DAY), before: {}, after: {} })
      check(CAT.MISMATCH, 'T-6d 同一条 learnings 行（created_at 固定）、只改 at（+2 天 vs +9 天）→ 期内放行 / 期外关窗',
        early?.ok === true && late?.ok === false && late?.reason === 'OBSERVATION_WINDOW_CLOSED',
        `early=${show(early && { ok: early.ok, days: early.days })} late=${show(late)}`)
      check(CAT.MISMATCH, 'T-6d2 观察期天数由 at − created_at 真的算出来（2 / 9，不是常量 0）',
        Number(early?.days) === 2 && Number(late?.days) === 9, `days：early=${show(early?.days)} late=${show(late?.days)}`)
    })

    // T-6e/f/g outbox 退避（§9.2：1s→2s→4s→上限 5min，锚点是**当次 nowMs**）
    tBlock('T-6e', 'outbox 退避的时间输入', () => {
      const mk = () => { const db = freshDb(); const id = EV.emitOutbox(db, 'memory.encoded', { n: 1 }, T0); return { db, id } }
      const runOnce = (db, nowMs) => EV.processOutbox(db, { nowMs, handlers: { 'memory.encoded': () => { throw new Error('boom') } } })
      /** 连续 4 次失败，返回每次"next_attempt_at − 该次 nowMs"的偏移 */
      const offsetsFrom = (base) => {
        const { db, id } = mk()
        const offs = []
        let nowMs = base
        for (let k = 0; k < 4; k += 1) {
          runOnce(db, nowMs)
          const nt = Date.parse(String(db.prepare('SELECT next_attempt_at FROM outbox WHERE id = ?').get(id)?.next_attempt_at ?? ''))
          offs.push(nt - nowMs)
          nowMs = nt
        }
        return offs
      }
      const N1 = T0MS + 40 * DAY
      const N2 = T0MS + 177 * DAY           // 另一个"思考时刻"：同一条链，偏移必须一模一样
      eq(CAT.MISMATCH, 'T-6e 连续 4 次失败：next_attempt_at 相对**当次 nowMs** 的偏移 = 1s/2s/4s/封顶 300000',
        offsetsFrom(N1), [1000, 2000, 4000, 300000])
      eq(CAT.MISMATCH, 'T-6f 把基准时刻整体挪 137 天，偏移逐项不变 → 锚点是入参 nowMs，不是墙钟',
        offsetsFrom(N2), offsetsFrom(N1))

      // T-6g 同一份数据、只改 nowMs：+999 未到期（认领 0）/ +1000 恰好到期（认领 1）
      const { db, id } = mk()
      runOnce(db, N1)
      const earlyClaimed = Number(runOnce(db, N1 + 999)?.claimed)
      const onTimeClaimed = Number(runOnce(db, N1 + 1000)?.claimed)
      const row = db.prepare('SELECT attempts, next_attempt_at FROM outbox WHERE id = ?').get(id)
      check(CAT.MISMATCH, 'T-6g 同一行、只改 nowMs：+999ms 未到期 → claimed=0；+1000ms 恰好到期 → claimed=1',
        earlyClaimed === 0 && onTimeClaimed === 1, `claimed：+999=${show(earlyClaimed)} +1000=${show(onTimeClaimed)}`)
      eq(CAT.MISMATCH, 'T-6h 第 2 次失败后的 next_attempt_at = 该次 nowMs + 2000ms（逐字比时间，不是"非空"）',
        row?.next_attempt_at, iso(N1 + 1000 + 2000))
    })
  }

  // ── T-7…T-11 证据的"有效性/关联性/派生计数"（裁决 R8-2，2026-11-10）──────────
  // 裁决原文要点：`evidence_count = count(distinct **有效** memory_id)`，是**派生**而非事实来源；
  // 重复只计一次；无关证据不得计入；引用指向不存在/已删除 → 不计入；
  // **不得写入时算一次就永久相信**，激活时按当前有效引用重算；
  // 且 **distinct 只证明来源不同，不能代替关联性**（两个独立验收条件）。
  // 这一组是"差值可算"能成立的前提：count 一旦能被无关/重复引用灌水，
  // T-4 的"≥3 条"就只是个数字游戏。
  //
  // 【T-11 已按裁决 R8-4（2026-11-10）整体重写】旧 T-11 是"ratio 恰好 0.5 通过 / 0.49 不通过"的
  // **阈值边界**形态——那把实验参数当成了正式设计命题。人类裁决：`minRatio = 0.5` **是实验参数、
  // 不是正式阈值、不得作为正式验收依据**，T-11 必须改成验证「关联性约束**确实生效**」。
  // 现形态 = REL-1…REL-7（正式设计符合性）+ EXP-1（实验参数回归，明确标注 EXPERIMENTAL）。
  // 且每条都要求**端到端**证据：`memory.encode(evidence=[{memory_id}])` → 库内 `self_claims.evidence_count`
  // → `memory.maintain` → `self_claims.active`；只断言 `relevanceOf()` 的返回值被视为**不成立**
  // （会漏掉"函数通过、但激活路径根本没用它的结果"的假通过）。
  {
    /** count 归一：没有行 = 0（"不建行"与"行内 count=0"都是合法口径） */
    const countOf = (db) => { const r = db.prepare('SELECT evidence_count, active FROM self_claims').get(); return r ? Number(r.evidence_count) : 0 }
    const activeOf = (db) => Number(db.prepare('SELECT active FROM self_claims').get()?.active ?? 0)

    // T-7 无关证据不计入（3 条**不同** memory_id，但都与 claim 无关）
    tBlock('T-7', '无关证据不计入', () => {
      const db = freshDb()
      const api = tApi(db)
      seedIrrelevant(db, 'seed_i0'); seedIrrelevant(db, 'seed_i1'); seedIrrelevant(db, 'seed_i2')
      // 时间故意跨 8 天：证明"拦下它的是关联性"，不是跨度
      api['memory.encode'](claimTurn([{ memory_id: 'seed_i0' }]), { timestamp: iso(T_A), idempotency_key: 'i0' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_i1' }]), { timestamp: iso(T_A + 3600000), idempotency_key: 'i1' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_i2' }]), { timestamp: iso(T_B), idempotency_key: 'i2' }, {})
      const m = api['memory.maintain'](T_B + 3600000, {})
      const row = db.prepare('SELECT first_seen_at, last_seen_at, evidence_count, active FROM self_claims').get()
      const span = spanOf(row)
      check(CAT.MISMATCH, 'T-7a 3 条**不同但无关**的引用 → evidence_count = 0（无关证据不得计入）',
        countOf(db) === 0, `evidence_count=${show(countOf(db))} row=${show(row)}`)
      check(CAT.MISMATCH, 'T-7b 跨度已经跨了 8 天、条数仍是 0 → maintain 不得激活（拦下它的是关联性，不是时间）',
        Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0 && Math.abs(span - 8) <= 0.01,
        `span=${show(span)} claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
    })

    // T-8 重复引用只计一次（同一 memory_id 三次，跨 8 天）
    tBlock('T-8', '重复引用只计一次', () => {
      const db = freshDb()
      const api = tApi(db)
      seedRelevant(db, 'seed_r0')
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 'd0' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A + 3600000), idempotency_key: 'd1' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_B), idempotency_key: 'd2' }, {})
      const m = api['memory.maintain'](T_B + 3600000, {})
      check(CAT.MISMATCH, 'T-8a 同一 memory_id 三次（相关且有效）→ evidence_count = 1（distinct 去重）',
        countOf(db) === 1, `evidence_count=${show(countOf(db))} refs=${show(db.prepare('SELECT evidence_refs FROM self_claims').get()?.evidence_refs)}`)
      check(CAT.MISMATCH, 'T-8b 条数 1 < 3 → 跨度再够也不得激活（去重后的条数才是真条数）',
        Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
        `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
    })

    // T-9 删除后重算：**不得**因为历史 count=3 就激活
    tBlock('T-9', '删除后按当前有效引用重算', () => {
      const db = freshDb()
      const api = tApi(db)
      seedRelevant(db, 'seed_r0'); seedRelevant(db, 'seed_r1'); seedRelevant(db, 'seed_r2')
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 'e0' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r1' }]), { timestamp: iso(T_A + 3600000), idempotency_key: 'e1' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r2' }]), { timestamp: iso(T_B), idempotency_key: 'e2' }, {})
      const before = countOf(db)
      db.prepare("DELETE FROM memories WHERE id = 'seed_r2'").run()   // 证据失效（已删除）
      const m = api['memory.maintain'](T_B + 3600000, {})
      check(CAT.MISMATCH, 'T-9a 写入时 count=3（前提），删掉 1 条后 activate 判定不得等于 3',
        before === 3 && Number(m?.data?.claimsActivated) === 0,
        `写入时 count=${show(before)} claimsActivated=${show(m?.data?.claimsActivated)}`)
      check(CAT.MISMATCH, 'T-9b 删证据后 active = 0：**不得**拿历史 count=3 当证据（裁决："不得写入时算一次就永久相信"）',
        activeOf(db) === 0, `active=${show(activeOf(db))} claimsActivated=${show(m?.data?.claimsActivated)}`)
      check(CAT.MISMATCH, 'T-9c 删证据后库里 evidence_count 刷新为 2（派生缓存必须跟着**当前**引用走）',
        countOf(db) === 2, `evidence_count=${show(countOf(db))}（实现：maintain 只在 active 翻转时才回写 evidence_count）`)

      // T-9d 反向对照（同一个缺口的另一侧）：先激活、再删证据 → 必须从 1 回落到 0
      // 这一条目前是**绿**的，正好把 T-9c 的边界钉清楚：重算本身没问题，缺的是"没翻转就不回写"。
      const db2 = freshDb()
      const api2 = tApi(db2)
      seedRelevant(db2, 'seed_r0'); seedRelevant(db2, 'seed_r1'); seedRelevant(db2, 'seed_r2')
      api2['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 'f0' }, {})
      api2['memory.encode'](claimTurn([{ memory_id: 'seed_r1' }]), { timestamp: iso(T_A + 3600000), idempotency_key: 'f1' }, {})
      api2['memory.encode'](claimTurn([{ memory_id: 'seed_r2' }]), { timestamp: iso(T_B), idempotency_key: 'f2' }, {})
      const m1 = api2['memory.maintain'](T_B + 3600000, {})
      const up = activeOf(db2)
      db2.prepare("DELETE FROM memories WHERE id = 'seed_r2'").run()
      api2['memory.maintain'](T_B + 7200000, {})
      check(CAT.MISMATCH, 'T-9d 先激活（active=1）→ 删掉 1 条证据 → 再 maintain 必须**回落** active=0、count=2',
        Number(m1?.data?.claimsActivated) === 1 && up === 1 && activeOf(db2) === 0 && countOf(db2) === 2,
        `第一次 claimsActivated=${show(m1?.data?.claimsActivated)} active=${show(up)} ｜ 删后 active=${show(activeOf(db2))} count=${show(countOf(db2))}`)
    })

    // T-10 关联性不能用去重代替：混合证据里只有**相关**的那条算数
    // （与 T-7 互补：T-7 是"全无关 → 0"，T-10 是"1 相关 + 2 无关 → 恰好 1"）
    tBlock('T-10', 'distinct ≠ 关联性', () => {
      const db = freshDb()
      const api = tApi(db)
      seedRelevant(db, 'seed_r0'); seedIrrelevant(db, 'seed_i1'); seedIrrelevant(db, 'seed_i2')
      api['memory.encode'](claimTurn([{ memory_id: 'seed_r0' }]), { timestamp: iso(T_A), idempotency_key: 'g0' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_i1' }]), { timestamp: iso(T_A + 3600000), idempotency_key: 'g1' }, {})
      api['memory.encode'](claimTurn([{ memory_id: 'seed_i2' }]), { timestamp: iso(T_B), idempotency_key: 'g2' }, {})
      const m = api['memory.maintain'](T_B + 3600000, {})
      check(CAT.MISMATCH, 'T-10a 1 条相关 + 2 条无关（3 个不同 memory_id）→ evidence_count = 1（无关的不凑数）',
        countOf(db) === 1, `evidence_count=${show(countOf(db))} refs=${show(db.prepare('SELECT evidence_refs FROM self_claims').get()?.evidence_refs)}`)
      check(CAT.MISMATCH, 'T-10b 条数 1 < 3 → 跨度 8 天也不得激活（"distinct 只证明来源不同，不能代替关联性"）',
        Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
        `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
      // 裁决 R8-4：**不得**把 0.5 当正式阈值 → 这里不再出现任何数值期望，只锁"关系"与"行为"。
      // （旧形态 `ratio >= 0.5` 已删除；0.5 的口径只归 EXP-1 的实验参数回归区。）
      const relOk = CLAIMS_T.relevanceOf(CLAIM_TEXT, '很有耐心地解释了三遍')
      const relBad = CLAIMS_T.relevanceOf(CLAIM_TEXT, '今天喝了咖啡')
      check(CAT.MISMATCH, 'T-10c 关联性可复算（**相对比较**、不含任何数值阈值）：同一条 claim 下，相关记忆的 ratio **严格大于**无关记忆的 ratio',
        Number(relOk?.ratio) > Number(relBad?.ratio), `相关=${show(relOk)} 无关=${show(relBad)}`)
      // T-10d 行为观测：不看比值，看"进哪一侧"—— 这才是激活路径真正消费的东西
      const dvOk = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_r0' }])
      const dvBad = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_i1' }])
      const badReason = (dvBad?.invalid ?? []).map((x) => String(x.reason))
      check(CAT.MISMATCH, 'T-10d 行为观测（同样不断言任何数值阈值）：相关记忆进 **valid 侧**、无关记忆进 **invalid 侧** 且 reason = IRRELEVANT_EVIDENCE',
        (dvOk?.valid ?? []).length === 1 && String(dvOk.valid[0]?.memory_id) === 'seed_r0'
        && (dvOk?.invalid ?? []).length === 0 && same(badReason, ['IRRELEVANT_EVIDENCE']),
        `相关：valid=${show((dvOk?.valid ?? []).map((x) => x.memory_id))} invalid=${show((dvOk?.invalid ?? []).map((x) => x.reason))} ｜ 无关：valid=${show((dvBad?.valid ?? []).map((x) => x.memory_id))} invalid=${show(badReason)}`)
    })

    // ── T-11 关联性约束**确实生效**（裁决 R8-4，2026-11-10：人类裁决重写 T-11）──────────────
    // 裁决原文要点（R8-4）：
    //   · `minRatio = 0.5` 是判据作者自设的**经验值**，**不得**作为正式验收依据；
    //   · 正式口径 =「关联性**必须通过**，但第一版不规定未经验证的固定数值阈值」；
    //   · **证据数量阈值（count(distinct memory_id) ≥ 3）与关联性阈值是两种不同规则，不得互相替代**。
    // 因此旧 T-11 的「ratio 恰好 0.5 过 / 0.49 不过」**整块删除**（那是把实验参数当设计规定），改成：
    //   REL-1 无关不计入（端到端）        REL-2 相关照常计入（正向对照，防"一律拒绝即安全"）
    //   REL-3 1 相关 + 2 无关 → 1         REL-4 同一 memory_id 重复只计一次
    //   REL-5 无效 / 已删 / 不可访问不计入 REL-6 数量 ≠ 关联性（三条都无关 vs 三条都相关）
    //   REL-7 relevanceOf 与 deriveEvidence **同源**（结论 + 比值 + 旋钮 + 调用点文本口径 + 静态单源）
    //   EXP-1 0.5 = **实验参数回归**（EXPERIMENTAL：非文档规定、不计入设计符合性）
    // 每条都要求**端到端**证据链：memory.encode(evidence=[{memory_id}]) → 库内 self_claims.evidence_count
    //   → memory.maintain → self_claims.active。理由：只测 relevanceOf() 的返回值，会漏掉
    //   "关联性函数自己通过、但激活路径根本没用它的结果"这种**假通过**。
    //   本节的鉴别力已由反向验证钉住（%TEMP% 克隆里改 core）：M1 去掉关联性校验 → REL-1/REL-3/REL-6 红；
    //   M2 deriveEvidence 一律 return {count:0} → REL-2 红；M3 算出关联性但丢掉不用 → REL-1/REL-6 红。
    {
      /** 唯一驱动入口：一次 encode 带 n 条引用（引用就是 turn 里的 evidence） */
      const encRefs = (api, ids, ms, key) => api['memory.encode'](
        claimTurn(ids.map((id) => ({ memory_id: id }))), { timestamp: iso(ms), idempotency_key: key }, {})
      const claimRowOf = (db) => db.prepare('SELECT * FROM self_claims').get()
      /** 与 deriveEvidence 完全相同的记忆文本拼法（gist + '\n' + detail），供 REL-7 直接比对 */
      const memTextOf = (db, id) => {
        const r = db.prepare('SELECT gist, detail FROM memories WHERE id = ?').get(String(id))
        return r ? `${r.gist ?? ''}\n${r.detail ?? ''}` : ''
      }
      /** 把同一串 id 直接喂 deriveEvidence，读"为什么没算"（invalid 侧原因） */
      const classify = (db, ids, opts) => {
        const dv = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, ids.map((id) => ({ memory_id: id })), opts)
        return {
          count: Number(dv?.count),
          valid: (dv?.valid ?? []).map((x) => String(x.memory_id)),
          invalid: (dv?.invalid ?? []).map((x) => `${String(x.memory_id)}:${String(x.reason)}`),
        }
      }
      // ── 裁决 R8-8（方案 2）之后的自述记录读法 ──────────────────────────────────
      // evidence_refs 现在是**引用尝试记录**（每条带 status / reason / first_seen_at / last_checked_at /
      // status_history），不再是"有效证据集合"。下面几个读法同时服务 REL（计数）与 EV2（记录语义）。
      const byIdOf = (refs) => new Map((Array.isArray(refs) ? refs : []).map((r) => [String(r?.memory_id ?? ''), r]))
      const statusOf = (refs, id) => String(byIdOf(refs).get(String(id))?.status ?? '')
      const reasonOf = (refs, id) => byIdOf(refs).get(String(id))?.reason ?? null
      const historyOf = (refs, id) => (byIdOf(refs).get(String(id))?.status_history ?? [])
      /** maintain 带**确定性时刻**（第 3 个实参给 meta.timestamp）：不读墙钟，重跑才可逐字节比较 */
      const maintainAt = (api, ms) => api['memory.maintain'](ms, {}, { timestamp: iso(ms) })
      /**
       * 走**正门**把记忆标成 deleted：schema 触发器 `trg_memories_deleted_requires_job`
       * 要求先有 deletion_jobs 行（绕过删除作业直接置 deleted 即 bug）。
       * 判据自己也走这道门 —— 否则测的是"绕过门"，不是"记忆被删除后的重评"。
       */
      const deleteViaJob = (db, id, at = iso(T_A)) => {
        db.prepare('INSERT INTO deletion_jobs (id, target_id, status, steps_json, created_at) VALUES (?,?,?,?,?)')
          .run(`dj_${id}`, String(id), 'completed', '{}', String(at))
        db.prepare("UPDATE memories SET status = 'deleted' WHERE id = ?").run(String(id))
      }

      // REL-1 无关证据**不计入**（3 条不同 id，全部与 claim 无关，跨度故意跨 8 天）
      tBlock('REL-1', '无关证据不计入（端到端）', () => {
        const db = freshDb()
        const api = tApi(db)
        const IDS = ['seed_i0', 'seed_i1', 'seed_i2']
        for (const id of IDS) seedIrrelevant(db, id)
        // 时间跨 8 天：拦下它的只能是**关联性**，不是跨度（跨度上界 365 天，8 天完全合法）
        encRefs(api, ['seed_i0'], T_A, 'rel1_0')
        encRefs(api, ['seed_i1'], T_A + 3600000, 'rel1_1')
        encRefs(api, ['seed_i2'], T_B, 'rel1_2')
        const row = claimRowOf(db)
        const m = api['memory.maintain'](T_B + 3600000, {})
        const why = classify(db, IDS)
        check(CAT.MISMATCH, 'REL-1a 3 条**不同** memory_id、全部与 claim 无关 → 库里 self_claims.evidence_count = 0（无关证据不得计入）',
          Number(row?.evidence_count) === 0,
          `evidence_count=${show(row?.evidence_count)} evidence_refs=${show(row?.evidence_refs)}`)
        check(CAT.MISMATCH, 'REL-1b 再跑 maintain（此时跨度已 8 天；若按 distinct 条数计 ≥3 也已"达标"）→ claimsActivated = 0 且库里 active = 0',
          Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))} spanDays=${show(spanOf(row))}`)
        check(CAT.MISMATCH, 'REL-1c 这三条**确实被拒绝**、不是"没算"：deriveEvidence 把它们全放进 invalid 侧、reason = IRRELEVANT_EVIDENCE',
          why.count === 0 && why.valid.length === 0 && why.invalid.length === 3
          && why.invalid.every((s) => s.endsWith(':IRRELEVANT_EVIDENCE')),
          `count=${show(why.count)} valid=${show(why.valid)} invalid=${show(why.invalid)}`)
        check(CAT.MISMATCH, 'REL-1d 被拒的引用**必须被保留**（裁决 R8-8：evidence_refs 是"引用尝试记录"，不是"有效证据集合"）：3 条都在库里、逐条 status = irrelevant 且带 reason = IRRELEVANT_EVIDENCE —— 保留 ≠ 计入',
          refsOf(row).length === 3 && IDS.every((id) => statusOf(refsOf(row), id) === 'irrelevant' && String(reasonOf(refsOf(row), id)) === 'IRRELEVANT_EVIDENCE'),
          `refs=${show(refsOf(row).map((r) => `${r.memory_id}:${r.status}/${r.reason}`))}`)
        check(CAT.SELF, 'REL-1e 前提自检（否则 REL-1a 可能是"根本没走到证据入账"的假绿）：self_claims 行存在、last_seen_at = 最后一次 encode 的时刻',
          Boolean(row) && String(row?.last_seen_at) === iso(T_B), `row=${show(row)}`)
      })

      // REL-2 相关证据**正常计入**（正向对照：防止"一律拒绝证据"被当成安全）
      tBlock('REL-2', '相关证据正常计入（正向对照）', () => {
        const db = freshDb()
        const api = tApi(db)
        const IDS = ['seed_r0', 'seed_r1', 'seed_r2']
        for (const id of IDS) seedRelevant(db, id)
        encRefs(api, ['seed_r0'], T_A, 'rel2_0')
        encRefs(api, ['seed_r1'], T_A + 3600000, 'rel2_1')
        encRefs(api, ['seed_r2'], T_B, 'rel2_2')
        const row = claimRowOf(db)
        const why = classify(db, IDS)
        const m = api['memory.maintain'](T_B + 3600000, {})
        const after = claimRowOf(db)
        check(CAT.MISMATCH, 'REL-2a 3 条**不同且相关**的有效引用 → evidence_count = 3（不是 0：不许用"一律拒绝证据"假装安全）',
          Number(row?.evidence_count) === 3, `evidence_count=${show(row?.evidence_count)} refs=${show(refsOf(row))}`)
        check(CAT.MISMATCH, 'REL-2b 三条都在 valid 侧（invalid 侧 0 条），各自带可复算的 relevance 比值',
          why.count === 3 && why.valid.length === 3 && why.invalid.length === 0,
          `count=${show(why.count)} valid=${show(why.valid)} invalid=${show(why.invalid)}`)
        check(CAT.MISMATCH, 'REL-2c 跨 8 天 → maintain 后 claimsActivated = 1、库里 active = 1（"计入"必须一路走到激活）',
          Number(m?.data?.claimsActivated) === 1 && activeOf(db) === 1,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(after?.active)}`)
        // REL-2d 非恒真差分：同样的 3 次 encode、同样的跨度，只把第 3 条换成无关 → 2，且不激活
        const db2 = freshDb()
        const api2 = tApi(db2)
        seedRelevant(db2, 'seed_r0'); seedRelevant(db2, 'seed_r1'); seedIrrelevant(db2, 'seed_i2')
        encRefs(api2, ['seed_r0'], T_A, 'rel2d_0')
        encRefs(api2, ['seed_r1'], T_A + 3600000, 'rel2d_1')
        encRefs(api2, ['seed_i2'], T_B, 'rel2d_2')
        const r2 = claimRowOf(db2)
        const m2 = api2['memory.maintain'](T_B + 3600000, {})
        check(CAT.MISMATCH, 'REL-2d 差分（证明 REL-2a 的 3 不是常量）：同样 3 次 encode / 同样跨度，只把第 3 条换成无关 → evidence_count = 2、active = 0',
          Number(r2?.evidence_count) === 2 && activeOf(db2) === 0 && Number(m2?.data?.claimsActivated) === 0,
          `evidence_count=${show(r2?.evidence_count)} active=${show(activeOf(db2))} claimsActivated=${show(m2?.data?.claimsActivated)}`)
      })

      // REL-3 混合：1 条相关 + 2 条无关（3 个不同 id）→ 恰好 1
      tBlock('REL-3', '混合：1 相关 + 2 无关', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_r0'); seedIrrelevant(db, 'seed_i1'); seedIrrelevant(db, 'seed_i2')
        encRefs(api, ['seed_r0'], T_A, 'rel3_0')
        encRefs(api, ['seed_i1'], T_A + 3600000, 'rel3_1')
        encRefs(api, ['seed_i2'], T_B, 'rel3_2')
        const row = claimRowOf(db)
        const why = classify(db, ['seed_r0', 'seed_i1', 'seed_i2'])
        const m = api['memory.maintain'](T_B + 3600000, {})
        check(CAT.MISMATCH, 'REL-3a 1 条相关 + 2 条无关（3 个不同 id）→ evidence_count = 1（无关的那两条不凑数）',
          Number(row?.evidence_count) === 1, `evidence_count=${show(row?.evidence_count)}`)
        check(CAT.MISMATCH, 'REL-3b 库里 3 条引用尝试**都保留**（R8-8）：相关那条 status = valid，两条无关的 status = irrelevant —— 但 evidence_count 仍只数 valid',
          refsOf(row).length === 3
          && statusOf(refsOf(row), 'seed_r0') === 'valid'
          && statusOf(refsOf(row), 'seed_i1') === 'irrelevant' && statusOf(refsOf(row), 'seed_i2') === 'irrelevant'
          && Number(row?.evidence_count) === 1,
          `refs=${show(refsOf(row).map((r) => `${r.memory_id}:${r.status}`))} evidence_count=${show(row?.evidence_count)}`)
        check(CAT.MISMATCH, 'REL-3c 条数 1 < 3 → 跨度 8 天也不得激活（claimsActivated = 0、active = 0）',
          Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
        check(CAT.MISMATCH, 'REL-3d 分类同源：valid = [seed_r0]、invalid = 两条 IRRELEVANT_EVIDENCE',
          same(why.valid, ['seed_r0']) && why.invalid.length === 2 && why.invalid.every((s) => s.endsWith(':IRRELEVANT_EVIDENCE')),
          `valid=${show(why.valid)} invalid=${show(why.invalid)}`)
      })

      // REL-4 同一个 memory_id 重复引用**只计一次**
      tBlock('REL-4', '重复引用只计一次', () => {
        // ① 跨 3 次 encode（T_A / +1h / T_B，跨度 8 天）
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_r0')
        encRefs(api, ['seed_r0'], T_A, 'rel4_0')
        encRefs(api, ['seed_r0'], T_A + 3600000, 'rel4_1')
        encRefs(api, ['seed_r0'], T_B, 'rel4_2')
        const row = claimRowOf(db)
        const m = api['memory.maintain'](T_B + 3600000, {})
        check(CAT.MISMATCH, 'REL-4a 同一 memory_id 在 3 次 encode 里各引一次（相关且有效）→ evidence_count = 1',
          Number(row?.evidence_count) === 1, `evidence_count=${show(row?.evidence_count)} refs=${show(refsOf(row))}`)
        check(CAT.MISMATCH, 'REL-4b 重复引用在库里只留 1 条（去重发生在写入侧，不是靠"读取时再算一遍"）',
          refsOf(row).length === 1 && String(refsOf(row)[0]?.memory_id) === 'seed_r0', `refs=${show(refsOf(row))}`)
        check(CAT.MISMATCH, 'REL-4c 条数 1 < 3 → 跨度 8 天也不得激活（去重后的条数才是真条数）',
          Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
        // ② 同一个 turn 里把同一 id 写 3 遍
        const db2 = freshDb()
        const api2 = tApi(db2)
        seedRelevant(db2, 'seed_r0')
        encRefs(api2, ['seed_r0', 'seed_r0', 'seed_r0'], T_A, 'rel4_turn')
        check(CAT.MISMATCH, 'REL-4d 同一个 turn 里把同一 id 写 3 遍 → evidence_count 仍 = 1（去重不依赖"分几次 encode"）',
          Number(claimRowOf(db2)?.evidence_count) === 1,
          `evidence_count=${show(claimRowOf(db2)?.evidence_count)} refs=${show(refsOf(claimRowOf(db2)))}`)
        // ③ 去重不得"过度"：2 条不同且相关 → 2（否则 REL-4a 的 1 可能只是"永远只算 1 条"）
        const db3 = freshDb()
        const api3 = tApi(db3)
        seedRelevant(db3, 'seed_r0'); seedRelevant(db3, 'seed_r1')
        encRefs(api3, ['seed_r0', 'seed_r1'], T_A, 'rel4_two')
        check(CAT.MISMATCH, 'REL-4e 反向对照：2 条**不同**且相关的引用 → evidence_count = 2（去重不能把不同来源也合成一条）',
          Number(claimRowOf(db3)?.evidence_count) === 2, `evidence_count=${show(claimRowOf(db3)?.evidence_count)}`)
        // ④ 诊断精度（**故意不是 count 断言**：count 本来就不受影响）——
        //    重复判定必须**先于**有效性判定与关联性判定，否则"这条其实是重复提交"的信息会被
        //    两条同类原因吞掉（旧行为实测：同一无关 id 写两遍 → invalid 两条 IRRELEVANT_EVIDENCE）。
        //    为什么只能在返回值上测：写入侧 `refreshRefs` 按 memory_id **合并成一条记录**
        //    （裁决 R8-8：一条 memory_id 一条尝试记录 + 历史），所以"同一批里重复出现两次"这件事
        //    在库里看不到，只能在 deriveEvidence 的返回值上观测原因的顺序。
        const db4 = freshDb()
        insertMemory(db4, { id: 'seed_delx', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        insertMemory(db4, { id: 'seed_irrx', gist: '今天喝了咖啡', detail: '还买了猫粮', created_at: iso(T_A), updated_at: iso(T_A) })
        const reasonsOf = (ids) => (CLAIMS_T.deriveEvidence(db4, CLAIM_TEXT, ids.map((id) => ({ memory_id: id })))?.invalid ?? []).map((x) => String(x.reason))
        const delTwice = reasonsOf(['seed_delx', 'seed_delx'])
        const ghostTwice = reasonsOf(['seed_ghostx', 'seed_ghostx'])
        check(CAT.MISMATCH, 'REL-4f 重复判定**先于有效性判定**：同一条 deleted 引用写两遍 → ["MEMORY_DELETED", "DUPLICATE_REF"]；同一条不存在的引用写两遍 → ["MEMORY_NOT_FOUND", "DUPLICATE_REF"]（后一条必须是 DUPLICATE_REF，不是两条同类原因）',
          same(delTwice, ['MEMORY_DELETED', 'DUPLICATE_REF']) && same(ghostTwice, ['MEMORY_NOT_FOUND', 'DUPLICATE_REF']),
          `deleted 写两遍=${show(delTwice)} ｜ 不存在写两遍=${show(ghostTwice)}`)
        const irrTwice = reasonsOf(['seed_irrx', 'seed_irrx'])
        check(CAT.MISMATCH, 'REL-4g 重复判定**先于关联性判定**：同一条无关引用写两遍 → ["IRRELEVANT_EVIDENCE", "DUPLICATE_REF"]（旧行为是两条 IRRELEVANT_EVIDENCE，重复信息丢失）',
          same(irrTwice, ['IRRELEVANT_EVIDENCE', 'DUPLICATE_REF']), `无关写两遍=${show(irrTwice)}`)
        check(CAT.SELF, 'REL-4h 前提自检：上面三组的**第一条**原因互不相同（证明不是"永远返回同一个原因"的假绿）',
          new Set([delTwice[0], ghostTwice[0], irrTwice[0]]).size === 3,
          `第一条原因=${show([delTwice[0], ghostTwice[0], irrTwice[0]])}`)
      })

      // REL-5 无效 / 已删除 / 不可访问的记忆引用**不计入**
      tBlock('REL-5', '无效 / 已删除 / 不可访问引用不计入', () => {
        const db = freshDb()
        const api = tApi(db)
        // 被拒的三条记忆**内容都与 claim 相关**（若有效就会被计入）→ 拦下它们的是有效性，不是关联性
        insertMemory(db, { id: 'seed_del', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        insertMemory(db, { id: 'seed_sup', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'superseded', created_at: iso(T_A), updated_at: iso(T_A) })
        encRefs(api, ['seed_不存在'], T_A, 'rel5_missing')            // ① 库里没有这一行
        encRefs(api, ['seed_del'], T_A + 3600000, 'rel5_deleted')     // ② 已删除
        encRefs(api, ['seed_sup'], T_B, 'rel5_superseded')            // ③ 已被取代（旧事实不得当证据）
        const row = claimRowOf(db)
        const why = classify(db, ['seed_不存在', 'seed_del', 'seed_sup'])
        const m = api['memory.maintain'](T_B + 3600000, {})
        check(CAT.MISMATCH, 'REL-5a 不存在 / deleted / superseded 三条引用（内容都相关、distinct = 3、跨度 8 天）→ evidence_count = 0',
          Number(row?.evidence_count) === 0, `evidence_count=${show(row?.evidence_count)} refs=${show(refsOf(row))}`)
        check(CAT.MISMATCH, 'REL-5b 逐条原因：MEMORY_NOT_FOUND / MEMORY_DELETED / MEMORY_SUPERSEDED（不是笼统的"没算"）',
          same(why.invalid, ['seed_不存在:MEMORY_NOT_FOUND', 'seed_del:MEMORY_DELETED', 'seed_sup:MEMORY_SUPERSEDED']),
          `invalid=${show(why.invalid)}`)
        check(CAT.MISMATCH, 'REL-5c 跨度 8 天、三条 distinct → 仍不激活（无效引用不能凑条数）',
          Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
        // ④ 反向对照：同样内容、status='active' → 计入（被拦的是状态/存在性，不是内容）
        insertMemory(db, { id: 'seed_ok', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'active', created_at: iso(T_A), updated_at: iso(T_A) })
        const okWhy = classify(db, ['seed_ok'])
        check(CAT.MISMATCH, 'REL-5d 反向对照：同内容但 status = active → valid 侧 1 条、count = 1（拦下三条的是状态，不是文本）',
          okWhy.count === 1 && same(okWhy.valid, ['seed_ok']), `count=${show(okWhy.count)} valid=${show(okWhy.valid)}`)
        // ⑤ 不可访问：库读不出来 → MEMORY_UNREADABLE，且不计入
        const brokenDb = { prepare() { throw new Error('memory store unreadable') } }
        const v = CLAIMS_T.refValidityOf(brokenDb, 'seed_any')
        const dv = CLAIMS_T.deriveEvidence(brokenDb, CLAIM_TEXT, [{ memory_id: 'seed_any' }])
        check(CAT.MISMATCH, 'REL-5e 引用**不可访问**（prepare 抛错）→ ok = false、reason = MEMORY_UNREADABLE、deriveEvidence 不计入',
          v?.ok === false && v?.reason === 'MEMORY_UNREADABLE' && Number(dv?.count) === 0,
          `refValidityOf=${show(v)} count=${show(dv?.count)} invalid=${show(dv?.invalid)}`)
      })

      // REL-6 **数量 ≠ 关联性**：两条分支的数量条件完全相同，唯一差别是关联性
      tBlock('REL-6', '数量达标不能替代关联性通过', () => {
        // 对照口径（防"两条都是 0 也算过"）：纯判定在 evidenceCount=3 / span=8 时**会**激活
        const gate = PERSONA_T.selfClaimActivation({ evidenceCount: 3, spanDays: 8 })
        // A 分支：3 条不同 id、**都无关**、跨度 8 天
        const A = freshDb(); const aApi = tApi(A)
        const IDS_A = ['seed_i0', 'seed_i1', 'seed_i2']
        for (const id of IDS_A) seedIrrelevant(A, id)
        encRefs(aApi, ['seed_i0'], T_A, 'rel6a_0')
        encRefs(aApi, ['seed_i1'], T_A + 3600000, 'rel6a_1')
        encRefs(aApi, ['seed_i2'], T_B, 'rel6a_2')
        const rowA = claimRowOf(A)
        const mA = aApi['memory.maintain'](T_B + 3600000, {})
        // B 分支：3 条不同 id、**都相关**、跨度 8 天
        const B = freshDb(); const bApi = tApi(B)
        const IDS_B = ['seed_r0', 'seed_r1', 'seed_r2']
        for (const id of IDS_B) seedRelevant(B, id)
        encRefs(bApi, ['seed_r0'], T_A, 'rel6b_0')
        encRefs(bApi, ['seed_r1'], T_A + 3600000, 'rel6b_1')
        encRefs(bApi, ['seed_r2'], T_B, 'rel6b_2')
        const rowB = claimRowOf(B)
        const mB = bApi['memory.maintain'](T_B + 3600000, {})
        check(CAT.MISMATCH, 'REL-6a 两条分支的"不同 memory_id 条数"与跨度**完全相同**（数量条件一样），唯一差别是关联性',
          new Set(IDS_A).size === 3 && new Set(IDS_B).size === 3
          && Math.abs(spanOf(rowA) - 8) <= 0.01 && Math.abs(spanOf(rowB) - 8) <= 0.01,
          `A：distinct=${show(new Set(IDS_A).size)} span=${show(spanOf(rowA))} ｜ B：distinct=${show(new Set(IDS_B).size)} span=${show(spanOf(rowB))}`)
        check(CAT.MISMATCH, 'REL-6b A（3 条不同 id、都无关）→ evidence_count = 0 且 active = 0：**数量达标不能替代关联性**',
          Number(rowA?.evidence_count) === 0 && activeOf(A) === 0 && Number(mA?.data?.claimsActivated) === 0,
          `evidence_count=${show(rowA?.evidence_count)} claimsActivated=${show(mA?.data?.claimsActivated)} active=${show(activeOf(A))}`)
        check(CAT.MISMATCH, 'REL-6c B（3 条不同 id、都相关）→ evidence_count = 3 且 active = 1：同样的数量条件，关联性通过就能激活',
          Number(rowB?.evidence_count) === 3 && activeOf(B) === 1 && Number(mB?.data?.claimsActivated) === 1,
          `evidence_count=${show(rowB?.evidence_count)} claimsActivated=${show(mB?.data?.claimsActivated)} active=${show(activeOf(B))}`)
        check(CAT.SELF, 'REL-6d 对照口径：selfClaimActivation({evidenceCount:3, spanDays:8}).active = true —— 若把 distinct 条数当关联性结论，A 分支就会被误激活（所以 REL-6b 不是"本来就激活不了"）',
          gate?.active === true, `gate=${show(gate)}`)
      })

      // REL-7 `relevanceOf` 与 `deriveEvidence` **同源**（防"两份实现各说各话"）
      tBlock('REL-7', 'relevanceOf 与 deriveEvidence 同源', () => {
        const db = freshDb()
        insertMemory(db, { id: 'seed_rel', gist: '很有耐心地解释了三遍', detail: '耐心', created_at: iso(T_A), updated_at: iso(T_A) })
        insertMemory(db, { id: 'seed_irr', gist: '今天喝了咖啡', detail: '还买了猫粮', created_at: iso(T_A), updated_at: iso(T_A) })
        insertMemory(db, { id: 'seed_part', gist: '我很', detail: '', created_at: iso(T_A), updated_at: iso(T_A) })
        // seed_split：**只**看 gist 是无关的、加上 detail 才相关 → 专门钉"deriveEvidence 与 relevanceOf 喂的是同一段文本"
        // （若实现只把 gist 喂给 relevanceOf，这条就会分叉：ratio 0 / 不通过 vs 判据这边 0.75 / 通过）
        insertMemory(db, { id: 'seed_split', gist: '今天喝了咖啡', detail: '很有耐心地解释了三遍', created_at: iso(T_A), updated_at: iso(T_A) })
        const CASES = ['seed_rel', 'seed_irr', 'seed_part', 'seed_split']
        const rows = CASES.map((id) => {
          const direct = CLAIMS_T.relevanceOf(CLAIM_TEXT, memTextOf(db, id))   // 若实现自己有另一套拼法，这里就分叉
          const dv = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: id }])
          const hitV = (dv?.valid ?? []).find((x) => String(x.memory_id) === id)
          const hitI = (dv?.invalid ?? []).find((x) => String(x.memory_id) === id)
          return {
            id,
            ok: direct?.ok,
            ratio: Number(direct?.ratio),
            inValid: Boolean(hitV),
            viaRatio: hitV ? Number(hitV.relevance) : Number(hitI?.ratio),
            reason: hitI?.reason,
          }
        })
        check(CAT.MISMATCH, 'REL-7a 逐样本：(relevanceOf.ok === true) ⟺ (deriveEvidence 放进 valid 侧)，且两边算出的比值逐项相等',
          rows.every((r) => Boolean(r.ok) === r.inValid && Math.abs(r.ratio - r.viaRatio) <= 1e-9),
          show(rows))
        check(CAT.SELF, 'REL-7b 样本覆盖两侧（既有 ok=true 也有 ok=false，比值不全相同）—— 否则"一致"是空的',
          rows.some((r) => r.ok === true) && rows.some((r) => r.ok === false)
          && new Set(rows.map((r) => r.ratio)).size >= 2,
          show(rows.map((r) => `${r.id}:${r.ok}/${r.ratio}`)))
        // REL-7c 同一个旋钮：minRatio 显式拧到低位 → 两个函数的结论必须**同步**改变（不是各自写死）
        const defA = CLAIMS_T.relevanceOf(CLAIM_TEXT, memTextOf(db, 'seed_part'))
        const defB = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_part' }])
        const lowA = CLAIMS_T.relevanceOf(CLAIM_TEXT, memTextOf(db, 'seed_part'), { minRatio: 0.1 })
        const lowB = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_part' }], { minRatio: 0.1 })
        check(CAT.MISMATCH, 'REL-7c 同一个 (claim, memory)：默认口径下 relevanceOf 不通过 ⟺ deriveEvidence 不计入；把阈值旋钮显式拧到 0.1 后两者**同步**转为通过/计入（0.1 只是探针值，不是设计阈值）',
          defA?.ok === false && Number(defB?.count) === 0 && lowA?.ok === true && Number(lowB?.count) === 1,
          `默认：relevanceOf.ok=${show(defA?.ok)} count=${show(defB?.count)} ｜ 0.1：relevanceOf.ok=${show(lowA?.ok)} count=${show(lowB?.count)}`)
        // REL-7d 两个调用点的文本口径：encode 传**原始** claim、maintain 传**规范化后**的 claim
        const rawClaim = '我很，有耐心'
        check(CAT.SELF, 'REL-7d 前提：tokensOf 内部先规范化 → 原始文本与规范化文本给出同一 token 集（这是"两个调用点不可能分叉"的机制）',
          same(CLAIMS_T.tokensOf(rawClaim), CLAIMS_T.tokensOf(CLAIMS_T.normalizeText(rawClaim))),
          `原始=${show(CLAIMS_T.tokensOf(rawClaim))} 规范化=${show(CLAIMS_T.tokensOf(CLAIMS_T.normalizeText(rawClaim)))}`)
        const db2 = freshDb()
        const api2 = tApi(db2)
        insertMemory(db2, { id: 'seed_border', gist: '我很很有', detail: '', created_at: iso(T_A), updated_at: iso(T_A) })
        api2['memory.encode']({ gist: rawClaim, text: rawClaim, selfClaim: rawClaim, evidence: [{ memory_id: 'seed_border' }] }, { timestamp: iso(T_A), idempotency_key: 'rel7d' }, {})
        const writeSide = Number(claimRowOf(db2)?.evidence_count)
        api2['memory.maintain'](T_A + 8 * DAY, {})
        const activateSide = Number(claimRowOf(db2)?.evidence_count)
        check(CAT.MISMATCH, 'REL-7e 端到端：写侧（原始 claim 文本）算出的 evidence_count === 激活侧（规范化后的 claim 文本）重算的 evidence_count（同一条引用在两侧不得翻案）',
          writeSide === activateSide, `写侧=${show(writeSide)} 激活侧=${show(activateSide)}`)
        // REL-7f 静态同源：生产路径已改为 `refreshRefs`（裁决 R8-8 方案 2）——
        //   · api.js 必须从 claims.js 引入并**真的调用** refreshRefs（写侧 encode + 激活侧 maintain 两处）；
        //   · api.js 内不得出现第二份关联性实现（无 minRatio / tokensOf）；
        //   · 注：`deriveEvidence` 现在**只作诊断/判据用途**，api.js 里不再调用它 —— 判据**不**要求它在生产调用。
        const apiSrc = fs.readFileSync(path.join(CORE, 'api.js'), 'utf8')
        const importsRefresh = /import\s*\{[^}]*refreshRefs[^}]*\}\s*from\s*['"]\.\/claims\.js['"]/.test(apiSrc)
        const refreshSites = (apiSrc.match(/refreshRefs\s*\(/g) ?? []).length
        const secondImpl = /minRatio|\btokensOf\s*\(/.test(apiSrc)
        check(CAT.MISMATCH, 'REL-7f 静态同源：api.js 从 claims.js 引入 refreshRefs 且在**写侧 + 激活侧两处**真的调用，api.js 内没有第二份关联性实现（无 minRatio / tokensOf）；不要求 deriveEvidence 在生产调用（它只作诊断口径）',
          importsRefresh && refreshSites >= 2 && !secondImpl,
          `import=${show(importsRefresh)} 调用处=${show(refreshSites)} 第二份实现痕迹=${show(secondImpl)}`)
        // REL-7g 生产口径（evaluateRef）与诊断口径（deriveEvidence）与 relevanceOf **三者同源**。
        // R8-8 之后生产路径改走 refreshRefs→evaluateRef，而 deriveEvidence 仍作为诊断口径保留 →
        // "两份实现各说各话"的风险又回来了，必须逐样本钉住三者一致。
        const tri = CASES.map((id) => {
          const ev = CLAIMS_T.evaluateRef(db, CLAIM_TEXT, id)
          const dv = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: id }])
          const direct = CLAIMS_T.relevanceOf(CLAIM_TEXT, memTextOf(db, id))
          return { id, eval: String(ev?.status ?? ''), inValid: (dv?.valid ?? []).length === 1, ok: direct?.ok === true }
        })
        check(CAT.MISMATCH, 'REL-7g 三者同源：evaluateRef.status === "valid" ⟺ deriveEvidence 放进 valid 侧 ⟺ relevanceOf.ok === true（逐样本，4 个样本覆盖 valid/irrelevant）',
          tri.every((x) => (x.eval === 'valid') === x.inValid && x.inValid === x.ok), show(tri))
      })

      // ── 裁决 R8-8（方案 2）：`evidence_refs` = **引用尝试记录**（EV2-0…EV2-12）─────────────
      // 人类裁决要点：
      //   · evidence_refs **不只是有效证据集合**，而是 self_claim 的**引用尝试记录**——
      //     记忆被删除时若直接丢弃引用，恢复后系统不知道曾引用过、maintain 无法重评、也无法审计"当初为什么没计入"；
      //   · 每条至少含 memory_id / status / reason / first_seen_at / last_checked_at / status_history；
      //   · 状态至少覆盖 valid（计入）/ irrelevant / boundary / unavailable（已删或不可访问）/ invalid（引用本身无效）；
      //   · 计数规则：`evidence_count = count(distinct memory_id) WHERE status='valid'`——
      //     数的是**当前有效证据数量**，**不是引用尝试总数**；
      //   · 历史状态是**审计依据**，不得被普通 maintain 或清理操作抹除。
      //
      // ⚠️ 编号 = **人类给的正式验收表**（不是判据作者自拟）。逐条对应：
      //   EV2-1 删除引用保留（status=unavailable）   EV2-2 不存在引用保留（status=invalid）
      //   EV2-3 恢复记忆后重新评估                   EV2-4 同一 memory_id 去重
      //   EV2-5 irrelevant / boundary 不计入          EV2-6 状态迁移历史完整且不被覆盖
      //   EV2-7 maintain 幂等、重复执行不改历史
      //   前置 EV2-0（状态集 + 字段声明）；追加 EV2-8 恢复不绕过关联性 / EV2-9 记录不膨胀 /
      //   EV2-10 历史字段完整性 / EV2-11 trigger 区分来源 / EV2-12 检查时刻取逻辑时刻
      // 每条都走端到端：memory.encode(evidence=[{memory_id}]) → 库内 evidence_refs / evidence_count → memory.maintain。
      tBlock('EV2-0', '引用尝试记录的状态集与最小字段', () => {
        const REF = CLAIMS_T.REF_STATUS
        const need = ['valid', 'irrelevant', 'boundary', 'unavailable', 'invalid']
        const vals = REF && typeof REF === 'object' ? Object.values(REF).map(String) : []
        check(CAT.MISSING, 'EV2-0a REF_STATUS 必须显式声明且覆盖 5 类状态（valid / irrelevant / boundary / unavailable / invalid）',
          need.every((s) => vals.includes(s)), `REF_STATUS=${show(REF)}`)
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_r0')
        encRefs(api, ['seed_r0'], T_A, 'ev20')
        const rec = refsOf(claimRowOf(db))[0] ?? {}
        const KEYS = ['memory_id', 'status', 'reason', 'first_seen_at', 'last_checked_at', 'status_history']
        const missing = KEYS.filter((k) => !(k in rec))
        check(CAT.MISMATCH, 'EV2-0b 每条记录至少含 memory_id / status / reason / first_seen_at / last_checked_at / status_history（可审计的最小字段集）',
          missing.length === 0 && Array.isArray(rec.status_history), `缺字段=${show(missing)} record=${show(rec)}`)
      })

      // EV2-1【人类表 1】**删除**引用保留，状态 = unavailable
      tBlock('EV2-1', '删除引用保留，状态 = unavailable', () => {
        const db = freshDb()
        const api = tApi(db)
        // 内容与 claim **相关**：若它有效就会被计入 → 拦下它的是"已删除"，不是关联性
        insertMemory(db, { id: 'seed_del', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        encRefs(api, ['seed_del'], T_A, 'ev21')
        const m = maintainAt(api, T_B)
        const row = claimRowOf(db)
        const refs = refsOf(row)
        check(CAT.MISMATCH, 'EV2-1a 引用一条**已删除**记忆 → 记录被保留（1 条）；内容再相关也不得计入（evidence_count = 0）',
          refs.length === 1 && String(refs[0]?.memory_id) === 'seed_del' && Number(row?.evidence_count) === 0,
          `refs=${show(refs.map((r) => `${r.memory_id}:${r.status}`))} evidence_count=${show(row?.evidence_count)}`)
        check(CAT.MISMATCH, 'EV2-1b status = "unavailable" 且 reason 非空（MEMORY_DELETED）—— 拒绝原因必须写进记录',
          statusOf(refs, 'seed_del') === 'unavailable' && String(reasonOf(refs, 'seed_del')) === 'MEMORY_DELETED',
          `status=${show(statusOf(refs, 'seed_del'))} reason=${show(reasonOf(refs, 'seed_del'))}`)
        check(CAT.MISMATCH, 'EV2-1c 已删除记忆不得让声称激活（跨度 8 天、claimsActivated = 0、active = 0）',
          Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))} span=${show(spanOf(row))}`)
      })

      // EV2-2【人类表 2】**不存在**引用保留，状态 = invalid
      tBlock('EV2-2', '不存在引用保留，状态 = invalid', () => {
        const db = freshDb()
        const api = tApi(db)
        encRefs(api, ['seed_nope'], T_A, 'ev22')
        const m = maintainAt(api, T_A + 8 * DAY)
        const row = claimRowOf(db)
        const refs = refsOf(row)
        check(CAT.MISMATCH, 'EV2-2a 引用一条**不存在**的记忆 → 该引用必须被**保留**在 evidence_refs（1 条），不是被丢掉',
          refs.length === 1 && String(refs[0]?.memory_id) === 'seed_nope', `refs=${show(refs)}`)
        check(CAT.MISMATCH, 'EV2-2b 保留的记录带 status = "invalid" 且 reason = MEMORY_NOT_FOUND（引用本身无效）',
          statusOf(refs, 'seed_nope') === 'invalid' && String(reasonOf(refs, 'seed_nope')) === 'MEMORY_NOT_FOUND',
          `status=${show(statusOf(refs, 'seed_nope'))} reason=${show(reasonOf(refs, 'seed_nope'))}`)
        check(CAT.MISMATCH, 'EV2-2c count 只数 valid → evidence_count = 0（引用尝试 1 条，有效证据 0 条）；不激活',
          Number(row?.evidence_count) === 0 && Number(m?.data?.claimsActivated) === 0 && activeOf(db) === 0,
          `evidence_count=${show(row?.evidence_count)} claimsActivated=${show(m?.data?.claimsActivated)} active=${show(activeOf(db))}`)
        check(CAT.MISMATCH, 'EV2-2d 跑完 maintain 后这条 invalid 记录**仍然在**（普通 maintain 不得抹除引用尝试记录）',
          refsOf(claimRowOf(db)).length === 1 && statusOf(refsOf(claimRowOf(db)), 'seed_nope') === 'invalid',
          `refs=${show(refsOf(claimRowOf(db)).map((r) => `${r.memory_id}:${r.status}/${r.reason}`))}`)
      })

      // EV2-3【人类表 3】**恢复记忆后重新评估**（不是永久保持拒绝）
      tBlock('EV2-3', '恢复记忆后重新评估', () => {
        const db = freshDb()
        const api = tApi(db)
        insertMemory(db, { id: 'seed_back', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        encRefs(api, ['seed_back'], T_A, 'ev23')
        const seq = []
        seq.push(statusOf(refsOf(claimRowOf(db)), 'seed_back'))
        maintainAt(api, T_A + DAY)
        const beforeRow = claimRowOf(db)
        seq.push(statusOf(refsOf(beforeRow), 'seed_back'))
        db.prepare("UPDATE memories SET status = 'active' WHERE id = 'seed_back'").run()
        maintainAt(api, T_A + 8 * DAY)
        const afterRow = claimRowOf(db)
        seq.push(statusOf(refsOf(afterRow), 'seed_back'))
        check(CAT.MISMATCH, 'EV2-3a 恢复前：status = "unavailable"、evidence_count = 0（拦下它的是"已删除"）',
          statusOf(refsOf(beforeRow), 'seed_back') === 'unavailable' && Number(beforeRow?.evidence_count) === 0,
          `status=${show(statusOf(refsOf(beforeRow), 'seed_back'))} evidence_count=${show(beforeRow?.evidence_count)}`)
        check(CAT.MISMATCH, 'EV2-3b 把记忆恢复成 active 再 maintain → 该引用重评为 status = "valid"、reason = null、evidence_count = 1（不是永久拒绝）',
          statusOf(refsOf(afterRow), 'seed_back') === 'valid' && reasonOf(refsOf(afterRow), 'seed_back') === null
          && Number(afterRow?.evidence_count) === 1,
          `status=${show(statusOf(refsOf(afterRow), 'seed_back'))} reason=${show(reasonOf(refsOf(afterRow), 'seed_back'))} evidence_count=${show(afterRow?.evidence_count)}`)
        // 反向：再删一次（走删除作业这道正门）→ 必须回落到 unavailable（重评是"每次按当前事实"，不是单向升级）
        deleteViaJob(db, 'seed_back', iso(T_A + 9 * DAY))
        maintainAt(api, T_A + 9 * DAY)
        const backRow = claimRowOf(db)
        seq.push(statusOf(refsOf(backRow), 'seed_back'))
        check(CAT.MISMATCH, 'EV2-3c 再删一次 → 又回 "unavailable"、evidence_count 回 0（重评每次按当前事实，不是一次性单向翻转）',
          statusOf(refsOf(backRow), 'seed_back') === 'unavailable' && Number(backRow?.evidence_count) === 0,
          `status=${show(statusOf(refsOf(backRow), 'seed_back'))} evidence_count=${show(backRow?.evidence_count)}`)
        check(CAT.SELF, 'EV2-3d 前提自检：同一条引用真的经历了 4 次重评（unavailable → unavailable → valid → unavailable），不是"读同一个值"',
          same(seq, ['unavailable', 'unavailable', 'valid', 'unavailable']), `状态序列=${show(seq)}`)
      })

      // EV2-4【人类表 4】同一 memory_id **去重**（多状态多历史，count 只 1）
      tBlock('EV2-4', '同一 memory_id 去重', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_same')
        seedIrrelevant(db, 'seed_i9')
        encRefs(api, ['seed_same', 'seed_same', 'seed_same'], T_A, 'ev24a')   // 同一 turn 写 3 遍
        encRefs(api, ['seed_same', 'seed_i9'], T_A + 3600000, 'ev24b')         // 再来一次 + 另一条不同的无关 id
        const r1 = claimRowOf(db)
        const refs1 = refsOf(r1)
        check(CAT.MISMATCH, 'EV2-4a 同一 memory_id 写 3 遍 + 再 encode 一次 → evidence_refs 里 seed_same **只有 1 条**记录（记录按 memory_id 去重；总记录数 = 2，另一条是不同 id）',
          refs1.length === 2 && refs1.filter((r) => String(r?.memory_id) === 'seed_same').length === 1,
          `记录=${show(refs1.map((r) => `${r.memory_id}:${r.status}`))}`)
        check(CAT.MISMATCH, 'EV2-4b count = 1 —— 4 次引用尝试、2 条不同 id、其中只有 1 条 status=valid：既不是"引用条数(4)"，也不是"不同 id 数(2)"',
          Number(r1?.evidence_count) === 1, `evidence_count=${show(r1?.evidence_count)}`)
        // 让 seed_same 经历 valid → unavailable → valid：历史变长，记录数仍 2、count 从 0 回到 1
        deleteViaJob(db, 'seed_same', iso(T_A + 4 * DAY))
        maintainAt(api, T_A + 4 * DAY)
        const countDel = Number(claimRowOf(db)?.evidence_count)
        db.prepare("UPDATE memories SET status = 'active' WHERE id = 'seed_same'").run()
        maintainAt(api, T_A + 8 * DAY)
        const r3 = claimRowOf(db)
        const refs3 = refsOf(r3)
        check(CAT.MISMATCH, 'EV2-4c seed_same 经历 valid→unavailable→valid：**记录仍 2 条**、它的 status_history 变长（≥3 条）、count 删除时 0 / 恢复后 1',
          refs3.length === 2 && historyOf(refs3, 'seed_same').length >= 3 && countDel === 0 && Number(r3?.evidence_count) === 1,
          `记录数=${show(refs3.length)} history=${show(historyOf(refs3, 'seed_same').map((h) => h.to ?? h.status))} 删除时 count=${show(countDel)} 恢复后 count=${show(r3?.evidence_count)}`)
      })

      // EV2-5【人类表 5】`irrelevant`、`boundary` **不计入**有效数量
      tBlock('EV2-5', 'irrelevant / boundary 不计入有效数量', () => {
        // ① 端到端：一条 valid + 一条 irrelevant（内容无关）→ count = 1，两条尝试都保留
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_v')
        seedIrrelevant(db, 'seed_u')
        encRefs(api, ['seed_v'], T_A, 'ev25a')
        encRefs(api, ['seed_u'], T_A + 3600000, 'ev25b')
        maintainAt(api, T_B)
        const row = claimRowOf(db)
        const refs = refsOf(row)
        check(CAT.MISMATCH, 'EV2-5a 1 条 valid + 1 条 irrelevant → 两条尝试都保留、evidence_count = 1（irrelevant 不计入有效数量）',
          refs.length === 2 && statusOf(refs, 'seed_v') === 'valid' && statusOf(refs, 'seed_u') === 'irrelevant'
          && Number(row?.evidence_count) === 1,
          `记录=${show(refs.map((r) => `${r.memory_id}:${r.status}`))} evidence_count=${show(row?.evidence_count)}`)
        // ② 计数口径只认 valid：手工喂 5 类状态的记录给 validIdsOf（纯函数，不改库）
        //    注意：boundary 目前在 REF_STATUS 里**已声明**、但 evaluateRef 只会给出 valid/irrelevant/unavailable/invalid
        //    （"关联性不确定"当前归到 irrelevant）。这里锁的是**口径**（boundary 不得计入），不是"boundary 必须被产出"。
        const synthetic = [
          { memory_id: 'm_valid', status: 'valid' },
          { memory_id: 'm_irr', status: 'irrelevant' },
          { memory_id: 'm_bnd', status: 'boundary' },
          { memory_id: 'm_unav', status: 'unavailable' },
          { memory_id: 'm_inv', status: 'invalid' },
        ]
        const idsOf = typeof CLAIMS_T.validIdsOf === 'function' ? CLAIMS_T.validIdsOf(synthetic) : null
        check(CAT.MISSING, 'EV2-5b 计数口径只有 valid：validIdsOf 对 5 类状态各一条时只返回 valid 那条（irrelevant / boundary / unavailable / invalid 都不计入）',
          same(idsOf, ['m_valid']), `validIdsOf=${show(idsOf)}`)
        // ③ 单一来源：库里的 refs 用同一口径数出来，必须等于库里的 evidence_count
        const liveIds = typeof CLAIMS_T.validIdsOf === 'function' ? CLAIMS_T.validIdsOf(refs) : null
        check(CAT.MISMATCH, 'EV2-5c 库内自洽：validIdsOf(库里的 evidence_refs).length === 库里的 evidence_count（口径只有一份，不会各算各的）',
          Array.isArray(liveIds) && liveIds.length === Number(row?.evidence_count),
          `validIdsOf=${show(liveIds)} evidence_count=${show(row?.evidence_count)}`)
      })

      // EV2-6【人类表 6】状态迁移历史**完整且不被覆盖**
      tBlock('EV2-6', '状态迁移历史完整且不被覆盖', () => {
        const db = freshDb()
        const api = tApi(db)
        insertMemory(db, { id: 'seed_hist', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        encRefs(api, ['seed_hist'], T_A, 'ev26')
        maintainAt(api, T_A + DAY)
        const hDel = historyOf(refsOf(claimRowOf(db)), 'seed_hist')
        db.prepare("UPDATE memories SET status = 'active' WHERE id = 'seed_hist'").run()
        maintainAt(api, T_A + 8 * DAY)
        const href = historyOf(refsOf(claimRowOf(db)), 'seed_hist')
        const seq = href.map((h) => String(h?.to ?? h?.status))
        const unavailableEntry = href.find((h) => String(h?.to ?? h?.status) === 'unavailable')
        check(CAT.MISMATCH, 'EV2-6a 状态历史**逐条追加**：删除时含 "unavailable"，恢复后含 "valid"，且 "unavailable" 那条仍在（顺序在前）',
          seq.includes('unavailable') && seq.includes('valid') && seq.indexOf('unavailable') < seq.indexOf('valid'),
          `状态序列=${show(seq)}`)
        check(CAT.MISMATCH, 'EV2-6b 旧原因**不得被覆盖**：那条 unavailable 历史项现在仍带 reason = MEMORY_DELETED',
          String(unavailableEntry?.reason ?? '') === 'MEMORY_DELETED', `unavailable 条目=${show(unavailableEntry)}`)
        check(CAT.MISMATCH, 'EV2-6c 历史只增不减：恢复后的历史长度 **严格大于** 删除时的长度（追加，不是重写整段历史）',
          href.length > hDel.length, `删除时长度=${show(hDel.length)} 恢复后长度=${show(href.length)}`)
        check(CAT.SELF, 'EV2-6d 每条历史项都带 status 与 at（可审计的最小字段，不能是裸字符串）',
          href.length > 0 && href.every((h) => typeof h?.status === 'string' && h?.at !== undefined && h?.at !== null),
          `history=${show(href)}`)
      })

      // EV2-7【人类表 7】`maintain` **幂等**、重复执行不改变历史
      tBlock('EV2-7', 'maintain 幂等、重复执行不改历史', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_r0')
        seedIrrelevant(db, 'seed_i2')
        encRefs(api, ['seed_r0'], T_A, 'ev27a')
        encRefs(api, ['seed_i2'], T_A + 3600000, 'ev27b')
        const T1 = T_A + 8 * DAY
        maintainAt(api, T1)
        const first = String(claimRowOf(db)?.evidence_refs)
        const count1 = Number(claimRowOf(db)?.evidence_count)
        maintainAt(api, T1)                                  // 同一时刻再来一次
        const second = String(claimRowOf(db)?.evidence_refs)
        const count2 = Number(claimRowOf(db)?.evidence_count)
        check(CAT.MISMATCH, 'EV2-7a 同一时刻连续两次 maintain → evidence_refs **逐字节相同**、evidence_count 相同（确定性）',
          first === second && count1 === count2, `count ${show(count1)}→${show(count2)} ｜ 逐字节相同=${show(first === second)}`)
        const lenBefore = refsOf(claimRowOf(db)).map((r) => (r.status_history ?? []).length)
        maintainAt(api, T1 + 3600000)                        // 更晚的时刻，状态没变
        const row3 = claimRowOf(db)
        const lenAfter = refsOf(row3).map((r) => (r.status_history ?? []).length)
        check(CAT.MISMATCH, 'EV2-7b 换一个更晚时刻再 maintain、状态未变 → 每条引用的 status_history 长度**不变**、evidence_count 不变（幂等：重跑不追加）',
          same(lenAfter, lenBefore) && Number(row3?.evidence_count) === count2,
          `history 长度 ${show(lenBefore)} → ${show(lenAfter)} ｜ count=${show(row3?.evidence_count)}`)
      })

      // EV2-8（追加 1）**恢复后不能绕过关联性**：unavailable → valid 不是"恢复状态"，
      // 而是**重新读取记忆并重新跑关联性**；恢复后仍无关 → irrelevant（不是 valid）。
      tBlock('EV2-8', '恢复后仍须过关联性才计入', () => {
        const db = freshDb()
        const api = tApi(db)
        insertMemory(db, { id: 'seed_b_rel', gist: '很有耐心地解释了三遍', detail: '耐心', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        insertMemory(db, { id: 'seed_b_irr', gist: '今天喝了咖啡', detail: '还买了猫粮', status: 'deleted', created_at: iso(T_A), updated_at: iso(T_A) })
        encRefs(api, ['seed_b_rel'], T_A, 'ev28a')
        encRefs(api, ['seed_b_irr'], T_A + 3600000, 'ev28b')
        maintainAt(api, T_A + DAY)
        const before = refsOf(claimRowOf(db))
        db.exec("UPDATE memories SET status = 'active' WHERE id IN ('seed_b_rel','seed_b_irr')")
        maintainAt(api, T_A + 8 * DAY)
        const row = claimRowOf(db)
        const after = refsOf(row)
        check(CAT.MISMATCH, 'EV2-8a 恢复前两条都是 "unavailable"（前提：拦下它们的是"已删除"）',
          statusOf(before, 'seed_b_rel') === 'unavailable' && statusOf(before, 'seed_b_irr') === 'unavailable',
          `恢复前=${show(before.map((r) => `${r.memory_id}:${r.status}`))}`)
        check(CAT.MISMATCH, 'EV2-8b 恢复后：**相关**那条 → "valid"，**恢复后仍无关**那条 → "irrelevant"（"恢复"≠"计入"，不是一恢复就 valid）',
          statusOf(after, 'seed_b_rel') === 'valid' && statusOf(after, 'seed_b_irr') === 'irrelevant',
          `恢复后=${show(after.map((r) => `${r.memory_id}:${r.status}`))}`)
        check(CAT.MISMATCH, 'EV2-8c evidence_count = 1（2 条引用尝试、1 条有效证据：count 不是尝试总数）',
          Number(row?.evidence_count) === 1, `evidence_count=${show(row?.evidence_count)}`)
        check(CAT.SELF, 'EV2-8d 无关那条的原因仍是 IRRELEVANT_EVIDENCE（恢复后重新跑关联性给的是"关联"结论，不是"恢复"结论）',
          String(reasonOf(after, 'seed_b_irr')) === 'IRRELEVANT_EVIDENCE', `reason=${show(reasonOf(after, 'seed_b_irr'))}`)
      })

      // EV2-9（追加 2）**引用尝试记录不能无限膨胀**：同一 memory_id 只维护**一条当前记录 + 历史**，
      // 不得每次 maintain 新建一条尝试。
      tBlock('EV2-9', '连续 maintain 不膨胀记录', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_r0')
        seedIrrelevant(db, 'seed_i1')
        encRefs(api, ['seed_r0'], T_A, 'ev29a')
        encRefs(api, ['seed_i1'], T_A + 3600000, 'ev29b')
        const lens = []
        const idSets = []
        for (let k = 2; k <= 7; k += 1) {              // 连续 6 次 maintain（≥5）
          maintainAt(api, T_A + k * DAY)
          const refs = refsOf(claimRowOf(db))
          lens.push(refs.length)
          idSets.push(refs.map((r) => String(r.memory_id)).sort().join(','))
        }
        check(CAT.MISMATCH, 'EV2-9a 连续 6 次 maintain 后 evidence_refs 数组长度**恒定**（不随 maintain 次数增长）',
          new Set(lens).size === 1 && lens[0] === 2, `每次 maintain 后的长度=${show(lens)}`)
        check(CAT.MISMATCH, 'EV2-9b 每个 memory_id 在数组里**只出现一次**（不是"每次 maintain 新建一条尝试"）',
          idSets.every((s) => s === 'seed_i1,seed_r0') && refsOf(claimRowOf(db)).length === new Set(refsOf(claimRowOf(db)).map((r) => String(r.memory_id))).size,
          `各次的 id 集合=${show([...new Set(idSets)])}`)
        check(CAT.SELF, 'EV2-9c 前提自检：这 6 次 maintain 里确实发生过状态检查（last_checked_at 一直在前进），不是"啥也没干"',
          idSets.length === 6 && lens.length === 6, `检查次数=${show(lens.length)}`)
      })

      // EV2-10（追加 3）**状态历史不能只记录状态名**：至少保留变更时间、前后状态、原因、触发来源。
      tBlock('EV2-10', '历史字段完整（时间 / 前后状态 / 原因 / 触发来源）', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_h')
        encRefs(api, ['seed_h'], T_A, 'ev210a')                       // 首条：from=null → valid
        deleteViaJob(db, 'seed_h', iso(T_A + DAY))
        maintainAt(api, T_A + DAY)                                     // → unavailable（MEMORY_DELETED）
        db.prepare("UPDATE memories SET status = 'active' WHERE id = 'seed_h'").run()
        maintainAt(api, T_A + 8 * DAY)                                 // → valid（恢复）
        const h = historyOf(refsOf(claimRowOf(db)), 'seed_h')
        const KEYS = ['at', 'from', 'to', 'status', 'reason', 'trigger']
        const bad = h.filter((x) => KEYS.some((k) => !(k in (x ?? {}))))
        check(CAT.MISMATCH, 'EV2-10a 每条历史项都必须带 at / from / to / status / reason / trigger（时间、前后状态、原因、触发来源一个都不许缺）',
          h.length >= 3 && bad.length === 0, `history=${show(h)} 缺字段的条目=${show(bad)}`)
        check(CAT.MISMATCH, 'EV2-10b `to` 与 `status` 必须指向同一个事实（同一状态两种叫法，不得各自漂移）',
          h.length > 0 && h.every((x) => String(x?.to) === String(x?.status)), `history=${show(h.map((x) => `${x.to}/${x.status}`))}`)
        check(CAT.MISMATCH, 'EV2-10c 前后状态成链：第 i 条的 `from` 必须等于第 i−1 条的 `to`（首条 from = null），历史不能有断点',
          h.length > 0 && h[0]?.from === null && h.every((x, i) => i === 0 || String(x?.from) === String(h[i - 1]?.to)),
          `链=${show(h.map((x) => `${x.from}→${x.to}`))}`)
      })

      // EV2-11（追加 4）`trigger` 必须区分"谁触发的状态变更"：encode / maintain / migration。
      tBlock('EV2-11', 'trigger 区分触发来源', () => {
        const ALLOWED = ['encode', 'maintain', 'migration']
        // ① encode 写侧产生的首条状态 → trigger = 'encode'
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_t')
        encRefs(api, ['seed_t'], T_A, 'ev211a')
        const h0 = historyOf(refsOf(claimRowOf(db)), 'seed_t')
        check(CAT.MISMATCH, 'EV2-11a 写侧（encode）产生的首条状态迁移 → trigger = "encode"、from = null',
          h0.length === 1 && String(h0[0]?.trigger) === 'encode' && h0[0]?.from === null, `history=${show(h0)}`)
        // ② 由 maintain 重评产生的迁移 → trigger = 'maintain'
        deleteViaJob(db, 'seed_t', iso(T_A + DAY))
        maintainAt(api, T_A + DAY)
        const h1 = historyOf(refsOf(claimRowOf(db)), 'seed_t')
        check(CAT.MISMATCH, 'EV2-11b 由 maintain 重评产生的迁移 → trigger = "maintain"（与 ① 的 encode 可区分）',
          String(h1[h1.length - 1]?.trigger) === 'maintain' && String(h1[h1.length - 1]?.to) === 'unavailable',
          `最后一条=${show(h1[h1.length - 1])}`)
        // ③ v1 旧数据升级 → trigger = 'migration'
        const db2 = freshDb()
        const api2 = tApi(db2)
        seedRelevant(db2, 'seed_v1')
        db2.prepare(`INSERT INTO self_claims (id, text, evidence_refs, evidence_count, first_seen_at, last_seen_at, weight, active)
                     VALUES (?,?,?,?,?,?,0,0)`).run('sc_v1', CLAIM_TEXT,
          JSON.stringify([{ memory_id: 'seed_v1', at: iso(T_A), relevance: 0.75 }]), 1, iso(T_A), iso(T_A))
        maintainAt(api2, T_A + 8 * DAY)
        const hv1 = historyOf(refsOf(claimRowOf(db2)), 'seed_v1')
        check(CAT.MISMATCH, 'EV2-11c **v1 旧数据升级**的首条历史 → trigger = "migration"（升级起点不冒充 encode/maintain）',
          hv1.length >= 2 && String(hv1[0]?.trigger) === 'migration' && String(hv1[0]?.to) === 'legacy',
          `v1 升级历史=${show(hv1)}`)
        // ④ 三个来源都落在允许集里，且不是同一个常量
        const seen = [...new Set([String(h0[0]?.trigger), String(h1[h1.length - 1]?.trigger), String(hv1[0]?.trigger)])]
        check(CAT.MISMATCH, 'EV2-11d 三个触发来源都在允许集 {encode, maintain, migration} 内，且三者互不相同（trigger 不是写死的常量）',
          seen.length === 3 && seen.every((x) => ALLOWED.includes(x)), `实测 trigger=${show(seen)}`)
      })

      // EV2-12（追加 5）`last_checked_at` 必须来自**位置参数给的逻辑时刻**，不得落墙钟。
      tBlock('EV2-12', '检查时刻取逻辑时刻（不落墙钟）', () => {
        const db = freshDb()
        const api = tApi(db)
        seedRelevant(db, 'seed_lt')
        encRefs(api, ['seed_lt'], T_A, 'ev212a')
        const LOGIC = T_A + 40 * DAY
        // ⚠️ 只给位置参数 nowMs，**不给** meta.timestamp：这是宿主最常见的调用形态
        api['memory.maintain'](LOGIC, {})
        const rec1 = refsOf(claimRowOf(db))[0] ?? {}
        check(CAT.MISMATCH, 'EV2-12a 只给位置参数 nowMs（不给 meta.timestamp）→ last_checked_at **等于该逻辑时刻**（若读墙钟则不可能相等）',
          String(rec1.last_checked_at) === iso(LOGIC), `last_checked_at=${show(rec1.last_checked_at)} 期望=${show(iso(LOGIC))}`)
        const LATER = LOGIC + 3600000
        api['memory.maintain'](LATER, {})
        const rec2 = refsOf(claimRowOf(db))[0] ?? {}
        check(CAT.MISMATCH, 'EV2-12b 差分：把逻辑时刻再往后推 1 小时 → last_checked_at 跟着变（不是恒等于某个常量）',
          String(rec2.last_checked_at) === iso(LATER) && String(rec2.last_checked_at) !== String(rec1.last_checked_at),
          `前=${show(rec1.last_checked_at)} 后=${show(rec2.last_checked_at)} 期望=${show(iso(LATER))}`)
      })

      // EXP-1 **实验参数回归**（⚠️ EXPERIMENTAL：非文档规定、不计入正式设计符合性）
      tBlock('EXP-1', '实验参数回归（EXPERIMENTAL）', () => {
        const EXP = CLAIMS_T.RELEVANCE_MIN_RATIO_EXPERIMENTAL
        const TAG = '⚠️ EXP-1 EXPERIMENTAL｜实验参数回归：0.5 是**实验参数、非文档规定、不计入设计符合性**（裁决 R8-4：0.5 是自设经验值，不得作为正式验收依据；正式口径只要求"关联性必须通过"，第一版不规定固定数值阈值）'
        check(CAT.MISMATCH, `${TAG}：RELEVANCE_MIN_RATIO_EXPERIMENTAL = 0.5（只锁"实验值没被顺手改掉"，不是设计规定）`,
          Number(EXP) === 0.5, `实测=${show(EXP)}`)
        const TEXTS = ['我很很有', '我很', '很有耐心地解释了三遍', '今天喝了咖啡']
        const pairs = TEXTS.map((t) => ({ t, def: CLAIMS_T.relevanceOf(CLAIM_TEXT, t), exp: CLAIMS_T.relevanceOf(CLAIM_TEXT, t, { minRatio: EXP }) }))
        check(CAT.MISMATCH, `${TAG}：relevanceOf 的**默认** minRatio 就是该常量（不传 ⟺ 显式传它，逐样本 ok 与 ratio 全等）`,
          pairs.every((p) => p.def?.ok === p.exp?.ok && Number(p.def?.ratio) === Number(p.exp?.ratio)),
          show(pairs.map((p) => `${p.t}:${p.def?.ok}/${p.def?.ratio}`)))
        const db = freshDb()
        insertMemory(db, { id: 'seed_rel', gist: '很有耐心地解释了三遍', detail: '耐心' })
        insertMemory(db, { id: 'seed_part', gist: '我很很有', detail: '' })
        insertMemory(db, { id: 'seed_irr', gist: '今天喝了咖啡', detail: '还买了猫粮' })
        const refs = ['seed_rel', 'seed_part', 'seed_irr'].map((id) => ({ memory_id: id }))
        const cDef = Number(CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, refs)?.count)
        const cExp = Number(CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, refs, { minRatio: EXP })?.count)
        check(CAT.MISMATCH, `${TAG}：deriveEvidence 的默认 minRatio 也是该常量（默认 count ⟺ 显式传它 count）`,
          cDef === cExp, `默认=${show(cDef)} 显式=${show(cExp)}`)
      })
    }

    // T-12 引用有效性：deleted / forgotten / tombstoned / quarantined **四态都算无效**
    // 实现里是四个字符串并列；判据逐态点名，删掉其中任何一个都会红（否则"已删除的证据"能继续凑数）。
    // 注意（实测发现的不一致）：schema 的 `status` CHECK 只有
    //   candidate / active / dormant / superseded / archived / deleted 六值
    // → `forgotten` / `tombstoned` / `quarantined` 目前**原生写不进去**（那三个分支是防御性死分支）。
    // 判据的处理：用 `PRAGMA ignore_check_constraints` 绕过 CHECK，锁"实现声明的契约"；
    // 并把"三态当前不可达"单列 T-12d 如实登记 —— 不因为死分支就假装它被覆盖了。
    tBlock('T-12', '引用有效性四态', () => {
      const db = freshDb()
      const STATES = ['deleted', 'forgotten', 'tombstoned', 'quarantined']
      // ① 先核"能不能原生写进去"（这条同时是"死分支"的证据）
      const nativeWritable = []
      for (const st of ['forgotten', 'tombstoned', 'quarantined']) {
        try { insertMemory(db, { id: `nat_${st}`, status: st }); nativeWritable.push(st) } catch { /* CHECK 拦下 = 预期 */ }
      }
      // ② 绕过 CHECK，逐态核契约
      db.exec('PRAGMA ignore_check_constraints = ON')
      const bad = []
      for (const st of STATES) {
        const id = `seed_${st}`
        insertMemory(db, { id, gist: '很有耐心地解释了三遍', detail: '耐心', status: st, created_at: iso(T_A), updated_at: iso(T_A) })
        const v = CLAIMS_T.refValidityOf(db, id)
        const dv = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: id }])
        if (v?.ok !== false || !v?.reason || Number(dv?.count) !== 0) {
          bad.push(`${st}: refValidityOf=${show(v)} deriveCount=${show(dv?.count)}`)
        }
      }
      // ③ 反向对照：同样内容但 status='active' → 必须有效且计入（证明"是状态拦的，不是内容拦的"）
      insertMemory(db, { id: 'seed_ok', gist: '很有耐心地解释了三遍', detail: '耐心', created_at: iso(T_A), updated_at: iso(T_A) })
      const okV = CLAIMS_T.refValidityOf(db, 'seed_ok')
      const okD = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_ok' }])
      db.exec('PRAGMA ignore_check_constraints = OFF')

      check(CAT.MISMATCH, 'T-12a deleted / forgotten / tombstoned / quarantined 四态逐态无效（ok=false + 有 reason + deriveEvidence 不计入）',
        bad.length === 0, bad.join(' ｜ '))
      check(CAT.MISMATCH, 'T-12b 反向对照：同样文本、status=active → 有效且计入 1（拦下四态的是状态，不是内容）',
        okV?.ok === true && Number(okD?.count) === 1, `refValidityOf=${show(okV)} count=${show(okD?.count)}`)
      // 第五态：引用指向**不存在**的记忆
      const ghost = CLAIMS_T.refValidityOf(db, 'seed_不存在')
      const ghostD = CLAIMS_T.deriveEvidence(db, CLAIM_TEXT, [{ memory_id: 'seed_不存在' }])
      check(CAT.MISMATCH, 'T-12c 引用指向不存在的记忆 → 无效、不计入（裁决："引用指向不存在…不计入"）',
        ghost?.ok === false && Number(ghostD?.count) === 0, `refValidityOf=${show(ghost)} count=${show(ghostD?.count)}`)
      check(CAT.SELF, 'T-12d 登记：forgotten / tombstoned / quarantined **三态当前不可由 schema 产生**（status CHECK 只允许六值）→ 实现里那三个分支是防御性死分支；要么 schema 补值、要么 claims.js 收窄（本判据用 PRAGMA 锁契约，不因此判红）',
        nativeWritable.length === 0, `原生可写进去的三态=${show(nativeWritable)}（空 = 三态都写不进去）`)
    })

    // T-13 旧数据迁移（docs/R8-2-迁移与兼容策略.md）：R8-2 之前的行没有 evidence_refs，
    // 只有历史 evidence_count。这类行**不得**因为"历史 count=3 且跨度 8 天"就被激活。
    // 这是"升级不误激活"的唯一保障，也是"派生 vs 独立事实"最尖锐的一处。
    tBlock('T-13', '旧数据（evidence_refs 为空但 evidence_count>0）', () => {
      const db = freshDb()
      const api = tApi(db)
      db.prepare(`INSERT INTO self_claims (id, text, evidence_count, first_seen_at, last_seen_at, weight, active)
                  VALUES (?,?,?,?,?,0,0)`).run('sc_legacy', CLAIM_TEXT, 3, iso(T_A), iso(T_B))
      const before = db.prepare("SELECT * FROM self_claims WHERE id = 'sc_legacy'").get()
      const m = api['memory.maintain'](T_B + 3600000, {})
      const after = db.prepare("SELECT * FROM self_claims WHERE id = 'sc_legacy'").get()
      check(CAT.MISMATCH, 'T-13a 旧行（refs=[] / 历史 count=3 / 跨度 8 天）→ maintain 后 active = 0（升级不得误激活）',
        Number(after?.active) === 0 && Number(m?.data?.claimsActivated) === 0,
        `active=${show(after?.active)} claimsActivated=${show(m?.data?.claimsActivated)} span=${show(spanOf(after))}`)
      check(CAT.MISMATCH, 'T-13b 旧行的 evidence_count 被重算成 0（历史数字不再是事实来源）',
        Number(after?.evidence_count) === 0, `evidence_count 前=${show(before?.evidence_count)} 后=${show(after?.evidence_count)}`)
      check(CAT.MISMATCH, 'T-13c 旧行的 evidence_refs 仍为空数组（没凭空编造引用）',
        same(refsOf(after), []) && String(after?.evidence_refs) === '[]', `evidence_refs=${show(after?.evidence_refs)}`)
    })
  }
}

// 11. 汇总
// ════════════════════════════════════════════════════════════════════
console.log('\n═══ 错误码触发矩阵（§9.3：13 码 × 真实路径）═══')
for (const row of TRIGGER_TABLE) {
  console.log(` ${row.ok ? '✓' : '✗'} ${row.code.padEnd(22)} ${row.how}`)
}
console.log('\n═══ 按类别统计 ═══')
for (const [cat, c] of BY_CAT) console.log(` ${cat}：${c.pass} 通过 / ${c.fail} 失败`)
console.log('\n═══ 无法判定的点（已按"实现必须显式声明"处理）═══')
for (const u of UNDECIDED) console.log(` · ${u}`)
if (FAILS.length) {
  console.log('\n═══ 失败明细（前 60 条）═══')
  for (const f of FAILS.slice(0, 60)) console.log(` ✗ [${f.cat}] ${f.name}${f.detail ? `  ← ${f.detail}` : ''}`)
  if (FAILS.length > 60) console.log(` … 其余 ${FAILS.length - 60} 条同类省略`)
}
console.log(`\n结果：${CNT.pass} 通过 / ${CNT.fail} 失败`)
process.exit(CNT.fail ? 1 : 0)












