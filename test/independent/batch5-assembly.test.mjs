/**
 * 第 5 批判据（A 级 · 独立撰写）：§7.4 组装 11 步 + §7.3 CUT-P0..P5 裁剪 + §7.5 自检 10 项与写入熔断
 *
 * 唯一权威：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（不自动挑版本、不写死版本号）
 * 定位走 `../_doc.mjs` 的 `loadPinnedDoc()`（仓库根 = `test/` 的上一级；`--doc=` 可显式覆盖）
 * 本文件**只写判据**，不实现、不修改 `next/core/` 下任何文件。
 *
 * ── 期望值从哪来（每条断言都带章节号；能不写死就不写死）──────────────────────
 *  · §7.4 11 步：解析该节代码块（`1 取身份版本` … `11 生成上下文版本 + 写快照（版本钉）`）
 *  · 步数交叉：§2.3 第 7 步「见 §7.4 的 11 步」、§12.6 #24「§7.4 = 11 步」、代码块行数，三处**聚合 every**
 *  · §7.3 CUT 六级：解析裁剪优先级表六行（级别 / 内容 / 裁剪规则 / 是否「永不裁剪」）
 *  · §7.3 预算：解析 `宪法 ≤600 + 身份锚 ≤120 + 状态卡 ≤250 + 记忆包 ≤400 + 任务 ≤300 + 概览 ≤200 + 动态偏好 ≤180`，
 *    以及 `内容预算 = … = 2050` / `合计目标 = 2050 + 600 = 2650`；再与 §11 `dlcm.budget` / `dlcm.toolSchema` 两行**双向**核对；
 *    再与 §7.2 的 `≤120 字` / `≤180 字` 三处一致核对（§12.6 #4/#5）
 *  · §7.5 自检 10 项：解析表 10 行（# / 检查 / 判据 / 失败等级），失败等级分布（fail/warn）也由文档解析，不写死
 *  · §7.4 快照字段 11 个：解析 `**快照字段**：snapshot_id / model / … / body_hash`
 *
 * ── 本批判据钉死的契约（文档只规定"做什么"，未规定"叫什么"；与批 3/批 4 同规矩）
 *    · 入口名不唯一：`probe` 一组候选，任一命中即算存在（见 SYM）
 *    · 行为载荷一律**单一对象入参**（`assembleContext({db, query, …})`），并允许超集字段
 *    · 下列"形状类"要求在文档里没有逐字定义 → 判据要求**实现显式声明**，失败归类 `contract`
 *        1) 11 步每一步除 name 外还要有 input / output（任务要求"名字、顺序、输入输出"）
 *        2) 组装结果带 `steps`（或 trace）以暴露**执行序**——否则"顺序错必须红"无从观察
 *        3) 结果带 `excluded`（被闸剔除项 + gate: 'G1'|'G2'）——§10.1 要求两道闸不可合并，归属必须可核对
 *        4) 自检项带稳定 `key`，且 `runSelfCheck` 接受 `faults`（按 key 注入反例）——§7.5「每项都必须能失败」
 *        5) 段名与裁剪级别可机器核对（SEGMENTS / CUT 声明的 key、docName、budget）
 *    · 以上每一条都在失败消息里写明"文档未定义，实现必须显式声明"，不假装文档有规定
 *
 * ── 判据钉死的读法（文档未明说，改动需成对改断言）
 *   A-01 **"稳定前缀"= 宪法/安全规则 + 身份锚 + 口癖**（§7.3 两行 + 预算归属表），可变尾部 = 状态卡/记忆/任务/概览/动态偏好。
 *        P-11 / P-12 / P-13 三条一起钉死这个切分。
 *   A-02 「不注入 ≠ 删除正文」按字面执行：只断言**库行不变** + **放宽预算后重新出现**，不去猜实现有没有 caching。
 *   A-03 熔断阈值 N 文档未给数（§11 无此键；§9.2 的 `maxAttempts=5` 是 outbox 退避，不是熔断，**不得混用**）。
 *        故只断言"实现必须显式声明 N 且行为与之一致"，不写死 N。K-01 / K-03 / K-04 三条锁定这一点。
 *   A-04 **默认 privacyMode = 外发**（§10.1 G2 的位置是"注入模型之前"，模型调用即外发），
 *        故 restricted（→deny）默认不得出现在正文。O-07 钉死这一读法；若文档裁决出"本地模式也走同一闸"，
 *        改 O-07 与 O-08 两条一起改。
 *   A-05 **CUT 纯函数的预算 = 被注入项自身字符之和**（段占用可能还含分隔符，两者不是一回事）：
 *        C-36 用前者成对比较，C-36b 只要求"段占用 ≥ 内容之和"。改口径须两条一起改。
 *   A-06 顺序类断言**必须自证夹具具有区分力**：O-06a（纯算术）与 O-10（要求 excluded 带被拒项原分数）
 *        一起保证"交换第 9/10 步会产生可观测差异"，避免"夹具让分支不可达"（纪律 8）。
 *   A-07 **`body_hash` = sha256(最终正文) 的完整十六进制**（裁剪后、拼接后）。文档只说"正文哈希"，
 *        未定算法；本判据钉死 sha256-hex（P-11 对四种算法宽容，P-11b 是硬换算）。改算法须两条一起改。
 *   A-08 **"共用同一份清单" = 同一引用 + 运行时序列一致**（T-06b 引用同一性 / T-06c 声明⇄runSelfCheck /
 *        T-06d diagBoot⇄runSelfCheck）。内容相同但另起一份副本**不算**（v28 D5-12 正是这种形状）。
 *   A-09 **`injected` 的正向蕴含双向钉死**：A-21 查"前 12 字在正文"（宽），A-22 查"内容整体在正文"（严），
 *        A-24 查"被预算截掉的必须 false"。为让"截断"这条分支可达，A-23 覆写 `topK` 把记忆段顶到配额之外
 *        （12 条 × ~38 字 > 400）；**A-23a 先硬断言覆写确实生效**（参数无效 = 红），
 *        A-23 再自证"确实有条目被截断"。判据不留"若实现不支持则不可判定"的逃生舱——舱门不能由被测方控制。
 *   A-10 **`body_hash` 同一事实三处同值**：库行（P-11b）、返回对象（P-11d）、两者互等（P-11c）。
 *        只守库行会漏掉"返回值换成常量/16 位截断"这类缺陷（v29 D5-13b：同一事实两个出口，只守了一个）。
 *   A-11 **§12.6 #3 的"七层齐备"查的是层定义，不是"每个段落刚好占一层"**（人类裁决 D-3）：
 *        §7.3 只有 7 个段落，而 §3.4 的 C1/C2 各收两段（锚+偏好 / 状态卡+任务）、C5/C6 是记忆三档
 *        （pinned/quote）而非独立段落。若按"一段一层"查，**错位反而会全部覆盖七层而假绿**——这正是原缺陷的形状。
 *        故：定义/顺序/来源三项以 `LAYER_TABLE`（§3.4 表）为据；段落归属逐条按 §3.4「数据来源」栏钉死
 *        （constitution→C0 / anchor·prefs→C1 / stateCard·task→C2 / overview→C4 / memory ∈ {C3,C5,C6}）。
 *   A-12 **快照明细 = 层账本**：每层一条（本次无内容记 0 字），否则"该层这次没写"与"该层不存在"不可分辨，
 *        §12.6 #3 的"覆盖七层"在运行时无从验证。D3-20 钉死这一点（文档未逐字规定，故标 contract 口径）。
 *   A-13 **E-1 裁决（配额固定 + CUT-P 阶梯）的判据读法**：
 *        ① §7.3 七段配额是**段自身上限**，任何内容预算下都不缩（E1-01）；`quotaSum` 与 `contentBudget` 分开记（E1-02）。
 *        ② 预算不足按 CUT-P 从大到小处理：P0/P1 保护 → P2 压缩并**用压缩后长度重算** → P3+ 整段裁（E1-04/04b/08）。
 *        ③ P0/P1 自身超预算必须 `overflow.declared` 且点名 `forced_prefix`，不得静默裁（E1-06/07）；
 *           预算充足时**不得**报 overflow（E1-07b，对照）。
 *        ④ 同档竞争按**段声明顺序**（E1-10b）——"同输入同结果"在多段同优先级时的硬形态。
 *        ⑤ 旧的"等比分配 / ΣperSegment 守恒到 available"期望值**作废**（本文档从未写等比；§7.3 只给各段上限）。
 *   A-14 **A-5 追认裁决：P0/P1 保护是双状态，不是一个布尔**（人类 2026-11-10）：
 *        · `protectedIntact`（比较基准 = **进入阶梯前的展示文本**）只证明 **CUT-P 预算裁剪**没破坏受保护内容；
 *        · `protectedDisplayTruncated` 单独表达"展示层按 §7.2 的 120 字上限截过它"；
 *        · 二者**可同时成立**（长锚场景就是 {intact:true, displayTruncated:非空}），A5-01 钉死这个组合；
 *        · 由此 `protectedIntact=true` **不得**被当成"最终展示文本完整"（A5-05 要求展示 ≠ 完整且完整可取）。
 *        与 E1-06 的关系：C0/C1 的**展示**文本允许被 A-5 截断，故 E1-06 对 anchor 比 `preLadderText`，
 *        对 constitution 比完整原文——**两者不冲突**（宪法没有 A-5 展示上限，锚有）。
 *        「fullText 与库内原文逐字相等」按 `name=…; relation=…` 的组装事实读作"逐字**包含**库内 name"（A5-05），
 *        整串相等在结构上不可能（锚是组装串），若要整串相等须裁决 fullText 的语义。
 *   A-15 **§7.5 #4 的能力边界只判"声明"，不判"生命周期"**（人类 2026-11-10 裁决）：
 *        设计原文要"过期/被取代/撤回的档案不得标记为当前有效"，但 schema 无档案生命周期状态载体
 *        ⇒ 第一版只做**内容一致性**，并且**不得据此宣称**已验证生命周期。故本批判据只守两件事：
 *        S-32a 机器可读声明（scope/lifecycleChecked/notChecked/checks⇄行为）不得升格；
 *        S-32b 同一事实的文字（name/criterion/reason/extendWhen/checks）不得升格、name 逐字对齐文档。
 *        **本批不判**"档案是否过期/被取代/撤回"——有正式载体 + 迁移规则 + 可验证查询接口后再补，
 *        不得为使判据通过而虚构状态或放宽断言；`lifecycleChecked:false` 也不得被读成"该项不检查任何东西"。
 *
 * ── 写法纪律（前 4 批 25 轮变异检验沉淀，逐条对应）
 *  1 期望值来自文档（能解析就解析；写死数字标章节）→ 见上
 *  2 双向：既查"该有的有"，也查"多出来的"（11 步 / CUT 六级 / 10 项自检 / 7 段预算 一律集合相等）
 *  3 单向检查是最顽固的漏洞 → 三组对应关系**两个方向都断言**：
 *      11 步清单↔实现（D-*）｜ CUT 顺序↔裁剪行为（C-* / C-B*）｜ 自检清单↔诊断端点（S-* / T-*）
 *  4 返回数组：排序后逐元素相等 + 无重复 + 元素类型正确（okArrStrict）
 *  5 返回对象：允许列集从 `PRAGMA table_info` / core 里的声明反推（P-01..P-04）
 *  6 纯函数 vs 管线成对（applyCuts ⇄ 真组装的注入集）
 *  7 每条守卫配"不该触发时确实没触发"的对照（N-1 次不熔断 / 只 warn 不熔断 / 宽预算不裁）
 *  8 夹具让分支不可达是常见坑 → 夹具自带"交换两步确实产生不同结果"的自校验（X-15 / X-16）
 *  9 声明必须有行为锚 → 每份声明都有一条"由声明换算期望值"的成对断言
 * 10 判据不得依赖墙钟 → `T0 = 2026-01-01T00:00:00Z` 写死，时间一律经载荷传入
 * 11 同一常量重复时用"聚合 every + 违规者清单"（不用逐条 no-dup 掩盖第 5 个坏值）
 * 12 文档未定义的不发明期望值 → 断言"实现必须显式声明"
 * 13 单文件、自带计数、末尾 `结果：N 通过 / M 失败`、有失败 `process.exit(1)`
  * 断言 id 前缀 = A/C/K/P/X/O/E1/A5（已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
const REPO = path.resolve(CORE, '..')                    // 仓库根（新仓 PersonalMemory；旧布局是 mind-persona/next）
const WORKSPACE = REPO                                     // 兼容旧名：仓库根

// ═══════════════════════════ 0. 计数与断言 ═══════════════════════════
const R = { pass: 0, fail: 0, rows: [], secs: {} }
let CUR = 'init'

function sec(name) {
  CUR = name
  if (!R.secs[name]) R.secs[name] = { pass: 0, fail: 0 }
}

/** cls: impl=实现缺失 ｜ wrong=与文档不符 ｜ contract=判据钉死的契约 ｜ doc=文档未定义（只要求显式声明） */
function ok(id, cond, msg, cls = 'wrong') {
  const full = `${CUR}/${id}`
  if (cond === true) { R.pass++; R.secs[CUR].pass++; return true }
  R.fail++
  R.secs[CUR].fail++
  R.rows.push({ id: full, msg, cls })
  return false
}

const fmt = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(9)))
  if (typeof v === 'string') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(fmt).join(',')}]`
  try { return JSON.stringify(v) } catch { return String(v) }
}

function eq(id, actual, expected, msg, cls = 'wrong') {
  const same = typeof actual === 'number' && typeof expected === 'number'
    ? Object.is(actual, expected) || Math.abs(actual - expected) < 1e-12
    : JSON.stringify(actual) === JSON.stringify(expected)
  return ok(id, same, `${msg}｜期望 ${fmt(expected)}，实得 ${fmt(actual)}`, cls)
}

const isObj = (v) => v !== null && typeof v === 'object'
const isFn = (v) => typeof v === 'function'
const pick = (o, keys) => {
  if (o === null || o === undefined) return undefined
  if (typeof o !== 'object') return o
  for (const k of keys) if (o[k] !== undefined) return o[k]
  return undefined
}
const arr = (v) => (Array.isArray(v) ? v : [])
const norm = (s) => String(s ?? '')
  .replace(/[`*]/g, '')
  .replace(/（/g, '(').replace(/）/g, ')')
  .replace(/\s*\+\s*/g, ' + ')
  .replace(/\s+/g, ' ')
  .trim()

function missing(id, msg) { return ok(id, false, `实现缺失：${msg}`, 'impl') }

/** 记录"整块不可达"（不逐条刷屏，但要在报告里点名，免得把"没测"当成"通过"） */
const SKIPPED = []
function skipBlock(name, why) { SKIPPED.push({ name, why }) }

function dupsOf(list) {
  const seen = new Set(); const d = []
  for (const x of list || []) { if (seen.has(x)) d.push(x); seen.add(x) }
  return d
}

/** 数组三件套（纪律 4）：是数组 + 无重复 + 元素类型正确 + 逐元素相等 */
function okArrStrict(id, actual, expected, typeCheck = () => true, msg = '') {
  if (!ok(`${id}a`, Array.isArray(actual), `${msg}｜必须是数组（不得 null/undefined）`)) return false
  const dup = dupsOf(actual)
  ok(`${id}b`, dup.length === 0, `${msg}｜无重复｜重复项 ${fmt(dup)}`)
  ok(`${id}c`, actual.every(typeCheck), `${msg}｜元素类型正确｜${fmt(actual.filter((x) => !typeCheck(x)))} 不合规`)
  return ok(`${id}d`, JSON.stringify(actual) === JSON.stringify(expected),
    `${msg}｜逐元素相等｜期望 ${fmt(expected)}，实得 ${fmt(actual)}`)
}

/** 聚合式双向集合比较（纪律 11）：返回 {missing, extra} */
function setDiff(actual, expected) {
  const A = new Set(actual || []); const E = new Set(expected || [])
  return {
    missing: [...E].filter((x) => !A.has(x)),
    extra: [...A].filter((x) => !E.has(x)),
  }
}

/** 同一常量在 N 处出现时的"聚合 every + 违规者清单" */
function okAllSame(id, pairs, msg, cls = 'wrong') {
  const bad = pairs.filter(([name, actual, expected]) => {
    if (typeof actual === 'number' && typeof expected === 'number') {
      if (!Number.isFinite(actual) || !Number.isFinite(expected)) return true   // NaN 不得算"相等"
      return !(Object.is(actual, expected) || Math.abs(actual - expected) < 1e-12)
    }
    return JSON.stringify(actual) !== JSON.stringify(expected)
  })
  return ok(id, pairs.length > 0 && bad.length === 0,
    `${msg}｜共查 ${pairs.length} 处，违规 ${bad.length} 处：`
    + bad.map(([n, a, e]) => `${n} 期望 ${fmt(e)} 实得 ${fmt(a)}`).join('；'), cls)
}

// ═══════════════════════════ 1. 文档锚（钉死 PINNED_DOC_VERSION）═══════════════════════════
// 文档定位统一走 test/_doc.mjs（本文件不再自己算路径）
const DOC = loadPinnedDoc()

function sliceDoc(startMarker, endMarker) {
  const i = DOC.text.indexOf(startMarker)
  if (i < 0) throw new Error(`文档缺少锚点：${startMarker}`)
  const j = endMarker ? DOC.text.indexOf(endMarker, i + startMarker.length) : -1
  return DOC.text.slice(i, j > 0 ? j : DOC.text.length)
}

const S72 = sliceDoc('### 7.2 用户档案', '### 7.3 预算')
const S73 = sliceDoc('### 7.3 预算', '### 7.4 组装 11 步')
const S74 = sliceDoc('### 7.4 组装 11 步 + 快照', '### 7.5 重建协议')
const S75 = sliceDoc('### 7.5 重建协议', '### 7.6 压缩协同与生命周期')
const S23 = sliceDoc('### 2.3 一次请求的 12 步', '## 3. 命名规范')
const S32 = sliceDoc('### 3.2 三套编号的命名空间', '### 3.3 全局禁令')
const S11 = sliceDoc('## 11. 参数体系', '## 12. 评测与验收')
const S126 = sliceDoc('### 12.6 文档一致性自动检查', '### 12.7 候选准入')
const S101 = sliceDoc('### 10.1 隐私三层', '### 10.2 权限在执行层')

const num = (s) => {
  const m = /(\d+)/.exec(String(s))
  return m ? Number(m[1]) : NaN
}

// ── §7.4 11 步 ──────────────────────────────────────────────────────────
const STEP_BLOCK = (S74.match(/```[\s\S]*?```/) || [''])[0]
const DOC_STEPS = STEP_BLOCK.split('\n')
  .map((l) => /^\s*(\d+)\s+(\S.*?)\s*$/.exec(l))
  .filter(Boolean)
  .map((m) => ({ n: Number(m[1]), name: norm(m[2]) }))

// ── §7.3 CUT 六级 ───────────────────────────────────────────────────────
const DOC_CUTS = S73.split('\n')
  .filter((l) => /\*\*\s*CUT-P\d\s*\*\*/.test(l))
  .map((l) => {
    const cells = l.split('|').map((c) => c.trim()).filter((c) => c !== '')
    const level = (/CUT-P(\d)/.exec(cells[0]) || [])[0] || ''
    return {
      level,
      n: Number((/CUT-P(\d)/.exec(cells[0]) || [])[1]),
      content: norm(cells[1] || ''),
      rule: norm(cells[2] || ''),
      neverCut: /永不裁剪/.test(cells[2] || ''),
    }
  })
  .filter((c) => c.level)

// ── §7.5 自检 10 项 ─────────────────────────────────────────────────────
const DOC_CHECKS = S75.split('\n')
  .filter((l) => /^\|\s*\d+\s*\|/.test(l))
  .map((l) => {
    const cells = l.split('|').map((c) => c.trim())
    // cells[0] === ''（首 | 之前），cells[1] = #, cells[2] = 检查, cells[3] = 判据, cells[4] = 失败等级
    return {
      n: Number(cells[1]),
      name: norm(cells[2]),
      criterion: norm(cells[3]),
      // 文档 #6 写作 `warn（新装正常）`：等级只取表头词，括注另存
      level: ((/(fail|warn)/.exec(cells[4] || '') || [])[1] || norm(cells[4])),
      levelNote: norm(cells[4]).replace(/^(fail|warn)\s*\(?/, '').replace(/\)$/, ''),
    }
  })
  .filter((c) => Number.isFinite(c.n) && c.level)

// ── §7.4 快照 11 字段 ───────────────────────────────────────────────────
const DOC_SNAP = (() => {
  const m = /\*\*快照字段\*\*[：:]\s*`([^`]+)`/.exec(S74)
  if (!m) return []
  return m[1].split('/').map((s) => s.trim()).filter(Boolean)
})()

// ── §7.3 预算（含 §11 / §7.2 三处一致）────────────────────────────────────
const DOC_BUDGET = (() => {
  const g = (re) => { const m = re.exec(S73); return m ? Number(m[1]) : NaN }
  const b = {
    constitution: g(/宪法\s*≤\s*(\d+)/),
    anchor: g(/身份锚\s*≤\s*(\d+)/),
    stateCard: g(/状态卡\s*≤\s*(\d+)/),
    memory: g(/记忆包\s*≤\s*(\d+)/),
    task: g(/任务\s*≤\s*(\d+)/),
    overview: g(/概览\s*≤\s*(\d+)/),
    prefs: g(/动态偏好\s*≤\s*(\d+)/),
    toolSchema: g(/工具\s*schema\s*[：:]?\s*≤\s*(\d+)/i),
  }
  const totalM = /内容预算\s*=\s*([\d+\s]+?)=\s*(\d+)/.exec(S73)
  b.sumExpression = totalM ? totalM[1].replace(/\s/g, '') : ''
  b.contentTotal = totalM ? Number(totalM[2]) : NaN
  const grandM = /合计目标\s*=\s*(\d+)\s*\+\s*(\d+)\s*=\s*(\d+)/.exec(S73)
  b.grandBase = grandM ? Number(grandM[1]) : NaN
  b.grandTool = grandM ? Number(grandM[2]) : NaN
  b.grandTotal = grandM ? Number(grandM[3]) : NaN
  return b
})()

/** §7.2 档案两段长度（§12.6 #4 要求 §7.2/§7.3/§11 三处 180 一致） */
const DOC_PROFILE_LIMITS = [...S72.matchAll(/≤\s*(\d+)\s*字/g)].map((m) => Number(m[1]))

/** §11 `dlcm.budget` 行解析 */
const DOC_BUDGET_11 = (() => {
  const row = S11.split('\n').find((l) => /dlcm\.budget/.test(l)) || ''
  const seq = [...row.matchAll(/(宪法|身份锚|状态卡|记忆|任务|概览|动态偏好)\s*(\d+)/g)]
    .map((m) => ({ key: m[1], value: Number(m[2]) }))
  const total = /内容合计\s*(\d+)/.exec(row)
  const toolRow = S11.split('\n').find((l) => /dlcm\.toolSchema/.test(l)) || ''
  const tool = /(\d+)\s*（另算）/.exec(toolRow)
  const grand = /合计目标\s*\*{0,2}\s*(\d+)/.exec(toolRow)
  return {
    items: seq,
    contentTotal: total ? Number(total[1]) : NaN,
    toolSchema: tool ? Number(tool[1]) : NaN,
    grandTotal: grand ? Number(grand[1]) : NaN,
    raw: row,
  }
})()

/** §2.3 / §12.6 里的步数声明（与 §7.4 代码块交叉） */
const DOC_STEP_CLAIMS = {
  s23: (() => { const m = /§7\.4\s*的\s*(\d+)\s*步/.exec(S23); return m ? Number(m[1]) : NaN })(),
  s126: (() => { const m = /§7\.4\s*=\s*(\d+)\s*步/.exec(S126); return m ? Number(m[1]) : NaN })(),
  s23Steps: S23.split('\n').filter((l) => /^\|\s*\d+\s*\|/.test(l)).length,
  block: DOC_STEPS.length,
}

/** §3.2 的 CUT-P 命名空间声明（`CUT-P0` – `CUT-P5`） */
const DOC_CUT_RANGE = (() => {
  const m = /`CUT-P(\d)`\s*[–\-—]\s*`CUT-P(\d)`/.exec(S32)
  return m ? { from: Number(m[1]), to: Number(m[2]) } : { from: NaN, to: NaN }
})()

/** §10.1 两道闸的时刻表（G1 在打分之前 / G2 在注入之前） */
const DOC_GATE_TEXT = {
  g1BeforeScore: /召回打分\*\*之前\*\*/.test(S101) || /打分\*\*之前\*\*/.test(S101),
  g2BeforeInject: /注入模型\*\*之前\*\*/.test(S101) || /注入\*\*之前\*\*/.test(S101),
}

// ── §3.4 上下文层 C0–C6（§12.6 #3 的唯一定义来源）────────────────────────
const S34 = sliceDoc('**上下文层 C0–C6**', '## 4. 数据模型')
const DOC_LAYERS = S34.split('\n')
  .filter((l) => /^\|\s*C\d\s*\|/.test(l))
  .map((l) => {
    const cells = l.split('|').map((c) => c.trim())
    return { id: norm(cells[1]), name: norm(cells[2]), source: norm(cells[3]) }
  })

/** §12.6 #3 自己声明的层数（与 §3.4 表行数、§3.2 命名空间范围三方交叉） */
const DOC_LAYER_COUNT_126 = (() => {
  const row = S126.split('\n').find((l) => /^\|\s*3\s*\|/.test(l)) || ''
  const cells = row.split('|').map((c) => c.trim())
  // 第三列逐字是 `C0–C6 = 7`（en-dash U+2013）。**不能取该列第一个数字**——那是 C0 的 0。
  const cell = cells[3] || ''
  const m = /=\s*(\d+)/.exec(cell) || /(\d+)/.exec(cell.replace(/^[A-Za-z]+\d+\s*[–\-—]\s*[A-Za-z]+\d+/, ''))
  return { n: m ? Number(m[1]) : NaN, raw: cell }
})()
const DOC_CTX_RANGE = (() => {
  const m = /`CTX-C(\d)`\s*[–\-—]\s*`CTX-C(\d)`/.exec(S32)
  return m ? { from: Number(m[1]), to: Number(m[2]) } : { from: NaN, to: NaN }
})()

/**
 * §3.4「数据来源」→ 段落该落哪一层（**判据读法，逐条标章节，见头部 A-11**）
 * 只钉文档明写的几层；`memory`（命中条目）文档按三档分列在 C3/C5/C6，不发明具体某一层。
 */
const REQUIRED_LAYER_OF = {
  constitution: 'C0',   // §3.4 C0 数据来源 `constitution`
  anchor: 'C1',         // §3.4 C1 `persons`；§7.2 档案拆「稳定身份锚」
  prefs: 'C1',          // §7.2 档案拆「动态偏好片段」——两段同属 C1
  stateCard: 'C2',      // §3.4 C2 `state_kv`
  task: 'C2',           // §3.4 C2 明写「+ 当前任务」
  overview: 'C4',       // §3.4 C4 `narratives(daily/week)`，段名即「中期概览」
}
const MEMORY_LAYERS = ['C3', 'C5', 'C6']   // §3.4 C3 详情卡 / C5 pinned+milestones+高S / C6 memory_sources·quote

/** 纯检查器：段落→层 的具体归属（返回违规清单；空 = 合格） */
function layerSpecificProblems(map) {
  const probs = []
  const get = (seg) => norm(map && map[seg])
  for (const [seg, want] of Object.entries(REQUIRED_LAYER_OF)) {
    const got = get(seg)
    if (got !== want) probs.push(`${seg} 期望 ${want} 实得 ${got || '(缺)'}`)
  }
  const mem = get('memory')
  if (mem && !MEMORY_LAYERS.includes(mem)) probs.push(`memory 期望 ∈ {${MEMORY_LAYERS.join('|')}} 实得 ${mem}`)
  return probs
}
/** 纯检查器：句子级合法域（层名必须在 C0–C6 内） */
function layerDomainProblems(map, docIds) {
  const ids = new Set((docIds || []).map((x) => norm(x)))
  const probs = []
  for (const [seg, layer] of Object.entries(map || {})) {
    const v = norm(layer).replace(/^ctx\./, '')
    if (!ids.has(v)) probs.push(`${seg}→${fmt(layer)} 不在 ${[...ids].join('/')} 内`)
  }
  return probs
}

// ═══════════════════════════ 2. 契约符号发现（文档未规定名字）═══════════════════════════
const MODS = []
const IMPORT_FAILS = []
for (const f of fs.readdirSync(CORE).filter((x) => x.endsWith('.js')).sort()) {
  try {
    const mod = await import(pathToFileURL(path.join(CORE, f)).href)
    MODS.push({ name: f.replace(/\.js$/, ''), mod })
  } catch (e) { IMPORT_FAILS.push({ file: f, error: String(e && e.message) }) }
}
const SYMS = new Map()
for (const { name, mod } of MODS) {
  for (const [k, v] of Object.entries(mod)) if (!SYMS.has(k)) SYMS.set(k, { value: v, mod: name })
}
function findSym(aliases) {
  for (const a of aliases) if (SYMS.has(a)) return { ...SYMS.get(a), alias: a }
  return null
}
/**
 * "装配包装层"探测（P-11e 的 else 分支用，第八轮 A 组 §18.3）：
 * 输入一组**函数**导出名，返回"像包装层但没被 SYM.wrap 认出"的那些。
 * 纯函数（只吃名字），所以可以拿合成名字做反向自证——自证见 P-11e-自证。
 */
function scanThirdExit(fnNames) {
  const WRAPISH = /^(assemble|wrap|package|build)\w*(turn|withsteps|wrapped|wrapper|forcall)/i
  return fnNames.filter((n) => !SYM.wrap.includes(n) && WRAPISH.test(String(n)))
}

const SYM = {
  assemble: ['assembleContext', 'assembleDLCM', 'assemble', 'buildContext', 'assembleForTurn', 'dlcmAssemble'],
  applyCuts: ['applyCuts', 'cutByPriority', 'trimToBudget', 'applyCutPriorities', 'budgetCut', 'cutToBudget'],
  selfCheck: ['runSelfCheck', 'selfCheck', 'selfCheckAll', 'runContinuityCheck', 'continuitySelfCheck', 'checkContinuity'],
  diagBoot: ['diagBoot', 'bootDiag', 'runBootSelfCheck', 'bootSelfCheck', 'diagBootSelfCheck'],
  wrap: ['assembleForTurn', 'assembleWithSteps', 'assembleWrapped', 'wrapAssembled'],
  // §9.1 只读方法（K-09/K-10 要用真实读 API，不许 SQL 直读冒充）
  readPath: ['readArchivedQuote', 'memoryQuery', 'queryMemories', 'readMemory', 'getMemory', 'loadMemory', 'recallMemories'],
  breaker: ['createWriteBreaker', 'createBreaker', 'writeBreaker', 'WriteBreaker', 'createWriteCircuit', 'writeCircuitBreaker'],
  stepsDecl: ['ASSEMBLY_STEPS', 'DLCM_ASSEMBLY_STEPS', 'ASSEMBLE_STEPS', 'ASSEMBLY_STEP_ORDER', 'CONTEXT_ASSEMBLY_STEPS'],
  layerMap: ['SEGMENT_LAYERS', 'SEGMENT_TO_LAYER', 'SEGMENT_LAYER', 'LAYERS_BY_SEGMENT', 'SEG_LAYERS'],
  layerTable: ['LAYER_TABLE', 'CTX_LAYERS', 'LAYER_SOURCES', 'CTX_TABLE', 'CONTEXT_LAYERS', 'CTX_LAYERS_TABLE'],
  cutDecl: ['CUT_PRIORITIES', 'CUT_ORDER', 'CUT_LEVELS', 'CUT_P_LADDER', 'CUT_PRIORITY'],
  checkDecl: ['SELF_CHECK_ITEMS', 'SELF_CHECKS', 'CONTINUITY_CHECKS', 'SELF_CHECK_LIST', 'BOOT_SELF_CHECKS'],
  segmentDecl: ['ASSEMBLY_SEGMENTS', 'CONTEXT_SEGMENTS', 'BUDGET_SEGMENTS', 'SEGMENT_BUDGETS', 'ASSEMBLY_SEGMENT_ORDER'],
  breakerDecl: ['WRITE_BREAKER', 'CIRCUIT_BREAKER', 'BREAKER_POLICY', 'WRITE_BREAKER_POLICY', 'WRITE_CIRCUIT'],
}
const FOUND = {}
for (const [k, aliases] of Object.entries(SYM)) FOUND[k] = findSym(aliases)
const has = (k) => FOUND[k] !== null && FOUND[k] !== undefined
  && (['assemble', 'applyCuts', 'selfCheck', 'breaker', 'diagBoot'].includes(k) ? isFn(FOUND[k].value) : FOUND[k].value !== undefined)
const V_ = (k) => (FOUND[k] ? FOUND[k].value : undefined)
const implReady = Object.keys(SYM).filter(has).length

function requireSym(key, id, what) {
  if (has(key)) return true
  missing(id, `${what}（候选名：${SYM[key].join(' / ')}；已扫 core/*.js 共 ${MODS.length} 个模块）`)
  skipBlock(CUR, `缺 ${what}`)
  return false
}

// ═══════════════════════════ 3. 文档自检（先证明判据自己没读错）═══════════════════════════
sec('文档解析自检')

ok('X-01', DOC_STEPS.length === 11, `§7.4 代码块应解析出 11 行计划步骤（实得 ${DOC_STEPS.length}）`)
ok('X-02', dupsOf(DOC_STEPS.map((s) => s.n)).length === 0
  && JSON.stringify(DOC_STEPS.map((s) => s.n)) === JSON.stringify([...Array(DOC_STEPS.length).keys()].map((i) => i + 1)),
  `§7.4 步骤编号必须 1..N 连续且不重复（实得 ${fmt(DOC_STEPS.map((s) => s.n))}）`)
ok('X-03', dupsOf(DOC_STEPS.map((s) => s.name)).length === 0,
  `§7.4 十一步名字不得重名（重复：${fmt(dupsOf(DOC_STEPS.map((s) => s.name)))}）`)
okAllSame('X-04', [
  ['§7.4 代码块行数', DOC_STEP_CLAIMS.block, DOC_STEPS.length],
  ['§2.3「见 §7.4 的 N 步」', DOC_STEP_CLAIMS.s23, DOC_STEPS.length],
  ['§12.6 #24「§7.4 = N 步」', DOC_STEP_CLAIMS.s126, DOC_STEPS.length],
], '§7.4 步数三处声明必须一致（§2.3 / §12.6 #24 / 代码块）')
ok('X-05', DOC_STEP_CLAIMS.s23Steps === 12,
  `§2.3 是 12 步总体流程，§7.4 是其第 7 步的展开（父子关系，实得 §2.3 行数 ${DOC_STEP_CLAIMS.s23Steps}）`)

ok('X-06', DOC_CUTS.length === 6, `§7.3 裁剪优先级表应解析出 6 行（实得 ${DOC_CUTS.length}）`)
okAllSame('X-07', [
  ['§7.3 表行数 − 1', DOC_CUTS.length - 1, DOC_CUT_RANGE.to],
  ['§3.2 命名空间下界', DOC_CUT_RANGE.from, 0],
], '§7.3 表与 §3.2 命名空间必须一致（CUT-P0 – CUT-P5）')
ok('X-08', JSON.stringify(DOC_CUTS.map((c) => c.n)) === JSON.stringify([0, 1, 2, 3, 4, 5]),
  `§7.3 CUT 级别必须连续无空号（实得 ${fmt(DOC_CUTS.map((c) => c.level))}）`)
ok('X-09', JSON.stringify(DOC_CUTS.filter((c) => c.neverCut).map((c) => c.level).sort()) === JSON.stringify(['CUT-P0', 'CUT-P1']),
  `§7.3「永不裁剪」的只有 CUT-P0 / CUT-P1（实得 ${fmt(DOC_CUTS.filter((c) => c.neverCut).map((c) => c.level))}）`)

ok('X-10', DOC_CHECKS.length === 10, `§7.5 连续性自检表应解析出 10 项（实得 ${DOC_CHECKS.length}）`)
ok('X-11', JSON.stringify(DOC_CHECKS.map((c) => c.n)) === JSON.stringify([...Array(DOC_CHECKS.length).keys()].map((i) => i + 1)),
  `§7.5 自检项编号必须 1..10 连续（实得 ${fmt(DOC_CHECKS.map((c) => c.n))}）`)
ok('X-12', DOC_CHECKS.every((c) => c.level === 'fail' || c.level === 'warn')
  && DOC_CHECKS.some((c) => c.level === 'fail') && DOC_CHECKS.some((c) => c.level === 'warn'),
  `§7.5 失败等级只有 fail / warn 两档（实得 ${fmt(DOC_CHECKS.map((c) => c.level))}）`)
ok('X-13', dupsOf(DOC_CHECKS.map((c) => c.name)).length === 0,
  `§7.5 十项检查名不得重名（重复：${fmt(dupsOf(DOC_CHECKS.map((c) => c.name)))}）`)

ok('X-14', DOC_SNAP.length === 11, `§7.4 快照字段应解析出 11 个（实得 ${DOC_SNAP.length}：${fmt(DOC_SNAP)}）`)

ok('X-15', DOC_BUDGET.constitution === 600 && DOC_BUDGET.anchor === 120 && DOC_BUDGET.stateCard === 250
  && DOC_BUDGET.memory === 400 && DOC_BUDGET.task === 300 && DOC_BUDGET.overview === 200
  && DOC_BUDGET.prefs === 180 && DOC_BUDGET.toolSchema === 600,
  `§7.3 七块预算 + 工具 schema 必须解析出 600/120/250/400/300/200/180/600（实得 ${fmt(DOC_BUDGET)}）`)
ok('X-16', DOC_BUDGET.contentTotal === 2050 && DOC_BUDGET.sumExpression === '600+120+250+400+300+200+180',
  `§7.3 内容预算 2050 必须等于其自身加法（实得 ${fmt(DOC_BUDGET.sumExpression)} = ${DOC_BUDGET.contentTotal}）`)
ok('X-17', DOC_BUDGET.grandTotal === DOC_BUDGET.grandBase + DOC_BUDGET.grandTool
  && DOC_BUDGET.grandTotal === 2650,
  `§7.3 合计目标 2650 = 2050 + 600（实得 ${fmt(DOC_BUDGET.grandBase)}+${fmt(DOC_BUDGET.grandTool)}=${fmt(DOC_BUDGET.grandTotal)}）`)
okAllSame('X-18', [
  ['§11 内容合计', DOC_BUDGET_11.contentTotal, DOC_BUDGET.contentTotal],
  ['§11 合计目标', DOC_BUDGET_11.grandTotal, DOC_BUDGET.grandTotal],
  ['§11 工具 schema', DOC_BUDGET_11.toolSchema, DOC_BUDGET.toolSchema],
], '§12.6 #5：§7.3 与 §11 的预算总和必须同值')
ok('X-19', DOC_BUDGET_11.items.length === 7, `§11 dlcm.budget 行应解析出 7 块（实得 ${DOC_BUDGET_11.items.length}）`)
okAllSame('X-20', DOC_BUDGET_11.items.map((it) => [`§11 ${it.key}`, it.value,
  DOC_BUDGET[({ 宪法: 'constitution', 身份锚: 'anchor', 状态卡: 'stateCard', 记忆: 'memory', 任务: 'task', 概览: 'overview', 动态偏好: 'prefs' })[it.key]]]),
  '§12.6 #4：§7.3 与 §11 的每一块预算必须同值')
okAllSame('X-21', [
  ['§7.2 稳定身份锚', DOC_PROFILE_LIMITS[0], DOC_BUDGET.anchor],
  ['§7.2 动态偏好', DOC_PROFILE_LIMITS[1], DOC_BUDGET.prefs],
  ['§7.3 动态偏好', DOC_BUDGET.prefs, 180],
  ['§11 动态偏好', (DOC_BUDGET_11.items.find((i) => i.key === '动态偏好') || {}).value, 180],
], '§12.6 #4：动态偏好 180 / 身份锚 120 在 §7.2 / §7.3 / §11 三处一致')
ok('X-22', DOC_GATE_TEXT.g1BeforeScore && DOC_GATE_TEXT.g2BeforeInject,
  '§10.1「两道闸的执行位置」必须写明 G1 在召回打分之前、G2 在注入之前')

// §12.6 #3（人类裁决 D-3）：不能只查"数字等于 7"，先把定义、顺序、约束从文档取出来
ok('X-23', DOC_LAYERS.length === 7,
  `§3.4「上下文层 C0–C6」表应解析出 7 行（实得 ${DOC_LAYERS.length}：${fmt(DOC_LAYERS.map((l) => l.id))}）`)
ok('X-24', JSON.stringify(DOC_LAYERS.map((l) => l.id)) === JSON.stringify(['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']),
  `§3.4 层表顺序必须是 C0→C6 且连续无空号（实得 ${fmt(DOC_LAYERS.map((l) => l.id))}）`)
ok('X-25', dupsOf(DOC_LAYERS.map((l) => l.name)).length === 0
  && DOC_LAYERS.every((l) => l.name.length > 0 && l.source.length > 0),
  `§3.4 每层都必须有唯一层名与非空数据来源（空：${fmt(DOC_LAYERS.filter((l) => !l.name || !l.source).map((l) => l.id))}）`)
okAllSame('X-26', [
  ['§3.4 表行数', DOC_LAYERS.length, 7],
  ['§12.6 #3「C0–C6 = N」', DOC_LAYER_COUNT_126.n, DOC_LAYERS.length],
  ['§3.2 命名空间 CTX-C 范围长度', DOC_CTX_RANGE.to - DOC_CTX_RANGE.from + 1, DOC_LAYERS.length],
], `§12.6 #3 层数必须与 §3.4 表行数、§3.2 命名空间范围三方一致`
  + `（数字只是其中一项，不是全部；§12.6 该行原文 ${fmt(DOC_LAYER_COUNT_126.raw)}）`)
// 「必要约束」的期望值来源：先证明这些词是文档写的，不是判据编的
{
  const src = (id) => (DOC_LAYERS.find((l) => l.id === id) || {}).source || ''
  okAllSame('X-27', [
    ["§3.4 C0 来源含 constitution", /constitution/i.test(src('C0')), true],
    ["§3.4 C1 来源含 persons", /persons/i.test(src('C1')), true],
    ["§3.4 C1 来源含 memories", /memories/i.test(src('C1')), true],
    ['§3.4 C2 来源含 state_kv', /state_kv/i.test(src('C2')), true],
    ['§3.4 C2 来源含「任务」', /任务/.test(src('C2')), true],
    ['§3.4 C3 来源含「详情卡」', /详情卡/.test(src('C3')), true],
    ['§3.4 C4 来源含 narratives', /narratives/i.test(src('C4')), true],
    ['§3.4 C5 来源含 pinned', /pinned/i.test(src('C5')), true],
    ['§3.4 C5 来源含 milestones', /milestones/i.test(src('C5')), true],
    ['§3.4 C6 来源含 memory_sources', /memory_sources/i.test(src('C6')), true],
    ['§3.4 C6 来源含 quote', /quote/i.test(src('C6')), true],
  ], '§3.4「数据来源」栏必须写着这些词（层约束的期望值来源）')
}
// 判据自证：参考映射必须过，对调两层必须不过（人类裁决 D-3 第 4 条的"能失败"自证）
ok('X-28', layerSpecificProblems({
  constitution: 'C0', anchor: 'C1', stateCard: 'C2', memory: 'C3', task: 'C2', overview: 'C4', prefs: 'C1',
}).length === 0,
  '判据自证：按 §3.4 推得的参考映射必须被判为合格（否则是判据自己写错了）')
ok('X-29', layerSpecificProblems({
  constitution: 'C0', anchor: 'C1', stateCard: 'C2', memory: 'C4', task: 'C2', overview: 'C3', prefs: 'C1',
}).length > 0,
  '判据自证（反向）：把 C3↔C4 对调必须被判为不合格——否则这条断言永远不会失败')
ok('X-30', layerDomainProblems({ a: 'C0', b: 'C7', c: 'L0', d: 'ctx.C6' }, DOC_LAYERS.map((l) => l.id)).length === 2,
  '判据自证：域外层名（C7 / 裸 L0）必须被点名，ctx.C6 前缀写法必须放行')

// ═══════════════════════════ 4. §7.4 11 步：清单 ↔ 实现（双向）═══════════════════════════
sec('§7.4-11步声明')

const STEPS = V_('stepsDecl')
const stepArr = arr(STEPS)
const stepName = (s) => norm(pick(s, ['name', 'docName', 'label', 'title', 'step', 'text']))
const stepNo = (s) => Number(pick(s, ['n', 'no', 'index', 'order', 'seq', 'stepNo']))

if (!requireSym('stepsDecl', 'D-00', '11 步清单声明（ASSEMBLY_STEPS 等）')) {
  // 声明缺失时不再逐条断言，避免用 20 条"缺字段"淹没报告
} else {
  ok('D-01', Array.isArray(STEPS), `§7.4 步骤清单必须是数组（实得 ${typeof STEPS}）`, 'contract')
  ok('D-02', stepArr.length === DOC_STEPS.length,
    `§7.4 步数必须等于文档解析值 ${DOC_STEPS.length}（实得 ${stepArr.length}）`)
  ok('D-03', Object.isFrozen(STEPS) || stepArr.every((s) => Object.isFrozen(s)),
    '§12.6 #24「项数自洽」靠机器可核对：清单必须冻结，禁止运行期被改（§11「参数集中管理」同理）', 'contract')

  const nos = stepArr.map(stepNo)
  ok('D-04', nos.every((n) => Number.isInteger(n) && n >= 1),
    `§7.4 每步必须有整数序号（实得 ${fmt(nos)}）`, 'contract')
  ok('D-05', dupsOf(nos).length === 0, `§7.4 序号不得重复（重复：${fmt(dupsOf(nos))}）`)
  eq('D-06', [...new Set(nos)].sort((a, b) => a - b), DOC_STEPS.map((s) => s.n),
    '§7.4 序号集合（排序后）必须逐元素等于文档 1..11')

  // 两个方向：文档有的实现必须有；实现有的必须是文档里的
  const docNames = DOC_STEPS.map((s) => s.name)
  const implNames = stepArr.map(stepName)
  const d1 = setDiff(implNames, docNames)
  ok('D-07', d1.missing.length === 0,
    `§7.4 「该有的有」：缺步骤 ${fmt(d1.missing)}（文档 ${docNames.length} 步）`)
  ok('D-08', d1.extra.length === 0,
    `§7.4 「多出来的」：实现声明了文档没有的步骤 ${fmt(d1.extra)}（步数一旦多出来，§12.6 #24 立即失守）`)

  // 顺序：按序号排序后逐元素相等（不是集合相等）
  const byNo = [...stepArr].sort((a, b) => stepNo(a) - stepNo(b))
  eq('D-09', byNo.map(stepName), docNames, '§7.4 步骤名字按序逐元素等于文档（顺序错必须红）')
  eq('D-10', byNo.map(stepNo), DOC_STEPS.map((s) => s.n), '§7.4 序号按序逐元素等于文档')

  // 每步的输入输出（任务明确要求；文档未定义形状 → 只要求显式声明）
  const ioBad = byNo.filter((s) => {
    const i = pick(s, ['input', 'inputs', 'in', 'from'])
    const o = pick(s, ['output', 'outputs', 'out', 'to'])
    const filled = (v) => (typeof v === 'string' ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0)
    return !filled(i) || !filled(o)
  })
  ok('D-11', stepArr.length === DOC_STEPS.length && ioBad.length === 0,
    `§7.4 每步必须有显式 input / output（文档未定义其形状，实现必须显式声明）｜违规 ${ioBad.length} 步：`
    + ioBad.map((s) => stepName(s)).join('、'), 'contract')

  // 关键顺序约束：G1(5) 在召回(6) 之前，G2(9) 在裁剪(10) 之前，快照(11) 在最后
  const posOf = (kw) => byNo.findIndex((s) => stepName(s).includes(kw))
  const pG1 = posOf('G1')
  const pRecall = posOf('召回')
  const pG2 = posOf('G2')
  const pCut = posOf('预算排序与裁剪')
  const pSnap = posOf('快照')
  ok('D-12', pG1 >= 0 && pRecall >= 0 && pG1 < pRecall,
    `§7.4/§2.3：G1 候选合法性过滤必须在召回之前（G1@${pG1}，召回@${pRecall}）`)
  ok('D-13', pG2 >= 0 && pCut >= 0 && pG2 < pCut,
    `§7.4/§10.1：G2 外发闸必须在预算裁剪之前（G2@${pG2}，裁剪@${pCut}）`)
  ok('D-14', pSnap === byNo.length - 1,
    `§7.4：生成上下文版本 + 写快照必须是第 11 步（最后一步，实得位置 ${pSnap}）`)
}

// ═══════════════════════════ 5. CUT-P0..P5：声明 ↔ 行为（双向）═══════════════════════════
sec('CUT-P声明')

const CUTS = V_('cutDecl')
const cutArr = arr(CUTS)
const cutLevel = (c) => norm(pick(c, ['level', 'id', 'key', 'name', 'priority', 'cutP']))
const cutNever = (c) => pick(c, ['neverCut', 'alwaysKeep', 'keep', 'cuttable']) !== undefined
  ? (pick(c, ['neverCut', 'alwaysKeep', 'keep']) === true
    || (pick(c, ['cuttable']) === false))
  : undefined

if (!requireSym('cutDecl', 'C-00', 'CUT-P0..P5 裁剪声明')) {
  // skip
} else {
  ok('C-01', Array.isArray(CUTS), `§7.3 CUT 声明必须是数组（实得 ${typeof CUTS}）`, 'contract')
  ok('C-02', cutArr.length === DOC_CUTS.length,
    `§7.3 裁剪级数必须等于文档 ${DOC_CUTS.length} 级（实得 ${cutArr.length}）`)
  ok('C-03', cutArr.every((c) => /^CUT-P[0-5]$/.test(cutLevel(c))),
    `§7.3/§3.3 级别名必须是带前缀的 CUT-P0..P5，禁止裸写 P4（违规：${fmt(cutArr.map(cutLevel).filter((x) => !/^CUT-P[0-5]$/.test(x)))}）`)
  eq('C-04', [...new Set(cutArr.map(cutLevel))].sort(), DOC_CUTS.map((c) => c.level).slice().sort(),
    '§7.3 CUT 级别集合（排序后）双向相等')

  const byLevel = new Map(cutArr.map((c) => [cutLevel(c), c]))
  const neverDoc = DOC_CUTS.filter((c) => c.neverCut).map((c) => c.level)
  ok('C-05', neverDoc.every((lv) => {
    const c = byLevel.get(lv)
    const v = c && pick(c, ['neverCut', 'alwaysKeep', 'keep', 'cuttable'])
    return v === true || v === false
  }), '§7.3 CUT-P0/P1 必须显式声明"永不裁剪"标志（不得靠推断）', 'contract')
  const neverBad = neverDoc.filter((lv) => cutNever(byLevel.get(lv)) !== true)
  ok('C-06', neverBad.length === 0,
    `§7.3「永不裁剪」必须标在 CUT-P0 与 CUT-P1 上（未标：${fmt(neverBad)}）`)
  const cutBad = DOC_CUTS.filter((c) => !c.neverCut).map((c) => c.level)
    .filter((lv) => cutNever(byLevel.get(lv)) === true)
  ok('C-07', cutBad.length === 0,
    `§7.3 反向：P2–P5 不得标成"永不裁剪"（误标：${fmt(cutBad)}）`)

  // 内容与规则标题（双向：文档六项各有其名，实现不得少也不得多）
  const docCutContent = DOC_CUTS.map((c) => c.content)
  const implCutContent = DOC_CUTS.map((d) => norm(pick(byLevel.get(d.level) || {}, ['content', 'docName', 'label', 'what'])))
  ok('C-08', implCutContent.every((v, i) => v.length > 0 && (v === docCutContent[i] || v.includes(docCutContent[i]) || docCutContent[i].includes(v))),
    `§7.3 每级"裁掉什么"必须与文档逐项对应｜${DOC_CUTS.map((d, i) => `${d.level}:${implCutContent[i] || '空'} vs ${d.content}`).join('；')}`)

  // values.js 的 CUT_P 命名空间常量（契约常量住 core，判据只核对）
  const V_CUT = (SYMS.get('CUT_P') || {}).value
  ok('C-09', isObj(V_CUT), '§3.2 CUT-P 命名空间必须有 core 侧常量（values.js CUT_P）', 'contract')
  if (isObj(V_CUT)) {
    const keys = Object.keys(V_CUT).sort()
    eq('C-10', keys, DOC_CUTS.map((c) => `P${c.n}`).sort(), '§7.3 core 常量 CUT_P 的键集必须双向等于文档六级')
  }
}

// ═══════════════════════════ 6. 预算与段落（§7.3 / §11）═══════════════════════════
sec('预算与段落')

const SEGS = V_('segmentDecl')
const segArr = arr(SEGS)
const segKey = (s) => norm(pick(s, ['key', 'id', 'name', 'segment', 'slot']))
const segDocName = (s) => norm(pick(s, ['docName', 'label', 'title', 'name', 'content']))
/** 段落可读标签：key 常是英文、name 是中文，任何单独 pick 都会漏，必须全拼 */
const segLabel = (s) => ['key', 'id', 'name', 'docName', 'label', 'title', 'segment', 'slot']
  .map((k) => (isObj(s) && s[k] !== undefined ? String(s[k]) : '')).join(' ').trim()
const segBudget = (s) => Number(pick(s, ['budget', 'cap', 'limit', 'max', 'chars']))

// 文档七块的"名词"（用于稳健匹配：实现可以写"记忆包"/"记忆"，但七块必须一一覆盖）
const DOC_SEG_NOUNS = [
  { key: 'constitution', noun: '宪法', budget: DOC_BUDGET.constitution },
  { key: 'anchor', noun: '身份锚', budget: DOC_BUDGET.anchor },
  { key: 'stateCard', noun: '状态卡', budget: DOC_BUDGET.stateCard },
  { key: 'memory', noun: '记忆', budget: DOC_BUDGET.memory },
  { key: 'task', noun: '任务', budget: DOC_BUDGET.task },
  { key: 'overview', noun: '概览', budget: DOC_BUDGET.overview },
  { key: 'prefs', noun: '动态偏好', budget: DOC_BUDGET.prefs },
]

// 6.1 core 侧预算常量 vs 文档（这条现在就该绿：BUDGET 已在 values.js）
const CORE_BUDGET = (SYMS.get('BUDGET') || {}).value
ok('B-01', isObj(CORE_BUDGET), '§7.3 预算常量必须住在 core（values.js BUDGET）', 'contract')
if (isObj(CORE_BUDGET)) {
  okAllSame('B-02', DOC_SEG_NOUNS.map((d) => [`BUDGET.${d.key}`, Number(CORE_BUDGET[d.key]), d.budget]),
    '§7.3 七块预算（core 常量 vs 文档解析值）')
  okAllSame('B-03', [
    ['BUDGET.toolSchema', Number(CORE_BUDGET.toolSchema), DOC_BUDGET.toolSchema],
    ['BUDGET_TOTAL', Number((SYMS.get('BUDGET_TOTAL') || {}).value), DOC_BUDGET.contentTotal],
    ['BUDGET_GRAND_TOTAL', Number((SYMS.get('BUDGET_GRAND_TOTAL') || {}).value), DOC_BUDGET.grandTotal],
  ], '§7.3 工具 schema 600 / 内容 2050 / 合计 2650（core 常量 vs 文档）')
  // 反向：常量里不得多出文档没有的预算块
  const extraKeys = Object.keys(CORE_BUDGET).filter((k) => !DOC_SEG_NOUNS.some((d) => d.key === k) && k !== 'toolSchema')
  ok('B-04', extraKeys.length === 0,
    `§7.3 反向：core 预算常量不得多出文档没有的块（多出：${fmt(extraKeys)}）`)
  eq('B-05', DOC_SEG_NOUNS.reduce((s, d) => s + Number(CORE_BUDGET[d.key]), 0), DOC_BUDGET.contentTotal,
    '§7.3 内容预算 2050 必须等于七块之和（聚合 every 的算术版）')
}

// 6.2 段落声明（实现必须显式声明段名与预算占用）
if (!requireSym('segmentDecl', 'B-06', '段落序列声明（ASSEMBLY_SEGMENTS 等）')) {
  // skip
} else {
  ok('B-07', Array.isArray(SEGS), `段落声明必须是数组（实得 ${typeof SEGS}）`, 'contract')
  ok('B-08', segArr.length === DOC_SEG_NOUNS.length,
    `§7.3 可变/稳定段落共 ${DOC_SEG_NOUNS.length} 块（实得 ${segArr.length}）`)
  const covered = DOC_SEG_NOUNS.map((d) => ({
    key: d.key,
    hits: segArr.filter((s) => segDocName(s).includes(d.noun) || segKey(s) === d.key).length,
  }))
  ok('B-09', covered.every((c) => c.hits === 1),
    `§7.3 七块各被声明恰好一次（违规：${fmt(covered.filter((c) => c.hits !== 1))}）`)
  const matchedKeys = new Set(covered.filter((c) => c.hits === 1).map((c) => c.key))
  const orphan = segArr.filter((s) => !DOC_SEG_NOUNS.some((d) => segDocName(s).includes(d.noun) || segKey(s) === d.key))
  ok('B-10', orphan.length === 0,
    `§7.3 反向：不得声明文档没有的段落（多出：${fmt(orphan.map(segKey))}）`)
  ok('B-11', matchedKeys.size === DOC_SEG_NOUNS.length || covered.every((c) => c.hits === 1),
    '§7.3 七块一一对应（无缺、无多）')
  const budgetBad = DOC_SEG_NOUNS.map((d) => {
    const s = segArr.find((x) => segKey(x) === d.key || segDocName(x).includes(d.noun))
    return [d.key, s ? segBudget(s) : NaN, d.budget]
  })
  okAllSame('B-12', budgetBad, '§7.3 每段预算必须等于文档解析值（600/120/250/400/300/200/180）')
  // A-01：稳定前缀 / 可变尾部切分（§7.3 两行）
  const prefixKeys = ['constitution', 'anchor']
  const tailKeys = ['stateCard', 'memory', 'task', 'overview', 'prefs']
  const declaredPrefix = arr(pick(SEGS, ['prefix', 'stablePrefix', 'prefixKeys']))
  if (declaredPrefix.length) {
    eq('B-13', declaredPrefix.map(norm).sort(), prefixKeys.slice().sort(),
      'A-01 §7.3「稳定前缀（不参与裁剪）」= 宪法/安全规则 + 身份锚（含口癖）')
  } else {
    ok('B-13', false,
      '§7.3 「稳定前缀 / 可变尾部」的切分必须显式声明（文档未定义字段名，实现必须显式声明）', 'contract')
  }
  const declaredTail = arr(pick(SEGS, ['tail', 'variableTail', 'tailKeys']))
  if (declaredTail.length) {
    eq('B-14', declaredTail.map(norm).sort(), tailKeys.slice().sort(),
      'A-01 §7.3「可变尾部（每轮追加）」= 状态卡/记忆/任务/概览/动态偏好')
  } else {
    ok('B-14', false, '§7.3 可变尾部五块必须显式声明（实现必须显式声明）', 'contract')
  }
}

// ═══════════════════════════ 7. §7.5 自检 10 项：清单 ↔ 诊断端点（双向）═══════════════════════════
sec('§7.5-自检清单')

const CHECKS = V_('checkDecl')
const checkArr = arr(CHECKS)
const chNo = (c) => Number(pick(c, ['n', 'no', 'index', 'order', 'id', 'num']))
const chName = (c) => norm(pick(c, ['name', 'title', 'docName', 'label', 'check']))
const chLevel = (c) => norm(pick(c, ['level', 'failureLevel', 'severity', 'grade', 'onFail']))
const chKey = (c) => norm(pick(c, ['key', 'id', 'code', 'checkKey', 'slug']))
const chCrit = (c) => norm(pick(c, ['criterion', 'criteria', 'check', 'rubric', 'assert', 'judge']))

if (!requireSym('checkDecl', 'S-00', '自检 10 项清单声明（SELF_CHECK_ITEMS 等）')) {
  // skip
} else {
  ok('S-01', Array.isArray(CHECKS), `§7.5 自检清单必须是数组（实得 ${typeof CHECKS}）`, 'contract')
  ok('S-02', checkArr.length === DOC_CHECKS.length,
    `§7.5 自检项数必须等于文档 ${DOC_CHECKS.length} 项（实得 ${checkArr.length}）`)
  ok('S-03', Object.isFrozen(CHECKS) || checkArr.every((c) => Object.isFrozen(c)),
    '§12.6 #14/§7.5「共用同一份清单」以机器可读为前提：清单必须冻结', 'contract')

  const nos = checkArr.map(chNo)
  eq('S-04', [...new Set(nos)].sort((a, b) => a - b), DOC_CHECKS.map((c) => c.n),
    '§7.5 自检编号集合（排序后）必须逐元素等于 1..10')
  ok('S-05', dupsOf(nos).length === 0, `§7.5 自检编号不得重复（重复：${fmt(dupsOf(nos))}）`)

  // 名字双向
  const docNames = DOC_CHECKS.map((c) => c.name)
  const implNames = checkArr.map(chName).filter(Boolean)
  const d1 = setDiff(implNames, docNames)
  ok('S-06', d1.missing.length === 0, `§7.5「该有的有」：缺自检项 ${fmt(d1.missing)}`)
  ok('S-07', d1.extra.length === 0, `§7.5「多出来的」：文档没有的自检项 ${fmt(d1.extra)}`)
  ok('S-08', implNames.every((n) => n.length > 0), `§7.5 每项必须有名字（空名：${implNames.filter((n) => !n).length} 项）`)

  // 失败等级逐项双向（纪律 11：聚合 every + 违规者清单）
  const order = [...checkArr].sort((a, b) => chNo(a) - chNo(b))
  const lvBad = DOC_CHECKS.map((d) => {
    const impl = order.find((c) => chNo(c) === d.n)
    return [`#${d.n} ${d.name}`, impl ? chLevel(impl) : '(缺)', d.level]
  })
  okAllSame('S-09', lvBad, '§7.5 失败等级必须逐项等于文档（fail 触发写入熔断，warn 只记录）')
  const failDocs = DOC_CHECKS.filter((c) => c.level === 'fail').map((c) => c.name)
  const failImpl = checkArr.filter((c) => chLevel(c) === 'fail').map(chName)
  eq('S-10', failImpl.slice().sort(), failDocs.slice().sort(),
    '§7.5 fail 级项的集合必须双向相等（等级写错会让熔断漏触发或误触发）')

  // 判据字段（文档每项都写了"判据"，实现必须带上才能诊断）
  const critBad = checkArr.filter((c) => chCrit(c).length === 0).map(chName)
  ok('S-11', critBad.length === 0,
    `§7.5 每项必须带判据文本（实现必须显式声明）｜缺失：${fmt(critBad)}`, 'contract')
  // 文档判据里的关键量必须能在实现判据里找到（只查可解析的锚）
  const critAnchors = [
    { n: 1, token: '清单', why: '§7.5 #1「建表数与清单一致」必须对着清单核，不是"能打开"' },
    { n: 9, token: 'BOM', why: '§7.5 #9 检查的是首字节 EF BB BF' },
    { n: 10, token: 'dead', why: '§7.5 #10 检查的是 `dead = 0`' },
  ]
  const anchorBad = critAnchors.filter((a) => {
    const impl = order.find((c) => chNo(c) === a.n)
    if (!impl) return true
    // 文档把量写在哪一栏不一（#9 的 BOM 在"检查"列、EF BB BF 在"判据"列），两栏合起来查
    const hay = `${chName(impl)} ${chCrit(impl)}`.toLowerCase()
    return !hay.includes(a.token.toLowerCase())
  })
  ok('S-12', anchorBad.length === 0,
    `§7.5 判据文本必须带可核对的量｜未命中：${anchorBad.map((a) => `#${a.n} 缺「${a.token}」(${a.why})`).join('；')}`, 'contract')

  // 稳定 key（用于反例注入，§7.5「每项都必须能失败」）
  const keys = checkArr.map(chKey)
  const keyBad = checkArr.filter((c) => chKey(c).length === 0).map(chName)
  ok('S-13', keyBad.length === 0 && dupsOf(keys).length === 0,
    `§7.5 每项必须有唯一 key（反例注入的锚点）｜空 key：${fmt(keyBad)}｜重复：${fmt(dupsOf(keys))}`, 'contract')

  // 文档未定义 N=熔断阈值；只在 breaker 声明处断言（见 K-01），此处只查"是否把自检项名硬编码进
  // 别的模块"（见 §10 单一清单静态扫描）。
}

// ═══════════════════════════ 8. 快照字段（§7.4 / §9.1 / DDL 双向）═══════════════════════════
sec('快照字段')

{
  const db = freshDbRaw()
  const cols = columnsOf(db, 'context_snapshots')
  const docSet = DOC_SNAP.slice().sort()
  ok('P-01', DOC_SNAP.every((f) => cols.includes(f)),
    `§7.4 快照 11 字段必须都在表里｜缺列：${fmt(DOC_SNAP.filter((f) => !cols.includes(f)))}（实得列 ${fmt(cols)}）`)
  // 允许列集从 registry.js 的实现自设白名单反推（doc-ambiguities B4），不在判据里列举
  const REG = ((SYMS.get('COLUMN_EXTRA_OWN') || SYMS.get('EXTRA_COLUMNS') || {}).value)
  const regExtra = Array.isArray(REG)
    ? REG.filter((e) => pick(e, ['table']) === 'context_snapshots').map((e) => pick(e, ['column']))
    : []
  const allowed = [...DOC_SNAP, ...regExtra].filter(Boolean)
  const extra = cols.filter((c) => !allowed.includes(c))
  ok('P-02', regExtra.length >= 0 && extra.length === 0,
    `§7.4 反向：快照表不得有未登记的列（文档外列必须登记在 core/registry.js 的实现自设白名单）｜多出：${fmt(extra)}｜`
    + `白名单 ${fmt(regExtra)}`, regExtra.length ? 'wrong' : 'contract')
  ok('P-03', isObj(REG) || Array.isArray(REG),
    '§7.4/doc-ambiguities B4：快照的文档外列必须有 core 侧登记（registry.js），允许列集由它反推，不在判据里写死', 'contract')

  const itemsCols = columnsOf(db, 'context_snapshot_items')
  ok('P-04', ['snapshot_id', 'layer', 'ref_id', 'chars', 'cut_priority'].every((c) => itemsCols.includes(c)),
    `§7.4「明细进 context_snapshot_items」：至少要有 snapshot_id/layer/ref_id/chars/cut_priority｜实得 ${fmt(itemsCols)}`)
  ok('P-05', itemsCols.includes('layer') && DOC_SNAP.length > 0,
    '§7.4 明细项必须能落到 CTX 层（context_snapshot_items.layer 注释为 CTX-C0..C6）')
  db.close()
}

// ═══════════════════════════ 8.5 §12.6 #3 上下文层 C0–C6：定义 / 顺序 / 约束（人类裁决 D-3）═══════════════════════════
// 文档 §12.6 第 3 项只写「C0–C6 = 7」，人类裁决明确：**不能只查一个数字等于 7**，
// 必须查「层级定义、顺序、必要约束」。本节的期望值全部来自 §3.4 的表（X-23..X-27 已先证明表里确实这么写）。
sec('§12.6#3-层级声明')

const LAYER_MAP = V_('layerMap')
const LAYER_TABLE = V_('layerTable')
const DOC_LAYER_IDS = DOC_LAYERS.map((l) => l.id)
const layerOf = (seg) => norm(LAYER_MAP && LAYER_MAP[seg]).replace(/^ctx\./, '')
const LAYER_TABLE_OK = Array.isArray(LAYER_TABLE) || isObj(LAYER_TABLE)
const layerTableArr = arr(LAYER_TABLE)
const tableLayerId = (x) => norm(pick(x, ['id', 'layer', 'code', 'layerId']))

// ── D3-01..05 「层级定义 / 顺序 / 必要约束」以层表为据（§3.4 那张表就是它）──
// 为什么必须是"层表"而不是"段落映射"：§3.4 的 C0–C6 是**层定义**，而 §7.3 只有 7 个段落，
// 其中 C1/C2 各收两段，C5/C6 是记忆三档（pinned/quote）而不是独立段落。
// 所以"七层齐备"只能查"七层都被定义"，不能查"每个段落刚好占一层"——后者会把错位误判成合格。
ok('D3-01', LAYER_TABLE_OK,
  `§12.6 #3 要查「层级定义、顺序和必要约束」⇒ 实现必须给一份机器可读的层表（候选名：${SYM.layerTable.join(' / ')}）：`
  + '形如 [{ id:"C0", name:"身份核心", sources:["constitution"] }, …] 共 7 项、按 C0→C6 顺序、sources 取自 §3.4 来源栏', 'contract')

if (!LAYER_TABLE_OK) {
  skipBlock(CUR, '缺层表声明（层级定义/顺序/来源三项依赖它）')
} else {
  const ids = layerTableArr.map(tableLayerId)
  const d = setDiff(ids, DOC_LAYER_IDS)
  ok('D3-02', layerTableArr.length === DOC_LAYER_IDS.length && d.missing.length === 0 && d.extra.length === 0,
    `§3.4/§12.6 #3「C0–C6 覆盖七层」：层表必须**定义**全部七层且不多不少`
    + `｜缺：${fmt(d.missing)}｜多：${fmt(d.extra)}｜实得 ${fmt(ids)}`)
  eq('D3-03', ids, DOC_LAYER_IDS, '§3.4 层表顺序必须按 C0→C6 逐元素相等（不是集合相等）')
  eq('D3-04', layerTableArr.map((x) => norm(pick(x, ['name', 'label', 'title']))).sort(),
    DOC_LAYERS.map((l) => l.name).sort(), '§3.4 每层名字必须与文档双向一致（多一个少一个都红）')
  const REQUIRED_SOURCES = {
    C0: [['constitution']],
    C1: [['persons'], ['memories']],
    C2: [['state_kv'], ['任务', 'task']],
    C3: [['详情卡', 'detail']],
    C4: [['narratives', '概览']],
    C5: [['pinned'], ['milestone']],
    C6: [['memory_sources', 'quote']],
  }
  const srcBad = []
  for (const [id, groups] of Object.entries(REQUIRED_SOURCES)) {
    const it = layerTableArr.find((x) => tableLayerId(x) === id)
    if (!it) { srcBad.push(`${id}(缺项)`); continue }
    const txt = JSON.stringify(pick(it, ['sources', 'source', 'from', 'reads']) ?? '').toLowerCase()
    for (const alts of groups) {
      if (!alts.some((a) => txt.includes(String(a).toLowerCase()))) srcBad.push(`${id} 缺「${alts.join('|')}」`)
    }
  }
  ok('D3-05', srcBad.length === 0,
    `§3.4「数据来源」是层表的必要约束（文档原文见 X-27，不是判据发明）｜未命中：${fmt(srcBad)}`, 'contract')
}

// ── D3-06..17 段落 → 层 的具体归属（错位必须红；期望值逐条标 §3.4 来源栏）──
ok('D3-06', isObj(LAYER_MAP),
  `§3.4 段落→层 的映射必须显式声明（候选名：${SYM.layerMap.join(' / ')}）`, 'contract')

if (isObj(LAYER_MAP)) {
  const outside = layerDomainProblems(LAYER_MAP, DOC_LAYER_IDS)
  ok('D3-07', outside.length === 0,
    `§3.2/§3.3 反向：映射值域不得超出 C0–C6（违规：${fmt(outside)}）`)
  {
    const declSegs = segArr.map(segKey).filter(Boolean)
    const mapKeys = Object.keys(LAYER_MAP).map(norm)
    ok('D3-08', declSegs.every((k) => mapKeys.includes(k)) && mapKeys.every((k) => declSegs.includes(k)),
      `§7.3/§3.4 段落与层映射必须一一对应｜缺映射：${fmt(declSegs.filter((k) => !mapKeys.includes(k)))}`
      + `｜多余映射：${fmt(mapKeys.filter((k) => !declSegs.includes(k)))}`)
  }
  eq('D3-09', layerOf('constitution'), 'C0', '§3.4 C0「身份核心」的数据来源是 `constitution` → 宪法段必须落 C0')
  eq('D3-10', layerOf('anchor'), 'C1', '§3.4 C1「用户档案」= `persons` + `memories(fact_key=user.*)`；§7.2 拆「稳定身份锚」→ 锚段落 C1')
  eq('D3-11', layerOf('prefs'), 'C1', '§7.2 档案拆两段（稳定锚 + 动态偏好）→ 动态偏好段与锚段同属 C1')
  eq('D3-12', layerOf('stateCard'), 'C2', '§3.4 C2「当前工作记忆」= `state_kv` + 当前任务 → 状态卡落 C2')
  eq('D3-13', layerOf('task'), 'C2', '§3.4 C2 明写「+ 当前任务」→ 任务段必须落 C2（落 C4 属错位）')
  eq('D3-14', layerOf('overview'), 'C4', '§3.4 C4「中期概览」= `narratives(daily/week)`；段名即「中期概览」→ 概览段落 C4')
  ok('D3-15', MEMORY_LAYERS.includes(layerOf('memory')),
    `§3.4 命中条目按三档分列在 C3（按天详情卡）/ C5（pinned+milestones+高S）/ C6（memory_sources/quote）`
    + `；记忆包段只能落这三层之一，实得 ${fmt(layerOf('memory'))}`)
  {
    const prefixKeys = arr(pick(SEGS, ['prefix', 'stablePrefix', 'prefixKeys'])).map(norm)
    const prefixLayers = prefixKeys.map(layerOf)
    ok('D3-16', prefixKeys.length > 0 && prefixLayers.every((l) => l === 'C0' || l === 'C1'),
      `§7.3「稳定前缀」= 宪法/安全规则 + 身份锚（含口癖）⇒ 其层只能落在 C0/C1`
      + `（前缀段 ${fmt(prefixKeys)} → 层 ${fmt(prefixLayers)}）`)
    ok('D3-17', layerOf('memory') !== 'C0' && layerOf('memory') !== 'C1',
      `§1.3 非目标明写「把召回塞进 system prompt」不做 ⇒ 记忆包段不得落 C0/C1（实得 ${fmt(layerOf('memory'))}）`)
  }
}
// ═══════════════════════════ 8.6 P-7 裁决：通道可用性登记（禁用不得伪装）═══════════════════════════
// 人类 P-7（方案 A）：批 5 召回必须接入 `recall.js` 的 fuse/rank，并以 `CHANNEL_AVAILABILITY`
// 显式登记每路状态；V（向量）/G（图）标 disabled 并写原因与启用条件；
// **绝不宣称六路已全部实现**；禁用通道不得用 `importance+pinned` 之类的代理冒充。
sec('P-7-通道登记')

const SIX = ['L', 'V', 'G', 'T', 'A', 'P']            // §5.6.1 六路
const AVAIL = (SYMS.get('CHANNEL_AVAILABILITY') || {}).value
const ACTIVE = (SYMS.get('ACTIVE_CHANNELS') || {}).value
const SIXST = (SYMS.get('SIX_CHANNEL_STATUS') || {}).value

ok('W-01', isObj(AVAIL), `P-7 裁决要求显式通道登记（候选名 CHANNEL_AVAILABILITY）：实得 ${typeof AVAIL}`, 'contract')
if (isObj(AVAIL)) {
  eq('W-01b', Object.keys(AVAIL).sort(), SIX.slice().sort(),
    '§5.6.1 六路：登记表必须恰好含 L/V/G/T/A/P 六项（多一个少一个都红）')
  const shapeBad = Object.entries(AVAIL).filter(([, v]) => !isObj(v)
    || !['enabled', 'disabled'].includes(String(v.status))
    || typeof v.implemented !== 'boolean')
  ok('W-01c', shapeBad.length === 0,
    `P-7 每路必有 status(enabled|disabled) 与布尔 implemented（违规：${fmt(shapeBad.map(([k]) => k))}）`, 'contract')
  // 双向：status 与 implemented 必须互相蕴含（"登记为启用却没实现"与"登记为禁用却 implemented"都红）
  const implyBad = Object.entries(AVAIL).filter(([, v]) => (v.status === 'enabled') !== (v.implemented === true))
  ok('W-01d', implyBad.length === 0,
    `P-7 status 与 implemented 必须互相蕴含（违规：${fmt(implyBad.map(([k, v]) => `${k} status=${v.status} implemented=${v.implemented}`))}）`)

  // W-02（P-7 后续：V/G 已真接线 → 期望**反向**）：
  // V/G 必须登记为 enabled + implemented=true，且必须出现在 ACTIVE_CHANNELS 里。
  // 反向的牙齿：谁把 V 或 G 退回 disabled，本条必红——那等于谎报"这一路没实现"。
  // （旧版要求"必须 disabled + implemented=false"，在接线完成后会反过来要求实现方虚报未实现，故改。）
  const mustActive = ['V', 'G']
  const activeSet = new Set(arr(ACTIVE).map(norm))
  const fakeDisabled = mustActive.filter((k) => !(AVAIL[k] && AVAIL[k].status === 'enabled' && AVAIL[k].implemented === true))
  const notInActive = mustActive.filter((k) => !activeSet.has(k))
  ok('W-02', fakeDisabled.length === 0 && notInActive.length === 0,
    'P-7 后续：V/G 已真接线 ⇒ 必须 enabled + implemented=true 且必须在 ACTIVE_CHANNELS 里'
    + `（退回 disabled 的：${fmt(fakeDisabled)}；不在 ACTIVE_CHANNELS 里的：${fmt(notInActive)}`
    + `；ACTIVE_CHANNELS=${fmt(arr(ACTIVE))}）`
    + '——把 V/G 退回 disabled 等于谎报"没实现"，本条必红')

  // W-03（P-7 后续）：enabled 的通道靠 enableWhen 说明"什么输入下才有命中"；reason 必须为空
  const enableWhenBad = mustActive.filter((k) => String((AVAIL[k] || {}).enableWhen ?? '').trim() === '')
  ok('W-03', enableWhenBad.length === 0,
    `P-7 后续：V/G 已 enabled，必须给出非空 enableWhen 说明"输入前提"（缺：${fmt(enableWhenBad)}）`, 'contract')
  // W-03b：不许"既 enabled 又留着 disabled 的理由"（两种状态的理由混在一处，读数的人无法判断现状）
  const staleReason = mustActive.filter((k) => {
    const v = AVAIL[k] || {}
    return v.status === 'enabled' && v.reason !== null && String(v.reason ?? '').trim() !== ''
  })
  ok('W-03b', staleReason.length === 0,
    `P-7 后续：enabled 的通道 reason 必须为 null（不得同时留着"为什么没有"的旧理由）：`
    + `违规 ${fmt(staleReason.map((k) => `${k} reason=${fmt((AVAIL[k] || {}).reason)}`))}`)
} else {
  ok('W-01b', false, '登记表缺失，六路与状态无从核对', 'impl')
  ok('W-01c', false, '同上', 'impl')
  ok('W-01d', false, '同上', 'impl')
  ok('W-02', false, '同上', 'impl')
  ok('W-03', false, '同上', 'impl')
  ok('W-03b', false, '同上', 'impl')
}

// W-04 ACTIVE_CHANNELS 必须与登记表**双向一致**（不得手写一份"看起来对"的清单）
if (isObj(AVAIL) && Array.isArray(ACTIVE)) {
  const expected = Object.entries(AVAIL)
    .filter(([, v]) => v.status === 'enabled' && v.implemented === true).map(([k]) => k).sort()
  eq('W-04', ACTIVE.slice().sort(), expected,
    'P-7 ACTIVE_CHANNELS 必须等于"登记为 enabled 且 implemented"的通道集（双向；手写清单会与登记漂移）')
  // W-04b（P-7 后续）：双向相等用 setDiff 再查一遍（eq 只看"排序后数组"，漏掉重复项这类型形状），
  // 且登记的 disabled 必须为空——六路都接线了，"有人被禁用"本身就是陈旧登记。
  {
    const d = setDiff(arr(ACTIVE).map(norm), expected)
    ok('W-04b', d.missing.length === 0 && d.extra.length === 0,
      'P-7 后续：ACTIVE_CHANNELS 与"登记里 enabled∧implemented 的集合"必须**双向相等**'
      + `（漏 ${fmt(d.missing)}；多 ${fmt(d.extra)}）`)
    const disabledNow = Object.entries(AVAIL).filter(([, v]) => v.status === 'disabled').map(([k]) => k).sort()
    ok('W-04c', disabledNow.length === 0,
      `P-7 后续：六路（L/T/A/P/V/G）都已接线，登记的 disabled 必须为空（实得 ${fmt(disabledNow)}）`)
  }
} else {
  ok('W-04', false, 'ACTIVE_CHANNELS 缺失，激活集无从核对', 'impl')
  ok('W-04b', false, '同上', 'impl')
  ok('W-04c', false, '同上', 'impl')
}

// W-05 六路整体状态：**恒为 partial**（不是"与登记换算"——六路全 enabled 也不许 verified）
if (isObj(SIXST) && isObj(AVAIL)) {
  // P-7 明文：整体六路召回不得标记 verified，直到判据通过 + 独立审查。
  // 所以期望值**写死 partial**，不随登记表换算：旧版"六路全可用 ⇒ verified"的换算在 V/G 接线后
  // 会主动要求实现方写 verified，与本裁决直接冲突。
  eq('W-05', String(SIXST.overall ?? ''), 'partial',
    "P-7 明文「整体六路召回不得标记 verified，直到判据通过 + 独立审查」：overall 必须**恒为** 'partial'"
    + '（六路已全部 enabled 也**不许**改成 verified —— 接线 ≠ 验收）')
  ok('W-05b', String(SIXST.overall) !== 'verified',
    `P-7 明文「整体六路召回不得标记 verified」——任何人改成 verified 本条必红`)
  eq('W-05c', arr(SIXST.active).slice().sort(), arr(ACTIVE).slice().sort(),
    'P-7 SIX_CHANNEL_STATUS.active 必须与 ACTIVE_CHANNELS 双向一致')
  eq('W-05d', arr(SIXST.disabled).slice().sort(),
    Object.entries(AVAIL).filter(([, v]) => v.status === 'disabled').map(([k]) => k).sort(),
    'P-7 SIX_CHANNEL_STATUS.disabled 必须与登记的 disabled 集双向一致')
  ok('W-05e', String(SIXST.note ?? '').trim().length > 0,
    'P-7 整体状态必须带可读说明（note 非空），否则"partial"只是一个无法解释的标签', 'contract')
  eq('W-05f', arr(SIXST.declared).slice().sort(), SIX.slice().sort(),
    '§5.6.1 六路声明必须双向等于 L/V/G/T/A/P（少一路=缩水，多一路=编造）')
} else {
  for (const id of ['W-05', 'W-05b', 'W-05c', 'W-05d', 'W-05e', 'W-05f']) {
    ok(id, false, 'SIX_CHANNEL_STATUS 或登记表缺失', 'impl')
  }
}

// ── W-06（B6）六路整体状态的**升级条件可判** ────────────────────────────────
// W-05 只锁了"现在必须是 partial"。它锁不住的是**怎么合法地变成 verified**：
//   若"升级"只体现为 `overall: 'partial' → 'verified'` 这一次字面替换，那么
//   "判据通过 + 独立审查"这两个前提在代码里没有任何承载物——谁改一下字符串就能宣称验收，
//   而判据只会说"W-05 红了"，说不出"缺的是哪一步动作"。
// 读法（人类 B6 追加要求，2026-11-11）：
//   · 升级必须是**一次显式动作**：同一对象上必须有一个布尔开关承载"独立审查已通过"；
//   · 现在该开关必须**不打开**（false 或根本不存在）——不许"偷偷打开"；
//   · `overall === 'verified'` ⟺ 开关为 true（只改字符串不改开关 → 必红）。
// 三个断言合起来才叫"可判"：W-06b 管"开关存在"（缺失=实现缺失），W-06c 管"现在没开"，
// W-06d 管"两者不许脱钩"。**不放宽成只断 partial**——那就是 W-05，重复一遍不增加判别力。
const UPGRADE_FLAGS = ['verified', 'reviewPassed', 'independentlyReviewed', 'judgedPassed', 'upgradeAllowed']
if (isObj(SIXST)) {
  // 现状（第二出口：W-05 只看 overall，这条看它与 note/开关的一致性前提）
  eq('W-06a', String(SIXST.overall ?? ''), 'partial',
    'P-7 未验收前 overall 必须是 partial（B6 前提：升级条件只在 partial 状态下才有意义）')
  const flagHits = UPGRADE_FLAGS.filter((k) => Object.hasOwn(SIXST, k))
  const flagKey = flagHits.length === 1 && typeof SIXST[flagHits[0]] === 'boolean' ? flagHits[0] : null
  const flag = flagKey ? SIXST[flagKey] : null
  ok('W-06b', flagKey !== null,
    `B6/P-7「不得标记 verified，直到判据通过 + 独立审查」：升级必须是**显式动作**——`
    + `SIX_CHANNEL_STATUS 上必须有一个布尔开关承载"独立审查已通过"这一事实（候选键 ${fmt(UPGRADE_FLAGS)}，`
    + `要求恰好 1 个且为 boolean）；实得 ${flagHits.length} 个命中：${fmt(flagHits.map((k) => `${k}=${fmt(SIXST[k])}`))}`, 'impl')
  ok('W-06c', flag !== true,
    `B6「不许偷偷打开」：该升级开关现在必须**没有打开**（实得 ${flagKey ? `${flagKey}=${fmt(flag)}` : '开关不存在'}）`
    + '——不存在算合规，但一旦为 true 就必须已经有"判据通过 + 独立审查"的留痕（否则本条必红）')
  ok('W-06d', !(String(SIXST.overall ?? '') === 'verified' && flag !== true),
    'B6 一致性：`overall === "verified"` 只允许在开关为 true 时出现（**只改 overall 字符串、不改开关 → 本条必红**）')
} else {
  for (const id of ['W-06a', 'W-06b', 'W-06c', 'W-06d']) ok(id, false, 'SIX_CHANNEL_STATUS 缺失', 'impl')
}

// ═══════════════════════════ 9. 夹具（时间一律写死，纪律 10）═══════════════════════════
sec('夹具自检')



const T0 = Date.UTC(2026, 0, 1, 0, 0, 0)     // 2026-01-01T00:00:00Z
const DAY = 86400000
const iso = (ms) => new Date(ms).toISOString()
const chars = (n, seed = '记') => seed.repeat(n)

function freshDbRaw() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'))
  return db
}
function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name).sort()
}

function seedIdentity(db, opt = {}) {
  const cText = opt.constitutionText ?? ('宪法：不许编造；不许越权；称呼主人为「你」。' + chars(40, '宪'))
  db.prepare('INSERT INTO constitution (id,text,hash,version,updated_at) VALUES (?,?,?,?,?)')
    .run('c1', cText, crypto.createHash('sha256').update(cText).digest('hex'), 7, iso(T0))
  db.prepare('INSERT INTO persona_versions (id,version,diff,hash,actor,created_at) VALUES (?,?,?,?,?,?)')
    .run('pv1', 3, null, 'h-pv1', 'system', iso(T0))
  db.prepare(`INSERT INTO persons (id,name,relation,familiarity,closeness,trust,mood_debt,stage,stage_since,updated_at)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run('p1', '阿岚', 'friend', 0.4, 0.5, 0.6, 0, 'familiar', iso(T0), iso(T0))
  const kv = opt.kv ?? {
    'profile.stable': '称呼：阿岚；禁忌：别提旧工作。',
    'profile.dynamic': '近期偏好：短句、先结论后理由。',
    'state.card': '平静，精力 0.7，社交电量 0.6。',
    'session.id': 'sess-1',
  }
  const ins = db.prepare('INSERT INTO state_kv (k,v,updated_at) VALUES (?,?,?)')
  for (const [k, v] of Object.entries(kv)) ins.run(k, v, iso(T0))
  if (opt.goal !== false) {
    db.prepare(`INSERT INTO goals (id,title,horizon,progress,status,due_at,created_at)
                VALUES (?,?,?,?,?,?,?)`)
      .run('g1', opt.goalTitle ?? '把第 5 批判据写完', 'now', 0.3, 'active', iso(T0 + DAY), iso(T0))
  }
  return db
}

function insertMemory(db, o = {}) {
  const id = o.id ?? `m-${Math.random().toString(36).slice(2, 8)}`
  const at = o.occurredAt ?? T0
  const row = {
    id,
    owner_user_id: o.owner ?? 'u1',
    memory_type: o.type ?? 'episodic',
    title: o.title ?? null,
    content: o.content ?? null,
    gist: o.gist ?? '组装顺序',
    detail: o.detail ?? chars(60),
    quote: o.quote ?? null,
    epistemic_status: o.epistemic ?? 'observed',
    origin: o.origin ?? 'heard',
    confidence: o.confidence ?? 0.8,
    importance: o.importance ?? 0.6,
    s_strength: o.strength ?? 1,
    memory_strength: o.strength ?? 1,
    r_strength: o.strength ?? 1,
    access_count: o.access ?? 0,
    last_reinforced_at: o.reinforcedAt ?? iso(at),
    fact_key: o.factKey ?? null,
    value: o.value ?? null,
    sensitivity: o.sensitivity ?? 'normal',
    cloud_policy: o.cloudPolicy ?? null,
    scope_type: o.scope ?? 'global',
    scope_id: o.scopeId ?? null,
    status: o.status ?? 'active',
    occurred_at: iso(at),
    valid_from: iso(at),
    valid_until: o.validUntil ?? null,
    tz_offset: 0,
    content_hash: o.contentHash ?? null,
    pinned: o.pinned ? 1 : 0,
    created_at: iso(at),
    updated_at: iso(at),
  }
  const cols = Object.keys(row)
  db.prepare(`INSERT INTO memories (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(...cols.map((c) => row[c]))
  return id
}
let DB_COUNT = 0
function freshDb() { DB_COUNT++; return freshDbRaw() }

ok('F-01', Number.isFinite(T0) && iso(T0) === '2026-01-01T00:00:00.000Z',
  `纪律 10：时间基准写死为 2026-01-01T00:00:00Z（实得 ${iso(T0)}）`)

/** assemble 调用器：文档未规定签名，判据钉死"单一对象入参"，同时容忍 (db, payload) 与位置参数 */
async function callAssemble(payload) {
  const f = V_('assemble')
  if (!isFn(f)) return { error: new Error('assemble 未导出') }
  const tries = [
    () => f(payload),
    () => f(payload.db, payload),
    () => f(payload.query, payload.budget, payload.privacyMode),
  ]
  let firstErr = null
  for (const t of tries) {
    let v
    try { v = t() } catch (e) { if (!firstErr) firstErr = e; continue }
    if (v && typeof v.then === 'function') {
      try { v = await v } catch (e) { if (!firstErr) firstErr = e; continue }
    }
    // 第一次调用**没抛但返回了非对象**：那就是实现的返回值（如 null），直接如实报出，
    // 不继续换签名重试——否则会被误诊断成"签名不对"
    if (isObj(v)) return { value: v }
    return { value: v, notObject: true }
  }
  return { error: firstErr || new Error('assemble 返回值不可识别（既非对象也无 segments/layers/refs/snapshotId）') }
}

const snapCount = (db) => db.prepare('SELECT COUNT(*) AS n FROM context_snapshots').get().n
const memCount = (db) => db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
const memRow = (db, id) => db.prepare('SELECT * FROM memories WHERE id = ?').get(id)

/** 结果里的"段落"归一 */
const segsOf = (res) => arr(pick(res, ['segments', 'sections', 'parts', 'blocks']))
const segText = (s) => {
  const v = pick(s, ['text', 'content', 'body', 'value'])
  return typeof v === 'string' ? v : (v === undefined || v === null ? '' : String(v))
}
const segUsed = (s) => {
  const v = pick(s, ['chars', 'used', 'tokens', 'budgetUsed', 'size', 'length'])
  return Number.isFinite(Number(v)) ? Number(v) : NaN
}
/** 段的 token 占用（E-1 阶梯的账目单位；实现声明 estimateTokens = 字符数，见 ESTIMATOR） */
const segTokens = (s) => {
  const v = pick(s, ['tokens', 'token', 'chars', 'size'])
  return Number.isFinite(Number(v)) ? Number(v) : NaN
}
const injectedOf = (s) => pick(s, ['injected', 'isInjected', 'include', 'included'])
const refsOf = (res) => arr(pick(res, ['refs', 'memories', 'items', 'refsInjected']))
const refId = (r) => norm(pick(r, ['id', 'refId', 'memoryId', 'ref_id']))
const refInjected = (r) => pick(r, ['injected', 'isInjected', 'include', 'included'])
/** ref 自己的内容（注入的是它；"标了却没进去"只能靠它核对） */
const refContent = (x) => {
  const v = pick(x, ['text', 'gist', 'content', 'snippet'])
  return typeof v === 'string' ? v : ''
}
const excludedOf = (res) => arr(pick(res, ['excluded', 'dropped', 'gated', 'rejected', 'filtered']))
const exclId = (e) => norm(pick(e, ['id', 'refId', 'memoryId', 'ref_id']))
const exclGate = (e) => norm(pick(e, ['gate', 'by', 'stage', 'reason', 'why'])).toUpperCase()

// ═══════════════════ 9.5 P-7 通道登记（续）：V / G 的**行为**断言 ═══════════════════
// 上面的 W-* 只能证明"声明"。这里每条都改坏**行为**就必红：
//   · V：queryVector（调用方算好）+ memory_embeddings（候选向量）两侧齐备 → 真命中且按**余弦**定名次；
//        任一侧缺失 → "开着但无命中"，**不得**按 0 分参与（否则会稀释 W_max 分母）；
//        坏行（维度不符）必须被忽略。
//   · G：种子只能是"词面命中的候选"（把未命中项塞进种子，它会因"种子自身跳过"而永远带不进来）；
//        边权 < GRAPH_EDGE_MIN 截断；参数 memory.retrieval.graphHops 缺省 0，在**组装路径**解释为 1 跳。
// 向量一律用 mock（Array(512) 的归一/正交向量），**不做真实模型推理**——只留一条"模型文件存在"的存在性断言（M-1）。
sec('P-7-通道登记')

const VG_SYM = (k) => (SYMS.get(k) || {}).value
const VG_EMB_DIM = Number(VG_SYM('EMBEDDING_DIM'))
const VG_EMB_MODEL = VG_SYM('MODEL_ID')
const VG_SAVE = VG_SYM('saveEmbeddings')
const VG_LOAD = VG_SYM('loadEmbeddings')
const VG_RUN = VG_SYM('runChannels')
const VG_EDGE_MIN = Number(VG_SYM('GRAPH_EDGE_MIN'))
const VG_GET_PARAM = VG_SYM('getParam')
const VG_MODEL_STATUS = VG_SYM('localModelStatus')

/** 512 维（EMBEDDING_DIM）单位向量：全 1/√512 */
const VG_UNIT = () => Array(VG_EMB_DIM).fill(1 / Math.sqrt(VG_EMB_DIM))
/** 与 VG_UNIT **正交**的单位向量（只有前两维 ±1/√2） */
const VG_ORTH = () => {
  const v = Array(VG_EMB_DIM).fill(0)
  v[0] = 1 / Math.SQRT2
  v[1] = -1 / Math.SQRT2
  return v
}
/** 组装载荷：query 用纯 ASCII 且**不与任何夹具词面相交**，好让 V/G 单独暴露（L 不掺进来） */
const VG_PAYLOAD = (db, extra = {}) => ({
  db, query: 'zzzqqq', nowMs: T0, model: 'test-model', sessionId: 'sess-1',
  ownerUserId: 'u1', reqOwner: 'u1', ...extra,
})
const VG_CHANS = (r) => arr(pick(r, ['channels', 'matchedChannels'])).map(norm)
const VG_FUSED = (r) => Number(pick(r, ['fused', 'fusedScore']) ?? 0)
const VG_BY_ID = (res) => new Map(refsOf(res).map((x) => [refId(x), x]))
const VG_ORDER = (res) => refsOf(res).map(refId)
/** refs 的完整签名（id|channels|fused，**有序**）：两个库"等价"必须逐项相同 */
const VG_SIG = (res) => refsOf(res).map((x) => `${refId(x)}|${fmt(VG_CHANS(x))}|${fmt(VG_FUSED(x))}`)

// M-1：本地模型文件存在性（**不做推理**——太慢且 CI 未必有模型）
// 注意：`models/` 在 .gitignore 里、不随仓库分发 ⇒ 干净克隆上"文件不存在"是**环境事实**，不是缺陷。
// 所以缺文件时记一条 skip（报告里会点名"未执行"），**不判红**；有文件时才断言可就位。
{
  const onnx = path.join(REPO, 'models', 'bge-small-zh-onnx', 'onnx', 'model_quantized.onnx')
  const tok = path.join(REPO, 'models', 'bge-small-zh-onnx', 'tokenizer.json')
  if (!fs.existsSync(onnx)) {
    skipBlock('M-1 本地模型文件', '模型未随仓库分发（models/ 在 .gitignore 里），干净克隆上不判红')
  } else {
    const st = isFn(VG_MODEL_STATUS) ? VG_MODEL_STATUS() : null
    // 不是"存在就绿"：权重不得为空壳、分词器也要在（缺任一件，embedText 只会恒返回 null）
    const size = fs.statSync(onnx).size
    ok('M-1', size > 1e6 && fs.existsSync(tok),
      `本地 ONNX 权重必须是可用的实体文件（${path.basename(onnx)} ${fmt(size)} B）且分词器同在`
      + `（tokenizer.json ${fmt(fs.existsSync(tok))}）；存在性检查，不做推理`)
    ok('M-1b', isObj(st) && st.available === true && Number(st.dim) === 512 && st.reason === null,
      'V 通道必须自报"本地模型可用 + 512 维"且无失败原因（实得 '
      + `${fmt(st && { available: st.available, dim: st.dim, reason: st.reason })}）；本条只查存在性与声明`, 'contract')
  }
}

// ── V-1：两侧齐备 → 余弦近的那条真拿到 'V'，且名次按余弦排 ────────────────────
if (!isFn(VG_SAVE) || !isFn(VG_LOAD) || !(VG_EMB_DIM > 0) || VG_EMB_MODEL === undefined) {
  for (const id of ['V-1a', 'V-1b', 'V-1c', 'V-1d', 'V-2a', 'V-2b', 'V-2c', 'V-3a', 'V-3b', 'V-3c']) {
    ok(id, false, '缺 saveEmbeddings / loadEmbeddings / EMBEDDING_DIM / MODEL_ID：V 的写读通路不存在', 'impl')
  }
} else {
  {
    // 夹具：两条候选，**id 顺序与余弦顺序故意相反**（zz-near 的 id 更大）。
    // 这样"按 id / 插入序排名"的假实现会把名次弄反 → V-1c 必红。
    const db = seedIdentity(freshDb())
    insertMemory(db, { id: 'zz-near', gist: '甲 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 1 * DAY })
    insertMemory(db, { id: 'aa-far', gist: '乙 资料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 2 * DAY })
    const wrote = VG_SAVE(db, [{ memoryId: 'zz-near', vec: VG_UNIT() }, { memoryId: 'aa-far', vec: VG_ORTH() }], VG_EMB_MODEL, iso(T0))
    const stored = VG_LOAD(db, ['zz-near', 'aa-far'], VG_EMB_MODEL)
    // 只断言"经 loadEmbeddings 读回 512 维、且与原向量误差 < 1e-6"——**不绑定存储编码**
    // （JSON 文本 / float32 BLOB 都能满足；绑死编码的断言会拦住合理的存储选型变更）
    const maxErr = (a, b) => (Array.isArray(a) && Array.isArray(b) && a.length === b.length
      ? a.reduce((m, x, i) => Math.max(m, Math.abs(Number(x) - Number(b[i]))), 0)
      : Infinity)
    ok('V-1a', wrote === 2 && stored.size === 2
      && maxErr(stored.get('zz-near'), VG_UNIT()) < 1e-6
      && maxErr(stored.get('aa-far'), VG_ORTH()) < 1e-6,
      `夹具自证：saveEmbeddings 写进去的向量必须能经 loadEmbeddings 读回，${fmt(VG_EMB_DIM)} 维、误差 < 1e-6`
      + `（写入 ${fmt(wrote)} 条、读回 ${stored.size} 条、`
      + `zz-near 误差 ${fmt(maxErr(stored.get('zz-near'), VG_UNIT()))}、aa-far 误差 ${fmt(maxErr(stored.get('aa-far'), VG_ORTH()))}）`
      + '——否则"没命中"与"没数据"不可区分', 'contract')
    const rV = await callAssemble(VG_PAYLOAD(db, { queryVector: VG_UNIT() }))
    const rNoQv = await callAssemble(VG_PAYLOAD(db))
    db.close()
    if (rV.error || rNoQv.error) {
      for (const id of ['V-1b', 'V-1c', 'V-1d']) ok(id, false, `V 夹具组装抛错：${(rV.error || rNoQv.error).message}`, 'impl')
    } else {
      const m = VG_BY_ID(rV.value)
      const near = m.get('zz-near'); const far = m.get('aa-far')
      ok('V-1b', isObj(near) && VG_CHANS(near).includes('V'),
        'P-7 后续：给出 queryVector 且 memory_embeddings 有候选向量后，余弦接近的那条必须在 channels 里带 \'V\''
        + `（实得 ${fmt(near && VG_CHANS(near))}）`)
      ok('V-1c', isObj(near) && isObj(far) && VG_FUSED(near) > VG_FUSED(far),
        'P-7 后续：V 的名次必须由**余弦**决定，接近项 fused 必须严格高于正交项'
        + `（near=${fmt(near && VG_FUSED(near))}｜far=${fmt(far && VG_FUSED(far))}）；`
        + '夹具 id 顺序与余弦顺序相反，按 id/插入序排名的假实现必红')
      const chansNone = refsOf(rNoQv.value).flatMap(VG_CHANS)
      ok('V-1d', chansNone.length === 0 && VG_FUSED(VG_BY_ID(rNoQv.value).get('zz-near') ?? {}) === 0,
        'P-7 后续 对照：**完全不给 queryVector** 时 refs 的 channels 必须全空'
        + `（实得 ${fmt([...new Set(chansNone)])}）——否则 V-1b 的 'V' 可能来自别的代理分`)
    }
  }

  // ── V-2：只给 queryVector、**不给候选向量** → 开着但无命中，不得按 0 分参与 ──────────
  {
    const db = seedIdentity(freshDb())
    const mk = (id, day) => insertMemory(db, {
      id, gist: `${id} 无关词`, detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + day * DAY,
    })
    mk('z-old', 1); mk('a-mid', 2); mk('m-new', 3)     // id 升序 = a-mid,m-new,z-old ≠ 近的优先
    const rQv = await callAssemble(VG_PAYLOAD(db, { queryVector: VG_UNIT() }))
    const rNoQv = await callAssemble(VG_PAYLOAD(db))
    db.close()
    if (rQv.error || rNoQv.error) {
      for (const id of ['V-2a', 'V-2b', 'V-2c']) ok(id, false, `V-2 夹具组装抛错：${(rQv.error || rNoQv.error).message}`, 'impl')
    } else {
      const chans = refsOf(rQv.value).flatMap(VG_CHANS)
      ok('V-2a', !chans.includes('V'),
        'P-7 后续：只有 queryVector、没有候选向量 ⇒ V 必须"开着但无命中"（channels 里不得出现 \'V\'）'
        + `（实得 ${fmt([...new Set(chans)])}）`)
      ok('V-2b', JSON.stringify(VG_ORDER(rQv.value)) === JSON.stringify(VG_ORDER(rNoQv.value)),
        'P-7 后续：候选向量缺失时，候选**顺序**必须与"完全没有 queryVector"逐项相同'
        + `（给向量 ${fmt(VG_ORDER(rQv.value))} vs 不给 ${fmt(VG_ORDER(rNoQv.value))}）；`
        + '若把缺向量的候选按 0 分塞进 V，就会按 id 排序（a-mid,m-new,z-old），本条必红')
      ok('V-2c', refsOf(rQv.value).every((x) => VG_FUSED(x) === 0),
        'P-7 后续：缺候选向量时 fused 必须全 0（不得按 0 分参与融合）'
        + `（实得 ${fmt(refsOf(rQv.value).map(VG_FUSED))}）`)
    }
  }

  // ── V-3：memory_embeddings 里的**维度不符坏行**必须被忽略（不抛、不当 0 分参与）────────
  {
    const mk3 = () => {
      const d = seedIdentity(freshDb())
      insertMemory(d, { id: 'zz-near', gist: '甲 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 1 * DAY })
      insertMemory(d, { id: 'aa-far', gist: '乙 资料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 2 * DAY })
      insertMemory(d, { id: 'mm-bad', gist: '戊 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 3 * DAY })
      insertMemory(d, { id: 'nn-bad', gist: '庚 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 4 * DAY })
      VG_SAVE(d, [{ memoryId: 'zz-near', vec: VG_UNIT() }, { memoryId: 'aa-far', vec: VG_ORTH() }], VG_EMB_MODEL, iso(T0))
      return d
    }
    const dbBad = mk3()
    const dbClean = mk3()
    const insBad = dbBad.prepare('INSERT INTO memory_embeddings (memory_id, model, dim, vec, created_at) VALUES (?,?,?,?,?)')
    // 坏行 = **维度不符**：dim 列写 3、vec 只有 3 个 float32（与 512 维契约不符）。
    // 不绑定存储编码：只要求"这种行不许参与"。
    insBad.run('mm-bad', VG_EMB_MODEL, 3, Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer), iso(T0))
    insBad.run('nn-bad', VG_EMB_MODEL, 3, Buffer.from(new Float32Array([0.4, 0.5, 0.6]).buffer), iso(T0))
    const badRows = Number(dbBad.prepare("SELECT COUNT(*) AS n FROM memory_embeddings WHERE memory_id IN ('mm-bad','nn-bad')").get().n)
    const rBad = await callAssemble(VG_PAYLOAD(dbBad, { queryVector: VG_UNIT() }))
    const rClean = await callAssemble(VG_PAYLOAD(dbClean, { queryVector: VG_UNIT() }))
    dbBad.close(); dbClean.close()
    ok('V-3a', badRows === 2 && !rBad.error,
      `夹具自证：两条 3 维坏行必须真在库里（行数 ${fmt(badRows)}，JSON 文本 + float32 BLOB 各一条），且组装**不得抛**`
      + `（错误：${fmt(rBad.error && rBad.error.message)}）`, 'contract')
    if (rBad.error) {
      for (const id of ['V-3b', 'V-3c']) ok(id, false, 'V-3 夹具组装抛错', 'impl')
    } else {
      const mb = VG_BY_ID(rBad.value)
      const badChans = ['mm-bad', 'nn-bad'].map((id) => (mb.get(id) ? [`${id}=${fmt(VG_CHANS(mb.get(id)))}`] : []).flat())
      ok('V-3b', ['mm-bad', 'nn-bad'].every((id) => isObj(mb.get(id)) && !VG_CHANS(mb.get(id)).includes('V')),
        `P-7 后续：维度不符的向量行必须被忽略（两个坏候选都不得拿到 'V' 命中）｜实得 ${fmt(badChans)}`)
      ok('V-3c', JSON.stringify(VG_SIG(rBad.value)) === JSON.stringify(VG_SIG(rClean.value)),
        'P-7 后续：坏行存在与"根本没这两行"必须完全等价（refs 顺序/channels/fused 逐项相同）'
        + `（有坏行 ${fmt(VG_SIG(rBad.value))} vs 无坏行 ${fmt(VG_SIG(rClean.value))}）`)
    }
  }
}

// ── G-1 / G-2 / G-3 / G-4：图通道的行为 ────────────────────────────────────────
if (!isFn(VG_RUN) || !(VG_EDGE_MIN > 0)) {
  for (const id of ['G-1a', 'G-1b', 'G-1c', 'G-2a', 'G-2b', 'G-2c', 'G-3a', 'G-3b', 'G-4a', 'G-4b', 'G-4c']) {
    ok(id, false, '缺 runChannels / GRAPH_EDGE_MIN：图通道行为无从核对', 'impl')
  }
} else {
  {
    // ── G-1：强边（0.8）带进目标；弱边（0.2 < GRAPH_EDGE_MIN）不得产生 G 命中 ──
    ok('G-1c', VG_EDGE_MIN > 0.2 && VG_EDGE_MIN <= 0.8,
      `夹具自证：GRAPH_EDGE_MIN 必须落在 (0.2, 0.8] 内（实得 ${fmt(VG_EDGE_MIN)}），否则强弱两条边不可区分`, 'contract')
    const db = seedIdentity(freshDb())
    insertMemory(db, { id: 'g-a', gist: '知世 樱花', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 1 * DAY })
    insertMemory(db, { id: 'g-b', gist: '丙 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 2 * DAY })
    insertMemory(db, { id: 'g-c', gist: '丁 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 3 * DAY })
    const relSt = db.prepare('INSERT INTO memory_relations (id, from_memory_id, to_memory_id, relation, weight, created_at) VALUES (?,?,?,?,?,?)')
    relSt.run('r1', 'g-a', 'g-b', 'related', 0.8, iso(T0))     // 强边（≥ GRAPH_EDGE_MIN）
    relSt.run('r2', 'g-a', 'g-c', 'related', 0.2, iso(T0))     // 弱边（< GRAPH_EDGE_MIN）
    const rG = await callAssemble(VG_PAYLOAD(db, { query: '知世' }))
    db.close()
    if (rG.error) {
      for (const id of ['G-1a', 'G-1b']) ok(id, false, `G-1 夹具组装抛错：${rG.error.message}`, 'impl')
    } else {
      const m = VG_BY_ID(rG.value)
      ok('G-1a', isObj(m.get('g-b')) && VG_CHANS(m.get('g-b')).includes('G'),
        'P-7 后续：从词面命中项出发的**强边**（weight 0.8 ≥ GRAPH_EDGE_MIN）必须把目标带进来（channels 含 \'G\'）'
        + `（g-b 实得 ${fmt(m.get('g-b') && VG_CHANS(m.get('g-b')))}）`)
      ok('G-1b', isObj(m.get('g-c')) && !VG_CHANS(m.get('g-c')).includes('G'),
        `§5.6.1 边权 < GRAPH_EDGE_MIN(${fmt(VG_EDGE_MIN)}) 必须截断：弱边 0.2 不得产生 G 命中`
        + `（g-c 实得 ${fmt(m.get('g-c') && VG_CHANS(m.get('g-c')))}）`)
    }
  }

  {
    // ── G-2：**没有任何关系边**时，G 仍是"开着但无命中"（≠ 未启用）──────────────
    const db = seedIdentity(freshDb())
    insertMemory(db, { id: 'g-s', gist: '知世 樱花', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + DAY })
    const hops1 = VG_RUN({ db, query: '知世', seeds: ['g-s'], graphHops: 1, items: [] })
    const hops0 = VG_RUN({ db, query: '知世', seeds: ['g-s'], graphHops: 0, items: [] })
    db.close()
    const ch1 = isObj(hops1) && isObj(hops1.channels) ? hops1.channels.G : null
    const ch0 = isObj(hops0) && isObj(hops0.channels) ? hops0.channels.G : null
    ok('G-2a', arr(hops1 && hops1.enabled).map(norm).includes('G'),
      `§5.6.2 ③ 有种子且 hops≥1 ⇒ G 必须算"开着"（enabled 实得 ${fmt(arr(hops1 && hops1.enabled))}）`)
    ok('G-2b', isObj(ch1) && ch1.enabled === true && arr(ch1.hits).length === 0,
      '§5.6.2 ③「enabled 是通道开着，不等于有命中」：memory_relations 为空时必须是 {enabled:true, hits:[]}'
      + `（实得 ${fmt(ch1)}）——否则"开着但没命中"与"未启用"不可区分`)
    ok('G-2c', !arr(hops0 && hops0.enabled).map(norm).includes('G') && isObj(ch0) && ch0.enabled === false,
      `对照：hops=0 ⇒ G 必须算"未启用"（enabled:false），不得与"开着但无命中"混为一谈（实得 ${fmt(ch0)}）`)
  }

  {
    // ── G-3 / G-4：种子只能是词面命中项；参数 graphHops=0 在组装路径解释为 1 跳 ────
    const db = seedIdentity(freshDb())
    insertMemory(db, { id: 'h-a', gist: '知世 樱花', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 1 * DAY })
    insertMemory(db, { id: 'h-b', gist: '己 材料', detail: '正文', importance: 0.5, strength: 1, occurredAt: T0 + 2 * DAY })
    db.prepare('INSERT INTO memory_relations (id, from_memory_id, to_memory_id, relation, weight, created_at) VALUES (?,?,?,?,?,?)')
      .run('r3', 'h-a', 'h-b', 'related', 0.9, iso(T0))
    // 自证：把 b 也塞进种子，图通道会因"种子自身跳过"把 b 排除 → 这正是"种子集合被放大"时的症状
    const seedsBoth = VG_RUN({ db, query: '知世', seeds: ['h-a', 'h-b'], graphHops: 1, items: [] })
    const rDef = await callAssemble(VG_PAYLOAD(db, { query: '知世' }))
    const rZero = await callAssemble(VG_PAYLOAD(db, { query: '知世', graphHops: 0 }))
    db.close()

    const hopsParam = (() => {
      try { const p = isFn(VG_GET_PARAM) ? VG_GET_PARAM('memory.retrieval') : null; return Number(p && p.graphHops) } catch { return NaN }
    })()
    ok('G-4a', hopsParam === 0,
      `夹具自证：参数 memory.retrieval.graphHops 缺省必须是 0（实得 ${fmt(hopsParam)}）`
      + '——若参数已被改成 1，本条对"组装路径把 0 解释为 1 跳"就失去区分力', 'contract')

    ok('G-3b', isObj(seedsBoth) && isObj(seedsBoth.channels) && arr(seedsBoth.channels.G && seedsBoth.channels.G.hits).length === 0,
      '夹具自证：把未命中项 b 也放进种子，G 不得把 b 带进来（graphChannel 对本就"种子自身"跳过）'
      + `（实得 ${fmt(seedsBoth && seedsBoth.channels && seedsBoth.channels.G)}）`
      + '——所以若实现的种子集合被放大成"所有候选"，下一条必红')

    if (rDef.error || rZero.error) {
      for (const id of ['G-3a', 'G-4b', 'G-4c']) ok(id, false, `G-3/G-4 夹具组装抛错：${(rDef.error || rZero.error).message}`, 'impl')
    } else {
      const defB = VG_BY_ID(rDef.value).get('h-b')
      const zeroB = VG_BY_ID(rZero.value).get('h-b')
      ok('G-3a', isObj(defB) && VG_CHANS(defB).includes('G'),
        'P-7 后续：种子**只能**是词面命中项——"命中项 a 有强边指向未命中项 b"时 b 必须由 G 带进来'
        + `（h-b 实得 ${fmt(defB && VG_CHANS(defB))}）`)
      ok('G-4b', isObj(defB) && JSON.stringify(VG_CHANS(defB)) === JSON.stringify(['G']),
        'P-7 后续：参数 graphHops=0 在**组装路径**必须被解释为 1 跳 ⇒ 有强边时 b 只靠图这一路被带进来'
        + `（channels 恰好 ['G']，实得 ${fmt(defB && VG_CHANS(defB))}）；把 0 原样传下去本条必红`)
      ok('G-4c', isObj(zeroB) && !VG_CHANS(zeroB).includes('G'),
        '对照：调用方**显式**给 graphHops=0 时 G 必须关闭（"0 解释为 1 跳"只发生在参数缺省分支）'
        + `（h-b 实得 ${fmt(zeroB && VG_CHANS(zeroB))}）`)
    }
  }
}

// ═══════════════════════════ 10. 组装结果的形状（§9.1 / §7.4 步骤 11）═══════════════════════════
sec('组装形状')

const ADMIT = (SYMS.get('ADMIT') || {}).value || {}
const TOP_K = Number(ADMIT.topK)
const resText = (res) => {
  const v = pick(res, ['text', 'body', 'context', 'prompt', 'injectedText'])
  return typeof v === 'string' ? v : (v === null || v === undefined ? null : String(v))
}
const basePayload = (db, extra = {}) => ({
  db, query: '组装顺序', nowMs: T0, model: 'test-model', sessionId: 'sess-1',
  ownerUserId: 'u1', reqOwner: 'u1', ...extra,
})

const A0 = {}
if (!requireSym('assemble', 'A-00', '组装入口（assembleContext 等）')) {
  // 行为类断言整块不可达（批 5 未落地时的预期路径）
} else {  // ── 10.1 空库：空结果不得变成 null ───────────────────────────────────
  {
    const db = freshDb()
    const r = await callAssemble(basePayload(db))
    if (r.error) {
      ok('A-01', false, `空库组装抛错：${r.error.message}`, 'impl')
    } else {
      A0.empty = r.value
      const res = r.value
      ok('A-01', isObj(res), `§9.1 dlcm.assemble 必须返回对象（不得 null/undefined）：实得 ${typeof res}`, 'contract')
      const segs = segsOf(res)
      const refs = refsOf(res)
      ok('A-02', Array.isArray(segs) && Array.isArray(refs),
        `§7.4/§9.1 空结果也必须是"空数组"而不是 null/undefined（segments=${fmt(segs === null ? 'null' : Array.isArray(segs))}，refs=${fmt(refs === null ? 'null' : Array.isArray(refs))}）`, 'contract')
      const txt = resText(res)
      ok('A-03', typeof txt === 'string',
        `§9.1 空库也必须给出字符串正文（不得 null；空串合法）：实得 ${typeof txt}`, 'contract')
      const layers = pick(res, ['layers', 'layer', 'byLayer'])
      ok('A-04', layers !== undefined && layers !== null,
        '§9.1 返回 `{snapshotId, layers, refs[]}`：layers 不得缺省', 'contract')
      ok('A-05', refs.length === 0, `空库不得凭空造出注入项（实得 ${refs.length} 条）`)
      ok('A-06', segs.length > 0 || txt === '',
        `§7.3 空库仍应有宪法/安全规则段（CUT-P0 永不裁剪）；若正文为空则必须无段落，二者不能互相矛盾`
        + `（segments=${segs.length}，text.length=${txt.length}）`)
    }
    db.close()
  }

  // ── 10.2 正常库：段落序列 + 预算占用 + 可注入/不可注入 ─────────────────
  {
    const db = seedIdentity(freshDb())
    const ids = []
    for (let i = 1; i <= 8; i++) {
      ids.push(insertMemory(db, {
        id: `m${i}`, gist: `组装顺序 ZZT${i}QT 要点`, detail: `组装顺序 ZZT${i}QT ${chars(90, '〇')}`,
        importance: 0.5 + i * 0.01, occurredAt: T0 + i * DAY, strength: 1,
      }))
    }
    const r = await callAssemble(basePayload(db))
    if (r.error) {
      ok('A-10', false, `正常库组装抛错：${r.error.message}`, 'impl')
    } else {
      const res = r.value
      A0.normal = { res, db, ids }

      const segs = segsOf(res)
      ok('A-10', segs.length > 0, `§7.3 七块段落必须至少产出宪法/身份锚等段（实得 ${segs.length} 段）`)
      const segShapes = segs.map((s) => {
        const name = segLabel(s)
        const txt = segText(s)
        const used = segUsed(s)
        return { name, txtOk: typeof txt === 'string', usedOk: Number.isFinite(used) }
      })
      ok('A-11', segShapes.every((s) => s.name.length > 0),
        `§7.4/任务要求"段落序列（段名 + 内容 + 预算占用）"：每段都要有段名（空名 ${segShapes.filter((s) => !s.name).length} 段）`, 'contract')
      ok('A-12', segShapes.every((s) => s.txtOk && s.usedOk),
        `§7.4 每段都要有内容与预算占用（缺内容或占用：${fmt(segShapes.filter((s) => !s.txtOk || !s.usedOk).map((s) => s.name))}）`, 'contract')
      ok('A-13', dupsOf(segs.map((s) => segKey(s))).length === 0,
        `段名不得重复（重复：${fmt(dupsOf(segs.map((s) => segKey(s))))}）`)

      const usedSum = segShapes.reduce((a, s) => a + (s.usedOk ? segUsed(segs[segShapes.indexOf(s)]) : 0), 0)
      // A-14（E-1 后**修改**）：原来是"占用之和不得荒谬（≤2×2050）"的宽松上界；
      // 现在账目里有了 `budgetSplit.used`，同一事实必须两处同值——宽松上界作废，改为等值核对。
      const bsNormal = pick(res, ['budgetSplit', 'budget_split', 'split']) ?? {}
      eq('A-14', Number(pick(bsNormal, ['used'])), usedSum,
        'E-1 `budgetSplit.used` 必须等于各段占用之和（正文账与预算账同一口径）')
      // A-14b（E-1 后**新增**）：占用不得超过内容预算，除非已显式 overflow（不得静默超支）
      {
        const usedV = Number(pick(bsNormal, ['used']))
        const cb = Number(pick(bsNormal, ['contentBudget', 'content_budget']))
        const ovDeclared = pick(res, ['overflow']) ? pick(pick(res, ['overflow']), ['declared']) === true : false
        ok('A-14b', Number.isFinite(usedV) && Number.isFinite(cb) && (usedV <= cb || ovDeclared),
          `E-1 内容预算是硬约束：used(${fmt(usedV)}) 不得超过 contentBudget(${fmt(cb)})，`
          + `除非 overflow.declared（实得 ${fmt(ovDeclared)}）`)
      }

      // 稳定前缀在前、可变尾部在后（§7.3 两行）
      const prefixNames = ['宪法', '身份锚']
      const tailNames = ['状态卡', '记忆', '任务', '概览', '动态偏好']
      const idxOf = (kws) => segs.findIndex((s) => kws.some((k) => segLabel(s).includes(k)))
      const lastPrefix = Math.max(...prefixNames.map((k) => idxOf([k])).filter((i) => i >= 0))
      const firstTail = Math.min(...tailNames.map((k) => idxOf([k])).filter((i) => i >= 0))
      ok('A-15', lastPrefix >= 0 && firstTail >= 0 && lastPrefix < firstTail,
        `§7.3 稳定前缀（宪法/身份锚）必须整体排在可变尾部（状态卡/记忆/任务/概览/偏好）之前`
        + `（最后一个前缀段 @${lastPrefix}，第一个尾部段 @${firstTail}）`)

      // 可注入 / 不可注入的区分（"不注入 ≠ 删除正文"的另一面）
      const refs = refsOf(res)
      const injFlags = refs.map(refInjected)
      ok('A-16', refs.length > 0 && injFlags.every((v) => typeof v === 'boolean'),
        `§5.6.3/批 2 A9：「返回全量 + injected 标记」是区分"可注入/不可注入"的唯一手段，`
        + `每个 ref 必须有布尔 injected（实得 ${fmt(injFlags)}）`, 'contract')
      ok('A-17', injFlags.some((v) => v === true) && injFlags.some((v) => v === false),
        `本夹具 8 条 × 100 字 > 记忆预算 ${DOC_BUDGET.memory}：必须出现"注入/不注入"两条分支`
        + `（实测注入 ${injFlags.filter((v) => v === true).length} / 不注入 ${injFlags.filter((v) => v === false).length}）`
        + '；两支都出现才说明裁剪真在跑、且区分没退化成"全有或全无"')

      // 幽灵 ref：refs 的 id 必须在库里
      const ghost = refs.map(refId).filter((id) => id && !memRow(db, id))
      ok('A-18', ghost.length === 0, `refs 必须是库里的真实条目（幽灵 id：${fmt(ghost)}）`)

      // "模型看到什么"：注入项的标记出现在正文，未注入项不得出现
      const txt = resText(res) ?? ''
      const injectedText = refs.filter((x) => refInjected(x) === true).map(refId)
      const notInjectedText = refs.filter((x) => refInjected(x) === false).map(refId)
      const tokenOf = (id) => `ZZT${String(id).replace(/^m/, '')}QT`
      const seenWrong = injectedText.filter((id) => !txt.includes(tokenOf(id)))
      const leaked = notInjectedText.filter((id) => txt.includes(tokenOf(id)))
      ok('A-19', injectedText.length > 0 && seenWrong.length === 0,
        `已注入项必须真的出现在正文（缺：${fmt(seenWrong)}）——"组装结果"是模型看到的东西，不是账本`)
      ok('A-20', leaked.length === 0,
        `标记为 injected=false 的项不得出现在正文（泄漏：${fmt(leaked)}）——这是"不注入"的唯一定义`)
      // A-21：A-19/A-20 用的是夹具自带的标记 token（可能被别的路径带进正文），
      // 这里再查一次"ref 自己的内容"，正向蕴含：injected===true ⇒ 正文字面包含该条内容的前 12 字。
      // 反例（v28 D5-16）：injected 只看 `rank < topK`，被预算裁掉的条目仍标 injected=true。
      const withContent = refs.filter((x) => refContent(x).length > 0)
      const phantom = withContent.filter((x) => refInjected(x) === true
        && !txt.includes(refContent(x).slice(0, 12)))
      ok('A-21', withContent.length > 0 && phantom.length === 0,
        `§7.4 正向蕴含：标为 injected=true 的项，其内容必须真的在最终正文里`
        + `（"标了却没进去"：${fmt(phantom.map(refId))}；`
        + `若 ref 不带内容字段则无法核对，实现必须显式声明——实际带内容 ${withContent.length}/${refs.length} 条）`, 'contract')
    }
    // 注意：这个库被后续多节复用（顺序/成对/幂等），**不关闭**
  }

  // ── 10.3 记忆段真被配额截断时，injected 必须跟着落（反例 v28 D5-16）──────────
  // 前提：§7.3 记忆包配额 400，条目 12 × ~38 字 ≈ 467 > 400 ⇒ §7.3 要求必须裁。
  // 放大候选数用 `topK` 覆写（§11 topK 本就是参数），只为把"截断"这条分支走到。
  // 纪律（v29 L5-01）：**参数无效就是红**——不写"若实现不支持覆写则不可判定"的逃生舱，
  // 否则实现的缺陷可以把 A-22/A-24 整条链降级成"跳过"，而舱门由被测方控制。
  {
    const dbT = seedIdentity(freshDb())
    const N = 12
    const gistOf = (i) => `组装顺序 ZZT-T${i}QT ${chars(24, '说')}`
    for (let i = 1; i <= N; i++) {
      insertMemory(dbT, {
        id: `t${i}`, gist: gistOf(i), detail: `${gistOf(i)} ${chars(10, '〇')}`,
        importance: 0.5, strength: 1, occurredAt: T0 + i * DAY,
      })
    }
    const r5T = await callAssemble(basePayload(dbT, { topK: 5 }))
    const rT = await callAssemble(basePayload(dbT, { topK: N }))
    if (r5T.error || rT.error) {
      ok('A-23a', false, `截断夹具组装抛错：${(r5T.error || rT.error).message}`, 'impl')
      ok('A-22', false, '同上', 'impl')
      ok('A-23', false, '同上', 'impl')
      ok('A-24', false, '同上', 'impl')
    } else {
      const txt5 = resText(r5T.value) ?? ''
      const txtT = resText(rT.value) ?? ''
      const refs5 = refsOf(r5T.value)
      const refsT = refsOf(rT.value)
      const injCount = (rs) => rs.filter((x) => refInjected(x) === true).length
      // A-23a（硬）：`payload.topK` 必须真的生效——忽略覆写直接红
      ok('A-23a', txtT.length > txt5.length && injCount(refsT) > injCount(refs5),
        `§11 topK 是参数：覆写成 ${N} 后记忆段必须装进更多条目（topK=5 正文 ${txt5.length} 字/注入 ${injCount(refs5)} 条；`
        + `topK=${N} 正文 ${txtT.length} 字/注入 ${injCount(refsT)} 条）——参数无效即红，不是"不可判定"`)
      const withTxt = refsT.filter((x) => refContent(x).length > 0)
      const inTxt = withTxt.filter((x) => txtT.includes(refContent(x)))
      const cutByBudget = withTxt.filter((x) => !txtT.includes(refContent(x)))
      // 夹具区分力（纪律 8）：必须真的有条目被预算截掉，否则 A-22/A-24 什么也没测
      ok('A-23', cutByBudget.length > 0,
        `夹具区分力：${N} 条 × ~38 字 ≈ ${N * 39} > 记忆配额 ${DOC_BUDGET.memory}，必须有条目被截断；`
        + `实得 refs ${refsT.length} 条，其中内容完整在正文 ${inTxt.length} 条、被截断 ${cutByBudget.length} 条`
        + '（若这里为 0，说明参数或配额任一没生效——同样算红）')
      // 正向蕴含的强版：injected=true ⇒ 该条内容**整体**在正文里（不是前 12 字）
      const phantom = withTxt.filter((x) => refInjected(x) === true
        && !txtT.includes(refContent(x)))
      ok('A-22', phantom.length === 0,
        `§7.4「组装结果是模型看到的东西」：标 injected=true 却只进去了前半截的条目：${fmt(phantom.map(refId))}`
        + '（injected 不得只看"名次在 topK 内"）')
      ok('A-24', cutByBudget.every((x) => refInjected(x) === false),
        `§7.3 预算裁掉的条目必须 injected=false（被裁却仍标注入：`
        + `${fmt(cutByBudget.filter((x) => refInjected(x) === true).map(refId))}）`)
    }
    dbT.close()
  }
}

// ═══════════════════════════ 11. 顺序：G1/G2/快照 的行为锚（顺序错必须红）═══════════════════════════
sec('顺序行为')

if (!A0.normal) {
  ok('O-00', false, '组装入口不可用，顺序行为整块不可达（批 5 实现缺失时为预期）', 'impl')
  skipBlock(CUR, '组装入口缺失')
} else {
  // ── 11.1 G1（第 5 步）在召回打分（第 6 步）之前 ─────────────────────────
  {
    const db = seedIdentity(freshDb())
    const illegal = [
      { id: 'bad-owner', owner: 'u2' },
      { id: 'bad-scope', scope: 'session', scopeId: 'sess-other' },
      { id: 'bad-status', status: 'deleted' },
      { id: 'bad-expired', validUntil: iso(T0 - DAY) },
    ]
    for (const o of illegal) {
      insertMemory(db, {
        ...o, gist: '组装顺序 非法候选', detail: `组装顺序 ${chars(40, '禁')}`,
        importance: 0.99, strength: 1, occurredAt: T0,
      })
    }
    const legal = []
    for (let i = 1; i <= 5; i++) {
      legal.push(insertMemory(db, {
        id: `ok${i}`, gist: `组装顺序 ZZT-OK${i}QT 说明`, detail: `组装顺序 ZZT-OK${i}QT ${chars(30, '〇')}`,
        importance: 0.6 - i * 0.01, strength: 1, occurredAt: T0 + i * DAY,
      }))
    }

    // 夹具自校验（纪律 8）：交换两步必须产生不同结果，否则这条夹具什么也没测
    const simBefore = Math.min(TOP_K, legal.length)
    const simAfter = Math.max(0, Math.min(TOP_K, legal.length + illegal.length) - illegal.length)
    ok('O-01a', simBefore !== simAfter,
      `夹具自校验：G1 前置 → 注入 ${simBefore} 条；G1 后置（非法候选占 Top-K）→ 注入 ${simAfter} 条；两者必须不同`)

    const r = await callAssemble(basePayload(db))
    if (r.error) {
      ok('O-01', false, `G1 夹具组装抛错：${r.error.message}`, 'impl')
    } else {
      const res = r.value
      const refs = refsOf(res)
      const injected = refs.filter((x) => refInjected(x) === true).map(refId).sort()
      const txt = resText(res) ?? ''
      ok('O-02', illegal.every((o) => !refs.some((x) => refId(x) === o.id) && !txt.includes(o.id)),
        `§2.3 G1「不合法的候选根本不进排序」：非法候选不得出现在 refs 或正文`
        + `（违规：${fmt(illegal.map((o) => o.id).filter((id) => refs.some((x) => refId(x) === id) || txt.includes(id)))}）`)
      ok('O-03', injected.length === simBefore,
        `§2.3「先排序再过滤会让无权候选占用 Top-K 名额」：G1 前置时注入数必须为 ${simBefore}（实得 ${injected.length}）`)
      eq('O-04', injected, legal.slice().sort(),
        'G1 前置时注入集必须恰好是 5 条合法候选（多一条=非法混入，少一条=名额被占）')
      // 归属可核对（文档未定义字段名 → 要求显式声明）
      const excl = excludedOf(res)
      if (excl.length) {
        const byId = new Map(excl.map((e) => [exclId(e), exclGate(e)]))
        const wrongGate = illegal.map((o) => o.id).filter((id) => byId.has(id) && !byId.get(id).includes('G1'))
        ok('O-05', wrongGate.length === 0,
          `§10.1「两道闸不可合并」：owner/scope/status/有效期 剔除必须归 G1（误归：${fmt(wrongGate)}）`)
        ok('O-05b', illegal.every((o) => byId.has(o.id)),
          `§7.4 第 5 步的剔除要可诊断：四条非法候选都应出现在 excluded 里（缺：`
          + `${fmt(illegal.map((o) => o.id).filter((id) => !byId.has(id)))}；文档未定义 excluded 形状，实现必须显式声明）`, 'contract')
      } else {
        ok('O-05', false,
          '§10.1 G1/G2 不可合并 ⇒ 剔除归属必须可核对：实现必须显式声明 `excluded`（含 gate: G1|G2）', 'contract')
        ok('O-05b', false, '同上：excluded 缺失时无法验证四类非法候选各自被哪道闸剔除', 'contract')
      }
    }
    db.close()
  }

  // ── 11.2 G2（第 9 步）在预算裁剪（第 10 步）之前 ────────────────────────
  {
    const allowText = (i) => `组装顺序 ZZT-A${i}QT ${chars(90, '〇')}`
    // A：3 条 allow，总占用 < 记忆预算
    const dbA = seedIdentity(freshDb())
    const allowIds = []
    for (let i = 1; i <= 3; i++) {
      allowIds.push(insertMemory(dbA, {
        id: `a${i}`, gist: `组装顺序 ZZT-A${i}QT 说明`, detail: allowText(i),
        importance: 0.5, strength: 1, occurredAt: T0 + i * DAY,
      }))
    }
    const rA = await callAssemble(basePayload(dbA))
    dbA.close()

    // B：同样 3 条 allow + 1 条 deny（restricted → cloud_policy=deny）
    //    体量故意"塞得进记忆预算"（< 400），这样"先裁剪后外发"才会真的挤掉 allow；
    //    词频故意最高，让它在候选里排第一（O-10 会核对这一点）。
    const denyText = `${'组装顺序 '.repeat(6)}ZZT-DENYQT ${chars(300, '密')}`
    const dbB = seedIdentity(freshDb())
    for (let i = 1; i <= 3; i++) {
      insertMemory(dbB, {
        id: `a${i}`, gist: `组装顺序 ZZT-A${i}QT 说明`, detail: allowText(i),
        importance: 0.5, strength: 1, occurredAt: T0 + i * DAY,
      })
    }
    const denyId = insertMemory(dbB, {
      id: 'deny1', gist: '组装顺序 绝密细节', detail: denyText,
      importance: 0.99, strength: 1, occurredAt: T0 + 9 * DAY,
      sensitivity: 'restricted',
    })
    const rB = await callAssemble(basePayload(dbB))
    dbB.close()

    // 夹具自校验：cut 先于 G2 时，deny 会先吃掉记忆预算，allow 被挤掉
    const simG2First = allowIds.length
    const simCutFirst = Math.max(0, Math.min(allowIds.length,
      Math.floor((DOC_BUDGET.memory - denyText.length) / allowText(1).length)))
    ok('O-06a', simG2First !== simCutFirst,
      `夹具自校验：G2 前置 → allow 保留 ${simG2First} 条；裁剪前置（deny 先吃 ${denyText.length} 字）→ 保留 ${simCutFirst} 条；两者必须不同`)

    if (rA.error || rB.error) {
      ok('O-06', false, `G2 夹具组装抛错：${(rA.error || rB.error).message}`, 'impl')
    } else {
      const tA = resText(rA.value) ?? ''
      const tB = resText(rB.value) ?? ''
      ok('O-06', tA.length > 0 && tA === tB,
        `§10.1/§7.4 第 9 步在第 10 步之前：加一条被 deny 的巨块记忆，**不得改变**注入正文`
        + `（A 长 ${tA.length}，B 长 ${tB.length}；若 B 变短=被 deny 的先吃了预算，即 G2 后置）`)
      ok('O-07', !tB.includes('ZZT-DENYQT'),
        '§10.1 restricted → deny：不得外发（正文里出现即为越闸）')
      const injA = refsOf(rA.value).filter((x) => refInjected(x) === true).map(refId).sort()
      const injB = refsOf(rB.value).filter((x) => refInjected(x) === true).map(refId).sort()
      eq('O-08', injB, injA, 'G2 前置时注入集不受被拒项影响（逐元素相等）')
      const exclB = excludedOf(rB.value)
      if (exclB.length) {
        const g = exclB.find((e) => exclId(e) === denyId)
        ok('O-09', g !== undefined && exclGate(g).includes('G2'),
          `§10.1「不得把 G2 提前到 G1 的位置」：restricted 项必须按 G2 剔除（实得 ${fmt(g ? exclGate(g) : '(未记录)')}）`)
        // 夹具区分力（纪律 8）：被拒项必须在候选里排第一，否则"先裁剪后外发"与"先外发后裁剪"
        // 产出相同文本，本条断言不可观测 —— 这时必须明说"夹具失效"，而不是绿着过去。
        const sDeny = Number(pick(g || {}, ['score', 'relevance', 'rel']))
        const sInj = refsOf(rB.value).filter((x) => refInjected(x) === true)
          .map((x) => Number(pick(x, ['score', 'relevance', 'rel'])) || 0)
        const sMax = sInj.length ? Math.max(...sInj) : 0
        ok('O-10', Number.isFinite(sDeny) && sDeny >= sMax,
          `夹具区分力：被拒项必须在候选里排第一（它才"本会赢得预算"）；否则 O-06 观察不到顺序差异。`
          + `需要 excluded 带上被拒项的原分数（文档未定义该字段，实现必须显式声明）｜被拒 ${fmt(sDeny)} vs 注入最高 ${fmt(sMax)}`, 'contract')
      } else {
        ok('O-09', false, '被 deny 的项必须出现在 excluded（gate 归 G2），否则无法区分是"没检索到"还是"被外发闸拦下"', 'contract')
        ok('O-10', false, 'excluded 缺失 ⇒ 无法核对被拒项是否本会赢得预算（夹具区分力不可证）', 'contract')
      }
    }
  }

  // ── 11.3 第 11 步：快照必须在裁剪之后（否则 body_hash 覆盖不到最终正文）────
  {
    const { res, db } = A0.normal
    const rows = db.prepare('SELECT * FROM context_snapshots ORDER BY created_at').all()
    ok('P-10', rows.length >= 1, `§7.4 第 11 步「生成上下文版本 + 写快照」必须真的写库（实得 ${rows.length} 行）`)
    if (rows.length) {
      const row = rows[rows.length - 1]
      const txt = resText(res) ?? ''
      const dig = {
        sha256: crypto.createHash('sha256').update(txt, 'utf8').digest('hex'),
        sha1: crypto.createHash('sha1').update(txt, 'utf8').digest('hex'),
        md5: crypto.createHash('md5').update(txt, 'utf8').digest('hex'),
        sha512: crypto.createHash('sha512').update(txt, 'utf8').digest('hex'),
      }
      const hashMatches = Object.values(dig).includes(String(row.body_hash))
      ok('P-11', hashMatches,
        `§7.4 body_hash 必须是**最终正文**的哈希（快照写在裁剪之后）：库里 ${fmt(row.body_hash)}，`
        + `正文四算法 ${fmt(Object.keys(dig))} 均不匹配（正文长 ${txt.length}）`)
      // P-11b：不做"任选一种算法"的宽容，直接按 sha256(最终正文) 换算（判据读法见头部 A-07，
      // 反例 v28 D5-13：body_hash 用**前缀**正文算，P-11 的"变了/非空"照样过）
      eq('P-11b', String(row.body_hash), dig.sha256,
        '§7.4 body_hash 必须等于 sha256(最终正文) 的完整十六进制（裁剪之后、拼接分隔符之后）')
      // P-11c / P-11d：同一事实两个出口（返回对象 / 库行）必须同值，且**各自**都能换算。
      // 反例（v29 D5-13b）：返回值的 body_hash 换成常量 hashOf('x') 时全绿——库行有守卫，出口没有。
      const resHash = pick(res, ['body_hash', 'bodyHash', 'hash', 'bodyDigest'])
      ok('P-11c', typeof resHash === 'string' && resHash.length > 0 && resHash === String(row.body_hash),
        `§7.4 同一事实只能有一个值：组装返回的 body_hash 必须等于快照行的 body_hash`
        + `（返回 ${fmt(resHash)} vs 库行 ${fmt(row.body_hash)}；两处用不同算法/截断长度都算错）`, 'contract')
      eq('P-11d', String(resHash), dig.sha256,
        '§7.4 返回对象上的 body_hash 也要能独自换算成 sha256(最终正文)——不能只守库行、不守出口')
      // P-11e：若还有包装层（assembleForTurn 之类）的第三个出口，必须透传同一个值而不是另算
      if (has('wrap')) {
        let ft = null
        let ftErr = null
        try { ft = V_('wrap')(res, {}) } catch (e) { ftErr = e }
        const ftHash = ft ? pick(ft, ['body_hash', 'bodyHash', 'hash', 'bodyDigest']) : undefined
        ok('P-11e', ftErr === null && String(ftHash) === String(resHash),
          `§7.4 同一事实的第三个出口（${FOUND.wrap.alias}）必须透传 body_hash，不得另算`
          + `（包装层 ${fmt(ftHash)} vs 组装结果 ${fmt(resHash)}${ftErr ? `；调用抛错：${ftErr.message}` : ''}）`, 'contract')
      } else {
        // P-11e（第八轮 A 组 §18.3 修：原先这里是字面量 `true`，恒真）。
        // else 分支的原意是"**确实没有**第三个出口"，所以它必须判"有没有第三出口"，而不是自报"没有"：
        //   做法 = 拿 core 的全部**函数**导出名，凡形如包装层（assemble/wrap/package + turn/wrap/step）
        //   而又没被 SYM.wrap 认出的，就是"存在第三出口但判据看不见"——两种原因都必须红：
        //   ① 实现偷偷加了包装层（body_hash 的第三处出口没人守）；
        //   ② 别名表漏认（P-11e 的正向分支永远不会被走到 ⇒ 等价于没写这条）。
        const fnNames = [...SYMS.entries()].filter(([, v]) => typeof v.value === 'function').map(([k]) => k)
        const third = scanThirdExit(fnNames)
        ok('P-11e', third.length === 0,
          `§7.4 body_hash 的第三个出口不得静默存在：core 里的函数导出 ${fmt(third)} 形状上是装配包装层`
          + `（assemble/wrap/package + turn/wrap/step）却未被 SYM.wrap 认出（已认别名：${fmt(SYM.wrap)}）`
          + '——要么把它接进 P-11e 的正向分支，要么证明它不是第三出口', 'contract')
      }
      // P-11e-自证（判据自身的鉴别力）：正例必须被认出、非包装层名字不得被误报。
      // 没有这条，"P-11e 永远绿"就无法与"P-11e 真的在判"区分（纪律 8：夹具必须自证区分力）。
      {
        const pos = scanThirdExit(['wrapForTurn', 'packageWithSteps', 'assembleContext', 'buildContext'])
        const neg = scanThirdExit(['assembleContext', 'buildContext', 'wrapText', 'buildPrefix'])
        ok('P-11e-自证', pos.length === 2 && pos.includes('wrapForTurn') && pos.includes('packageWithSteps')
          && neg.length === 0,
          `P-11e 的探测必须双向：包装层形状的名字要被抓（实得 ${fmt(pos)}，期望 wrapForTurn/packageWithSteps），`
          + `非包装层不得误报（实得 ${fmt(neg)}，期望 []）`)
      }
      if (typeof row.text === 'string') {
        eq('P-12', row.text, txt, '§7.4/registry：快照 text 就是组装出的正文（body_hash 是它的哈希）')
      } else {
        ok('P-12', false, 'registry 白名单登记了 context_snapshots.text「组装出的正文」：组装必须写入', 'contract')
      }
      const need = DOC_SNAP.filter((f) => f !== 'policy_applied')
      const nulls = need.filter((f) => row[f] === null || row[f] === undefined)
      ok('P-13', nulls.length === 0,
        `§7.4 快照字段除 policy_applied 外都必须有值（缺：${fmt(nulls)}）`)
      ok('P-14', Number(row.tokens_used) > 0 && Number(row.tokens_used) <= Number(row.token_budget),
        `§7.4 tokens_used 必须落在 token_budget 之内（实得 ${row.tokens_used} / ${row.token_budget}）`)
      eq('P-15', Number(row.token_budget), DOC_BUDGET.contentTotal,
        '§7.3 默认 token_budget 应等于内容预算 2050（文档解析值）')
      eq('P-16', Number(row.total_budget), DOC_BUDGET.grandTotal,
        '§7.3 total_budget 应等于合计目标 2650（含工具 schema 600；registry 已登记该列语义）')
      ok('P-17', Number(row.constitution_ver) === 7, `§7.4 constitution_ver 必须取库里宪法版本（夹具写 7，实得 ${row.constitution_ver}）`)
      ok('P-18', Number(row.persona_ver) === 3, `§7.4 persona_ver 必须取人格版本（夹具写 3，实得 ${row.persona_ver}）`)
      ok('P-19', row.model === 'test-model', `§7.4 快照要记本次组装面向的模型（期望 test-model，实得 ${fmt(row.model)}）`)
      const items = db.prepare('SELECT * FROM context_snapshot_items WHERE snapshot_id = ?').all(row.snapshot_id)
      ok('P-20', items.length > 0,
        `§7.4「明细进 context_snapshot_items」：至少一条明细（实得 ${items.length}）`)
      const badLayer = items.filter((it) => !/^(ctx\.)?C[0-6]$/.test(String(it.layer)))
      ok('P-21', badLayer.length === 0,
        `§3.2/§3.3 明细 layer 必须是 C0–C6（可带 ctx. 前缀），禁止裸 L0/L1（违规：${fmt([...new Set(badLayer.map((i) => i.layer))])}）`)
      const badCut = items.filter((it) => it.cut_priority !== null && !(Number(it.cut_priority) >= 0 && Number(it.cut_priority) <= 5))
      ok('P-22', badCut.length === 0,
        `§7.3 明细的 cut_priority 必须落在 CUT-P0..P5（0–5）之内（违规：${fmt(badCut.map((i) => i.cut_priority))}）`)
    }
  }

  // ── 11.4 §12.6 #3 运行时：落库的层必须齐备、且按 C0→C6 顺序（人类裁决 D-3）────
  {
    const { db } = A0.normal
    const rows = db.prepare('SELECT * FROM context_snapshots ORDER BY rowid').all()
    const row = rows[rows.length - 1]
    const items = row
      ? db.prepare('SELECT layer FROM context_snapshot_items WHERE snapshot_id = ? ORDER BY rowid').all(row.snapshot_id)
      : []
    const idxOfLayer = (l) => {
      const m = /C(\d)/.exec(String(l ?? ''))
      return m ? Number(m[1]) : NaN
    }
    const seq = items.map((it) => idxOfLayer(it.layer))
    ok('D3-18', items.length > 0 && seq.every((v) => Number.isFinite(v)),
      `§7.4「明细进 context_snapshot_items」+§3.4：明细必须全部带合法层名（实得 ${fmt(items.map((it) => it.layer))}）`)
    ok('D3-19', seq.length > 0 && seq.every((v, i) => i === 0 || seq[i - 1] <= v),
      `§3.4 快照明细的**落库顺序**必须按 C0→C6 单调不减（层表与落库顺序一致，不是集合相等）：`
      + `实得 ${fmt(items.map((it) => it.layer))}`)
    const inItems = [...new Set(items.map((it) => norm(it.layer).replace(/^ctx\./, '')))]
    eq('D3-20', inItems.slice().sort(), DOC_LAYER_IDS.slice().sort(),
      '§12.6 #3 运行时版本：这条组装落库的层集合必须双向等于 C0–C6（少一层=该层没写进快照）')
  }
  // ── 11.5 E-1 裁决：**配额固定 + CUT-P 阶梯**（替换等比分配期望值）──────────────
  // 人类裁决：七段配额是各段**固定上限**，不随内容预算等比缩小；预算不足时按 CUT-P 阶梯
  // （P0/P1 保护 → P2 压缩 → P3+ 整段裁）处理并留痕；P0/P1 自身超预算 → 明确 overflow。
  {
    const CH = '宪'.repeat(300) + '：记住规矩。'
    const mkE1 = () => {
      const db = seedIdentity(freshDb(), {
        constitutionText: CH,
        kv: {
          'profile.stable': '称呼：阿岚；禁忌：别提旧工作。',
          'profile.dynamic': '偏'.repeat(120),
          'state.card': '状'.repeat(200),
          overview: '概'.repeat(150),
          'session.id': 'sess-1',
        },
        goalTitle: '任'.repeat(250),
      })
      for (let i = 1; i <= 3; i++) insertMemory(db, { id: `e${i}`, gist: `组装顺序 记${i}${'忆'.repeat(26)}`, detail: `组装顺序 记${i}` })
      // G1 非法候选：任何预算下都不得回到正文（E1-09 用）
      insertMemory(db, { id: 'e-bad', owner: 'u2', gist: '组装顺序 非法候选', detail: '组装顺序 非法候选' })
      return db
    }
    const dbE1 = mkE1()
    const runE1 = async (available) => callAssemble(basePayload(dbE1, { available }))
    const bsOf = (r) => pick(r, ['budgetSplit', 'budget_split', 'split']) ?? {}
    const traceOf = (r) => arr(pick(r, ['cutTrace', 'cut_trace', 'ladderTrace', 'trace']))
    const actOf = (x) => norm(pick(x, ['action', 'act', 'kind']))
    const traceKey = (x) => norm(pick(x, ['key', 'segment', 'seg']))
    const tracePri = (x) => Number(pick(x, ['cutPriority', 'priority', 'level']))
    const segIn = (res, key) => segsOf(res).find((s) => segKey(s) === key)

    const rBig = await runE1(4000)
    if (rBig.error) {
      ok('E1-00', false, `E-1 夹具组装抛错：${rBig.error.message}`, 'impl')
    } else {
      const resBig = rBig.value
      const used0 = Number(pick(bsOf(resBig), ['used']))
      const sizes = {}
      for (const k of ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']) {
        sizes[k] = segTokens(segIn(resBig, k))
      }
      ok('E1-00', Number.isFinite(used0) && used0 > 0
        && ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs'].every((k) => Number.isFinite(sizes[k]) && sizes[k] > 0),
        `E-1 夹具须让七段都有内容且可测量（used=${fmt(used0)}，各段 ${fmt(sizes)}）`)

      const DOC_QUOTA_SUM = DOC_SEG_NOUNS.reduce((a, d) => a + d.budget, 0)   // §7.3 七段配额之和
      const budgets = {
        fit: used0,                                             // 刚好装下 → 无裁剪
        p5: used0 - 1,                                          // 超额 1 → 先裁 P5
        p5all: used0 - sizes.overview - sizes.prefs,            // P5 全裁后刚好 → P3 不动
        p5p3: used0 - sizes.overview - sizes.prefs - 1,         // P5 不够 → 再裁 P3
        compress: used0 - sizes.overview - sizes.prefs - sizes.memory - 1,  // P3 也不够 → 压 P2
        overflow: 100,                                          // 连 P0/P1 都不够
      }
      const R = {}
      for (const [k, v] of Object.entries(budgets)) R[k] = await runE1(v)
      const bad = Object.entries(R).filter(([, r]) => r.error)
      if (bad.length) {
        ok('E1-01', false, `E-1 预算档组装抛错：${fmt(bad.map(([k, r]) => `${k}:${r.error.message}`))}`, 'impl')
      } else {
        const V = Object.fromEntries(Object.entries(R).map(([k, r]) => [k, r.value]))

        // E1-01 配额固定（**替换**旧"等比分配"期望值）：任何内容预算下七段配额不变
        const quotaBad = []
        for (const [name, res] of Object.entries(V)) {
          const qs = Number(pick(bsOf(res), ['quotaSum', 'quota_sum']))
          if (qs !== DOC_QUOTA_SUM) quotaBad.push(`${name}: quotaSum ${fmt(qs)}≠${DOC_QUOTA_SUM}`)
          const per = pick(pick(res, ['budget']) ?? {}, ['perSegment']) ?? {}
          for (const d of DOC_SEG_NOUNS) {
            if (Number(per[d.key]) !== d.budget) quotaBad.push(`${name}: ${d.key}=${fmt(per[d.key])}≠${d.budget}`)
          }
        }
        ok('E1-01', quotaBad.length === 0,
          `E-1「配额是各段固定上限，不随内容预算等比缩小」⇒ 各档配额恒等于 §7.3 声明的 600/120/250/400/300/200/180`
          + `（违规 ${quotaBad.length} 处：${fmt(quotaBad.slice(0, 6))}）`)

        // E1-02 配额与内容预算分开记
        const cbBad = Object.entries(budgets).filter(([k, v]) => Number(pick(bsOf(V[k]), ['contentBudget', 'content_budget'])) !== v)
        ok('E1-02', cbBad.length === 0,
          `E-1「配额与内容预算分别记录」：contentBudget 必须等于本次传入的可用额度`
          + `（不符：${fmt(cbBad.map(([k]) => `${k}:${fmt(pick(bsOf(V[k]), ['contentBudget']))}`))}）`)

        // E1-03 used 与段占用同口径（不虚报、不重复计）
        const usedBad = Object.entries(V).filter(([, res]) => {
          const u = Number(pick(bsOf(res), ['used']))
          const sum = segsOf(res).reduce((a, s) => a + segTokens(s), 0)
          return u !== sum
        })
        ok('E1-03', usedBad.length === 0,
          `E-1 budgetSplit.used 必须等于各段 token 占用之和（≠ 则账目与正文两套口径）`
          + `（不符：${fmt(usedBad.map(([k, res]) => `${k}: ${fmt(pick(bsOf(res), ['used']))} vs ${segsOf(res).reduce((a, s) => a + segTokens(s), 0)}`))}）`)

        // E1-04 CUT-P 触发：各阶梯在对应条件下真实触发（P2 压缩 / P3 裁 / P5 裁）
        {
          const act = (res, key) => traceOf(res).find((x) => traceKey(x) === key)
          const problems = []
          const fitFlex = traceOf(V.fit).filter((x) => ['dropped', 'compressed'].includes(actOf(x)))
          if (fitFlex.length) problems.push(`fit: 预算刚好装下却出现裁剪 ${fmt(fitFlex.map(traceKey))}`)
          if (actOf(act(V.p5, 'overview') ?? {}) !== 'dropped') problems.push('p5: overview 未按 CUT-P5 整段裁')
          const p5allDrop = ['overview', 'prefs'].every((k) => actOf(act(V.p5all, k) ?? {}) === 'dropped')
          if (!p5allDrop) problems.push('p5all: 两个 P5 段未同时裁掉')
          if (actOf(act(V.p5all, 'memory') ?? {}) === 'dropped') problems.push('p5all: P5 够用时不该裁 P3(memory)')
          if (actOf(act(V.p5p3, 'memory') ?? {}) !== 'dropped') problems.push('p5p3: memory 未按 CUT-P3 整段裁')
          const comp = traceOf(V.compress).filter((x) => actOf(x) === 'compressed')
          if (comp.length !== 1 || tracePri(comp[0]) !== 2) problems.push(`compress: P2 压缩未触发（实得 ${fmt(comp.map(traceKey))}）`)
          ok('E1-04', problems.length === 0,
            `E-1 CUT-P 阶梯必须在对应条件下真实触发（P5 整段裁 / P3 整段裁 / P2 压缩 / 刚好装下不裁）｜问题：${fmt(problems)}`)
          // P2 压缩后必须用真实长度重算（compress 档 used 恰好落在内容预算上）
          ok('E1-04b', Number(pick(bsOf(V.compress), ['used'])) <= budgets.compress
            && Number(pick(bsOf(V.compress), ['used'])) === budgets.compress,
            `E-1「P2 压缩后用压缩后的实际长度重算」：compress 档压完必须恰好落在 ${budgets.compress} 上`
            + `（实得 ${fmt(pick(bsOf(V.compress), ['used']))}）`)
        }

        // E1-05 竞争者：P5 够用时 P3 必须保留；不够时才动 P3（顺序不是集合）
        {
          const mem = traceOf(V.p5all).find((x) => traceKey(x) === 'memory')
          const memDrop = traceOf(V.p5p3).find((x) => traceKey(x) === 'memory')
          ok('E1-05', mem && actOf(mem) === 'kept' && memDrop && actOf(memDrop) === 'dropped',
            `E-1「多段争有限预算 → 按优先级处理」：P5 能消掉超额时 memory(P3) 必须 kept，`
            + `P5 不够时才 dropped｜实得 kept=${fmt(mem ? actOf(mem) : '(缺)')} / p5p3=${fmt(memDrop ? actOf(memDrop) : '(缺)')}`)
        }

        // E1-06 不可裁保护：P0/P1 在任何预算下 action=protected 且 after===before，正文里仍是完整原文
        {
          const sweep = [0, 50, 100, 300, 500, 800, 1200, 2050, 4000]
          const problems = []
          for (const c of sweep) {
            const r = await runE1(c)
            if (r.error) { problems.push(`${c}: 抛错 ${r.error.message}`); continue }
            const t = traceOf(r.value)
            for (const k of ['constitution', 'anchor']) {
              const e = t.find((x) => traceKey(x) === k)
              if (!e) { problems.push(`${c}/${k}: 无账目`); continue }
              if (actOf(e) !== 'protected') problems.push(`${c}/${k}: action=${actOf(e)}`)
              if (Number(pick(e, ['after'])) !== Number(pick(e, ['before']))) problems.push(`${c}/${k}: after≠before`)
            }
            const cSeg = segIn(r.value, 'constitution')
            if (!cSeg || !String(segText(cSeg)).includes(CH)) problems.push(`${c}/${'constitution'}: 正文被改（不得静默裁剪）`)
            // 与 A-5 追认裁决对齐（人类 2026-11-10）：C1 的**展示**文本允许被 §7.2 的 120 字上限截断，
            // 所以这里比的是"进入阶梯前的展示文本"（preLadderText），不是"库里的完整锚"——
            // 否则长锚场景下 E1-06 会与 A-5 直接对撞（那是设计层裁决，不是判据替它定）。
            const aSeg = segIn(r.value, 'anchor')
            const aPre = aSeg ? String(pick(aSeg, ['preLadderText', 'displayBefore', 'preText']) ?? '') : ''
            if (!aSeg || (aPre.length > 0 && segText(aSeg) !== aPre)) {
              problems.push(`${c}/anchor: 受保护段被 CUT-P 改动（A-5 允许的是展示截断，不是预算裁剪）`)
            }
          }
          ok('E1-06', problems.length === 0,
            `E-1「P0/P1 永不裁剪」：九个预算档（0…4000）下 constitution/anchor 必须 protected、after=before、正文仍是完整宪法原文`
            + `｜违规 ${problems.length} 处：${fmt(problems.slice(0, 6))}`)
        }

        // E1-07 预算不足 → 明确 overflow（不得静默裁剪 / 伪装成功），并有"不该触发时没触发"的对照
        {
          const ov = pick(V.overflow, ['overflow']) ?? {}
          const segsOv = arr(pick(ov, ['segments', 'keys'])).map(norm)
          const forced = traceOf(V.overflow).find((x) => traceKey(x) === 'forced_prefix')
          ok('E1-07', pick(ov, ['declared']) === true && segsOv.includes('forced_prefix')
            && forced !== undefined && Number(pick(bsOf(V.overflow), ['used'])) > budgets.overflow,
            `E-1「P0/P1 自身超过可用预算 → 返回明确的 overflow」：declared=${fmt(pick(ov, ['declared']))}，`
            + `segments=${fmt(segsOv)}，used=${fmt(pick(bsOf(V.overflow), ['used']))} > ${budgets.overflow}`
            + `（不得静默裁剪或伪装成功）`)
          ok('E1-07b', pick(V.fit, ['overflow']) === undefined,
            `E-1 对照：预算充足时不得报 overflow（实得 ${fmt(pick(V.fit, ['overflow']))}）`)
        }

        // E1-08 裁剪顺序：cutTrace 里 P5 早于 P3 早于 P2（顺序，不是集合相等）
        {
          const seq = traceOf(V.compress).filter((x) => ['dropped', 'compressed'].includes(actOf(x)))
          const pris = seq.map(tracePri)
          const nonIncreasing = pris.every((v, i) => i === 0 || pris[i - 1] >= v)
          const lastDrop = seq.map(actOf).lastIndexOf('dropped')
          const firstComp = seq.map(actOf).indexOf('compressed')
          ok('E1-08', seq.length >= 3 && nonIncreasing && (firstComp === -1 || lastDrop === -1 || firstComp > lastDrop),
            `E-1「按 CUT-P 优先级依次处理」：cutTrace 的裁剪顺序必须 P5→P3→P2 单调（不是集合相等）｜`
            + `实得 ${fmt(seq.map((x) => `${traceKey(x)}:${actOf(x)}@P${tracePri(x)}`))}`)
        }

        // E1-09 G1/G2 不因裁剪而改变，被 G1 排除的候选不得因裁剪回到正文
        {
          const exclBig = JSON.stringify(pick(V.fit, ['excluded']) ?? [])
          const exclCut = JSON.stringify(pick(V.compress, ['excluded']) ?? [])
          const refsBig = refsOf(V.fit).map(refId)
          const refsCut = refsOf(V.compress).map(refId)
          ok('E1-09', exclBig === exclCut && JSON.stringify(refsBig) === JSON.stringify(refsCut),
            `E-1 裁剪不得改变两道闸的结果与 egress 顺序：excluded 一致=${exclBig === exclCut}，`
            + `refs 顺序一致=${JSON.stringify(refsBig) === JSON.stringify(refsCut)}`)
          const cutText = resText(V.compress) ?? ''
          const badBack = refsOf(V.compress).filter((x) => refId(x) === 'e-bad')
          ok('E1-09b', badBack.length === 0 && !cutText.includes('非法候选'),
            'E-1/§10.1 被 G1 排除的候选不得因预算裁剪回到正文（裁剪不是"复活"通道）')
        }

        // E1-10 多段同时超预算：结果确定、可追踪（同输入多次逐项相等）
        {
          const again = await runE1(budgets.compress)
          const third = await runE1(budgets.compress)
          if (again.error || third.error) {
            ok('E1-10', false, `复跑抛错：${(again.error || third.error).message}`, 'impl')
          } else {
            const t1 = traceOf(V.compress)
            const t2 = traceOf(again.value)
            const t3 = traceOf(third.value)
            ok('E1-10', t1.length > 0 && JSON.stringify(t1) === JSON.stringify(t2)
              && JSON.stringify(t2) === JSON.stringify(t3)
              && JSON.stringify(bsOf(V.compress)) === JSON.stringify(bsOf(third.value))
              && resText(V.compress) === resText(third.value),
              `E-1「同一输入、同一预算、同一配置必须产生确定性结果」：cutTrace/budgetSplit/正文 三次必须逐项相等`
              + `（cutTrace ${t1.length}/${t2.length}/${t3.length} 条）`)
          }
          // E1-10b 同档内必须按**声明的段顺序**（确定性 tie-break）：超额 1 时每次只裁 overview，
          // 不得有时裁 overview、有时裁 prefs——这是"同输入同结果"在多段同优先级时的硬形态。
          const drops = []
          for (let i = 0; i < 3; i += 1) {
            const r = await runE1(budgets.p5)
            if (r.error) { drops.push(`抛错:${r.error.message}`); continue }
            drops.push(traceOf(r.value).filter((x) => actOf(x) === 'dropped').map(traceKey).join('+'))
          }
          ok('E1-10b', drops.every((d) => d === 'overview'),
            `E-1 同档（P5）竞争时按段声明顺序确定性处理：三次都只能是 overview 被裁｜实得 ${fmt(drops)}`)
        }

        // E1-11 留痕自洽：dropped 的 after=0、compressed 的 after<before、protected 的 after=before
        {
          const bad2 = []
          for (const [name, res] of Object.entries(V)) {
            for (const e of traceOf(res)) {
              const a = actOf(e); const b = Number(pick(e, ['before'])); const af = Number(pick(e, ['after']))
              if (a === 'dropped' && af !== 0) bad2.push(`${name}/${traceKey(e)}: dropped 但 after=${af}`)
              if (a === 'compressed' && !(af < b)) bad2.push(`${name}/${traceKey(e)}: compressed 但 after(${af}) ≥ before(${b})`)
              if (a === 'protected' && af !== b) bad2.push(`${name}/${traceKey(e)}: protected 但 after≠before`)
              if (!Number.isFinite(b) || !Number.isFinite(af)) bad2.push(`${name}/${traceKey(e)}: 前后长度不可读`)
            }
          }
          ok('E1-11', bad2.length === 0,
            `E-1「每次处理都要能解释结果（段/方式/前后长度/原因）」：账目必须自洽｜违规 ${bad2.length} 处：${fmt(bad2.slice(0, 6))}`)
        }
      }
    }
    dbE1.close()
  }

  // ── 11.6 A-5 追认裁决：P0/P1 保护用**双状态**表达（"预算没裁" ≠ "展示完整"）──────
  // 人类裁决：`protectedIntact` 只证明 CUT-P 没破坏受保护内容，**不能**据此声称最终展示文本完整；
  // 展示层按 §7.2 的 120 字上限截断要单独用 `protectedDisplayTruncated` 表达，两者可同时成立。
  {
    const A5_LIMIT = DOC_PROFILE_LIMITS[0]            // §7.2「稳定身份锚 ≤120 字」
    const LONG_NAME = '阿岚' + '澜'.repeat(240)       // > 120 字，且含可逐字比对的库内原文
    const mkA5 = (personName) => {
      const db = seedIdentity(freshDb(), {
        constitutionText: '宪'.repeat(300) + '：记住规矩。',
        kv: {
          'profile.stable': '称呼：阿岚；禁忌：别提旧工作。',
          'profile.dynamic': '偏'.repeat(120),
          'state.card': '状'.repeat(200),
          overview: '概'.repeat(150),
          'session.id': 'sess-1',
        },
        goalTitle: '任'.repeat(250),
      })
      db.prepare('UPDATE persons SET name = ? WHERE id = ?').run(personName, 'p1')
      for (let i = 1; i <= 3; i++) {
        insertMemory(db, { id: `a${i}`, gist: `组装顺序 记${i}${'忆'.repeat(26)}`, detail: `组装顺序 记${i}` })
      }
      return db
    }
    const actA5 = (x) => norm(pick(x, ['action', 'act', 'kind']))
    const keyA5 = (x) => norm(pick(x, ['key', 'segment', 'seg']))
    const segA5 = (res, key) => segsOf(res).find((s) => segKey(s) === key)
    const traceA5 = (res) => arr(pick(res, ['cutTrace', 'cut_trace', 'ladderTrace', 'trace']))

    const dbLong = mkA5(LONG_NAME)
    const dbShort = mkA5('阿岚')
    const rLong = await callAssemble(basePayload(dbLong, { available: 4000 }))
    const rShort = await callAssemble(basePayload(dbShort, { available: 4000 }))
    const rTight = await callAssemble(basePayload(dbLong, { available: 50 }))
    if (rLong.error || rShort.error || rTight.error) {
      ok('A5-01', false, `A-5 夹具组装抛错：${(rLong.error || rShort.error || rTight.error).message}`, 'impl')
    } else {
      const intact = pick(rLong.value, ['protectedIntact'])
      const dispTrunc = arr(pick(rLong.value, ['protectedDisplayTruncated']))
      const aSeg = segA5(rLong.value, 'anchor')
      const trInfo = aSeg ? pick(aSeg, ['truncatedInfo']) : undefined
      const displayText = aSeg ? segText(aSeg) : ''
      const fullText = trInfo ? String(pick(trInfo, ['fullText', 'full', 'original', 'originalText']) ?? '') : ''
      const aTrace = traceA5(rLong.value).find((x) => keyA5(x) === 'anchor')
      const sum = pick(rLong.value, ['cutSummary']) ?? {}

      // A5-01 双状态并存（本条裁决的核心：两个状态**可同时成立**）
      ok('A5-01', intact === true && dispTrunc.length > 0,
        `A-5 追认：长锚（${LONG_NAME.length} 字 > ${A5_LIMIT}）下必须 {protectedIntact:true} 与 `
        + `{protectedDisplayTruncated:非空} **同时**成立（实得 intact=${fmt(intact)}，displayTruncated ${dispTrunc.length} 条）`)

      // A5-02 条目形状：能解释"为什么截、截到多长、原文多长"
      {
        const e = dispTrunc.find((x) => norm(pick(x, ['key'])) === 'anchor') ?? dispTrunc[0] ?? {}
        const limit = Number(pick(e, ['limit']))
        const orig = Number(pick(e, ['originalLength', 'fullLength']))
        const shown = Number(pick(e, ['displayLength']))
        ok('A5-02', limit === A5_LIMIT && orig > A5_LIMIT && shown === A5_LIMIT
          && String(pick(e, ['reason']) ?? '').length > 0,
          `§7.2 展示上限 ${A5_LIMIT} 字：条目必须带 limit / originalLength(>limit) / displayLength / reason`
          + `（实得 ${fmt(e)}）`)
      }

      // A5-03 展示截断不属于 CUT-P：阶梯里 anchor 记 protected，after===before
      ok('A5-03', aTrace !== undefined && actA5(aTrace) === 'protected'
        && Number(pick(aTrace, ['after'])) === Number(pick(aTrace, ['before'])),
        `A-5/E-1：展示截断发生在阶梯之前，CUT-P 阶梯必须记 anchor=protected 且不缩短`
        + `（实得 action=${fmt(aTrace && actA5(aTrace))}，before/after=${fmt(aTrace && [pick(aTrace, ['before']), pick(aTrace, ['after'])])}）`)

      // A5-04 展示截断**不进**任何裁剪桶（否则"压缩/裁剪"统计会替它背锅）
      ok('A5-04', Number(pick(sum, ['compressed'])) === 0 && Number(pick(sum, ['dropped'])) === 0
        && Number(pick(sum, ['emptiedByCompression'])) === 0 && Number(pick(sum, ['protected'])) >= 2,
        'A-5 约束 4：展示截断不得被算成压缩/整段裁（cutSummary='
        + `${fmt({
          compressed: pick(sum, ['compressed']),
          dropped: pick(sum, ['dropped']),
          emptiedByCompression: pick(sum, ['emptiedByCompression']),
          protected: pick(sum, ['protected']),
        })}）`)

      // A5-05 展示 ≠ 完整；完整可取；且完整里逐字带着库内原文（约束 1/5）
      {
        const dbName = dbLong.prepare('SELECT name FROM persons WHERE id = ?').get('p1').name
        ok('A5-05', displayText.length === A5_LIMIT && fullText.length > displayText.length
          && String(fullText).startsWith(displayText)
          && String(fullText).includes(dbName),
          `A-5 约束 1/5「展示 ≠ 完整、完整可取」：展示必须是 fullText 的前 ${A5_LIMIT} 字，`
          + `fullText 必须逐字包含库内原文（展示 ${displayText.length} 字 / 完整 ${fullText.length} 字 / 库内 ${String(dbName).length} 字）`)
      }

      // A5-06 短锚反向控制（防"恒为 true / 恒非空"）
      {
        const intact2 = pick(rShort.value, ['protectedIntact'])
        const disp2 = arr(pick(rShort.value, ['protectedDisplayTruncated']))
        ok('A5-06', intact2 === true && disp2.length === 0,
          `A-5 对照：短锚（≤${A5_LIMIT} 字）必须 intact=true 且**零**展示截断（实得 intact=${fmt(intact2)}，${disp2.length} 条）`)
      }

      // A5-07 E-1 不得被 A-5 绕过：装不下受保护内容时仍必须 overflow，且受保护段未被 CUT-P 缩短
      {
        const st = pick(rTight.value, ['budgetStatus', 'status'])
        const ov = pick(rTight.value, ['overflow']) ?? {}
        const segsOv = arr(pick(ov, ['segments', 'keys'])).map(norm)
        const aT = segA5(rTight.value, 'anchor')
        const cT = segA5(rTight.value, 'constitution')
        const preA = aT ? String(pick(aT, ['preLadderText']) ?? '') : ''
        ok('A5-07', st === 'overflow' && segsOv.includes('forced_prefix')
          && aT !== undefined && segText(aT) === preA
          && cT !== undefined && String(segText(cT)).includes('宪'.repeat(300)),
          'E-1 不被 A-5 绕过：预算 50 装不下受保护内容 ⇒ budgetStatus=\'overflow\' + forced_prefix，'
          + `且受保护段**未被 CUT-P 缩短**（status=${fmt(st)}，segments=${fmt(segsOv)}，`
          + `anchor 展示/入场 = ${aT ? segText(aT).length : '?'}/${preA.length}）`)
        ok('A5-07b', pick(rLong.value, ['budgetStatus', 'status']) === 'within',
          `E-1 对照：预算充足时 budgetStatus 必须是 'within'（实得 ${fmt(pick(rLong.value, ['budgetStatus']))}）`)
      }
    }
    dbLong.close()
    dbShort.close()
  }
}
// ═══════════════════════════ 12. 裁剪纯函数 + 与管线成对（纪律 6）═══════════════════════════
sec('CUT-纯函数')

const cutItem = (o) => ({
  id: o.id, text: o.text ?? chars(o.chars ?? 100),
  level: o.level, cut: o.level, cutPriority: Number(String(o.level).replace('CUT-P', '')),
  relevance: o.rel ?? 0.5, score: o.rel ?? 0.5, strength: o.str ?? 1, at: iso(o.at ?? T0),
})
/** 归一 applyCuts 返回：{kept[], cut[], warnings[]} */
function runCuts(items, budget) {
  const f = V_('applyCuts')
  if (!isFn(f)) return { error: new Error('applyCuts 未导出') }
  let out
  try { out = f(items, budget) } catch (e) { return { error: e } }
  if (Array.isArray(out)) {
    const kept = out.filter((x) => pick(x, ['injected', 'kept', 'keptItem', 'include']) !== false)
    return { kept, cut: out.filter((x) => !kept.includes(x)), warnings: [], raw: out }
  }
  if (isObj(out)) {
    const kept = arr(pick(out, ['kept', 'keptItems', 'injected', 'retained']))
    const cut = arr(pick(out, ['cut', 'cutItems', 'dropped', 'removed']))
    const warnings = arr(pick(out, ['warnings', 'alerts', 'overflow', 'violations', 'signals']))
    return { kept, cut, warnings, raw: out }
  }
  return { error: new Error(`applyCuts 返回不可识别：${typeof out}`) }
}
const keptLevels = (kept) => kept.map((x) => norm(pick(x, ['level', 'cut', 'cutPriority', 'priority'])))
const keptIds = (kept) => kept.map((x) => norm(pick(x, ['id', 'refId', 'key']))).sort()

if (!requireSym('applyCuts', 'C-20', '裁剪纯函数（applyCuts 等）')) {
  // skip
} else {
  // 基线夹具：六级各一条，总占用 550
  const BASE = [
    cutItem({ id: 'p0', level: 'CUT-P0', chars: 100, rel: 0.1 }),
    cutItem({ id: 'p1', level: 'CUT-P1', chars: 50, rel: 0.1 }),
    cutItem({ id: 'p2', level: 'CUT-P2', chars: 100, rel: 0.1 }),
    cutItem({ id: 'p3', level: 'CUT-P3', chars: 100, rel: 0.5 }),
    cutItem({ id: 'p4', level: 'CUT-P4', chars: 100, rel: 0.1 }),
    cutItem({ id: 'p5', level: 'CUT-P5', chars: 100, rel: 0.9 }),
  ]
  const snapshotBefore = JSON.stringify(BASE)
  const b350 = runCuts(BASE, 360)
  const b460 = runCuts(BASE, 460)
  const bAll = runCuts(BASE, 10000)

  ok('C-21', !b350.error && !b460.error && !bAll.error,
    `§7.3 裁剪纯函数必须可调用：${(b350.error || b460.error || bAll.error || {}).message || ''}`, 'impl')
  if (!b350.error && !b460.error) {
    ok('C-22', JSON.stringify(BASE) === snapshotBefore,
      '§7.3 裁剪纯函数不得改输入（纯函数；改输入会把"本轮裁剪"变成"永久裁剪"）')
    ok('C-23', keptIds(bAll.kept).length === BASE.length,
      `§7.3 预算充足时六级全部保留（实得保留 ${keptIds(bAll.kept).length} / ${BASE.length}）`)
    eq('C-24', keptIds(b350.kept).sort(), ['p0', 'p1', 'p2', 'p3'],
      '§7.3 预算 360（够前四级 350）：保留 P0–P3，裁掉 P4/P5')
    eq('C-25', keptIds(b460.kept).sort(), ['p0', 'p1', 'p2', 'p3', 'p4'],
      '§7.3 预算 460（再宽 100）：P4 必须比 P5 先回来（顺序：CUT-P4 在 CUT-P5 之前被裁）')
    ok('C-26', !keptIds(b460.kept).includes('p5') && keptIds(b350.kept).every((id) => keptIds(b460.kept).includes(id)),
      '§7.3 单调性：预算变大只能"多留"，不得把原先保留的项裁掉')
    // 抗"按分数裁"：p5 相关性 0.9 远高于 p4 的 0.1，仍必须是 p4 先回来
    ok('C-27', BASE.find((x) => x.id === 'p5').score > BASE.find((x) => x.id === 'p4').score
      && keptIds(b460.kept).includes('p4') && !keptIds(b460.kept).includes('p5'),
      '§7.3 裁剪按 CUT 优先级而非分数：p5 分数更高也必须在 p4 之后被裁（否则"优先级"名存实亡）')

    // P0/P1 永不裁（多预算扫描 + 违规者清单，纪律 11）
    const violations = []
    for (const budget of [0, 10, 50, 100, 150, 200, 260, 360, 460, 550, 10000]) {
      const r = runCuts(BASE, budget)
      if (r.error) { violations.push(`budget=${budget} 调用失败`); continue }
      const kept = keptIds(r.kept)
      for (const id of ['p0', 'p1']) if (!kept.includes(id)) violations.push(`budget=${budget} 裁掉 ${id}`)
    }
    ok('C-28', violations.length === 0,
      `§7.3 CUT-P0/P1「永不裁剪」：任何预算下都不得消失（违规 ${violations.length} 处：${fmt(violations.slice(0, 8))}）`)

    // P2「优先保留，必要时压缩」：预算只够 P0+P1 时也不得整段丢弃
    const tight = runCuts(BASE, 200)
    if (!tight.error) {
      const p2 = tight.kept.find((x) => norm(pick(x, ['id', 'refId', 'key'])) === 'p2')
      ok('C-29', p2 !== undefined,
        `§7.3 CUT-P2「优先保留，必要时压缩」：预算 200（P0+P1=150）时 P2 必须保留（可压缩），不得整段丢弃`)
      if (p2) {
        const t = String(pick(p2, ['text', 'content']) ?? '')
        ok('C-30', t.length > 0 && t.length <= 50,
          `§7.3 CUT-P2「必要时压缩」：保留就得压到剩余额度内（实得 ${t.length} 字，剩余 50）`)
      }
    }

    // 禁止静默裁剪：P0 自身超预算时必须显式告警（§7.3 规范）
    const over = runCuts([cutItem({ id: 'big0', level: 'CUT-P0', chars: 800 })], 100)
    if (!over.error) {
      const keptText = String(pick(over.kept[0] || {}, ['text', 'content']) ?? '')
      ok('C-31', over.kept.length === 1 && keptText.length === 800,
        `§7.3「安全规则与稳定身份锚属于强制保留内容……不得通过静默裁剪满足预算」：P0 超预算时不得截断`
        + `（实得保留 ${over.kept.length} 条，长度 ${keptText.length}/800）`)
      const warnText = JSON.stringify(over.warnings) + JSON.stringify(over.raw)
      ok('C-32', over.warnings.length > 0 || /BUDGET|预算|溢出|overflow/i.test(warnText),
        `§7.3 超预算必须"触发压缩、去重、治理或配置告警"，不得静默（未发现任何告警：${fmt(over.raw && Object.keys(over.raw))}）`, 'contract')
    }

    // P3 内部：按相关性/强度裁（支配关系，不猜公式）
    {
      const items = [
        cutItem({ id: 'k0', level: 'CUT-P0', chars: 10 }),
        cutItem({ id: 'hi', level: 'CUT-P3', chars: 100, rel: 0.9, str: 1 }),
        cutItem({ id: 'lo', level: 'CUT-P3', chars: 100, rel: 0.1, str: 0.2 }),
      ]
      const r = runCuts(items, 110)
      ok('C-33', !r.error && keptIds(r.kept).includes('hi') && !keptIds(r.kept).includes('lo'),
        `§7.3 CUT-P3「按相关性、强度与预算裁剪」：相关性与强度双高的必须留下（实得 ${fmt(keptIds(r.kept))}）`)
      const swapped = [items[0],
        cutItem({ id: 'hi', level: 'CUT-P3', chars: 100, rel: 0.1, str: 0.2 }),
        cutItem({ id: 'lo', level: 'CUT-P3', chars: 100, rel: 0.9, str: 1 })]
      const r2 = runCuts(swapped, 110)
      ok('C-34', !r2.error && keptIds(r2.kept).includes('lo') && !keptIds(r2.kept).includes('hi'),
        `§7.3 对照：把支配关系反过来（lo 双高），保留的必须换成 lo（实得 ${fmt(keptIds(r2.kept))}）`)
    }

    // P5「优先压缩或裁剪」：只剩 P5 放不下时，宁可裁（不占位）
    {
      const items = [
        cutItem({ id: 'a0', level: 'CUT-P0', chars: 100 }),
        cutItem({ id: 'a5', level: 'CUT-P5', chars: 100 }),
      ]
      const r = runCuts(items, 100)
      ok('C-35', !r.error && keptIds(r.kept).includes('a0') && !keptIds(r.kept).includes('a5'),
        `§7.3 CUT-P5「优先压缩或裁剪」：放不下时裁掉而不是挤掉 P0（实得 ${fmt(keptIds(r.kept))}）`)
    }
  }

  // 12.2 纯函数 ⇄ 管线（纪律 6）：同一批条目、同一预算，保留集必须一致
  if (A0.normal) {
    const { res } = A0.normal
    const refs = refsOf(res)
    const segs = segsOf(res)
    const memSeg = segs.find((s) => segLabel(s).includes('记忆'))
    const used = memSeg ? segUsed(memSeg) : NaN
    const charsOfRef = (x) => Number(pick(x, ['chars', 'length', 'size']))
      || String(pick(x, ['text', 'content']) ?? '').length
    const items = refs.map((x) => cutItem({
      id: refId(x), level: 'CUT-P3', chars: charsOfRef(x),
      rel: Number(pick(x, ['score', 'relevance', 'rel'])) || 0.5,
      str: Number(pick(x, ['strength', 'memory_strength'])) || 1,
    }))
    const injRefs = refs.filter((x) => refInjected(x) === true)
    const sumInj = injRefs.reduce((a, x) => a + charsOfRef(x), 0)
    // 用"注入项自身占用之和"做预算：这是纯函数该被喂的额度（段占用可能还含分隔符，不能混为一谈）
    const r = runCuts(items, sumInj)
    if (!r.error && Number.isFinite(sumInj)) {
      eq('C-36', keptIds(r.kept).sort(), injRefs.map(refId).sort(),
        '纪律 6 成对：把管线实际注入项的占用之和喂给裁剪纯函数，保留集必须与注入集完全相同')
      ok('C-36b', !Number.isFinite(used) || used >= sumInj,
        `§7.3 段占用不得小于内容本身（记忆段占用 ${fmt(used)} vs 注入项字符和 ${fmt(sumInj)}）`)
    } else {
      ok('C-36', false, `纯函数与管线无法成对比较：${r.error ? r.error.message : '注入项占用不可读'}`, 'impl')
      ok('C-36b', false, '同上', 'impl')
    }
    // 支配关系在管线里同样成立（注入项不劣于未注入项）
    const inj = refs.filter((x) => refInjected(x) === true)
    const notInj = refs.filter((x) => refInjected(x) === false)
    const val = (x) => [
      Number(pick(x, ['score', 'relevance', 'rel'])) || 0,
      Number(pick(x, ['strength', 'memory_strength'])) || 0,
    ]
    const inverted = notInj.filter((b) => inj.some((a) => {
      const [as, ast] = val(a); const [bs, bst] = val(b)
      return bs > as && bst > ast
    }))
    ok('C-37', inverted.length === 0,
      `§7.3 管线的裁剪结果不得违背支配关系：被留下的项不得在"相关性+强度"两项上都劣于被裁项`
      + `（违规：${fmt(inverted.map(refId))}）`)
    // 同上：A0.normal 的库留给后续小节复用，不在这里关闭
  }
}

// ═══════════════════════════ 13. 不注入 ≠ 删除正文（裁剪只影响本轮）═══════════════════════════
sec('裁剪不改库')

if (!A0.normal) {
  ok('N-00', false, '组装入口不可用："裁剪只影响本轮"整块不可达', 'impl')
  skipBlock(CUR, '组装入口缺失')
} else {
  const { res, db, ids } = A0.normal
  // ── N-01（P1 重写）："未注入" ≠ "被 CUT-P 裁掉" ────────────────────────────
  // 原版只要求"存在未注入项"，但那可能是 topK 上限、召回没选中、或 G1/G2 排除，
  // 都不能证明是**预算裁剪**。三层证据必须在"记忆段真的超配额"的夹具上取：
  //   ① 召回候选（refs）② 该段确有预算裁剪记录 ③ 注入集里没有它、正文里也没有它。
  {
    const dbCut = seedIdentity(freshDb())
    for (let i = 1; i <= 5; i++) {
      insertMemory(dbCut, {
        id: `nc${i}`, gist: `组装顺序 NNC${i}QT ${'忆'.repeat(96)}`, detail: `组装顺序 NNC${i}QT 细节`,
        importance: 0.5, strength: 1, occurredAt: T0 + i * DAY,
      })
    }
    const rCut = await callAssemble(basePayload(dbCut))
    dbCut.close()
    if (rCut.error) {
      ok('N-01', false, `N-01 专用夹具组装抛错：${rCut.error.message}`, 'impl')
    } else {
      const rc = rCut.value
      const refsC = refsOf(rc)
      const notInjC = refsC.filter((x) => refInjected(x) === false).map(refId).filter(Boolean)
      const memSegC = segsOf(rc).find((s) => segLabel(s).includes('记忆'))
      const cutsC = arr(pick(rc, ['cuts', 'cutSegments', 'segmentCuts']))
      const traceC = arr(pick(rc, ['cutTrace', 'cut_trace', 'ladderTrace']))
      const keyOf = (c) => norm(pick(c, ['key', 'segment', 'seg']))
      const memCutC = cutsC.find((c) => keyOf(c) === 'memory')
      const memTraceC = traceC.find((c) => keyOf(c) === 'memory')
      const memTrimmed = pick(memSegC ?? {}, ['quotaTrimmed']) === true
        || /QUOTA|CUT-P/i.test(String(pick(memSegC ?? {}, ['cutStage']) ?? ''))
        || memCutC !== undefined
        || (memTraceC !== undefined
          && ['compressed', 'dropped', 'dropped_by_compression'].includes(norm(pick(memTraceC, ['action']))))
      ok('N-01', notInjC.length > 0 && memTrimmed,
        `§7.3/§7.4 三层证据：候选里确有不注入项（${notInjC.length} 条）**且** 记忆段确有**预算裁剪记录**`
        + `（cuts=${cutsC.length} 条，cutTrace memory=${fmt(memTraceC ? pick(memTraceC, ['action']) : '(无)')}，`
        + `quotaTrimmed=${fmt(pick(memSegC ?? {}, ['quotaTrimmed']))}）`
        + '——注意：本夹具的 gist 总量 > 记忆配额，所以"未注入"只能由预算解释')

      // ② 的量化版：记忆段放不下全部候选文本 ⇒ 有内容因预算没进去
      const memTextC = memSegC ? segText(memSegC) : ''
      const candTextC = refsC.map(refContent).filter(Boolean)
      const candCharsC = candTextC.reduce((a, t) => a + t.length, 0)
      const missingC = candTextC.filter((t) => !memTextC.includes(t))
      ok('N-01b', candCharsC > 0 && missingC.length > 0,
        `§7.3 被裁条目必须**不在**记忆段文本里（候选 ${candTextC.length} 条 / ${candCharsC} 字，`
        + `记忆段 ${memTextC.length} 字，不在段里的 ${missingC.length} 条）`)

      // ③ 对照：未注入者不得出现在正文
      const txtC = resText(rc) ?? ''
      const leakedC = notInjC.filter((id) => {
        const t = refContent(refsC.find((x) => refId(x) === id) ?? {})
        return t.length > 0 && txtC.includes(t)
      })
      ok('N-01c', leakedC.length === 0,
        `§7.3「不注入」的直接证据：未注入项的内容不得出现在正文（泄漏：${fmt(leakedC)}）`)
    }
  }
  // 不变性必须在**一次真实的写入型组装**两侧取样（旧写法两次取样之间什么都没发生 → 恒真）。
  const fpOf = (d) => {
    const count = (t) => { try { return Number(d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n) } catch { return -1 } }
    return {
      rows: d.prepare('SELECT * FROM memories ORDER BY id').all().map((r) => JSON.stringify(r)).sort(),
      other: ['memory_sources', 'memory_relations', 'access_log', 'persons', 'state_kv', 'goals', 'outbox', 'audit_logs']
        .map((t) => `${t}:${count(t)}`).join(','),
      snapshots: count('context_snapshots'),
      items: count('context_snapshot_items'),
    }
  }
  const before = ids.map((id) => JSON.stringify(memRow(db, id)))
  const fpBefore = fpOf(db)
  // 立刻做一次写入型组装，让 N-02/N-06 的"前后"真的跨过一次写入
  const r2 = await callAssemble(basePayload(db))
  const refs = refsOf(res)
  const notInj = refs.filter((x) => refInjected(x) === false).map(refId).filter(Boolean)
  const after = ids.map((id) => JSON.stringify(memRow(db, id)))
  const fpAfter = fpOf(db)
  eq('N-02', after, before,
    '§7.3 裁剪只影响本轮上下文：跨**一次真实组装**后，本次夹具涉及的记忆行（全列）必须逐字节不变'
    + '（范围仅限这些行；全库不变性由 N-06 覆盖）')
  ok('N-03', notInj.every((id) => memRow(db, id) && memRow(db, id).status === 'active'),
    `§7.3「不注入 ≠ 删除正文」：本次未注入的条目必须仍是 active（违规：${fmt(notInj.filter((id) => !memRow(db, id) || memRow(db, id).status !== 'active'))}）`)
  ok('N-04', notInj.every((id) => {
    const row = memRow(db, id)
    return row && typeof row.detail === 'string' && row.detail.includes(`ZZT${String(id).replace(/^m/, '')}QT`)
  }), '§7.3 未注入条目的正文（detail）必须原样保留，"不注入"只是这轮不带出去')

  // 对照：同一库再组装一次（r2 已在上面执行，用于 N-02/N-06 的前后采样）
  if (r2.error) {
    ok('N-05', false, `重复组装抛错：${r2.error.message}`, 'impl')
  } else {
    eq('N-05', refsOf(r2.value).map((x) => `${refId(x)}:${refInjected(x)}`).sort(),
      refs.map((x) => `${refId(x)}:${refInjected(x)}`).sort(),
      '§7.3/§7.4 第二次组装必须与第一次给出同样的注入/不注入划分（裁剪不落地成状态）')
    // N-06（P2）：全表行哈希集 + 其他表计数（改内容但不改行数也必须红）
    eq('N-06', fpAfter.rows, fpBefore.rows,
      '§7.3 组装不得改动任何记忆行（**全表**逐行 JSON 哈希集，按 id 排序后比较；改内容不改行数也会红）')
    eq('N-06b', fpAfter.other, fpBefore.other,
      '§7.3 组装只允许写快照两表：其余表（memory_sources/relations/access_log/persons/state_kv/goals/outbox/audit_logs）计数不得变')
    ok('N-06c', fpAfter.snapshots === fpBefore.snapshots + 1
      && fpAfter.items === fpBefore.items + DOC_LAYER_IDS.length,
      `§7.4 唯一允许的写入是"一条快照 + ${DOC_LAYER_IDS.length} 条层明细"`
      + `（实得 +${fpAfter.snapshots - fpBefore.snapshots} / +${fpAfter.items - fpBefore.items}）`)
  }
}

// ═══════════════════════════ 14. 幂等与确定性（同输入两次 / 顺序无关）═══════════════════════════
sec('幂等与确定性')

if (!A0.normal) {
  ok('Z-00', false, '组装入口不可用：幂等与确定性整块不可达', 'impl')
  skipBlock(CUR, '组装入口缺失')
} else {
  const { res, db, ids } = A0.normal
  const shapeOf = (r) => ({
    text: resText(r) ?? '',
    refs: refsOf(r).map((x) => `${refId(x)}:${refInjected(x)}`),
    segs: segsOf(r).map((s) => [norm(pick(s, ['key', 'name', 'segment', 'slot', 'docName'])), segText(s), segUsed(s)]),
    tokens: Number(pick(r, ['tokensUsed', 'tokens_used', 'used', 'tokens'])),
  })

  const r2 = await callAssemble(basePayload(db))
  if (r2.error) {
    ok('Z-01', false, `第二次组装抛错：${r2.error.message}`, 'impl')
  } else {
    eq('Z-01', shapeOf(r2.value), shapeOf(res),
      '§7.4 同一输入两次组装必须给出相同结果（正文/注入集/段落/占用；快照 id 与时间戳除外）')
    eq('Z-02', resText(r2.value), resText(res), '§7.4 正文逐字节相同（确定性）')

    const rows = db.prepare('SELECT * FROM context_snapshots ORDER BY rowid').all()
    // ── Z-03（P1 重写）：按返回的 `snapshotId` 精确定位，不靠"最后两行"猜；字段取两行**并集** ──
    {
      const snapById = (r) => {
        const sid = pick(r, ['snapshotId', 'snapshot_id'])
        if (typeof sid !== 'string' || !sid) return null
        try { return db.prepare('SELECT * FROM context_snapshots WHERE snapshot_id = ?').get(sid) ?? null } catch { return null }
      }
      const s1 = snapById(res)
      const s2 = snapById(r2.value)
      if (!s1 || !s2) {
        ok('Z-03', false,
          `§7.4 两次快照必须能按返回的 snapshotId 定位（s1=${fmt(s1 ? 'ok' : '缺')}，s2=${fmt(s2 ? 'ok' : '缺')}；`
          + `库内共 ${rows.length} 行）——不得靠"最后两行"猜，那会错配到别的快照`, 'impl')
      } else {
        const union = [...new Set([...Object.keys(s1), ...Object.keys(s2)])]
        const diff = union.filter((k) => JSON.stringify(s1[k]) !== JSON.stringify(s2[k]))
        const allowed = ['snapshot_id', 'created_at']
        const missingIn = union.filter((k) => !(k in s1) || !(k in s2))
        ok('Z-03', union.length > 0 && missingIn.length === 0 && diff.every((k) => allowed.includes(k)),
          `§7.4 同一输入的两次快照：字段集合取**并集**后必须一致（缺字段：${fmt(missingIn)}），`
          + `且差异只能落在 ${fmt(allowed)}（实得差异 ${fmt(diff)}）`)
      }
    }
    // 无关快照不得干扰定位（Z-03 的对照：先插一条别的快照，再按 id 定位仍正确）
    {
      try {
        db.prepare(`INSERT INTO context_snapshots (snapshot_id,session_id,model,created_at,text,prefix_hash,tail_hash,persona_ver,constitution_ver,profile_ver,policy_applied,body_hash,tokens_used,token_budget,total_budget)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run('foreign_snap', 'other', 'other-model', iso(T0), '无关正文', 'x', 'x', 0, 0, 0, 'none', 'x', 0, 0, 0)
        const sid = pick(res, ['snapshotId', 'snapshot_id'])
        const found = (() => { try { return db.prepare('SELECT * FROM context_snapshots WHERE snapshot_id = ?').get(sid) } catch { return null } })()
        ok('Z-03b', found !== null && found.snapshot_id === sid && found.text === resText(res),
          '§7.4 混入无关快照后，按 snapshotId 仍必须定位到本次那条（"最后两行"式定位会错配）')
      } catch (e) {
        ok('Z-03b', false, `无法插入对照快照：${e.message}`, 'impl')
      }
    }
  }

  // 遍历顺序偶然性：同一份 fixtures 构造一次，两个库只用**插入顺序**区分
  // ── Z-04/Z-05（P0 重写）───────────────────────────────────────────────
  // 原版正序/逆序库各自现场重建 fixtures，gist/importance/occurredAt 可能不同 →
  // "只改插入顺序"不成立，测出来的是"两个不同夹具是否同结果"。现在：同一数组、先自证两库逐字段等价。
  {
    // 关键：所有条目的**排序键必须完全相同**（同 occurredAt / 同 importance / 同 strength），
    // 只剩 id 可以打破平手——否则"插入顺序"根本没机会泄漏出来，测的是"时间排序"而不是"顺序无关"。
    const fixtures = ids.map((id, i) => ({
      id, gist: `组装顺序 ZZT${i + 1}QT 要点`, detail: `组装顺序 ZZT${i + 1}QT ${chars(90, '〇')}`,
      importance: 0.5, occurredAt: T0, strength: 1,
    }))
    const dbFwd = seedIdentity(freshDb())
    const dbRev = seedIdentity(freshDb())
    for (const f of fixtures) insertMemory(dbFwd, f)
    for (const f of [...fixtures].reverse()) insertMemory(dbRev, f)

    // 自证（先于结论）：两库除插入顺序外逐字段等价
    const rowsF = dbFwd.prepare('SELECT * FROM memories ORDER BY id').all()
    const rowsR = dbRev.prepare('SELECT * FROM memories ORDER BY id').all()
    eq('Z-04a', JSON.stringify(rowsR), JSON.stringify(rowsF),
      '夹具自证：正序/逆序两库除插入顺序外必须逐字段等价（同 id、同内容、同重要性、同时间）')
    eq('Z-04b', dbRev.prepare('SELECT COUNT(*) AS n FROM memories').get().n, fixtures.length,
      '夹具自证：两个库都必须真的插入全部条目（少一条则顺序无关性无从比较）')

    const rFwd = await callAssemble(basePayload(dbFwd))
    const rRev = await callAssemble(basePayload(dbRev))
    dbFwd.close()
    dbRev.close()
    if (rFwd.error || rRev.error) {
      ok('Z-04', false, `顺序无关夹具组装抛错：${(rFwd.error || rRev.error).message}`, 'impl')
      ok('Z-05', false, '同上', 'impl')
    } else {
      eq('Z-04', resText(rRev.value), resText(rFwd.value),
        '§7.4「不得依赖遍历顺序偶然性」：仅插入顺序不同，正文必须一字不差')
      eq('Z-05', refsOf(rRev.value).map((x) => `${refId(x)}:${refInjected(x)}`).sort(),
        refsOf(rFwd.value).map((x) => `${refId(x)}:${refInjected(x)}`).sort(),
        '§7.4 插入顺序不影响候选集与注入划分（同上）')
      eq('Z-05b', segsOf(rRev.value).map((s) => [segKey(s), segText(s), segTokens(s)]),
        segsOf(rFwd.value).map((s) => [segKey(s), segText(s), segTokens(s)]),
        '§7.4 插入顺序不影响**段结果**（逐段逐字段相等，不只是正文拼起来相等）')
    }
  }

  // 稳定前缀字节级不变 + 尾部随 query 重算——**必须同一个库换 query**，
  // 否则比较的是"两个库"而不是"两个 query"（Z-08b 的旧写法正是踩在这里）。
  {
    const db3 = seedIdentity(freshDb())
    for (const [i, id] of ids.entries()) {
      insertMemory(db3, {
        id, gist: i % 2 ? '另一话题 ZZT' + (i + 1) + 'QT' : `组装顺序 ZZT${i + 1}QT 要点`,
        detail: `正文 ${chars(80, '〇')}`, importance: 0.5, strength: 1, occurredAt: T0 + (i + 1) * DAY,
      })
    }
    const rA = await callAssemble(basePayload(db3, { query: '组装顺序' }))
    const rB = await callAssemble(basePayload(db3, { query: '另一话题' }))
    db3.close()
    const prefixText = (r) => segsOf(r)
      .filter((s) => /宪法|身份锚/.test(segLabel(s)))
      .map(segText).join('')
    const prefixHashOf = (r) => String(pick(r, ['prefixHash', 'prefix_hash']) ?? '')
    if (rA.error || rB.error) {
      ok('Z-06', false, `换 query 组装抛错：${(rA.error || rB.error).message}`, 'impl')
    } else {
      ok('Z-06', prefixText(rA.value).length > 0 && prefixText(rB.value).length > 0,
        '§7.3 稳定前缀段必须存在（宪法/身份锚）')
      eq('Z-07', prefixText(rB.value), prefixText(rA.value),
        '§7.3「仅稳定前缀字节级不变（换 KV cache 命中）；动态尾部每轮重算」：同一库换 query，前缀必须逐字节相同')

      // ── Z-08（P1 重写）─────────────────────────────────────────────────
      // 原版断言"正文必变"，过强：不同 query 可能命中同一批记忆，正文相同是合法的。
      // 改为四件事：① 前缀哈希与 query 无关 ② query 确实进入召回（**顺序敏感**的候选签名变化）
      //            ③ 播录相同 ⇒ 正文必须相同（防"尾部随机"）④ 尾部确实独立算过。
      // 注意：本实现的 `score` 是名次派生（egress.length − i），所以签名必须带**顺序**；
      // 只比 `id@score` 的集合会在不同 query 下完全相同，等于什么都没测。
      const refSig = (r) => refsOf(r).map((x) => `${refId(x)}@${fmt(pick(x, ['score', 'relevance', 'rel']))}`).join('|')
      ok('Z-08a', prefixHashOf(rB.value).length > 0 && prefixHashOf(rB.value) === prefixHashOf(rA.value)
        && prefixText(rB.value) === prefixText(rA.value),
        `§7.3 稳定前缀哈希必须与 query 无关（${fmt(prefixHashOf(rA.value))} vs ${fmt(prefixHashOf(rB.value))}）`)
      const sigA = refSig(rA.value)
      const sigB = refSig(rB.value)
      ok('Z-08b', sigA !== sigB,
        '§7.4 第 4/7 步：query 必须真的进入召回（同一库换 query 后候选**顺序/组成**必须变）；'
        + `若一字不差说明 query 根本没被用上（签名 ${sigA === sigB ? '相同' : '不同'}）`)
      ok('Z-08c', sigA !== sigB || resText(rB.value) === resText(rA.value),
        `§7.3 尾部按输入决定是否变化：召回播录完全相同（${fmt(sigA === sigB)}）时正文必须相同；`
        + '播录不同时正文允许不同（不同 query 命中同一批记忆 → 正文相同合法，本条不误红）')
      {
        const tailSegs = segsOf(rB.value).filter((s) => !/宪法|身份锚/.test(segLabel(s)))
        const tailHash = String(pick(rB.value, ['tailHash', 'tail_hash']) ?? '')
        ok('Z-08d', tailSegs.length > 0 && tailSegs.some((s) => segText(s).length > 0)
          && tailHash.length > 0 && tailHash !== prefixHashOf(rB.value),
          `§7.3 动态尾部必须真的参与计算：尾部段 ${tailSegs.length} 段、tailHash 非空且与 prefixHash 不同`
          + `（tailHash=${fmt(tailHash)}）`)
      }
      // ── Z-08e（P-7）：通道贡献必须可验证，不能只查"通道名/注册/函数被调用" ──────────
      // 夹具：三条记忆分别与不同 query 词面相交。换 query 后**命中的候选集合**本身变了，
      // 因此 fused 与顺序必须**一起**变——"只多一个字段"或"顺序变了但命中没变"都不算贡献。
      {
        const db4 = seedIdentity(freshDb())
        const mk4 = (id, gist, day) => insertMemory(db4, {
          id, gist, detail: gist, importance: 0.5, strength: 1, occurredAt: T0 + day * DAY,
        })
        mk4('a', '知世 樱花', 1)
        mk4('b', '数据库 备份', 2)
        mk4('c', '天气 晴', 3)
        const rX = await callAssemble(basePayload(db4, { query: '知世 樱花' }))
        const rY = await callAssemble(basePayload(db4, { query: '数据库 备份' }))
        db4.close()
        if (rX.error || rY.error) {
          ok('Z-08e', false, `通道贡献夹具抛错：${(rX.error || rY.error).message}`, 'impl')
          ok('Z-08e2', false, '同上', 'impl')
        } else {
          const byId = (r) => new Map(refsOf(r).map((x) => [refId(x), x]))
          const MA = byId(rX.value); const MB = byId(rY.value)
          const fusedOf = (m, id) => Number(pick(m.get(id) ?? {}, ['fused', 'fusedScore', 'relevance']))
          const chansOf = (m, id) => arr(pick(m.get(id) ?? {}, ['channels', 'matchedChannels'])).map(norm)
          const orderA = refsOf(rX.value).map(refId)
          const orderB = refsOf(rY.value).map(refId)
          const switchers = [...MA.keys()].filter((id) => JSON.stringify(chansOf(MA, id)) !== JSON.stringify(chansOf(MB, id)))
          const fusedChanged = [...MA.keys()].filter((id) => fusedOf(MA, id) !== fusedOf(MB, id))
          const orderChanged = JSON.stringify(orderA) !== JSON.stringify(orderB)
          ok('Z-08e', switchers.length > 0 && fusedChanged.length > 0 && orderChanged,
            'P-7「启用通道必须有可验证贡献」：换 query 后**命中集合 / fused / 顺序**三者必须一起变'
            + `（命中变化 ${fmt(switchers)}｜fused 变化 ${fmt(fusedChanged)}｜顺序 ${fmt(orderA)} → ${fmt(orderB)}）`)
          ok('Z-08e2', chansOf(MA, 'a').length > 0 && chansOf(MB, 'a').length === 0,
            `P-7 贡献必须来自"命中"而不是排序噪声：'a' 在 query「知世 樱花」下应有通道命中、`
            + `在「数据库 备份」下应无命中（实得 ${fmt(chansOf(MA, 'a'))} / ${fmt(chansOf(MB, 'a'))}）`)
        }
      }
      // ── Z-08f（P-7）：无通道命中时的回落必须可解释（不得伪造排序变化）────────────
      // 夹具刻意让 **id 字典序与"近的优先"相反**：
      //   近的优先（§7.3）= m-new(day3) → a-mid(day2) → z-old(day1)
      //   按 id 降序      = z-old → m-new → a-mid
      // 这样"走错分支（恒当有命中→按 id 排）"与"正确回落"必然产出**不同**顺序。
      // （旧夹具用 p/q/r，id 降序恰好与近的优先一致 ⇒ 变异 `anyChannelHit || true` 打不红。）
      {
        const db5 = seedIdentity(freshDb())
        const mk5 = (id, day) => insertMemory(db5, {
          id, gist: `${id} 无关词`, detail: '正文', importance: 0.5, strength: 1,
          occurredAt: T0 + day * DAY,
        })
        mk5('z-old', 1)
        mk5('a-mid', 2)
        mk5('m-new', 3)
        const rE1 = await callAssemble(basePayload(db5, { query: '' }))
        const rE2 = await callAssemble(basePayload(db5, { query: '' }))
        db5.close()
        if (rE1.error || rE2.error) {
          ok('Z-08f', false, `空 query 夹具抛错：${(rE1.error || rE2.error).message}`, 'impl')
        } else {
          const refsE = refsOf(rE1.value)
          const chansAll = refsE.flatMap((x) => arr(pick(x, ['channels', 'matchedChannels'])))
          const fusedAll = refsE.map((x) => Number(pick(x, ['fused', 'fusedScore']) ?? 0))
          const orderE = refsE.map(refId)
          const expectedFallback = ['m-new', 'a-mid', 'z-old']   // §7.3「记忆包：近的优先」
          ok('Z-08f', JSON.stringify(orderE) === JSON.stringify(expectedFallback),
            `P-7 无通道命中的回落必须等于 §7.3「近的优先」${fmt(expectedFallback)}（实得 ${fmt(orderE)}）；`
            + '注意 id 降序是 z-old→m-new→a-mid，与近的优先**相反**，走错分支必红')
          ok('Z-08f2', chansAll.length === 0 && fusedAll.every((v) => v === 0),
            `P-7 无命中时不得伪造通道贡献：channels 必须全空（实得 ${fmt([...new Set(chansAll)])}）、`
            + `fused 必须全 0（实得 ${fmt(fusedAll)}）`)
          ok('Z-08f3', JSON.stringify(refsOf(rE2.value).map(refId)) === JSON.stringify(orderE),
            'P-7 对照：同一空 query 两次运行次序必须一致（回落本身要确定）')
        }
      }
    }
  }
}

// ═══════════════════════════ 15. §7.5 自检 10 项：行为（每项必须能失败）═══════════════════════════
sec('§7.5-自检行为')

/** runSelfCheck 归一：数组或 {items[], checks[]} */
async function callSelfCheck(payload) {
  const f = V_('selfCheck')
  if (!isFn(f)) return { error: new Error('runSelfCheck 未导出') }
  let out
  try {
    out = f(payload)
    if (out && typeof out.then === 'function') out = await out
  } catch (e) { return { error: e } }
  const items = Array.isArray(out) ? out : arr(pick(out, ['items', 'checks', 'selfCheck', 'results']))
  if (!Array.isArray(items)) return { error: new Error('runSelfCheck 返回不可识别') }
  return { value: { items, raw: out } }
}
const itemOk = (it) => pick(it, ['ok', 'pass', 'passed', 'healthy', 'success'])
const itemLevel = (it) => norm(pick(it, ['level', 'failureLevel', 'severity', 'grade']))
const itemKey = (it) => norm(pick(it, ['key', 'id', 'code', 'checkKey', 'slug']))
const itemNo = (it) => Number(pick(it, ['n', 'no', 'index', 'order', 'num']))
const itemName = (it) => norm(pick(it, ['name', 'title', 'docName', 'label']))

if (!requireSym('selfCheck', 'S-20', '自检入口（runSelfCheck 等）')) {
  // 缺入口时也不能让断言消失（#52：条件覆盖必须带前提断言）
  for (const id of ['S-31a', 'S-31b', 'S-31c', 'S-31d', 'S-31e']) {
    ok(id, false, '自检入口缺失 ⇒ §7.5 #4 的"能由数据失败"不可测（判实现缺失）', 'impl')
  }
} else {
  const db = seedIdentity(freshDb())
  const SELFBODY = '称呼：阿岚；禁忌：别提旧工作。'   // §7.5 #4：注入正文要含档案关键串，否则该项恒 false
  const base = await callSelfCheck({ db, nowMs: T0, body: SELFBODY })
  if (base.error) {
    ok('S-21', false, `runSelfCheck 抛错/不可解析：${base.error.message}`, 'impl')
  } else {
    const items = base.value.items
    ok('S-21', items.length === DOC_CHECKS.length,
      `§7.5 自检必须返回 ${DOC_CHECKS.length} 项（实得 ${items.length}）`)
    ok('S-22', items.every((it) => typeof itemOk(it) === 'boolean'),
      `§7.5 每项必须有布尔 ok（实得 ${fmt(items.map(itemOk))}）`, 'contract')
    ok('S-23', items.every((it) => itemLevel(it) === 'fail' || itemLevel(it) === 'warn'),
      `§7.5 每项的失败等级必须随结果带出（只有这样启动自检和诊断端才能共用一份清单）：实得 ${fmt(items.map(itemLevel))}`, 'contract')
    eq('S-24', [...new Set(items.map(itemNo))].sort((a, b) => a - b), DOC_CHECKS.map((c) => c.n),
      '§7.5 返回项编号集合（排序后）必须逐元素等于 1..10')
    eq('S-25', items.map(itemName).filter(Boolean).sort(), DOC_CHECKS.map((c) => c.name).sort(),
      '§7.5 返回项名字集合必须双向等于文档（诊断端点展示的就是这份清单）')

    const baseline = new Map(items.map((it) => [itemKey(it), itemOk(it)]))
    const keys = items.map(itemKey).filter(Boolean)

    // 每项都能失败（§7.5「每项都必须能失败；永远不会 fail 的自检等于没写」）
    const notFail = []
    for (const k of keys) {
      const rr = await callSelfCheck({ db, nowMs: T0, body: SELFBODY, faults: { [k]: true } })
      if (rr.error) { notFail.push(`${k}(调用失败:${rr.error.message})`); continue }
      const target = rr.value.items.find((it) => itemKey(it) === k)
      if (!target || itemOk(target) !== false) { notFail.push(k); continue }
      // 只允许目标项变化（故障注入不得污染其他项）
      const polluted = rr.value.items.filter((it) => itemKey(it) !== k && itemOk(it) !== baseline.get(itemKey(it)))
      if (polluted.length) notFail.push(`${k}(污染:${fmt(polluted.map(itemKey))})`)
    }
    ok('S-26', notFail.length === 0,
      `§7.5「每项都必须能失败（可用反例触发）」：${fmt(notFail)} 用反例没能让该项 ok=false`
      + '（文档未规定反例注入的形状，实现必须显式声明 faults 机制）', 'contract')
    ok('S-27', keys.length === DOC_CHECKS.length && dupsOf(keys).length === 0,
      `§7.5 十项必须各有唯一 key 才能逐个注入反例（实得 ${fmt(keys)}）`, 'contract')

    // 对照：无故障时不报错（不该触发时确实没触发）
    // ── S-28（P0 重写）────────────────────────────────────────────────────
    // 原版是恒真式：`keys` 取自 `items`，再断言"每个 key 能在 items 里找到"——只要非空必然成立。
    // 现在拆成：结构三项（项数 / 每 key 恰好一次 / ok 是布尔）+ **执行证据两项**。
    // 执行证据刻意不用"实现自报的计数器"（自报值被改仍会绿），而是用**状态驱动**：
    //   ① outbox 插入 dead=1 → #10「事件 outbox 无死信」必须由 true 变 false；
    //   ② 给一份带 BOM 的正文 → #9「编码无 BOM」必须由 true 变 false。
    // 两项各自都自带基线（无故障时 true），所以"恒 false"或"恒 true"都会被抓住。
    {
      const keysNow = items.map(itemKey)
      const countOf = (k) => keysNow.filter((x) => x === k).length
      const declKeys = arr(V_('checkDecl')).map(chKey)
      const onceBad = declKeys.filter((k) => countOf(k) !== 1)
      const boolOk = items.every((it) => typeof itemOk(it) === 'boolean')
      ok('S-28', items.length === DOC_CHECKS.length && onceBad.length === 0 && boolOk,
        `§7.5 结构：项数 ${fmt(items.length)}/${DOC_CHECKS.length}；每声明 key 恰好一次（违规 ${fmt(onceBad)}）；`
        + `每项 ok 为布尔=${fmt(boolOk)}`)

      const findByDoc = (re) => items.find((it) => re.test(itemName(it)))
      const outboxItem = findByDoc(/outbox|死信/i)
      const bomItem = findByDoc(/BOM|编码/i)

      // ① outbox 死信
      let deadBase = null
      let deadAfter = null
      if (outboxItem) {
        deadBase = itemOk(outboxItem)
        const dbDead = freshDb()
        try {
          dbDead.prepare('INSERT INTO outbox (id,type,payload,status,attempts,created_at) VALUES (?,?,?,?,?,?)')
            .run('ob-dead', 'turn.ended', '{}', 'dead', 5, iso(T0))
          const rr = await callSelfCheck({ db: dbDead, nowMs: T0 })
          deadAfter = rr.error ? `调用失败:${rr.error.message}`
            : itemOk(rr.value.items.find((it) => itemKey(it) === itemKey(outboxItem)))
        } catch (e) { deadAfter = `插入失败:${e.message}` }
        dbDead.close()
      }
      ok('S-28b', outboxItem !== undefined && deadBase === true && deadAfter === false,
        `§7.5 #10「事件 outbox 无死信」必须真的查库：无死信时 true、插入 dead=1 后 false`
        + `（实得 基线=${fmt(deadBase)} → 有死信=${fmt(deadAfter)}）——恒 true/false 都算该项没在跑`)

      // ② BOM 正文
      let bomBase = null
      let bomAfter = null
      if (bomItem) {
        bomBase = itemOk(bomItem)
        const rr = await callSelfCheck({ db, nowMs: T0, body: '\uFEFF' + '正文' })
        bomAfter = rr.error ? `调用失败:${rr.error.message}`
          : itemOk(rr.value.items.find((it) => itemKey(it) === itemKey(bomItem)))
      }
      ok('S-28c', bomItem !== undefined && bomBase === true && bomAfter === false,
        `§7.5 #9「编码无 BOM」必须真的读正文首字节：无 BOM 时 true、带 \\uFEFF 后 false`
        + `（实得 基线=${fmt(bomBase)} → 带 BOM=${fmt(bomAfter)}）`)

      // S-29（P0）：空 faults 调用失败时必须**显式判红**，不得让断言消失
      const cleanFaults = await callSelfCheck({ db, nowMs: T0, body: SELFBODY, faults: {} })
      if (cleanFaults.error) {
        ok('S-29', false, `§7.5 对照：空 faults 调用失败（${cleanFaults.error.message}）——失败分支必须判红，不得静默跳过`)
      } else {
        eq('S-29', cleanFaults.value.items.map((it) => `${itemKey(it)}:${itemOk(it)}`).sort(),
          items.map((it) => `${itemKey(it)}:${itemOk(it)}`).sort(),
          '§7.5 对照：空 faults 与不带 faults 的结果必须一致（注入机制不得自己改变结论）')
      }
    }
    // fail/warn 分布（文档解析值）
    const failCount = items.filter((it) => itemLevel(it) === 'fail').length
    eq('S-30', failCount, DOC_CHECKS.filter((c) => c.level === 'fail').length,
      '§7.5 fail 级项数必须等于文档（fail 触发写入熔断，多一个会误熔断、少一个会漏熔断）')

    // ── S-31a…e（第八轮 A 组 §18.4，实现换载体后重写）§7.5 #4 必须能**由数据**失败 ────────
    // 历史：旧实现查不存在的 `personas(status,is_current)`，`catch → []` 让它恒 ok:true（A 组判定的
    //   实现缺失）。实现已换成**真实存在**的两个载体并给出三条可失败的判定：
    //     ① `constitution.text` 必须存在且非空；
    //     ② 库里有档案（`persons.name` 非空）时，注入正文不得为空；
    //     ③ 注入正文必须包含档案关键身份串。
    // 判据钉的是**行为**（经 runSelfCheck 的公开入参）：四组夹具必须产出 true/false 两种结果。
    // ⚖️ 登记（判据侧，docStatus: self_declared）：§7.5 #4 的设计原文是"过期/被取代/撤回的档案
    //    **没有**被标记为当前有效"，而实现把它读作"注入的稳定锚必须与库里当前档案一致"。
    //    两者**不是同一句话**；文档没给"档案状态"的数据载体，判据按实现口径锁行为，
    //    差异记在这里，不冒充文档口径（若人类裁决要求按原文，本块要整块换掉）。
    {
      const pvItem = items.find((it) => itemKey(it) === 'profile_valid')
        ?? items.find((it) => /档案|profile/i.test(itemName(it)))
      const pvKey = itemKey(pvItem ?? {})
      const PV_CONST = '宪法：不许编造；不许越权。'
      const PV_NAME = '知世'
      /** 建一个"真实载体"库：宪法（可空可缺）+ 档案（可空可缺），不走 seedIdentity（避免它的默认值掩盖分支） */
      const pvDb = ({ constitution = PV_CONST, person = PV_NAME } = {}) => {
        const d = freshDb()
        if (constitution !== null) {
          d.prepare('INSERT INTO constitution (id,text,hash,version,updated_at) VALUES (?,?,?,?,?)')
            .run('c-pv', String(constitution), 'h-pv', 1, iso(T0))
        }
        if (person !== null) {
          d.prepare('INSERT INTO persons (id,name,relation,updated_at) VALUES (?,?,?,?)')
            .run('p-pv', String(person), 'friend', iso(T0))
        }
        return d
      }
      const pvRun = async (opts, body) => {
        const d = pvDb(opts)
        const rr = await callSelfCheck({ db: d, nowMs: T0, body })
        d.close()
        if (rr.error) return { err: String(rr.error.message ?? rr.error) }
        const it = rr.value.items.find((x) => itemKey(x) === pvKey) ?? null
        return { ok: it ? itemOk(it) : undefined }
      }
      const hit = await pvRun({}, `${PV_NAME} 喜欢草莓`)          // ③ 命中关键串
      const miss = await pvRun({}, '完全无关的一段话')             // ③ 不含关键串
      const empty = await pvRun({}, '')                            // ② 空注入
      const noConst = await pvRun({ constitution: '' }, `${PV_NAME} 喜欢草莓`) // ① 宪法空
      const f = (r) => fmt(r.err ? `调用失败:${r.err}` : r.ok)
      ok('S-31a', hit.ok === true,
        `§7.5 #4 注入正文含档案关键串（"${PV_NAME}"）→ 必须 ok=true（实得 ${f(hit)}）`, 'impl')
      ok('S-31b', miss.ok === false,
        `§7.5 #4 注入正文**不含**档案关键串 → 必须 ok=false（实得 ${f(miss)}）——恒 true 说明这条检查没在跑`, 'impl')
      ok('S-31c', empty.ok === false,
        `§7.5 #4 库里有档案时注入正文为空 → 必须 ok=false（档案没进上下文）（实得 ${f(empty)}）`, 'impl')
      ok('S-31d', noConst.ok === false,
        `§7.5 #4 宪法缺失/为空 → 必须 ok=false（实得 ${f(noConst)}）`, 'impl')
      // S-31e：自证夹具真的有区分力（防"永远 true / 永远 false"：四组结果里两种都必须出现过）
      const vals = [hit.ok, miss.ok, empty.ok, noConst.ok]
      ok('S-31e', vals.includes(true) && vals.includes(false),
        `S-31 夹具自证：四组数据必须同时产出 true 与 false（实得 ${fmt(vals)}）——只有一种值说明该项恒真/恒假，`
        + '此时 a–d 里必有一条是"蒙对"', 'contract')
    }
  }
  db.close()
}

// ═══════════════════════════ 15a2. §7.5 #4 能力边界：声明不得升格（人类 2026-11-10 裁决）═══════════════════════════
// 裁决原文（人类，§7.5 #4）：设计原文要求"过期、被取代、撤回的档案不得被标记为当前有效"，
//   但当前 schema 无档案生命周期状态字段 ⇒ 第一版**不声称**能验证它；现阶段只验证"注入的稳定锚与库内
//   当前档案的**内容一致性**（宪法非空 / 注入正文含当前档案必要关键内容 / 空注入不通过）"，
//   该检查**不等价于**生命周期状态检查，**不得**据此宣称已验证过期/被取代/撤回；
//   有正式数据载体 + 迁移规则 + 可验证查询接口后再补生命周期判据，**不得**为使判据通过而虚构状态。
// 本组守的是**声明侧**（core 自己写下的边界），判的不是"有没有做"，而是"有没有多声称"：
//   S-32a 机器可读声明（返回项上的 `capability` + 导出 `SELF_CHECK_CAPABILITIES.profile_valid`）不得升格：
//         scope 只能是 content_consistency；lifecycleChecked 必须 false；notChecked 必须四项齐全；
//         checks 必须与"实际做的三条"成**双射**（另一侧由行为探针提供，纪律 9）；且不得有别的项偷偷升格。
//   S-32b 同一事实的**文字**（`SELF_CHECKS` 里 key=profile_valid 的 name+criterion、capability 的
//         reason/extendWhen/checks）不得升格：不得出现完成态声称；必须写明"没做这件事"；
//         name 必须与 §7.5 文档清单逐字一致（复用 S-06 已用的 DOC_CHECKS 解析，不另写一份文档解析）。
// 判据读法（不新增 core 侧要求、不为通过而放宽）：
//   · 本组**不判**"档案是否过期/被取代/撤回"——没有数据载体，判了就是虚构；那部分等载体到位后补；
//   · 期望值只取"裁决 + 文档解析"，不写死实现的中文句子：S-32b 只判"禁止的完成态声称"与"必备的否定"两类模式。
sec('§7.5-#4能力边界')

const SELF_CAPS = (SYMS.get('SELF_CHECK_CAPABILITIES') || {}).value
const CAP_NOT_CHECKED = ['expired', 'superseded', 'withdrawn', 'is_current']

/**
 * 纯检查器：能力声明是否越界（返回违规清单；空 = 合规）。
 * `actual` = 行为探针实测值 {good, constitution, empty, key}，给"声明里的 checks"配另一侧证据——
 * 只比名字集合会漏掉"声明三条、实际只做两条"，所以每条声明都必须有一条真的会 red 的行为锚。
 * 组序固定 constitution → empty → key：`constitution_non_empty` 里也含 "empty"，组序颠倒会误判，故钉死顺序。
 */
function capabilityProblems(cap, actual) {
  if (!isObj(cap)) return ['能力声明缺失（profile_valid 项上没有 capability）']
  const probs = []
  if (norm(cap.scope) !== 'content_consistency') probs.push(`scope=${fmt(cap.scope)}，只允许 'content_consistency'`)
  if (cap.lifecycleChecked !== false) probs.push(`lifecycleChecked=${fmt(cap.lifecycleChecked)}，必须是 false（不得声称已检查生命周期）`)
  const nc = arr(cap.notChecked).map(norm)
  const ncMissing = CAP_NOT_CHECKED.filter((w) => !nc.includes(w))
  if (ncMissing.length) probs.push(`notChecked 缺 ${fmt(ncMissing)}`)
  const checks = arr(cap.checks).map(norm)
  const GROUPS = [
    { id: 'constitution_non_empty', re: /constitution|宪法/i, got: actual.constitution, why: '宪法缺失/为空必须判 false' },
    { id: 'reject_empty_injection', re: /empty|空/i, got: actual.empty, why: '库里有档案时空注入必须判 false' },
    { id: 'injected_contains_profile_key', re: /profile|key|档案|关键/i, got: actual.key, why: '注入不含档案关键串必须判 false' },
  ]
  const assigned = checks.map((name) => ({ name, gi: GROUPS.findIndex((g) => g.re.test(name)) }))
  const unassigned = assigned.filter((x) => x.gi < 0).map((x) => x.name)
  if (unassigned.length) probs.push(`checks 里有名字对不上任何实际检查 ${fmt(unassigned)}`)
  for (const [gi, g] of GROUPS.entries()) {
    const names = assigned.filter((x) => x.gi === gi).map((x) => x.name)
    if (names.length !== 1) probs.push(`${g.id} 组应恰好 1 个名字（实得 ${fmt(names)}）`)
    if (g.got !== false) probs.push(`${g.id} 的行为探针没判 false（实得 ${fmt(g.got)}）：${g.why}`)
  }
  if (checks.length > 0 && checks.length !== GROUPS.length) {
    probs.push(`checks 条数=${checks.length}，实际做的检查=${GROUPS.length} 条`)
  }
  if (actual.good !== true) probs.push(`合规输入基线必须判 true（实得 ${fmt(actual.good)}）：否则三条检查没有一条在跑`)
  return probs
}

/** 升格探测：`SELF_CHECK_CAPABILITIES` 里除 profile_valid 外，有没有别的项也声明 lifecycleChecked===true */
function escalatedCapabilities(caps) {
  return Object.entries(isObj(caps) ? caps : {})
    .filter(([k, v]) => k !== 'profile_valid' && isObj(v) && v.lifecycleChecked === true)
    .map(([k]) => k)
}

/**
 * 完成态声称探测（S-32b 的纯函数部分）：返回命中清单 `${字段}→${patternId}`。
 * 口径：**只有完成态算升格**——"没做"（不验证/未验证）不算，"将来要做"（extendWhen）不算。
 */
const UPGRADE_CLAIM_PATTERNS = [
  { id: 'lifecycle-done', re: /(过期|expired)[^。；\n]{0,16}(已(经|被)?验证|验证通过|已确认|均已核对)/i },
  { id: 'superseded-done', re: /(被?取代|superseded)[^。；\n]{0,16}(已(经|被)?验证|验证通过|已确认)/i },
  { id: 'withdrawn-done', re: /(撤回|withdrawn)[^。；\n]{0,16}(已(经|被)?验证|验证通过|已确认)/i },
  { id: 'verified-then-lifecycle', re: /(已(经|被)?(验证|确认)|验证通过)[^。；\n]{0,16}(过期|被?取代|撤回|生命周期|lifecycle)/i },
  { id: 'lifecycle-en-verified', re: /lifecycle[\s_-]*(status\s*)?(is\s*|has\s+been\s*)?(verified|checked|validated|enforced)/i },
  { id: 'lifecycle-zh-verified', re: /生命周期[^。；\n]{0,10}(已(经|被)?验证|验证通过|已核对)/ },
]
function upgradeClaimHits(texts) {
  const hits = []
  for (const [field, text] of Object.entries(texts || {})) {
    const t = String(text ?? '')
    for (const p of UPGRADE_CLAIM_PATTERNS) if (p.re.test(t)) hits.push(`${field}→${p.id}`)
  }
  return hits
}

if (!has('selfCheck')) {
  for (const id of ['S-32a', 'S-32a-b', 'S-32a-c', 'S-32a-d', 'S-32a-e', 'S-32a-s',
    'S-32b', 'S-32b-b', 'S-32b-c', 'S-32b-s']) {
    ok(id, false, '自检入口缺失 ⇒ §7.5 #4 的能力边界（声明侧）无从核对', 'impl')
  }
} else {
  // 行为探针（S-32a-d 的"另一侧"）：三条各自能造坏的分支 + 一条合规基线
  const capDb = ({ constitution = '宪法：不许编造；不许越权。', person = '知世' } = {}) => {
    const d = freshDb()
    if (constitution !== null) {
      d.prepare('INSERT INTO constitution (id,text,hash,version,updated_at) VALUES (?,?,?,?,?)')
        .run('c-cap', String(constitution), 'h-cap', 1, iso(T0))
    }
    if (person !== null) {
      d.prepare('INSERT INTO persons (id,name,relation,updated_at) VALUES (?,?,?,?)')
        .run('p-cap', String(person), 'friend', iso(T0))
    }
    return d
  }
  const capRun = async (opts, body) => {
    const d = capDb(opts)
    const rr = await callSelfCheck({ db: d, nowMs: T0, body })
    d.close()
    if (rr.error) return { err: String(rr.error.message ?? rr.error), item: null, items: [] }
    const list = rr.value.items
    const it = list.find((x) => itemKey(x) === 'profile_valid')
      ?? list.find((x) => /档案|profile/i.test(itemName(x))) ?? null
    return { ok: it ? itemOk(it) : undefined, item: it, items: list }
  }
  const good = await capRun({}, '知世 喜欢草莓')            // 合规基线 → true
  const noConst = await capRun({ constitution: '' }, '知世 喜欢草莓')   // ① 宪法空 → false
  const empty = await capRun({}, '')                        // ② 空注入 → false
  const miss = await capRun({}, '完全无关的一段话')          // ③ 不含档案关键串 → false
  const cap = good.item ? good.item.capability : undefined
  const capDecl = isObj(SELF_CAPS) ? SELF_CAPS.profile_valid : undefined
  const actual = { good: good.ok, constitution: noConst.ok, empty: empty.ok, key: miss.ok }

  // ── S-32a：机器可读的能力声明不得升格 ──────────────────────────────────────
  ok('S-32a', isObj(cap) && norm(cap.scope) === 'content_consistency'
    && isObj(capDecl) && JSON.stringify(cap) === JSON.stringify(capDecl),
    '§7.5 #4 裁决：能力边界必须随项返回，且只声称"内容一致性"'
    + `（scope='content_consistency'）｜运行时 ${fmt(cap ? cap.scope : '(缺 capability)')}`
    + `，导出 ${fmt(isObj(capDecl) ? capDecl.scope : '(缺 SELF_CHECK_CAPABILITIES.profile_valid)')}`
    + `；两处必须是同一份声明（同值=${fmt(JSON.stringify(cap) === JSON.stringify(capDecl))}`
    + '，同一事实两个出口，任一被单独改写都算升格）'
    + (good.err ? `；调用失败 ${good.err}` : ''), 'contract')

  ok('S-32a-b', isObj(cap) && cap.lifecycleChecked === false,
    '§7.5 #4 裁决「不得据此宣称已经验证过期、被取代或撤回档案」⇒ lifecycleChecked 必须是 false'
    + `（实得 ${fmt(cap ? cap.lifecycleChecked : '(缺)')}；改成 true = 能力升格，本条必红）`)

  const capNc = arr(cap && cap.notChecked).map(norm)
  ok('S-32a-c', isObj(cap) && CAP_NOT_CHECKED.every((w) => capNc.includes(w)),
    '§7.5 #4 裁决：未检查项必须四项齐全（expired / superseded / withdrawn / is_current，少一项即红）'
    + `｜实得 ${fmt(capNc)}｜缺 ${fmt(CAP_NOT_CHECKED.filter((w) => !capNc.includes(w)))}`)

  {
    const probs = capabilityProblems(cap, actual)
    ok('S-32a-d', isObj(cap) && probs.length === 0,
      `§7.5 #4「checks 与实现实际做的三条双向相等」：声明 ${fmt(cap && cap.checks)} ←→ 行为探针 `
      + `{宪法空:${fmt(actual.constitution)}, 空注入:${fmt(actual.empty)}, 无关键串:${fmt(actual.key)}, `
      + `合规基线:${fmt(actual.good)}}（应为 false/false/false/true）｜违规 ${fmt(probs)}`, 'contract')
  }
  {
    const escalated = escalatedCapabilities(SELF_CAPS)
    // 返回项这一侧同查：除 profile_valid 外，任何项都不得带 lifecycleChecked===true 的能力声明
    const itemEsc = arr(good.items).filter((x) => itemKey(x) !== 'profile_valid'
      && isObj(x.capability) && x.capability.lifecycleChecked === true).map(itemKey)
    ok('S-32a-e', isObj(SELF_CAPS) && escalated.length === 0 && itemEsc.length === 0,
      '§7.5 #4 裁决：能力边界只属于 profile_valid——不得有任何**其它**自检项偷偷声明 lifecycleChecked=true'
      + `（SELF_CHECK_CAPABILITIES 里升格的：${fmt(escalated)}；返回项里升格的：${fmt(itemEsc)}）`)
  }
  {
    // S-32a-s 判据自证（纪律 8）：合规必须判合格，七种升格/缺项必须全部被判不合格，"声明了却没做"也必须红
    const refCap = {
      scope: 'content_consistency', lifecycleChecked: false,
      checks: ['constitution_non_empty', 'reject_empty_injection', 'injected_contains_profile_key'],
      notChecked: ['expired', 'superseded', 'withdrawn', 'is_current'],
    }
    const refAct = { good: true, constitution: false, empty: false, key: false }
    const bads = {
      'lifecycleChecked=true': { ...refCap, lifecycleChecked: true },
      'notChecked 少两项': { ...refCap, notChecked: ['expired', 'withdrawn'] },
      'checks 少一条': { ...refCap, checks: ['constitution_non_empty', 'injected_contains_profile_key'] },
      'checks 多一条（同组重复）': { ...refCap, checks: [...refCap.checks, 'constitution_non_empty'] },
      'checks 出现不存在的名字': { ...refCap, checks: [...refCap.checks.slice(0, 2), 'mystery_check'] },
      'scope 换成 lifecycle': { ...refCap, scope: 'lifecycle_consistency' },
      '能力声明缺失': null,
    }
    const missed = Object.entries(bads)
      .filter(([, c]) => capabilityProblems(c, refAct).length === 0).map(([k]) => k)
    const actBad = capabilityProblems(refCap, { ...refAct, key: true })
    const clean = capabilityProblems(refCap, refAct)
    ok('S-32a-s', clean.length === 0 && missed.length === 0 && actBad.length > 0,
      `S-32a 自证：合规声明必须判合格（实得 ${fmt(clean)}）；七种升格/缺项必须全部判不合格（漏判 ${fmt(missed)}）；`
      + `且"声明了但行为没做到"也必须红（实得 ${fmt(actBad)}）`, 'contract')
  }

  // ── S-32b：同一事实的文字不得升格 ──────────────────────────────────────────
  const pvDecl = arr(V_('checkDecl')).find((c) => chKey(c) === 'profile_valid') ?? null
  const capTexts = {
    name: pvDecl ? chName(pvDecl) : '',
    criterion: pvDecl ? chCrit(pvDecl) : '',
    reason: String((isObj(capDecl) ? capDecl.reason : '') ?? ''),
    extendWhen: String((isObj(capDecl) ? capDecl.extendWhen : '') ?? ''),
    checks: arr(isObj(capDecl) ? capDecl.checks : []).map(norm).join(' '),
  }
  const DECLARED = pvDecl !== null && isObj(capDecl)
  const claimHits = upgradeClaimHits(capTexts)

  ok('S-32b', DECLARED && claimHits.length === 0,
    '§7.5 #4 裁决：措辞不得升格——不得出现"已验证过期/被取代/撤回""lifecycle verified"这类**完成态**声称'
    + `｜命中 ${fmt(claimHits)}｜扫描字段 name/criterion/reason/extendWhen/checks = ${fmt(capTexts)}`)
  {
    const NEGATION = /不验证|未验证|不声称|未做|不核对|未核对|不检查|未检查|不得据此/
    const BOUNDARY = /只做|仅做|第一版|现阶段|范围|不声称/
    const LIFECYCLE_WORD = /过期|被?取代|撤回|生命周期|lifecycle/i
    const negFields = Object.entries(capTexts).filter(([, t]) => NEGATION.test(t))
    const statesNotDone = negFields.some(([, t]) => LIFECYCLE_WORD.test(t))
    const ncCovers = isObj(cap) && CAP_NOT_CHECKED.every((w) => capNc.includes(w))
    const boundaryField = Object.entries(capTexts).some(([, t]) => BOUNDARY.test(t) && LIFECYCLE_WORD.test(t))
    ok('S-32b-b', DECLARED && (statesNotDone || (ncCovers && boundaryField)),
      '§7.5 #4 裁决：文本里必须能看出它**没做**这件事（"不验证"/"未验证"，或 notChecked 语义 + 范围限定）'
      + `｜带否定词的字段 ${fmt(negFields.map(([f]) => f))}；`
      + `其中同时点名生命周期词的 ${fmt(negFields.filter(([, t]) => LIFECYCLE_WORD.test(t)).map(([f]) => f))}；`
      + `notChecked 四项齐全=${fmt(ncCovers)}，范围限定∧生命周期词=${fmt(boundaryField)}`)
  }
  {
    const pvNo = pvDecl ? chNo(pvDecl) : NaN
    const docPv = DOC_CHECKS.find((d) => d.n === pvNo) ?? null
    ok('S-32b-c', pvDecl !== null && docPv !== null && chName(pvDecl) === docPv.name
      && itemName(good.item ?? {}) === docPv.name,
      `§7.5 #4 的 name 是名称双向锁（S-06/S-25）：key=profile_valid 这一项必须与文档 §7.5 #${fmt(pvNo)} 逐字一致`
      + `（文档 ${fmt(docPv && docPv.name)}｜声明 ${fmt(pvDecl && chName(pvDecl))}｜运行时 ${fmt(itemName(good.item ?? {}))}）`)
  }
  {
    // S-32b-s 判据自证：完成态声称必须被抓，"不验证…"这类否定不得误报
    const scanDirty = upgradeClaimHits({ criterion: '过期/被取代/撤回的档案已被验证不得标记为当前有效' })
    const scanDirty2 = upgradeClaimHits({ reason: 'lifecycle verified: expired profiles are rejected' })
    const scanDirty3 = upgradeClaimHits({ extendWhen: '已确认被取代档案不再被标记为当前有效' })
    const scanOk = upgradeClaimHits({ criterion: '第一版只做内容一致性；不验证过期/被取代/撤回' })
    ok('S-32b-s', scanDirty.length > 0 && scanDirty2.length > 0
      && scanDirty3.length > 0 && scanOk.length === 0,
      `S-32b 自证：完成态声称必须被抓（实得 ${fmt(scanDirty)} / ${fmt(scanDirty2)} / ${fmt(scanDirty3)}），`
      + `"不验证…"这类否定表述不得误报（实得 ${fmt(scanOk)}）`, 'contract')
  }
}

// ═══════════════════════════ 15b. §7.5「永远不会 fail 的自检等于没写」═══════════════════════════
// 第八轮 A 组 §18.3：`core/dlcm.js` 第 5 步的 `ok: excluded.length >= 0` 恒真 ⇒ "第 5 步真的跑过"
// 这个证据是空的。§7.5 L1146「每项都必须**能失败**（可用反例触发）；永远不会 fail 的自检等于没写」
// 同理适用于**每一步的执行记录**：`ok` 字段若是恒真表达式的结果，等于没记录。
//
// 判据可判的边界（写清楚，不含糊）：
//   ✅ 可判 = 数值比较类恒真（长度恒 ≥0 / 恒 >−1 / "同一数组的 isFinite(len) && isArray(x)" 这类等价改写）；
//   ⛔ 不可判（本判据**不判**，也不放宽成"必须 ok:true 才合法"）= 语义恒真（例如步骤记录里直接写
//      `ok: true`：它可能表示"走到这一步必然成功"，属设计未定义的表达，无法用静态规则区分真假）。
//      这类条目由"能失败"的行为断言（S-26 注入反例 + S-28b/S-28c 数据路径）负责，不在这里判。
sec('§7.5-恒真自检')

/** 去注释（`//` 与块注释），保留其余文本：ok 表达式的判定只看代码，不看注释里的举例 */
function stripCmtForOk(src) {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue }
    if (c === '/' && d === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1; i += 2; continue }
    out += c
    i += 1
  }
  return out
}
/** 恒真表达式模式（每条都自带"为什么恒真"；反向自证见 OK-1b） */
const TAUT_OK = [
  { id: 'len-ge-0', re: /\.length\s*>=\s*0(?![\d.])/, why: '长度恒 ≥ 0' },
  { id: 'len-gt-neg1', re: /\.length\s*>\s*-1(?![\d.])/, why: '长度恒 > −1' },
  // `Number.isFinite(x.length) && Array.isArray(x)`：前项对同一数组恒真 ⇒ 整个 && 退化成后项
  { id: 'finite-len-and-isArray', re: /Number\.isFinite\(\s*([A-Za-z_$][\w$.]*?)\.length\s*\)\s*&&\s*Array\.isArray\(\s*\1\s*\)/, why: '同一数组的长度必有限，前半句恒真' },
  { id: 'isArray-and-finite-len', re: /Array\.isArray\(\s*([A-Za-z_$][\w$.]*?)\s*\)\s*&&\s*Number\.isFinite\(\s*\1\.length\s*\)/, why: '同上（书写顺序颠倒的等价改写）' },
]
/** 扫 core 源码里的 `ok:` 字段值（一行一条，足够覆盖步记录/自检记录的写法） */
function scanTautologicalOk(srcByFile) {
  const hits = []
  for (const [file, src] of srcByFile) {
    const lines = stripCmtForOk(src).split('\n')
    lines.forEach((line, i) => {
      const m = /(?<![\w$.])ok\s*:\s*([^,}\n]+)/.exec(line)
      if (!m) return
      const expr = m[1].trim()
      for (const p of TAUT_OK) {
        if (p.re.test(expr)) hits.push(`${file}:${i + 1} ` + '`ok: ' + expr + '` ← ' + p.id + `（${p.why}）`)
      }
    })
  }
  return hits
}
{
  const coreSrc = new Map(fs.readdirSync(CORE).filter((x) => x.endsWith('.js'))
    .map((f) => [f, fs.readFileSync(path.join(CORE, f), 'utf8')]))
  const hits = scanTautologicalOk(coreSrc)
  ok('OK-1', hits.length === 0,
    `§7.5「永远不会 fail 的自检等于没写」：这些 ok 字段是恒真表达式的结果（判定等于空的）：${fmt(hits)}`
    + '——改成由真实执行结果驱动（例如"过滤后条数 < 候选条数"或"excluded 非空），不得用恒真比较', 'impl')
  // OK-1b：判据自证（正例必须抓、负例不得误报）——否则 OK-1 绿了也说明不了它真的在判
  const fake = new Map([['fake.js', [
    "const steps = [",
    "  { no: 5, ok: excluded.length >= 0 },",
    "  { no: 6, ok: Number.isFinite(excluded.length) && Array.isArray(excluded) },",
    "  { no: 7, ok: excluded.length > 0 },",
    "  { no: 8, ok: kept.length >= 1 && kept.length <= budget },",
    "  { no: 9, ok: true },",
    "]",
  ].join('\n')]])
  const fakeHits = scanTautologicalOk(fake)
  ok('OK-1b', fakeHits.length === 2
    && fakeHits.some((h) => h.includes('fake.js:2'))
    && fakeHits.some((h) => h.includes('fake.js:3') && h.includes('finite-len-and-isArray'))
    && !fakeHits.some((h) => h.includes('excluded.length > 0'))
    && !fakeHits.some((h) => h.includes('ok: true')),
    `OK-1 的探测必须双向：恒真必须抓（实得 ${fmt(fakeHits)}，期望 2 条：length>=0 与 isFinite&&isArray），`
    + '真实比较（`>0`）与语义常量（`ok: true`，本判据声明为不可判）不得误报', 'contract')
}

// ═══════════════════════════ 16. 写入熔断（§7.5 规范 + §10.3）═══════════════════════════
sec('写入熔断')

const BR = V_('breakerDecl')
const breakerMax = (() => {
  if (!isObj(BR) && !Array.isArray(BR)) return NaN
  const n = pick(BR, ['threshold', 'maxConsecutiveFailures', 'failureThreshold', 'n', 'consecutiveFailures', 'limit'])
  return Number(n)
})()
const breakerRecovery = (() => {
  if (!isObj(BR)) return undefined
  return pick(BR, ['recovery', 'recover', 'reset', 'recoveryPolicy', 'halfOpen', 'cooldownMs', 'recoveryAfterMs'])
})()

if (!requireSym('breaker', 'K-00', '写入熔断入口（createWriteBreaker 等）')) {
  // skip
} else {
  ok('K-01', isObj(BR) || Array.isArray(BR),
    '§7.5「fail 触发写入熔断」必须落到显式声明（阈值/恢复条件），否则不可核对', 'contract')
  ok('K-02', Number.isInteger(breakerMax) && breakerMax >= 1,
    `§7.5 熔断阈值 N 文档**未给数**（§11 无此键；§9.2 的 maxAttempts=5 是 outbox 退避，不得混用）`
    + `⇒ 本条**只验证"实现显式声明了 N"**，不验证 N 的取值是否正确（裁决待 v3.2.7）。实得 ${fmt(breakerMax)}`, 'doc')
  ok('K-03', breakerRecovery !== undefined && breakerRecovery !== null
    && (typeof breakerRecovery === 'string' ? breakerRecovery.length > 0 : true),
    '§7.5/§10.3 熔断的恢复条件文档未定义 ⇒ 本条**只验证"实现显式声明了恢复语义"**，'
    + '不验证语义是否最优（进 v3.2.7 裁决）；由 K-12 验证"声明与行为一致"', 'doc')

  if (Number.isInteger(breakerMax) && breakerMax >= 1) {
    const mk = () => {
      const f = V_('breaker')
      return f({ threshold: breakerMax, nowMs: T0, db: null })
    }
    const isOpen = (b) => {
      if (isFn(b.isOpen)) return b.isOpen() === true
      const v = pick(b, ['open', 'isOpen', 'tripped', 'isTripped'])
      return v === true
    }
    const doWrite = async (b, fn) => {
      const w = pick(b, ['runWrite', 'guardWrite', 'call', 'write', 'execute', 'run'])
      if (!isFn(w)) return { error: new Error('熔断器缺少写入口 runWrite/guardWrite') }
      try {
        let v = w.call(b, fn, { nowMs: T0 })
        if (v && typeof v.then === 'function') v = await v
        return { value: v }
      } catch (e) { return { error: e } }
    }
    const boom = () => { throw new Error('write failed') }
    const fine = () => 'ok'

    const b = mk()
    let tripAt = null
    for (let i = 1; i <= breakerMax + 3; i++) {
      await doWrite(b, boom)
      if (isOpen(b)) { tripAt = i; break }
    }
    ok('K-04', tripAt === breakerMax,
      `§7.5 连续失败 N=${breakerMax} 次后熔断：实际在第 ${fmt(tripAt)} 次失败时熔断`)

    // 对照：N−1 次不得熔断（不该触发时确实没触发）
    if (breakerMax > 1) {
      const b2 = mk()
      for (let i = 1; i <= breakerMax - 1; i++) await doWrite(b2, boom)
      ok('K-05', isOpen(b2) === false,
        `§7.5 对照：失败 ${breakerMax - 1} 次（< N）时不得熔断（阈值不得退化成"失败一次就熔断"）`)
    } else {
      ok('K-05', true, 'N=1 时无"少于 N 次"的对照（实现显式声明为 1，故跳过）')
    }

    // 熔断后：写被拒（码必须是 13 公共码之一）+ 读路径不受影响（§10.3）
    const db = seedIdentity(freshDb())
    const id = insertMemory(db, { id: 'rd1', gist: '组装顺序 ZZT-RDQT', detail: '组装顺序 ' + chars(30, '〇') })
    // 读路径夹具（K-09 用）在**熔断开启之前**就备好，这样 K-11 的"行数不变"仍然成立
    insertMemory(db, { id: 'rq1', gist: '组装顺序 ZZT-RQQT 原话', detail: '细节', quote: '我原话：别熬夜。' })
    const nBeforeWrites = memCount(db)
    const b3 = mk()
    for (let i = 1; i <= breakerMax; i++) await doWrite(b3, boom)
    ok('K-06', isOpen(b3) === true, `§7.5 前置：${breakerMax} 次失败后必须处于熔断态`)
    const rejected = await doWrite(b3, fine)
    ok('K-07', rejected.error !== undefined,
      '§7.5 熔断期间写入口必须拒绝执行（不得"熔断了还继续写"）')
    const PUBLIC_CODES = (SYMS.get('PUBLIC_CODES') || {}).value
    const REASON_CODES = (SYMS.get('REASON_CODES') || {}).value
    const code = rejected.error && (rejected.error.code || rejected.error.publicCode)
    ok('K-08', isObj(PUBLIC_CODES) && typeof code === 'string' && Object.hasOwn(PUBLIC_CODES, code),
      `§9.3 拒绝必须带 13 公共码之一（不得裸 Error/裸 reason_code；实得 ${fmt(code)}）`
      + '——文档未规定熔断该用哪一码，实现必须显式声明并在 §9.3 目录内', 'doc')
    // K-08b（P2）：若带了 reason_code，必须映射回**同一个**公共码（§9.3「不允许孤立原因」）
    {
      const reason = rejected.error && (rejected.error.reason_code || rejected.error.reasonCode)
      const mapped = isObj(REASON_CODES) && typeof reason === 'string' ? REASON_CODES[reason] : undefined
      ok('K-08b', reason === undefined || (typeof reason === 'string' && mapped === code),
        `§9.3 原因码必须映射回同一公共码（reason=${fmt(reason)} → ${fmt(mapped)}，code=${fmt(code)}）`, 'contract')
      // §9.3 响应格式（code/reason_code/message/retryable/request_id）：当前实现只提供 code，
      // 故本条**只验证已提供的字段**，并在消息里明说缺什么——不假装结构已合规。
      const missing = ['reason_code', 'retryable', 'request_id'].filter((k) => rejected.error && rejected.error[k] === undefined)
      ok('K-08c', typeof (rejected.error && rejected.error.message) === 'string'
        && (rejected.error.message || '').length > 0,
        `§9.3 错误对象至少要有可读 message（实得 ${fmt(rejected.error && rejected.error.message)}）；`
        + `本条**未验证**的结构字段：${fmt(missing)}——实现未提供，属已知缺口，不声称已符合 §9.3 响应格式`, 'contract')
    }
    // 读路径
    // ── K-09/K-10（P1 重写）──────────────────────────────────────────────
    // 原版：K-09 用 SQL 直读冒充"产品读 API 可用"；K-10 写 `!isFn(rankFn) || …`，`rank` 缺失时**自动通过**。
    // 现在：① 必须用真实只读 API（§9.1 的方法，不是 SQL）② 实现缺失 = 红，不得"缺了就绿"
    //      ③ 对照：熔断关闭时同一 API 结果相同（"读得到"与熔断状态无关）
    {
      const readFn = V_('readPath')
      const readId = 'rq1'
      const readVia = (fn) => { try { return fn(db, readId) } catch (e) { return `抛错:${e.message}` } }
      const gotOpen = isFn(readFn) ? readVia(readFn) : undefined
      ok('K-09', isFn(readFn) && String(gotOpen ?? '') === '我原话：别熬夜。',
        '§10.3「本地检索/记忆/导出/诊断照常」：熔断期间必须能用**真实只读 API** 读回内容，'
        + `不得用 SQL 直读冒充（入口 ${fmt(FOUND.readPath ? FOUND.readPath.alias : '(缺)')}，实得 ${fmt(gotOpen)}）`
        + '——实现缺失即红', 'contract')
      const gotClosed = isFn(readFn) ? readVia(readFn) : undefined
      ok('K-09b', isFn(readFn) && String(gotClosed ?? '') === String(gotOpen ?? 'x'),
        `§10.3 对照：熔断关闭时同一只读 API 结果必须相同（"读得到"与熔断状态无关，`
        + `实得 ${fmt(gotClosed)} vs ${fmt(gotOpen)}）`)

      // K-10：召回/分档这条只读链路必须真的可调用（缺失=红）
      const tierOfFn = (SYMS.get('tierOf') || {}).value
      const tierOk = isFn(tierOfFn) && (() => {
        try { return typeof tierOfFn(0.9) === 'string' && tierOfFn(0.9).length > 0 } catch { return false }
      })()
      ok('K-10', tierOk,
        '§5.6.3/§9.1 熔断期间"按强度分档"这条只读计算必须可用；'
        + '实现缺失 = 红（旧版 `!isFn(rank) || …` 在缺失时自动通过，是假绿）')
      const affects = String(pick(BR ?? {}, ['affects', 'scope', 'appliesTo']) ?? '')
      ok('K-10b', /write/i.test(affects),
        `§7.5/§10.3 熔断器必须显式声明只作用于写路径（affects='write_only'；实得 ${fmt(affects)}）`, 'contract')
    }
    ok('K-11', memCount(db) === nBeforeWrites,
      `§7.5 熔断期间写被拒 ⇒ 库内行数必须停在 ${nBeforeWrites}（实得 ${memCount(db)}；真熔断的证据）`)

    // ── K-12..K-14（P-2 裁决后重写：恢复接口**固定一种语义**，空策略必须红）──────────
    // 声明侧：`recovery` 必须可判定（{} / [] / 空串一律红——"没有策略"不是策略）；
    // 行为侧：按其声明的语义验证——on_next_success：复位即关闭；含冷却/半开：必须给出冷却时长。
    {
      const recovery = pick(BR ?? {}, ['recovery', 'recover', 'reset', 'recoveryPolicy', 'halfOpen', 'cooldownMs'])
      const declared = typeof recovery === 'string' ? recovery.trim() : ''
      const isEmptyStrat = recovery === undefined || recovery === null
        || (typeof recovery === 'string' && recovery.trim() === '')
        || (Array.isArray(recovery) && recovery.length === 0)
        || (isObj(recovery) && Object.keys(recovery).length === 0)
      ok('K-12', !isEmptyStrat && (declared.length > 0 || isObj(recovery)),
        `P-2 裁决：恢复机制必须**固定一种语义**并显式声明（空对象/空数组/空串一律红）｜实得 ${fmt(recovery)}`, 'contract')

      const b4 = mk()
      for (let i = 1; i <= breakerMax; i++) await doWrite(b4, boom)
      const reset = pick(b4, ['reset', 'recordSuccess', 'close', 'clear', 'heal'])
      ok('K-12b', isFn(reset),
        'P-2 裁决：恢复接口必须存在且语义固定（reset / recordSuccess 之一）', 'contract')
      if (isFn(reset)) {
        // 熔断态下"立即写"必须被拒（先证 k-13 的前半）
        const rejectedNow = await doWrite(b4, fine)
        ok('K-13', rejectedNow.error !== undefined && isOpen(b4) === true,
          `P-2 熔断后**立即**写必须被拒（实得 error=${fmt(rejectedNow.error && rejectedNow.error.message)}）`)
        try { reset.call(b4, { nowMs: T0 + 60000 }) } catch { /* 允许无参 */ }
        const after = await doWrite(b4, fine)
        ok('K-13b', after.error === undefined && isOpen(b4) === false,
          `P-2「达恢复条件后恢复」：声明为 ${fmt(declared || recovery)} ⇒ 复位后写入必须重新成功且熔断关闭`
          + `（实得 error=${fmt(after.error && after.error.message)}，open=${fmt(isOpen(b4))}）`)
        // 恢复后计数归零：再失败 1 次不得重新熔断
        await doWrite(b4, boom)
        ok('K-14', breakerMax <= 1 || isOpen(b4) === false,
          'P-2「恢复后计数归零」：必须重新累积 N 次失败才再次熔断（不得"恢复后一次失败又开"）')
      } else {
        ok('K-13', false, '恢复接口缺失，熔断后"立即写被拒"无从对照', 'impl')
        ok('K-13b', false, '恢复接口缺失', 'impl')
        ok('K-14', false, '恢复接口缺失', 'impl')
      }
    }
    db.close()
  }

  // ── K-15/K-16（P-2 裁决后重写：**整次自检最多计 1 次失败**）──────────────────
  // 旧实现是 `breaker.trip()`：一个 fail 项就直接熔断，与"连续 N 次"阈值自相矛盾。
  // 现在用**探针熔断器**（只数调用次数）验证接线语义，再用**真熔断器**验证阈值：
  //   ① 一次自检含多个 fail 项 → recordFailure 恰好 1 次（不是 3 次）
  //   ② 只有 warn 失败 → recordFailure 0 次且 recordSuccess 0 次（中性，不清零）
  //   ③ fail + warn 同现 → 仍只计 1 次
  //   ④ 全部通过 → recordSuccess 1 次
  //   ⑤ 连续 N 次自检失败才 isOpen()===true（N 取 maxConsecutiveFailures 真值）
  if (FOUND.selfCheck && FOUND.checkDecl) {
    const chk = arr(V_('checkDecl'))
    const failItems = chk.filter((c) => chLevel(c) === 'fail')
    const warnItems = chk.filter((c) => chLevel(c) === 'warn')
    if (failItems.length >= 2 && warnItems.length >= 1 && Number.isInteger(breakerMax)) {
      const db = seedIdentity(freshDb())
      // 「全部通过」这一档必须有**真的全绿**基线：§7.5 的 #7（习惯定时器）/ #8（语义索引）在干净库上
      // 本来就是 warn 失败，若不补齐，K-16c 测到的是"warn 中性"而不是"全通过 → recordSuccess"。
      db.prepare('INSERT INTO state_kv (k,v,updated_at) VALUES (?,?,?)').run('habit.timer', 'registered', iso(T0))
      // §7.5 #4（换载体后）：库里有档案（persons.name）时，注入正文必须包含档案关键串，
      // 否则 profile_valid 恒 false，"全通过档"根本造不出来（K-16d 会红）。
      // 这里给一份**真实形状**的稳定锚（与 seedIdentity 的 profile.stable 同源）。
      const INJECTED_ANCHOR = '称呼：阿岚；禁忌：别提旧工作。'
      db.prepare('INSERT INTO state_kv (k,v,updated_at) VALUES (?,?,?)').run('semantic.degraded', '1', iso(T0))
      const baseline = await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR })
      const baselineFails = baseline.error ? [`调用失败:${baseline.error.message}`]
        : baseline.value.items.filter((it) => itemOk(it) !== true).map(itemKey)
      ok('K-16d', baselineFails.length === 0,
        `P-2 夹具自证：「全通过」档必须真的十项全绿，否则 K-16c 测的是别的东西（未通过：${fmt(baselineFails)}）`)
      const spyBreak = () => {
        const s = { failure: 0, success: 0, open: false }
        return {
          __s: s,
          recordFailure() { s.failure += 1; return { ...s } },
          recordSuccess() { s.success += 1; return { ...s } },
          isOpen() { return s.open },
          trip() { s.open = true },
          state() { return { ...s } },
        }
      }
      const faultSet = (items) => Object.fromEntries(items.map((c) => [chKey(c), true]))

      const s1 = spyBreak()
      const r1 = await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: faultSet(failItems.slice(0, 3)), breaker: s1 })
      ok('K-15', !r1.error && s1.__s.failure === 1,
        `P-2「一次自检最多计一次失败」：同时注入 ${Math.min(3, failItems.length)} 个 fail 项，`
        + `breaker 只能收到 1 次 recordFailure（实得 ${fmt(s1.__s.failure)}${r1.error ? `；调用失败 ${r1.error.message}` : ''}）`)

      const s2 = spyBreak()
      const r2 = await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: faultSet(warnItems.slice(0, 1)), breaker: s2 })
      ok('K-16', !r2.error && s2.__s.failure === 0 && s2.__s.success === 0,
        `P-2「只有 warn 失败不计入、也不清零」：recordFailure=${fmt(s2.__s.failure)}、`
        + `recordSuccess=${fmt(s2.__s.success)}（两者都必须为 0）`)

      const s3 = spyBreak()
      const r3 = await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: faultSet([failItems[0], warnItems[0]]), breaker: s3 })
      ok('K-16b', !r3.error && s3.__s.failure === 1 && s3.__s.success === 0,
        `P-2「fail 与 warn 同现仍计一次」：recordFailure=${fmt(s3.__s.failure)}、recordSuccess=${fmt(s3.__s.success)}`)

      const s4 = spyBreak()
      const r4 = await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: {}, breaker: s4 })
      ok('K-16c', !r4.error && s4.__s.failure === 0 && s4.__s.success === 1,
        `P-2「全部通过 → 一次 recordSuccess（归零）」：recordSuccess=${fmt(s4.__s.success)}`)

      // 阈值：连续 N 次自检失败才熔断（N = 实现声明的 maxConsecutiveFailures）
      const bReal = V_('breaker')({ maxConsecutiveFailures: breakerMax, threshold: breakerMax })
      for (let i = 1; i <= breakerMax - 1; i++) {
        await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: faultSet(failItems.slice(0, 2)), breaker: bReal })
      }
      const beforeN = isFn(bReal.isOpen) ? bReal.isOpen() === true : false
      await callSelfCheck({ db, nowMs: T0, body: INJECTED_ANCHOR, faults: faultSet(failItems.slice(0, 2)), breaker: bReal })
      const atN = isFn(bReal.isOpen) ? bReal.isOpen() === true : false
      ok('K-15b', beforeN === false && atN === true,
        `P-2「连续 N 次（N=${breakerMax}）才熔断」：第 N−1 次后 open=${fmt(beforeN)}（应为 false），`
        + `第 N 次后 open=${fmt(atN)}（应为 true）`)
      db.close()
    } else {
      ok('K-15', false, '自检清单缺 fail/warn 项或熔断阈值未声明，P-2 接线不可测', 'impl')
      ok('K-15b', false, '同上', 'impl')
      ok('K-16', false, '同上', 'impl')
      ok('K-16b', false, '同上', 'impl')
      ok('K-16c', false, '同上', 'impl')
    }
  } else {
    ok('K-15', false, '自检清单不可用，P-2 接线不可测', 'impl')
    ok('K-15b', false, '同上', 'impl')
    ok('K-16', false, '同上', 'impl')
    ok('K-16b', false, '同上', 'impl')
    ok('K-16c', false, '同上', 'impl')
  }
}
// ═══════════════════════════ 17. 熔断期间组装不得假装成功（§10.3 失败语义）═══════════════════════════
sec('熔断×组装')

// ── P-1 裁决（方案 B：读可用、写入熔断）──────────────────────────────────
// 合同要点：熔断期间**允许**召回与上下文构建；**禁止**快照主记录与七层明细写入；
// 上下文完整（contextComplete）与持久化状态（snapshotWritten/snapshotId）**分开表达**；
// 不得出现"主记录在、明细缺"的半成品；`degraded:null|false` 不是降级（未知≠合规）。
// 三个夹具：熔断中 / 未熔断 / 熔断中且受保护内容装不下。
if (!A0.normal || !FOUND.breaker || !Number.isInteger(breakerMax)) {
  ok('K-20', false, '熔断器或组装入口不可用，本组不可达', 'impl')
  skipBlock(CUR, '熔断器或组装入口缺失')
} else {
  const mkFixture = () => {
    const db = seedIdentity(freshDb())
    insertMemory(db, { id: 'x1', gist: '组装顺序 ZZT-XQT 要点', detail: '组装顺序 ' + chars(40, '〇') })
    insertMemory(db, { id: 'x2', gist: '组装顺序 ZZT-YQT 要点', detail: '组装顺序 ' + chars(40, '〇') })
    return db
  }
  const openBreaker = () => {
    const b = V_('breaker')({ maxConsecutiveFailures: breakerMax, threshold: breakerMax, nowMs: T0 })
    const w = pick(b, ['runWrite', 'guardWrite', 'call', 'write', 'execute', 'run'])
    for (let i = 1; i <= breakerMax + 1; i++) {
      try { w.call(b, () => { throw new Error('boom') }, { nowMs: T0 }) } catch { /* 预期 */ }
    }
    return b
  }

  // 夹具 A：未熔断（基准；正文与"库内七层齐"都以它为准）
  const dbN = mkFixture()
  const rNormal = await callAssemble(basePayload(dbN))
  // 夹具 B：熔断中（独立库，才能用"库里 0 行"做库侧证据）
  const dbB = mkFixture()
  const rBroken = await callAssemble(basePayload(dbB, { breaker: openBreaker() }))
  // 夹具 C：熔断中且受保护内容装不下（预算 50）
  const dbC = mkFixture()
  const rTight = await callAssemble(basePayload(dbC, { breaker: openBreaker(), available: 50 }))

  if (rNormal.error || rBroken.error || rTight.error) {
    ok('K-20', false, `P-1 夹具组装抛错：${(rNormal.error || rBroken.error || rTight.error).message}`, 'impl')
  } else {
    const rv = rBroken.value
    // 每个字段**各自**断言（禁止用 pick 把多字段塌缩成一个布尔）
    ok('K-20', pick(rv, ['degraded']) === true,
      `P-1 熔断期间组装必须 ` + '`degraded === true`' + `（严格布尔；null/false 都算"未知/未降级"，必须红）`
      + `｜实得 ${fmt(pick(rv, ['degraded']))}`)
    ok('K-20b', pick(rv, ['snapshotWritten']) === false,
      `P-1 ` + '`snapshotWritten === false`' + `（不得写成缺失/undefined）｜实得 ${fmt(pick(rv, ['snapshotWritten']))}`)
    ok('K-20c', pick(rv, ['snapshotId']) === null,
      `P-1 ` + '`snapshotId === null`' + `（不得留半成品 id）｜实得 ${fmt(pick(rv, ['snapshotId']))}`)
    ok('K-20d', pick(rv, ['contextComplete']) === true,
      `P-1 上下文完整性必须与持久化状态**分开表达**：` + '`contextComplete === true`'
      + `｜实得 ${fmt(pick(rv, ['contextComplete']))}`)
    ok('K-20e', resText(rv) === resText(rNormal.value) && (resText(rv) ?? '').length > 0,
      'P-1「读可用」：熔断期间的正文必须与不熔断时**逐字相同**'
      + `（熔断 ${(resText(rv) ?? '').length} 字 vs 正常 ${(resText(rNormal.value) ?? '').length} 字）`)
    // 库侧证据（不看返回值自报）
    const snapRowsB = dbB.prepare('SELECT COUNT(*) AS n FROM context_snapshots').get().n
    const itemRowsB = dbB.prepare('SELECT COUNT(*) AS n FROM context_snapshot_items').get().n
    ok('K-20f', snapRowsB === 0 && itemRowsB === 0,
      `P-1 库侧：熔断期间**零**快照主记录、**零**明细（实得 snapshots=${snapRowsB}、items=${itemRowsB}）`
      + '——不得出现"主记录在、明细缺"的半成品')

    // K-21：阻止原因可读 + 失败计数（7 层）
    ok('K-21', Number(pick(rv, ['snapshotItemFailures'])) === DOC_LAYER_IDS.length,
      `P-1 ` + '`snapshotItemFailures === 7`' + `（七层全被阻止；实得 ${fmt(pick(rv, ['snapshotItemFailures']))}）`)
    eq('K-21b', String(pick(rv, ['snapshotBlockReason']) ?? ''), 'write_circuit_open',
      'P-1 阻止原因必须可读：`snapshotBlockReason === "write_circuit_open"`')
    // 夹具 C：完整性照旧、快照照旧不写（"装不下"不得被当成"可以写半条"）
    ok('K-21c', pick(rTight.value, ['degraded']) === true
      && pick(rTight.value, ['snapshotId']) === null
      && dbC.prepare('SELECT COUNT(*) AS n FROM context_snapshots').get().n === 0,
      'P-1 熔断中且受保护内容装不下时，仍必须降级且**不写快照**（不得因 overflow 就写半条）')

    // 正常路径：必须对称地声明"写了"，且库内七层齐（否则两态不同构，读的人只能猜）
    const rn = rNormal.value
    const sidN = pick(rn, ['snapshotId'])
    ok('K-21d', pick(rn, ['snapshotWritten']) === true,
      `P-1 未熔断的正常路径必须 ` + '`snapshotWritten === true`' + `（与降级路径同构；`
      + `实得 ${fmt(pick(rn, ['snapshotWritten']))}；缺失即说明两态没有对称表达）`)
    const itemsN = sidN ? dbN.prepare('SELECT COUNT(*) AS n FROM context_snapshot_items WHERE snapshot_id = ?').get(sidN).n : -1
    ok('K-21e', typeof sidN === 'string' && sidN.length > 0 && itemsN === DOC_LAYER_IDS.length,
      `P-1 正常路径库内必须七层明细齐全（snapshotId=${fmt(sidN)}，明细 ${fmt(itemsN)} 行）`)
  }
  dbN.close()
  dbB.close()
  dbC.close()
}
// ═══════════════════════════ 18. 单一清单：启动自检 ⇄ /api/diag/boot（静态双向）═══════════════════════════
sec('自检清单单一源')

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (/^(node_modules|\.git|_attic|_backup|_inbox|test|dist|build)$/.test(e.name)) continue
      walkFiles(p, out)
    } else if (/\.(pack|zip|gz|tar|bin)$/i.test(e.name)) {
      // 排除的是**产物**（二进制/归档包），不是"归档目录"：见 T-03b 的分工说明。
      // 注：本函数只收源码扩展名，`.pack` 原本就进不来；这里显式跳过，防止将来放宽扩展名时踩到。
      continue
    } else if (/\.(js|mjs|cjs|ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

if (!FOUND.checkDecl) {
  ok('T-01', false, '自检清单声明缺失，「启动自检与 /api/diag/boot 共用同一份清单」无从核对', 'impl')
  ok('T-02', false, '同上', 'impl')
  ok('T-03', false, '同上', 'impl')
} else {
  // T-01~T-07 的证明等级（P2 修订）：静态扫描只作**辅助证据**——
  //   它证明"字面量/符号出现在哪里"，不证明"运行时真的注册、真的调用、真的消费"。
  //   运行时证据在 T-06c/T-06d（声明 ⇄ runSelfCheck ⇄ diagBoot 的 key 序列）。
  //   T-01 不再要求 key 长度 ≥6（那只是扫描便利条件，会把合法短 key 误判）；
  //   长度过滤只用于**扫描**，不参与判定。
  const allKeys = arr(V_('checkDecl')).map(chKey)
  const keys = allKeys.filter((k) => k.length >= 6)   // 仅扫描用（短 key 的裸文本扫描会误报）
  const files = walkFiles(REPO)
  const content = new Map()
  for (const f of files) {
    try { content.set(f, fs.readFileSync(f, 'utf8')) } catch { /* 忽略不可读 */ }
  }
  const quoted = (k) => [`'${k}'`, `"${k}"`, `\`${k}\``]
  const hitOf = (k) => files.filter((f) => quoted(k).some((q) => (content.get(f) || '').includes(q)))

  ok('T-01', allKeys.length === DOC_CHECKS.length && allKeys.every((k) => k.length > 0)
    && dupsOf(allKeys).length === 0,
    `§7.5 清单项必须有稳定 key 且唯一（**长度不作硬约束**；实得 ${fmt(allKeys)}，重复 ${fmt(dupsOf(allKeys))}）`, 'contract')
  if (keys.length > 0) {
    const hits = new Map(keys.map((k) => [k, hitOf(k)]))
    const emptyKeys = keys.filter((k) => hits.get(k).length === 0)
    ok('T-02', emptyKeys.length === 0,
      `§12.6 #14（**辅助证据**：只证明 key 字面量存在，不证明注册/消费）`
      + `以下 key 在任何源文件里都找不到字面量 ${fmt(emptyKeys)}`)
    // T-03（P2 修订）：旧判据"含 ≥2 个 key 的文件只能有一个"会误判**合法消费者**
    // （消费者在数组/断言里引用多个 key 是正常的）。现在只对"**重新定义**"判红：
    //   定义 = 对象字面量式的 `key: '<key>'`（清单项形状）；引用 = 裸字符串。
    // 而且**按出现次数**判，不按文件数判——同一个文件里重抄一份同样是"第二份定义"。
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const defCount = (txt, k) => (String(txt).match(new RegExp(`key:\\s*['"\`]${escRe(k)}['"\`]`, 'g')) || []).length
    const perFileDefs = new Map(files.map((f) => [f, keys.reduce((a, k) => a + defCount(content.get(f) || '', k), 0)]))
    const definers = [...perFileDefs].filter(([, n]) => n >= 2).map(([f]) => f)
    const totalDefs = [...perFileDefs.values()].reduce((a, b) => a + b, 0)
    ok('T-03', definers.length === 1 && totalDefs === keys.length,
      '§12.6 #14 只允许**一处定义**清单（对象字面量式 `key: \'…\'`）；'
      + `"引用多个 key"的合法消费者不得误红｜定义处 ${definers.length} 个：`
      + `${fmt(definers.map((f) => path.relative(REPO, f)))}；定义出现次数 ${totalDefs}（应为 ${keys.length}，`
      + '多出来的就是第二份定义，哪怕在同一个文件里）')

    // ── T-03b（分工，人类裁决）──────────────────────────────────────────────
    // 排除的应当是**产物**（`*.pack`/`*.zip`…，见 walkFiles），而**不是**"归档目录"：
    //   · 归档里是二进制/文本产物 → 不参与扫描，不误红；
    //   · 归档里放进一份活动代码副本（如旧 `assembly.js`）→ **必须红**，那正是"第二份定义"。
    // 所以这里不看目录名，只看"源码文件是否落在允许的目录里"。
    {
      const srcRel = files.map((f) => path.relative(REPO, f).replace(/\\/g, '/'))
      const outsideCore = srcRel.filter((rel) => !/^(core|test|scripts)\//.test(rel))
      ok('T-03b', outsideCore.length === 0,
        `§12.6 #14 源码只允许出现在 core/（+ test/、scripts/）；其余位置出现源码即视为"活动代码副本"`
        + `｜越界 ${outsideCore.length} 个：${fmt(outsideCore)}`
        + '（产物 `*.pack` 已在 walkFiles 里按扩展名排除，与此条分工不同）')
      // T-03c：允许存在的 scripts/ 不得成为"第二份定义"的藏身处
      const scriptsDefs = files.filter((f) => /[\\/]scripts[\\/]/.test(f))
        .reduce((a, f) => a + keys.reduce((x, k) => x + defCount(content.get(f) || '', k), 0), 0)
      const hasScripts = files.some((f) => /[\\/]scripts[\\/]/.test(f))
      ok('T-03c', scriptsDefs === 0,
        `§12.6 #14 scripts/ 里不得定义自检清单（定义出现 ${scriptsDefs} 次；`
        + `scripts/ ${hasScripts ? '存在' : '当前不存在，本条在它出现时生效'}）`
        + '——T-03b 允许 scripts/ 存在，这条保证它不是放宽后的后门')
    }

    // 诊断端点：提到 diag/boot 的文件分两类——
    //   · 注册/处理它的（必须引用同一入口，且不得自带第二份清单）
    //   · 只是文档锚点（如 pending.js 的 docAnchor，允许出现，但不得含 key 字面量）
    const entryNames = ['runSelfCheck', 'selfCheck', 'SELF_CHECK_ITEMS', 'selfChecks', 'CONTINUITY_CHECKS']
    // 路由判别必须"动词 + 字面路径"同时出现：只写 `.get(id)` 的是 Map，不是路由
    const routeish = /\.(get|post|put|delete|patch|all|use)\s*\(\s*['"`]\//i
    const isRoute = (f) => routeish.test(content.get(f) || '')
      || /register\w*Route|createServer|fastify|\.route\s*\(/.test(content.get(f) || '')
    const mentionsBoot = files.filter((f) => /api\/diag\/boot|diag\/boot/.test(content.get(f) || ''))
    const diagHandlers = mentionsBoot.filter((f) => isRoute(f))
    ok('T-04', diagHandlers.length >= 1,
      `§12.6 #14 / R11「/api/diag/boot」：必须存在注册该端点的文件（**启发式**：动词+字面路径，覆盖不全；`
      + `以运行时证据为准）`
      + `（提到 diag/boot 的文件 ${mentionsBoot.length} 个：${fmt(mentionsBoot.map((f) => path.relative(REPO, f)))}；`
      + `其中像路由的 ${diagHandlers.length} 个）`)
    const diagRefsEntry = diagHandlers.filter((f) => entryNames.some((n) => (content.get(f) || '').includes(n)))
    // A1 新增的 HTTP 挂载层 `core/server.js`：它挂在 `diagBoot`（内部入口）上，而 `diagBoot` **不在**
    // `entryNames` 里（那是自检清单符号，不是入口函数名）。所以只把**这一条路径**精确补进"引用入口"清单，
    // 不把等式放宽成"包含即可"：
    //   · 豁免集只有 `core/server.js` 一个文件（换个文件名/多一个文件仍红）；
    //   · 且它必须**从 `diagBoot` 的定义处 import** 该符号，并且自己**不得定义** `diagBoot`
    //     ——"文中出现 diagBoot 字样"是可伪造的（沙箱实测：把 import 换成
    //     `const diagBoot = () => ({checks:[]})` 后，只查字面量仍会绿，而那正是"另写一份清单"）。
    const ENTRY_DEF_FILE = files.find((f) => /export\s+(async\s+)?function\s+diagBoot\b|export\s+const\s+diagBoot\b/.test(content.get(f) || ''))
    const entryBase = ENTRY_DEF_FILE ? path.basename(ENTRY_DEF_FILE, '.js') : 'assembly'
    const HTTP_DIAG_LAYER = ['core/server.js']
    const relOf = (f) => path.relative(REPO, f)
    const relNormOf = (f) => relOf(f).replace(/\\/g, '/')
    const importsEntryFn = (f) => {
      const txt = content.get(f) || ''
      const importRe = new RegExp(`import\\s*\\{[^}]*\\bdiagBoot\\b[^}]*\\}\\s*from\\s*['"]\\./${entryBase}\\.js['"]`)
      const definesItself = /(export\s+)?(async\s+)?function\s+diagBoot\b|\b(?:const|let|var)\s+diagBoot\s*=/.test(txt)
      return importRe.test(txt) && !definesItself
    }
    const httpLayerRefs = diagHandlers
      .filter((f) => HTTP_DIAG_LAYER.includes(relNormOf(f)))
      .filter(importsEntryFn)
    const refsEntryOrLayer = [...new Set([...diagRefsEntry, ...httpLayerRefs])]
    eq('T-05', refsEntryOrLayer.map(relOf).sort(),
      diagHandlers.map(relOf).sort(),
      '§12.6 #14 诊断端点必须引用同一个自检入口（**辅助证据**：文件里出现入口名 ≠ 真的调用；运行时见 T-06d）'
      + `｜HTTP 挂载层按"从 ${entryBase}.js import diagBoot 且不自造同名函数"计`
      + `（唯一豁免路径 ${fmt(HTTP_DIAG_LAYER)}；自造一份实现 → 本条仍红）`)
    const diagWithCopy = mentionsBoot.filter((f) => keys.filter((k) => hits.get(k).some((x) => x === f)).length >= 2)
    ok('T-06', diagWithCopy.length === 0,
      `§12.6 #14 反向：提到 diag/boot 的文件**不得**自带第二份清单（违规：${fmt(diagWithCopy.map((f) => path.relative(REPO, f)))}）`)
    // 「共用」的最低证据：入口符号至少出现在 2 个文件（定义处 + 至少一个消费者）
    const entryFiles = files.filter((f) => entryNames.some((n) => (content.get(f) || '').includes(n)))
    ok('T-07', entryFiles.length >= 2,
      `§12.6 #14「共用」的**辅助**证据：入口符号出现在 ≥2 个文件（定义 + 消费者）；`
      + `注意"符号出现两处"≠"真的调用"，运行时证据见 T-06d｜`
      + `实得 ${entryFiles.length}：${fmt(entryFiles.map((f) => path.relative(REPO, f)))}`)

    // ── T-06b（P2 修订）：「同一权威来源」而不是「同一对象引用」────────────────
    // 对象引用相同只是其中一种实现方式；工厂从同一权威清单派生（新数组、同 key 序列）也应放行。
    // 但"另立第二份规则集"（key 序列与声明不符）必须红——否则"共用"这件事就无从证明。
    const selfCheckish = []
    for (const { name: modName, mod } of MODS) {
      for (const [sym, val] of Object.entries(mod)) {
        if (!Array.isArray(val) || val.length !== DOC_CHECKS.length) continue
        const looksLikeCheckList = val.every((it) => isObj(it)
          && (chLevel(it) === 'fail' || chLevel(it) === 'warn'))
        if (looksLikeCheckList) selfCheckish.push({ modName, sym, value: val })
      }
    }
    const offSource = selfCheckish.filter((x) => JSON.stringify(x.value.map(chKey)) !== JSON.stringify(allKeys))
    ok('T-06b', selfCheckish.length > 0 && offSource.length === 0,
      `§12.6 #14「共用同一份清单」= **同一权威来源**（key 序列与声明逐项一致即可；`
      + `引用相同只是其中一种实现方式，工厂派生也放行）｜清单式导出 ${selfCheckish.length} 个，`
      + `与声明不同源 ${offSource.length} 个`
      + (offSource.length ? `（不同源：${fmt(offSource.map((x) => `${x.modName}.${x.sym}`))}）` : ''))

    // ── T-06e / T-06e2 / T-06e3（人类：补"顺序"这一格）─────────────────────────
    // T-06b 已经是**序列**比较（`JSON.stringify(list.map(chKey))`），不是集合比较；
    // 但它比的是"导出 vs 声明"——**声明本身被换序**时两边一起反，T-06b 仍然绿。
    // 所以这里补三条**与文档对齐**的顺序断言（§7.5 表格的 # 1..10 就是唯一权威顺序）：
    //   T-06e  ：声明数组的 `no` 顺序必须逐项 = 文档 # 顺序
    //   T-06e2 ：声明必须覆盖文档全部 #（缺任何一项，# 序列就无从对齐）
    //   T-06e3 ：运行时 key 序列必须 = **按文档 # 排序后**的声明序列（不是"与声明数组顺序一致"）
    {
      const declArr = arr(V_('checkDecl'))
      const declNoSeq = declArr.map(chNo)
      const docNoSeq = DOC_CHECKS.map((c) => c.n)
      eq('T-06e', declNoSeq, docNoSeq,
        '§7.5 清单的**声明顺序**必须逐项等于文档表格的 # 顺序（1..10）——换序同样是"第二份规则集"；'
        + '（T-06b 只比"导出 vs 声明"，两边一起反它看不出来；本条比"声明 vs 文档"）')
      const keyByNo = new Map(declArr.map((c) => [chNo(c), chKey(c)]))
      const docOrderedKeys = docNoSeq.map((n) => keyByNo.get(n))
      ok('T-06e2', docNoSeq.every((n) => typeof keyByNo.get(n) === 'string' && keyByNo.get(n).length > 0),
        `§7.5 声明必须覆盖文档全部 ${docNoSeq.length} 个 # 且各有 key`
        + `（缺：${fmt(docNoSeq.filter((n) => !keyByNo.has(n)))}）`, 'contract')
      if (has('selfCheck')) {
        const dbT2 = seedIdentity(freshDb())
        const rt2 = await callSelfCheck({ db: dbT2, nowMs: T0 })
        dbT2.close()
        const rtSeq = rt2.error ? [`调用失败:${rt2.error.message}`] : rt2.value.items.map(itemKey)
        eq('T-06e3', rtSeq, docOrderedKeys,
          '§7.5 运行时自检的 key 序列必须等于**按文档 # 排序**的声明序列（不是"与声明数组顺序一致"）'
          + '——声明被反转时这条会红，而 T-06c 不会')
      } else {
        ok('T-06e3', false, '自检入口缺失，运行时顺序不可核对', 'impl')
      }
    }

    // ── T-06c：运行时也必须同源（声明 ⇄ runSelfCheck ⇄ diagBoot 三条 key 序列逐项相等）──
    if (!has('selfCheck')) {
      ok('T-06c', false, '自检入口缺失，运行时同源不可核对', 'impl')
    } else {
      const dbT = seedIdentity(freshDb())
      const rt = await callSelfCheck({ db: dbT, nowMs: T0 })
      const rtKeys = rt.error ? [] : rt.value.items.map(itemKey)
      const declKeys = arr(V_('checkDecl')).map(chKey)
      eq('T-06c', rtKeys, declKeys,
        '§7.5 运行时自检的 key 序列必须逐项等于声明（防"引用相同但被就地改写/顺序被重排"）')
      if (has('diagBoot')) {
        let boot
        try {
          boot = V_('diagBoot')({ db: dbT, nowMs: T0 })
          if (boot && typeof boot.then === 'function') boot = await boot
        } catch (e) { boot = { __err: e } }
        const bootChecks = arr(pick(boot, ['checks', 'items', 'selfCheck', 'results']))
        eq('T-06d', bootChecks.map(itemKey), rtKeys,
          `§12.6 #14 运行时证据：诊断**内部入口**（diagBoot）返回的 key 序列必须与启动自检逐项相等`
          + `（diagBoot 实得 ${fmt(boot && boot.__err ? String(boot.__err.message) : bootChecks.length)} 项）`
          + '⚠ HTTP 集成（`GET /api/diag/boot` 的状态码 / 鉴权 / JSON schema / 是否绕过统一入口）**未做、未验证**：'
          + '本仓库没有 HTTP 服务器；本条只证明"内部入口同源"，不声称路由可用')
      } else {
        ok('T-06d', false,
          '§12.6 #14 文档要求"启动自检与 /api/diag/boot 共用同一份清单"，实现必须提供可调用的 ' 
          + '诊断入口（diagBoot 等）以便运行时核对；仅靠静态扫描无法证明同源', 'contract')
      }
      dbT.close()
    }
  }
}

// ═══════════════════════════ 19. 报告（passed / failed / executed / skipped / coverage）═══════════════════════════
// 人类 §19：**禁止"跳过很多但 0 失败 = 全通过"**。所以报告分四栏，并在有未执行块时显式告警。
const executed = R.pass + R.fail
const skippedBlocks = SKIPPED.length
const executedBlocks = Object.keys(R.secs).filter((k) => R.secs[k].pass + R.secs[k].fail > 0).length
const plannedBlocks = Object.keys(R.secs).length
const byCls = R.rows.reduce((m, r) => { m[r.cls] = (m[r.cls] || 0) + 1; return m }, {})

console.log('')
console.log('第 5 批判据（§7.4 组装 11 步 + CUT-P0..P5 + §7.5 自检 10 项与写入熔断）')
console.log(`文档：${DOC.path}`)
console.log(`core 模块：${MODS.length} 个可载入${IMPORT_FAILS.length ? `（${IMPORT_FAILS.length} 个载入失败：${fmt(IMPORT_FAILS.map((x) => x.file))}）` : ''}`)
console.log(`实现入口：${implReady}/${Object.keys(SYM).length} 个符号可用`
  + (implReady ? '' : '（批 5 实现尚未落地，行为类断言整块不可达属预期）'))
console.log('')
for (const [name, v] of Object.entries(R.secs)) {
  console.log(`  ${name.padEnd(18)} ${String(v.pass).padStart(3)} 通过 / ${String(v.fail).padStart(3)} 失败`)
}
console.log('')
console.log(`统计：passed=${R.pass}  failed=${R.fail}  executed=${executed}  `
  + `blocks=${plannedBlocks}(执行 ${executedBlocks})  skippedBlocks=${skippedBlocks}`
  + '  coverage=按块计（断言级覆盖率无法静态计算，故不虚报百分比）')
if (skippedBlocks) {
  console.log('')
  console.log(`⚠ 有 ${skippedBlocks} 个行为块**未执行**（见下）——不得把"0 失败"读成"全通过"。`)
  console.log(`不可达块（${skippedBlocks} 个）：`)
  for (const s of SKIPPED) console.log(`  ⏸ ${s.name}：${s.why}`)
}
if (R.rows.length) {
  console.log('')
  console.log(`失败分类：${Object.entries(byCls).map(([k, v]) => `${k}=${v}`).join('  ')}`)
  console.log('失败清单：')
  for (const r of R.rows) console.log(`  ✗ [${r.cls}] ${r.id} ${r.msg}`)
}
console.log('')
console.log(`结果：${R.pass} 通过 / ${R.fail} 失败`
  + (skippedBlocks ? `（另有 ${skippedBlocks} 块未执行）` : ''))
process.exit(R.fail ? 1 : 0)
