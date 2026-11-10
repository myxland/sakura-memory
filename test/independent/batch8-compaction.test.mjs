#!/usr/bin/env node
/**
 * batch8-compaction.test.mjs —— 补课批判据（第 8 批）
 *
 * 范围（审核 `docs/final-audit.md` 的任务清单）：
 *   A. §7.6 压缩协同与生命周期（审核 G-11：实现与判据双侧 grep 全 0）
 *      A1 水位 35% / 60% / 80% 的触发条件与动作（35 异步 / 60 异步 / 80 **同步**）
 *      A2 压缩四步顺序不可反：① 抽干编码 → ② 瘦身（+ref_id）→ ③ 摘要（≤400 字，最近 2 轮原文）→ ④ 重注入（≤200 字）
 *      A3 必须保留清单 5 项；关键 quote ≤3
 *      A4 二次压缩最多 2 层；第 3 层改日叙事重建
 *      A5 证据外置：素材本体不进上下文，只进抽取结果 + ref_id
 *      A6 `[未决]` 宿主压缩边界 —— **只要求实现显式声明**（文档未定，不发明期望值）
 *   B. §12.6 文档自洽 + §15 未决登记（审核称 24 项只落地 12 项）
 *      B7 §12.6 #23 未决清单覆盖（正文 `[未决]` ↔ §15 ↔ pending.js / doc-ambiguities.md）
 *      B8 §12.6 #21 表格结构 / #22 补丁编号唯一 / #2 P0–P7 = 8
 *      B9 §15 编号自洽（15.A 写"11 条"实列 12 行；15.B 又从 12 起 → 撞号）
 *      B10 §12.6 #24「项数自洽」在文档自身失守 → 判据必须**显式登记**该事实
 *
 * 写法纪律（前 7 批沉淀）落到本文件的落点：
 *   #1 期望值来自文档       —— §7.6 的 35/60/80、400/200/2/3/2 全部从 doc:1152-1166 解析，不写死
 *   #2/#20 双向             —— 文档↔声明、声明↔行为、观察到的文档缺陷↔登记表，两向都断言
 *   #3 单向是最顽固漏洞     —— 水位三档既断"该触发"也断"不该触发"（0.3499 / 0.5999 / 0.7999 / 0.10）
 *   #4 数组：排序逐元素+无重复+类型
 *   #7 每条守卫配反向对照   —— 未到水位 → null；空载荷 → 不触发；空输入 → 空输出
 *   #8 夹具别让分支不可达   —— 三档必须都可达；layer=3 必须真的走到日叙事分支
 *   #9 声明必须有行为锚     —— 声明↔纯函数↔管线三处对齐，且断言"有生产接线或已登记待批"
 *   #10 不依赖墙钟          —— 时间全部由载荷传入（idleHours / hourOfDay / 层号）
 *   #11 同常量重复用聚合    —— every + 违规者清单
 *   #12 文档未定义不发明    —— 宿主边界只断言"显式声明"+ 与文档 `[未决]` 双向一致
 *   #13 自带计数            —— 末尾 `结果：N 通过 / M 失败`，失败 exit(1)
 *   #15 白名单从文档反推    —— "带计数的标题"集合从文档扫出来，不手工列
 *   #18 同一语义一个来源    —— 水位/步骤/限额声明必须唯一
 *   #21 逃生舱禁令          —— capQuotes 的调用方可放大上限 → 仍须 ≤3
 *   #23 差分优先            —— 80 同步 vs 60/35 异步、短输入不补齐、层 2 vs 层 3
 *   #24 名额守恒            —— 5 项保留 / 3 档 / 4 步 / 5 个数值限额
 *   #25 反向对照必须存在    —— 文档检查器全部先在合成坏样本上证明"能红"
 *   #26 多条早退支分别打到  —— 巩固窗口两支（≥3h 与 02:00–05:00）各一条
 *   #29 一个语义 N 个入口   —— waterLevelOf(0.35) 与 (35) 两个入口各一条
 *
 * ── v49 教训：**同一份事实，两个判据各算一遍 = 两份真源** ────────────────────
 * 症状：`core-contract` 与本办法都在算"文档自身失守点"，一个算出 1 条、一个算出 4 条，
 *       两边都写 `setEq`，**居然都绿** —— 因为两边的**集合定义不同**，而 `setEq` 只跟
 *       自己那份比。断言"集合相等"并不构成一致性，它只是把各自的定义钉死了。
 * 处置：**推导只留在一处，登记只留一份**。
 *   · 推导（从文档实测，规则 A/B/C/D）在本文件 B-5 段，代码可复核；
 *   · 登记只有 `next/core/pending.js` 的 `DOC_SELF_INCONSISTENCIES` 一份，本文件只读；
 *   · 两边严格相等 ⇒ 文档修好一条 → 红；有人偷偷加登记 → 红。
 * 推广：凡"某事实必须与某清单一致"的检查，先问**这份清单是不是唯一的一份**；
 *       多处各写一份清单，等于多处各自与自己一致。
 *
 * 只读：本文件不修改 `next/core/` 任何内容，也不改其它判据。
  * 断言 id 前缀 = A-DOC/B（已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

// ════════════════════════════════════════════════════════════════
// 0. 计数骨架（#13）
// ════════════════════════════════════════════════════════════════
let pass = 0
let SEC = '(init)'
const fails = []
const secStats = new Map()

function section(name) {
  SEC = name
  if (!secStats.has(name)) secStats.set(name, { p: 0, f: 0 })
}
function show(v) {
  try { return JSON.stringify(v) } catch { return String(v) }
}
function ok(cond, id, msg) {
  const s = secStats.get(SEC) || { p: 0, f: 0 }
  if (cond) { pass++; s.p++ } else { fails.push(`${id} — ${msg}`); s.f++ }
  secStats.set(SEC, s)
  return !!cond
}
function eq(actual, expected, id, msg) {
  return ok(Object.is(actual, expected), id, `${msg}（期望 ${show(expected)}，实得 ${show(actual)}）`)
}
function arrEq(actual, expected, id, msg) {
  const A = Array.isArray(actual) ? actual : []
  const B = Array.isArray(expected) ? expected : []
  const same = A.length === B.length && A.every((x, i) => Object.is(x, B[i]))
  return ok(same, id, `${msg}（期望 ${show(B)}，实得 ${show(A)}）`)
}
/** 集合相等；顺带断"无重复"（#4） */
function setEq(actual, expected, id, msg) {
  const A0 = Array.isArray(actual) ? actual : []
  const B0 = Array.isArray(expected) ? expected : []
  const key = (x) => `${typeof x}:${String(x)}`
  const A = [...new Set(A0.map(key))].sort()
  const B = [...new Set(B0.map(key))].sort()
  const dup = A0.length !== A.length
  const same = A.length === B.length && A.every((x, i) => x === B[i])
  return ok(same && !dup, id, `${msg}（期望集合 ${show(B0)}，实得 ${show(A0)}${dup ? '；实得含重复' : ''}${same ? '' : '；集合不等'}）`)
}
/** 聚合式全称断言：违规者清单（#11） */
function everyOf(list, fn, id, msg) {
  const arr = Array.isArray(list) ? list : []
  const bad = arr.filter((x) => !fn(x))
  return ok(bad.length === 0, id, `${msg}（检查 ${arr.length} 条，违规 ${bad.length} 条：${show(bad.slice(0, 8))}）`)
}
/** 依赖函数的行为断言：函数缺失时该条自身判红，而不是静默跳过（#3 单向漏洞） */
function withFn(fn, id, msg, body) {
  if (typeof fn !== 'function') return ok(false, id, `${msg} —— 前置函数缺失，无法验证`)
  try { return body(fn) } catch (e) { return ok(false, id, `${msg} —— 调用抛错：${e && e.message}`) }
}
function num(v) { return typeof v === 'number' ? v : Number(v) }

// ════════════════════════════════════════════════════════════════
// 1. 路径与文档装载
// ════════════════════════════════════════════════════════════════
const HERE = path.dirname(fileURLToPath(import.meta.url))          // …/mind-persona/next/test/independent
const CORE = path.resolve(HERE, '../../core')                       // …/mind-persona/next/core
const ROOT = path.resolve(HERE, '../../../..')                      // …/DshMemory
const DOC_NAME = `心智系统-总体设计-${PINNED_DOC_VERSION}.md` // 期望值来自 _doc.mjs 的 pin，不写死版本号
const DOC_PATH = loadPinnedDoc().path

section('0 装载与版本钉')

if (!DOC_PATH) {
  console.error(`致命：找不到设计文档 ${DOC_NAME}（尝试 ${path.join(ROOT, DOC_NAME)}）`)
  process.exit(1)
}
const DOC_RAW = fs.readFileSync(DOC_PATH, 'utf8').replace(/^\uFEFF/, '')
const DOC = DOC_RAW.split(/\r?\n/)
const DOC_LINES_1 = DOC.map((l, i) => ({ n: i + 1, t: l }))

ok(path.basename(DOC_PATH) === DOC_NAME, 'B0-01', `设计文档必须是钉死的 ${DOC_NAME}`)
// 版本钉必须落在**文档自己声明的版本格**上（`| 版本 | **vX.Y.Z**（…）|`），而不是"前 20 行里
// 出现过这个字符串"：v3.2.8 的版本格里写着"在 v3.2.7 基础上追加 R8-2"，用 includes 判 v3.2.7
// 会因为"旧版本号被引用"而**假绿**（实测：切锚后 /v3\.2\.7/ 仍命中）。故改为①从**文件名**取版本号、
// ②从版本格取**首段**版本号，两者都必须与 `_doc.mjs` 的 pin **逐字相等**——任一处漂移都红。
const VERSION_FROM_NAME = (DOC_NAME.match(/v\d+\.\d+\.\d+/) || [null])[0]
const DECLARED_VERSION = (DOC.slice(0, 20).find((l) => /^\|\s*版本\s*\|/.test(l)) || '').replace(/\*/g, '')
const DECLARED_VERSION_NO = (DECLARED_VERSION.match(/v\d+\.\d+\.\d+/) || [null])[0]
ok(VERSION_FROM_NAME === PINNED_DOC_VERSION && DECLARED_VERSION_NO === PINNED_DOC_VERSION, 'B0-02',
  `文档版本格必须声明与文件名逐字一致的 ${PINNED_DOC_VERSION}（版本钉不得漂移）；`
  + `实测 文件名=${JSON.stringify(VERSION_FROM_NAME)}、版本格=${JSON.stringify(DECLARED_VERSION)}`)
for (const [id, re, label] of [
  ['B0-03', /^### 7\.6 /m, '§7.6'],
  ['B0-04', /^### 12\.6 /m, '§12.6'],
  ['B0-05', /^## 15\. /m, '§15'],
  ['B0-06', /^## 16\. /m, '§16'],
]) ok(re.test(DOC_RAW), id, `文档必须仍含 ${label} 小节（判据的解析锚点）`)

// ════════════════════════════════════════════════════════════════
// 2. 文档解析基础设施
// ════════════════════════════════════════════════════════════════
/** 围栏（```）掩码：代码块里的 `|` 行不是表格行 */
function fenceMask(lines) {
  const mask = new Array(lines.length).fill(false)
  let inF = false
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) { inF = !inF; mask[i] = true; continue }
    mask[i] = inF
  }
  return mask
}
const FENCE = fenceMask(DOC)

function isTableRowAt(i) {
  return i >= 0 && i < DOC.length && !FENCE[i] && /^\s*\|/.test(DOC[i])
}
/** 表格行 → 单元格数组 */
function cells(row) {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim())
}
const isSepRow = (row) => /^\s*\|[\s:|-]+\|\s*$/.test(row)

/** 把一段行按"连续表格行"切成多张表（一块里可能有多张表，必须分开数 —— #8） */
function splitTables(blockLines) {
  const tables = []
  let cur = null
  for (const l of blockLines) {
    if (/^\s*\|/.test(l)) {
      if (!cur) { cur = { rows: [] }; tables.push(cur) }
      cur.rows.push(l)
    } else cur = null
  }
  return tables
}
/** 一张表的"数据行"（去掉分隔行与表头行） */
function tableDataRows(table) {
  const rows = table.rows.filter((l) => !isSepRow(l))
  return rows.slice(1)
}
/** 章节切片：从 headRe 命中的行到 endRe 命中的下一行（不含），0 基 */
function sectionIdx(headRe, endRe) {
  let a = -1
  for (let i = 0; i < DOC.length; i++) if (headRe.test(DOC[i])) { a = i; break }
  if (a < 0) return null
  let b = DOC.length
  if (endRe) for (let i = a + 1; i < DOC.length; i++) if (endRe.test(DOC[i])) { b = i; break }
  return { a, b, lines: DOC.slice(a, b) }
}
function sectionText(headRe, endRe) {
  const s = sectionIdx(headRe, endRe)
  return s ? s.lines.join('\n') : ''
}
function firstMatch(text, re) {
  const m = text.match(re)
  return m ? Number(m[1]) : null
}

// ════════════════════════════════════════════════════════════════
// 3. 实现侧装载（语义发现，不硬编码导出名）
// ════════════════════════════════════════════════════════════════
const CORE_FILES = fs.readdirSync(CORE).filter((f) => f.endsWith('.js'))
/** 按"源码里带 §7.6 词汇"筛出候选模块，再 import —— 不把 28 个模块全 import 引副作用 */
const CAND = []
const IMPORT_ERRORS = []
for (const f of CORE_FILES) {
  const src = fs.readFileSync(path.join(CORE, f), 'utf8')
  if (/§7\.6|水位|预沉淀|强制压缩|重注入/.test(src)) CAND.push({ file: f, src })
}
const MODS = new Map()
for (const c of CAND) {
  try { MODS.set(c.file, await import(pathToFileURL(path.join(CORE, c.file)).href)) }
  catch (e) { IMPORT_ERRORS.push(`${c.file}: ${e && e.message}`) }
}
const CAND_NAMES = CAND.map((c) => c.file)
const SRC_ALL = CAND.map((c) => c.src).join('\n')

const EXPORTS = []
for (const [file, ns] of MODS) {
  for (const [name, value] of Object.entries(ns)) EXPORTS.push({ file, name, value })
}
/**
 * 全量导出表：§7.6 的**声明发现**只在候选模块里找（上面的 CAND），
 * 但"必须保留清单"这类**唯一性**断言必须跨全部 core 模块扫 —— 否则
 * "在别的模块里再复制一份同样的 5 项清单"会看不见（#18 同一语义只能一个来源）。
 */
const ALL_IMPORT_ERRORS = []
const ALL_EXPORTS = []
for (const f of CORE_FILES) {
  let ns
  try { ns = await import(pathToFileURL(path.join(CORE, f)).href) }
  catch (e) { ALL_IMPORT_ERRORS.push(`${f}: ${e && e.message}`); continue }
  for (const [name, value] of Object.entries(ns)) ALL_EXPORTS.push({ file: f, name, value })
}
const FN = (re) => {
  const e = EXPORTS.find((x) => typeof x.value === 'function' && re.test(x.name))
  return e ? e.value : null
}
const FN_NAME = (re) => {
  const e = EXPORTS.find((x) => typeof x.value === 'function' && re.test(x.name))
  return e ? `${e.file}#${e.name}` : null
}
// 水位声明：3 条、每条带数值 pct —— 形状发现（#12 不发明名字）
const WATER_DECLS = EXPORTS.filter((e) => Array.isArray(e.value) && e.value.length === 3 &&
  e.value.every((o) => o && typeof o === 'object' && Number.isFinite(Number(o.pct))))
// 步骤声明：4 条、带序号与名字
const STEP_DECLS = EXPORTS.filter((e) => Array.isArray(e.value) && e.value.length === 4 &&
  e.value.every((o) => o && typeof o === 'object' && ('no' in o || 'step' in o) && 'name' in o))
// 限额声明：纯对象里同时出现 400 / 200 / 3 三个数（形状发现）
const LIMIT_DECLS = EXPORTS.filter((e) => {
  const v = e.value
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const nums = Object.values(v).filter((x) => typeof x === 'number')
  return nums.includes(400) && nums.includes(200) && nums.includes(3)
})
// 必须保留清单（§7.6 的 5 项）—— 两条收窄的判定，缺一不可：
//   ① 名字带 KEEP（MUST_KEEP / KEEP_LIST / 保留清单…）
//   ② 或 内容与文档五概念**双射**（这样"别处复制一份同样的 5 项"仍会被算成第二个来源）
// 反面教材：`dlcm.js#TAIL_SEGMENTS` 也是 5 个字符串（§7.3 的每轮可变段名，task/overview/…），
//   它与 §7.6 的必须保留清单**不是一回事**；只按"5 个字符串"的形状发现会误报（v41 修复）。
const KEEP_CONCEPTS = [
  { id: 'recent_raw_turns', re: /recent|raw|turn|最近.*轮|原文/i },
  { id: 'open_tasks_and_promises', re: /task|promise|todo|未完成|承诺/i },
  { id: 'session_new_facts', re: /fact|gist|新增|事实/i },
  { id: 'open_questions', re: /question|未决问题/i },
  { id: 'key_quotes', re: /quote|引/i },
]
/** 5 项字符串且与文档五概念一一对应（每个概念命中 1 项、每项只命中 1 概念） */
function keepBijective(arr) {
  if (!Array.isArray(arr) || arr.length !== KEEP_CONCEPTS.length) return false
  if (!arr.every((x) => typeof x === 'string')) return false
  const matrix = KEEP_CONCEPTS.map((c) => arr.map((k) => c.re.test(k)))
  return matrix.every((row) => row.filter(Boolean).length === 1) &&
    KEEP_CONCEPTS.map((_, j) => matrix.filter((row) => row[j]).length).every((n) => n === 1)
}
/** §7.6 必须保留清单的判别式（判据自用；下面 A-DECL-24/25 会对它做正反自查） */
function isKeepDeclLike(name, value) {
  if (/KEEP|保留/i.test(String(name))) return true
  return keepBijective(value)
}
const KEEP_DECLS = ALL_EXPORTS.filter((e) => isKeepDeclLike(e.name, e.value) &&
  Array.isArray(e.value) && e.value.every((x) => typeof x === 'string'))
// 宿主边界声明：同时有"插件职责"和"宿主职责"两个数组
const HOST_DECLS = EXPORTS.filter((e) => {
  const v = e.value
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const arrs = Object.entries(v).filter(([, x]) => Array.isArray(x))
  const hasPlugin = arrs.some(([k]) => /plugin|插件/i.test(k))
  const hasHost = arrs.some(([k]) => /host|宿主/i.test(k))
  return hasPlugin && hasHost
})

const W = WATER_DECLS[0] ? WATER_DECLS[0].value : []
const STEP = STEP_DECLS[0] ? STEP_DECLS[0].value : []
const LIM = LIMIT_DECLS[0] ? LIMIT_DECLS[0].value : {}
const KEEP = KEEP_DECLS[0] ? KEEP_DECLS[0].value : []
const HOST = HOST_DECLS[0] ? HOST_DECLS[0].value : {}

const waterLevelOf = FN(/water.*level|level.*water|watermark/i)
const planFn = FN(/^plan.*compact|compact.*plan|^planCompaction/i) || FN(/^plan/i)
const layerFn = FN(/^layer/i)
const extFn = FN(/externali[sz]e/i)
const sumFn = FN(/summary/i)
const reinjFn = FN(/reinject/i)
const quoteFn = FN(/quote/i)
const idleFn = FN(/consolidat|idle|window/i)

// ════════════════════════════════════════════════════════════════
// A-1. §7.6 文档事实（期望值来源，全部解析）
// ════════════════════════════════════════════════════════════════
section('A-1 §7.6 文档事实')

const S76 = sectionIdx(/^### 7\.6 /, /^## 8\./)
ok(!!S76, 'A-DOC-01', '§7.6「压缩协同与生命周期」必须存在（本判据的解析锚点）')
const B76 = S76 ? S76.lines : []
const T76 = splitTables(B76)
const ROWS76 = T76.length ? tableDataRows(T76[0]) : []

// 时间点表恰好三行（每回合结束 / 水位 / 空闲）
eq(ROWS76.length, 3, 'A-DOC-02', '§7.6 时间点表必须有 3 行（每回合结束 / 水位 / 空闲≥3h 或 02:00–05:00）')

// 水位行：35% / 60% / 80% 与 同步性
const waterRow = ROWS76.find((r) => /水位/.test(r))
const waterCells = waterRow ? cells(waterRow) : []
const DOC_WATER_PCTS = [...(waterCells[0] || '').matchAll(/(\d+)\s*%/g)].map((m) => Number(m[1]))
arrEq(DOC_WATER_PCTS, [35, 60, 80], 'A-DOC-03', '§7.6 水位必须是三个升序档 35% / 60% / 80%')
const DOC_WATER_ACTIONS = (waterCells[1] || '').split('→').map((s) => s.trim()).filter(Boolean)
arrEq(DOC_WATER_ACTIONS, ['预沉淀', '瘦身', '强制压缩'], 'A-DOC-04', '§7.6 三档动作必须是 预沉淀 → 瘦身 → 强制压缩（顺序即升级方向）')
const DOC_WATER_SYNC = [...(waterCells[2] || '').matchAll(/(\d+)\s*%\s*(异步|同步)/g)]
  .map((m) => ({ pct: Number(m[1]), sync: m[2] === '同步' }))
arrEq(DOC_WATER_SYNC.map((x) => x.pct), [35, 60, 80], 'A-DOC-05', '§7.6 同步性列必须逐档点名 35/60/80（不得只写"异步/同步"两个词）')
arrEq(DOC_WATER_SYNC.map((x) => x.sync), [false, false, true], 'A-DOC-06', '§7.6 只有 80% 档是**同步**，35% / 60% 必须异步')

// 压缩四步（顺序）
const stepLine = B76.find((l) => /压缩四步/.test(l)) || ''
const DOC_STEPS = [...stepLine.matchAll(/[①②③④]\s*([^（→，。]+)/g)].map((m) => m[1].trim())
arrEq(DOC_STEPS, ['抽干编码', '瘦身', '摘要', '重注入'], 'A-DOC-07', '§7.6 压缩四步必须按 ① 抽干编码 → ② 瘦身 → ③ 摘要 → ④ 重注入 的次序书写（顺序不能反）')

// 尺寸与层数（全部从文档解析，不写死）
const DOC_SIZES = [...stepLine.matchAll(/≤\s*(\d+)\s*字/g)].map((m) => Number(m[1]))
const DOC_SUMMARY_MAX = DOC_SIZES[0] ?? null
const DOC_REINJECT_MAX = DOC_SIZES[1] ?? null
eq(DOC_SUMMARY_MAX, 400, 'A-DOC-08', '§7.6 ③ 摘要上限必须是 400 字')
eq(DOC_REINJECT_MAX, 200, 'A-DOC-09', '§7.6 ④ 重注入快照上限必须是 200 字')
const DOC_KEEP_TURNS = firstMatch(stepLine, /保留最近\s*(\d+)\s*轮原文/)
eq(DOC_KEEP_TURNS, 2, 'A-DOC-10', '§7.6 ③ 必须保留最近 2 轮原文')
const B76TEXT = B76.join('\n')
const DOC_QUOTE_MAX = firstMatch(B76TEXT, /关键\s*quote\s*≤\s*(\d+)\s*条/)
eq(DOC_QUOTE_MAX, 3, 'A-DOC-11', '§7.6 必须保留清单里关键 quote ≤3 条')
const DOC_MAX_LAYERS = firstMatch(B76TEXT, /二次压缩最多\s*(\d+)\s*层/)
eq(DOC_MAX_LAYERS, 2, 'A-DOC-12', '§7.6 二次压缩最多 2 层')
const DOC_LAYER3 = firstMatch(B76TEXT, /第\s*(\d+)\s*层改用日叙事重建/)
eq(DOC_LAYER3, 3, 'A-DOC-13', '§7.6 第 3 层改用日叙事重建（层号必须显式）')

// 必须保留清单 5 项
const keepLine = B76.find((l) => /必须保留/.test(l)) || ''
const DOC_KEEP_ITEMS = (keepLine.split('必须保留')[1] || '').replace(/[：:。]/g, '').split('/').map((s) => s.trim()).filter(Boolean)
eq(DOC_KEEP_ITEMS.length, 5, 'A-DOC-14', '§7.6「必须保留」必须恰好 5 项（最近2轮原文/未完成任务与承诺/新增事实 gist/未决问题/关键 quote≤3）')
ok(/ref_id/.test(B76TEXT), 'A-DOC-15', '§7.6 证据外置必须点名 `ref_id`（素材本体不进上下文）')
ok(/degraded/.test(B76TEXT), 'A-DOC-16', '§7.6 `[未决]` 宿主边界必须在 diag 标 `degraded`')

// 宿主边界的职责划分（插件 3 项 / 宿主 1 项）
const hostLine = B76.find((l) => /宿主压缩的边界/.test(l)) || ''
const hostSegs = hostLine.split('；')
const pluginDutySeg = hostSegs.find((s) => /插件负责/.test(s)) || ''
const hostDutySeg = hostSegs.find((s) => /宿主负责/.test(s)) || ''
const DOC_PLUGIN_DUTIES = (pluginDutySeg.split('插件负责')[1] || '').split('、').map((s) => s.trim()).filter(Boolean)
const DOC_HOST_DUTIES = (hostDutySeg.split('宿主负责')[1] || '').split('、').map((s) => s.trim()).filter(Boolean)
eq(DOC_PLUGIN_DUTIES.length, 3, 'A-DOC-17', '§7.6 插件职责必须是 3 项（判定水位 / 产出要压缩的部分清单 / 压缩后重注入）')
eq(DOC_HOST_DUTIES.length, 1, 'A-DOC-18', '§7.6 宿主职责必须点名 1 项（实际执行）')

// 巩固窗口（第二/三行）
const idleRow = ROWS76.find((r) => /空闲/.test(r)) || ''
const DOC_IDLE_HOURS = firstMatch(idleRow, /≥\s*(\d+)\s*h/)
const night = idleRow.match(/(\d{2}):\d{2}\s*[–-]\s*(\d{2}):\d{2}/)
eq(DOC_IDLE_HOURS, 3, 'A-DOC-19', '§7.6 巩固窗口：空闲 ≥3h')
arrEq(night ? [Number(night[1]), Number(night[2])] : [], [2, 5], 'A-DOC-20', '§7.6 巩固窗口：02:00–05:00')

// ════════════════════════════════════════════════════════════════
// A-2. 声明层（唯一来源 + 与文档逐值对齐）
// ════════════════════════════════════════════════════════════════
section('A-2 声明层')

ok(CAND_NAMES.length > 0, 'A-DECL-00', `core 里必须有模块声明 §7.6（按"水位/预沉淀/强制压缩/重注入"词汇搜索；当前候选 ${show(CAND_NAMES)}，import 失败 ${show(IMPORT_ERRORS)}）`)
eq(WATER_DECLS.length, 1, 'A-DECL-01', `水位声明必须恰好一处（同一语义只能一个来源，实得 ${show(WATER_DECLS.map((e) => `${e.file}#${e.name}`))}）`)
arrEq(W.map((d) => num(d.pct)), DOC_WATER_PCTS, 'A-DECL-02', '声明的水位 pct 必须与 §7.6 文档逐档相等')
arrEq(W.map((d) => String(d.action ?? '')), DOC_WATER_ACTIONS, 'A-DECL-03', '声明的三档动作文案必须与 §7.6 逐档相等（预沉淀/瘦身/强制压缩）')
arrEq(W.map((d) => d.sync), DOC_WATER_SYNC.map((x) => x.sync), 'A-DECL-04', '声明的同步性必须与 §7.6 逐档相等（只有 80% 是同步）')
{
  const syncTrue = W.filter((d) => d.sync === true)
  eq(syncTrue.length, 1, 'A-DECL-05', '三档里必须**恰好一档**同步（同步档多于 1 个 → "80% 同步强制"失效）')
  eq(syncTrue[0] ? num(syncTrue[0].pct) : null, 80, 'A-DECL-06', '唯一的同步档必须是 80%')
}
eq(STEP_DECLS.length, 1, 'A-DECL-07', `压缩四步声明必须恰好一处（实得 ${show(STEP_DECLS.map((e) => `${e.file}#${e.name}`))}）`)
arrEq(STEP.map((s) => String(s.name ?? '')), DOC_STEPS, 'A-DECL-08', '声明的四步名字与顺序必须与 §7.6 相等（顺序不能反）')
arrEq(STEP.map((s) => num(s.no ?? s.step)), [1, 2, 3, 4], 'A-DECL-09', '四步序号必须是 1..4 且按数组顺序递增（不得乱序/跳号）')
{
  const keys = STEP.map((s) => String(s.key ?? s.id ?? ''))
  everyOf(keys, (k) => k.length > 0, 'A-DECL-10', '每一步都必须有非空 key/id（管线要按 key 传）')
  eq(new Set(keys.filter(Boolean)).size, keys.filter(Boolean).length, 'A-DECL-11', '四步 key 不得重复（重复即无法区分步骤）')
}
eq(LIMIT_DECLS.length, 1, 'A-DECL-12', `尺寸限额声明必须恰好一处（实得 ${show(LIMIT_DECLS.map((e) => `${e.file}#${e.name}`))}）`)
{
  const nums = Object.values(LIM).filter((x) => typeof x === 'number').sort((a, b) => a - b)
  arrEq(nums, [2, 2, 3, 200, 400], 'A-DECL-13', '§7.6 只定义 5 个数值限额（400 / 200 / 2 / 2 / 3）；多一个少一个都是自设能力')
}
{
  const byName = (re) => {
    const hit = Object.entries(LIM).find(([k, v]) => re.test(k) && typeof v === 'number')
    return hit ? hit[1] : null
  }
  eq(byName(/summary/i), DOC_SUMMARY_MAX, 'A-DECL-14', '摘要上限必须等于文档的 400')
  eq(byName(/reinject|snapshot/i), DOC_REINJECT_MAX, 'A-DECL-15', '重注入上限必须等于文档的 200')
  eq(byName(/quote/i), DOC_QUOTE_MAX, 'A-DECL-16', '关键 quote 上限必须等于文档的 3')
  eq(byName(/layer/i), DOC_MAX_LAYERS, 'A-DECL-17', '层数上限必须等于文档的 2')
  eq(byName(/recent|turn/i), DOC_KEEP_TURNS, 'A-DECL-18', '保留轮数必须等于文档的 2')
}
{
  // 恰好一处 **且** 形状正确（4 项 / 非字符串数组都算红）
  const first = KEEP_DECLS[0]
  const shaped = !!first && Array.isArray(first.value) && first.value.length === DOC_KEEP_ITEMS.length &&
    first.value.every((x) => typeof x === 'string')
  ok(KEEP_DECLS.length === 1 && shaped, 'A-DECL-19',
    `必须保留清单声明必须恰好一处且是 ${DOC_KEEP_ITEMS.length} 项字符串数组（实得 ${show(KEEP_DECLS.map((e) => `${e.file}#${e.name}`))}）`)
}
{
  eq(KEEP.length, DOC_KEEP_ITEMS.length, 'A-DECL-20', '必须保留清单长度必须等于文档声明的项数（5）')
  everyOf(KEEP, (x) => typeof x === 'string' && x.trim().length > 0, 'A-DECL-21', '必须保留清单每一项都必须是非空字符串')
  eq(new Set(KEEP).size, KEEP.length, 'A-DECL-22', '必须保留清单不得有重复项（重复 = 实际少保一类）')
  // 与文档 5 概念做**双射**（#2 双向）：每个概念被且仅被一项覆盖，每项只覆盖一个概念
  const matrix = KEEP_CONCEPTS.map((c) => KEEP.map((k) => c.re.test(k)))
  const conceptOk = matrix.every((row) => row.filter(Boolean).length === 1)
  const itemOk = KEEP_CONCEPTS.map((_, j) => matrix.filter((row) => row[j]).length).every((n) => n === 1)
  ok(conceptOk && itemOk, 'A-DECL-23',
    `必须保留清单与文档 5 概念必须一一对应（每个概念命中 1 项、每项只命中 1 概念）；矩阵=${show(matrix)}；清单=${show(KEEP)}`)
}
// 启发式的判别力自查（v41）：收窄后必须仍然"认得出真的、认不出假的"（#25 反向对照）
{
  const tail = EXPORTS.find((e) => /TAIL_SEGMENTS/.test(e.name))
  const tailVal = tail ? tail.value : null
  ok(!!tail, 'A-DECL-24a', '自查前提：dlcm.js 的 TAIL_SEGMENTS 必须仍在导出（§7.3 的段名序列，batch5-prefix 依赖它）')
  ok(tail && isKeepDeclLike(tail.name, tailVal) === false, 'A-DECL-24',
    `§7.3 的每轮可变段名序列（${show(tailVal)}）不得被误判为 §7.6 的必须保留清单：名字不含 KEEP 且内容与五概念不双射`)
  // 反方向：别处复制一份"内容相同、名字不同"的清单 → 必须仍被识别为第二个来源
  ok(isKeepDeclLike('SOME_OTHER_LIST', KEEP.slice()) === true, 'A-DECL-25',
    `若在别处复制同一份 5 项清单（名字不含 KEEP），内容双射必须仍能认出它是第二个来源；实得 false（启发式被放宽 = 逃生舱）`)
}

// ════════════════════════════════════════════════════════════════
// A-3. 水位判定纯函数（含双入口 / 边界 / 反向对照 / 单调）
// ════════════════════════════════════════════════════════════════
section('A-3 水位判定')

const WRANK = (lv) => {
  if (!lv || typeof lv !== 'object') return -1
  const pct = num(lv.pct)
  const idx = W.findIndex((d) => num(d.pct) === pct)
  if (idx >= 0) return idx
  const key = String(lv.key ?? lv.level ?? lv.name ?? '')
  return W.findIndex((d) => String(d.key ?? '') === key)
}
const wExpect = (i) => (W[i] ? String(W[i].key ?? W[i].action ?? '') : `档位#${i}`)

ok(!!waterLevelOf, 'A-FN-00', `§7.6 必须提供水位判定函数（水位声明 ${show(WATER_DECLS.map((e) => `${e.file}#${e.name}`))}，未找到可调用入口）`)

const waterCases = [
  { r: 0.10, rank: -1, id: 'A-FN-01', why: '远低于 35% → 不得动作（反向对照）' },
  { r: 0.34, rank: -1, id: 'A-FN-02', why: '34% → 未到第一档' },
  { r: 0.3499, rank: -1, id: 'A-FN-03', why: '34.99% → 未到第一档（边界反向）' },
  { r: 0.35, rank: 0, id: 'A-FN-04', why: '35% → 预沉淀（水位到即触发）' },
  { r: 0.40, rank: 0, id: 'A-FN-05', why: '40% → 仍在预沉淀档' },
  { r: 0.5999, rank: 0, id: 'A-FN-06', why: '59.99% → 未到瘦身档（边界反向）' },
  { r: 0.60, rank: 1, id: 'A-FN-07', why: '60% → 瘦身' },
  { r: 0.70, rank: 1, id: 'A-FN-08', why: '70% → 仍在瘦身档' },
  { r: 0.7999, rank: 1, id: 'A-FN-09', why: '79.99% → 未到强制压缩（边界反向）' },
  { r: 0.80, rank: 2, id: 'A-FN-10', why: '80% → 强制压缩' },
  { r: 0.95, rank: 2, id: 'A-FN-11', why: '95% → 强制压缩（高档不回落）' },
  { r: 1.00, rank: 2, id: 'A-FN-12', why: '100% → 强制压缩' },
  // ── 超预算（ratio > 1）：C8-10 的漏项 ──────────────────────────────
  // 文档只给了 35/60/80 三档，但"水位越高越强制"是单调外推：160% 用量必须仍是 force。
  // 若实现把 1.6 当成"1.6%"，这里会掉回 null（= 用量爆表反而不压缩），必须红。
  { r: 1.01, rank: 2, id: 'A-FN-19', why: '略超预算 101% → 仍是强制压缩（边界外第一点）' },
  { r: 1.20, rank: 2, id: 'A-FN-20', why: '120% → 强制压缩' },
  { r: 1.60, rank: 2, id: 'A-FN-21', why: '160% → 强制压缩（不得读成 1.6%）' },
  { r: 1.99, rank: 2, id: 'A-FN-22', why: '199% → 强制压缩（比率分支上界内侧）' },
]
for (const c of waterCases) {
  withFn(waterLevelOf, c.id, `waterLevelOf(${c.r})：${c.why}`, (fn) => {
    const got = WRANK(fn(c.r))
    return eq(got, c.rank, c.id, `${c.why}（期望档 ${c.rank < 0 ? '不触发' : wExpect(c.rank)}）`)
  })
}
// #29 一个语义 N 个入口：百分比与小数两个入口必须同解
for (const [pct, frac, id] of [[35, 0.35, 'A-FN-13'], [60, 0.6, 'A-FN-14'], [80, 0.8, 'A-FN-15']]) {
  withFn(waterLevelOf, id, `waterLevelOf(${pct}) 与 waterLevelOf(${frac}) 必须同解（同一语义两个入口）`, (fn) =>
    eq(WRANK(fn(pct)), WRANK(fn(frac)), id, `百分比入口 ${pct} 与小数入口 ${frac} 的档位必须一致`))
}
// 超预算侧的双入口也必须同解（C8-10）：160 与 1.6 指的是同一个用量
// 判别点：把比率上界从 2 改成 1 → 1.6 退回 null，而 160 仍是 force → 此条红
withFn(waterLevelOf, 'A-FN-23', '百分比入口 160 与比率入口 1.6 必须同档（超预算侧双入口一致）', (fn) => {
  const a = WRANK(fn(160))
  const b = WRANK(fn(1.6))
  return eq(a, b, 'A-FN-23',
    `waterLevelOf(160)=${a < 0 ? 'null' : wExpect(a)} 与 waterLevelOf(1.6)=${b < 0 ? 'null' : wExpect(b)} 必须同档`)
})
// 非数值输入不得炸，也不得当成"最高档"（反向对照）
withFn(waterLevelOf, 'A-FN-16', '非数值输入必须安全返回"不动作"（不得触发压缩）', (fn) => {
  const bad = [NaN, undefined, null, 'abc', {}, []].map((x) => {
    try { return { x: String(x), rank: WRANK(fn(x)) } } catch (e) { return { x: String(x), rank: 'throw:' + e.message } }
  })
  const viol = bad.filter((b) => b.rank !== -1)
  return ok(viol.length === 0, 'A-FN-16', `非数值输入必须返回"不动作"；违规=${show(viol)}`)
})
// 单调非降（扫到 2.0：把"超预算"区间也纳入 —— 用量越高档位绝不能下降）
withFn(waterLevelOf, 'A-FN-17', '水位判定必须单调非降（水位越高档位不得下降，含超预算区间）', (fn) => {
  const pts = []
  for (let i = 0; i <= 200; i++) pts.push({ r: i / 100, rank: WRANK(fn(i / 100)) })
  const bad = []
  for (let i = 1; i < pts.length; i++) if (pts[i].rank < pts[i - 1].rank) bad.push(`${pts[i - 1].r}→${pts[i].r}`)
  return ok(bad.length === 0, 'A-FN-17', `档位必须随水位单调不降（0–2.0）；逆序点=${show(bad.slice(0, 8))}`)
})
// 三档都可达（#8：分支不得不可达）
withFn(waterLevelOf, 'A-FN-18', '三档必须都可达（不得有死档）', (fn) => {
  const seen = new Set()
  for (let i = 0; i <= 100; i++) { const r = WRANK(fn(i / 100)); if (r >= 0) seen.add(r) }
  return setEq([...seen], [0, 1, 2], 'A-FN-18', '三档必须全部可达（某一档恒不可达 = 该档守卫是死代码）')
})

// ════════════════════════════════════════════════════════════════
// A-4. 压缩管线（声明 ↔ 管线成对）
// ════════════════════════════════════════════════════════════════
section('A-4 压缩管线')

ok(!!planFn, 'A-PIPE-00', `§7.6 必须提供"判定水位并产出要压缩的部分清单"的管线入口（未找到 plan/compact 形状的函数）`)
const STEP_KEYS = STEP.map((s) => String(s.key ?? s.id ?? ''))

withFn(planFn, 'A-PIPE-01', '未到水位时管线必须不动作（反向对照）', (fn) => {
  const p = fn({ usageRatio: 0.10, hostSupportsCompaction: true }) || {}
  const noLevel = p.level === null || p.level === undefined
  const noSteps = p.steps === undefined || (Array.isArray(p.steps) && p.steps.length === 0)
  return ok(noLevel && noSteps, 'A-PIPE-01', `水位 10% 时不得产出压缩动作；实得 ${show({ level: p.level, steps: p.steps })}`)
})

// 形状稳定（#14 等价结论的前提必须锁住）：四个分支下游只有一套解析
withFn(planFn, 'A-PIPE-08', '四个分支必须返回同一套核心字段（否则下游解析等价结论不成立）', (fn) => {
  const branches = [
    ['未到水位', { usageRatio: 0.10, hostSupportsCompaction: true }],
    ['预沉淀', { usageRatio: 0.4, hostSupportsCompaction: true }],
    ['强制压缩', { usageRatio: 0.9, hostSupportsCompaction: true }],
    ['降级', { usageRatio: 0.9, hostSupportsCompaction: false }],
  ]
  const missing = []
  for (const [label, payload] of branches) {
    const p = fn(payload) || {}
    for (const k of ['level', 'sync', 'steps', 'mustKeep', 'limits', 'degraded']) if (!(k in p)) missing.push(`${label} 缺 ${k}`)
  }
  return arrEq(missing, [], 'A-PIPE-08', `每个分支都必须带 level/sync/steps/mustKeep/limits/degraded；缺失 ${show(missing)}`)
})
for (const [r, rank, sync, id] of [[0.4, 0, false, 'A-PIPE-02'], [0.7, 1, false, 'A-PIPE-03'], [0.9, 2, true, 'A-PIPE-04']]) {
  withFn(planFn, id, `水位 ${r} 的管线出参必须与声明一致`, (fn) => {
    const p = fn({ usageRatio: r, hostSupportsCompaction: true }) || {}
    const levelOk = eq(String(p.level ?? ''), String(W[rank] ? (W[rank].key ?? '') : ''), id, `${r} 的 level 必须等于声明第 ${rank} 档的 key`)
    const syncOk = eq(p.sync, sync, id + 'b', `${r} 的 sync 必须为 ${sync}（**差分**：只有 80% 同步）`)
    const stepsOk = arrEq(p.steps, STEP_KEYS, id + 'c', `${r} 的 steps 必须与声明的四步 key 序列逐位相等（顺序不可反）`)
    return levelOk && syncOk && stepsOk
  })
}
withFn(planFn, 'A-PIPE-05', '三档 sync 必须真的不同（不得写成同一常量）', (fn) => {
  const s = [0.4, 0.7, 0.9].map((r) => (fn({ usageRatio: r, hostSupportsCompaction: true }) || {}).sync)
  return eq(new Set(s).size, 2, 'A-PIPE-05', `三档 sync 必须只有 2 种取值（期望 [false,false,true]，实得 ${show(s)}）`)
})
withFn(planFn, 'A-PIPE-06', '管线必须把必须保留清单与限额带给下游', (fn) => {
  const p = fn({ usageRatio: 0.9, hostSupportsCompaction: true }) || {}
  const keepOk = arrEq(p.mustKeep, KEEP, 'A-PIPE-06', 'plan.mustKeep 必须等于必须保留声明（不得只留声明不上管线）')
  const limOk = ok(p.limits && typeof p.limits === 'object' &&
    num(p.limits.summaryMaxChars) === num(LIM.summaryMaxChars) &&
    num(p.limits.reinjectMaxChars) === num(LIM.reinjectMaxChars),
  'A-PIPE-06b', `plan.limits 必须带摘要/重注入上限（实得 ${show(p.limits)}）`)
  return keepOk && limOk
})
withFn(planFn, 'A-PIPE-07', '两次调用的出参不得共享可变状态（别名污染）', (fn) => {
  const a = fn({ usageRatio: 0.9, hostSupportsCompaction: true }) || {}
  const b = fn({ usageRatio: 0.9, hostSupportsCompaction: true }) || {}
  if (Array.isArray(a.steps)) a.steps.push('__poison__')
  if (Array.isArray(a.mustKeep)) a.mustKeep.push('__poison__')
  const clean = Array.isArray(b.steps) && b.steps.length === 4 &&
    Array.isArray(b.mustKeep) && b.mustKeep.length === KEEP.length
  return ok(clean, 'A-PIPE-07', `第二次调用的出参被第一次的修改污染了（实得 steps=${show(b.steps)}）`)
})

withFn(planFn, 'A-PIPE-09', '出参键名必须在白名单内（不得留 `degradeded` 这类笔误字段）', (fn) => {
  const ALLOWED = new Set(['level', 'pct', 'sync', 'action', 'steps', 'mustKeep', 'limits', 'degraded', 'warnOnly', 'diagFlag'])
  const unknown = []
  for (const payload of [
    { usageRatio: 0.10, hostSupportsCompaction: true },
    { usageRatio: 0.4, hostSupportsCompaction: true },
    { usageRatio: 0.9, hostSupportsCompaction: false },
  ]) {
    const p = fn(payload) || {}
    for (const k of Object.keys(p)) if (!ALLOWED.has(k)) unknown.push(`${JSON.stringify(payload)} → ${k}`)
  }
  return arrEq(unknown, [], 'A-PIPE-09', `管线出参出现白名单外的键（笔误字段会被下游误读）；实得 ${show(unknown)}`)
})
// ── 超预算（ratio > 1）在**管线**上同样要成立（C8-10）──────────────
withFn(planFn, 'A-PIPE-10', '超预算 160% 必须走 force + 同步 + 四步齐全', (fn) => {
  const p = fn({ usageRatio: 1.6, hostSupportsCompaction: true }) || {}
  const a = eq(String(p.level ?? ''), String(W[2] ? (W[2].key ?? '') : ''), 'A-PIPE-10',
    `160% 用量的 level 必须是最高档（强制压缩）`)
  const b = eq(p.sync, true, 'A-PIPE-10b', '160% 必须走同步压缩')
  const c = arrEq(p.steps, STEP_KEYS, 'A-PIPE-10c', '160% 仍必须给出四步清单（不得因超预算而清空）')
  return a && b && c
})
withFn(planFn, 'A-PIPE-11', '超预算不得改变档位：1.6 与 1.0 必须同档', (fn) => {
  const a = fn({ usageRatio: 1.0, hostSupportsCompaction: true }) || {}
  const b = fn({ usageRatio: 1.6, hostSupportsCompaction: true }) || {}
  const lv = eq(String(b.level ?? ''), String(a.level ?? ''), 'A-PIPE-11', '160% 与 100% 的 level 必须一致')
  const sy = eq(b.sync, a.sync, 'A-PIPE-11b', '160% 与 100% 的 sync 必须一致')
  return lv && sy
})

// ════════════════════════════════════════════════════════════════
// A-4b. 四步顺序不可反（C8-03）—— 集合相等不算数，必须逐元素
//
// 为什么单开一段：上面的 A-PIPE-0x c 项是"管线出参 vs 声明"的**自指**比较，
// 声明内部把 key 与 name 的配对对调（name 顺序仍与文档一致）时两边一起错，全绿。
// 要钉住顺序，必须有一个**声明之外**的锚：四个步骤键名的冻结序列（v40 契约）。
// 键名若改名，必须同步改本表并留版本记录 —— 这不是逃生舱，而是让改名走台账。
// ════════════════════════════════════════════════════════════════
section('A-4b 四步顺序（C8-03）')

const CANON_STEP_KEYS = ['drain_encode', 'slim', 'summarize', 'reinject']
const sameSetLocal = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  [...a].sort().join('\u0000') === [...b].sort().join('\u0000')
const sameOrdered = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
  a.every((x, i) => x === b[i])
const swapAt = (arr, i) => { const c = arr.slice(); const t = c[i]; c[i] = c[i + 1]; c[i + 1] = t; return c }

// 1) 声明层的步骤键顺序（文档名顺序已在 A-DECL-08 钉住，这里钉 key 序）
arrEq(STEP.map((s) => String(s.key ?? s.id ?? '')), CANON_STEP_KEYS, 'A-ORDER-01',
  '四步声明里 key 的顺序必须是 drain_encode → slim → summarize → reinject（§7.6 ①→④）')
// 2) 管线出参的步骤顺序（对真实载荷 0.85：强制压缩档）
withFn(planFn, 'A-ORDER-02', `planCompaction({usageRatio:0.85}).steps 必须逐元素等于 §7.6 四步序列`, (fn) => {
  const p = fn({ usageRatio: 0.85, hostSupportsCompaction: true }) || {}
  return arrEq(p.steps, CANON_STEP_KEYS, 'A-ORDER-02',
    '管线 steps 必须逐元素等于 [drain_encode, slim, summarize, reinject]（顺序不可反，不是集合相等）')
})
// 3) key ↔ 文档名 逐下标配对（name 对、key 错的"对调"必须被抓）
{
  const bad = STEP.map((s, i) => ({ i, key: String(s.key ?? ''), name: String(s.name ?? ''), wantKey: CANON_STEP_KEYS[i], wantName: DOC_STEPS[i] }))
    .filter((x) => x.key !== x.wantKey || x.name !== x.wantName)
  arrEq(bad, [], 'A-ORDER-03', '每一步的 key 与文档名必须逐下标配对正确（key 对调但 name 不动 → 红）')
}
// 4) 判别力（反向对照 #25）：集合判会绿、顺序判必红 —— 这就是 C8-03 的漏法
{
  const swapped = swapAt(CANON_STEP_KEYS, 1) // slim ↔ summarize
  ok(sameSetLocal(swapped, CANON_STEP_KEYS) === true && sameOrdered(swapped, CANON_STEP_KEYS) === false,
    'A-ORDER-04', `slim/summarize 对调后：集合判必须为真、顺序判必须为假（若顺序判也为真，说明本段是弱靶）`)
}
// 5) 两两对调都必须红（相邻三对：drain/slim、slim/summarize、summarize/reinject）
withFn(planFn, 'A-ORDER-05', '任意相邻两两对调都必须与真实出参不同', (fn) => {
  const p = fn({ usageRatio: 0.85, hostSupportsCompaction: true }) || {}
  const accepted = [0, 1, 2].filter((i) => sameOrdered(p.steps, swapAt(CANON_STEP_KEYS, i)))
  return arrEq(accepted, [], 'A-ORDER-05', `真实 steps 不得等于任何"相邻两项对调"的序列（若等于，顺序就被反了）；命中 ${show(accepted)}`)
})
// 6) 对调检测器自身在两两对调上都为假（防止 swapAt 写错导致 5) 恒真）
{
  const miss = [0, 1, 2].filter((i) => sameOrdered(swapAt(CANON_STEP_KEYS, i), CANON_STEP_KEYS))
  arrEq(miss, [], 'A-ORDER-06', `三处相邻对调都必须被顺序判识别为"不同"；未识别 ${show(miss)}`)
}

// ════════════════════════════════════════════════════════════════
// A-5. 二次压缩层数（≤2；第 3 层日叙事）
// ════════════════════════════════════════════════════════════════
section('A-5 二次压缩')

ok(!!layerFn, 'A-LAYER-00', '§7.6 必须提供层数控制入口（第 1/2 层压缩、第 3 层日叙事重建）')
const layerAct = (x) => {
  const r = layerFn ? layerFn(x) : null
  return r && typeof r === 'object' ? String(r.action ?? r.strategy ?? r.kind ?? '') : String(r ?? '')
}
withFn(layerFn, 'A-LAYER-01', '第 1 层必须走压缩', () => ok(/compact|压缩/i.test(layerAct(1)), 'A-LAYER-01', `layer=1 必须压缩；实得 ${show(layerAct(1))}`))
withFn(layerFn, 'A-LAYER-02', '第 2 层必须走压缩（上限就是 2 层）', () => ok(/compact|压缩/i.test(layerAct(2)), 'A-LAYER-02', `layer=2 必须压缩；实得 ${show(layerAct(2))}`))
withFn(layerFn, 'A-LAYER-03', '第 3 层不得再压缩，必须改日叙事重建', () => {
  const a = layerAct(3)
  return ok(!/^compact$|^压缩$/i.test(a) && /narrative|日叙事|rebuild/i.test(a),
    'A-LAYER-03', `layer=3 必须改为日叙事重建（不得仍为 compact）；实得 ${show(a)}`)
})
withFn(layerFn, 'A-LAYER-04', '第 4 层及以后仍走日叙事（不回落压缩）', () => {
  const a4 = layerAct(4), a9 = layerAct(9)
  return ok(/narrative|日叙事|rebuild/i.test(a4) && /narrative|日叙事|rebuild/i.test(a9),
    'A-LAYER-04', `layer=4/9 必须仍为日叙事；实得 ${show([a4, a9])}`)
})
withFn(layerFn, 'A-LAYER-05', '层号差分：2 与 3 的处置必须不同', () => {
  const a2 = layerAct(2), a3 = layerAct(3)
  return ok(a2 !== a3, 'A-LAYER-05', `layer=2 与 layer=3 的 action 必须不同（否则"第 3 层改日叙事"是死代码）；实得 ${show([a2, a3])}`)
})
withFn(layerFn, 'A-LAYER-06', '非法层号（0 / -1 / NaN）不得被当成"可压缩"', () => {
  const bad = [0, -1, NaN].map((x) => ({ x: String(x), a: layerAct(x) }))
  const viol = bad.filter((b) => /^compact$|^压缩$/i.test(b.a))
  return ok(viol.length === 0, 'A-LAYER-06', `非法层号不得落入压缩分支；违规=${show(viol)}`)
})

// ════════════════════════════════════════════════════════════════
// A-6. 尺寸/名额守恒（摘要 ≤400 / 重注入 ≤200 / quote ≤3）
// ════════════════════════════════════════════════════════════════
section('A-6 名额守恒')

const CJK = (n) => '字'.repeat(n)
const lenOf = (r) => (r && typeof r === 'object' ? num(r.chars ?? (r.text != null ? String(r.text).length : NaN)) : NaN)
const textOf = (r) => (r && typeof r === 'object' ? String(r.text ?? '') : String(r ?? ''))

withFn(sumFn, 'A-SUM-01', '摘要必须截断到 ≤400 字', (fn) => {
  const r = fn(CJK(1000))
  const n = lenOf(r)
  return ok(Number.isFinite(n) && n <= 400 && n > 0, 'A-SUM-01', `长文摘要长度必须 ≤400；实得 ${show({ chars: n, textLen: textOf(r).length })}`)
})
withFn(sumFn, 'A-SUM-02', '短输入不得被补齐到 400（差分）', (fn) => {
  const r = fn(CJK(10))
  const n = lenOf(r)
  return ok(Number.isFinite(n) && n <= 10, 'A-SUM-02', `10 字输入不得变成 400 字（补齐 = 写死常量）；实得 chars=${show(n)}`)
})
withFn(sumFn, 'A-SUM-03', '摘要长度必须与实际文本同量纲（#17）', (fn) => {
  const r = fn(CJK(1000))
  return eq(lenOf(r), textOf(r).length, 'A-SUM-03', '返回的 chars 必须等于文本实际长度（估算器与截断同量纲）')
})
withFn(reinjFn, 'A-REINJ-01', '重注入快照必须截断到 ≤200 字', (fn) => {
  const r = fn(CJK(1000))
  const n = lenOf(r)
  return ok(Number.isFinite(n) && n <= 200 && n > 0, 'A-REINJ-01', `长文重注入必须 ≤200；实得 ${show({ chars: n, textLen: textOf(r).length })}`)
})
withFn(reinjFn, 'A-REINJ-02', '短快照不得被补齐到 200（差分）', (fn) => {
  const r = fn(CJK(10))
  const n = lenOf(r)
  return ok(Number.isFinite(n) && n <= 10, 'A-REINJ-02', `10 字快照不得变成 200；实得 chars=${show(n)}`)
})
withFn(quoteFn, 'A-QUOTE-01', '关键 quote 必须守恒到 ≤3 条', (fn) => {
  const r = fn(['q1', 'q2', 'q3', 'q4', 'q5'])
  const n = Array.isArray(r) ? r.length : NaN
  return ok(n === 3, 'A-QUOTE-01', `5 条输入必须只留 3 条；实得 ${show(n)}`)
})
withFn(quoteFn, 'A-QUOTE-02', '少于 3 条时不得补齐（差分）', (fn) => {
  const r1 = fn(['q1'])
  const n1 = Array.isArray(r1) ? r1.length : NaN
  const r0 = fn([])
  const n0 = Array.isArray(r0) ? r0.length : NaN
  const e1 = ok(n1 === 1, 'A-QUOTE-02', `1 条输入必须留 1 条；实得 ${show(n1)}`)
  const e0 = ok(n0 === 0, 'A-QUOTE-03', `空输入必须留 0 条（反向）；实得 ${show(n0)}`)
  return e1 && e0
})
withFn(quoteFn, 'A-QUOTE-04', '调用方放大上限也不得突破 ≤3（#21 逃生舱禁令）', (fn) => {
  const r = fn(['q1', 'q2', 'q3', 'q4', 'q5'], 10)
  const n = Array.isArray(r) ? r.length : NaN
  return ok(n === 3, 'A-QUOTE-04', `文档「关键 quote ≤3 条」是硬约束，调用方传入 max=10 也必须截到 3；实得 ${show(n)}`)
})

// ════════════════════════════════════════════════════════════════
// A-7. 证据外置（素材本体不进上下文，只进抽取结果 + ref_id）
// ════════════════════════════════════════════════════════════════
section('A-7 证据外置')

ok(!!extFn, 'A-EXT-00', '§7.6 必须提供证据外置入口（素材本体不进上下文，只进抽取结果 + ref_id）')
withFn(extFn, 'A-EXT-01', '外置结果必须与输入一一对应（守恒）', (fn) => {
  const input = [
    { id: 'e1', gist: 'g1', content: 'SECRET-AAA' },
    { id: 'e2', gist: 'g2', content: 'SECRET-BBB' },
    { id: 'e3', gist: 'g3', content: 'SECRET-CCC' },
  ]
  const out = fn(input)
  const n = Array.isArray(out) ? out.length : NaN
  return eq(n, 3, 'A-EXT-01', `3 条素材必须产出 3 条抽取结果；实得 ${show(n)}`)
})
withFn(extFn, 'A-EXT-02', '每条抽取结果必须带非空 ref_id', (fn) => {
  const out = fn([{ id: 'e1', gist: 'g1' }, { id: 'e2', gist: 'g2' }])
  const bad = (Array.isArray(out) ? out : []).filter((o) => !o || typeof o.ref_id !== 'string' || o.ref_id.trim() === '')
  return ok(bad.length === 0, 'A-EXT-02', `每条必须有非空字符串 ref_id；违规=${show(bad)}`)
})
withFn(extFn, 'A-EXT-03', 'ref_id 必须两两不同（不同素材不得共用一个 ref_id）', (fn) => {
  const out = fn([{ id: 'e1', gist: 'g1' }, { id: 'e2', gist: 'g2' }, { id: 'e3', gist: 'g3' }])
  const ids = (Array.isArray(out) ? out : []).map((o) => o && o.ref_id)
  return eq(new Set(ids).size, ids.length, 'A-EXT-03', `ref_id 必须互不相同（否则无法定位素材）；实得 ${show(ids)}`)
})
withFn(extFn, 'A-EXT-04', '素材本体不得进入上下文（内容泄漏检查）', (fn) => {
  const out = fn([
    { id: 'e1', gist: 'g1', content: 'SECRET-AAA' },
    { id: 'e2', gist: 'g2', content: 'SECRET-BBB' },
  ])
  const dump = JSON.stringify(out)
  return ok(!/SECRET-AAA|SECRET-BBB/.test(dump), 'A-EXT-04', `外置结果里不得出现素材原文（证据外置失效）；实得 ${dump.slice(0, 160)}`)
})
withFn(extFn, 'A-EXT-05', '空输入 → 空输出（反向对照）', (fn) => {
  const out = fn([])
  return ok(Array.isArray(out) && out.length === 0, 'A-EXT-05', `空输入必须得空数组；实得 ${show(out)}`)
})
withFn(extFn, 'A-EXT-07', '每条抽取结果必须显式标 `in_context: false`', (fn) => {
  const out = fn([{ id: 'e1', gist: 'g1' }, { id: 'e2', gist: 'g2' }])
  const bad = (Array.isArray(out) ? out : []).filter((o) => !o || o.in_context !== false)
  return ok(bad.length === 0, 'A-EXT-07',
    `"素材本身不进上下文"必须在数据上留痕（#19）：每条都必须带 in_context:false；违规=${show(bad)}`)
})
ok(/ref_id/.test(SRC_ALL), 'A-EXT-06', '§7.6 声明源码里必须出现 `ref_id`（与文档同名，不得自造字段名）')

// ════════════════════════════════════════════════════════════════
// A-8. `[未决]` 宿主压缩边界 —— 只要求"显式声明"
// ════════════════════════════════════════════════════════════════
section('A-8 宿主边界（未决）')

const docSaysUndecided76 = /\[未决\]/.test(B76TEXT) && /宿主压缩/.test(B76TEXT)
ok(docSaysUndecided76, 'A-HOST-00', '文档 §7.6 的宿主边界仍标 `[未决]`（判据要与实现声明双向核对）')
eq(HOST_DECLS.length, 1, 'A-HOST-01', `宿主边界必须**显式声明**且只有一处（实得 ${show(HOST_DECLS.map((e) => `${e.file}#${e.name}`))}）`)
{
  // 职责划分必须与文档逐项对应（双射，按语义关键词）
  const pluginArr = Object.entries(HOST).find(([k, v]) => Array.isArray(v) && /plugin|插件/i.test(k))?.[1] || []
  const hostArr = Object.entries(HOST).find(([k, v]) => Array.isArray(v) && /host|宿主/i.test(k))?.[1] || []
  eq(pluginArr.length, DOC_PLUGIN_DUTIES.length, 'A-HOST-02', `插件职责项数必须等于文档的 ${DOC_PLUGIN_DUTIES.length} 项；实得 ${show(pluginArr)}`)
  eq(hostArr.length, DOC_HOST_DUTIES.length, 'A-HOST-03', `宿主职责项数必须等于文档的 ${DOC_HOST_DUTIES.length} 项；实得 ${show(hostArr)}`)
  const DUTY_RES = [/water|水位/i, /list|清单|parts?/i, /reinject|重注入/i]
  const pluginOk = DUTY_RES.every((re) => pluginArr.some((s) => re.test(String(s))))
  ok(pluginOk, 'A-HOST-04', `插件三项职责（判定水位 / 产出清单 / 压缩后重注入）必须都能在声明里找到；实得 ${show(pluginArr)}`)
  ok(hostArr.some((s) => /execut|执行/i.test(String(s))), 'A-HOST-05', `宿主职责必须含"实际执行"；实得 ${show(hostArr)}`)
}
{
  const fallback = Object.entries(HOST).find(([k]) => /fallback|unsupported|degraded|降级/i.test(k))?.[1]
  const fbStr = Array.isArray(fallback) ? fallback.join(' ') : String(fallback ?? '')
  ok(/warn|告警/i.test(fbStr), 'A-HOST-06', `宿主不支持时的降级必须是"只告警不压缩"；实得 ${show(fallback)}`)
  const diag = Object.entries(HOST).find(([k]) => /diag|flag/i.test(k))?.[1]
  eq(String(diag ?? ''), 'degraded', 'A-HOST-07', '宿主不支持时 diag 必须标 `degraded`（文档原字）')
}
{
  const status = Object.entries(HOST).find(([k]) => /status|state/i.test(k))?.[1]
  const s = String(status ?? '')
  ok(s.length > 0, 'A-HOST-08', '§7.6 宿主边界是 `[未决]` 项：实现必须**显式声明**自己的处置状态（undecided / decided），不得缺省')
  // 双向：声明 undecided ⇔ 文档仍标 [未决]；声明 decided ⇒ 文档必须已去掉该 [未决]
  const consistent = /undecided|未决/i.test(s) ? docSaysUndecided76 : !docSaysUndecided76
  ok(consistent, 'A-HOST-09', `声明状态（${show(s)}）与文档的 \`[未决]\` 标记必须一致（一侧改了另一侧没改 → 红）`)
}
withFn(planFn, 'A-HOST-10', '宿主不支持 + 80% → 只告警不压缩，diag 标 degraded', (fn) => {
  const p = fn({ usageRatio: 0.9, hostSupportsCompaction: false }) || {}
  const a = eq(p.degraded, true, 'A-HOST-10', `宿主不支持时必须 degraded=true；实得 ${show({ degraded: p.degraded })}`)
  const b = eq(p.warnOnly, true, 'A-HOST-11', `宿主不支持时必须 warnOnly=true（只告警）；实得 ${show({ warnOnly: p.warnOnly })}`)
  const c = arrEq(p.steps, [], 'A-HOST-12', '宿主不支持时不得产出可执行步骤（"不压缩"的行为锚）')
  const d = eq(p.diagFlag, 'degraded', 'A-HOST-13', 'diag 必须标 `degraded`（与声明同名）')
  return a && b && c && d
})
withFn(planFn, 'A-HOST-14', '反向：宿主支持时不得误标 degraded', (fn) => {
  const p = fn({ usageRatio: 0.9, hostSupportsCompaction: true }) || {}
  return ok(p.degraded === false && p.warnOnly === false && Array.isArray(p.steps) && p.steps.length === 4,
    'A-HOST-14', `宿主支持时必须 degraded=false 且 steps=4（守卫不该触发时确实没触发）；实得 ${show({ degraded: p.degraded, warnOnly: p.warnOnly, steps: p.steps && p.steps.length })}`)
})
withFn(planFn, 'A-HOST-15', '插件职责不依赖宿主：宿主不支持时仍须判定水位并给出清单', (fn) => {
  const p = fn({ usageRatio: 0.4, hostSupportsCompaction: false }) || {}
  return ok(p.level !== null && p.level !== undefined, 'A-HOST-15',
    `"判定水位、产出要压缩的部分清单"是插件职责，宿主不支持也必须有 level；实得 ${show({ level: p.level })}`)
})

// ════════════════════════════════════════════════════════════════
// A-9. 接线或登记（#9 声明必须有行为锚 / 不得是死代码）
// ════════════════════════════════════════════════════════════════
section('A-9 接线')

let SECTION_OWNERSHIP = []
let PENDING = []
try {
  const pendingMod = await import(pathToFileURL(path.join(CORE, 'pending.js')).href)
  SECTION_OWNERSHIP = pendingMod.SECTION_OWNERSHIP || []
  PENDING = pendingMod.PENDING_IMPLEMENTATIONS || []
} catch { /* 台账缺失时下面的断言会红 */ }

// ── N-02（审核 v2）：A-WIRE-01 从"被 import"收紧为"被调用" ──
// 旧写法只要 dlcm.js 里出现 `from './compaction.js'` 就过，而那个 import 只服务死封装
// `compactionPlanOf`（没有任何调用点）→ 判据绿、水位判定是死的。
// 现在改为**调用点断言**：真跑组装，断言返回对象里的 `compaction` 与"本次 tokensUsed /
// budget.total 的纯函数判定"逐字段一致；再用收紧预算第二次组装，断言水位随用量上升。
// 断的是"这次用量算出来的水位"，不是某个写死的常量。
const dlcmAsm = ALL_EXPORTS.find((x) => x.name === 'assembleContext')?.value ?? null
const dlcmPlan = ALL_EXPORTS.find((x) => x.name === 'compactionPlanOf')?.value ?? null
const WIRE_NOW = '2026-01-01T00:00:00.000Z'   // #10 不依赖墙钟：时间由载荷传入
const wireProbe = {
  query: '接线探针', now: WIRE_NOW, candidates: [],
  memory: 'm', task: 't', stateCard: 's', overview: 'o', prefs: 'p',
  hostSupportsCompaction: true,
}
const runWire = (extra) => {
  try { return dlcmAsm({ ...wireProbe, ...extra }) } catch (e) { return { __threw: String(e && e.message) } }
}
const asmLoose = dlcmAsm ? runWire({}) : null
const usedLoose = Number(asmLoose?.tokensUsed ?? 0)
// 收紧到刚好装下本次内容 → 用量比高；不写死比例，也不假设 ratio>1 的读法（§7.6 水位按 pct 判定）
const asmTight = dlcmAsm && usedLoose > 0 ? runWire({ available: usedLoose + 1 }) : null
const planOf = (asm) => (dlcmPlan && asm && asm.budget ? dlcmPlan(asm.tokensUsed, asm.budget.total, true) : null)
const brief = (c) => show(c && { level: c.level, pct: c.pct, sync: c.sync })

ok(!!dlcmAsm, 'A-WIRE-01',
  '§7.6 接线靶：dlcm.assembleContext 必须存在且可调用（水位判定要挂在组装路径上）')
ok(!!asmLoose?.compaction, 'A-WIRE-01a',
  `§7.6 水位判定必须**被组装路径调用**（不是只 import）：assembleContext 的返回对象必须带 compaction 字段；` +
  `实得 ${show(asmLoose?.compaction)}${asmLoose && asmLoose.__threw ? '（调用抛错：' + asmLoose.__threw + '）' : ''}`)

{
  const exp = planOf(asmLoose)
  ok(!!asmLoose?.compaction && !!exp &&
    asmLoose.compaction.level === exp.level &&
    asmLoose.compaction.pct === exp.pct &&
    asmLoose.compaction.sync === exp.sync,
    'A-WIRE-01b',
    `低水位必须与纯函数判定**同源**（tokensUsed=${show(asmLoose?.tokensUsed)} / budget.total=${show(asmLoose?.budget?.total)}）：` +
    `期望 ${brief(exp)}；实得 ${brief(asmLoose?.compaction)}`)
}

{
  const exp = planOf(asmTight)
  ok(!!asmTight?.compaction && !!exp &&
    asmTight.compaction.level === exp.level &&
    asmTight.compaction.pct === exp.pct &&
    asmTight.compaction.sync === exp.sync,
    'A-WIRE-01c',
    `收紧预算（available=${show(usedLoose + 1)}，tokensUsed=${show(asmTight?.tokensUsed)} / total=${show(asmTight?.budget?.total)}）` +
    `的水位必须仍由**本次用量**算出：期望 ${brief(exp)}；实得 ${brief(asmTight?.compaction)}`)
}

ok(!!asmTight?.compaction && asmTight.compaction.level !== null &&
  Number(asmTight.compaction.pct) > Number(asmLoose?.compaction?.pct ?? -1),
  'A-WIRE-01d',
  `水位必须随用量上升（否则"接线"只是把常量抄了一份）：宽松 pct=${show(asmLoose?.compaction?.pct)}，` +
  `收紧 pct=${show(asmTight?.compaction?.pct)} level=${show(asmTight?.compaction?.level)}`)

// ════════════════════════════════════════════════════════════════
// A-10. 巩固窗口（§7.6 第三行：空闲 ≥3h **或** 02:00–05:00）
// ════════════════════════════════════════════════════════════════
section('A-10 巩固窗口')

ok(!!idleFn, 'A-IDLE-00', '§7.6 必须提供巩固窗口判定入口（空闲 ≥3h 或 02:00–05:00）')
const idleCases = [
  [{ idleHours: 3 }, true, 'A-IDLE-01', '空闲恰好 3h → 进入（≥ 含等号）'],
  [{ idleHours: 3.5 }, true, 'A-IDLE-02', '空闲 3.5h → 进入'],
  [{ idleHours: 2.9 }, false, 'A-IDLE-03', '空闲 2.9h → 不进（边界反向）'],
  [{ idleHours: 0, hourOfDay: 2 }, true, 'A-IDLE-04', '02:00 → 进入夜间窗口（左闭）'],
  [{ idleHours: 0, hourOfDay: 4.5 }, true, 'A-IDLE-05', '04:30 → 仍在窗口内'],
  [{ idleHours: 0, hourOfDay: 5 }, false, 'A-IDLE-06', '05:00 → 退出（右开）'],
  [{ idleHours: 0, hourOfDay: 1.9 }, false, 'A-IDLE-07', '01:54 → 未进入（边界反向）'],
  [{}, false, 'A-IDLE-08', '空载荷 → 不得触发（反向对照）'],
  [{ idleHours: 5, hourOfDay: 10 }, true, 'A-IDLE-09', '或语义第一支：空闲够、时段不对 → 仍触发'],
  [{ idleHours: 0, hourOfDay: 3 }, true, 'A-IDLE-10', '或语义第二支：空闲不够、时段对 → 仍触发'],
]
for (const [payload, expected, id, why] of idleCases) {
  withFn(idleFn, id, `巩固窗口：${why}`, (fn) => {
    let got
    try { got = fn(payload) } catch (e) { return ok(false, id, `${why} —— 调用抛错 ${e.message}`) }
    const b = got && typeof got === 'object' ? !!(got.enter ?? got.ok ?? got.active) : !!got
    return eq(b, expected, id, why)
  })
}

// ════════════════════════════════════════════════════════════════
// A-11. §5.6.3 详情卡（J-01）—— 文档要求"按天生成"，不是一张常量
//
// 文档依据（钉死 PINNED_DOC_VERSION = test/_doc.mjs 的 pin，逐字）：
//   doc:660  「**详情卡**：夜间 `replay` 按天生成（80–150 字），带 `valid_until`
//              （默认 7 天）；过期降为 gist 并标"细节记不清了"。」
//   doc:206  §3.4 C3「按天详情卡（80–150 字/天，7 天有效）」
//   doc:649-653 三档体积 gist 20–40 字 / detail ≤150 字 / quote ≤120 字
//   doc:470  §5.5 replay 触发（02:00–05:00 / 空闲 ≥3h）→「语义化 → 当日叙事」
// ⇒ 判定 **路 1**：条目的"生成"是文档明写的动作，只有常量 `DAILY_CARD` 不构成实现。
//
// 契约（实现照此写；判据按**形状**发现，不硬编码文件名）：
//   dailyCard(entries, { now, day, readAt = now }) → {
//     day: 'YYYY-MM-DD', text: string, chars: number,
//     valid_until: ISO 字符串, precision: 'detail' | 'gist',
//     refs: string[]                      // 必须是本次 entries 的 id 子集
//   }
//   · 所有时间由载荷传入（#10 不读墙钟）
//   · readAt > valid_until ⇒ precision 降 'gist'，text 必须含"细节记不清了"
//   · 若实现选择拆成两个函数（生成 + 读取时降档），允许用 cardAt(card, readAt)
// ════════════════════════════════════════════════════════════════
section('A-11 详情卡（J-01）')

// 期望值全部从文档解析（#1）
const CARD_DOC_LINE = DOC.find((l) => /详情卡/.test(l) && /按天生成/.test(l)) || ''
const cardRange = CARD_DOC_LINE.match(/（\s*(\d+)\s*[–\-]\s*(\d+)\s*字\s*）/).slice(1).map(Number)
const DOC_CARD_MIN = cardRange[0]
const DOC_CARD_MAX = cardRange[1]
const DOC_CARD_VALID_DAYS = firstMatch(CARD_DOC_LINE, /默认\s*(\d+)\s*天/)
const DOC_CARD_MARKER = '细节记不清了'
eq(DOC_CARD_MIN, 80, 'A-CARD-00a', 'doc:660 详情卡长度下界必须是 80 字')
eq(DOC_CARD_MAX, 150, 'A-CARD-00b', 'doc:660 详情卡长度上界必须是 150 字')
eq(DOC_CARD_VALID_DAYS, 7, 'A-CARD-00c', 'doc:660 valid_until 默认 7 天')
ok(CARD_DOC_LINE.includes(DOC_CARD_MARKER), 'A-CARD-00d', `doc:660 过期标记原文必须是「${DOC_CARD_MARKER}」`)

// 声明常量（values.js DAILY_CARD）必须与文档同值 —— 但它只是**参数**，不是产出
const CARD_DECL = ALL_EXPORTS.find((e) => /DAILY_CARD|DETAIL_CARD/i.test(e.name))?.value ?? null
{
  const d = CARD_DECL || {}
  eq(num(d.minChars), DOC_CARD_MIN, 'A-CARD-01', 'DAILY_CARD.minChars 必须等于文档 80')
  eq(num(d.maxChars), DOC_CARD_MAX, 'A-CARD-02', 'DAILY_CARD.maxChars 必须等于文档 150')
  eq(num(d.validDays), DOC_CARD_VALID_DAYS, 'A-CARD-03', 'DAILY_CARD.validDays 必须等于文档 7')
}

// 生成器：按形状发现（名字含 card 且是函数）；退化时给出可复制的契约
const cardFn = (() => {
  const named = ALL_EXPORTS.find((e) => typeof e.value === 'function' && /daily.?card|detail.?card|day.?card/i.test(e.name))
  if (named) return named.value
  const alt = ALL_EXPORTS.find((e) => typeof e.value === 'function' && /card/i.test(e.name) && !/statecard/i.test(e.name))
  return alt ? alt.value : null
})()
const cardAtFn = (() => {
  const e = ALL_EXPORTS.find((x) => typeof x.value === 'function' && /cardAt|expire.*card|card.*expire|downgrade.*card/i.test(x.name))
  return e ? e.value : null
})()

const NOW = '2026-03-05T09:00:00.000Z'   // #10：时间由载荷传入，不读墙钟
const DAY = '2026-03-04'
const dayA = [
  { id: 'm1', gist: '早上在楼下咖啡店喝了手冲，说豆子偏酸', occurred_at: '2026-03-04T08:10:00.000Z' },
  { id: 'm2', gist: '下午修好了台灯，换了灯泡', occurred_at: '2026-03-04T15:20:00.000Z' },
  { id: 'm3', gist: '晚上和同事讨论了迁移方案，倾向先做灰度', occurred_at: '2026-03-04T20:00:00.000Z' },
  { id: 'm4', gist: '说下周要去看牙，还没约时间', occurred_at: '2026-03-04T21:00:00.000Z' },
  { id: 'm5', gist: '临睡前提到想养一只猫，但担心掉毛', occurred_at: '2026-03-04T22:30:00.000Z' },
  { id: 'm6', gist: '中午吃的是番茄牛腩面', occurred_at: '2026-03-04T12:20:00.000Z' },
  { id: 'm7', gist: '把阳台的花浇了水，绿萝长出新叶', occurred_at: '2026-03-04T18:00:00.000Z' },
  { id: 'm8', gist: '说周末想去爬山，问了路线', occurred_at: '2026-03-04T19:30:00.000Z' },
]
const dayB = dayA.map((x, i) => ({
  id: `b${i + 1}`,
  gist: ['开会迟到了十分钟', '把季度报表改完了', '想换一把椅子', '读到一本讲睡眠的书',
    '下午停电了半小时', '打电话给家里', '开始学吉他', '买了新的键盘'][i],
  occurred_at: `2026-03-06T1${i % 9}:00:00.000Z`,
}))
const mkCard = (entries, opts) => {
  if (!cardFn) return null
  try { return cardFn(entries, opts) } catch (e) { return { __threw: String(e && e.message) } }
}
const cardText = (c) => (c && typeof c === 'object' ? String(c.text ?? '') : '')
const cardChars = (c) => (c && typeof c === 'object' ? num(c.chars ?? cardText(c).length) : NaN)
const cardPrecision = (c) => (c && typeof c === 'object' ? String(c.precision ?? c.tier ?? '') : '')
/** 读取时降档：优先用 readAt，其次用独立的 cardAt(card, readAt) */
const readCardAt = (entries, at) => {
  const c = mkCard(entries, { now: NOW, day: DAY, readAt: at })
  if (c && cardPrecision(c) === 'gist') return c
  if (cardAtFn) {
    try { return cardAtFn(c, at) } catch { /* 落到下面 */ }
  }
  return c
}

ok(!!cardFn, 'A-CARD-04',
  '§5.6.3 必须提供**详情卡生成器**（现只有 values.DAILY_CARD 常量 = judge-only）。' +
  '约定形状：dailyCard(entries, { now, day, readAt }) → { day, text, chars, valid_until, precision, refs }')

withFn(cardFn, 'A-CARD-05', '详情卡必须由条目生成：不同一天的条目必须产出不同正文', (fn) => {
  const a = mkCard(dayA, { now: NOW, day: DAY })
  const b = mkCard(dayB, { now: NOW, day: '2026-03-06' })
  const ta = cardText(a), tb = cardText(b)
  ok(ta.length > 0 && tb.length > 0, 'A-CARD-05',
    `生成器必须产出非空正文（实得 A=${show(ta.slice(0, 40))} B=${show(tb.slice(0, 40))}）`)
  return ok(ta !== tb, 'A-CARD-05b',
    `两组不同条目必须得到不同正文（相同 = 直接返回常量 DAILY_CARD）；实得 ${show({ ta: ta.slice(0, 40), tb: tb.slice(0, 40) })}`)
})

// 最小对照（差分）：只换掉**一条**条目，正文必须跟着变。
// 这一条能杀掉"常量正文 + 用条目补齐长度"的假实现（两组整天不同时它可能恰好不同）。
withFn(cardFn, 'A-CARD-05c', '只改一条条目，正文必须变化（最小对照）', (fn) => {
  const one = dayA.map((x) => ({ ...x }))
  one[3] = { ...one[3], gist: '半夜接到电话，说家里水管爆了' }
  const base = cardText(mkCard(dayA, { now: NOW, day: DAY }))
  const edited = cardText(mkCard(one, { now: NOW, day: DAY }))
  return ok(base !== edited, 'A-CARD-05c',
    `只替换第 4 条条目，正文必须不同（相同 = 正文是常量，与条目无关）；实得 ${show({ base: base.slice(0, 40), edited: edited.slice(0, 40) })}`)
})

withFn(cardFn, 'A-CARD-06', '详情卡长度必须落在文档的 80–150 字', (fn) => {
  const c = mkCard(dayA, { now: NOW, day: DAY })
  const n = cardChars(c)
  const lo = ok(Number.isFinite(n) && n >= DOC_CARD_MIN, 'A-CARD-06',
    `富集输入下详情卡不得短于 ${DOC_CARD_MIN} 字；实得 chars=${show(n)}`)
  const hi = ok(Number.isFinite(n) && n <= DOC_CARD_MAX, 'A-CARD-06b',
    `详情卡不得长于 ${DOC_CARD_MAX} 字（doc:660）；实得 chars=${show(n)}`)
  return lo && hi
})

withFn(cardFn, 'A-CARD-07', 'chars 必须与正文实际长度同量纲（#17）', (fn) => {
  const c = mkCard(dayA, { now: NOW, day: DAY })
  return eq(cardChars(c), cardText(c).length, 'A-CARD-07', '返回的 chars 必须等于 text.length')
})

withFn(cardFn, 'A-CARD-08', 'valid_until 必须是 now + 7 天（默认值来自文档）', (fn) => {
  const c = mkCard(dayA, { now: NOW, day: DAY })
  const vu = Date.parse(String((c && c.valid_until) ?? ''))
  return eq(vu - Date.parse(NOW), DOC_CARD_VALID_DAYS * 86400000, 'A-CARD-08',
    `valid_until 必须等于 now + ${DOC_CARD_VALID_DAYS} 天；实得 ${show(c && c.valid_until)}`)
})

withFn(cardFn, 'A-CARD-09', '未过期时 precision 必须是 detail（差分基准）', (fn) => {
  const c = mkCard(dayA, { now: NOW, day: DAY, readAt: NOW })
  return eq(cardPrecision(c), 'detail', 'A-CARD-09', `未过期详情卡精度档必须是 detail；实得 ${show(cardPrecision(c))}`)
})

withFn(cardFn, 'A-CARD-10', '过期（>valid_until）必须降为 gist 并标"细节记不清了"', (fn) => {
  const expiredAt = '2026-03-20T00:00:00.000Z'   // 超过 03-12
  const c = readCardAt(dayA, expiredAt)
  const p = cardPrecision(c)
  const a = eq(p, 'gist', 'A-CARD-10', `过期后精度档必须降为 gist（doc:660"过期降为 gist"）；实得 ${show(p)}`)
  const b = ok(cardText(c).includes(DOC_CARD_MARKER), 'A-CARD-11',
    `过期文案必须含「${DOC_CARD_MARKER}」（doc 原字）；实得 ${show(cardText(c).slice(0, 60))}`)
  return a && b
})

withFn(cardFn, 'A-CARD-12', '过期后体积必须跟着降（gist 档 ≤40 字，且短于原卡）', (fn) => {
  const fresh = mkCard(dayA, { now: NOW, day: DAY })
  const old = readCardAt(dayA, '2026-03-20T00:00:00.000Z')
  const a = ok(cardChars(old) <= 40, 'A-CARD-12', `gist 档体积 ≤40 字（doc:649）；实得 ${show(cardChars(old))}`)
  const b = ok(cardChars(old) < cardChars(fresh), 'A-CARD-12b',
    `过期卡必须比未过期卡短（否则"降为 gist"只是贴了个标记）；实得 ${show({ old: cardChars(old), fresh: cardChars(fresh) })}`)
  return a && b
})

withFn(cardFn, 'A-CARD-13', 'refs 必须是本次条目的 id 子集（可追溯，不得凭空）', (fn) => {
  const c = mkCard(dayA, { now: NOW, day: DAY })
  const refs = Array.isArray(c && c.refs) ? c.refs : []
  const ids = new Set(dayA.map((x) => x.id))
  const a = ok(refs.length > 0, 'A-CARD-13', `详情卡必须带 refs（依据的 memory_id）；实得 ${show(refs)}`)
  const b = eq(refs.filter((r) => !ids.has(r)).length, 0, 'A-CARD-13b', 'refs 里不得出现输入之外的 id')
  return a && b
})

withFn(cardFn, 'A-CARD-14', '按天隔离：day 字段必须跟着输入走', (fn) => {
  const a = mkCard(dayA, { now: NOW, day: DAY })
  const b = mkCard(dayB, { now: NOW, day: '2026-03-06' })
  return eq(String((b && b.day) ?? ''), '2026-03-06', 'A-CARD-14',
    `day 必须等于入参 day（否则跨天混卡）；实得 ${show(b && b.day)}`)
})

withFn(cardFn, 'A-CARD-15', '空输入不得凭空生成（反向对照）', (fn) => {
  const c = mkCard([], { now: NOW, day: DAY })
  const t = cardText(c)
  const refs = Array.isArray(c && c.refs) ? c.refs : []
  return ok((c === null || c === undefined || t.length === 0) && refs.length === 0, 'A-CARD-15',
    `无条目的日子不得造出正文或 refs；实得 ${show({ text: t.slice(0, 40), refs })}`)
})

withFn(cardFn, 'A-CARD-16', '确定性：同一入参两次结果必须相同（不读墙钟）', (fn) => {
  const a = mkCard(dayA, { now: NOW, day: DAY })
  const b = mkCard(dayA, { now: NOW, day: DAY })
  return ok(cardText(a) === cardText(b) && String(a && a.valid_until) === String(b && b.valid_until),
    'A-CARD-16', '同一 (entries, now, day) 两次调用必须完全一致（差异说明读了墙钟或随机）')
})

// 三档精度投影必须真的接在生产路径上（审核 J-01 同句："applyPrecision 仍 0 生产调用"）
{
  const declFile = ALL_EXPORTS.find((e) => e.value && e.name === 'applyPrecision')?.file ?? 'retrieval.js'
  const calledBy = CORE_FILES.filter((f) => f !== declFile).filter((f) =>
    /\bapplyPrecision\s*\(/.test(fs.readFileSync(path.join(CORE, f), 'utf8')))
  const registered = PENDING.some((r) => /applyPrecision|精度.*接线|三档.*接线/.test(`${r.id} ${r.item}`))
  ok(calledBy.length > 0 || registered, 'A-CARD-17',
    `§5.6.3 三档精度投影（applyPrecision，定义在 ${declFile}）必须在生产路径被调用，或按待批登记：` +
    `当前调用方 ${show(calledBy)}，登记=${registered}`)
}

// ════════════════════════════════════════════════════════════════
// B-1. §12.6 #21 表格结构完整
// ════════════════════════════════════════════════════════════════
section('B-1 #21 表格结构')

/** 返回"孤立表格行"的 1 基行号：上下都不是表格行 */
function isolatedTableRows(text) {
  const lines = text.split(/\r?\n/)
  const mask = fenceMask(lines)
  const row = (i) => i >= 0 && i < lines.length && !mask[i] && /^\s*\|/.test(lines[i])
  const bad = []
  for (let i = 0; i < lines.length; i++) if (row(i) && !row(i - 1) && !row(i + 1)) bad.push(i + 1)
  return bad
}
// #25 反向对照：先在合成坏样本上证明检查器能红
eq(isolatedTableRows(['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n')).length, 0, 'B21-00', '两行以上的表不得报孤立行')
arrEq(isolatedTableRows(['说明文字', '', '| 孤立 | 行 |', '', '说明文字'].join('\n')), [3], 'B21-01', '被段落包住的单行表必须被报出（行号 3）')
arrEq(isolatedTableRows(['## 标题', '| 孤立 | 行 |'].join('\n')), [2], 'B21-02', '紧贴标题的单行表必须被报出')
arrEq(isolatedTableRows(['```', '| x | y |', '```'].join('\n')), [], 'B21-03', '代码块里的 `|` 行不是表格行，不得误报')
{
  const bad = isolatedTableRows(DOC_RAW)
  arrEq(bad, [], 'B21-04', `设计文档里不得存在脱离表格的孤立行（§12.6 #21）；违规行号 ${show(bad.slice(0, 10))}`)
  const rowCount = DOC_LINES_1.filter((x) => isTableRowAt(x.n - 1)).length
  ok(rowCount >= 100, 'B21-05', `表格行扫描必须真的覆盖到文档（当前 ${rowCount} 行，<100 说明检查器空转）`)
}

// ════════════════════════════════════════════════════════════════
// B-2. §12.6 #22 补丁编号唯一
// ════════════════════════════════════════════════════════════════
section('B-2 #22 补丁编号')

const S16 = sectionIdx(/^## 16\. /, null)
const S16_LINES = S16 ? S16.lines : []
const S16_TABLES = splitTables(S16_LINES)
const s16TableRows = S16_TABLES.flatMap((t) => tableDataRows(t))
const PATCH_RE = /^V\d{3}-[A-Z]+\d*-\d+$/
const BARE_RE = /^([A-Z]\d+-\d+)$/

function patchIdsInRows(rows) {
  return rows.map((r) => cells(r)[0]).filter((c) => PATCH_RE.test(c))
}
function patchDups(rows) {
  const ids = patchIdsInRows(rows)
  const seen = new Map()
  ids.forEach((x) => seen.set(x, (seen.get(x) || 0) + 1))
  return [...seen].filter(([, n]) => n > 1).map(([x]) => x)
}
// 合成反例（#25）：同一编号出现两次必须被抓
{
  const fake = ['| V322-P0-9 | a |', '| V322-P0-9 | b |']
  eq(patchDups(fake).length, 1, 'B22-00', '合成样本里重复的补丁编号必须被检出（检查器自证能红）')
}
{
  const dups = patchDups(s16TableRows)
  arrEq(dups, [], 'B22-01', `§16 各表内的补丁编号必须唯一；重复 ${show(dups)}`)
}
{
  // 裸编号（无 V### 前缀）——违反 §16 自己的 [规范]（doc:1810-1812「禁止裸写 P0-1」）
  // v3.2.6：此处实测 3 条（P1-10/P1-11/P1-12），作为**已登记的文档缺陷**钉在期望集里。
  // v3.2.7（R4）：文档已把三处补成 `V322-P1-10/11/12`，故期望从"恰好这 3 条"改为"**恰好 0 条**"。
  // 强度不降：等式仍是 arrEq（多一条裸编号 → 红）。另加 B22-02a 反向自证"检查器确实能红"，
  // 否则期望集变成空集后，"过滤器写坏了永远返回 []"也会绿——那才是真正的放宽。
  const bare = s16TableRows.map((r) => cells(r)[0]).filter((c) => BARE_RE.test(c))
  arrEq(bare, [], 'B22-02',
    `§16 表格里的补丁编号必须带版本前缀（\`V322-P0-1\`），不得裸写（doc:1810-1812 [规范]）；实得 ${show(bare)}`
    + ' —— v3.2.7 的 R4 已把 3 处裸编号补成 V322- 前缀，故期望 0 条；再出现裸编号必须红')
}
{
  // 检查器自证（合成反例）：过滤规则本身必须既认得出裸编号、也不误伤带前缀的编号
  const synth = ['| V322-P1-10 | a |', '| P1-11 | b |']
  const bareInSynth = synth.map((l) => cells(l)[0]).filter((c) => BARE_RE.test(c))
  arrEq(bareInSynth, ['P1-11'], 'B22-02a',
    '合成样本里恰好只有裸编号被检出（`V322-P1-10` 不得被误判成裸写）→ 证明 B22-02 的期望 0 条不是"过滤器失效"换来的')
}
{
  // 正文引用的编号必须在 §16 表里有定义（引用不得悬空）
  const defined = new Set(patchIdsInRows(s16TableRows))
  const referenced = new Set()
  S16_LINES.forEach((l, i) => {
    if (/^\s*\|/.test(l)) return
    for (const m of l.matchAll(/V\d{3}-[A-Z]+\d*-\d+/g)) referenced.add(m[0])
  })
  const dangling = [...referenced].filter((x) => !defined.has(x))
  arrEq(dangling, [], 'B22-03', `§16 正文引用的补丁编号必须在 §16 表里有定义；悬空 ${show(dangling)}`)
}
{
  // R* 编号：同一张表内不得重复（#15 白名单从文档反推：定义列在第一格）
  const RKEY = /^\*{0,2}(R\d{1,3}[a-z]?)\*{0,2}(\s|$)/
  const R_DEF = /^R\d{1,3}[a-z]?/
  const perTableDups = []
  const definedR = new Set()
  for (const t of splitTables(DOC)) {
    const keys = tableDataRows(t).map((r) => cells(r)[0]).map((c) => (c.match(RKEY) || [])[1]).filter(Boolean)
    keys.forEach((k) => definedR.add(k))
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i)
    if (dup.length) perTableDups.push(...dup)
  }
  arrEq([...new Set(perTableDups)], [], 'B22-04', `同一张表内的 R 编号不得重复；违规 ${show(perTableDups)}`)
  const referencedR = new Set()
  for (const m of DOC_RAW.matchAll(/\bR\d{1,3}[a-z]?\b/g)) referencedR.add(m[0])
  const undef = [...referencedR].filter((r) => !definedR.has(r))
  arrEq(undef, [], 'B22-05', `全文档引用的 R 编号必须都在某张表里被定义（不得引用不存在的规则号）；未定义 ${show(undef)}`)
  ok(definedR.size >= 20, 'B22-06', `R 编号定义集必须被真的扫出来（当前 ${definedR.size} 个，<20 说明第一格解析失效）`)
}

// ════════════════════════════════════════════════════════════════
// B-3. §12.6 #2 人格层数 P0–P7 = 8
// ════════════════════════════════════════════════════════════════
section('B-3 #2 P0–P7 = 8')

const S34 = sectionIdx(/^### 3\.4 /, /^## 4\. /)
const pCells = S34
  ? splitTables(S34.lines).flatMap((t) => tableDataRows(t)).map((r) => (cells(r)[0].match(/^(P\d)$/) || [])[1]).filter(Boolean)
  : []
arrEq(pCells, ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'], 'B2-01', '§3.4 对照表必须逐行列出 P0–P7 共 8 层')
eq(pCells.length, 8, 'B2-02', '人格层数 = 8（§12.6 #2）')
ok(!/\|\s*P8\s*\|/.test(DOC_RAW), 'B2-03', '反向：文档不得出现 P8（八层的上界）')
{
  const s126 = sectionIdx(/^### 12\.6 /, /^### 12\.7 /)
  const rows = s126 ? tableDataRows(splitTables(s126.lines)[0] || { rows: [] }) : []
  const row2 = rows.find((r) => /^\s*\|\s*2\s*\|/.test(r))
  const text2 = row2 ? cells(row2)[2] : ''
  eq(text2, 'P0–P7 = 8', 'B2-04', '§12.6 第 2 项的断言原文必须是 `P0–P7 = 8`')
  ok(/八层/.test(DOC_RAW) && /^### 6\.1 八层/.test(DOC_RAW.split(/\r?\n/).find((l) => /^### 6\.1 /.test(l)) || ''), 'B2-05', '§6.1 标题必须写"八层"（与 #2 同一事实）')
}
{
  const valuesNs = await import(pathToFileURL(path.join(CORE, 'values.js')).href).catch(() => null)
  const PER = valuesNs ? Object.entries(valuesNs).find(([, v]) =>
    v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 8 && Object.keys(v).every((k) => /^P\d$/.test(k)))?.[1] : null
  ok(!!PER, 'B2-06', '实现必须声明人格 8 层（形状：恰好 8 个键且键名形如 P0..P7）')
  setEq(PER ? Object.keys(PER) : [], ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'], 'B2-07', '实现的 8 层键集必须等于 P0..P7')
  {
    const vals = PER ? Object.values(PER).sort((a, b) => a - b) : []
    arrEq(vals, [0, 1, 2, 3, 4, 5, 6, 7], 'B2-08', '8 层的序号必须是 0..7 且无重复（层序守恒）')
  }
  ok(!(PER && 'P8' in PER), 'B2-09', '反向：实现不得多出 P8')
}

// ════════════════════════════════════════════════════════════════
// B-4. §12.6 #24 项数自洽（通用检查器 + 文档应用 + 显式登记）
// ════════════════════════════════════════════════════════════════
section('B-4 #24 项数自洽')

/** 从标题/声明句里取"声明项数"（首个 N 条/项/步/层） */
function declaredCount(line) {
  const m = String(line).match(/(\d+)\s*(条|项|步|层)/)
  return m ? Number(m[1]) : null
}
/** 从"第 A–B 项"取声明项数 */
function declaredRange(line) {
  const m = String(line).match(/第\s*(\d+)\s*[–\-~]\s*(\d+)\s*项/)
  return m ? Number(m[2]) - Number(m[1]) + 1 : null
}
/**
 * 数一个章节的"实际条目数"。
 *   table      —— 第一列是编号（1 / C1 / D1/D2 这类）时按编号去重计数，否则按行计数
 *   table-first—— 只数块里第一张表
 *   code       —— 代码块里的 "N xxx" 编号行
 */
function countItems(blockLines, mode) {
  const tables = splitTables(blockLines)
  const useTables = mode === 'table-first' ? tables.slice(0, 1) : tables
  if (mode === 'code') {
    let inF = false
    let n = 0
    for (const l of blockLines) {
      if (/^\s*```/.test(l)) { inF = !inF; continue }
      if (inF && /^\s*\d+\s+\S/.test(l)) n++
    }
    return n
  }
  const ids = new Set()
  let plain = 0
  for (const t of useTables) {
    for (const r of tableDataRows(t)) {
      const c = cells(r)[0] || ''
      const parts = c.split('/').map((s) => s.trim()).filter(Boolean)
      if (parts.length > 1 || /^[A-Za-z]?\d+$/.test(parts[0])) parts.forEach((p) => ids.add(p))
      else plain++
    }
  }
  return ids.size + plain
}
// 合成自检（#25）：四种形态各一正一反
{
  const t3 = ['| # | x |', '|---|---|', '| 1 | a |', '| 2 | b |', '| 3 | c |']
  eq(countItems(t3, 'table'), 3, 'B24-00', '表格编号 1..3 → 3')
  const h2 = ['| # | x |', '|---|---|', '| 1 | a |', '| 2 | b |']
  eq(declaredCount('### 例（3 条）'), 3, 'B24-01', '声明句解析：3 条 → 3')
  ok(declaredCount('### 例（3 条）') !== countItems(h2, 'table'), 'B24-02', '声明 3 实列 2 必须被判为不自洽（检查器自证能红）')
  const code11 = ['```', ...[...Array(11)].map((_, i) => `${i + 1} 步骤`), '```']
  eq(countItems(code11, 'code'), 11, 'B24-03', '代码块编号 1..11 → 11')
  eq(countItems([], 'table'), 0, 'B24-04', '空块 → 0（声明 5 而实列 0 会被抓，不得当成通过）')
  const paired = ['| # | x |', '|---|---|', '| D1/D2 | a |', '| D5 | b |']
  eq(countItems(paired, 'table'), 3, 'B24-05', '合并行 D1/D2 必须展开成 2 条（否则 20 条会被数成 8）')
}
// 应用：9 个声明点
const COUNT_SITES = [
  { id: '§2.3', head: /^### 2\.3 /, end: /^## 3\. /, mode: 'table' },
  { id: '§7.4', head: /^### 7\.4 /, end: /^### 7\.5 /, mode: 'code' },
  { id: '§12.6', head: /^### 12\.6 /, end: /^### 12\.7 /, mode: 'table-first', claim: () => firstMatch(DOC_RAW, /§12\.6\s*=\s*(\d+)\s*项/) },
  { id: '§12.6-变异表', head: /^### 12\.6 /, end: /^### 12\.7 /, mode: 'table', from: /变异测试/, claim: (lines) => declaredRange(lines.find((l) => /变异测试/.test(l)) || '') },
  { id: '§12.7', head: /^### 12\.7 /, end: /^## 13\. /, mode: 'table' },
  { id: '§15.A', head: /^### 15\.A /, end: /^### 15\.B /, mode: 'table' },
  { id: '§15.B', head: /^### 15\.B /, end: /^## 16\. /, mode: 'table' },
  { id: '§16.1', head: /^### 16\.1 /, end: /^### 16\.2 /, mode: 'table' },
  { id: '§16.2', head: /^### 16\.2 /, end: /^### 16\.3 /, mode: 'table' },
]
const observedCountConflicts = []
const countFacts = {}
for (const site of COUNT_SITES) {
  const s = sectionIdx(site.head, site.end)
  if (!s) { observedCountConflicts.push(`${site.id}:missing`); continue }
  const declared = site.claim ? site.claim(s.lines) : declaredCount(DOC[s.a])
  // `from`：只从某一行起数（§12.6 一个块里有两张表，变异表从"变异测试"那行开始）
  let body = s.lines
  if (site.from) {
    const k = s.lines.findIndex((l) => site.from.test(l))
    body = k >= 0 ? s.lines.slice(k) : []
  }
  const actual = countItems(body, site.mode)
  countFacts[site.id] = { declared, actual }
  if (num(declared) !== num(actual)) observedCountConflicts.push(`${site.id}:${declared}≠${actual}`)
}
// 逐点断言（不可自洽的点必须在下面被**登记**，见 B-5）
const COUNT_CONFLICTS_REGISTERED = ['§15.A:11≠12', '§12.6-变异表:3≠7']
setEq(observedCountConflicts, COUNT_CONFLICTS_REGISTERED, 'B24-06',
  '§12.6 #24「项数自洽」在文档自身的结果，必须与本判据的**显式登记**逐项相等（文档修好了 → 登记要跟着删；否则就是假装一致）')
for (const [id, expect] of [['§2.3', 12], ['§7.4', 11], ['§12.6', 24], ['§12.7', 10], ['§15.B', 7], ['§16.1', 22], ['§16.2', 20]]) {
  const f = countFacts[id] || {}
  eq(num(f.declared), expect, `B24-07:${id}`, `${id} 的声明项数必须仍是 ${expect}（本判据的登记基准）`)
  eq(num(f.actual), expect, `B24-08:${id}`, `${id} 的实列条目数必须仍是 ${expect}`)
}
// §12.7 标题的三段算术自洽（5 + 4 + 1 = 10）
{
  const h = DOC.find((l) => /^### 12\.7 /.test(l)) || ''
  const declared127 = declaredCount(h)
  const adds = [...h.matchAll(/补\s*(\d+)\s*条/g)].map((m) => Number(m[1]))
  const tenth = /补第\s*\d+\s*条/.test(h) ? 1 : 0
  const sum = adds.reduce((a, b) => a + b, 0) + tenth
  eq(sum, declared127, 'B24-09', `§12.7 标题里的分段项数之和（${adds.join('+')}${tenth ? '+1' : ''}=${sum}）必须等于标题声明的总项数（${declared127}）`)
  eq(sum, 10, 'B24-09b', `§12.7 分段项数之和必须等于 10（5 条 + 4 条边界 + 第 10 条）；实得 ${show({ adds, tenth, sum })}`)
}
// §12.6 的现行项数引用只能有一个答案（#18 同一语义一个来源）
{
  const outside16 = DOC.filter((l, i) => (!S16 || i < S16.a) && /12\.6/.test(l) && /\d+\s*项/.test(l))
  const claimed = outside16.flatMap((l) => [...l.matchAll(/(?:§12\.6\s*(?:现为|=)\s*)(\d+)\s*项/g)].map((m) => Number(m[1])))
  ok(claimed.length >= 1, 'B24-10', `§16 之外必须存在对 §12.6 现行项数的引用（版本行 / #24 例），实得 ${show({ lines: outside16.length, claimed })}`)
  everyOf(claimed, (x) => x === 24, 'B24-10b', `§16 之外对 §12.6 项数的引用必须都是 24；实得 ${show(claimed)}`)
  const in16 = DOC.filter((l, i) => S16 && i >= S16.a && /12\.6/.test(l) && /\d+\s*项/.test(l))
  everyOf(in16, (l) => /扩|再增|由|新增/.test(l), 'B24-11', '§16 里对 §12.6 项数的历史引用必须带"扩/再增/由"字样（历史口径不得冒充现行值）')
}
// 带计数声明的标题集合：从文档反推白名单（#15），防止新标题偷跑
{
  const claimHeads = DOC.filter((l) => /^#{2,4} /.test(l) && /\d+\s*(条|项|步)/.test(l))
  eq(claimHeads.length, 7, 'B24-12', `带"N 条/项/步"声明的标题必须恰好 7 个（新增必须同步进本判据）；实得 ${show(claimHeads.map((l) => l.slice(0, 24)))}`)
  everyOf(claimHeads, (l) => COUNT_SITES.some((s) => s.head.test(l)), 'B24-13', '每个带计数声明的标题都必须被 COUNT_SITES 覆盖（不得有标题没人检查）')
}

// ════════════════════════════════════════════════════════════════
// B-5. 文档失守点的显式登记（#10：不自洽就登记，不假装一致）
// ════════════════════════════════════════════════════════════════
section('B-5 失守点登记')

const S15A = sectionIdx(/^### 15\.A /, /^### 15\.B /)
const S15B = sectionIdx(/^### 15\.B /, /^## 16\. /)
const rows15A = S15A ? tableDataRows(splitTables(S15A.lines)[0] || { rows: [] }) : []
const rows15B = S15B ? tableDataRows(splitTables(S15B.lines)[0] || { rows: [] }) : []
const numOfRow = (r) => { const m = (cells(r)[0] || '').match(/^(\d+)$/); return m ? Number(m[1]) : null }
const nums15A = rows15A.map(numOfRow).filter((x) => x !== null)
const nums15B = rows15B.map(numOfRow).filter((x) => x !== null)

// §15.A 标题声明 vs 实列
const declared15A = declaredCount(DOC[S15A ? S15A.a : 0])
eq(nums15A.length, 12, 'B15-00', '§15.A 实列条目数（本判据的登记基准：12 行）')
// §15 编号连续性
arrEq(nums15A, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'B15-01', '§15.A 编号必须是 1..12 连续（标题却写 11 条 → 见 B-5 登记）')
{
  const startB = nums15B[0]
  arrEq(nums15B, [...Array(nums15B.length)].map((_, i) => startB + i), 'B15-02', '§15.B 编号必须从首项起连续')
}
const overlap15 = nums15A.filter((n) => nums15B.includes(n))
arrEq(overlap15, [12], 'B15-03', '§15.A 与 §15.B 的编号交集（本判据登记：恰好 #12 撞号）')
{
  // 守恒恒等式：去重后条目数 == 总数 − 交集数（撞号本身由 B15-03 / B15-06 登记为文档缺陷）
  const all = [...nums15A, ...nums15B]
  eq(new Set(all).size, all.length - overlap15.length, 'B15-04',
    `§15 去重后条目数必须等于 总数(${all.length}) − 交集(${overlap15.length})；` +
    `若不成立说明编号自身有重号（不是 A/B 撞号）`)
}
eq(declared15A, 11, 'B15-05', '§15.A 标题声明的 11 条（登记基准；与实列 12 行的矛盾见下）')

// ── B15-06：文档失守点 —— **推导在本判据，登记只有一份**（pending.js）──────────
// v49 教训：同一份事实被两个判据各算一遍 = **两份真源**。即便两边都断言"集合相等"
// 也能同时绿 —— 因为两边的**集合定义不同**，而 setEq 只跟自己那份比。
// 故本段职责拆开：
//   · 本判据只负责"从文档实测"（规则 A/B/C/D 全写在下面，任何人可复核）
//   · 登记只有 `core/pending.js` 的 DOC_SELF_INCONSISTENCIES 一份，本判据只读不写
//   · 两边严格相等 ⇒ 文档修好一条（实测变小、登记没删）→ 红；
//     有人偷偷加一条登记（实测没那么大）→ 也红
const S16BARE = s16TableRows.map((r) => cells(r)[0]).filter((c) => BARE_RE.test(c))
const MUTANT_FACT = countFacts['§12.6-变异表'] || { declared: null, actual: null }
const docSelfConflicts = []
// 规则 A（计数）：§15.x 标题的「N 条」vs 该节表格实列行数
if (declared15A !== nums15A.length) docSelfConflicts.push(`§15.A:${declared15A}≠${nums15A.length}`)
// 规则 B（重号）：§15.A 行号与 §15.B 行号交叉
if (overlap15.length > 0) docSelfConflicts.push(`§15.A/§15.B:重号${overlap15.join(',')}`)
// 规则 C（声明项数）：§12.6 声明「第 15–17 项」= 3 项，其下表实列 7 行
if (num(MUTANT_FACT.declared) !== num(MUTANT_FACT.actual)) {
  docSelfConflicts.push(`§12.6:${MUTANT_FACT.declared}≠${MUTANT_FACT.actual}`)
}
// 规则 D（前缀）：§16 表格里**裸写**补丁号（doc:1810-1812 [规范]「禁止裸写 P0-1」）
if (S16BARE.length > 0) docSelfConflicts.push(`§16.4:裸编号(${S16BARE.join(',')})`)

let DOC_SELF_INCONSISTENCIES = null
try {
  const pm = await import(pathToFileURL(path.join(CORE, 'pending.js')).href)
  DOC_SELF_INCONSISTENCIES = Array.isArray(pm.DOC_SELF_INCONSISTENCIES) ? [...pm.DOC_SELF_INCONSISTENCIES] : null
} catch { DOC_SELF_INCONSISTENCIES = null }
ok(Array.isArray(DOC_SELF_INCONSISTENCIES) && DOC_SELF_INCONSISTENCIES.length > 0, 'B15-11',
  'pending.js 必须导出非空 `DOC_SELF_INCONSISTENCIES`（文档失守点的唯一登记；本判据只读不写）')

setEq(docSelfConflicts, DOC_SELF_INCONSISTENCIES || [], 'B15-06',
  `文档实测的失守点必须与 pending.js 的**唯一登记**严格相等（多一条/少一条都要动登记；规则 A/B/C/D 见本段代码）`)
{
  // 登记项必须逐条仍是"文档缺陷"，不得凭空登记（对登记做反向核对，而不是自比）
  ok(docSelfConflicts.includes('§15.A:11≠12'), 'B15-07', '规则 A：§15.A 标题"11 条" vs 实列 12 行，必须被实测到并登记')
  ok(docSelfConflicts.includes('§15.A/§15.B:重号12'), 'B15-08', '规则 B：§15.B 从 12 起编号 → 与 §15.A #12 撞号，必须被实测到并登记')
  ok(docSelfConflicts.some((x) => x.startsWith('§12.6:')), 'B15-09', '规则 C：§12.6 变异表"第 15–17 项" vs 实列 7 行，必须被实测到并登记')
  ok(S16BARE.length === 0 || docSelfConflicts.some((x) => x.startsWith('§16.4:')), 'B15-10',
    `规则 D：§16 表格里若存在裸补丁号（当前 ${show(S16BARE)}，doc:1895-1897），必须进实测集并登记`)
}

// ════════════════════════════════════════════════════════════════
// B-6. §12.6 #23 未决清单覆盖（正文 ↔ §15 ↔ 实现侧台账）
// ════════════════════════════════════════════════════════════════
section('B-6 #23 未决覆盖')

// 正文 `[未决]` 主题（排除：标记定义行 ×2 + §12.6 自述行 ×2）
const S126 = sectionIdx(/^### 12\.6 /, /^### 12\.7 /)
const excluded = []
const undecidedLines = []
DOC_LINES_1.forEach((x) => {
  if (!x.t.includes('[未决]')) return
  const in126 = S126 && x.n - 1 >= S126.a && x.n - 1 < S126.b
  const isMarkerDef = /状态标记/.test(x.t) || /凡是"已验证"/.test(x.t)
  if (isMarkerDef || in126) excluded.push({ n: x.n, why: isMarkerDef ? '标记定义/证据等级规则' : '§12.6 自述检查项' })
  else undecidedLines.push({ n: x.n, t: x.t })
})
eq(excluded.length, 4, 'B23-00', `被排除的 \`[未决]\` 行必须是 4 行（定义 2 + §12.6 自述 2）；实得 ${show(excluded.map((e) => e.n))}`)
everyOf(excluded, (e) => e.why.length > 0, 'B23-01', '被排除的行必须逐条写明理由（不得静默跳过）')
eq(undecidedLines.length, 15, 'B23-02', `正文独立 \`[未决]\` 主题数必须是 15（§15/#23 的分母）；实得 ${show(undecidedLines.map((u) => u.n))}`)

/** 主题锚点：每条 `[未决]` 一个主题；锚点用于与 §15 行 / 台账条目做匹配 */
const TOPICS = [
  { id: 'T01', kw: ['logical_table'], t15: ['实体映射'], impl: ['映射表', 'logical_table'], what: '§4.1 四级实体映射表' },
  { id: 'T02', kw: ['向量余弦'], t15: ['向量余弦'], impl: ['向量余弦', '2-gram'], what: '§5.2 合并是否用向量余弦' },
  { id: 'T03', kw: ['last_recalled_at'], t15: ['last_recalled_at'], impl: ['last_recalled_at'], what: '被自动召回是否算使用' },
  { id: 'T04', kw: ['两个指标的门槛'], t15: ['门槛'], impl: ['门槛', 'threshold'], what: '两个指标的门槛' },
  { id: 'T05', kw: ['memory_events'], t15: ['memory_events'], impl: ['memory_events'], what: '是否落地 memory_events' },
  { id: 'T06', kw: ['6 个基础维'], t15: ['6 个基础维'], impl: ['6 个基础维', '规则正文'], what: '§6.3 规则正文' },
  { id: 'T07', kw: ['120 字'], t15: ['120 字'], impl: ['120 字', '身份锚'], what: '锚超 120 字' },
  { id: 'T08', kw: ['宿主压缩'], t15: ['宿主压缩'], impl: ['宿主压缩', '§7.6'], what: '§7.6 宿主压缩边界' },
  { id: 'T09', kw: ['对外暴露方法'], t15: ['对外暴露方法'], impl: ['暴露方法', 'exposed'], what: '对外暴露方法数' },
  { id: 'T10', kw: ['24 工具'], t15: ['工具目录', '工具映射'], impl: ['工具映射', '24 工具'], what: '24 工具 → 13 方法映射表' },
  { id: 'T11', kw: ['迁移映射'], t15: ['迁移映射', '旧码'], impl: ['迁移映射', '旧码', 'MIGRAT'], what: '旧码→新码迁移映射' },
  { id: 'T12', kw: ['backupRetentionDays'], t15: ['backupRetentionDays'], impl: ['backupRetentionDays'], what: '备份保留期默认值' },
  { id: 'T13', kw: ['production-recall@5'], t15: ['production-recall'], impl: ['production-recall'], what: 'production-recall@5 门槛' },
  { id: 'T14', kw: ['lifecycle-filter-loss@5'], t15: ['lifecycle-filter-loss'], impl: ['lifecycle-filter-loss'], what: 'lifecycle-filter-loss@5 门槛' },
  { id: 'T15', kw: ['end_to_end_p95'], t15: ['end_to_end_p95'], impl: ['end_to_end_p95'], what: 'end_to_end_p95 门槛' },
]
// 主题 ↔ 正文行：必须双射（新增 `[未决]` 而不同步本表 → 红）
{
  const m = TOPICS.map((t) => undecidedLines.filter((u) => t.kw.some((k) => u.t.includes(k))).map((u) => u.n))
  const eachTopic1 = m.every((x) => x.length === 1)
  const eachLine1 = undecidedLines.every((u) => m.filter((x) => x.includes(u.n)).length === 1)
  const covered = new Set(m.flat())
  ok(eachTopic1 && eachLine1 && covered.size === undecidedLines.length, 'B23-03',
    `\`[未决]\` 主题锚点必须与正文行一一对应（每主题命中 1 行、每行只被 1 主题命中）；主题命中=${show(m)}`)
}
// §15 覆盖：每个 `[未决]` 必须在 §15 有对应条目
const S15_TEXT = (S15A ? S15A.lines.join('\n') : '') + '\n' + (S15B ? S15B.lines.join('\n') : '')
const uncovered15 = TOPICS.filter((t) => !t.t15.some((k) => S15_TEXT.includes(k))).map((t) => t.id)
{
  // 登记：文档自身承认没覆盖的那两条（审核 U-10 / U-11）
  const REG = ['T10', 'T11']
  setEq(uncovered15, REG, 'B23-04', '正文 `[未决]` 在 §15 的未覆盖集合必须与本判据登记逐项相等（§12.6 #23）')
  ok(uncovered15.length === 0 || REG.length > 0, 'B23-05', '未覆盖项不得被当成已覆盖（§12.6 #23 要求"§15 条目数 ≥ 正文主题数"）')
  const total15 = nums15A.length + nums15B.length
  ok(total15 >= TOPICS.length, 'B23-06', `§15 条目数（${total15}）必须 ≥ 正文 \`[未决]\` 独立主题数（${TOPICS.length}）`)
}
// 实现侧登记：pending.js 或 doc-ambiguities.md
{
  const ambPath = path.join(CORE, 'doc-ambiguities.md')
  const AMB = fs.existsSync(ambPath) ? fs.readFileSync(ambPath, 'utf8') : ''
  ok(AMB.length > 0, 'B23-07', 'doc-ambiguities.md 必须存在且非空（实现侧登记面之一）')
  const PENDING_TEXT = PENDING.map((p) => `${p.id} ${p.item} ${p.docRef} ${p.docAnchor ?? ''} ${p.anchorRef ?? ''}`).join('\n')
  const LEDGER = PENDING_TEXT + '\n' + AMB
  const unregistered = TOPICS.filter((t) => !t.impl.some((k) => LEDGER.includes(k))).map((t) => `${t.id}(${t.what})`)
  arrEq(unregistered, [], 'B23-08',
    `每个正文 \`[未决]\` 主题都必须在 next/core/pending.js 或 doc-ambiguities.md 里有登记（§12.6 #23 / 审核"成本最低收益最高"一条）；未登记 ${show(unregistered)}`)
  // 台账本身必须是干净的（缺字段/重复 id/batch 非整数）
  let problems = []
  try {
    const pm = await import(pathToFileURL(path.join(CORE, 'pending.js')).href)
    problems = typeof pm.ledgerProblems === 'function' ? pm.ledgerProblems() : ['ledgerProblems() 缺失']
  } catch (e) { problems = ['pending.js 无法装载：' + e.message] }
  arrEq(problems, [], 'B23-09', `pending.js 台账卫生检查必须 0 问题（缺字段 / 重复 id / batch 非整数）；实得 ${show(problems)}`)
  // 登记不得靠"关键词蒙混"：pending 条目必须带文档锚
  everyOf(PENDING, (p) => typeof p.docAnchor === 'string' && p.docAnchor.length >= 4, 'B23-10',
    '每条 pending 登记都必须带 ≥4 字的 docAnchor（否则"登记"无法被文档改动触发）')
}

// ════════════════════════════════════════════════════════════════
// 汇总（#13）
// ════════════════════════════════════════════════════════════════
console.log('\n── 分段统计 ─────────')
for (const [name, s] of secStats) {
  if (s.p + s.f === 0) continue
  console.log(`  ${name.padEnd(22)} ${String(s.p).padStart(3)} 通过 / ${String(s.f).padStart(3)} 失败`)
}
console.log('\n── 失败明细 ─────────')
if (fails.length === 0) console.log('  （无）')
else fails.forEach((f) => console.log('  ✗ ' + f))
const total = pass + fails.length
console.log('')
console.log(`结果：${pass} 通过 / ${fails.length} 失败   （共 ${total} 条断言）`)
if (fails.length > 0) process.exit(1)
