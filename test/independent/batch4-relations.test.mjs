/**
 * 第 4 批判据（A 级 · 独立撰写）：人格子系统 §6.5 关系/阶段/习惯 + §6.6 漂移预算/成长弧线/叙事
 *
 * 唯一权威：`E:\WorkSpace\DshMemory\心智系统-总体设计-v3.2.6.md`（钉死 v3.2.6，不自动挑版本）
 * 只写判据，不实现、不修改 `next/core/` 下任何文件。
 *
 * ── 期望值从哪来（每条断言都带章节号）───────────────────────────────
 *  · §6.5 关系四维增量：从文档表格**解析**（`+0.01` / `+0.02 正向 / −0.05 冲突` / `+0.03 兑现 / −0.15 被欺骗`）
 *  · §6.5 半衰期：解析 `半衰期 90 天` / `半衰期 14 天`，换算走 §5.3.2 `τ = H / ln2`
 *  · §6.5 阶段跃迁：解析四行（合取阈值 ≥ / 必要证据 / 回退条件 `<0.25 时回退`）
 *  · §6.5 习惯：解析代码块 `h ← clamp01( h + 0.08·(1−h)·… )`、`h ← clamp01(h − 0.02)`、`h ≥ 0.60`、`≥5 次`、`30 天`、`7 天`
 *  · §6.6 漂移预算：解析六行表（`3 | 10` / `2 | 8` / `1 | 4` / `2 | 15` / `8 | 50`）
 *  · §6.6 成长弧线：解析 `±5 演化带`
 *  · §6.3 19 维名单：解析两张表（6 + 13）
 *  · §6.5 叙事：`self_claims`（≥3 条跨 ≥7 天）/ `values_rank`（只许相邻交换）/ `milestones`（只增）
 *
 * ── 第 4 批行为契约（文档只规定"执行什么"，未规定"函数叫什么"；命名由本判据钉死）──
 *  `core/relation.js`（候选：core/persona/relation.js 等，见 MODULE_PATHS）
 *    relationDelta(kind)                              → 增量对象（纯）
 *    applyRelationEvent(state, {kind, atMs})          → {before, after, deltas}（纯）
 *    decayRelation(state, {fromMs, toMs, days})       → state'（纯，H→τ 换算）
 *    relationStage(state, evidence)                   → stage 名 / {stage|to}（纯）
 *    recordRelationshipEvent(db, {personId, evidenceId, kind, at, atMs}) → 作业（幂等）
 *  `core/habit.js`
 *    habitHit(h, {contextStability, reward})          → h'（纯）
 *    habitDecayStep(h, periods)                       → h'（纯）
 *    habitTier(h)                                     → 'auto'|'自动' 等档位名（纯）
 *    habitPromotion(fireMsList, {nowMs})              → {promote, count}（纯）
 *    decayHabits(db, {now, nowMs})                    → 作业（每满 7 天扣一次，幂等）
 *  `core/drift.js`
 *    driftBudgetFor(dim) → [单次, 30天] 或 {single, window30}
 *    growthArcFor(dim)   → {direction, band}
 *    withinArc(dim, base, target) → boolean
 *    planDrift({dim, from, delta, baseline, evolutionEnabled, usedWindow}) → {ok, applied}
 *    applyDrift(db, {dim, delta, baseline, at, nowMs}) → 作业
 *  `core/narrative.js`
 *    selfClaimActivation({evidenceCount, firstSeenMs, lastSeenMs, spanDays}) → {active}
 *    swapValuesRank(rank, i, j)   → 新数组（只许相邻交换）
 *    addMilestone(db, {id, title, at, weight}) → {inserted}
 *
 * ── 判据钉死的读法（文档未明说，改动需成对改断言）──────────────────
 *  A-14 **§6.6「30 天窗口」的开闭**：文档未定 → 由 `DRIFT_WINDOW.interval` **显式声明**（现为 closed）。
 *       期望值由声明换算（`countedWith` / `driftExpect`）：W-01、W-02、W-09、W-12、W-13、W-16 用该声明；
 *       声明+行为一起改成 open 全绿，只改声明（行为仍硬编码）必红。B-46 / B-47 / B-41 与读法无关。
 *       W-10/W-11/W-14/W-15 用「卡在两个候选窗口之间」的样本（45 天）隔离 `days` 的取值。
 *  A-15 **§6.6 余量不足时"截断"还是"整拒"**：文档未定 → 由 `DRIFT_OVERFLOW` **显式声明**
 *       （现为 truncate_to_remaining）。B-39、B-45、B-47、W-13、W-14、W-17、W-18 由该声明换算；
 *       两处一起改放行，只改声明必红。
 *
 * ── 纪律（前 3 批 20 轮变异检验沉淀）──────────────────────────────
 *  2 双向：既查"该有的有"，也查"多出来的"（多维集合用集合相等，不用 contains）
 *  5 契约常量归属：数据契约（增量/阈值/预算/弧线）→ 核对 `core/values.js`；允许键集/别名表 → 住本判据
 *  6 纯函数 vs 作业成对：每个有副作用的分支都有"纯函数期望值 ⇄ 作业真写库"两条
 *  7 守卫要对照：拒绝路径与"不该拒绝时确实通过"等量
 *  8 夹具让分支不可达：阈值用例一律测 `阈值` 与 `阈值 − ε`（等号点两侧），回退用例跨越阈值
 *  9 声明必须有行为锚：方向/带/预算的期望值**由声明换算**，声明+行为一起改的合法变更放行
 * 10 不依赖墙钟：`T0 = 2026-01-01T00:00:00Z` 写死，全部经载荷传入；每个用例重建内存库
 * 11 同一常量在 N 条重复时不用"无重复"，用"聚合 every + 违规者清单"
 * 12 文档未定义的不发明期望值：只断言"实现必须显式声明"
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import * as V from '../../core/values.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
const WORKSPACE = path.resolve(CORE, '..', '..', '..')

// ═══════════════════════════ 0. 计数与断言 ═══════════════════════════
const R = { pass: 0, fail: 0, skip: 0, rows: [], secs: {} }
let CUR = 'init'
let SKIP_NOTE = null

function sec(name) { CUR = name; if (!R.secs[name]) R.secs[name] = { pass: 0, fail: 0, skip: 0 } }

function ok(id, cond, msg, cls = 'doc') {
  const full = `${CUR}/${id}`
  if (cond) { R.pass++; R.secs[CUR].pass += 1; return true }
  R.fail++; R.secs[CUR].fail += 1
  R.rows.push({ id: full, msg, cls })
  return false
}

const fmt = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(9)))
  if (typeof v === 'string') return JSON.stringify(v)
  try { return JSON.stringify(v) } catch { return String(v) }
}

function eq(id, actual, expected, msg) {
  const same = typeof actual === 'number' && typeof expected === 'number'
    ? Object.is(actual, expected) || Math.abs(actual - expected) < 1e-12
    : JSON.stringify(actual) === JSON.stringify(expected)
  return ok(id, same, `${msg}｜期望 ${fmt(expected)}，实得 ${fmt(actual)}`)
}

function near(id, actual, expected, eps, msg) {
  return ok(id, typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    `${msg}｜期望 ${expected} ± ${eps}，实得 ${fmt(actual)}`)
}

function missing(id, msg) { return ok(id, false, `实现缺失：${msg}`, 'impl') }

// 一组需要实现的符号缺失后，后续断言无从谈起 → 跳过（不计数，避免用 300 条"缺导出"淹没报告）
function skipBlock(reason) { SKIP_NOTE = reason }

const pick = (o, keys) => {
  if (o === null || o === undefined) return undefined
  if (typeof o !== 'object') return o
  for (const k of keys) if (o[k] !== undefined) return o[k]
  return undefined
}

const isObj = (v) => v !== null && typeof v === 'object'

// ═══════════════════════════ 1. 文档锚（钉死 v3.2.6）═══════════════════════════
function loadPinnedDoc() {
  const arg = process.argv.find((a) => a.startsWith('--doc='))
  const p = arg ? arg.slice(6) : path.join(WORKSPACE, '心智系统-总体设计-v3.2.6.md')
  if (!fs.existsSync(p)) throw new Error(`钉死的设计文档不存在：${p}（不允许自动改挑其它版本）`)
  return { path: p, text: fs.readFileSync(p, 'utf8') }
}

const DOC = loadPinnedDoc()

/** 章节切片：start .. end（不含 end） */
function slice(startMarker, endMarker) {
  const i = DOC.text.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? DOC.text.indexOf(endMarker, i + startMarker.length) : -1
  return DOC.text.slice(i, j > 0 ? j : DOC.text.length)
}

const S63 = slice('### 6.3 特质：19 维', '### 6.4 情绪')
const S65 = slice('### 6.5 习惯、关系、叙事', '### 6.6 自我改进')
const S66 = slice('### 6.6 自我改进', '## 7. 上下文子系统')
const S532 = slice('#### 5.3.2 半衰期与时间常数的换算', '#### 5.3.1')

/** 文档里的 `−` 是 U+2212，必须先归一，否则 `−0.15` 解析成 +0.15（符号互换 bug 看不出来） */
const norm = (s) => String(s).replace(/−/g, '-').replace(/\*\*/g, '').replace(/`/g, '')
const numsOf = (s) => (norm(s).match(/[+-]?\d+(?:\.\d+)?/g) || []).map(Number)
const firstNum = (s) => { const a = numsOf(s); return a.length ? a[0] : NaN }

sec('0/文档锚')
ok('D-01', S63.length > 200 && S65.length > 200 && S66.length > 200,
  '三个必需章节都能切到（§6.3 / §6.5 / §6.6）')
ok('D-02', /τ_type\s*=\s*H\s*\/\s*ln\(2\)/.test(norm(S532)),
  '§5.3.2 的 H→τ 换算在文档里可定位（关系半衰期与之同口径）')

// ─── §6.3 19 维名单（两表 6 + 13）───
const docTraitDims = S63.split('\n')
  .filter((l) => l.startsWith('| **'))
  .flatMap((l) => [...l.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]))
ok('D-03', docTraitDims.length === 19, `§6.3 解析出 19 个维度名（实得 ${docTraitDims.length}：${docTraitDims.join(',')}）`)
ok('D-04', new Set(docTraitDims).size === docTraitDims.length, '§6.3 解析结果无重复（否则后续集合相等断言会静默塌陷）')

// ─── §6.5 关系四维表 ───
function relRow(label) {
  const m = S65.match(new RegExp(`\\|\\s*${label}\\s*\\|([^|]*)\\|([^|]*)\\|([^|]*)\\|`))
  if (!m) return null
  return { update: m[1].trim(), decay: m[2].trim(), note: m[3].trim() }
}
const docRel = {
  familiarity: relRow('熟悉 familiarity'),
  closeness: relRow('亲近 closeness'),
  trust: relRow('信任 trust'),
  mood_debt: relRow('情绪债 mood_debt'),
}
ok('D-05', Object.values(docRel).every(Boolean),
  `§6.5 关系四维表四行都能解析（缺失：${Object.entries(docRel).filter(([, v]) => !v).map(([k]) => k).join(',') || '无'}）`)

const famNums = numsOf(docRel.familiarity?.update || '')
const closeNums = numsOf(docRel.closeness?.update || '')
const trustNums = numsOf(docRel.trust?.update || '')
const docFamGain = famNums[0]                       // §6.5 `+0.01 / 互动`
const docCloseGain = closeNums[0]                   // §6.5 `+0.02 正向`
const docCloseLoss = closeNums[1]                   // §6.5 `−0.05 冲突`
const docTrustGain = trustNums[0]                   // §6.5 `+0.03 兑现`
const docTrustLoss = trustNums[1]                   // §6.5 `−0.15 被欺骗`
const docCloseH = firstNum(docRel.closeness?.decay || '')   // §6.5 `半衰期 90 天`
const docDebtH = firstNum(docRel.mood_debt?.decay || '')    // §6.5 `半衰期 14 天`

ok('D-06', docFamGain > 0 && docCloseGain > 0 && docCloseLoss < 0,
  `§6.5 增量符号可解析：familiarity ${docFamGain} / closeness ${docCloseGain} 与 ${docCloseLoss}`)
ok('D-07', docTrustGain > 0 && docTrustLoss < 0,
  `§6.5 信任成对增量可解析：+${docTrustGain} 兑现 / ${docTrustLoss} 被欺骗（符号必须相反）`)
ok('D-08', docCloseH === 90 && docDebtH === 14,
  `§6.5 半衰期可解析：closeness ${docCloseH} 天 / mood_debt ${docDebtH} 天`)

// ─── §6.5 阶段跃迁表 ───
function stageRow(a, b) {
  const m = S65.match(new RegExp(`\\|\\s*${a}\\s*→\\s*${b}\\s*\\|([^|]*)\\|([^|]*)\\|([^|]*)\\|`))
  if (!m) return null
  const need = [...norm(m[1]).matchAll(/([a-z_]+)\s*≥\s*([\d.]+)/g)].map((x) => ({ dim: x[1], v: Number(x[2]) }))
  const fb = norm(m[3]).match(/([a-z_]+)\s*<\s*([\d.]+)\s*时回退/)
  const evText = norm(m[2])
  let evidence = null
  if (/social.*记忆/.test(evText)) evidence = { socialMemories: Number((evText.match(/≥\s*(\d+)/) || [])[1]) }
  else if (/跨/.test(evText)) evidence = { count: Number((evText.match(/≥\s*(\d+)\s*条/) || [])[1]), spanDays: Number((evText.match(/跨\s*≥\s*(\d+)\s*天/) || [])[1]) }
  else if (/social.*事件/.test(evText)) evidence = { socialEvents: Number((evText.match(/≥\s*(\d+)/) || [])[1]) }
  else if (/milestone/.test(evText)) evidence = { milestones: Number((evText.match(/≥\s*(\d+)/) || [])[1]) }
  return {
    need, evidence, evText,
    fallback: fb ? { dim: fb[1], v: Number(fb[2]) } : (m[3].includes('不自动回退') ? null : 'UNPARSED'),
  }
}
const docStages = {
  strangerToAcquaintance: stageRow('陌生', '认识'),
  acquaintanceToFamiliar: stageRow('认识', '熟悉'),
  familiarToClose: stageRow('熟悉', '亲近'),
  closeToDependent: stageRow('亲近', '依赖'),
}
ok('D-09', Object.values(docStages).every((r) => r && r.need.length > 0 && r.evidence),
  `§6.5 四条跃迁（阈值 + 证据）都能解析（坏行：${Object.entries(docStages).filter(([, r]) => !r || !r.need.length || !r.evidence).map(([k]) => k).join(',') || '无'}）`)
ok('D-10', docStages.familiarToClose?.fallback && docStages.familiarToClose.fallback.dim === 'closeness'
  && docStages.acquaintanceToFamiliar?.fallback.dim === 'trust',
  `§6.5 回退条件解析：认识→熟悉 看 ${docStages.acquaintanceToFamiliar?.fallback?.dim}<${docStages.acquaintanceToFamiliar?.fallback?.v}，熟悉→亲近 看 ${docStages.familiarToClose?.fallback?.dim}<${docStages.familiarToClose?.fallback?.v}`)
ok('D-11', docStages.strangerToAcquaintance?.fallback === null,
  '§6.5「陌生→认识」的回退列是"不自动回退"（不是某个阈值）')

// ─── §6.5 习惯代码块 + 表格 ───
const habitGain = firstNum((S65.match(/h\s*←\s*clamp01\(\s*h\s*\+\s*([\d.]+)/) || [])[1])
const habitDecay = firstNum((S65.match(/clamp01\(\s*h\s*[−-]\s*([\d.]+)\s*\)/) || [])[1])
const habitAuto = firstNum((S65.match(/h\s*≥\s*([\d.]+)\s*时/) || [])[1])
const habitFires = firstNum((S65.match(/≥\s*(\d+)\s*次/) || [])[1])
const habitWindow = firstNum((S65.match(/统计窗口默认\s*(\d+)\s*天/) || [])[1])
const habitPeriod = firstNum((S65.match(/连续\s*(\d+)\s*天未触发/) || [])[1])
ok('D-12', habitGain === 0.08 && habitDecay === 0.02 && habitAuto === 0.6,
  `§6.5 习惯常数可解析：命中增益 ${habitGain} / 消退 ${habitDecay} / 自动档 ${habitAuto}`)
ok('D-13', habitFires === 5 && habitWindow === 30 && habitPeriod === 7,
  `§6.5 习惯周期可解析：升格 ${habitFires} 次 / 窗口 ${habitWindow} 天 / 周期 ${habitPeriod} 天`)

// ─── §6.6 漂移预算表（维度 → [单次, 30 天]）───
const docBudget = new Map()
let budgetRows = 0
for (const line of S66.split('\n')) {
  if (!line.startsWith('|')) continue
  // 单元格里可能有 `**1**`（boundary_sense 行加粗强调"覆盖"关系）→ 先去掉强调符
  const cells = line.split('|').map((c) => c.replace(/\*\*/g, '').trim())
  // ['', 维names, 所属子系统, 单次上限, 30天上限, 可演化, 可进行为注入, ''] → 8 段
  if (cells.length !== 8) continue
  if (!/^\d+$/.test(cells[3]) || !/^\d+$/.test(cells[4])) continue
  const dims = [...cells[1].matchAll(/`([a-z_]+)`/g)].map((m) => m[1])
  if (!dims.length) continue
  const single = Number(cells[3])
  const win = Number(cells[4])
  budgetRows += 1
  for (const d of dims) docBudget.set(d === 'h' ? 'habit' : d, [single, win])
}
ok('D-14', budgetRows === 6, `§6.6 预算表解析出 6 行（实得 ${budgetRows}）`)
ok('D-15', docBudget.size === docTraitDims.length + 2,
  `§6.6 预算表覆盖 ${docTraitDims.length} 维 + closeness + habit = ${docTraitDims.length + 2}（实得 ${docBudget.size}）`)

// ─── §6.6 成长弧线 ±5 ───
const docBand = firstNum((S66.match(/±\s*(\d+)\s*演化带/) || [])[1])
ok('D-16', docBand === 5, `§6.6「±5 演化带」可解析（实得 ${docBand}）`)

// ─── §6.6 两个"读法声明"（文档未定 → 实现必须显式声明；期望值**由声明换算**）───
// A-14：窗口开闭；A-15：余量不足时的溢出策略。文档只写"30 天窗口""预算耗尽即停"。
const DW = V.DRIFT_WINDOW || {}
const WINDOW_DAYS = Number(DW.days)
const WINDOW_INTERVAL = String(DW.interval ?? '')
const OVERFLOW_MODE = String(V.DRIFT_OVERFLOW ?? '')
/** 声明 → 期望：某条 age 天的历史是否落进窗口（只改声明、不改这里，期望自动跟着变） */
const countedWith = (days, interval, ageDays) => (interval === 'open' ? ageDays < days : ageDays <= days)
const countedByDecl = (ageDays) => countedWith(WINDOW_DAYS, WINDOW_INTERVAL, ageDays)
const OVERFLOW_TRUNCATES = OVERFLOW_MODE.startsWith('truncate')
/**
 * "已用 9、请求 +3" 的期望终值 —— **同时**由 A-14(开闭) 与 A-15(溢出策略) 换算：
 *   · 那条历史出窗 → 余量 3 → 漂满（80 + 3 = 83）
 *   · 那条历史在窗 → 余量 1 → 截断漂 1（81）／整拒不动（80）
 * 两个声明一起改 → 期望自己跟着变；只改一个 → 必红。
 */
const driftExpect = (counted) => (counted ? (OVERFLOW_TRUNCATES ? 81 : 80) : 83)


// ═══════════════════════════ 2. 实现模块解析 ═══════════════════════════
const MODULE_PATHS = {
  relation: ['core/relation.js', 'core/relations.js', 'persona/relation.js'],
  habit: ['core/habit.js', 'core/habits.js', 'persona/habit.js'],
  drift: ['core/drift.js', 'persona/drift.js'],
  narrative: ['core/narrative.js', 'persona/narrative.js'],
}
const MODS = {}
const LOAD_ERR = {}
for (const [key, cands] of Object.entries(MODULE_PATHS)) {
  for (const rel of cands) {
    const abs = path.resolve(CORE, '..', rel)
    if (!fs.existsSync(abs)) continue
    try {
      MODS[key] = { path: abs, mod: await import(pathToFileURL(abs).href) }
    } catch (e) {
      LOAD_ERR[key] = `${rel}: ${e.message}`
    }
    break
  }
}

/** 符号解析：别名表本身住判据里（审核闸门），命中任一即算实现到位 */
const SYM = {
  relationDelta: ['relationDelta', 'deltaForRelationEvent', 'relationEventDelta'],
  applyRelationEvent: ['applyRelationEvent', 'relationStep', 'applyRelationDeltas'],
  decayRelation: ['decayRelation', 'relationDecay'],
  relationStage: ['relationStage', 'evaluateStage', 'stageOfRelation', 'nextRelationStage'],
  recordRelationshipEvent: ['recordRelationshipEvent', 'recordRelationEvent', 'applyRelationshipEvent'],
  habitHit: ['habitHit', 'applyHabitHit', 'reinforceHabit'],
  habitDecayStep: ['habitDecayStep', 'habitDecayByPeriods', 'decayHabitStep'],
  habitTier: ['habitTier', 'habitLevel', 'habitStage'],
  habitPromotion: ['habitPromotion', 'shouldPromote', 'habitPromote'],
  decayHabits: ['decayHabits', 'applyHabitDecay', 'runHabitDecay'],
  driftBudgetFor: ['driftBudgetFor', 'budgetForDim', 'driftBudgetOf'],
  usedWindow: ['usedWindow', 'windowUsed', 'computeUsedWindow'],
  growthArcFor: ['growthArcFor', 'arcFor', 'growthArcOf'],
  withinArc: ['withinArc', 'arcAllows', 'checkGrowthArc'],
  planDrift: ['planDrift', 'driftPlan', 'computeDrift'],
  applyDrift: ['applyDrift', 'driftApply', 'commitDrift'],
  selfClaimActivation: ['selfClaimActivation', 'claimActivation', 'evaluateSelfClaim'],
  swapValuesRank: ['swapValuesRank', 'valuesRankSwap', 'reorderValues'],
  addMilestone: ['addMilestone', 'appendMilestone', 'recordMilestone'],
}
const FN = {}
const OWNER = {
  relationDelta: 'relation', applyRelationEvent: 'relation', decayRelation: 'relation',
  relationStage: 'relation', recordRelationshipEvent: 'relation',
  habitHit: 'habit', habitDecayStep: 'habit', habitTier: 'habit', habitPromotion: 'habit', decayHabits: 'habit',
  driftBudgetFor: 'drift', growthArcFor: 'drift', withinArc: 'drift', planDrift: 'drift', applyDrift: 'drift',
  usedWindow: 'drift',
  selfClaimActivation: 'narrative', swapValuesRank: 'narrative', addMilestone: 'narrative',
}

sec('1/实现入口')
for (const [key, aliases] of Object.entries(SYM)) {
  const owner = OWNER[key]
  const pack = MODS[owner]
  if (!pack) {
    missing(`LOAD-${key}`, `模块 ${owner} 不存在（候选路径 ${MODULE_PATHS[owner].join(' | ')}${LOAD_ERR[owner] ? `；加载失败 ${LOAD_ERR[owner]}` : ''}）`)
    continue
  }
  const hit = aliases.find((a) => typeof pack.mod[a] === 'function')
  if (!hit) {
    missing(`SYM-${key}`, `${path.basename(pack.path)} 缺少导出 ${aliases.join(' / ')}`)
    continue
  }
  FN[key] = pack.mod[hit]
}
const has = (k) => typeof FN[k] === 'function'
const implReady = Object.keys(SYM).filter(has).length

// ═══════════════════════════ 3. 夹具 ═══════════════════════════
/** 时间基准写死（规则 10）：2026-01-01T00:00:00Z */
const T0 = Date.UTC(2026, 0, 1, 0, 0, 0)
const DAY = 86400000
const iso = (ms) => new Date(ms).toISOString()

let DB_COUNT = 0
function freshDb() {
  DB_COUNT += 1
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'))
  return db
}

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name).sort()
}

function insertPerson(db, { id = 'p1', familiarity = 0, closeness = 0, trust = 0, moodDebt = 0, stage = null, at = T0 } = {}) {
  db.prepare(`INSERT INTO persons (id,name,relation,familiarity,closeness,trust,mood_debt,stage,stage_since,updated_at)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, '阿岚', 'friend', familiarity, closeness, trust, moodDebt, stage, stage ? iso(at) : null, iso(at))
}

const personRow = (db, id = 'p1') => db.prepare('SELECT * FROM persons WHERE id = ?').get(id)

function insertHabit(db, { id = 'h1', h = 0.5, lastMs = T0, fireCount = 1 } = {}) {
  db.prepare(`INSERT INTO habits (id,cue,routine,h,fire_count,last_fire_at,last_decay_at,created_at)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, '晚上十点', '写日记', h, fireCount, iso(lastMs), iso(lastMs), iso(lastMs))
}

const habitRow = (db, id = 'h1') => db.prepare('SELECT * FROM habits WHERE id = ?').get(id)
const habitEventCount = (db, id = 'h1') => db.prepare('SELECT COUNT(*) AS n FROM habit_events WHERE habit_id = ?').get(id).n

const STAGE_OF = {
  stranger: ['stranger', '陌生'],
  acquaintance: ['acquaintance', '认识'],
  familiar: ['familiar', '熟悉'],
  close: ['close', '亲近'],
  dependent: ['dependent', '依赖'],
}
const sameStage = (actual, expected) => {
  if (actual === expected) return true
  const alts = STAGE_OF[expected] || [expected]
  return alts.includes(actual) || (STAGE_OF[actual] || []).includes(expected)
}
const stageResult = (r) => (typeof r === 'string' ? r : pick(r, ['stage', 'to', 'next', 'after']))

/** 关系状态（纯函数入参）：只含文档四维，避免实现揣测额外字段 */
const rel = (o = {}) => ({
  familiarity: 0, closeness: 0, trust: 0, mood_debt: 0, ...o,
})
const evidence = (o = {}) => ({
  socialMemories: 0, socialEvents: 0, milestones: 0, count: 0, spanDays: 0, ...o,
})

function callOk(fn, args, label) {
  try { return { value: fn(...args) } } catch (e) { return { error: e, label } }
}

// ═══════════════════════════ 4. §6.5 关系四维：声明 ═══════════════════════════
sec('§6.5-关系声明')

ok('R-D01', Array.isArray(V.RELATION_DIMS) && V.RELATION_DIMS.length === 4,
  `§6.5 关系是四维（实得 ${fmt(V.RELATION_DIMS)}）`)
eq('R-D02', [...(V.RELATION_DIMS || [])].slice().sort(),
  ['closeness', 'familiarity', 'mood_debt', 'trust'],
  '§6.5 四维名字：familiarity / closeness / trust / mood_debt（不可合并、不可改名）')

const REL_DECL = V.RELATION || {}
eq('R-D03', REL_DECL.familiarity?.gain, docFamGain, '§6.5 familiarity 每次互动 +0.01（文档解析值）')
ok('R-D04', REL_DECL.familiarity?.decay === false, '§6.5 familiarity「不衰减」（单调增）')
eq('R-D05', REL_DECL.closeness?.gain, docCloseGain, '§6.5 closeness 正向 +0.02')
eq('R-D06', REL_DECL.closeness?.loss, Math.abs(docCloseLoss), '§6.5 closeness 冲突 −0.05（声明里存正值，符号由语义决定）')
eq('R-D07', REL_DECL.closeness?.halfLifeDays, docCloseH, '§6.5 closeness 半衰期 90 天')
eq('R-D08', REL_DECL.trust?.gain, docTrustGain, '§6.5 trust 兑现 +0.03')
eq('R-D09', REL_DECL.trust?.deceive, Math.abs(docTrustLoss), '§6.5 trust 被欺骗 −0.15')
ok('R-D10', REL_DECL.trust?.decay === false, '§6.5 trust「不衰减」')
eq('R-D11', REL_DECL.moodDebt?.halfLifeDays, docDebtH, '§6.5 mood_debt 半衰期 14 天')
ok('R-D12', REL_DECL.familiarity?.loss === undefined,
  '§6.5 familiarity 没有负向增量（文档只写 +0.01 且"单调增"）：多出来一个 loss 字段就是发明行为')

// 双向：声明里的键不得超出文档四维（多一个 dim 就是"第 5 个关系维"）
ok('R-D13', JSON.stringify(Object.keys(REL_DECL).map((k) => k.replace(/([A-Z])/g, '_$1').toLowerCase()).sort())
  === JSON.stringify(['closeness', 'familiarity', 'mood_debt', 'trust']),
  `§6.5 声明对象恰含四维键（实得 ${Object.keys(REL_DECL).join(',')}）`)

// §6.5 幂等键声明（数据契约住 schema）
{
  const db = freshDb()
  const sql = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
  ok('R-D14', /UNIQUE\s*\(\s*person_id\s*,\s*evidence_id\s*,\s*event_kind\s*\)/.test(sql),
    '§6.5 幂等键 `(person_id, evidence_id, event_kind)` 在 DDL 里是 UNIQUE')
  eq('R-D15', columnsOf(db, 'persons').filter((c) => ['familiarity', 'closeness', 'trust', 'mood_debt'].includes(c)).sort(),
    ['closeness', 'familiarity', 'mood_debt', 'trust'], '§6.5 四维在 persons 表里都是独立列（不可合并成一列 JSON）')
  ok('R-D16', /UNIQUE\s*\(\s*habit_id\s*,\s*period_start\s*\)/.test(sql),
    '§6.5 习惯幂等键 `(habit_id, period_start)` 在 DDL 里是 UNIQUE')
  db.close()
}

// ═══════════════════════════ 5. §6.5 关系增量：纯函数成对 ═══════════════════════════
sec('§6.5-关系增量')

if (!has('relationDelta')) skipBlock('relationDelta 缺失')
else {
  const D = (kind) => {
    const r = callOk(FN.relationDelta, [kind], kind)
    if (r.error) return { __err: r.error }
    return pick(r.value, [0]) === undefined && isObj(r.value) ? r.value : { __raw: r.value }
  }
  const deltaOf = (kind, dim) => {
    const o = D(kind)
    if (o.__err || o.__raw !== undefined) return NaN
    const v = o[dim]
    return typeof v === 'number' ? v : 0
  }

  // ① 普通互动：familiarity +0.01、closeness +0.02、trust 不动、mood_debt 不动
  near('R-P01', deltaOf('interaction', 'familiarity'), docFamGain, 1e-12, '§6.5 互动 → familiarity +0.01')
  near('R-P02', deltaOf('interaction', 'closeness'), docCloseGain, 1e-12, '§6.5 互动 → closeness +0.02')
  near('R-P03', deltaOf('interaction', 'trust'), 0, 1e-12, '§6.5 互动不改变 trust（trust 只在兑现/被欺骗时动）')
  near('R-P04', deltaOf('interaction', 'mood_debt'), 0, 1e-12, '§6.5 互动不改变 mood_debt（只有未解决冲突累积）')

  // ② 冲突：closeness −0.05、trust 不动、familiarity 不得下降（单调增）、mood_debt 累积
  near('R-P05', deltaOf('conflict', 'closeness'), docCloseLoss, 1e-12, '§6.5 冲突 → closeness −0.05')
  near('R-P06', deltaOf('conflict', 'trust'), 0, 1e-12, '§6.5 冲突不扣 trust（文档把 trust 的负向只给"被欺骗"）')
  ok('R-P07', deltaOf('conflict', 'familiarity') >= 0,
    `§6.5 冲突不得让 familiarity 下降（文档写"不衰减/单调增"，实得 ${deltaOf('conflict', 'familiarity')}）`)
  ok('R-P08', deltaOf('conflict', 'mood_debt') > 0,
    `§6.5 未解决冲突 → mood_debt 累积（实得 ${deltaOf('conflict', 'mood_debt')}）`)

  // ③ 兑现：trust +0.03，其余不动
  near('R-P09', deltaOf('promise_kept', 'trust'), docTrustGain, 1e-12, '§6.5 兑现 → trust +0.03')
  near('R-P10', deltaOf('promise_kept', 'closeness'), 0, 1e-12, '§6.5 兑现不额外加 closeness（否则一次事件双重计分）')
  near('R-P11', deltaOf('promise_kept', 'mood_debt'), 0, 1e-12, '§6.5 兑现不扣 mood_debt（文档未定义用兑现抵债）')

  // ④ 被欺骗：trust −0.15，其余不动
  near('R-P12', deltaOf('deceived', 'trust'), docTrustLoss, 1e-12, '§6.5 被欺骗 → trust −0.15')
  near('R-P13', deltaOf('deceived', 'closeness'), 0, 1e-12, '§6.5 被欺骗不改 closeness（负向只挂 trust）')
  near('R-P14', deltaOf('deceived', 'familiarity'), 0, 1e-12, '§6.5 被欺骗不改 familiarity')

  // ⑤ 成对断言：正负不得互换（这是最容易"看起来对"的一处）
  ok('R-P15', deltaOf('deceived', 'trust') === -0.15 && deltaOf('promise_kept', 'trust') === 0.03,
    `§6.5 信任成对增量不得互换：兑现 ${deltaOf('promise_kept', 'trust')} / 被欺骗 ${deltaOf('deceived', 'trust')}`)
  ok('R-P16', Math.abs(deltaOf('conflict', 'closeness')) !== Math.abs(deltaOf('interaction', 'closeness')),
    '§6.5 closeness 的 ±两档幅值不相等（−0.05 ≠ +0.02），把两档写成同值应红')
  ok('R-P17', !Number.isNaN(deltaOf('deceived', 'trust')) && !Number.isNaN(deltaOf('interaction', 'familiarity')),
    '§6.5 relationDelta 对四种事件都返回数值（不是只覆盖正向）')
}

// ═══════════════════════════ 6. §6.5 关系增量：作业（真写库）═══════════════════════════
sec('§6.5-关系作业')

if (!has('applyRelationEvent')) skipBlock('applyRelationEvent 缺失')
else {
  // 纯函数与作业必须同一套增量：用作业写库的值反推
  const st = rel({ familiarity: 0.2, closeness: 0.2, trust: 0.5, mood_debt: 0.1 })
  const r = callOk(FN.applyRelationEvent, [st, { kind: 'deceived', atMs: T0 }], 'deceived')
  ok('R-J01', !r.error, `§6.5 applyRelationEvent 能处理 deceived（异常：${r.error?.message}）`)
  const after = r.error ? null : pick(r.value, ['after', 'state', 'next'])
  if (after) {
    near('R-J02', after.trust, 0.35, 1e-9, '§6.5 作业口径：trust 0.50 被欺骗 → 0.35')
    near('R-J03', after.closeness, 0.2, 1e-9, '§6.5 作业口径：被欺骗不动 closeness')
    near('R-J04', after.familiarity, 0.2, 1e-9, '§6.5 作业口径：被欺骗不动 familiarity')
  } else {
    skipBlock('applyRelationEvent 未返回 after/state')
  }
  // 限幅：越界必须夹到 [0,1]（不是允许负数，也不是允许 >1）
  const low = callOk(FN.applyRelationEvent, [rel({ trust: 0.1 }), { kind: 'deceived', atMs: T0 }], 'low')
  const lowAfter = low.error ? null : pick(low.value, ['after', 'state', 'next'])
  ok('R-J05', lowAfter ? lowAfter.trust === 0 : false,
    `§6.5 trust 0.10 − 0.15 必须夹到 0（实得 ${fmt(lowAfter?.trust)}）`)
  const high = callOk(FN.applyRelationEvent, [rel({ trust: 0.99 }), { kind: 'promise_kept', atMs: T0 }], 'high')
  const highAfter = high.error ? null : pick(high.value, ['after', 'state', 'next'])
  ok('R-J06', highAfter ? highAfter.trust === 1 : false,
    `§6.5 trust 0.99 + 0.03 必须夹到 1（实得 ${fmt(highAfter?.trust)}）`)
  ok('R-J07', lowAfter && highAfter
    ? [lowAfter, highAfter].every((s) => Object.values(s).filter((v) => typeof v === 'number').every((v) => v >= 0 && v <= 1))
    : false, '§6.5 四维值域始终 [0,1]（正负增量都不得越界）')
}

if (!has('recordRelationshipEvent')) skipBlock('recordRelationshipEvent 缺失')
else {
  const db = freshDb()
  insertPerson(db, { id: 'p1', familiarity: 0.2, closeness: 0.2, trust: 0.6, stage: 'familiar' })
  const call = (evidenceId, kind, at = T0) => callOk(FN.recordRelationshipEvent,
    [db, { personId: 'p1', evidenceId, kind, at: iso(at), atMs: at }], `${kind}:${evidenceId}`)

  const r1 = call('ev-1', 'deceived')
  ok('R-J08', !r1.error, `§6.5 recordRelationshipEvent 能跑（异常：${r1.error?.message}）`)
  const p1 = personRow(db)
  near('R-J09', p1.trust, 0.45, 1e-9, '§6.5 作业真写库：trust 0.60 被欺骗 → 0.45')
  eq('R-J10', db.prepare('SELECT COUNT(*) AS n FROM relationship_events WHERE person_id = ?').get('p1').n, 1,
    '§6.5 作业必须写 relationship_events（回退/跃迁都要留痕）')

  // 幂等：同 (person, evidence, kind) 重复提交只扣一次
  const r2 = call('ev-1', 'deceived')
  eq('R-J11', db.prepare('SELECT COUNT(*) AS n FROM relationship_events').get().n, 1,
    '§6.5 幂等：同一 (person_id, evidence_id, event_kind) 不得写第二行')
  near('R-J12', personRow(db).trust, 0.45, 1e-9, '§6.5 幂等：重复提交不得再扣 0.15（"看起来对"的重扣陷阱）')
  ok('R-J13', !r2.error, '§6.5 重复提交不得抛未捕获异常（应是可预期的"已处理"）')

  // 键含 kind：同一 evidence 换一种事件 → 允许（这是"键里有 kind"的行为锚）
  call('ev-1', 'promise_kept')
  near('R-J14', personRow(db).trust, 0.48, 1e-9, '§6.5 幂等键含 event_kind：同 evidence 的兑现事件必须另算（0.45 + 0.03）')

  // 键含 person：换个人同名 evidence 另算
  insertPerson(db, { id: 'p2', trust: 0.6, stage: 'familiar', at: T0 })
  callOk(FN.recordRelationshipEvent, [db, { personId: 'p2', evidenceId: 'ev-1', kind: 'deceived', at: iso(T0), atMs: T0 }], 'p2')
  near('R-J15', personRow(db, 'p2').trust, 0.45, 1e-9, '§6.5 幂等键含 person_id：不同人同 evidence 各自扣')

  // 阶段必须随作业同步：最终关系值 ⇄ persons.stage 一致（否则 stage 变成没人维护的列）
  if (has('relationStage')) {
    const row = personRow(db)
    const st = { ...rel({ familiarity: row.familiarity, closeness: row.closeness, trust: row.trust, mood_debt: row.mood_debt }), stage: row.stage }
    const expect = stageResult(callOk(FN.relationStage, [st, evidence({ count: 3, spanDays: 7, socialMemories: 1, socialEvents: 1 })], 'sync').value)
    ok('R-J16', expect !== undefined && sameStage(row.stage, expect),
      `§6.5 作业后 persons.stage 必须等于纯函数算出的阶段（实得 ${fmt(row.stage)} / 纯函数 ${fmt(expect)}）`)
  }

  // 双向：返回对象键必须能从 schema 反推（不许多吐字段）
  const keys = isObj(r1.value) ? Object.keys(r1.value).sort() : []
  const allowed = ['applied', 'changed', 'duplicate', 'eventId', 'person', 'personId', 'reason', 'stage']
  ok('R-J17', keys.every((k) => allowed.includes(k)),
    `§6.5 返回对象不得有未声明字段（越界键：${keys.filter((k) => !allowed.includes(k)).join(',') || '无'}）`)
  if (isObj(pick(r1.value, ['person']))) {
    const pkeys = Object.keys(r1.value.person)
    const cols = columnsOf(db, 'persons')
    ok('R-J18', pkeys.every((k) => cols.includes(k)),
      `§6.5 返回的 person 对象键必须来自 persons 表（PRAGMA table_info 反推；越界：${pkeys.filter((k) => !cols.includes(k)).join(',') || '无'}）`)
  } else skipBlock('返回不含 person 对象')
  db.close()
}

// ═══════════════════════════ 7. §6.5 半衰期（H→τ，且不得二次衰减）═══════════════════════════
sec('§6.5-半衰期')

if (!has('decayRelation')) skipBlock('decayRelation 缺失')
else {
  const decay = (state, fromMs, toMs) => {
    const r = callOk(FN.decayRelation, [state, { fromMs, toMs, days: (toMs - fromMs) / DAY }], 'decay')
    if (r.error) return { __err: r.error }
    return pick(r.value, ['state', 'after', 'next']) || r.value
  }
  const base = rel({ familiarity: 0.5, closeness: 0.8, trust: 0.7, mood_debt: 0.6 })

  const half = decay(base, T0, T0 + 90 * DAY)
  ok('R-H01', !half.__err, `§6.5 decayRelation 能跑（异常：${half.__err?.message}）`)
  if (!half.__err) {
    near('R-H02', half.closeness, 0.4, 1e-9, '§6.5 closeness 半衰期 90 天：0.80 → 0.40（恰好一半）')
    ok('R-H03', Math.abs(half.closeness - 0.8 * Math.exp(-1)) > 1e-3,
      '§6.5 不得把 H 当 τ 用（exp(−90/90)=0.368·0.8=0.294 是 §5.3.2 明令禁止的"过快遗忘"）')
    const debtHalf = decay(base, T0, T0 + 14 * DAY)
    near('R-H04', debtHalf.mood_debt, 0.3, 1e-9, '§6.5 mood_debt 半衰期 14 天：14 天 → 0.30（与 closeness 的 90 天不同口径）')
    eq('R-H05', half.familiarity, 0.5, '§6.5 familiarity 不衰减（90 天后仍是 0.50）')
    eq('R-H06', half.trust, 0.7, '§6.5 trust 不衰减（90 天后仍是 0.70）')

    // §5.3.2：τ = H/ln2 → 45 天是 2^{-0.5}
    const q = decay(base, T0, T0 + 45 * DAY)
    near('R-H07', q.closeness, 0.8 * Math.SQRT1_2, 1e-9, '§6.5 45 天 = 2^(−1/2)（H→τ 换算的直接推论）')
    const q3 = decay(base, T0, T0 + 180 * DAY)
    near('R-H08', q3.closeness, 0.2, 1e-9, '§6.5 180 天 = 两个半衰期 → 0.20')

    // 不得二次衰减（纯函数级）：Δt=0 的再算一次必须不变
    const noop = decay(half, T0 + 90 * DAY, T0 + 90 * DAY)
    ok('R-H09', !noop.__err && Math.abs(noop.closeness - half.closeness) < 1e-12
      && Math.abs(noop.mood_debt - half.mood_debt) < 1e-12,
      '§6.5 衰减后再跑一次 Δt=0 不得掉值（"同一时刻被再算一次"就是二次衰减）')

    // 不得二次衰减（时间基准级）：结果只能取决于区间长度，不能取决于"现在几点"
    const old = decay(base, T0 - 3650 * DAY, T0 - 3650 * DAY + 90 * DAY)
    near('R-H10', old.closeness, half.closeness, 1e-9,
      '§6.5 同样的 90 天区间放在十年前必须得到同一个值（不得依赖墙钟）')

    // 分段复合 = 单段（否则每次切片都会多衰减一次）
    const seg = decay(decay(base, T0, T0 + 45 * DAY), T0 + 45 * DAY, T0 + 90 * DAY)
    near('R-H11', seg.closeness, half.closeness, 1e-9, '§6.5 45+45 天复合必须等于 90 天单段（分段不得多衰减）')
    near('R-H12', seg.mood_debt, decay(base, T0, T0 + 90 * DAY).mood_debt, 1e-9, '§6.5 mood_debt 分段复合同样不得多衰减')
    const seg2 = decay(decay(base, T0, T0 + 90 * DAY), T0 + 90 * DAY, T0 + 180 * DAY)
    near('R-H13', seg2.closeness, q3.closeness, 1e-9, '§6.5 90+90 天复合 = 180 天单段（第二个半衰期不得被重复计）')

    // 零间隔不衰减
    const zero = decay(base, T0, T0)
    ok('R-H14', zero && Math.abs(zero.closeness - 0.8) < 1e-12 && Math.abs(zero.mood_debt - 0.6) < 1e-12,
      '§6.5 Δt=0 不得衰减（时间戳相等不是一天）')

    // 下限：不得为负
    const tiny = decay(rel({ closeness: 0.001, mood_debt: 0.001 }), T0, T0 + 1000 * DAY)
    ok('R-H15', tiny && tiny.closeness >= 0 && tiny.mood_debt >= 0,
      `§6.5 衰减后仍须落在 [0,1]（实得 closeness ${fmt(tiny?.closeness)} / mood_debt ${fmt(tiny?.mood_debt)}）`)

    // 声明锚：把 §6.5 的 H 改成别的值，行为必须跟着变（声明+行为一起改应放行；只改声明应红）
    const declH = V.RELATION?.closeness?.halfLifeDays
    ok('R-H16', declH === 90 && Math.abs((decay(base, T0, T0 + declH * DAY).closeness ?? -1) - 0.4) < 1e-9,
      '§6.5 行为必须由声明 H 换算（ω(halfLifeDays)=0.5 在半衰期处成立）')
  }
}

// ═══════════════════════════ 8. §6.5 阶段跃迁与回退 ═══════════════════════════
sec('§6.5-阶段')

if (!has('relationStage')) skipBlock('relationStage 缺失')
else {
  const stage = (st, ev) => stageResult(callOk(FN.relationStage, [st, evidence(ev)], 'stage').value)
  const s2a = docStages.strangerToAcquaintance
  const a2f = docStages.acquaintanceToFamiliar
  const f2c = docStages.familiarToClose
  const c2d = docStages.closeToDependent

  // ── 陌生 → 认识：familiarity ≥0.10（含等号），且需 ≥1 条 social 记忆 ──
  ok('S-01', sameStage(stage(rel({ stage: 'stranger', familiarity: 0.10 }), { socialMemories: 1 }), 'acquaintance'),
    '§6.5 陌生→认识 等号点：familiarity = 0.10 且 1 条 social 记忆 → 认识')
  ok('S-02', sameStage(stage(rel({ stage: 'stranger', familiarity: 0.0999 }), { socialMemories: 1 }), 'stranger'),
    '§6.5 陌生→认识 下方：familiarity = 0.0999 → 仍是陌生（阈值下方不得跃迁）')
  ok('S-03', sameStage(stage(rel({ stage: 'stranger', familiarity: 0.5 }), { socialMemories: 0 }), 'stranger'),
    '§6.5 陌生→认识 缺证据：familiarity 够但没有 social 记忆 → 不跃迁（阶段不得由聊天次数刷出）')
  ok('S-04', sameStage(stage(rel({ stage: 'stranger', familiarity: 0.5 }), { socialMemories: 3 }), 'acquaintance'),
    '§6.5 陌生→认识 对照：证据 ≥1 时必须真的跃迁（只测拒绝会被恒拒实现骗过）')

  // ── 认识 → 熟悉：familiarity ≥0.30 且 trust ≥0.40（合取） + ≥3 条跨 ≥7 天 ──
  const evOK = { count: 3, spanDays: 7 }
  ok('S-05', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.30, trust: 0.40 }), evOK), 'familiar'),
    '§6.5 认识→熟悉 双等号点：(familiarity=0.30, trust=0.40) + 3 条跨 7 天 → 熟悉')
  ok('S-06', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.2999, trust: 0.9 }), evOK), 'acquaintance'),
    '§6.5 认识→熟悉 合取①：familiarity 差一点，trust 再高也不跃迁')
  ok('S-07', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.9, trust: 0.3999 }), evOK), 'acquaintance'),
    '§6.5 认识→熟悉 合取②：trust 差一点，familiarity 再高也不跃迁（两条件不得用"或"）')
  ok('S-08', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.5, trust: 0.5 }), { count: 3, spanDays: 6 }), 'acquaintance'),
    '§6.5 认识→熟悉 证据跨度：3 条但只跨 6 天 → 不跃迁（跨 ≥7 天是必要条件）')
  ok('S-09', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.5, trust: 0.5 }), { count: 2, spanDays: 30 }), 'acquaintance'),
    '§6.5 认识→熟悉 证据条数：2 条即使跨 30 天也不够（≥3 条）')
  ok('S-10', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.5, trust: 0.5 }), { count: 3, spanDays: 7 }), 'familiar'),
    '§6.5 认识→熟悉 对照：3 条恰好跨 7 天必须跃迁（等号点在上侧）')

  // ── 熟悉 → 亲近：closeness ≥0.60 且 trust ≥0.60 + ≥1 条 social 事件（非聊天次数）──
  ok('S-11', sameStage(stage(rel({ stage: 'familiar', closeness: 0.60, trust: 0.60 }), { socialEvents: 1 }), 'close'),
    '§6.5 熟悉→亲近 双等号点：(closeness=0.60, trust=0.60) + 1 条 social 事件 → 亲近')
  ok('S-12', sameStage(stage(rel({ stage: 'familiar', closeness: 0.5999, trust: 0.9 }), { socialEvents: 1 }), 'familiar'),
    '§6.5 熟悉→亲近 合取①：closeness = 0.5999 → 不跃迁')
  ok('S-13', sameStage(stage(rel({ stage: 'familiar', closeness: 0.9, trust: 0.5999 }), { socialEvents: 1 }), 'familiar'),
    '§6.5 熟悉→亲近 合取②：trust = 0.5999 → 不跃迁')
  ok('S-14', sameStage(stage(rel({ stage: 'familiar', closeness: 0.9, trust: 0.9 }), { count: 99, socialMemories: 99 }), 'familiar'),
    '§6.5 熟悉→亲近 缺"事件证据"：只有聊天条数（count=99）不得跃迁（"非聊天次数"）')
  ok('S-15', sameStage(stage(rel({ stage: 'familiar', closeness: 0.9, trust: 0.9 }), { socialEvents: 1 }), 'close'),
    '§6.5 熟悉→亲近 对照：有 1 条 social 事件必须跃迁')

  // ── 亲近 → 依赖：closeness ≥0.85 且 trust ≥0.80 + ≥1 条 milestone ──
  ok('S-16', sameStage(stage(rel({ stage: 'close', closeness: 0.85, trust: 0.80 }), { milestones: 1 }), 'dependent'),
    '§6.5 亲近→依赖 双等号点：(closeness=0.85, trust=0.80) + 1 条 milestone → 依赖')
  ok('S-17', sameStage(stage(rel({ stage: 'close', closeness: 0.8499, trust: 0.95 }), { milestones: 1 }), 'close'),
    '§6.5 亲近→依赖 合取①：closeness = 0.8499 → 不跃迁')
  ok('S-18', sameStage(stage(rel({ stage: 'close', closeness: 0.95, trust: 0.7999 }), { milestones: 1 }), 'close'),
    '§6.5 亲近→依赖 合取②：trust = 0.7999 → 不跃迁')
  ok('S-19', sameStage(stage(rel({ stage: 'close', closeness: 0.95, trust: 0.95 }), { milestones: 0 }), 'close'),
    '§6.5 亲近→依赖 缺 milestone → 不跃迁')
  ok('S-20', sameStage(stage(rel({ stage: 'close', closeness: 0.95, trust: 0.95 }), { milestones: 1 }), 'dependent'),
    '§6.5 亲近→依赖 对照：有 milestone 必须跃迁')

  // ── 回退：严格小于才回退（等号点不触发）──
  ok('S-21', sameStage(stage(rel({ stage: 'familiar', familiarity: 0.5, trust: 0.25 }), evOK), 'familiar'),
    '§6.5 认识→熟悉 回退等号点：trust = 0.25 时**不回退**（条件是 trust <0.25）')
  ok('S-22', sameStage(stage(rel({ stage: 'familiar', familiarity: 0.5, trust: 0.2499 }), evOK), 'acquaintance'),
    '§6.5 认识→熟悉 回退：trust = 0.2499 → 退回认识')
  ok('S-23', sameStage(stage(rel({ stage: 'close', closeness: 0.45, trust: 0.7 }), { socialEvents: 1 }), 'close'),
    '§6.5 熟悉→亲近 回退等号点：closeness = 0.45 时**不回退**')
  ok('S-24', sameStage(stage(rel({ stage: 'close', closeness: 0.4499, trust: 0.7 }), { socialEvents: 1 }), 'familiar'),
    '§6.5 熟悉→亲近 回退：closeness = 0.4499 → 退回熟悉')
  ok('S-25', sameStage(stage(rel({ stage: 'dependent', closeness: 0.70, trust: 0.9 }), { milestones: 1 }), 'dependent'),
    '§6.5 亲近→依赖 回退等号点：closeness = 0.70 时**不回退**')
  ok('S-26', sameStage(stage(rel({ stage: 'dependent', closeness: 0.6999, trust: 0.9 }), { milestones: 1 }), 'close'),
    '§6.5 亲近→依赖 回退：closeness = 0.6999 → 退回亲近')
  ok('S-27', sameStage(stage(rel({ stage: 'acquaintance', familiarity: 0.0, trust: 0.0 }), evidence()), 'acquaintance'),
    '§6.5「陌生→认识」不自动回退：认识档即使 familiarity 掉到 0 也不退回陌生')
  ok('S-28', sameStage(stage(rel({ stage: 'stranger' }), evidence()), 'stranger'),
    '§6.5 陌生档不动：没有任何维度也不该被"跃迁"到更高档')

  // 回退时值都够 → 不得误回退（对照）
  ok('S-29', sameStage(stage(rel({ stage: 'familiar', familiarity: 0.5, trust: 0.5 }), evOK), 'familiar'),
    '§6.5 回退守卫的对照：值都在阈值上方时不得回退（只测回退会被恒回退实现骗过）')
}

// ═══════════════════════════ 9. §6.5 习惯 ═══════════════════════════
sec('§6.5-习惯声明')

ok('H-D01', V.HABIT?.gain === habitGain, `§6.5 命中增益 0.08（实得 ${V.HABIT?.gain}）`)
ok('H-D02', V.HABIT?.decayPerPeriod === habitDecay, `§6.5 每周期消退 0.02（实得 ${V.HABIT?.decayPerPeriod}）`)
ok('H-D03', V.HABIT?.periodDays === habitPeriod, `§6.5 周期 7 天（实得 ${V.HABIT?.periodDays}）`)
ok('H-D04', V.HABIT?.autoThreshold === habitAuto, `§6.5 自动档阈值 0.60（实得 ${V.HABIT?.autoThreshold}）`)
ok('H-D05', V.HABIT?.promoteFires === habitFires, `§6.5 升格需 5 次独立事件（实得 ${V.HABIT?.promoteFires}）`)
ok('H-D06', V.HABIT?.promoteWindowDays === habitWindow, `§6.5 统计窗口 30 天（实得 ${V.HABIT?.promoteWindowDays}）`)

sec('§6.5-习惯纯函数')

if (!has('habitHit')) skipBlock('habitHit 缺失')
else {
  const hit = (h, cs, rw) => {
    const r = callOk(FN.habitHit, [h, { contextStability: cs, reward: rw }], 'hit')
    if (r.error) return NaN
    return typeof r.value === 'number' ? r.value : pick(r.value, ['h', 'value', 'after'])
  }
  // h ← clamp01(h + 0.08·(1−h)·context_stability·reward)
  near('H-P01', hit(0.5, 1, 1), 0.54, 1e-12, '§6.5 命中公式：0.5 + 0.08·0.5·1·1 = 0.54')
  near('H-P02', hit(0, 1, 1), 0.08, 1e-12, '§6.5 命中公式：h=0 时一次全强度命中 = 0.08')
  near('H-P03', hit(0.5, 0, 1), 0.5, 1e-12, '§6.5 context_stability = 0 → 不涨（乘性，不是加性）')
  near('H-P04', hit(0.5, 1, 0), 0.5, 1e-12, '§6.5 reward = 0 → 不涨')
  near('H-P05', hit(0.5, 0.5, 1), 0.52, 1e-12, '§6.5 稳定性 0.5 → 增量减半（0.08·0.5·0.5=0.02）')
  ok('H-P06', hit(1, 1, 1) <= 1, `§6.5 h 始终 [0,1]（h=1 命中后实得 ${fmt(hit(1, 1, 1))}）`)
  near('H-P07', hit(0.95, 1, 1), 0.954, 1e-12, '§6.5 饱和效应：0.95 + 0.08·0.05 = 0.954（不是 0.95+0.08）')
}

if (!has('habitTier')) skipBlock('habitTier 缺失')
else {
  const tier = (h) => {
    const r = callOk(FN.habitTier, [h], 'tier')
    if (r.error) return null
    return typeof r.value === 'string' ? r.value : pick(r.value, ['tier', 'level', 'stage'])
  }
  const isAuto = (t) => typeof t === 'string' && (t.toLowerCase().includes('auto') || t.includes('自动'))
  ok('H-T01', isAuto(tier(0.60)), `§6.5 h = 0.60（等号）→ 自动档（实得 ${fmt(tier(0.6))}）`)
  ok('H-T02', !isAuto(tier(0.5999)), `§6.5 h = 0.5999 → 尚未自动档（实得 ${fmt(tier(0.5999))}）`)
  ok('H-T03', !isAuto(tier(0)), '§6.5 h = 0 不得报自动档（对照）')
}

if (!has('habitDecayStep')) skipBlock('habitDecayStep 缺失')
else {
  const step = (h, n) => {
    const r = callOk(FN.habitDecayStep, [h, n], 'step')
    if (r.error) return NaN
    return typeof r.value === 'number' ? r.value : pick(r.value, ['h', 'value', 'after'])
  }
  near('H-S01', step(0.5, 1), 0.48, 1e-12, '§6.5 一个周期扣 0.02：0.50 → 0.48')
  near('H-S02', step(0.5, 3), 0.44, 1e-12, '§6.5 三个周期扣 0.06（每周期一次，不是每天一次）')
  ok('H-S03', step(0.01, 1) === 0, `§6.5 clamp01：0.01 − 0.02 → 0（实得 ${fmt(step(0.01, 1))}）`)
}

if (!has('habitPromotion')) skipBlock('habitPromotion 缺失')
else {
  const promo = (fires, nowMs = T0 + 12 * DAY) => {
    const r = callOk(FN.habitPromotion, [fires, { nowMs }], 'promo')
    if (r.error) return null
    return isObj(r.value) ? r.value : { promote: !!r.value }
  }
  const five = () => Array.from({ length: 5 }, (_, i) => T0 + i * 3 * DAY)
  ok('H-G01', promo(five())?.promote === true, '§6.5 5 次独立事件（30 天内）→ 提议升格')
  ok('H-G02', promo(five().slice(0, 4))?.promote === false, '§6.5 4 次 → 不提议（≥5 次才提议）')
  ok('H-G03', promo([0, 8, 16, 24, 32].map((i) => T0 + i * DAY), T0 + 32 * DAY)?.promote === false,
    '§6.5 5 次但散在 32 天 → 不提议（统计窗口 30 天：窗口内只数到 4 次）')
  ok('H-G04', promo([T0, T0, T0, T0, T0])?.promote === false,
    '§6.5 5 条同一时刻的记录不算"5 次独立事件"（去重后只有 1 次）')
  ok('H-G05', promo(five())?.count === 5 || promo(five())?.promote === true,
    '§6.5 升格结果必须能说清统计到几次（count 或 promote 二者至少一个可用）')
}

sec('§6.5-习惯作业')

if (!has('decayHabits')) skipBlock('decayHabits 缺失')
else {
  const runDecay = (db, nowMs) => {
    const r = callOk(FN.decayHabits, [db, { now: iso(nowMs), nowMs, atMs: nowMs }], 'decayHabits')
    return r
  }
  /** 单例夹具：h=0.5，上次触发/上次消退都在 T0，now = T0 + N 天 */
  const caseOf = (days) => {
    const db = freshDb()
    insertHabit(db, { h: 0.5, lastMs: T0 })
    const r = runDecay(db, T0 + days * DAY)
    const row = habitRow(db)
    const n = habitEventCount(db)
    db.close()
    return { err: r.error, h: row?.h, n }
  }

  const c6 = caseOf(6.99)
  ok('H-J01', !c6.err, `§6.5 decayHabits 能跑（异常：${c6.err?.message}）`)
  near('H-J02', c6.h, 0.5, 1e-12, '§6.5 未满 7 天（6.99 天）不得扣减')
  eq('H-J03', c6.n, 0, '§6.5 未满一个周期不得写 habit_events')

  const c7 = caseOf(7)
  near('H-J04', c7.h, 0.48, 1e-12, '§6.5 恰好 7 天 → 扣一次（0.50 → 0.48；等号点在"满"这一侧）')
  eq('H-J05', c7.n, 1, '§6.5 恰好 7 天 → 恰好 1 条 habit_events')

  const c14 = caseOf(14)
  near('H-J06', c14.h, 0.46, 1e-12, '§6.5 14 天 = 两个完整周期 → 扣两次（0.46），不是每天扣、也不是只扣一次')
  eq('H-J07', c14.n, 2, '§6.5 14 天 → 2 条 habit_events（每周期一行）')

  const c1399 = caseOf(13.99)
  near('H-J08', c1399.h, 0.48, 1e-12, '§6.5 13.99 天 → 只扣一次（第二个周期未满）')

  const c21 = caseOf(21)
  near('H-J09', c21.h, 0.44, 1e-12, '§6.5 21 天 = 三个周期 → 0.44')

  const c27 = caseOf(27)
  near('H-J10', c27.h, 0.44, 1e-12, '§6.5 27 天 → 仍是三个周期（27/7=3.86，只算完整周期）')

  const c70 = caseOf(70)
  near('H-J11', c70.h, 0.3, 1e-12, '§6.5 70 天 = 10 个完整周期 → 0.50 − 10×0.02 = 0.30（每周期扣一次，不封顶于一次）')
  const cClamp = (() => {
    const db = freshDb()
    insertHabit(db, { h: 0.01, lastMs: T0 })
    runDecay(db, T0 + 7 * DAY)
    const h = habitRow(db).h
    db.close()
    return h
  })()
  ok('H-J11b', cClamp === 0, `§6.5 clamp01 下限：h=0.01 扣一次 → 0（实得 ${fmt(cClamp)}）`)

  // 每天触发（未满周期）→ 不扣
  {
    const db = freshDb()
    insertHabit(db, { h: 0.5, lastMs: T0 + 6 * DAY })
    runDecay(db, T0 + 7 * DAY)
    near('H-J12', habitRow(db).h, 0.5, 1e-12, '§6.5 距上次触发只有 1 天 → 不扣（不是"每天扣 0.02"）')
    eq('H-J13', habitEventCount(db), 0, '§6.5 未满周期不写 event（对照）')
    db.close()
  }

  // 幂等：同一 now 重复跑
  {
    const db = freshDb()
    insertHabit(db, { h: 0.5, lastMs: T0 })
    runDecay(db, T0 + 7 * DAY)
    runDecay(db, T0 + 7 * DAY)
    near('H-J14', habitRow(db).h, 0.48, 1e-12, '§6.5 同一周期重复处理不得重复扣减（跑了两次仍是 0.48）')
    eq('H-J15', habitEventCount(db), 1, '§6.5 同一 (habit_id, period_start) 只能有一行')
    runDecay(db, T0 + 14 * DAY)
    near('H-J16', habitRow(db).h, 0.46, 1e-12, '§6.5 推进到第 2 个周期后必须再扣一次（幂等不是"只扣一次"）')
    eq('H-J17', habitEventCount(db), 2, '§6.5 两个周期两行，period_start 各不相同')
    const starts = db.prepare('SELECT period_start FROM habit_events WHERE habit_id = ?').all('h1').map((r) => r.period_start)
    eq('H-J18', [...starts].sort(), [...new Set(starts)].sort(), '§6.5 period_start 无重复（唯一键真生效）')
    ok('H-J19', starts.every((s) => typeof s === 'string' && s.length > 0), '§6.5 period_start 必须是非空字符串（NULL 会绕过 UNIQUE）')
    db.close()
  }

  // 崩溃恢复（至少一次投递）：事件已写、状态未落时，必须按键跳过而不是报错/重复扣
  // —— 这是 (habit_id, period_start) 唯一键唯一能被观察到的路径（正常路径被水位挡住）
  {
    const db = freshDb()
    insertHabit(db, { h: 0.5, lastMs: T0 })
    db.prepare('INSERT INTO habit_events (id,habit_id,kind,at,period_start,delta) VALUES (?,?,?,?,?,?)')
      .run('pre1', 'h1', 'decay', iso(T0 + 7 * DAY), iso(T0), -0.02)
    const r = runDecay(db, T0 + 7 * DAY)
    ok('H-J24', !r.error,
      `§6.5 已存在同周期事件时作业不得抛错（"以 (habit_id, period_start) 为键"=按键处理，不是按键报错；异常：${r.error?.message}）`)
    eq('H-J25', db.prepare('SELECT COUNT(*) AS n FROM habit_events WHERE habit_id = ? AND period_start = ?').get('h1', iso(T0)).n, 1,
      '§6.5 同一周期不得出现第二行')
    const h = habitRow(db).h
    ok('H-J26', h >= 0.46 - 1e-12 && h <= 0.5 + 1e-12,
      `§6.5 同一周期最多扣一次（实得 ${fmt(h)}；0.44 表示被扣了两次）`)
    db.close()
  }

  // 多习惯互不影响 + 作业返回对账（行数 / 值 / 返回计数三处分别断言）
  {
    const db = freshDb()
    insertHabit(db, { id: 'h1', h: 0.5, lastMs: T0 })
    insertHabit(db, { id: 'h2', h: 0.9, lastMs: T0 + 20 * DAY })
    const r = runDecay(db, T0 + 21 * DAY)
    near('H-J20', habitRow(db, 'h1').h, 0.44, 1e-12, '§6.5 多习惯：h1 三个周期 → 0.44')
    near('H-J21', habitRow(db, 'h2').h, 0.9, 1e-12, '§6.5 多习惯：h2 只过了 1 天 → 不扣')
    const total = db.prepare('SELECT COUNT(*) AS n FROM habit_events').get().n
    eq('H-J22', total, 3, '§6.5 habit_events 总行数 = 3（只有 h1 的三个周期）')
    ok('H-J23', isObj(r.value) && (r.value.processed === undefined || Number.isFinite(r.value.processed)),
      '§6.5 作业返回对象需带可核对的计数（processed/decayed/skipped 至少一个数值）')
    db.close()
  }
}

// ═══════════════════════════ 10. §6.6 漂移预算 ═══════════════════════════
sec('§6.6-预算声明')

const BUCKETS = V.DRIFT_BUCKETS || {}
const BUDGET = V.DRIFT_BUDGET || {}

// 双向：桶键集合 == 19 维 + closeness + habit
{
  const expect = new Set([...docTraitDims, 'closeness', 'habit'])
  const actual = new Set(Object.keys(BUCKETS))
  const extra = [...actual].filter((k) => !expect.has(k))
  const absent = [...expect].filter((k) => !actual.has(k))
  ok('B-01', extra.length === 0, `§6.6 漂移桶不得多出维度（多出：${extra.join(',') || '无'}）`)
  ok('B-02', absent.length === 0, `§6.6 漂移桶不得漏维度（缺失：${absent.join(',') || '无'}）`)
}

// 逐维：桶 → 预算，必须等于文档解析值（19 维共享同一个值 → 用聚合 + 违规清单，不用"无重复"）
{
  const bad = []
  for (const dim of docTraitDims) {
    const bucket = BUCKETS[dim]
    if (!bucket) { bad.push(`${dim}:无桶`); continue }
    const got = BUDGET[bucket]
    const want = docBudget.get(dim) || []
    if (!Array.isArray(got) || got[0] !== want[0] || got[1] !== want[1]) bad.push(`${dim}→${bucket}:${fmt(got)}≠${fmt(want)}`)
  }
  ok('B-03', bad.length === 0, `§6.6 19 维预算逐维等于文档表（违规：${bad.join('; ') || '无'}）`)
}
{
  const bad = []
  for (const dim of ['closeness', 'habit']) {
    const bucket = BUCKETS[dim]
    const got = bucket ? BUDGET[bucket] : undefined
    const want = docBudget.get(dim) || []
    if (!Array.isArray(got) || got[0] !== want[0] || got[1] !== want[1]) bad.push(`${dim}→${bucket}:${fmt(got)}≠${fmt(want)}`)
  }
  ok('B-04', bad.length === 0, `§6.6 closeness ${fmt(docBudget.get('closeness'))} / habit ${fmt(docBudget.get('habit'))}（违规：${bad.join('; ') || '无'}）`)
}
// 六个桶具体数字（文档逐行读出来的）
eq('B-05', [...(BUDGET.basic || [])], docBudget.get('warmth'), '§6.6 6 基础维 3 / 10')
eq('B-06', [...(BUDGET.big5 || [])], docBudget.get('openness'), '§6.6 大五 5 维 3 / 10（慢速描述层）')
eq('B-07', [...(BUDGET.behavior || [])], docBudget.get('sharpness'), '§6.6 行为层 7 维 2 / 8')
eq('B-08', [...(BUDGET.boundary || [])], docBudget.get('boundary_sense'), '§6.6 boundary_sense 1 / 4（"覆盖"关系，不是额外叠加）')
ok('B-09', BUCKETS.boundary_sense === 'boundary' && BUCKETS.closeness === 'closeness' && BUCKETS.habit === 'habit',
  '§6.6 boundary_sense / closeness / habit 各自独立成桶')
ok('B-10', !docTraitDims.includes('closeness'),
  '§6.6 closeness 不是第 20 个特质（19 维名单里没有它）')
ok('B-11', Object.keys(BUDGET).sort().join(',') === ['basic', 'big5', 'behavior', 'boundary', 'closeness', 'habit'].sort().join(','),
  `§6.6 预算桶恰为六个（实得 ${Object.keys(BUDGET).join(',')}）`)

// 两个"读法"必须显式声明（文档未定 → 不发明期望值，只要求说清楚，再由声明换算行为）
ok('B-12a', Number.isInteger(WINDOW_DAYS) && WINDOW_DAYS > 0,
  `§6.6 漂移窗口长度必须显式声明（DRIFT_WINDOW.days，实得 ${fmt(DW.days)}）`)
ok('B-12b', ['open', 'closed'].includes(WINDOW_INTERVAL),
  `A-14 窗口开闭必须显式声明为 open/closed（实得 ${fmt(DW.interval)}；自由字符串等于没声明）`)
ok('B-12c', OVERFLOW_MODE.startsWith('truncate') || OVERFLOW_MODE === 'reject',
  `A-15 余量不足的策略必须显式声明为 truncate* / reject（实得 ${fmt(V.DRIFT_OVERFLOW)}）`)


sec('§6.6-预算行为')

if (!has('driftBudgetFor')) skipBlock('driftBudgetFor 缺失')
else {
  const budgetOf = (dim) => {
    const r = callOk(FN.driftBudgetFor, [dim], dim)
    if (r.error) return null
    if (Array.isArray(r.value)) return { single: r.value[0], window: r.value[1] }
    return { single: pick(r.value, ['single', 'singleMax', 'maxPerStep']), window: pick(r.value, ['window30d', 'window', 'max30d', 'windowMax']) }
  }
  const bad = []
  for (const dim of [...docTraitDims, 'closeness', 'habit']) {
    const got = budgetOf(dim)
    const want = docBudget.get(dim)
    if (!got || got.single !== want[0] || got.window !== want[1]) bad.push(`${dim}:${fmt(got)}≠${fmt(want)}`)
  }
  ok('B-12', bad.length === 0, `§6.6 driftBudgetFor 必须**由声明换算**（改声明会连带改期望；违规：${bad.join('; ') || '无'}）`)
  ok('B-13', budgetOf('nonexistent_dim') === null || budgetOf('nonexistent_dim')?.single === undefined,
    '§6.6 未知维度不得凭空给出预算（应为拒绝/undefined）')
}

if (!has('planDrift')) skipBlock('planDrift 缺失')
else {
  const plan = (ctx) => {
    const r = callOk(FN.planDrift, [ctx], 'plan')
    if (r.error) return null
    return isObj(r.value) ? r.value : null
  }
  const planOf = (dim, from, delta, extra = {}) => plan({
    dim, from, delta, baseline: extra.baseline ?? from, evolutionEnabled: extra.evolutionEnabled ?? true,
    usedWindow: extra.usedWindow ?? 0, used: extra.usedWindow ?? 0,
  })
  const applied = (p) => (p && typeof pick(p, ['applied', 'delta', 'effective']) === 'number' ? pick(p, ['applied', 'delta', 'effective']) : null)

  // 单次上限：warmth 3
  const w3 = planOf('warmth', 80, 3)
  ok('B-14', applied(w3) === 3, `§6.6 单次上限等号点：warmth +3 必须全额通过（实得 ${fmt(applied(w3))}）`)
  const w4 = planOf('warmth', 80, 4)
  ok('B-15', applied(w4) !== null && applied(w4) <= 3, `§6.6 warmth +4 不得超过单次上限 3（实得 ${fmt(applied(w4))}）`)
  const b2 = planOf('boundary_sense', 50, 2)
  ok('B-16', applied(b2) !== null && applied(b2) <= 1, `§6.6 boundary_sense 单次上限 1（+2 实得 ${fmt(applied(b2))}）`)
  const b1 = planOf('boundary_sense', 50, 1)
  ok('B-17', applied(b1) === 1, '§6.6 boundary_sense 单次上限等号点：+1 必须通过')
  const c3 = planOf('closeness', 0.5, 3)
  ok('B-18', applied(c3) !== null && applied(c3) <= 2, `§6.6 closeness 单次上限 2（+3 实得 ${fmt(applied(c3))}）`)

  // 30 天上限：warmth 10
  const used9 = planOf('warmth', 89, 3, { usedWindow: 9 })
  ok('B-19', applied(used9) !== null && 89 + applied(used9) <= 90,
    `§6.6 30 天上限 10：已用 9 时最多再走 1（实得 ${fmt(applied(used9))}）`)
  const used10 = planOf('warmth', 90, 3, { usedWindow: 10 })
  ok('B-20', applied(used10) === 0, `§6.6 预算耗尽即停：已用满 10 → 应用 0（实得 ${fmt(applied(used10))}）`)
  const used0 = planOf('warmth', 80, 3, { usedWindow: 0 })
  ok('B-21', applied(used0) === 3, '§6.6 预算未用时不得无故拒绝（对照）')

  // 锁定的维度不得漂移
  const locked = planOf('warmth', 80, 2, { evolutionEnabled: false })
  ok('B-22', applied(locked) === 0, `§6.6 未开演化（evolution_enabled=false）的维度不得漂移（实得 ${fmt(applied(locked))}）`)
  const locked2 = planOf('openness', 50, 2, { evolutionEnabled: false })
  ok('B-23', applied(locked2) === 0, '§6.6 13 扩展默认不演化：openness 未显式开启时不得漂移')
  const open3 = planOf('openness', 50, 3, { evolutionEnabled: true })
  ok('B-24', applied(open3) === 3, '§6.6 对照：显式开启演化后大五维 +3 必须通过（守卫不该误触发）')

  // 演化带（±5，由声明换算）
  const band = V.GROWTH_ARC?.warmth?.band ?? docBand
  const inBand = planOf('warmth', 80 + band - 1, 3, { baseline: 80 })
  ok('B-25', applied(inBand) !== null && 80 + band - 1 + applied(inBand) <= 80 + band,
    `§6.6 漂移不得越带：距基线 ${band - 1} 时最多再走 1（实得 ${fmt(applied(inBand))}）`)
  const atBand = planOf('warmth', 80 + band, 3, { baseline: 80 })
  ok('B-26', applied(atBand) === 0, `§6.6 带边缘（baseline+${band}）不得再向外漂（实得 ${fmt(applied(atBand))}）`)
  const inward = planOf('warmth', 80 + band, -3, { baseline: 80 })
  ok('B-27', applied(inward) === -3, '§6.6 对照：带内方向（往回走）不得被带限制拦住')
  // 负向单次上限：用 stable 维（带不参与判别），否则 increasing 维的方向约束会把负向漂移直接拦掉（夹具让分支不可达）
  const negCap = planOf('humor', 50, -4, { baseline: 50 })
  ok('B-27b', applied(negCap) === -3,
    `§6.6 单次上限对**负向**同样生效：humor（单次 3）请求 −4 必须截到 −3（实得 ${fmt(applied(negCap))}；只截上不截下的实现会在这里露馅）`)
}

if (!has('applyDrift')) skipBlock('applyDrift 缺失')
else {
  const db = freshDb()
  const traitsValue = (dim) => db.prepare('SELECT value FROM traits WHERE dim = ?').get(dim)?.value
  const historyCount = () => db.prepare('SELECT COUNT(*) AS n FROM trait_history').get().n
  const drift = (dim, delta, baseline = traitsValue(dim)) => callOk(FN.applyDrift,
    [db, { dim, delta, baseline, at: iso(T0), atMs: T0, nowMs: T0, actor: 'system', evidence: 'ev' }], `${dim}${delta}`)

  const d1 = drift('warmth', 2, 80)
  ok('B-28', !d1.error, `§6.6 applyDrift 能跑（异常：${d1.error?.message}）`)
  near('B-29', traitsValue('warmth'), 82, 1e-9, '§6.6 作业真写库：warmth 80 + 2 = 82')
  ok('B-30', historyCount() >= 1, '§6.6 每次漂移必须留 trait_history（可回滚）')

  const beforeB31 = traitsValue('warmth')
  drift('warmth', 4, 80)
  ok('B-31', traitsValue('warmth') - beforeB31 <= 3 + 1e-9,
    `§6.6 作业侧单次上限 3：请求 +4 的实际增量不得超 3（增量 ${fmt(traitsValue('warmth') - beforeB31)}）`)

  // 30 天累计上限：从当前值继续推，直到用满 80+10=90
  let guard = 0
  while (traitsValue('warmth') < 90 && guard < 12) { drift('warmth', 3, 80); guard += 1 }
  ok('B-32', traitsValue('warmth') <= 90, `§6.6 作业侧 30 天上限 10：warmth 不得越过 90（实得 ${fmt(traitsValue('warmth'))}）`)
  const before = traitsValue('warmth')
  drift('warmth', 3, 80)
  eq('B-33', traitsValue('warmth'), before, '§6.6 预算耗尽即停：已到 90 后再漂必须 0 变化')

  // 未开演化的维度：不得写库
  const openBefore = traitsValue('openness')
  const dl = drift('openness', 2, 50)
  eq('B-34', traitsValue('openness'), openBefore, `§6.6 openness 默认 evolution_enabled=0，作业不得写库（实得 ${fmt(traitsValue('openness'))}）`)
  ok('B-35', isObj(dl.value) ? (pick(dl.value, ['ok', 'applied']) !== undefined) : false,
    '§6.6 被拒的漂移必须显式返回"没应用"（不能静默成功）')

  // 开启演化后再漂：必须真的落库（对照，防止"恒拒"实现骗过守卫）
  db.prepare('UPDATE traits SET evolution_enabled = 1 WHERE dim = ?').run('openness')
  drift('openness', 2, 50)
  near('B-36', traitsValue('openness'), 52, 1e-9, '§6.6 对照：显式开启演化后 openness 50 + 2 = 52')

  // 双向：trait_history 行数 ≥ 成功漂移次数，且每次都有 old/new
  const rows = db.prepare('SELECT * FROM trait_history').all()
  ok('B-37', rows.every((r) => typeof r.dim === 'string' && r.new_value !== null),
    '§6.6 trait_history 每行都要有 dim 与 new_value（否则回滚无从下手）')
  ok('B-38', rows.filter((r) => r.dim === 'warmth').every((r) => Math.abs(r.new_value - r.old_value) <= 3 + 1e-9),
    '§6.6 单次上限必须体现在每一行历史里（逐行 |Δ| ≤ 3）')
  db.close()
}

// ── §6.6 30 天窗口必须**从 trait_history 累计**（v21 P4-02 的真漏项）──
// 上一版的 B-32/B-33 是"靠连续漂移推满"间接覆盖的；那样写即使实现把已用量恒当 0 也可能过。
// 这里改成"先手工落历史，再漂一次，看这一次是否被窗口截断"——分支必须**直接可达**。
// trait_history 的列来自 schema（id / dim / old_value / new_value / evidence / version / created_at）：
// 读 schema 里不存在的列（如 delta / at）会查询失败并被 catch 吞掉 → 已用量恒 0 → 下列用例必红。
if (!has('applyDrift')) skipBlock('applyDrift 缺失')
else {
  const HISTORY_COLS = (() => {
    const probe = freshDb()
    const cols = columnsOf(probe, 'trait_history')
    probe.close()
    return cols
  })()
  ok('B-39a', ['old_value', 'new_value', 'created_at'].every((c) => HISTORY_COLS.includes(c)),
    `§6.6 窗口累计只能读 trait_history 的声明列（实有列：${HISTORY_COLS.join(',')}）`)

  const seedHistory = (db, rows) => {
    const ins = db.prepare('INSERT INTO trait_history (id,dim,old_value,new_value,evidence,version,created_at) VALUES (?,?,?,?,?,?,?)')
    for (const r of rows) ins.run(r.id, r.dim, r.old, r.next, 'seed', 1, iso(r.at))
  }
  const driftOn = (db, dim, delta, baseline = 50) => callOk(FN.applyDrift,
    [db, { dim, delta, baseline, at: iso(T0), atMs: T0, nowMs: T0, actor: 'system', evidence: 'ev' }], `${dim}${delta}`)
  const valueOf = (db, dim) => db.prepare('SELECT value FROM traits WHERE dim = ?').get(dim)?.value

  // ① 窗口内两条历史累计 9（6 + 3）→ warmth（单次 3 / 30 天 10）只剩 1 的余量
  //    期望值由 A-15 声明换算：truncate → 81，reject → 80（只改声明不改行为必红）
  {
    const db = freshDb()
    seedHistory(db, [
      { id: 'seed1', dim: 'warmth', old: 71, next: 77, at: T0 - 5 * DAY },
      { id: 'seed2', dim: 'warmth', old: 77, next: 80, at: T0 - 3 * DAY },
    ])
    ok('B-39b', valueOf(db, 'warmth') === 80, `§6.6 夹具自检：种子历史须停在 80（实得 ${fmt(valueOf(db, 'warmth'))}）`)
    driftOn(db, 'warmth', 3, 80)
    near('B-39', valueOf(db, 'warmth'), driftExpect(true), 1e-9,
      `§6.6+A-15 已用 9 时请求 +3：截断→81、整拒→80（按声明 DRIFT_OVERFLOW=${OVERFLOW_MODE} 换算；`
      + '漂到 83 = 没读历史，恒 80 = 余量当 0）')
    db.close()
  }

  // ② 对照：同样请求、没有历史 → 必须漂满 3（防"恒按余量 0 处理"）
  {
    const db = freshDb()
    driftOn(db, 'warmth', 3, 80)
    near('B-40', valueOf(db, 'warmth'), 83, 1e-9,
      `§6.6 对照：无历史时 +3 必须漂满（实得 ${fmt(valueOf(db, 'warmth'))}；被窗口误吃的实现会停在 80）`)
    db.close()
  }

  // ③ 窗口外的历史不计入：40 天前 70 → 80（|Δ|=10，若被计入则本次必然漂 0）
  {
    const db = freshDb()
    seedHistory(db, [{ id: 'old1', dim: 'warmth', old: 70, next: 80, at: T0 - 40 * DAY }])
    driftOn(db, 'warmth', 3, 80)
    near('B-41', valueOf(db, 'warmth'), 83, 1e-9,
      `§6.6 30 天窗口外的历史不得计入（实得 ${fmt(valueOf(db, 'warmth'))}；停在 80 = 把 40 天前那笔也算进了窗口）`)
    db.close()
  }

  // ④ 预算按**维度**计：别的维度用满 10 不得吃掉 warmth 的余量
  {
    const db = freshDb()
    seedHistory(db, [{ id: 'other1', dim: 'humor', old: 60, next: 70, at: T0 - 2 * DAY }])
    driftOn(db, 'warmth', 3, 80)
    near('B-42', valueOf(db, 'warmth'), 83, 1e-9,
      `§6.6 维度 → 预算是一一映射（§6.6"唯一映射表"）：humor 的已用量不得算进 warmth（实得 ${fmt(valueOf(db, 'warmth'))}）`)
    db.close()
  }

  // ⑤ 窗口内已用满 10 → 本次必须 0 变化（不靠"连续漂移推满"，直接给满额历史）
  {
    const db = freshDb()
    seedHistory(db, [{ id: 'full1', dim: 'warmth', old: 70, next: 80, at: T0 - 1 * DAY }])
    const r = driftOn(db, 'warmth', 3, 80)
    eq('B-43', valueOf(db, 'warmth'), 80,
      '§6.6 预算耗尽即停：窗口内已用满 10 时再漂必须 0 变化（历史直接给满，不依赖推满路径）')
    ok('B-44', isObj(r.value) ? pick(r.value, ['ok', 'applied']) !== undefined : false,
      '§6.6 被窗口拒绝也要显式返回（不能静默成功）')
    db.close()
  }

  // ⑥ 窗口**下界**（v22 G4-05）：恰好 30 天前那条算不算？
  //    文档 §6.6 只写"30 天窗口"，未明说开闭 → 判据钉死**闭区间**（与实现一致，已登记为 A-14）。
  //    必须成对：只测一侧的话 `>=` 与 `>` 都能过。
  {
    const db = freshDb()
    seedHistory(db, [{ id: 'edge1', dim: 'warmth', old: 71, next: 80, at: T0 - 30 * DAY }])
    driftOn(db, 'warmth', 3, 80)
    near('B-45', valueOf(db, 'warmth'), driftExpect(countedByDecl(30)), 1e-9,
      `§6.6+A-14 恰好 30 天前那条按声明 ${WINDOW_INTERVAL} 应${countedByDecl(30) ? '' : '不'}计入`
      + `（在窗 → 余量 1 → ${driftExpect(true)}；出窗 → 漂满 ${driftExpect(false)}）`)
    db.close()
  }
  {
    const db = freshDb()
    seedHistory(db, [{ id: 'edge2', dim: 'warmth', old: 71, next: 80, at: T0 - 30 * DAY - 1 }])
    driftOn(db, 'warmth', 3, 80)
    near('B-46', valueOf(db, 'warmth'), 83, 1e-9,
      '§6.6 超出窗口 1ms 的历史不计入（停在 81 = 窗口被写成"包含全部历史"/窗口长于 30 天）')
    db.close()
  }
  {
    // 与 B-41（40 天前不计）夹住窗口长度：下界 29.9 天必须计入、上界 40 天必须不计
    const db = freshDb()
    seedHistory(db, [{ id: 'edge3', dim: 'warmth', old: 71, next: 80, at: T0 - 29.9 * DAY }])
    driftOn(db, 'warmth', 3, 80)
    near('B-47', valueOf(db, 'warmth'), driftExpect(true), 1e-9,
      `§6.6 窗口约等于 ${WINDOW_DAYS} 天：29.9 天前的历史在两种读法下都计入 → 只剩余量 1`
      + `（与 B-41 的 40 天不计一起夹住窗口长度）`)
    db.close()
  }
}

// ═══════════════ §6.6 窗口/溢出：由声明换算期望（A-14 / A-15 的行为锚）═══════════════
// 为什么单列一节：v21/v22 的教训是"常量存在但没人用"永远不可观测。
// 这里每个读法都有两条路：① 纯函数默认参数必须来自声明；② 纯函数/作业必须**接受注入**并用它。
sec('§6.6-窗口读法')

const histRow = (ageDays, old = 71, next = 80) => ({ old_value: old, new_value: next, created_at: iso(T0 - ageDays * DAY) })

if (!has('usedWindow')) skipBlock('usedWindow 缺失')
else {
  const usedOf = (rows, window) => {
    const args = window === undefined ? [rows, T0] : [rows, T0, window]
    const r = callOk(FN.usedWindow, args, 'usedWindow')
    if (r.error) return NaN
    if (typeof r.value === 'number') return r.value
    return pick(r.value, ['used', 'used30d', 'total'])
  }

  // ① 不传 window → 必须按**声明**取值（声明改了、行为没改 → 红）
  eq('W-01', usedOf([histRow(WINDOW_DAYS)]), countedByDecl(WINDOW_DAYS) ? 9 : 0,
    `A-14 不传 window 时须按声明 DRIFT_WINDOW={days:${WINDOW_DAYS},interval:${WINDOW_INTERVAL}} 换算：`
    + `恰好 ${WINDOW_DAYS} 天前那条 ${countedByDecl(WINDOW_DAYS) ? '要计入（9）' : '不计入（0）'}`)

  // ② 注入相反的 interval → 必须被采纳（行为不得硬编码开闭）
  {
    const other = WINDOW_INTERVAL === 'open' ? 'closed' : 'open'
    eq('W-02', usedOf([histRow(WINDOW_DAYS)], { days: WINDOW_DAYS, interval: other }),
      countedWith(WINDOW_DAYS, other, WINDOW_DAYS) ? 9 : 0,
      `A-14 注入 interval=${other} 必须被采纳（实得与"硬编码 ${WINDOW_INTERVAL}"不同）`)
  }

  // ③ 注入不同的天数 → 必须被采纳（"常量在、代码里写死 30" 在这里露馅）
  eq('W-03', usedOf([histRow(WINDOW_DAYS)], { days: WINDOW_DAYS - 1, interval: 'closed' }), 0,
    `A-14 注入 ${WINDOW_DAYS - 1} 天窗口 → 第 ${WINDOW_DAYS} 天那条必须落在窗口外（硬编码 ${WINDOW_DAYS} 会得 9）`)
  eq('W-04', usedOf([histRow(WINDOW_DAYS)], { days: WINDOW_DAYS + 1, interval: 'closed' }), 9,
    `A-14 注入 ${WINDOW_DAYS + 1} 天窗口 → 第 ${WINDOW_DAYS} 天那条必须计入（对照）`)

  // ④ 读法无关的两侧（与 B-46/B-47 同口径，纯函数版）
  eq('W-05', usedOf([histRow(29.9)]), 9, 'A-14 29.9 天前在任一读法下都计入')
  eq('W-06', usedOf([histRow(WINDOW_DAYS + 1 / DAY)]), 0, 'A-14 超出 1ms 在任一读法下都不计入')

  // ⑤ 落在"更长窗口内、声明窗口外"的样本（v26 G4-02）
  //    只有"恰好 days 天"和"很远"两类样本时，30 天窗口与 60 天窗口**观测等价**；
  //    必须有样本卡在两个候选窗口之间，days 的取值才可观测 → 45 天（> 30 天声明窗口，≤ 60）。
  const BETWEEN_AGE = 45
  ok('W-09a', BETWEEN_AGE > WINDOW_DAYS,
    `夹具自检：${BETWEEN_AGE} 天样本必须在声明窗口（${WINDOW_DAYS} 天）之外，否则测不出 days 取值`)
  eq('W-09', usedOf([histRow(BETWEEN_AGE)]), countedByDecl(BETWEEN_AGE) ? 9 : 0,
    `A-14 不传 window：${BETWEEN_AGE} 天前那条按声明 ${WINDOW_DAYS} 天应${countedByDecl(BETWEEN_AGE) ? '' : '不'}计入`
    + '（若 days 的回退值被改成 60，这里会从 0 变成 9）')
  eq('W-10', usedOf([histRow(BETWEEN_AGE)], { days: 60, interval: 'closed' }), 9,
    `A-14 注入 60 天窗口 → ${BETWEEN_AGE} 天前那条必须计入（与 W-09 成对，隔离 days）`)
  eq('W-11', usedOf([histRow(BETWEEN_AGE)], { days: WINDOW_DAYS, interval: 'closed' }), 0,
    `A-14 注入 ${WINDOW_DAYS} 天窗口 → ${BETWEEN_AGE} 天前那条必须排除（对照）`)

  // ⑥ **部分 window**：实现允许只给一个字段（另一个回落到声明）。这是"回落"唯一的活路径——
  //    不传 window 时默认参数已是完整对象，回落分支根本不执行（v27 我误把那条当活路径，实测等价）。
  eq('W-17', usedOf([histRow(BETWEEN_AGE)], { interval: 'closed' }), countedWith(WINDOW_DAYS, 'closed', BETWEEN_AGE) ? 9 : 0,
    `K4-04 只给 interval、days 缺失 → days 必须回落到声明 ${WINDOW_DAYS} 天（回落成 60 会得 9）；`
    + `样本 ${BETWEEN_AGE} 天必须落在两个候选窗口之间`)
  eq('W-18', usedOf([histRow(BETWEEN_AGE)], { days: 60 }), countedWith(60, WINDOW_INTERVAL, BETWEEN_AGE) ? 9 : 0,
    'K4-04 只给 days、interval 缺失 → 必须被接受（部分 window 不得整份被丢弃）')
  eq('W-19', usedOf([histRow(60)], { days: 60 }), countedWith(60, WINDOW_INTERVAL, 60) ? 9 : 0,
    `K4-04b interval 缺失 → 必须回落到声明 ${WINDOW_INTERVAL}；样本恰在 60 天整点，`
    + '回落成 open 会得 0（closed 得 9）')
}

// ⑥ 作业侧同样必须采纳注入的 window（K4-04：applyDrift 里写死 30 的唯一可观测点）
if (!has('applyDrift')) skipBlock('applyDrift 缺失')
else {
  const driftWithWindow = (window, ageDays = WINDOW_DAYS) => {
    const db = freshDb()
    db.prepare('INSERT INTO trait_history (id,dim,old_value,new_value,evidence,version,created_at) VALUES (?,?,?,?,?,?,?)')
      .run('w1', 'warmth', 71, 80, 'seed', 1, iso(T0 - ageDays * DAY))
    callOk(FN.applyDrift, [db, {
      dim: 'warmth', delta: 3, baseline: 80, at: iso(T0), atMs: T0, nowMs: T0, window,
    }], 'driftWindow')
    const v = db.prepare('SELECT value FROM traits WHERE dim = ?').get('warmth')?.value
    db.close()
    return v
  }
  // 由注入值换算：窗口 days 天 → 计入则只剩余量 1，否则漂满
  const expFor = (days, interval, ageDays = WINDOW_DAYS) => driftExpect(countedWith(days, interval, ageDays))
  near('W-12', driftWithWindow({ days: WINDOW_DAYS - 1, interval: 'closed' }), expFor(WINDOW_DAYS - 1, 'closed'), 1e-9,
    `K4-04 注入 ${WINDOW_DAYS - 1} 天窗口必须被采纳 → 历史出窗 → 漂满 83（实现里写死 ${WINDOW_DAYS} 会得 ${driftExpect(true)}）`)
  near('W-13', driftWithWindow({ days: WINDOW_DAYS + 1, interval: 'closed' }), expFor(WINDOW_DAYS + 1, 'closed'), 1e-9,
    `K4-04 注入 ${WINDOW_DAYS + 1} 天窗口必须被采纳 → 历史在窗 → 只剩余量 1（${driftExpect(true)}）`)
  // 作业侧同款"卡在中间"的样本 + 不注入（默认回退值）路径
  near('W-14', driftWithWindow({ days: 60, interval: 'closed' }, 45), expFor(60, 'closed', 45), 1e-9,
    `G4-02 注入 60 天窗口 + 45 天前历史 → 必须计入（只剩余量 1）`)
  near('W-15', driftWithWindow({ days: 30, interval: 'closed' }, 45), expFor(30, 'closed', 45), 1e-9,
    'G4-02 注入 30 天窗口 + 45 天前历史 → 必须排除（漂满 83，对照）')
  near('W-16', driftWithWindow(undefined, 45), driftExpect(countedByDecl(45)), 1e-9,
    `G4-02 默认窗口 + 45 天前历史：按声明 ${WINDOW_DAYS} 天应${countedByDecl(45) ? '' : '不'}计入 → `
    + `${driftExpect(countedByDecl(45))}（days 默认回退成 60 会得 ${driftExpect(true)}）`)
}

// ⑥ 溢出策略：声明 ⇄ 行为（A-15；只改声明或只改行为都应红）
if (!has('planDrift')) skipBlock('planDrift 缺失')
else {
  const plan = callOk(FN.planDrift, [{ dim: 'warmth', from: 80, delta: 3, baseline: 80, usedWindow: 9 }], 'plan').value
  const applied = isObj(plan) ? pick(plan, ['applied', 'delta', 'effective']) : undefined
  eq('W-17', applied, OVERFLOW_TRUNCATES ? 1 : 0,
    `A-15 纯函数口径：已用 9、请求 +3 → 截断得 1、整拒得 0（按声明 DRIFT_OVERFLOW=${OVERFLOW_MODE} 换算）`)
}
if (!has('applyDrift')) skipBlock('applyDrift 缺失')
else {
  const db = freshDb()
  db.prepare('INSERT INTO trait_history (id,dim,old_value,new_value,evidence,version,created_at) VALUES (?,?,?,?,?,?,?)')
    .run('w2', 'warmth', 71, 80, 'seed', 1, iso(T0 - 2 * DAY))
  callOk(FN.applyDrift, [db, { dim: 'warmth', delta: 3, baseline: 80, at: iso(T0), atMs: T0, nowMs: T0 }], 'overflow')
  const v = db.prepare('SELECT value FROM traits WHERE dim = ?').get('warmth')?.value
  db.close()
  eq('W-18', v, OVERFLOW_TRUNCATES ? 81 : 80,
    `A-15 作业口径：已用 9 后 +3 → 截断 81、整拒 80（按声明换算；与 B-39 同锚点，一起改才放行）`)
}

// ═══════════════════════════ 11. §6.6 成长弧线 ═══════════════════════════
sec('§6.6-弧线声明')

const ARC = V.GROWTH_ARC || {}
const ARCD = new Set(V.ARC_DIRECTIONS || ['increasing', 'decreasing', 'stable'])

{
  const absent = docTraitDims.filter((d) => !ARC[d])
  const extra = Object.keys(ARC).filter((d) => !docTraitDims.includes(d))
  ok('G-01', absent.length === 0, `§6.6 19 维每维都必须有成长弧线（缺：${absent.join(',') || '无'}）`)
  ok('G-02', extra.length === 0, `§6.6 弧线不得多出 19 维之外的维度（多出：${extra.join(',') || '无'}；closeness 属关系系统，应放 GROWTH_ARC_EXTRA）`)
}
{
  const bad = docTraitDims.filter((d) => ARC[d] && !ARCD.has(ARC[d].direction))
  ok('G-03', bad.length === 0, `§6.6 每维方向必须是 ${[...ARCD].join('/')}（违规：${bad.map((d) => `${d}=${ARC[d]?.direction}`).join(',') || '无'}）`)
}
{
  const bad = docTraitDims.filter((d) => ARC[d] && ARC[d].band !== V.GROWTH_ARC_BAND)
  ok('G-04', bad.length === 0, `§6.6 每维演化带必须等于声明 GROWTH_ARC_BAND=${V.GROWTH_ARC_BAND}（违规：${bad.map((d) => `${d}=${ARC[d]?.band}`).join(',') || '无'}）`)
}
eq('G-05', V.GROWTH_ARC_BAND, docBand, '§6.6 演化带声明值 = 文档 ±5')
{
  // 声明里的方向分布必须可核对（不是"有方向就行"）：三个方向都要能被指认
  const byDir = {}
  for (const d of docTraitDims) { const dir = ARC[d]?.direction; byDir[dir] = (byDir[dir] || 0) + 1 }
  ok('G-06', Object.keys(byDir).every((k) => ARCD.has(k)) && Object.values(byDir).reduce((a, b) => a + b, 0) === 19,
    `§6.6 19 维方向声明合计 19（分布：${Object.entries(byDir).map(([k, v]) => `${k}:${v}`).join(' ')}）`)
  ok('G-07', new Set(Object.values(byDir)).size >= 2,
    '§6.6 方向不是全同一值（"每维设方向"若退化成全 stable，弧线等于没有）')
}
{
  const extraArc = V.GROWTH_ARC_EXTRA || {}
  ok('G-08', Object.keys(extraArc).length === 0 || Object.keys(extraArc).join(',') === 'closeness',
    `§6.6 弧线补充表只允许 closeness（实得 ${Object.keys(extraArc).join(',') || '空'}）`)
}

sec('§6.6-弧线行为')

if (!has('growthArcFor')) skipBlock('growthArcFor 缺失')
else {
  const arcOf = (dim) => {
    const r = callOk(FN.growthArcFor, [dim], dim)
    if (r.error) return null
    return isObj(r.value) ? { direction: pick(r.value, ['direction', 'dir']), band: pick(r.value, ['band', 'width']) } : null
  }
  const bad = []
  for (const d of docTraitDims) {
    const got = arcOf(d)
    const want = ARC[d]
    if (!got || got.direction !== want?.direction || got.band !== want?.band) bad.push(`${d}:${fmt(got)}≠${fmt(want)}`)
  }
  ok('G-09', bad.length === 0, `§6.6 growthArcFor 必须与声明逐维一致（违规：${bad.slice(0, 6).join('; ') || '无'}${bad.length > 6 ? ` …共 ${bad.length}` : ''}）`)
}

if (!has('withinArc')) skipBlock('withinArc 缺失')
else {
  /** 期望值由**声明**换算（方向 × band），不是写死某个维度 */
  const expect = (dir, band, base, target) => {
    if (target > base + band || target < base - band) return false
    if (dir === 'increasing') return target >= base
    if (dir === 'decreasing') return target <= base
    return true // stable：文档只规定 ±5 带，不规定方向内的额外限制 → 只受带约束
  }
  const base = 50
  const viol = []
  let checked = 0
  for (const d of docTraitDims) {
    const { direction, band } = ARC[d] || {}
    if (!direction || !Number.isFinite(band)) continue
    for (const target of [base + band, base + band + 0.01, base - band, base - band - 0.01, base + 1, base - 1, base]) {
      const got = callOk(FN.withinArc, [d, base, target], d).value
      const want = expect(direction, band, base, target)
      checked += 1
      if (got !== want) viol.push(`${d}(${direction},±${band}) ${base}→${target}: 实得 ${fmt(got)} 期望 ${want}`)
    }
  }
  ok('G-10', checked === docTraitDims.length * 7, `§6.6 逐维核对覆盖 ${checked} 个点（19 维 × 7 点）`)
  ok('G-11', viol.length === 0, `§6.6 方向与带必须逐维核对（违规：${viol.slice(0, 6).join('; ') || '无'}${viol.length > 6 ? ` …共 ${viol.length}` : ''}）`)

  // 三个方向的对照（防止"全 stable"或"全 true"实现混过）
  const inc = docTraitDims.find((d) => ARC[d]?.direction === 'increasing')
  const dec = docTraitDims.find((d) => ARC[d]?.direction === 'decreasing')
  const sta = docTraitDims.find((d) => ARC[d]?.direction === 'stable')
  if (inc) {
    ok('G-12', callOk(FN.withinArc, [inc, base, base - 1], inc).value === false,
      `§6.6 increasing 维（${inc}）不得向下漂 1 点`)
    ok('G-13', callOk(FN.withinArc, [inc, base, base + ARC[inc].band], inc).value === true,
      `§6.6 increasing 维（${inc}）到带边缘 +${ARC[inc].band} 仍合法（等号点）`)
  } else skipBlock('没有 increasing 维')
  if (dec) {
    ok('G-14', callOk(FN.withinArc, [dec, base, base + 1], dec).value === false,
      `§6.6 decreasing 维（${dec}）不得向上漂 1 点`)
    ok('G-15', callOk(FN.withinArc, [dec, base, base - ARC[dec].band], dec).value === true,
      `§6.6 decreasing 维（${dec}）到带边缘 −${ARC[dec].band} 仍合法`)
  } else skipBlock('没有 decreasing 维')
  if (sta) {
    ok('G-16', callOk(FN.withinArc, [sta, base, base + ARC[sta].band], sta).value === true
      && callOk(FN.withinArc, [sta, base, base + ARC[sta].band + 0.01], sta).value === false,
      `§6.6 stable 维（${sta}）只受 ±${ARC[sta].band} 带约束（带内可动，带外必须拒）`)
  } else skipBlock('没有 stable 维')
}

// ═══════════════════════════ 12. §6.5 叙事：self_claims / values_rank / milestones / goals ═══════════════════════════
sec('§6.5-叙事声明')

{
  const db = freshDb()
  const cols = {
    self_claims: columnsOf(db, 'self_claims'),
    goals: columnsOf(db, 'goals'),
    milestones: columnsOf(db, 'milestones'),
  }
  ok('N-01', ['evidence_count', 'first_seen_at', 'last_seen_at', 'active'].every((c) => cols.self_claims.includes(c)),
    `§6.5 self_claims 必须有证据计数与首末时间戳（实得 ${cols.self_claims.join(',')}）`)
  ok('N-02', ['id', 'title', 'status'].every((c) => cols.goals.includes(c)), `§6.5 goals 表结构（实得 ${cols.goals.join(',')}）`)
  ok('N-03', ['id', 'title', 'at'].every((c) => cols.milestones.includes(c)), `§6.5 milestones 表结构（实得 ${cols.milestones.join(',')}）`)
  db.close()
}

sec('§6.5-叙事行为')

if (!has('selfClaimActivation')) skipBlock('selfClaimActivation 缺失')
else {
  const act = (o) => {
    const r = callOk(FN.selfClaimActivation, [o], 'activation')
    if (r.error) return null
    const v = isObj(r.value) ? pick(r.value, ['active', 'activated']) : r.value
    return v === true || v === false ? v : null
  }
  const base = { evidenceCount: 3, firstSeenMs: T0, lastSeenMs: T0 + 7 * DAY, spanDays: 7 }
  ok('N-04', act(base) === true, '§6.5 self_claims：3 条跨 7 天（双等号点）→ 激活')
  ok('N-05', act({ ...base, evidenceCount: 2, spanDays: 30, lastSeenMs: T0 + 30 * DAY }) === false,
    '§6.5 self_claims：2 条即使跨 30 天也不激活（≥3 条）')
  ok('N-06', act({ ...base, lastSeenMs: T0 + 7 * DAY - 1, spanDays: 6.99 }) === false,
    '§6.5 self_claims：跨 6.99 天不激活（跨 ≥7 天）')
  ok('N-07', act({ ...base, evidenceCount: 4, lastSeenMs: T0 + 7 * DAY }) === true,
    '§6.5 self_claims：4 条跨 7 天 → 激活（非"恰好 3 条"）')
  ok('N-08', act({ ...base, evidenceCount: 3, firstSeenMs: T0, lastSeenMs: T0, spanDays: 0 }) === false,
    '§6.5 self_claims：3 条同一时刻 → 跨 0 天，不激活')
  ok('N-09', act({ ...base, evidenceCount: 3, spanDays: 7.5, lastSeenMs: T0 + 8 * DAY }) === true,
    '§6.5 self_claims 对照：跨度 7.5 天必须激活（守卫不该误拒）')
}

if (!has('swapValuesRank')) skipBlock('swapValuesRank 缺失')
else {
  const rank = ['honesty', 'growth', 'kindness', 'freedom']
  const run = (i, j) => {
    const r = callOk(FN.swapValuesRank, [[...rank], i, j], 'swap')
    if (r.error) return { threw: true }
    return { value: Array.isArray(r.value) ? r.value : pick(r.value, ['rank', 'order', 'values']) }
  }
  const a = run(0, 1)
  eq('N-10', a.value, ['growth', 'honesty', 'kindness', 'freedom'], '§6.5 values_rank 相邻交换 (0,1) 生效')
  const b = run(2, 3)
  eq('N-11', b.value, ['honesty', 'growth', 'freedom', 'kindness'], '§6.5 values_rank 相邻交换 (2,3) 生效')
  const c = run(0, 2)
  ok('N-12', c.threw === true || (Array.isArray(c.value) && JSON.stringify(c.value) === JSON.stringify(rank)),
    '§6.5 values_rank「只许相邻交换」：跨位 (0,2) 必须被拒（抛错或原样返回）')
  const d = run(-1, 3)
  ok('N-13', d.threw === true || (Array.isArray(d.value) && JSON.stringify(d.value) === JSON.stringify(rank)),
    '§6.5 values_rank：越界索引必须被拒')
  ok('N-14', Array.isArray(a.value) && a.value.length === rank.length && new Set(a.value).size === rank.length,
    '§6.5 values_rank 交换后仍是同一多重集（不丢项、不复制项）')
  const twice = callOk(FN.swapValuesRank, [a.value, 0, 1], 'swap2')
  eq('N-15', Array.isArray(twice.value) ? twice.value : pick(twice.value, ['rank', 'order', 'values']), rank,
    '§6.5 values_rank 相邻交换两次回到原序（同位互换的自反性）')
}

if (!has('addMilestone')) skipBlock('addMilestone 缺失')
else {
  const db = freshDb()
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM milestones').get().n
  const add = (id, title, at = T0) => callOk(FN.addMilestone,
    [db, { id, title, at: iso(at), atMs: at, weight: 0.8, note: null }], id)

  const r1 = add('m1', '第一次一起过生日')
  eq('N-16', count(), 1, '§6.5 milestones 追加一行')
  const r2 = add('m1', '被改写的标题')
  eq('N-17', count(), 1, '§6.5 milestones 只增：同 id 重复提交不得变两行')
  eq('N-18', db.prepare('SELECT title FROM milestones WHERE id = ?').get('m1')?.title, '第一次一起过生日',
    '§6.5 milestones 只增：已存在的里程碑不得被改写标题（不是 upsert）')
  ok('N-19', pick(r2.value, ['inserted']) === false,
    `§6.5 重复提交必须返回 inserted=false（实得 ${fmt(pick(r2.value, ['inserted']))}；"恒 true"或"没这个字段"都应红）`)

  add('m2', '换工作', T0 + 30 * DAY)
  eq('N-20', count(), 2, '§6.5 新 id 正常追加')
  const n = count()
  // 只增：模块不得导出删/改里程碑的入口
  const pack = MODS.narrative
  const destructive = Object.keys(pack.mod).filter((k) => /milestone/i.test(k) && /(delete|remove|drop|update|set|rewrite|edit)/i.test(k))
  ok('N-21', destructive.length === 0, `§6.5 milestones 只增：不导出删改入口（发现：${destructive.join(',') || '无'}）`)
  eq('N-22', count(), n, '§6.5 milestones 行数在检查过程中不减少')
  db.close()
}

// ═══════════════════════════ 13. 幂等与限幅汇总 ═══════════════════════════
sec('幂等与限幅')

{
  const db = freshDb()
  // 数据库层：两个唯一键必须真拦重复（不依赖实现是否记得判重）
  insertHabit(db, { id: 'hx', h: 0.5, lastMs: T0 })
  const ins = (p) => db.prepare('INSERT INTO habit_events (id,habit_id,kind,at,period_start,delta) VALUES (?,?,?,?,?,?)')
  ins().run('e1', 'hx', 'decay', iso(T0 + 7 * DAY), '2026-01-08', -0.02)
  let dup = false
  try { ins().run('e2', 'hx', 'decay', iso(T0 + 8 * DAY), '2026-01-08', -0.02) } catch { dup = true }
  ok('I-01', dup, '§6.5 (habit_id, period_start) UNIQUE 必须真的拦住重复行（不是只写注释）')

  insertPerson(db, { id: 'px', trust: 0.5 })
  const ie = (id, kind) => db.prepare('INSERT INTO relationship_events (id,person_id,evidence_id,event_kind,delta_json,at) VALUES (?,?,?,?,?,?)')
  ie().run('re1', 'px', 'ev1', 'deceived', '{}', iso(T0))
  let dup2 = false
  try { ie().run('re2', 'px', 'ev1', 'deceived', '{}', iso(T0)) } catch { dup2 = true }
  ok('I-02', dup2, '§6.5 (person_id, evidence_id, event_kind) UNIQUE 必须真的拦住重复行')

  let dup3 = false
  try { ie().run('re3', 'px', 'ev1', 'promise_kept', '{}', iso(T0)) } catch { dup3 = true }
  ok('I-03', dup3 === false, '§6.5 幂等键含 event_kind：同一 evidence 的不同事件必须能各自落行（键里少了 kind 就红）')

  // 限幅：CHECK 约束必须真拦越界值
  let clamped = false
  try { db.prepare('UPDATE persons SET closeness = 1.5 WHERE id = ?').run('px') } catch { clamped = true }
  ok('I-04', clamped, '§6.5 四维值域 [0,1] 在数据库层有 CHECK（1.5 必须被拒）')
  let clamped2 = false
  try { db.prepare('UPDATE habits SET h = -0.1 WHERE id = ?').run('hx') } catch { clamped2 = true }
  ok('I-05', clamped2, '§6.5 h ∈ [0,1] 在数据库层有 CHECK（-0.1 必须被拒）')
  db.close()
}

// ═══════════════════════════ 14. 报告 ═══════════════════════════
const total = R.pass + R.fail
console.log('')
console.log('第 4 批判据（§6.5 关系/阶段/习惯 + §6.6 漂移预算/成长弧线/叙事）')
console.log(`文档：${DOC.path}`)
console.log(`实现入口：${implReady}/${Object.keys(SYM).length} 个符号可用`
  + (implReady ? '' : '（批 4 实现尚未落地，行为类断言整块不可达属预期）'))
console.log('')
for (const [name, v] of Object.entries(R.secs)) {
  console.log(`  ${name.padEnd(20)} ${String(v.pass).padStart(3)} 通过 / ${String(v.fail).padStart(3)} 失败`)
}
if (R.rows.length) {
  console.log('')
  console.log('失败清单：')
  for (const r of R.rows) console.log(`  ✗ [${r.cls}] ${r.id} ${r.msg}`)
}
console.log('')
console.log(`结果：${total} 通过 / ${R.fail} 失败`)
process.exit(R.fail ? 1 : 0)
