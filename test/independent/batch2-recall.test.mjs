#!/usr/bin/env node
/**
 * 批 2 独立判据 —— 记忆核心
 *
 * 唯一权威：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（不自动挑版本号）
 * 覆盖：§4.4 / §4.5 / §5.3.1 / §5.6 / §5.6.1 / §5.6.2 / §5.6.3 / §5.7 / §5.8.1–5.8.6 / §11 / §12.7
 *
 * 本文件**只写判据**：不实现被测逻辑、不修改 next/core/ 下任何文件。
 * 初跑大面积失败是预期的（批 2 实现尚未落地）。
 *
 * ── 写法纪律 ────────────────────────────────────────────────────────────────
 * 1. 期望值优先从设计文档解析（见 PARSE 段：mdRows + § 切片）；凡写死的数字都在注释里标章节。
 * 2. 双向：既查"文档要求的在不在"，也查"多出来的"（键集/取值集一律集合相等）。
 * 3. 不写恒真断言（typeof / length>0 这类不出现）。
 * 4. 文档未定义的点**不发明期望值**：改成断言"方向性"或"实现必须显式声明（待批/自设）"。
 * 5. 数据来源两类：合成探针（边界值）+ 真实行（采样自 C:\Users\myxla\.dsh\mind\*，运行时可再取）。
 *
 * ── 批 2 契约（唯一的非文档期望）─────────────────────────────────────────────
 * 文档只规定算法，不规定函数名。下列别名集合是"可接受的导出名"；实现选了集合外的名字，
 * 请把名字加进对应集合（这本身就是一次审阅）。所有调用都带多签名回退，不要求参数顺序。
 *   fuse({ranks,enabled,weights,k}) -> {relRaw,relNorm,wMax}                 §5.6.2 ①②③
 *   wMax(enabled[,weights,k]) -> number                                     §5.6.2 ③
 *   hasValidHit(hits,enabled) | ({hits,enabled,candidate,relNorm,final})     §5.6.2 R23
 *   admit({hasValidHit,relNorm,top1RelNorm,minRel,absFloor})                 §5.6.2 ④
 *   retentionFactor(memory_strength[,type]) -> [0,1]                         §5.3.1
 *   baseScore({relNorm,retentionFactor,importance,moodCongruence,timeFit})   §5.6.2 ⑤
 *   interference(candidates) -> {id:factor}                                  §5.6.2 ⑥
 *   rank(candidates,opts) -> [{id,base,interference,mmrDiversity,final,injected}] §5.6.2 ⑥⑦⑧
 *   tierOf(memory_strength) -> 三档之一（挡名不限，边界必须对）                §5.6.2 三档
 *   nextTier(tier) -> 下一档 | 终止（终止值不得是 status 取值）                §5.6.3
 *   formatFuzzyBlock({gist,memoryId,memoryStrength}) -> string                §5.6.2 模糊
 *   restore(db, ids) -> {ok} | throw                                         §5.7
 *   eventsUpTo(events, T) -> events[]                                        §5.8.2
 *   stateAt({memory,events}, T) -> {status,historyIncomplete}                §5.8.5
 *   visibleAt(memory, T) -> boolean                                          §5.8.2 #4
 *   recordAccess(db, {memoryId,actor,accessSource,at})                       §4.4
 *   lifecycleState(row, nowMs) -> status                                     §5.7（批 1 已存在）
 *   applyLifecycle(db, nowMs) -> {toDormant,toArchived}                      §5.7 作业（真库路径）
  * 断言 id 前缀 = S1..S7（已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc } from '../_doc.mjs'

// ════════════════════════════════════════════════════════════ 0. 基础设施
const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '../../core')
const DOC_PATH = loadPinnedDoc().path
const DAY = 86400000

class Failed extends Error {
  constructor(msg, kind = 'impl') { super(msg); this.kind = kind }
}
const fail = (msg, kind = 'impl') => { throw new Failed(msg, kind) }
const fmt = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e12) / 1e12)
  if (typeof v === 'string') return JSON.stringify(v)
  try { return JSON.stringify(v) } catch { return String(v) }
}
const eq = (actual, expected, note) => {
  if (!Object.is(actual, expected)) fail(`${note ? note + '：' : ''}期望 ${fmt(expected)}，实得 ${fmt(actual)}`)
  return true
}
const close = (actual, expected, note, tol = 1e-9) => {
  if (typeof actual !== 'number' || Number.isNaN(actual)) fail(`${note ? note + '：' : ''}期望数值 ${fmt(expected)}，实得 ${fmt(actual)}`)
  if (Math.abs(actual - expected) > tol) fail(`${note ? note + '：' : ''}期望 ${fmt(expected)}（±${tol}），实得 ${fmt(actual)}`)
  return true
}
const ok = (cond, note) => { if (!cond) fail(note || '断言为假'); return true }
const setEq = (actual, expected, note) => {
  const a = [...new Set(actual)].sort()
  const e = [...new Set(expected)].sort()
  const missing = e.filter((x) => !a.includes(x))
  const extra = a.filter((x) => !e.includes(x))
  if (missing.length || extra.length) {
    fail(`${note ? note + '：' : ''}集合不符（缺 [${missing.join(',')}] / 多 [${extra.join(',')}]；实得 [${a.join(',')}]）`)
  }
  return true
}

/**
 * 数组相等：**内容 + 次数**都对。
 * 为什么不能只比集合：`[d1,d1,d2,d3]` 与 `[d1,d2,d3]` 集合相等，但调用方按长度迭代会重复写事件/重复计审计。
 * 凡"返回数组"的断言一律用这个；确实允许重复时必须在此写明理由。
 */
const arrEq = (actual, expected, note) => {
  const tag = note ? note + '：' : ''
  if (!Array.isArray(actual)) fail(`${tag}期望数组，实得 ${fmt(actual)}`)
  const seen = new Set()
  const dups = []
  for (const x of actual) {
    if (seen.has(x)) dups.push(x)
    seen.add(x)
  }
  if (dups.length) fail(`${tag}返回数组含重复元素 [${[...new Set(dups)].join(',')}]（按长度迭代会重复处理）`)
  const a = [...actual].sort()
  const e = [...expected].sort()
  if (a.length !== e.length || a.some((x, i) => x !== e[i])) {
    fail(`${tag}数组不符（期望 [${e.join(',')}]，实得 [${a.join(',')}]）`)
  }
  return true
}

/** 数组元素必须是字符串 id（挡"返回 [0,1,2] 这种索引"也能过集合比较的情况） */
const allStrings = (actual, note) => {
  const tag = note ? note + '：' : ''
  if (!Array.isArray(actual)) fail(`${tag}期望数组，实得 ${fmt(actual)}`)
  const bad = actual.filter((x) => typeof x !== 'string')
  if (bad.length) fail(`${tag}元素必须是字符串 id，实得 ${fmt(bad)}`)
  return true
}

/**
 * 枚举常量查重（**不是**"重复无害"，而是"重复已被集合断言覆盖，这里只为诊断质量"）
 *
 * 为什么加：`['active','active','dormant',…]` 与 `['active','dormant',…]` 的集合相等断言都会红，
 * 但报的是"缺 superseded"这类间接信息；本断言直接点名哪一行重复，省一次回查。
 */
const noDupEnums = (sets) => {
  for (const [name, arr] of Object.entries(sets)) {
    if (arr === undefined) fail(`values.js 未导出 ${name}`, 'contract')
    if (!Array.isArray(arr)) fail(`${name} 必须是数组，实得 ${fmt(arr)}`)
    const seen = new Set()
    const dups = []
    for (const x of arr) {
      if (seen.has(x)) dups.push(x)
      seen.add(x)
    }
    if (dups.length) fail(`${name} 含重复值：[${[...new Set(dups)].join(',')}]（重复会让集合变小、掩盖缺失）`)
  }
  return true
}

let pass = 0
let failCount = 0
const failures = []
const tally = new Map()

function check(sec, id, title, fn) {
  try {
    const r = fn()
    if (r === false) throw new Failed('断言返回 false')
    pass++
    bump(sec, true)
  } catch (e) {
    failCount++
    bump(sec, false)
    const kind = e instanceof Failed ? e.kind || 'impl' : 'impl'
    failures.push({ sec, id, title, kind, msg: e instanceof Failed ? e.message : `${e.name}: ${e.message}` })
  }
}
function bump(sec, okFlag) {
  const t = tally.get(sec) || { p: 0, f: 0 }
  if (okFlag) t.p++
  else t.f++
  tally.set(sec, t)
}

// ════════════════════════════════════════════════════════════ 1. 文档解析（期望值来源）
const DOC = fs.readFileSync(DOC_PATH, 'utf8')

/** 取 start 与 end 之间的文档切片；end 缺省 = 到文末 */
function secText(start, end) {
  const i = DOC.indexOf(start)
  if (i < 0) return null
  const j = end ? DOC.indexOf(end, i + start.length) : -1
  return j < 0 ? DOC.slice(i) : DOC.slice(i, j)
}

/** 解析 markdown 表格块 → 二维单元格数组（去掉 ** 与 `） */
function mdRows(block) {
  const rows = []
  for (const line of block.split(/\r?\n/)) {
    const t = line.trim()
    if (!t.startsWith('|') || !t.endsWith('|')) continue
    const cells = t.slice(1, -1).split('|').map((c) => c.replace(/\*\*/g, '').replace(/`/g, '').trim())
    if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue
    rows.push(cells)
  }
  return rows
}
const num = (s) => {
  const m = /(-?\d+(?:\.\d+)?)/.exec(String(s ?? ''))
  return m ? Number(m[1]) : null
}

const PARSE = {}

/** §5.6.1 通道 → 权重（L/V/G/T/A/P 六路） */
PARSE.channels = () => {
  const b = secText('| 通道 | 实现 | 权重 |', '**融合算法')
  if (!b) return null
  const out = {}
  for (const r of mdRows(b)) {
    const m = /^([LVGTAP])$/.exec(r[0] || '')
    const letter = m ? m[1] : /^([LVGTAP])\s/.exec(r[0] || '')?.[1]
    if (!letter) continue
    out[letter] = { impl: r[1], weight: num(r[2]), weightCell: r[2] }
  }
  return Object.keys(out).length === 6 ? out : null
}

/** §5.6.2 ⑤ 复合分权重（0.45/0.20/0.15/0.10/0.10） */
PARSE.compositeWeights = () => {
  const b = secText('⑤ 复合分', '⑥ 抑制')
  if (!b) return null
  const out = {}
  for (const m of b.matchAll(/([\d.]+)\s*·\s*([A-Za-z_]+)/g)) out[m[2]] = Number(m[1])
  const need = ['rel_norm', 'retention_factor', 'I', 'mood_congruence', 'time_fit']
  return need.every((k) => typeof out[k] === 'number') ? out : null
}

/** §5.6.2 ③ W_max 的分母到底是 (k+1) */
PARSE.wmaxFormula = () => {
  const b = secText('W_max(enabled) =', '④ 候选准入')
  if (!b) return null
  return /Σ_?\{?c[^}]*\}?\s*w_c\s*\/\s*\(\s*k\s*\+\s*1\s*\)/.test(b) ? { denominatorOffset: 1 } : null
}

/** §5.6.2 ①②③ k 值（"k = 60（常数，不可调）"） */
PARSE.rrfK = () => {
  const m = /score_c\(m\)\s*=\s*1\s*\/\s*\(\s*k\s*\+\s*rank_c\(m\)\s*\)\s*k\s*=\s*(\d+)/.exec(DOC)
  if (m) return Number(m[1])
  const m2 = /`rrfK=(\d+)`/.exec(DOC)
  return m2 ? Number(m2[1]) : null
}

/** §11 memory.retrieval 一行（topK/minRel/absFloor/finalMin/mmrλ/graphHops/rrfK） */
PARSE.retrieval = () => {
  const b = secText('| `memory.retrieval` |', '| `memory.scoring.weights` |')
  if (!b) return null
  const g = (re) => { const m = re.exec(b); return m ? Number(m[1]) : null }
  const out = {
    topK: g(/topK=(\d+)/),
    minRel: g(/minRel=([\d.]+)/),
    absFloor: g(/absFloor=([\d.]+)/),
    finalMin: g(/finalMin=([\d.]+)/),
    mmrLambda: g(/mmrλ=([\d.]+)/),
    graphHops: g(/graphHops=(\d+)/),
    rrfK: g(/rrfK=(\d+)/),
  }
  return Object.values(out).every((v) => typeof v === 'number') ? out : null
}

/** §11 memory.scoring.weights / channelWeights */
PARSE.scoringWeights = () => {
  const b = secText('| `memory.scoring.weights` |', '| `memory.gate` |')
  if (!b) return null
  const obj = /`\{([^}]*)\}`/.exec(b.replace(/\n/g, ' '))
  if (!obj) return null
  const out = {}
  for (const part of obj[1].split(',')) {
    const [k, v] = part.split(':').map((s) => s.trim())
    if (k && v !== undefined && v !== '' && !Number.isNaN(Number(v))) out[k] = Number(v)
  }
  return Object.keys(out).length ? out : null
}
PARSE.channelWeights = () => {
  const b = secText('| `memory.scoring.channelWeights` |', '| `memory.gate` |')
  if (!b) return null
  const obj = /`\{([^}]*)\}`/.exec(b)
  if (!obj) return null
  const out = {}
  for (const part of obj[1].split(',')) {
    const [k, v] = part.split(':').map((s) => s.trim())
    if (k && v && !Number.isNaN(Number(v))) out[k] = Number(v)
  }
  return Object.keys(out).length ? out : null
}

/** §5.7 生命周期天数与恢复上限 */
PARSE.lifecycle = () => {
  const b = secText('**核心原则**：`memory_strength`', '**归档的物理分层')
  if (!b) return null
  const dormant = /active → dormant[^\n]*?≥\s*(\d+)\s*天/.exec(b)
  const archive = /dormant → archived[^\n]*?≥\s*(\d+)\s*天/.exec(b)
  const restore = /每次\s*≤\s*(\d+)\s*条/.exec(b)
  if (!dormant || !archive || !restore) return null
  return { dormantAfterDays: Number(dormant[1]), archiveAfterDays: Number(archive[1]), restoreMaxItems: Number(restore[1]) }
}

/** §5.6.3 三档精度体积与触发条件 */
PARSE.precision = () => {
  const b = secText('#### 5.6.3 三档精度', '**降档顺序**')
  if (!b) return null
  const out = {}
  for (const r of mdRows(b)) {
    if (r[0] === 'gist') {
      const m = /(\d+)\s*[–\-~]\s*(\d+)\s*字/.exec(r[3] || '')
      if (m) { out.gistMinChars = Number(m[1]); out.gistMaxChars = Number(m[2]) }
    } else if (r[0] === 'detail') {
      out.detailMaxChars = num(/≤\s*(\d+)\s*字/.exec(r[3] || '')?.[1])
      out.detailPerTurn = num(/(\d+)\s*张\s*\/\s*轮/.exec(r[3] || '')?.[1])
      out.detailMaxDays = num(/≤\s*(\d+)\s*天/.exec(r[2] || '')?.[1])
      out.detailArousalMin = num(/arousal\s*≥\s*([\d.]+)/.exec(r[2] || '')?.[1])
    } else if (r[0] === 'quote') {
      out.quoteMaxChars = num(/≤\s*(\d+)\s*字/.exec(r[3] || '')?.[1])
    }
  }
  const need = ['gistMinChars', 'gistMaxChars', 'detailMaxChars', 'detailPerTurn', 'quoteMaxChars']
  return need.every((k) => typeof out[k] === 'number') ? out : null
}

/** §5.6.3 降档顺序 quote → detail → gist → 不注入 */
PARSE.degradeOrder = () => {
  const m = /降档顺序[^\n]*?(quote)\s*→\s*(detail)\s*→\s*(gist)\s*→\s*不注入/.exec(DOC)
  return m ? [m[1], m[2], m[3]] : null
}

/** §5.6.2 三档召回的强度边界（≥0.15 / 0.10–0.15 / <0.10） */
PARSE.tiers = () => {
  const b = secText('| memory_strength | 状态 | 自动召回 | 通道 | 注入标记 |', '**模糊通道约束**')
  if (!b) return null
  const rows = mdRows(b)
  const hi = rows.find((r) => /^≥\s*[\d.]+$/.test(r[0]))
  const mid = rows.find((r) => /^[\d.]+\s*–\s*[\d.]+$/.test(r[0]))
  const lo = rows.find((r) => /^<\s*[\d.]+$/.test(r[0]))
  if (!hi || !mid || !lo) return null
  return {
    normalMin: Number(/([\d.]+)/.exec(hi[0])[1]),
    lowRange: mid[0].split('–').map((s) => Number(s.trim())),
    fuzzyBelow: Number(/<\s*([\d.]+)/.exec(lo[0])[1]),
  }
}

/** §5.6.2 模糊通道约束：每轮最多 1 条 / 文本上限 160 字符 */
PARSE.fuzzy = () => {
  const b = secText('**模糊通道约束**', '```\n[模糊记忆]')
  if (!b) return null
  const rows = mdRows(b)
  const items = rows.find((r) => r[0].includes('每轮最多注入'))
  const chars = rows.find((r) => r[0].includes('文本上限'))
  if (!items || !chars) return null
  return { maxItems: num(items[1]), maxChars: num(chars[1]) }
}

/** §5.6.2 模糊块格式样例（[模糊记忆] / 模糊：/ memory_id / memory_strength / confidence: low） */
PARSE.fuzzyBlock = () => {
  const b = secText('```\n[模糊记忆]', '```\n\n[规范]`模型必须遵守该标记') || secText('[模糊记忆]', '`[规范]` 模型必须遵守该标记')
  if (!b) return null
  const gistCap = /模糊：<gist，≤(\d+) 字>/.exec(b)
  return {
    header: '[模糊记忆]',
    gistPrefix: '模糊：',
    gistMaxChars: gistCap ? Number(gistCap[1]) : null,
    keys: ['memory_id', 'memory_strength', 'confidence'].filter((k) => b.includes(k)),
  }
}

/** §4.4 actor 四值 / access_source 六值 / 更新 last_user_accessed_at 的合取名单 */
PARSE.access = () => {
  const b = secText('| `actor` | 含义 |', '不得因为')
  if (!b) return null
  const rows = mdRows(b)
  const actors = []
  const sources = []
  let mode = null
  for (const r of rows) {
    if (r[0] === 'actor') { mode = 'a'; continue }
    if (r[0] === 'access_source') { mode = 's'; continue }
    if (!/^[a-z_]+$/.test(r[0] || '')) continue
    ;(mode === 'a' ? actors : sources).push(r[0])
  }
  const conj = /\{([a-z_,\s]+)\}`?\s*才更新/.exec(b)
  const allowed = conj ? conj[1].split(',').map((s) => s.trim()).filter(Boolean) : null
  if (!actors.length || !sources.length || !allowed) return null
  return { actors, sources, userAccessSources: allowed }
}

/** §4.5 status 六值 */
PARSE.statusValues = () => {
  const b = secText('| `status`（生命周期） |', '`retracted` **只属于**')
  if (!b) return null
  const r = mdRows(b)[0]
  if (!r) return null
  const vals = r[1].split('/').map((s) => s.trim()).filter(Boolean)
  return vals.length ? vals : null
}

/** §5.8.5 memory_events 列定义 */
PARSE.memoryEvents = () => {
  const m = /memory_events\(([^)]+)\)/.exec(DOC)
  if (!m) return null
  return m[1].split(',').map((s) => s.trim()).filter(Boolean)
}

/** §5.8.6 两个独立参数 */
PARSE.replayParams = () => {
  const b = secText('| `replay_lifecycle_events` |', '实验 B 的执行逻辑固定为')
  if (!b) return null
  const rows = mdRows(b)
  const out = {}
  for (const r of rows) {
    const key = r[0].replace(/\s/g, '')
    if (key === 'replay_lifecycle_events') out.replay_lifecycle_events = /true/.test(r[2]) ? true : false
    if (key === 'simulate_lifecycle_transitions') out.simulate_lifecycle_transitions = /true/.test(r[2]) ? true : false
  }
  return Object.keys(out).length === 2 ? out : null
}

// ════════════════════════════════════════════════════════════ 2. 被测模块发现
const CORE_FILES = fs.readdirSync(CORE).filter((f) => f.endsWith('.js')).sort()
const SYMBOLS = new Map() // name -> [{ file, value }]
const IMPORT_ERRORS = []
for (const f of CORE_FILES) {
  try {
    const mod = await import(pathToFileURL(path.join(CORE, f)).href)
    for (const [k, v] of Object.entries(mod)) {
      const arr = SYMBOLS.get(k) || []
      arr.push({ file: f, value: v })
      SYMBOLS.set(k, arr)
    }
  } catch (e) {
    IMPORT_ERRORS.push(`${f}: ${e.message}`)
  }
}

function resolveFn(aliases) {
  for (const a of aliases) {
    const hits = SYMBOLS.get(a)
    if (hits) for (const h of hits) if (typeof h.value === 'function') return h.value
  }
  // 命名空间导出（export const retrieval = { fuse, admit }）也接受
  for (const hits of SYMBOLS.values()) {
    for (const h of hits) {
      const v = h.value
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype) {
        for (const a of aliases) if (typeof v[a] === 'function') return v[a]
      }
    }
  }
  return null
}
function resolveVal(aliases) {
  for (const a of aliases) {
    const hits = SYMBOLS.get(a)
    if (hits) for (const h of hits) if (h.value !== undefined) return h.value
  }
  return undefined
}
function needFn(aliases, docRef) {
  const fn = resolveFn(aliases)
  if (!fn) fail(`缺契约导出（任一即可：${aliases.join(' / ')}），${docRef} 的判据无法执行`, 'contract')
  return fn
}


/** 多签名调用；第一个"不抛且返回值可接受"的算成功 */
function tryCall(fn, variants, accept = (r) => r !== undefined) {
  let last = null
  for (const v of variants) {
    try {
      const r = fn(...v)
      if (accept(r)) return r
    } catch (e) { last = e }
  }
  fail(`签名不匹配（试了 ${variants.length} 种调用方式）${last ? '：' + last.message : ''}`, 'contract')
}
const callVoid = (fn, variants) => tryCall(fn, variants, () => true)

const V = await (async () => {
  const m = await import(pathToFileURL(path.join(CORE, 'values.js')).href).catch(() => ({}))
  const c = await import(pathToFileURL(path.join(CORE, 'constants.js')).href).catch(() => ({}))
  const p = await import(pathToFileURL(path.join(CORE, 'params.js')).href).catch(() => ({}))
  return { values: m, constants: c, params: p }
})()

function getParam(key) {
  const fn = V.params.getParam
  if (typeof fn !== 'function') fail('params.js 未导出 getParam（批 1 契约）', 'contract')
  try { return fn(key) } catch (e) { fail(`getParam(${key}) 抛错：${e.message}`, 'contract') }
}

// ════════════════════════════════════════════════════════════ 3. 数据：合成探针 + 真实行
const SCHEMA_SQL = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
function newDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA_SQL)
  return db
}
function insertMemory(db, r = {}) {
  const row = {
    id: r.id, type: r.type || 'episodic', gist: r.gist ?? '合成探针', detail: r.detail ?? null,
    quote: r.quote ?? null, importance: r.importance ?? 0.5,
    sStrength: r.sStrength ?? 1, memoryStrength: r.memoryStrength ?? 1,
    status: r.status || 'active', createdAt: r.createdAt,
    lastUserAccessedAt: r.lastUserAccessedAt ?? null,
    lastRecalledAt: r.lastRecalledAt ?? null,
    lastReinforcedAt: r.lastReinforcedAt ?? null,
    lastAccessAt: r.lastAccessAt ?? null,
    dormantSince: r.dormantSince ?? null,
    factKey: r.factKey ?? null, pinned: r.pinned ?? 0,
    valence: r.valence ?? 0.5, arousal: r.arousal ?? 0.3,
  }
  db.prepare(`INSERT INTO memories
      (id, memory_type, gist, detail, quote, importance, s_strength, memory_strength, status,
       created_at, last_user_accessed_at, last_recalled_at, last_reinforced_at, last_access_at,
       dormant_since, fact_key, pinned, valence, arousal)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(row.id, row.type, row.gist, row.detail, row.quote, row.importance, row.sStrength,
      row.memoryStrength, row.status, row.createdAt, row.lastUserAccessedAt, row.lastRecalledAt,
      row.lastReinforcedAt, row.lastAccessAt, row.dormantSince, row.factKey, row.pinned,
      row.valence, row.arousal)
  return row
}

/**
 * 真实行：逐字采样自 C:\Users\myxla\.dsh\mind\{persona,tomoyo}\mind.db（2026-11-09 采样）。
 * 只用真实列值，不加工；用途是"别只对合成探针成立"。
 */
const REAL_ROWS = [
  { id: 'mem_01a1b9508c757ee282a6', type: 'semantic', status: 'active', memory_strength: 1, importance: 0.5, created_at: '2026-11-08T04:00:26.229Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_01a1b950cc7f76e4b24a', type: 'semantic', status: 'active', memory_strength: 1, importance: 0.5, created_at: '2026-11-08T04:00:42.623Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_01a1bacc3b3c7ce8b6e2', type: 'semantic', status: 'active', memory_strength: 1, importance: 0.5, created_at: '2026-11-08T10:55:09.116Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_01a1beb278cf7c889389', type: 'semantic', status: 'active', memory_strength: 1, importance: 0.5, created_at: '2026-11-09T05:05:29.807Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9t44943d57', type: 'affective', status: 'active', memory_strength: 1, importance: 1, created_at: '2026-11-06T08:52:13.793Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9tbe80f96c', type: 'semantic', status: 'active', memory_strength: 1, importance: 0.95, created_at: '2026-11-06T08:52:13.793Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9tebbff39a', type: 'social', status: 'active', memory_strength: 1, importance: 0.98, created_at: '2026-11-06T08:52:13.793Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9uefe4aa17', type: 'social', status: 'active', memory_strength: 1, importance: 0.98, created_at: '2026-11-06T08:52:13.794Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9u3c01942c', type: 'affective', status: 'active', memory_strength: 1, importance: 0.85, created_at: '2026-11-06T08:52:13.794Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
  { id: 'mem_mw4qkg9u36b4fb92', type: 'affective', status: 'active', memory_strength: 1, importance: 0.85, created_at: '2026-11-06T08:52:13.794Z', last_user_accessed_at: null, last_recalled_at: null, last_reinforced_at: null, dormant_since: null, pinned: 0 },
]

/** 运行时若能读到活库，再补真实行（读不到就用上面的采样，不影响判据） */
function loadLiveRows() {
  const cands = ['C:/Users/myxla/.dsh/mind/persona/mind.db', 'C:/Users/myxla/.dsh/mind/tomoyo/mind.db']
  const out = []
  for (const f of cands) {
    try {
      if (!fs.existsSync(f)) continue
      const db = new DatabaseSync(f, { readOnly: true })
      const rows = db.prepare('SELECT id, type, status, memory_strength, importance, created_at, last_user_accessed_at, last_recalled_at, last_reinforced_at FROM memories LIMIT 40').all()
      db.close()
      for (const r of rows) {
        out.push({
          ...r, type: r.type, status: r.status, memory_strength: r.memory_strength,
          importance: r.importance, created_at: r.created_at, dormant_since: null, pinned: 0,
        })
      }
      if (out.length) break
    } catch { /* 读不到就跳过 */ }
  }
  return out
}
const LIVE_ROWS = loadLiveRows()

function rowToImplShape(r) {
  return {
    id: r.id, status: r.status, type: r.type ?? r.memory_type ?? 'semantic',
    createdAt: r.created_at, created_at: r.created_at,
    lastUserAccessedAt: r.last_user_accessed_at, last_user_accessed_at: r.last_user_accessed_at,
    lastRecalledAt: r.last_recalled_at, last_recalled_at: r.last_recalled_at,
    lastReinforcedAt: r.last_reinforced_at, last_reinforced_at: r.last_reinforced_at,
    lastAccessAt: null, last_access_at: null,
    dormantSince: r.dormant_since ?? null, dormant_since: r.dormant_since ?? null,
    memoryStrength: r.memory_strength ?? 1, memory_strength: r.memory_strength ?? 1,
    importance: r.importance ?? 0.5,
    pinned: r.pinned ?? 0,
  }
}

// ════════════════════════════════════════════════════════════ 4. 解析结果（文档为准）
/**
 * 文档解析失败**不中断脚本**：记一条 doc 类失败，返回 null，
 * 依赖它的断言随后各自判红（根因已在明细里点名）。
 */
function docVal(label, fn, docRef) {
  try {
    const v = fn()
    if (v === null || v === undefined) throw new Failed(`无法从文档解析「${label}」（${docRef}）—— 文档被改动或结构变化`, 'doc')
    return v
  } catch (e) {
    failCount++
    bump('S0 §0 文档解析', false)
    failures.push({ sec: 'S0 §0 文档解析', id: `DOC-${label}`, title: `文档解析：${label}`, kind: 'doc', msg: e.message })
    return null
  }
}

const DOC_CH = docVal('§5.6.1 通道权重表', PARSE.channels, '§5.6.1')
const DOC_CW = docVal('§5.6.2 ⑤ 复合分权重', PARSE.compositeWeights, '§5.6.2')
const DOC_RET = docVal('§11 memory.retrieval', PARSE.retrieval, '§11')
const DOC_SW = docVal('§11 memory.scoring.weights', PARSE.scoringWeights, '§11')
const DOC_CHW = docVal('§11 memory.scoring.channelWeights', PARSE.channelWeights, '§11')
const DOC_LC = docVal('§5.7 生命周期天数', PARSE.lifecycle, '§5.7')
const DOC_PREC = docVal('§5.6.3 三档精度', PARSE.precision, '§5.6.3')
const DOC_DEG = docVal('§5.6.3 降档顺序', PARSE.degradeOrder, '§5.6.3')
const DOC_TIER = docVal('§5.6.2 三档召回强度边界', PARSE.tiers, '§5.6.2')
const DOC_FZ = docVal('§5.6.2 模糊通道约束', PARSE.fuzzy, '§5.6.2')
const DOC_FZB = docVal('§5.6.2 模糊块格式', PARSE.fuzzyBlock, '§5.6.2')
const DOC_ACCESS = docVal('§4.4 actor/access_source', PARSE.access, '§4.4')
const DOC_STATUS = docVal('§4.5 status 六值', PARSE.statusValues, '§4.5')
const DOC_EVCOLS = docVal('§5.8.5 memory_events 列', PARSE.memoryEvents, '§5.8.5')
const DOC_RP = docVal('§5.8.6 两个独立参数', PARSE.replayParams, '§5.8.6')
const DOC_K = docVal('§5.6.2 k=60', PARSE.rrfK, '§5.6.2')
const DOC_WMAX = docVal('§5.6.2 W_max=(k+1) 分母', PARSE.wmaxFormula, '§5.6.2')
const DOC_PARSED_OK = 17 - failures.filter((f) => f.sec === 'S0 §0 文档解析').length

// 由文档派生的纯参考实现（期望值 = 文档公式，不是被测代码）
const REF = {
  wMax(enabled, weights, k) {
    return enabled.reduce((s, c) => s + (weights[c] ?? 0) / (k + 1), 0)
  },
  relRaw(ranks, enabled, weights, k) {
    return enabled.reduce((s, c) => {
      const r = ranks[c]
      return s + (Number.isFinite(r) ? (weights[c] ?? 0) / (k + r) : 0)
    }, 0)
  },
  relNorm(ranks, enabled, weights, k) {
    const wm = REF.wMax(enabled, weights, k)
    return wm === 0 ? 0 : REF.relRaw(ranks, enabled, weights, k) / wm
  },
  admission(relNorm, top1, minRel, absFloor) {
    return relNorm >= Math.max(minRel * top1, absFloor)
  },
}

const NOW = Date.parse('2026-06-01T00:00:00.000Z') // 固定"现在"，避免墙钟抖动
const iso = (ms) => new Date(ms).toISOString()

// ════════════════════════════════════════════════════════════ 5. S1 §5.6.1 六路通道与权重
const S1 = 'S1 §5.6.1 通道'

check(S1, 'S1-01', '六路通道名恰为 L/V/G/T/A/P（双向）', () => {
  setEq(Object.keys(DOC_CHW || {}), Object.keys(DOC_CH || {}), '§5.6.1 与 §11 通道集合')
})

check(S1, 'S1-02', 'values.js 的 CHANNEL_WEIGHTS 与 §5.6.1 表逐值一致', () => {
  const v = V.values.CHANNEL_WEIGHTS
  ok(v && typeof v === 'object', 'values.js 未导出 CHANNEL_WEIGHTS', 'contract')
  setEq(Object.keys(v), Object.keys(DOC_CH), 'CHANNEL_WEIGHTS 键集')
  for (const [c, x] of Object.entries(DOC_CH)) close(v[c], x.weight, `通道 ${c} 权重（§5.6.1 表=${x.weight}）`)
})

check(S1, 'S1-03', '参数里的 channelWeights 与文档一致（运行期权威）', () => {
  const p = getParam('memory.scoring.channelWeights')
  setEq(Object.keys(p), Object.keys(DOC_CH), 'memory.scoring.channelWeights 键集')
  for (const [c, v] of Object.entries(DOC_CH)) close(p[c], v.weight, `参数通道 ${c}`)
})

check(S1, 'S1-04', '通道权重不做二次归一（Σ=5.1，不是 1）', () => {
  const sum = Object.values(DOC_CH).reduce((s, x) => s + x.weight, 0)
  close(sum, 5.1, '§5.6.1 权重和（1.0+1.0+0.6+0.8+0.5+1.2）')
  const p = getParam('memory.scoring.channelWeights')
  const pSum = Object.values(p).reduce((s, x) => s + x, 0)
  close(pSum, 5.1, '§5.6.2「w_c 直接使用配置值，不做二次归一」')
})

check(S1, 'S1-05', 'T 通道权重 0.8 与重排特征 time_fit(0.10) 是两个不同的量', () => {
  close(DOC_CHW.T, 0.8, '§5.6.1 T 通道权重')
  close(DOC_SW.timeFit, 0.10, '§11 timeFit')
  ok(DOC_CHW.T !== DOC_SW.timeFit, '§5.6.2「time_fit 不得由 T 通道复用」：两者数值不得相同')
})

check(S1, 'S1-06', 'A 通道权重 0.5 与 moodFit(0.10) 是两个不同的量', () => {
  close(DOC_CHW.A, 0.5, '§5.6.1 A 通道权重')
  close(DOC_SW.moodFit, 0.10, '§11 moodFit')
  ok(DOC_CHW.A !== DOC_SW.moodFit, '§5.6.2「mood_congruence 不得由 A 通道复用」')
})

check(S1, 'S1-07', 'k=60 且同处用于分子与 W_max 分母', () => {
  eq(DOC_K, 60, '§5.6.2 ①②③ k')
  eq(getParam('memory.retrieval').rrfK, 60, '§11 rrfK')
  eq(DOC_WMAX.denominatorOffset, 1, '§5.6.2 ③ 分母为 (k+1)')
})

check(S1, 'S1-08', 'W_max(全启用) = Σw/61 = 5.1/61', () => {
  const fn = needFn(['wMax', 'computeWMax', 'maxWeightSum', 'theoreticalMax', 'wMaxOf'], '§5.6.2 ③')
  const en = Object.keys(DOC_CH)
  const got = tryCall(fn, [[en], [{ enabled: en, weights: DOC_CHW, k: DOC_K }], [en, DOC_CHW, DOC_K]], (r) => typeof r === 'number')
  close(got, REF.wMax(en, DOC_CHW, DOC_K), 'W_max(六路全开)')
})

check(S1, 'S1-09', 'W_max 随 enabled 子集变化（不是常数）', () => {
  const fn = needFn(['wMax', 'computeWMax', 'maxWeightSum', 'theoreticalMax', 'wMaxOf'], '§5.6.2 ③')
  const call = (en) => tryCall(fn, [[en], [{ enabled: en, weights: DOC_CHW, k: DOC_K }], [en, DOC_CHW, DOC_K]], (r) => typeof r === 'number')
  close(call(['L']), 1 / 61, 'W_max({L})')
  close(call(['L', 'V']), 2 / 61, 'W_max({L,V})')
  close(call(['L', 'P']), 2.2 / 61, 'W_max({L,P})（P 权重 1.2）')
})

/** 融合适配器：统一 relRaw/relNorm/wMax 三种键名 */
function fuseOf(ranks, enabled) {
  const fn = needFn(['fuseChannels', 'rrfFuse', 'rrf', 'fuse', 'combineChannels', 'fuseRank', 'fuseCandidates'], '§5.6.2 ①②③')
  const r = tryCall(fn, [
    [{ ranks, enabled, weights: DOC_CHW, k: DOC_K }],
    [ranks, enabled, DOC_CHW, DOC_K],
    [ranks, { enabled, weights: DOC_CHW, k: DOC_K }],
  ], (x) => x && typeof x === 'object' && ['relNorm', 'rel_norm', 'norm'].some((k) => typeof x[k] === 'number'))
  const pick = (keys) => { for (const k of keys) if (typeof r[k] === 'number') return r[k]; return undefined }
  return { relRaw: pick(['relRaw', 'rel_raw', 'raw']), relNorm: pick(['relNorm', 'rel_norm', 'norm']), wMax: pick(['wMax', 'w_max', 'Wmax', 'denom']) }
}

check(S1, 'S1-10', 'rel_raw = Σ_{c∈enabled} w_c/(k+rank_c)', () => {
  const { relRaw } = fuseOf({ L: 1, V: 1 }, ['L', 'V'])
  close(relRaw, 2 / 61, 'rel_raw(L=1,V=1)（§5.6.2 ②）')
})

check(S1, 'S1-11', '单通道 rank1 → rel_norm = 1.0（(0,1] 的上界可达）', () => {
  const { relNorm } = fuseOf({ L: 1 }, ['L'])
  close(relNorm, 1, 'rel_norm({L:1})')
})

check(S1, 'S1-12', 'rel_norm 用固定分母：单通道 rank3 = 61/63，而不是 1', () => {
  const { relNorm } = fuseOf({ L: 3 }, ['L'])
  close(relNorm, 61 / 63, '§5.6.2 ③「固定分母，不用候选集最大值」——min–max 拉伸会得到 1')
})

check(S1, 'S1-13', 'rel_norm 跨通道可比：(L:2,V:1) = 123/124', () => {
  const { relNorm } = fuseOf({ L: 2, V: 1 }, ['L', 'V'])
  close(relNorm, 123 / 124, 'rel_norm(L:2,V:1)')
})

check(S1, 'S1-14', 'rel_norm ∈ (0,1]：全部 rank1 时恰为 1', () => {
  const en = ['L', 'V', 'G', 'T', 'A', 'P']
  const { relNorm } = fuseOf(Object.fromEntries(en.map((c) => [c, 1])), en)
  close(relNorm, 1, '六路均第 1 名（= 理论满分）')
})

check(S1, 'S1-15', 'V 无 embedding 时按"未启用"剔除，不按 0 分参与（分母也要变）', () => {
  // V 已启用但没返回该候选 → 若仍占 W_max 分母（1/61+1/61），rel_norm 只有 0.5，等于被稀释。
  const { wMax, relNorm } = fuseOf({ L: 1 }, ['L', 'V'])
  if (wMax !== undefined) close(wMax, 1 / 61, '§5.6.2「V 退化后从②求和里剔除」→ W_max 只算 L')
  close(relNorm, 1, '§5.6.2「不是按 0 分参与，否则会稀释其他通道」')
})

check(S1, 'S1-16', 'G 通道默认关闭（graphHops=0）', () => {
  eq(getParam('memory.retrieval').graphHops, 0, '§11 graphHops=0')
  ok(/hops\s*=\s*0|默认.{0,4}关闭/.test(DOC_CH.G.weightCell || ''), '§5.6.1 G 行注明 hops=0 默认关闭')
})

// ════════════════════════════════════════════════════════════ 6. S2 §5.6.2 候选准入
const S2 = 'S2 §5.6.2 准入'

function hasValidHitOf(payload) {
  const fn = needFn(['hasValidHit', 'validChannelHit', 'hasValidChannelHit', 'validHits'], '§5.6.2 R23')
  const hits = payload.hits
  const enabled = payload.enabled
  const candidate = {
    id: payload.id || 'm1', status: payload.status || 'active', hits, channelHits: hits,
    relNorm: payload.relNorm, final: payload.final,
  }
  const r = tryCall(fn, [
    [hits, enabled],
    [{ hits, enabled, candidate, relNorm: payload.relNorm, final: payload.final }],
    [candidate],
    [candidate, enabled],
  ], (x) => typeof x === 'boolean' || (x && typeof x === 'object' && typeof (x.hasValidHit ?? x.valid) === 'boolean'))
  return typeof r === 'boolean' ? r : (r.hasValidHit ?? r.valid)
}

const HIT = (score = 0.4, rank = 1) => ({ score, rank, valid: true })

check(S2, 'S2-01', 'hasValidHit 只统计 enabled 通道（G 关闭时命中不算）', () => {
  eq(hasValidHitOf({ hits: { G: HIT() }, enabled: ['L', 'V'] }), false, 'R23-1 只有已启用通道算数')
  eq(hasValidHitOf({ hits: { G: HIT() }, enabled: ['L', 'G'] }), true, 'G 启用后同一命中应算数')
})

check(S2, 'S2-02', 'hasValidHit 要求通道**实际返回**（库里存在不算命中）', () => {
  eq(hasValidHitOf({ hits: {}, enabled: ['L', 'V', 'T'] }), false, 'R23-2')
})

check(S2, 'S2-03', 'hasValidHit 要求该通道返回结果基础有效（分数必须有限数值）', () => {
  eq(hasValidHitOf({ hits: { L: HIT(0.5) }, enabled: ['L'] }), true, '有限分数 → 有效')
  eq(hasValidHitOf({ hits: { L: { score: Number.NaN, rank: 1, valid: true } }, enabled: ['L'] }), false, 'R23-3 NaN 分数无效')
  eq(hasValidHitOf({ hits: { L: { score: Number.POSITIVE_INFINITY, rank: 1, valid: true } }, enabled: ['L'] }), false, 'R23-3 ∞ 分数无效')
  eq(hasValidHitOf({ hits: { L: { score: null, rank: 1 } }, enabled: ['L'] }), false, 'R23-3 缺分数无效')
})

check(S2, 'S2-04', 'hasValidHit 不判 rel_norm（4 号规则）', () => {
  eq(hasValidHitOf({ hits: { V: HIT(0.01) }, enabled: ['V'], relNorm: 0.001 }), true, 'R23-4 不得用 rel_norm 否掉命中')
})

check(S2, 'S2-05', 'hasValidHit 不判 final/finalMin（5 号规则）', () => {
  eq(hasValidHitOf({ hits: { L: HIT() }, enabled: ['L'], final: 0 }), true, 'R23-5')
})

check(S2, 'S2-06', 'hasValidHit 不替代 G1（6 号规则：不判 owner/scope/status）', () => {
  eq(hasValidHitOf({ hits: { L: HIT() }, enabled: ['L'], status: 'archived', id: 'm-other-owner' }), true, 'R23-6 命中≠有权访问')
})

// §12.7 的 10 条验收测试（表里逐条）
const ADMIT_CASES = [
  { n: 1, rel: 0.04, top1: 0.04, want: false, note: '全场都差，不能凭"排第一"过 absFloor（§12.7#1）' },
  { n: 2, rel: 0.04, top1: 0.50, want: false, note: 'rel_norm=0.04 低于绝对门槛（§12.7#2）' },
  { n: 3, rel: 0.04, top1: 0.10, want: false, note: '过相对门槛(0.03)但低于 absFloor(0.05)（§12.7#3）' },
  { n: 4, rel: 0.06, top1: 0.10, want: true, note: '同时满足 ≥0.30·top1 与 ≥0.05（§12.7#4）' },
  { n: 6, rel: 0.08, top1: 0.08, want: true, note: '单路 L、rel_norm=0.08 → 过绝对门槛（§12.7#6）' },
  { n: 7, rel: 0.03, top1: 0.03, want: false, note: '单路 V、rel_norm=0.03 → 不通过（§12.7#7）' },
  { n: 8, rel: 0.04, top1: 0.04, want: false, note: '六路全中但 rel_norm=0.04 → 不通过（§12.7#8）' },
  { n: 9, rel: 0.20, top1: 0.20, want: true, note: '单路命中、rel_norm=0.20 → 通过（§12.7#9）' },
  { n: 10, rel: 0.03, top1: 0.03, want: false, note: 'V 有效返回但分数不足 → 命中但不准入（§12.7#10）' },
]

function admitOf({ relNorm, top1, hit = true, relRaw = undefined, channels = undefined }) {
  const fn = needFn(['admit', 'admitted', 'admission', 'isAdmitted', 'passesAdmission', 'admitCandidate', 'meetsAdmission'], '§5.6.2 ④')
  const args = {
    hasValidHit: hit, relNorm, top1RelNorm: top1, minRel: DOC_RET.minRel, absFloor: DOC_RET.absFloor,
    rel_raw: relRaw, relRaw, channelCount: channels, enabledChannels: channels ? Array.from({ length: channels }, (_, i) => ['L', 'V', 'G', 'T', 'A', 'P'][i]) : undefined,
    final: 1,
  }
  const r = tryCall(fn, [
    [args],
    [hit, relNorm, top1, DOC_RET.minRel, DOC_RET.absFloor],
    [{ ...args, rel_norm: relNorm, top1_rel_norm: top1 }],
  ], (x) => typeof x === 'boolean' || (x && typeof x === 'object' && typeof (x.admitted ?? x.ok) === 'boolean'))
  return typeof r === 'boolean' ? r : (r.admitted ?? r.ok)
}

for (const c of ADMIT_CASES) {
  check(S2, `S2-ADM-${c.n}`, c.note, () => {
    const got = admitOf({ relNorm: c.rel, top1: c.top1 })
    eq(got, c.want, `admitted(rel=${c.rel}, top1=${c.top1})`)
    eq(REF.admission(c.rel, c.top1, DOC_RET.minRel, DOC_RET.absFloor), c.want, '（参考实现自检：文档公式）')
  })
}

check(S2, 'S2-20', '门槛含等号：rel_norm 恰等于 max(0.30·top1, absFloor) 时通过', () => {
  const top1 = 0.10 // → 门槛恰为 absFloor = 0.05
  eq(admitOf({ relNorm: 0.05, top1 }), true, '§5.6.2 ④ 的 ≥')
})

check(S2, 'S2-21', '相对门槛比的是 top1_rel_norm，不是候选自己（否则 0.055 会被放行）', () => {
  // top1=0.2 → max(0.06,0.05)=0.06；0.055 < 0.06 必须不通过。
  // 若误用"候选自身"（0.30·0.055=0.0165）则门槛降到 0.05 → 错放。
  eq(admitOf({ relNorm: 0.055, top1: 0.2 }), false, '§5.6.2 不得拿候选自身分数与自己比')
})

check(S2, 'S2-22', 'absFloor 作用于 rel_norm，不作用于 rel_raw', () => {
  // 单路 L、rel_norm=0.08 ⇒ rel_raw = 0.08/61 = 0.0013（远低于 0.05）。
  // 若实现拿 rel_raw 比 absFloor → 判不通过。
  const raw = 0.08 / 61
  eq(admitOf({ relNorm: 0.08, top1: 0.08, relRaw: raw }), true, '§11「absFloor 作用于 rel_norm，不作用于 rel_raw」')
})

check(S2, 'S2-23', '准入结果只依赖 rel_norm，不随通道数漂移（§12.7#5）', () => {
  const a = admitOf({ relNorm: 0.06, top1: 0.10, channels: 1 })
  const b = admitOf({ relNorm: 0.06, top1: 0.10, channels: 6 })
  eq(a, true, '单路命中 0.06 通过')
  eq(b, true, '六路命中 0.06 结论必须相同')
})

check(S2, 'S2-24', '准入结果不随 rel_raw 的量级漂移（只认归一后的 rel_norm）', () => {
  const small = admitOf({ relNorm: 0.06, top1: 0.10, relRaw: 0.0001 })
  const large = admitOf({ relNorm: 0.06, top1: 0.10, relRaw: 0.9999 })
  eq(small, large, '同一 rel_norm、不同 rel_raw → 同一结论')
})

check(S2, 'S2-25', 'hasValidHit=false 时即使分数极高也不准入（两道独立判断）', () => {
  eq(admitOf({ relNorm: 0.95, top1: 0.95, hit: false }), false, '§5.6.2 admitted = hasValidHit ∧ rel_norm ≥ T')
})

check(S2, 'S2-26', '§11 memory.retrieval 键集与文档逐项相等（多一个/少一个都红）', () => {
  const p = getParam('memory.retrieval')
  setEq(Object.keys(p), ['topK', 'minRel', 'absFloor', 'finalMin', 'mmrLambda', 'graphHops', 'rrfK'], '§11 memory.retrieval')
  close(p.minRel, DOC_RET.minRel, 'minRel')
  close(p.absFloor, DOC_RET.absFloor, 'absFloor')
  close(p.finalMin, DOC_RET.finalMin, 'finalMin')
  eq(p.topK, DOC_RET.topK, 'topK')
  close(p.mmrLambda, DOC_RET.mmrLambda, 'mmrλ')
})

check(S2, 'S2-27', '真实行同样满足准入公式（用真实 rel_norm 探针回放）', () => {
  const cases = REAL_ROWS.slice(0, 4).map((r, i) => ({ rel: 0.05 + i * 0.01, top1: 0.1 }))
  for (const c of cases) {
    eq(admitOf({ relNorm: c.rel, top1: c.top1 }), REF.admission(c.rel, c.top1, DOC_RET.minRel, DOC_RET.absFloor),
      `真实行探针 rel=${c.rel.toFixed(2)}`)
  }
})

// ════════════════════════════════════════════════════════════ 7. S3 §5.6.2 复合分/retention/MMR
const S3 = 'S3 §5.6.2 复合分'

function baseOf(relNorm, retention, importance, mood, time) {
  const fn = needFn(['baseScore', 'compositeScore', 'composite', 'scoreBase', 'rerankBase', 'baseOf', 'compositeBase'], '§5.6.2 ⑤')
  const r = tryCall(fn, [
    [{ relNorm, retentionFactor: retention, importance, I: importance, moodCongruence: mood, timeFit: time }],
    [relNorm, retention, importance, mood, time],
  ], (x) => typeof x === 'number')
  return r
}

check(S3, 'S3-01', '复合分权重与文档逐项一致：0.45·rel_norm', () => {
  close(baseOf(1, 0, 0, 0, 0), DOC_CW.rel_norm, '§5.6.2 ⑤ rel 项权重')
})

check(S3, 'S3-02', 'retention_factor 项权重 0.20', () => {
  close(baseOf(0, 1, 0, 0, 0), DOC_CW.retention_factor, '§5.6.2 ⑤ retention 项')
})

check(S3, 'S3-03', 'I（重要性）项权重 0.15', () => {
  close(baseOf(0, 0, 1, 0, 0), DOC_CW.I, '§5.6.2 ⑤ I 项')
})

check(S3, 'S3-04', 'mood_congruence 项权重 0.10', () => {
  close(baseOf(0, 0, 0, 1, 0), DOC_CW.mood_congruence, '§5.6.2 ⑤ mood 项')
})

check(S3, 'S3-05', 'time_fit 项权重 0.10', () => {
  close(baseOf(0, 0, 0, 0, 1), DOC_CW.time_fit, '§5.6.2 ⑤ time 项')
})

check(S3, 'S3-06', '五项满分 → base=1.0，且是**加法**不是乘法', () => {
  close(baseOf(1, 1, 1, 1, 1), 1, '§5.6.2 ⑤ 全 1')
  close(baseOf(0, 1, 1, 1, 1), 0.55, '0.20+0.15+0.10+0.10；乘法会得 0')
})

check(S3, 'S3-07', '§11 memory.scoring.weights 键集 = 文档五项 + algorithmVersion', () => {
  const p = getParam('memory.scoring.weights')
  setEq(Object.keys(p), ['rel', 'retention_factor', 'I', 'moodFit', 'timeFit', 'algorithmVersion'], '§11 该行「algorithmVersion 必记」')
  close(p.rel, DOC_SW.rel, 'rel')
  close(p.retention_factor, DOC_SW.retention_factor, 'retention_factor')
  close(p.I, DOC_SW.I, 'I')
  close(p.moodFit, DOC_SW.moodFit, 'moodFit')
  close(p.timeFit, DOC_SW.timeFit, 'timeFit')
})

check(S3, 'S3-08', 'algorithmVersion = rrf-rank-k60-wmax-v1（§5.6.2 末段指定）', () => {
  const p = getParam('memory.scoring.weights')
  eq(p.algorithmVersion, 'rrf-rank-k60-wmax-v1', '§5.6.2「归一化规则与 k、w_c 一并纳入 algorithmVersion」')
  eq(V.values.ALGORITHM_VERSION, 'rrf-rank-k60-wmax-v1', 'values.ALGORITHM_VERSION')
})

function retentionOf(strength, extra = {}) {
  const fn = needFn(['retentionFactor', 'retention', 'toRetentionFactor'], '§5.3.1')
  const r = tryCall(fn, [
    [strength],
    [{ memoryStrength: strength, strength, ...extra }],
    [strength, 'semantic'],
  ], (x) => typeof x === 'number')
  return r
}

check(S3, 'S3-09', 'retention_factor 默认 normalize_by_type=1.0（恒等映射）', () => {
  for (const s of [0, 0.5, 0.9, 1]) close(retentionOf(s), s, `retention_factor(${s})（§5.3.1 clamp01(ms/1.0)）`)
})

check(S3, 'S3-10', 'retention_factor 必须 clamp01 到 [0,1]', () => {
  close(retentionOf(1.5), 1, '上溢截断')
  close(retentionOf(-0.2), 0, '下溢截断')
})

check(S3, 'S3-11', 'retention_factor 不得二次衰减（时间效应已在 memory_strength 里算过）', () => {
  // 传一个已经衰减到 ~0.107 的 strength，并额外塞 ageDays/days 参数。
  // 若实现再衰减一次，结果会明显小于 0.107。
  const decayed = 0.10714610680584032 // exp(-100/(31/ln2))，§5.3 episodic H=31
  const r = retentionOf(decayed, { days: 3650, ageDays: 3650, now: NOW })
  close(r, decayed, '§5.3.1「不得再执行一次时间衰减」')
})

check(S3, 'S3-12', '真实行的 memory_strength=1 → retention_factor=1', () => {
  for (const row of REAL_ROWS) close(retentionOf(row.memory_strength), Math.max(0, Math.min(1, row.memory_strength)), `真实行 ${row.id}`)
})

function interferenceOf(cands) {
  const fn = needFn(['interference', 'interferenceFactors', 'applyInterference', 'suppress', 'suppressDuplicates', 'interferenceFactor'], '§5.6.2 ⑥')
  const r = tryCall(fn, [[cands], [{ candidates: cands }], [cands, { now: NOW }]], (x) => x && (Array.isArray(x) || typeof x === 'object'))
  const map = {}
  if (Array.isArray(r)) {
    r.forEach((v, i) => {
      const id = cands[i]?.id
      if (typeof v === 'number') map[id] = v
      else if (v && typeof v === 'object') map[v.id ?? id] = v.interference ?? v.factor
    })
  } else {
    for (const [k, v] of Object.entries(r)) map[k] = typeof v === 'number' ? v : (v?.interference ?? v?.factor)
  }
  return map
}

check(S3, 'S3-13', '同 fact_key 只留最新，其余 ×0.2', () => {
  const cands = [
    { id: 'a', factKey: 'pet.name', createdAt: iso(NOW - 3 * DAY), base: 0.5 },
    { id: 'b', factKey: 'pet.name', createdAt: iso(NOW - 2 * DAY), base: 0.5 },
    { id: 'c', factKey: 'pet.name', createdAt: iso(NOW - 1 * DAY), base: 0.5 },
  ]
  const m = interferenceOf(cands)
  close(m.c, 1, '最新一条不被抑制')
  close(m.a, 0.2, '旧的 ×0.2（§5.6.2 ⑥）')
  close(m.b, 0.2, '旧的 ×0.2（§5.6.2 ⑥）')
})

check(S3, 'S3-14', '不同 fact_key 互不抑制', () => {
  const cands = [
    { id: 'a', factKey: 'k1', createdAt: iso(NOW - 2 * DAY), base: 0.5 },
    { id: 'b', factKey: 'k2', createdAt: iso(NOW - 1 * DAY), base: 0.5 },
  ]
  const m = interferenceOf(cands)
  close(m.a, 1, 'fact_key 不同 → 1')
  close(m.b, 1, 'fact_key 不同 → 1')
})

check(S3, 'S3-15', '同实体 ≤3 条完全不抑制（前 3 条因子必须恰好为 1）', () => {
  const cands = ['a', 'b', 'c'].map((id, i) => (
    { id, entityId: 'person:suzu', factKey: `k${i}`, createdAt: iso(NOW - (3 - i) * DAY), base: 0.5 }
  ))
  const m = interferenceOf(cands)
  for (const id of ['a', 'b', 'c']) close(m[id], 1, `§5.6.2 ⑥「同实体 >3 条后」才降权：第 ≤3 条（${id}）`)
})

check(S3, 'S3-25', '同实体第 4 条恰好 ×0.8（阈值是 >3，不是 >4）', () => {
  // 恰好 4 条同实体：前 3 条 1，第 4 条必须开始降权且系数恰为 0.8。
  // 若把阈值写成 >4，第 4 条会是 1.0 → 红。
  const cands = ['a', 'b', 'c', 'd'].map((id, i) => (
    { id, entityId: 'person:suzu', factKey: `k${i}`, createdAt: iso(NOW - (4 - i) * DAY), base: 0.5, relNorm: 1, retentionFactor: 1, importance: 1, moodCongruence: 1, timeFit: 1 }
  ))
  const m = interferenceOf(cands)
  for (const id of ['a', 'b', 'c']) close(m[id], 1, `前 3 条不抑制（${id}）`)
  close(m.d, 0.8, '§5.6.2 ⑥「同实体 >3 条后逐条 ×0.8」：第 4 条 = 0.8')
})

check(S3, 'S3-26', '同实体第 5 条 = 0.8² = 0.64（逐条累计，读法已在 A7 登记）', () => {
  // §5.6.2 ⑥「逐条 ×0.8」有两种读法（累计 / 固定）。钉死前先确认读法**已声明**：
  // doc-ambiguities.md 的 A7 明确取累计（第 4 条 0.8、第 5 条 0.64、第 n 条 0.8^(n−3)）。
  // 判据只钉"已声明"的东西；A7 若被删或被改成固定读法，这条会先红在声明上，而不是悄悄变成"判据替文档做主"。
  const amb = fs.readFileSync(path.join(CORE, 'doc-ambiguities.md'), 'utf8')
  const i = amb.indexOf('### A7.')
  ok(i >= 0, '§5.6.2 ⑥ 的"逐条 ×0.8"读法必须在 doc-ambiguities.md 登记为 A7（标题须为「### A7.」）')
  const sub = amb.slice(i)
  const cut = sub.indexOf('\n### ', 4)
  const body = cut < 0 ? sub : sub.slice(0, cut)
  ok(/累计/.test(body), 'A7 必须写明取累计读法')
  ok(/0\.64/.test(body), 'A7 必须写明第 5 条的具体系数 0.64（只写"累计"不够，系数要落字）')

  const cands = ['a', 'b', 'c', 'd', 'e'].map((id, i2) => (
    { id, entityId: 'person:suzu', factKey: `k${i2}`, createdAt: iso(NOW - (5 - i2) * DAY), base: 0.5, relNorm: 1, retentionFactor: 1, importance: 1, moodCongruence: 1, timeFit: 1 }
  ))
  const m = interferenceOf(cands)
  close(m.d, 0.8, '第 4 条 = 0.8')
  close(m.e, 0.64, '第 5 条 = 0.8² = 0.64（若恒 0.8 说明没有累计）')
  ok(m.e < m.d - 1e-9, `第 5 条必须严格小于第 4 条（${fmt(m.e)} vs ${fmt(m.d)}）`)
})

check(S3, 'S3-27', 'rank() 真实路径下第 4/5 条同实体的 interference 同样成立', () => {
  // 不只测 interference()：走 rank() 的组合路径（干扰 → MMR → final）再核一遍。
  const cands = ['a', 'b', 'c', 'd', 'e'].map((id, i) => (
    { ...mkCand(id, { contentHash: `h${id}` }), entityId: 'person:suzu', factKey: `k${i}`, createdAt: iso(NOW - (5 - i) * DAY) }
  ))
  const out = rankOf(cands)
  eq(out.length, cands.length, 'rank 输出条数必须等于候选数（漏项或重复都红）')
  const dupIds = out.map((x) => x.id).filter((x, i, a) => a.indexOf(x) !== i)
  ok(dupIds.length === 0, `rank 输出含重复 id [${[...new Set(dupIds)].join(',')}]（下游会重复注入）`)
  const byId = Object.fromEntries(out.map((x) => [x.id, x]))
  for (const id of ['a', 'b', 'c', 'd', 'e']) ok(byId[id], `rank 输出缺候选 ${id}`)
  close(byId.a.interference, 1, '第 1 条')
  close(byId.d.interference, 0.8, '第 4 条 = 0.8')
  close(byId.e.interference, 0.64, '第 5 条 = 0.64')
})

check(S3, 'S3-16', '单候选无抑制干扰', () => {
  const m = interferenceOf([{ id: 'a', factKey: 'k', entityId: 'e', createdAt: iso(NOW), base: 0.5 }])
  close(m.a, 1, '单条')
})

function rankOf(cands, opts = {}) {
  const fn = needFn(['rankCandidates', 'rankMemories', 'rank', 'finalizeScores', 'rerank', 'selectCandidates', 'rankAndFilter'], '§5.6.2 ⑥⑦⑧')
  const r = tryCall(fn, [[cands, { now: NOW, ...opts }], [cands, opts], [cands]], (x) => Array.isArray(x))
  return r
}
function mkCand(id, { relNorm = 1, retentionFactor = 1, importance = 1, moodCongruence = 1, timeFit = 1, ...rest } = {}) {
  return {
    id, relNorm, rel_norm: relNorm, retentionFactor, retention_factor: retentionFactor,
    importance, I: importance, moodCongruence, mood_congruence: moodCongruence,
    timeFit, time_fit: timeFit,
    hits: { L: HIT() }, channelRanks: { L: 1 }, channelHits: { L: HIT() },
    createdAt: iso(NOW - DAY), created_at: iso(NOW - DAY),
    factKey: rest.factKey ?? null, entityId: rest.entityId ?? null,
    contentHash: rest.contentHash ?? id, isIntentionEvidence: rest.isIntentionEvidence ?? false,
    ...rest,
  }
}

check(S3, 'S3-17', '排序按 final 递减（⑥ → ⑦ → ⑧ 之后才排序）', () => {
  const ranked = rankOf([mkCand('lo', { relNorm: 0.3, retentionFactor: 0.1, importance: 0.1, moodCongruence: 0, timeFit: 0 }), mkCand('hi')])
  const finals = ranked.map((x) => x.final ?? x.score)
  for (let i = 1; i < finals.length; i++) ok(finals[i] <= finals[i - 1] + 1e-12, `final 单调不增（第 ${i} 项 ${fmt(finals[i])} > 前项 ${fmt(finals[i - 1])}）`)
  eq(ranked[0].id, 'hi', '最高分排在首位')
})

check(S3, 'S3-18', 'finalMin=0.25：base=0.24 不进（宁可空手）', () => {
  // base = 0.45·relNorm，取 relNorm 使 base=0.24；其余四项为 0。
  const relNorm = 0.24 / DOC_CW.rel_norm
  const ranked = rankOf([mkCand('edge', { relNorm, retentionFactor: 0, importance: 0, moodCongruence: 0, timeFit: 0 })], { finalMin: DOC_RET.finalMin })
  const c = ranked[0]
  const injected = c.injected ?? c.admitted ?? c.selected ?? c.kept ?? c.included
  eq(injected === true, false, '§5.6.2 ⑧ final < finalMin(0.25) → 不进')
})

check(S3, 'S3-19', '满分候选进（排除"永远不进"的假实现）', () => {
  const ranked = rankOf([mkCand('full')], { finalMin: DOC_RET.finalMin })
  const injected = ranked[0].injected ?? ranked[0].admitted ?? ranked[0].selected ?? ranked[0].kept
  eq(injected === true, true, 'base=1.0 必须通过终门槛')
})

check(S3, 'S3-20', 'topK=5：7 个满分候选最多注入 5 条', () => {
  const cands = Array.from({ length: 7 }, (_, i) => mkCand(`c${i}`, { contentHash: `h${i}` }))
  const ranked = rankOf(cands, { topK: DOC_RET.topK })
  const injected = ranked.filter((x) => (x.injected ?? x.admitted ?? x.selected ?? x.kept ?? x.included) === true)
  ok(injected.length <= DOC_RET.topK, `§11 topK=5：实得注入 ${injected.length} 条`)
  ok(injected.length >= 1, '不得一条都不给（排除"全部过滤"的假实现）')
})

check(S3, 'S3-21', '⑦ 前瞻加成是**加法** +0.10，不是 ×1.1（差值必须恰为 0.10）', () => {
  // 关键：base 必须显著小于 1，否则 +0.10 与 ×1.1 都会被 min(1,·) 压成 1，判据形同虚设。
  // base = 0.45·rel_norm = 0.40 → rel_norm = 0.40/0.45，其余四项为 0。
  const relNorm = 0.40 / DOC_CW.rel_norm
  const mk = (flag) => mkCand(flag ? 'bonus' : 'plain', {
    relNorm, retentionFactor: 0, importance: 0, moodCongruence: 0, timeFit: 0,
    contentHash: 'x', isIntentionEvidence: flag,
  })
  const f0 = rankOf([mk(false)])[0].final
  const f1 = rankOf([mk(true)])[0].final
  close(f0, 0.40, '基准候选 final（单条，干扰=1、多样性=1）')
  close(f1, 0.50, '§5.6.2 ⑦ final = min(1, final + 0.10) → 0.40 + 0.10')
  close(f1 - f0, 0.10, `§5.6.2 ⑦ 加成必须是绝对量 0.10（×1.1 会得 ${fmt(f0 * 1.1)}）`)
  ok(Math.abs(f1 - f0 * 1.1) > 1e-6, `加成不得是实现成比例放大（差值 ${fmt(f1 - f0)}，比例形式为 ${fmt(f0 * 0.1)}）`)
})

check(S3, 'S3-28', '⑦ base 接近 1 时封顶为 1（不得返回 1.05）', () => {
  // base = 0.45+0.20+0.15+0.075+0.075 = 0.95 → +0.10 后必须被 min(1,·) 截到 1。
  const mk = (flag) => mkCand(flag ? 'cap-bonus' : 'cap-plain', {
    relNorm: 1, retentionFactor: 1, importance: 1, moodCongruence: 0.75, timeFit: 0.75,
    contentHash: 'y', isIntentionEvidence: flag,
  })
  const f0 = rankOf([mk(false)])[0].final
  const f1 = rankOf([mk(true)])[0].final
  close(f0, 0.95, '封顶前的 base')
  close(f1, 1, '§5.6.2 ⑦ final = min(1, …)：0.95+0.10 必须截到 1')
  ok(f1 <= 1 + 1e-12, `final 不得越过 1，实得 ${fmt(f1)}`)
})

check(S3, 'S3-22', '⑥ 干扰与 MMR 都作为乘子参与 final（不是加法）', () => {
  const ranked = rankOf([mkCand('a')])[0]
  const base = ranked.base ?? ranked.baseScore
  const inf = ranked.interference ?? 1
  const mmr = ranked.mmrDiversity ?? ranked.mmr_diversity ?? ranked.diversity
  ok(typeof mmr === 'number', '§5.6.2 ⑥ 必须记录 mmr_diversity（λ=0.7）')
  ok(mmr > 0 && mmr <= 1 + 1e-12, `mmr_diversity ∈ (0,1]，实得 ${fmt(mmr)}`)
  close(ranked.final ?? ranked.score, base * inf * mmr, '§5.6.2 ⑥ final = base × interference × mmr_diversity')
})

check(S3, 'S3-23', '完全重复的候选被 MMR 压到低于首条（多样性惩罚确实生效）', () => {
  // 文档未给 mmr_diversity 的解析式，这里只判方向：与已选条目完全同 hash 者其 diversity < 1。
  const cands = [0, 1, 2].map((i) => mkCand(`d${i}`, { contentHash: 'same-hash' }))
  const ranked = rankOf(cands)
  const divs = ranked.map((x) => x.mmrDiversity ?? x.mmr_diversity ?? x.diversity)
  ok(divs[0] <= 1 + 1e-12, '首条 diversity ≤ 1')
  ok(divs[divs.length - 1] < divs[0] - 1e-9, `重复候选的 diversity 必须被压低（${fmt(divs[0])} → ${fmt(divs[divs.length - 1])}）`)
})

check(S3, 'S3-24', 'mmrλ 默认 0.7 且参与计算（不是摆设常量）', () => {
  close(getParam('memory.retrieval').mmrLambda, 0.7, '§11 mmrλ=.7')
  const a = rankOf([mkCand('a', { contentHash: 'h' }), mkCand('b', { contentHash: 'h' })], { mmrLambda: 0.7 })
  const b = rankOf([mkCand('a', { contentHash: 'h' }), mkCand('b', { contentHash: 'h' })], { mmrLambda: 1.0 })
  const fa = a.map((x) => x.final ?? x.score)
  const fb = b.map((x) => x.final ?? x.score)
  ok(fa.some((v, i) => Math.abs(v - fb[i]) > 1e-9), 'λ=0.7 与 λ=1.0 的结果必须不同（否则 λ 没被使用）')
})

// ════════════════════════════════════════════════════════════ 8. S4 §5.6.3 三档精度 + 模糊呈现
const S4 = 'S4 §5.6.3 呈现'

check(S4, 'S4-01', 'gist 体积 20–40 字（§5.6.3 表）', () => {
  close(V.values.PRECISION?.gistMinChars, DOC_PREC.gistMinChars, 'gistMinChars')
  close(V.values.PRECISION?.gistMaxChars, DOC_PREC.gistMaxChars, 'gistMaxChars')
})

check(S4, 'S4-02', 'detail ≤150 字、每轮 1 张', () => {
  close(V.values.PRECISION?.detailMaxChars, DOC_PREC.detailMaxChars, 'detailMaxChars')
  close(V.values.PRECISION?.detailPerTurn, DOC_PREC.detailPerTurn, 'detailPerTurn')
})

check(S4, 'S4-03', 'detail 触发条件：≤7 天 / arousal ≥0.7', () => {
  close(V.values.PRECISION?.detailMaxDays, DOC_PREC.detailMaxDays ?? 7, 'detailMaxDays（§5.6.3 表：≤7 天）')
  close(V.values.PRECISION?.detailArousalMin, DOC_PREC.detailArousalMin ?? 0.7, 'detailArousalMin（arousal ≥0.7）')
})

check(S4, 'S4-04', 'quote ≤120 字', () => {
  close(V.values.PRECISION?.quoteMaxChars, DOC_PREC.quoteMaxChars, 'quoteMaxChars')
})

check(S4, 'S4-05', '详情卡 80–150 字、valid_until 默认 7 天（§5.6.3 末段）', () => {
  close(V.values.DAILY_CARD?.minChars, 80, '§5.6.3「夜间 replay 按天生成（80–150 字）」')
  close(V.values.DAILY_CARD?.maxChars, 150, '同上')
  close(V.values.DAILY_CARD?.validDays, 7, '§5.6.3「带 valid_until（默认 7 天）」')
})

check(S4, 'S4-06', '降档顺序 quote → detail → gist', () => {
  eq(DOC_DEG.join('>'), 'quote>detail>gist', '（文档解析自检）')
  const fn = needFn(['nextTier', 'degradeTier', 'nextPrecision', 'degrade', 'nextTierOf'], '§5.6.3 降档顺序')
  const step = (t) => tryCall(fn, [[t], [{ tier: t }]], () => true)
  eq(step('quote'), 'detail', 'quote 降一档 = detail')
  eq(step('detail'), 'gist', 'detail 降一档 = gist')
})

check(S4, 'S4-07', '最后一档是"不注入"，且不是 status 取值（不注入 ≠ 删除正文）', () => {
  const fn = needFn(['nextTier', 'degradeTier', 'nextPrecision', 'degrade', 'nextTierOf'], '§5.6.3')
  const terminal = tryCall(fn, [['gist'], [{ tier: 'gist' }]], () => true)
  ok(!['quote', 'detail', 'gist'].includes(terminal), `gist 之后必须终止，实得 ${fmt(terminal)}`)
  ok(!DOC_STATUS.includes(terminal), `§5.6.3「不注入不代表数据库正文被删除」：终止值不得是 status 取值，实得 ${fmt(terminal)}`)
})

check(S4, 'S4-08', '分档四个点 × 三种调用形态（0.15 / 0.10 两个等号点，两条判定支都要被打到）', () => {
  const fn = needFn(['tierOf', 'precisionTier', 'recallTier', 'tier', 'strengthTier', 'tierFor'], '§5.6.2 三档召回')
  // 档名取自实现自己声明的 TIER（不发明字符串），拿不到时退回文档语义的三种档
  const TIER = resolveVal(['TIER', 'TIERS']) || { NORMAL: 'normal_tier', REDUCED: 'reduced_tier', FUZZY: 'fuzzy_tier' }
  close(DOC_TIER.normalMin, 0.15, '（文档解析自检）normalThreshold')
  close(DOC_TIER.fuzzyBelow, 0.10, '（文档解析自检）fuzzyThreshold')
  const d = getParam('memory.decay')
  close(Number(d.normalThreshold), 0.15, '§11 memory.decay.normalThreshold=.15（默认值必须就是等号点）')
  close(Number(d.fuzzyThreshold), 0.10, '§11 memory.decay.fuzzyThreshold=.10')

  // §5.6.2 三档表：≥0.15 正常 / 0.10–0.15 降权 / <0.10 模糊。
  // 0.15 与 0.10 是**等号点**：把 `>=` 写成 `>` 时，只有这两个点能分辨。
  const POINTS = [[0.15, TIER.NORMAL], [0.1499, TIER.REDUCED], [0.10, TIER.REDUCED], [0.0999, TIER.FUZZY]]
  // 三种入参形态必须给同一档；且它们走的是**不同的判定分支**：
  //   数字 / snake_case 走快支；只给 camelCase（memoryStrength）时快支取不到值 → 落到慢支。
  // 只测一种形态 = 只测一条支，另一条支的等号点永远观测不到。
  const FORMS = {
    数字: (s) => s,
    snake: (s) => ({ memory_strength: s }),
    camel: (s) => ({ memoryStrength: s }),
  }
  for (const [fname, mk] of Object.entries(FORMS)) {
    for (const [s, want] of POINTS) {
      const got = tryCall(fn, [[mk(s)]], (x) => x !== undefined)
      eq(got, want, `§5.6.2 三档：strength=${s}（${fname} 形态）应落 ${want}（阈值含等号）`)
    }
  }
  ok(fn(0.5) !== fn(0.05), '正常档与模糊档必须可区分（三档不能塌成一档）')
})

check(S4, 'S4-09', '§11 memory.fuzzy 键集与值（1 条 / 160 字符 / enabled）', () => {
  const p = getParam('memory.fuzzy')
  setEq(Object.keys(p), ['maxItems', 'maxChars', 'enabled'], '§11 memory.fuzzy 只登记这三项')
  eq(p.maxItems, DOC_FZ.maxItems, 'maxItems（§5.6.2 每轮最多 1 条）')
  eq(p.maxChars, DOC_FZ.maxChars, 'maxChars（§5.6.2 文本上限 160 字符）')
  eq(p.enabled, true, '§11 enabled=true')
})

check(S4, 'S4-10', '模糊通道不设更低的独立相关性门槛（不允许"通路可达就硬凑"）', () => {
  const p = getParam('memory.fuzzy')
  ok(!Object.keys(p).some((k) => /rel|floor|min/i.test(k)), `§5.6.2「与其他通道同门槛」：memory.fuzzy 不得出现独立门槛键，实得 [${Object.keys(p)}]`)
  const decay = getParam('memory.decay')
  ok(!Object.keys(decay).some((k) => /fuzzy.*(rel|floor)/i.test(k)), '模糊通道不得有独立 rel 门槛')
})

check(S4, 'S4-11', '模糊块首行必须是 [模糊记忆] 标记', () => {
  const fn = needFn(['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy', 'fuzzyPrompt', 'renderFuzzyBlock'], '§5.6.2 模糊块')
  const s = tryCall(fn, [[{ gist: '她说过怕打雷', memoryId: 'mem_x', memoryStrength: 0.07, confidence: 'low' }], [{ gist: '她说过怕打雷', id: 'mem_x', memoryStrength: 0.07 }]], (x) => typeof x === 'string')
  ok(s.trim().startsWith(DOC_FZB.header), `首行必须是 ${DOC_FZB.header}，实得 ${fmt(s.slice(0, 30))}`)
})

check(S4, 'S4-12', '模糊块含"模糊："前缀且 gist 截断到 ≤40 字', () => {  const fn = needFn(['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy', 'fuzzyPrompt', 'renderFuzzyBlock'], '§5.6.2 模糊块')
  const longGist = '她'.repeat(200)
  const s = tryCall(fn, [[{ gist: longGist, memoryId: 'mem_x', memoryStrength: 0.07 }], [{ gist: longGist, id: 'mem_x', memoryStrength: 0.07 }]], (x) => typeof x === 'string')
  const line = s.split(/\r?\n/).find((l) => l.includes('模糊：')) || ''
  ok(line.length > 0, '§5.6.2 格式要求「模糊：<gist，≤40 字>」')
  const cap = DOC_FZB.gistMaxChars ?? 40
  const body = line.replace(/模糊：/, '').trim()
  ok(body.length <= cap, `gist 截断上限 ${cap} 字，实得 ${body.length} 字`)
})

check(S4, 'S4-13', '模糊块元信息行含 memory_id / memory_strength / confidence: low', () => {
  const fn = needFn(['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy', 'fuzzyPrompt', 'renderFuzzyBlock'], '§5.6.2 模糊块')
  const s = tryCall(fn, [[{ gist: '怕打雷', memoryId: 'mem_x', memoryStrength: 0.07, confidence: 'low' }], [{ gist: '怕打雷', id: 'mem_x', memoryStrength: 0.07 }]], (x) => typeof x === 'string')
  ok(/memory_id\s*[:：]\s*mem_x/.test(s), `缺 memory_id 字段：${fmt(s)}`)
  const m = /memory_strength\s*[:：]\s*([\d.]+)/.exec(s)
  ok(!!m, `缺 memory_strength 字段：${fmt(s)}`)
  close(Number(m[1]), 0.07, 'memory_strength 数值必须回显为 0.07')
  ok(/confidence\s*[:：]\s*low/.test(s), `§5.6.2 样例要求 confidence: low，实得 ${fmt(s)}`)
})

check(S4, 'S4-14', '模糊块整体 ≤160 字符（§11 memory.fuzzy.maxChars）', () => {
  const fn = needFn(['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy', 'fuzzyPrompt', 'renderFuzzyBlock'], '§5.6.2 模糊块')
  const s = tryCall(fn, [[{ gist: '她'.repeat(200), memoryId: 'mem_0123456789abcdef', memoryStrength: 0.07, confidence: 'low' }], [{ gist: '她'.repeat(200), id: 'mem_0123456789abcdef', memoryStrength: 0.07 }]], (x) => typeof x === 'string')
  ok(s.length <= DOC_FZ.maxChars, `文本上限 ${DOC_FZ.maxChars}，实得 ${s.length}`)
})

check(S4, 'S4-15', '三档呈现不得把 detail 落成删除（detail 永不删除）', () => {
  // §5.6.3「detail 在库中永不删除；正文的删除只允许走 §10.4」
  const db = newDb()
  insertMemory(db, { id: 'm-det', createdAt: iso(NOW - DAY), detail: '详细的正文', quote: '原话' })
  const fn = needFn(['nextTier', 'degradeTier', 'nextPrecision', 'degrade', 'nextTierOf'], '§5.6.3')
  for (const t of ['quote', 'detail', 'gist']) {
    tryCall(fn, [[t], [{ tier: t }]], () => true) // 只要求"降档动作"本身不产生副作用
  }
  const row = db.prepare("SELECT detail FROM memories WHERE id='m-det'").get()
  eq(row.detail, '详细的正文', '§5.6.3「不注入描述的是上下文呈现等级，不代表数据库正文被删除」')
  db.close()
})

check(S4, 'S4-16', '三档阈值必须**参数化**：改 memory.decay 后等号点随之移动（不得写死 0.15/0.10）', () => {
  const fn = needFn(['tierOf', 'precisionTier', 'recallTier', 'tier', 'strengthTier', 'tierFor'], '§5.6.2 三档召回')
  const TIER = resolveVal(['TIER', 'TIERS']) || { NORMAL: 'normal_tier', REDUCED: 'reduced_tier', FUZZY: 'fuzzy_tier' }
  const setParam = V.params.setParam
  if (typeof setParam !== 'function') fail('params.js 未导出 setParam（批 1 契约）', 'contract')
  const orig = getParam('memory.decay')
  try {
    setParam('memory.decay', { ...orig, normalThreshold: 0.20, fuzzyThreshold: 0.13 })
    eq(fn(0.20), TIER.NORMAL, '新 normalThreshold=0.20 的等号点（含等号）')
    eq(fn(0.1999), TIER.REDUCED, '略低于新阈值 → 降权档')
    eq(fn(0.13), TIER.REDUCED, '新 fuzzyThreshold=0.13 的等号点（含等号）')
    eq(fn(0.1299), TIER.FUZZY, '略低于新模糊阈值 → 模糊档')
    eq(fn({ memoryStrength: 0.20 }), TIER.NORMAL, 'camel 形态：参数化后的等号点同样生效')
    eq(fn({ memoryStrength: 0.13 }), TIER.REDUCED, 'camel 形态：模糊阈值等号点同样生效')
  } finally {
    setParam('memory.decay', orig) // 必须还原，否则污染后续用例
  }
  eq(fn(0.15), TIER.NORMAL, '还原默认阈值后 0.15 又属正常档')
  eq(fn(0.10), TIER.REDUCED, '还原默认阈值后 0.10 又属降权档')
})

/** 参数差分：改值 → 断言行为变 → finally 原值复位（方法论 #23「差分优先」） */
function withParam(key, patch, body) {
  const set = V.params.setParam
  if (typeof set !== 'function') fail('params.js 未导出 setParam（批 1 契约）', 'contract')
  const orig = getParam(key)
  try {
    set(key, { ...orig, ...patch })
    body({ ...orig, ...patch })
  } finally {
    set(key, orig) // 必须还原，否则污染后续用例
  }
}

const PREC_ALIASES = ['applyPrecision', 'applyThreeTier', 'precisionOf', 'renderPrecision']
const precisionItem = (id, over = {}) => ({
  id,
  memory: {
    quote: 'q'.repeat(300), detail: 'd'.repeat(300), gist: 'g'.repeat(300),
    memoryType: 'episodic', occurred_at: iso(NOW - DAY), memory_strength: 1, ...over,
  },
})
function applyPrecisionOf(items, opts = {}) {
  const fn = needFn(PREC_ALIASES, '§5.6.3 三档精度')
  // now 必须显式传：否则实现用真实墙钟，而夹具里的 occurred_at 是固定的 NOW
  return tryCall(fn, [
    [items, { budgetChars: 9999, now: NOW, ...opts }],
    [{ items, budgetChars: 9999, now: NOW, ...opts }],
    [items],
  ], (x) => Array.isArray(x))
}

check(S4, 'S4-17', '§5.6.3 的体积必须**落到注入管线**：120 / 150 / 40、detail 资格、每轮 1 张、预算降档', () => {
  // 只断言常量等于文档是不够的——必须断言"呈现出来的文本长度就是这些值"。
  const q = applyPrecisionOf([precisionItem('q1')])[0]
  eq(q.tier, 'quote', '有原话时优先给 quote')
  eq(q.text.length, DOC_PREC.quoteMaxChars, '§5.6.3 quote ≤120 字：超长必须截断到 120（不是 150/40）')

  const d = applyPrecisionOf([precisionItem('d1', { quote: null })])[0]
  eq(d.tier, 'detail', '事件型且 1 天前 → 给 detail')
  eq(d.text.length, DOC_PREC.detailMaxChars, '§5.6.3 detail ≤150 字')

  const dOld = applyPrecisionOf([precisionItem('d2', { quote: null, occurred_at: iso(NOW - 30 * DAY), arousal: 0 })])[0]
  eq(dOld.tier, 'gist', '事件型但 30 天前且 arousal<0.7 → 不给 detail，降 gist')
  eq(dOld.text.length, DOC_PREC.gistMaxChars, '§5.6.3 gist 20–40 字：超长截断到 40')

  const dHot = applyPrecisionOf([precisionItem('d3', { quote: null, occurred_at: iso(NOW - 30 * DAY), arousal: 0.9 })])[0]
  eq(dHot.tier, 'detail', '§5.6.3「arousal ≥0.7」时给 detail（与天数无关）')

  const two = applyPrecisionOf([precisionItem('a', { quote: null }), precisionItem('b', { quote: null })])
  eq(two.filter((x) => x.tier === 'detail').length, DOC_PREC.detailPerTurn, '§5.6.3 detail 每轮 1 张')
  eq(two[1].tier, 'gist', '第二张 detail 按降档顺序落到 gist')

  const tight = applyPrecisionOf([precisionItem('t')], { budgetChars: 100 })
  eq(tight[0].tier, 'gist', '预算 100 装不下 quote(120) → 降档到 gist(40)，不是整条丢弃')
  const starve = applyPrecisionOf([precisionItem('s', { quote: null, occurred_at: iso(NOW - 30 * DAY), arousal: 0 })], { budgetChars: 20 })
  eq(starve[0].tier, null, '所有档都装不下 → 不注入（降档顺序终点是"不注入"）')
  eq(starve[0].injected, false, '不注入必须显式标 injected=false')
})

check(S4, 'S4-18', '参数差分：memory.decay.fuzzyThreshold 必须**真的被读**（改 0.2 / 0.05 → 行为随之变）', () => {
  const tierFn = needFn(['tierOf', 'precisionTier', 'recallTier', 'tier', 'strengthTier', 'tierFor'], '§5.6.2 三档召回')
  const TIER = resolveVal(['TIER', 'TIERS']) || { NORMAL: 'normal_tier', REDUCED: 'reduced_tier', FUZZY: 'fuzzy_tier' }
  // 两个低强度条目：模糊每轮只让 1 条注入，所以"哪几条算模糊"直接改变 injected
  const pair = (s1, s2) => [
    precisionItem('f1', { memory_strength: s1 }), precisionItem('f2', { memory_strength: s2 }),
  ]
  const injectedOf = (items) => applyPrecisionOf(items).map((x) => x.injected)

  // ① 默认 0.10：0.05 与 0.15 → 只有 0.05 算模糊 → 两条都注入
  eq(injectedOf(pair(0.05, 0.15)).join(','), 'true,true', '默认阈值下只有第一条算模糊')

  // ② 阈值抬到 0.20（normalThreshold 必须同时抬，否则 normal>fuzzy 校验会拒）
  withParam('memory.decay', { fuzzyThreshold: 0.2, normalThreshold: 0.25 }, () => {
    eq(tierFn(0.15), TIER.FUZZY, '阈值 0.2 时 0.15 必须落模糊档（硬编码 0.1 会落降权档）')
    eq(tierFn(0.25), TIER.NORMAL, '新正常阈值 0.25 的等号点')
    eq(injectedOf(pair(0.05, 0.15)).join(','), 'true,false', '阈值抬到 0.2 后第二条也算模糊 → 超出每轮 1 条 → 不注入')
  })

  // ③ 阈值降到 0.05：0.08 不再算模糊
  withParam('memory.decay', { fuzzyThreshold: 0.05 }, () => {
    eq(tierFn(0.08), TIER.REDUCED, '阈值 0.05 时 0.08 不再算模糊（硬编码 0.1 会落模糊档）')
    eq(injectedOf(pair(0.08, 0.08)).join(','), 'true,true', '两条都不算模糊 → 不占模糊名额 → 都注入')
  })

  // ④ 默认阈值下 0.08 是模糊（与 ③ 对照，证明前面的变化确实来自参数而不是别的原因）
  eq(injectedOf(pair(0.08, 0.08)).join(','), 'true,false', '复位后默认 0.10：0.08 又算模糊，第二条被名额挡掉')
})

check(S4, 'S4-19', '分级上限的**覆盖键**：未登记就必须拒绝设置（否则该分支是死的），登记了就必须真的生效', () => {
  const fz = getParam('memory.fuzzy')
  const keys = ['quoteMaxChars', 'detailMaxChars', 'gistMaxChars']
  const registered = keys.filter((k) => Object.hasOwn(fz, k))
  const set = V.params.setParam
  if (typeof set !== 'function') fail('params.js 未导出 setParam（批 1 契约）', 'contract')

  if (registered.length === 0) {
    // 三个覆盖键都没登记 → retrieval 里读 fz.quoteMaxChars 的分支不可达（读到 undefined）。
    // 此时唯一可断言的事实是：**想设也设不了**（参数表会拒），所以"改这个参数行为就变"这条路不存在。
    let rejected = false
    try { set('memory.fuzzy', { ...fz, quoteMaxChars: 40 }) } catch { rejected = true }
    ok(rejected, 'memory.fuzzy 未登记 quoteMaxChars → setParam 必须拒绝；否则未登记键会被静默写进参数表（§11「参数集中管理」）')
    // 并且默认截断必须仍是文档体积（这条把"死分支"限定为无害）
    const q = applyPrecisionOf([precisionItem('q')])[0]
    eq(q.text.length, DOC_PREC.quoteMaxChars, '未登记覆盖键时，quote 截断必须仍是文档值 120')
  } else if (registered.length === keys.length) {
    try {
      set('memory.fuzzy', { ...fz, quoteMaxChars: 40, detailMaxChars: 20, gistMaxChars: 10 })
      eq(applyPrecisionOf([precisionItem('q')])[0].text.length, 40, '覆盖键生效：quote 必须截到 40（不是恒 120）')
      eq(applyPrecisionOf([precisionItem('d', { quote: null })])[0].text.length, 20, '覆盖键生效：detail 必须截到 20')
      eq(applyPrecisionOf([precisionItem('g', { quote: null, occurred_at: iso(NOW - 30 * DAY), arousal: 0 })])[0].text.length, 10, '覆盖键生效：gist 必须截到 10')
    } finally {
      set('memory.fuzzy', fz)
    }
    eq(applyPrecisionOf([precisionItem('q2')])[0].text.length, DOC_PREC.quoteMaxChars, '复位后回到文档默认 120')
  } else {
    fail(`memory.fuzzy 的覆盖键只登记了一部分（[${registered.join(',')}]）：要么补齐三个、要么全部删掉，`
      + '否则分级上限的覆盖分支只对一部分档生效（§11 参数表也必须同步）')
  }
})

// 参数差分必须**一键一 check**：合成一条时，先失败的那条会让后面几条永远不被执行，
// 结果就是"红的掩盖绿的"——同 check 内后续回归再也观测不到（本脚本自己踩过这个坑）。

check(S4, 'S4-20', '参数差分：memory.retrieval.topK 改值后注入条数必须跟着变', () => {
  const rankFn = needFn(['rankCandidates', 'rankMemories', 'rank', 'finalizeScores', 'rerank', 'selectCandidates', 'rankAndFilter'], '§5.6.2 ⑧')
  const full = () => Array.from({ length: 7 }, (_, i) => mkCand(`p${i}`, { contentHash: `ph${i}` }))
  const injectedCount = () => tryCall(rankFn, [[full()]], (x) => Array.isArray(x))
    .filter((x) => (x.injected ?? x.admitted ?? x.selected ?? x.kept) === true).length
  eq(injectedCount(), 5, '默认 topK=5：7 个满分候选注入 5 条')
  withParam('memory.retrieval', { topK: 2 }, () => {
    eq(injectedCount(), 2, 'memory.retrieval.topK 改成 2 后必须只注入 2 条（改了参数行为不变 = 没读参数）')
  })
  eq(injectedCount(), 5, '复位后回到 5')
})

check(S4, 'S4-21', '参数差分：memory.retrieval.absFloor 改值后准入必须跟着变', () => {
  const admitFn = needFn(['admit', 'admitted', 'admission', 'isAdmitted', 'passesAdmission', 'admitCandidate', 'meetsAdmission'], '§5.6.2 ④')
  // top1=0.1 → 相对门槛 0.30·0.1=0.03 不主导，absFloor 才是决定项
  const ctx = { hasValidHit: true, relNorm: 0.2, top1RelNorm: 0.1, final: 1 }
  const admitted = () => {
    const r = tryCall(admitFn, [[ctx]], (x) => typeof x === 'boolean' || (x && typeof x === 'object'))
    return typeof r === 'boolean' ? r : (r.admitted ?? r.ok)
  }
  eq(admitted(), true, 'absFloor=0.05 时 rel_norm=0.2 通过')
  withParam('memory.retrieval', { absFloor: 0.5 }, () => {
    eq(admitted(), false, 'absFloor 改成 0.5 后同一条必须不通过')
  })
  eq(admitted(), true, '复位后回到通过')
})

check(S4, 'S4-22', '参数差分：memory.retrieval.finalMin 改值后终门槛必须跟着变', () => {
  const rankFn = needFn(['rankCandidates', 'rankMemories', 'rank', 'finalizeScores', 'rerank', 'selectCandidates', 'rankAndFilter'], '§5.6.2 ⑧')
  const mid = () => [mkCand('mid', { relNorm: 1, retentionFactor: 0, importance: 0, moodCongruence: 0, timeFit: 0 })] // base = 0.45
  const injected = () => tryCall(rankFn, [[mid()]], (x) => Array.isArray(x))
    .filter((x) => (x.injected ?? x.admitted ?? x.selected ?? x.kept) === true).length
  eq(injected(), 1, 'base=0.45 过默认 finalMin=0.25')
  withParam('memory.retrieval', { finalMin: 0.9 }, () => {
    eq(injected(), 0, 'finalMin 改成 0.9 后 base=0.45 必须不进（宁可空手）')
  })
  eq(injected(), 1, '复位后回到进')
})

check(S4, 'S4-23', '参数差分：memory.scoring.weights.rel 改值后复合分必须跟着变', () => {
  const baseFn = needFn(['baseScore', 'compositeScore', 'composite', 'scoreBase', 'rerankBase', 'baseOf', 'compositeBase'], '§5.6.2 ⑤')
  const baseWithRel1 = () => tryCall(baseFn, [[{
    relNorm: 1, retentionFactor: 0, importance: 0, moodCongruence: 0, timeFit: 0,
  }]], (x) => typeof x === 'number')
  const w = getParam('memory.scoring.weights')
  close(baseWithRel1(), w.rel, 'rel 权重默认 0.45')
  withParam('memory.scoring.weights', { rel: 0.9 }, () => {
    close(baseWithRel1(), 0.9, 'rel 权重改成 0.9 后复合分必须跟着变（用常量而非参数即红）')
  })
  close(baseWithRel1(), w.rel, '复位后回到 0.45')
})

check(S4, 'S4-24', '参数差分：memory.lifecycle.dormantAfterDays 改值后**作业**必须跟着变', () => {
  // §11「参数集中管理，不散落代码」：作业与 lifecycleState 必须读同一套阈值。
  const db = newDb()
  const st = (d, id) => d.prepare('SELECT status FROM memories WHERE id=?').get(id)?.status
  insertMemory(db, { id: 'age60', status: 'active', createdAt: iso(NOW - 60 * DAY) })
  applyLifecycleRun(db, NOW)
  eq(st(db, 'age60'), 'active', '默认 180 天：60 天前的仍是 active')
  withParam('memory.lifecycle', { dormantAfterDays: 10 }, () => {
    // 纯函数与作业必须给出同一结论（两处读同一参数）
    const pure = lifecycleOf(rowToImplShape({ created_at: iso(NOW - 60 * DAY), status: 'active', memory_strength: 1 }), NOW)
    eq(pure, 'dormant', 'lifecycleState 读参数后认为 60 天该沉')
    const db2 = newDb()
    insertMemory(db2, { id: 'age60b', status: 'active', createdAt: iso(NOW - 60 * DAY) })
    applyLifecycleRun(db2, NOW)
    eq(st(db2, 'age60b'), 'dormant', '作业必须与纯函数一致：dormantAfterDays=10 时 60 天前必须沉（硬编码 180 即红）')
    db2.close()
  })
  db.close()
})

// ── A-5（人类裁决）：锚超 120 字 → 截断**并标记**，不得声称是完整逐字原话 ──
const QUOTE_TRUNC_ALIASES = ['truncateQuote', 'truncateVerbatim', 'clipQuote']
function truncateQuoteOf(text, max) {
  const fn = needFn(QUOTE_TRUNC_ALIASES, '§5.6.3 / A-5 quote 截断')
  return tryCall(fn, max === undefined ? [[text]] : [[text, max], [{ text, max }]], (x) => x && typeof x === 'object')
}

check(S4, 'S4-25', 'A-5：quote 恰好 120 字**不得**算截断（仍可声称完整逐字原话）', () => {
  const original = '甲'.repeat(120) // 用中文：顺带识破"按字节截断"（UTF-8 下 120 字 = 360 字节）
  const r = truncateQuoteOf(original)
  eq(r.truncated, false, '≤120 字 → truncated 必须 false（把边界写成 < 即红）')
  eq(r.isVerbatim, true, '未截断时必须仍是完整逐字原话')
  eq(r.fullLength, 120, 'fullLength = 原长 120')
  eq(r.text, original, '未截断时 text 必须与原文逐字相同（119 字 / 按字节截 都会红）')
})

check(S4, 'S4-26', 'A-5：quote 121 字 → 截到 120，且**不得**声称是完整原话', () => {
  const original = '乙'.repeat(121)
  const r = truncateQuoteOf(original)
  eq(r.truncated, true, '超过 120 → truncated 必须 true')
  eq(r.isVerbatim, false, '§5.6.3 / A-5：截断后不得声称是完整逐字原话（恒 true 即红）')
  eq(r.text.length, 120, '截断长度必须恰为 120（改成 150 即红）')
  eq(r.text, original.slice(0, 120), '截断内容必须是**前** 120 字（slice(-120) 取后缀即红）')
  eq(r.fullLength, 121, 'fullLength 必须给出原长，调用方才知道被截过')
})

check(S4, 'S4-27', 'A-5：quote 300 字 → 截到 120，且必须是原文**前缀**', () => {
  const original = '丙'.repeat(200) + '丁'.repeat(100) // 前后段不同，后缀截断会立刻露馅
  const r = truncateQuoteOf(original)
  eq(r.text.length, 120, '截断到 120')
  ok(original.startsWith(r.text), '必须是原文前缀（用 slice(-120) 取后缀 → 此条红）')
  eq(r.text, original.slice(0, 120), '逐字等于前 120 字')
  eq(r.fullLength, 300, 'fullLength = 300')
  eq(r.isVerbatim, false, '截断后 isVerbatim 必须 false')
})

check(S4, 'S4-28', 'A-5：truncateQuote 必须是纯函数（不改入参、可重复、不返回共享对象）', () => {
  const original = '戊'.repeat(300)
  const before = original
  const r1 = truncateQuoteOf(original)
  // JS 字符串不可变，"入参不变"本身恒真；真正可观测的是下面三条。
  eq(original, before, '入参不得被改（调用后仍与调用前逐字相同）')
  const r2 = truncateQuoteOf(original)
  eq(JSON.stringify(r2), JSON.stringify(r1), '同一输入两次调用结果必须一致（不得有缓存/状态泄漏）')
  ok(r1 !== r2, '不得返回同一个共享对象（否则调用方改返回值会污染下一次）')
  const snapshot = JSON.stringify(r1)
  truncateQuoteOf('己'.repeat(10))
  eq(JSON.stringify(r1), snapshot, '另一次调用不得改写上一次返回的对象')
})

// ════════════════════════════════════════════════════════════ 9. S5 §5.7 生命周期
const S5 = 'S5 §5.7 生命周期'

function lifecycleOf(row, nowMs) {
  const fn = needFn(['lifecycleState', 'lifecycleOf', 'nextLifecycleState', 'resolveLifecycle'], '§5.7')
  return tryCall(fn, [[row, nowMs], [{ ...row, now: nowMs }], [{ memory: row, now: nowMs }]], (x) => typeof x === 'string')
}

/** 文档派生的参考实现（§5.7 + §4.5） */
function refLifecycle(row, nowMs) {
  const anchor = Math.max(
    Date.parse(row.created_at ?? '') || 0,
    Date.parse(row.last_user_accessed_at ?? '') || 0,
    Date.parse(row.last_reinforced_at ?? '') || 0,
  )
  const st = row.status
  if (['superseded', 'deleted', 'archived'].includes(st)) return st
  if (st === 'candidate') return 'candidate'
  if (!anchor) return st
  const age = (nowMs - anchor) / DAY
  if (st === 'dormant') {
    const ds = Date.parse(row.dormant_since ?? '')
    if (!Number.isFinite(ds)) return 'dormant'
    return (nowMs - ds) / DAY >= DOC_LC.archiveAfterDays ? 'archived' : 'dormant'
  }
  if (age < DOC_LC.dormantAfterDays) return 'active'
  return 'dormant'
}

check(S5, 'S5-01', 'status 六值（含 candidate）与 §4.5 相等（双向）+ 枚举无重复', () => {
  setEq(DOC_STATUS, ['candidate', 'active', 'dormant', 'superseded', 'archived', 'deleted'], '（文档解析自检）')
  setEq(V.values.STATUS_VALUES, DOC_STATUS, '§4.5 status 取值')
  // 重复值本身不改变下游行为（枚举查找是 includes），且**已被上面的集合断言覆盖**（重复 → 集合变小 → 缺项 → 红）。
  // 这条的唯一目的是：失败时直接点名"哪一行重复"，而不是让人从"集合少一个"倒推。
  noDupEnums({
    STATUS_VALUES: V.values.STATUS_VALUES,
    EPISTEMIC_VALUES: V.values.EPISTEMIC_VALUES,
    ORIGIN_VALUES: V.values.ORIGIN_VALUES,
    MEMORY_TYPES: V.values.MEMORY_TYPES,
  })
})

check(S5, 'S5-02', 'status 不含 retracted（retracted 只属 epistemic 轴）', () => {
  ok(!V.values.STATUS_VALUES.includes('retracted'), '§4.5「status 不再有 retracted」')
  ok(V.values.EPISTEMIC_VALUES.includes('retracted'), 'retracted 应在 epistemic 轴')
})

check(S5, 'S5-03', 'DDL 接受六态、拒绝 retracted', () => {
  const db = newDb()
  for (const s of DOC_STATUS) insertMemory(db, { id: `ok-${s}`, status: s, createdAt: iso(NOW - DAY) })
  let rejected = false
  try {
    insertMemory(db, { id: 'bad-retracted', status: 'retracted', createdAt: iso(NOW - DAY) })
  } catch { rejected = true }
  ok(rejected, '§4.5：status 不得接受 retracted')
  db.close()
})

check(S5, 'S5-04', 'status 默认值 = candidate（§10.3 未回执写入停留 candidate）', () => {
  const db = newDb()
  db.prepare('INSERT INTO memories (id, memory_type, gist, created_at) VALUES (?,?,?,?)').run('m-def', 'episodic', 'g', iso(NOW))
  eq(db.prepare("SELECT status FROM memories WHERE id='m-def'").get().status, 'candidate', '§10.3')
  db.close()
})

check(S5, 'S5-05', 'active → dormant 在 ≥180 天（179 天不动，180 天转）', () => {
  const mk = (d) => rowToImplShape({ created_at: iso(NOW - d * DAY), status: 'active', memory_strength: 1 })
  eq(lifecycleOf(mk(179), NOW), 'active', '179 天')
  eq(lifecycleOf(mk(DOC_LC.dormantAfterDays), NOW), 'dormant', `§5.7 ≥${DOC_LC.dormantAfterDays} 天（含等号）`)
})

check(S5, 'S5-06', 'dormant → archived 的 90 天从**进入 dormant 的时刻**起算，不是从 created_at', () => {
  const row = rowToImplShape({
    created_at: iso(NOW - 260 * DAY), dormant_since: iso(NOW - 10 * DAY), status: 'dormant', memory_strength: 1,
  })
  eq(lifecycleOf(row, NOW), 'dormant', `§5.7「进入 dormant 后再 ≥${DOC_LC.archiveAfterDays} 天」：用 created_at(260 天)起算会误判 archived`)
})

check(S5, 'S5-07', 'dormant 满 90 天 → archived', () => {
  const row = rowToImplShape({
    created_at: iso(NOW - 300 * DAY), dormant_since: iso(NOW - DOC_LC.archiveAfterDays * DAY), status: 'dormant', memory_strength: 1,
  })
  eq(lifecycleOf(row, NOW), 'archived', '§5.7 90 天边界（含等号）')
})

check(S5, 'S5-08', '缺 dormant_since 时不得推进到 archived（不得拿 created_at 冒充）', () => {
  const row = rowToImplShape({ created_at: iso(NOW - 400 * DAY), dormant_since: null, status: 'dormant', memory_strength: 1 })
  ok(lifecycleOf(row, NOW) !== 'archived', '§5.7 起点未知 → 保守不推进')
})

check(S5, 'S5-09', 'archived 只能显式恢复：访问时间变新也不得自动复活', () => {
  const row = rowToImplShape({
    created_at: iso(NOW - 400 * DAY), dormant_since: iso(NOW - 200 * DAY),
    last_user_accessed_at: iso(NOW - DAY), status: 'archived', memory_strength: 1,
  })
  eq(lifecycleOf(row, NOW), 'archived', '§5.7「archived → active 只能显式恢复操作」')
})

check(S5, 'S5-10', 'superseded 是独立分支：不经 dormant/archived，也不参与自动召回', () => {
  const row = rowToImplShape({ created_at: iso(NOW - 1000 * DAY), status: 'superseded', memory_strength: 1 })
  eq(lifecycleOf(row, NOW), 'superseded', '§4.5 superseded 独立分支')
})

check(S5, 'S5-11', 'candidate 不参与生命周期推进（§10.3 未回执）', () => {
  const row = rowToImplShape({ created_at: iso(NOW - 900 * DAY), status: 'candidate', memory_strength: 1 })
  eq(lifecycleOf(row, NOW), 'candidate', '§4.5/§10.3')
})

check(S5, 'S5-12', 'deleted 是终态（不因时间/访问改变）', () => {
  const row = rowToImplShape({ created_at: iso(NOW - 900 * DAY), status: 'deleted', memory_strength: 1 })
  eq(lifecycleOf(row, NOW), 'deleted', '§5.7 任意 → deleted 只能走删除作业')
})

check(S5, 'S5-13', '生命周期与 memory_strength 无关（强度只影响排序与呈现）', () => {
  // 10 天前的记忆：无论强度多低都必须留在 active（若实现按强度推进→红）。
  const young = { created_at: iso(NOW - 10 * DAY), status: 'active' }
  eq(lifecycleOf(rowToImplShape({ ...young, memory_strength: 0.001 }), NOW), 'active', '§5.7「memory_strength 不再触发生命周期状态转换」（极低强度也不行）')
  eq(lifecycleOf(rowToImplShape({ ...young, memory_strength: 0.999 }), NOW), 'active', '高强度同样 active')
  // 400 天前的记忆：强度再高也不能被"续命"回 active。
  const old = { created_at: iso(NOW - 400 * DAY), status: 'active' }
  const lo = lifecycleOf(rowToImplShape({ ...old, memory_strength: 0.001 }), NOW)
  const hi = lifecycleOf(rowToImplShape({ ...old, memory_strength: 1 }), NOW)
  eq(hi, lo, '强度不得改变时间结论')
  ok(lo !== 'active', '400 天无访问必须离开 active')
})

check(S5, 'S5-14', 'last_recalled_at 不参与生命周期锚点（否则自动召回会无限续命）', () => {
  const base = { created_at: iso(NOW - 200 * DAY), status: 'active', memory_strength: 1 }
  const a = rowToImplShape({ ...base })
  const b = rowToImplShape({ ...base, last_recalled_at: iso(NOW - DAY) })
  eq(lifecycleOf(b, NOW), lifecycleOf(a, NOW), '§5.7「last_recalled_at 不参与」')
  eq(lifecycleOf(a, NOW), 'dormant', '200 天无用户访问 → dormant')
})

check(S5, 'S5-15', 'last_user_accessed_at 参与生命周期锚点', () => {
  const row = rowToImplShape({
    created_at: iso(NOW - 300 * DAY), last_user_accessed_at: iso(NOW - 10 * DAY), status: 'active', memory_strength: 1,
  })
  eq(lifecycleOf(row, NOW), 'active', '§5.7 lifecycle_anchor = max(created_at, last_user_accessed_at, last_reinforced_at)')
})

check(S5, 'S5-16', 'last_reinforced_at 参与生命周期锚点', () => {
  const row = rowToImplShape({
    created_at: iso(NOW - 300 * DAY), last_reinforced_at: iso(NOW - 5 * DAY), status: 'active', memory_strength: 1,
  })
  eq(lifecycleOf(row, NOW), 'active', '§5.7 锚点含 last_reinforced_at')
})

check(S5, 'S5-17', '真实行：状态判定与文档参考实现一致（合成探针之外的真实分布）', () => {
  const rows = [...REAL_ROWS, ...LIVE_ROWS]
  ok(rows.length > 0, '需要有真实行')
  for (const r of rows) {
    const impl = lifecycleOf(rowToImplShape(r), NOW)
    const ref = refLifecycle(r, NOW)
    eq(impl, ref, `真实行 ${r.id}（${r.type}/${r.status}）`)
  }
})

check(S5, 'S5-18', '真实行（年龄加 400 天）必须推进出 active', () => {
  for (const r of REAL_ROWS.slice(0, 5)) {
    const aged = { ...r, created_at: iso(NOW - 400 * DAY) }
    const got = lifecycleOf(rowToImplShape(aged), NOW)
    ok(got !== 'active', `真实行 ${r.id} 加龄 400 天后仍为 active（§5.7 应 ≥180 天离开 active）`)
  }
})

check(S5, 'S5-19', '§11 memory.lifecycle 键集 = 三项，且废弃阈值不得复活', () => {
  const p = getParam('memory.lifecycle')
  setEq(Object.keys(p), ['dormantAfterDays', 'archiveAfterDays', 'restoreMaxItems'], '§11 memory.lifecycle')
  eq(p.dormantAfterDays, DOC_LC.dormantAfterDays, 'dormantAfterDays（§5.7 180）')
  eq(p.archiveAfterDays, DOC_LC.archiveAfterDays, 'archiveAfterDays（§5.7 90）')
  eq(p.restoreMaxItems, DOC_LC.restoreMaxItems, 'restoreMaxItems（§5.7 每次 ≤3 条）')
})

check(S5, 'S5-20', 'archiveBelow / dormantBelow 已废弃，不得出现在任何参数里', () => {
  for (const key of ['memory.decay', 'memory.lifecycle', 'memory.retrieval']) {
    const p = getParam(key)
    for (const banned of ['archiveBelow', 'dormantBelow']) {
      ok(!Object.prototype.hasOwnProperty.call(p, banned), `§5.7「废弃 ${banned}」：${key} 不得含该键`)
    }
  }
})

check(S5, 'S5-21', 'memory.decay 键集与 §11 + §5.3 一致（userAccessExtends 默认 false）', () => {
  const p = getParam('memory.decay')
  setEq(Object.keys(p), ['alpha', 'reviewDiscount', 'rFloor', 'normalThreshold', 'fuzzyThreshold', 'userAccessExtends'], '§11 memory.decay + §5.3 userAccessExtends')
  close(p.normalThreshold, DOC_TIER.normalMin, 'normalThreshold=.15')
  close(p.fuzzyThreshold, DOC_TIER.fuzzyBelow, 'fuzzyThreshold=.10')
  eq(p.userAccessExtends, false, '§5.3「memory.decay.userAccessExtends = false 第一版不启用」')
})

/**
 * 恢复调用：先用一个"应当成功"的调用确定签名（S5-22），之后拒绝路径才可信。
 * 否则"函数不存在"会被当成"拒绝了 4 条"——那是假通过。
 */
let RESTORE_SIG = null
function restoreInvoke(db, ids) {
  const fn = needFn(['restoreArchived', 'restoreMemories', 'restore', 'restoreMemory', 'restoreBatch'], '§5.7 archived→active')
  const variants = [[db, ids], [ids, db], [{ db, ids }], [db, { ids }]]
  if (RESTORE_SIG !== null) {
    try { return { ok: true, value: fn(...variants[RESTORE_SIG]) } } catch (e) { return { ok: false, error: e } }
  }
  let last = null
  for (let i = 0; i < variants.length; i++) {
    try {
      const value = fn(...variants[i])
      RESTORE_SIG = i
      return { ok: true, value }
    } catch (e) { last = e }
  }
  fail(`restore 签名不匹配：${last ? last.message : '未返回'}`, 'contract')
}
const restoreRefused = (db, ids) => {
  const r = restoreInvoke(db, ids)
  if (!r.ok) return true
  const v = r.value
  return v === undefined || v === null || v === false || v.ok === false || v.refused === true || v.restored === 0
}

function mkRestoreDb() {
  const db = newDb()
  const ids = []
  for (const i of [1, 2, 3]) {
    const id = `arch-${i}`
    insertMemory(db, { id, status: 'archived', createdAt: iso(NOW - 400 * DAY), detail: `正文${i}` })
    ids.push(id)
  }
  insertMemory(db, { id: 'del-1', status: 'deleted', createdAt: iso(NOW - 400 * DAY) })
  return { db, ids }
}

check(S5, 'S5-22', '显式恢复 ≤3 条：3 条应成功并落到 active', () => {
  const { db, ids } = mkRestoreDb()
  const r = restoreInvoke(db, ids)
  ok(r.ok, `§5.7 archived → active：恢复 3 条不得抛错（${r.error?.message}）`)
  for (const id of ids) {
    eq(db.prepare('SELECT status FROM memories WHERE id=?').get(id).status, 'active', `§5.7 archived → active（${id}）`)
  }
  db.close()
})

check(S5, 'S5-23', '显式恢复每次 ≤3 条：4 条必须被拒（且不改状态）', () => {
  const { db, ids } = mkRestoreDb()
  insertMemory(db, { id: 'arch-4', status: 'archived', createdAt: iso(NOW - 400 * DAY) })
  const four = [...ids, 'arch-4']
  ok(restoreRefused(db, four), `§5.7「每次 ≤${DOC_LC.restoreMaxItems} 条」：4 条必须被拒`)
  for (const id of four) eq(db.prepare('SELECT status FROM memories WHERE id=?').get(id).status, 'archived', `被拒后 ${id} 应保持 archived`)
  db.close()
})

check(S5, 'S5-24', '恢复必须写审计（audit_logs）', () => {
  const { db, ids } = mkRestoreDb()
  const before = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c
  const r = restoreInvoke(db, ids)
  ok(r.ok, `恢复调用失败：${r.error?.message}`)
  const after = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c
  ok(after > before, `§5.7「archived → active：显式恢复操作，每次 ≤3 条，写审计」（${before} → ${after}）`)
  db.close()
})

check(S5, 'S5-25', '恢复不得作用于 deleted（deleted 只能走 §10.4 删除作业）', () => {
  const { db } = mkRestoreDb()
  ok(restoreRefused(db, ['del-1']), '§4.5「deleted 必须走 §10.4 的删除作业」')
  eq(db.prepare("SELECT status FROM memories WHERE id='del-1'").get().status, 'deleted', '状态不得被改')
  db.close()
})

/** §5.7 生命周期**作业**（真库路径，不是纯函数）：把到期记录推进一档并写 dormant_since */
function applyLifecycleRun(db, nowMs) {
  const fn = needFn(['applyLifecycle', 'runLifecycleJob', 'lifecycleJob', 'advanceLifecycle'], '§5.7 生命周期作业')
  return tryCall(fn, [
    [db, nowMs],
    [db, nowMs, {}],
    [db, { now: nowMs }],
    [{ db, nowMs }],
  ], (x) => x !== undefined) || {}
}
const statusOf = (db, id) => db.prepare('SELECT status FROM memories WHERE id=?').get(id)?.status
const dormantSinceOf = (db, id) => db.prepare('SELECT dormant_since v FROM memories WHERE id=?').get(id)?.v

check(S5, 'S5-26', '作业按 dormant_since 计龄：created_at 400 天 / 进 dormant 仅 10 天 → 仍 dormant', () => {
  // 变异体用 created_at 算 90 天 → 400 ≥ 90 会误归档。
  const db = newDb()
  insertMemory(db, { id: 'd-young', status: 'dormant', createdAt: iso(NOW - 400 * DAY), dormantSince: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'd-old', status: 'dormant', createdAt: iso(NOW - 400 * DAY), dormantSince: iso(NOW - 100 * DAY) })
  const r = applyLifecycleRun(db, NOW)
  eq(statusOf(db, 'd-young'), 'dormant', '§5.7「dormant → archived：进入 dormant 后再 ≥90 天」，起点只能是 dormant_since')
  ok(!(r.toArchived || []).includes('d-young'), '不得把 d-young 计入 toArchived')
  // 反例控制：真满 100 天的必须归档，否则说明作业根本没跑（判据会退化成恒真）
  eq(statusOf(db, 'd-old'), 'archived', 'dormant_since 100 天前 → 必须 archived（证明作业确实在推进）')
  db.close()
})

check(S5, 'S5-27', '90 天边界含等号：dormant_since 恰 90 天前 → 必须 archived', () => {
  const db = newDb()
  insertMemory(db, { id: 'exact90', status: 'dormant', createdAt: iso(NOW - 500 * DAY), dormantSince: iso(NOW - DOC_LC.archiveAfterDays * DAY) })
  insertMemory(db, { id: 'just89', status: 'dormant', createdAt: iso(NOW - 500 * DAY), dormantSince: iso(NOW - (DOC_LC.archiveAfterDays - 1) * DAY) })
  applyLifecycleRun(db, NOW)
  eq(statusOf(db, 'exact90'), 'archived', `§5.7「再 ≥${DOC_LC.archiveAfterDays} 天」——含等号，90 天整点必须归档（写成 > 会漏）`)
  eq(statusOf(db, 'just89'), 'dormant', `89 天必须仍是 dormant（边界不得下移）`)
  db.close()
})

check(S5, 'S5-28', '作业的 180 天锚点必须含 last_user_accessed_at（与 §5.7 公式、与 lifecycleState 一致）', () => {
  // §5.7：lifecycle_anchor = max(created_at, last_user_accessed_at, last_reinforced_at)
  // 用户 5 天前刚看过、但创建于 200 天前 → 在 active 状态下不得被作业推进成 dormant。
  const db = newDb()
  insertMemory(db, {
    id: 'viewed-recently', status: 'active',
    createdAt: iso(NOW - 200 * DAY), lastUserAccessedAt: iso(NOW - 5 * DAY),
  })
  insertMemory(db, {
    id: 'untouched', status: 'active',
    createdAt: iso(NOW - 200 * DAY),
  })
  // 先与纯函数对齐（同一个锚点定义，两处结论必须一致）
  const pure = lifecycleOf(rowToImplShape({
    id: 'viewed-recently', status: 'active', created_at: iso(NOW - 200 * DAY),
    last_user_accessed_at: iso(NOW - 5 * DAY), memory_strength: 1,
  }), NOW)
  eq(pure, 'active', '（前置）lifecycleState 认为用户 5 天前看过 → active')
  applyLifecycleRun(db, NOW)
  eq(statusOf(db, 'untouched'), 'dormant', '200 天无人碰过 → dormant（正例控制）')
  eq(statusOf(db, 'viewed-recently'), 'active', '§5.7 锚点含 last_user_accessed_at：刚看过的不得被作业沉掉')
  db.close()
})

check(S5, 'S5-29', '锚点的第三支：created 200 天 / last_reinforced_at 5 天前 → 仍 active', () => {
  // 锚点是三项 max，漏掉 last_reinforced_at 这一支时，"5 天前被强化过"的记忆会被误沉。
  const db = newDb()
  insertMemory(db, {
    id: 'reinforced-recently', status: 'active',
    createdAt: iso(NOW - 200 * DAY), lastReinforcedAt: iso(NOW - 5 * DAY),
  })
  applyLifecycleRun(db, NOW)
  eq(statusOf(db, 'reinforced-recently'), 'active',
    '§5.7 lifecycle_anchor = max(created_at, last_user_accessed_at, last_reinforced_at)')
  db.close()
})

check(S5, 'S5-30', '反向控制：同一条但 last_reinforced_at 也是 200 天前 → 必须 dormant', () => {
  // 证明 S5-29 不是"作业根本不会沉"造成的恒真。
  const db = newDb()
  insertMemory(db, {
    id: 'reinforced-long-ago', status: 'active',
    createdAt: iso(NOW - 200 * DAY), lastReinforcedAt: iso(NOW - 200 * DAY),
  })
  applyLifecycleRun(db, NOW)
  eq(statusOf(db, 'reinforced-long-ago'), 'dormant', '三项都旧 → 超过 180 天必须沉（作业确实在推进）')
  db.close()
})

check(S5, 'S5-31', '锚点三支齐全：access 与 reinforced 都新、created 很旧 → 仍 active', () => {
  const db = newDb()
  // ① 两支都新
  insertMemory(db, {
    id: 'both-fresh', status: 'active',
    createdAt: iso(NOW - 300 * DAY),
    lastUserAccessedAt: iso(NOW - 3 * DAY), lastReinforcedAt: iso(NOW - 7 * DAY),
  })
  // ② 只 access 新、reinforced 旧 → 也必须 active（max 取最新那支即可）
  insertMemory(db, {
    id: 'access-fresh', status: 'active',
    createdAt: iso(NOW - 300 * DAY),
    lastUserAccessedAt: iso(NOW - 3 * DAY), lastReinforcedAt: iso(NOW - 300 * DAY),
  })
  // ③ 只 reinforced 新、access 旧 → 也必须 active
  insertMemory(db, {
    id: 'reinforced-fresh', status: 'active',
    createdAt: iso(NOW - 300 * DAY),
    lastUserAccessedAt: iso(NOW - 300 * DAY), lastReinforcedAt: iso(NOW - 3 * DAY),
  })
  applyLifecycleRun(db, NOW)
  for (const id of ['both-fresh', 'access-fresh', 'reinforced-fresh']) {
    eq(statusOf(db, id), 'active', `§5.7 锚点取三项 max：${id} 有任一新鲜支就不该沉`)
  }
  db.close()
})

check(S5, 'S5-32', 'restore 的返回值 == 库（恢复集合、状态、审计、事件四处对齐）', () => {
  const { db, ids } = mkRestoreDb()
  const auditBefore = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c
  const evBefore = db.prepare("SELECT COUNT(*) c FROM memory_events WHERE kind='restored'").get().c
  const r = restoreInvoke(db, ids)
  ok(r.ok, `恢复调用失败：${r.error?.message}`)
  const ret = r.value || {}
  // ⓪ 返回体键集必须精确（多带 debug/count/cacheKey 之类会污染调用方契约）
  eq(Object.keys(ret).sort().join(','), 'ok,restored',
    '§5.7 restore 返回体键集；确需扩展返回体时，请同步改本行并通知判据作者（精确键集是有意为之）')
  // ① 返回的 restored 集合 == 实际恢复的行（数组相等：内容 + 次数，重复要红）
  ok(Array.isArray(ret.restored), `§5.7 restore 应返回 {ok, restored:[ids]}，实得 ${fmt(ret)}`)
  arrEq(ret.restored, ids, '返回值里的 restored 必须与传入的 id 逐一对上（同一 id 恢复两次要红）')
  allStrings(ret.restored, 'restored 元素')
  // ② 库里确实变 active（返回 true 但没写库 → 红）
  for (const id of ids) eq(statusOf(db, id), 'active', `返回值声称恢复，库里必须真的是 active（${id}）`)
  // ③ 审计条数 == 恢复条数（§5.7「写审计」）
  const auditAfter = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c
  eq(auditAfter - auditBefore, ids.length, '§5.7 每条恢复写一条审计；返回条数与审计条数必须一致')
  // ④ 事件史里有对应的 restored 事件（§5.8.5 回放要能重建"恢复"）
  const evAfter = db.prepare("SELECT COUNT(*) c FROM memory_events WHERE kind='restored'").get().c
  eq(evAfter - evBefore, ids.length, '§5.8.5「生命周期转换（含恢复）」必须可从事件史重建')
  db.close()
})

check(S5, 'S5-33', 'applyLifecycle 的返回值 == 库（两个数组各自集合相等 + 每次迁移都写 status 事件）', () => {
  // 夹具：3 条该沉、2 条该归档、1 条 active 不该动、1 条 dormant 未满 90 天不该动、1 条早已 archived 不该重报。
  const db = newDb()
  const due = ['d1', 'd2', 'd3']
  const arch = ['a1', 'a2']
  for (const id of due) insertMemory(db, { id, status: 'active', createdAt: iso(NOW - 200 * DAY) })
  for (const id of arch) insertMemory(db, { id, status: 'dormant', createdAt: iso(NOW - 500 * DAY), dormantSince: iso(NOW - 100 * DAY) })
  insertMemory(db, { id: 'keep-active', status: 'active', createdAt: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'keep-dormant', status: 'dormant', createdAt: iso(NOW - 300 * DAY), dormantSince: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'pre-archived', status: 'archived', createdAt: iso(NOW - 600 * DAY) })

  const ret = applyLifecycleRun(db, NOW)

  // ⓪ 返回体键集精确（多带 debug/moved/count 之类会污染调用方契约）
  eq(Object.keys(ret).sort().join(','), 'toArchived,toDormant',
    '§5.7 作业返回体键集；确需扩展时请同步改本行并通知判据作者（精确键集是有意为之）')

  // ① 两个数组都必须存在且各自对账（只报对一半也要红）
  ok(Array.isArray(ret.toDormant), `§5.7 作业应返回 {toDormant,toArchived}，实得 ${fmt(ret)}`)
  ok(Array.isArray(ret.toArchived), '§5.7 作业应返回 {toDormant,toArchived} 两个数组')
  setEq(ret.toDormant, due, '（保留：集合层面）toDormant 与实际迁到 dormant 的行一致')
  // 数组相等：**内容 + 次数**都要对（[d1,d1,d2,d3] 与 [d1,d2,d3] 集合相等，但调用方会重复处理）
  arrEq(ret.toDormant, due, 'toDormant 必须逐元素相等且无重复')
  arrEq(ret.toArchived, arch, 'toArchived 必须逐元素相等且无重复（既有 archived 不得重报）')
  allStrings(ret.toDormant, 'toDormant 元素')
  allStrings(ret.toArchived, 'toArchived 元素')

  // ② 库里逐行核对（返回值说迁了，库里就必须真的迁了，反之亦然）
  for (const id of due) {
    eq(statusOf(db, id), 'dormant', `返回值声称沉了，库里必须真的是 dormant（${id}）`)
    eq(String(dormantSinceOf(db, id)), iso(NOW), `进入 dormant 必须写入 dormant_since = 本次时间（${id}）`)
  }
  for (const id of arch) eq(statusOf(db, id), 'archived', `返回值声称归档了，库里必须真的是 archived（${id}）`)
  eq(statusOf(db, 'keep-active'), 'active', '10 天前的 active 不该动')
  eq(statusOf(db, 'keep-dormant'), 'dormant', '进 dormant 才 10 天的不该归档')
  eq(String(dormantSinceOf(db, 'keep-dormant')), iso(NOW - 10 * DAY), '未迁移的行不得被改写 dormant_since')
  eq(statusOf(db, 'pre-archived'), 'archived', '既有 archived 保持不动')

  // ③ 每次迁移都要写一条 status 事件（§5.8.5 回放要用；"改库 + 写事件"两处都要对账）
  const evs = db.prepare("SELECT payload FROM memory_events WHERE kind='status'").all()
    .map((r) => { try { return JSON.parse(r.payload) } catch { return null } })
  eq(evs.filter((p) => p && p.from === 'active' && p.to === 'dormant').length, due.length,
    '每条 active→dormant 必须写一条 status 事件（含 from/to）')
  eq(evs.filter((p) => p && p.from === 'dormant' && p.to === 'archived').length, arch.length,
    '每条 dormant→archived 必须写一条 status 事件（含 from/to）')
  db.close()
})

check(S5, 'S5-34', '反向控制：没有任何行到期时两个数组都为空，且库一行没变、一条事件没写', () => {
  const db = newDb()
  insertMemory(db, { id: 'fresh-active', status: 'active', createdAt: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'fresh-dormant', status: 'dormant', createdAt: iso(NOW - 200 * DAY), dormantSince: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'old-archived', status: 'archived', createdAt: iso(NOW - 900 * DAY) })
  insertMemory(db, { id: 'candidate-row', status: 'candidate', createdAt: iso(NOW - 900 * DAY) })
  const evBefore = db.prepare('SELECT COUNT(*) c FROM memory_events').get().c

  const ret = applyLifecycleRun(db, NOW)

  ok(Array.isArray(ret.toDormant) && ret.toDormant.length === 0, `无到期 → toDormant 必须为空数组，实得 ${fmt(ret.toDormant)}`)
  ok(Array.isArray(ret.toArchived) && ret.toArchived.length === 0, `无到期 → toArchived 必须为空数组，实得 ${fmt(ret.toArchived)}`)
  eq(statusOf(db, 'fresh-active'), 'active', '未满 180 天')
  eq(statusOf(db, 'fresh-dormant'), 'dormant', '未满 90 天')
  eq(statusOf(db, 'old-archived'), 'archived', 'archived 是终点，不得再动')
  eq(statusOf(db, 'candidate-row'), 'candidate', '§10.3 candidate 不参与生命周期推进')
  eq(db.prepare('SELECT COUNT(*) c FROM memory_events').get().c, evBefore, '没有迁移就不该写事件')
  db.close()
})

// ════════════════════════════════════════════════════════════ 10. S6 §5.8 时间语义与回放
const S6 = 'S6 §5.8 时间语义'
const T = '2026-03-01T00:00:00.000Z'
const EVENTS = [
  { id: 'e1', memoryId: 'm1', memory_id: 'm1', kind: 'created', at: '2026-02-01T00:00:00.000Z', seq: 5 },
  { id: 'e2', memoryId: 'm1', memory_id: 'm1', kind: 'reinforced', at: T, seq: 3 },
  { id: 'e3', memoryId: 'm1', memory_id: 'm1', kind: 'status', at: T, seq: 1 },
  { id: 'e4', memoryId: 'm1', memory_id: 'm1', kind: 'restored', at: '2026-03-02T00:00:00.000Z', seq: 0 },
  { id: 'e5', memoryId: 'm1', memory_id: 'm1', kind: 'corrected', at: '2026-02-28T23:59:59.999Z', seq: 9 },
]

function eventsUpTo(evts, t) {
  const fn = needFn(['eventsUpTo', 'selectEvents', 'replayEvents', 'eventsUpToT', 'eventsAtOrBefore', 'eventsUntil'], '§5.8.2')
  const r = tryCall(fn, [[evts, t], [{ events: evts, T: t }], [{ events: evts, t }]], (x) => Array.isArray(x))
  return r.map((e) => (typeof e === 'string' ? e : e.id ?? e.eventId))
}

check(S6, 'S6-01', '只允许 event_time ≤ T 的事件（T 之后的一律排除）', () => {
  const ids = eventsUpTo(EVENTS, T)
  ok(!ids.includes('e4'), '§5.8.2-1：T 之后的事件不得参与')
  ok(ids.includes('e3') && ids.includes('e2'), '§5.8.2-1：event_time = T 的事件必须包含（含等号）')
})

check(S6, 'S6-02', '同一时刻按 seq 定序（不依赖时间戳精度/返回顺序）', () => {
  const ids = eventsUpTo(EVENTS, T)
  ok(ids.indexOf('e3') < ids.indexOf('e2'), '§5.8.2-2：同一 T 下 seq=1 必须在 seq=3 之前')
})

check(S6, 'S6-03', '整体按 (event_time, seq) 升序', () => {
  const ids = eventsUpTo(EVENTS, T)
  eq(ids.join(','), 'e1,e5,e3,e2', '§5.8.6-2「按 (event_time, seq) 排序重建」')
})

check(S6, 'S6-04', '打乱输入顺序后结果不变（R26：不得依赖数据库返回顺序）', () => {
  const a = eventsUpTo(EVENTS, T).join(',')
  const b = eventsUpTo([EVENTS[3], EVENTS[1], EVENTS[4], EVENTS[0], EVENTS[2]], T).join(',')
  eq(b, a, '§5.8.2-2 确定性')
})

check(S6, 'S6-05', '事件筛选不得就地修改入参', () => {
  const copy = JSON.parse(JSON.stringify(EVENTS))
  eventsUpTo(EVENTS, T)
  eq(JSON.stringify(EVENTS), JSON.stringify(copy), '纯函数不得改调用方数据')
})

function visibleAt(row, t) {
  const fn = needFn(['visibleAt', 'existsAt', 'availableAt', 'isExistentAt', 'existedAt'], '§5.8.2-4')
  const r = tryCall(fn, [[row, t], [{ memory: row, T: t }], [{ memory: row, at: t }]], (x) => typeof x === 'boolean')
  return r
}

check(S6, 'S6-06', 'created_at > T 的记录在 T 时刻"尚不存在"', () => {
  const row = rowToImplShape({ created_at: '2026-03-01T00:00:00.001Z', status: 'active' })
  eq(visibleAt(row, T), false, '§5.8.2-4')
})

check(S6, 'S6-07', 'created_at = T 时已存在（含等号）', () => {
  eq(visibleAt(rowToImplShape({ created_at: T, status: 'active' }), T), true, '§5.8.2-4 边界')
})

check(S6, 'S6-08', 'occurred_at 不得替代 created_at（§5.8.1）', () => {
  const row = { ...rowToImplShape({ created_at: '2026-02-01T00:00:00.000Z', status: 'active' }), occurred_at: '2026-04-01T00:00:00.000Z', occurredAt: '2026-04-01T00:00:00.000Z' }
  eq(visibleAt(row, T), true, '§5.8.1「occurred_at 不得自动替代 created_at」')
})

function stateAtOf(memory, events, t) {
  const fn = needFn(['stateAt', 'replayState', 'statusAt', 'rebuildState', 'replayStatus', 'stateAtT'], '§5.8.5')
  const r = tryCall(fn, [[{ memory, events }, t], [memory, events, t], [{ memory, events, T: t }]], (x) => x !== undefined)
  if (r === null || r === undefined) return { status: null, incomplete: null }
  if (typeof r === 'string') return { status: r, incomplete: null }
  const incomplete = r.historyIncomplete ?? r.history_incomplete ?? (typeof r.historyComplete === 'boolean' ? !r.historyComplete : null)
  return { status: r.status ?? r.state ?? r.value ?? null, incomplete }
}

check(S6, 'S6-09', '用事件史重建 T 时刻状态（不是当前状态）', () => {
  const memory = rowToImplShape({ created_at: iso(Date.parse(T) - 30 * DAY), status: 'archived' })
  const events = [
    { id: 'a', kind: 'created', at: iso(Date.parse(T) - 30 * DAY), seq: 1 },
    { id: 'b', kind: 'status', at: iso(Date.parse(T) - 5 * DAY), seq: 2, payload: JSON.stringify({ to: 'dormant' }) },
    { id: 'c', kind: 'status', at: iso(Date.parse(T) + 5 * DAY), seq: 3, payload: JSON.stringify({ to: 'archived' }) },
  ]
  const r = stateAtOf(memory, events, T)
  eq(r.status, 'dormant', '§5.8.5：T 时刻应为 dormant（当前 archived、T 后的事件不得生效）')
})

check(S6, 'S6-10', '事件缺失时标 history_incomplete，且不得用当前状态反推历史', () => {
  const memory = rowToImplShape({ created_at: iso(Date.parse(T) - 30 * DAY), status: 'archived' })
  const r = stateAtOf(memory, [], T)
  eq(r.incomplete, true, '§5.8.5「无法重建的标 history_incomplete」')
  ok(r.status === null || r.status === undefined || ['unknown', 'incomplete'].includes(r.status),
    `§5.8.5「不得用当前状态反推历史状态」，实得 ${fmt(r.status)}`)
})

check(S6, 'S6-11', '回放不得执行生命周期状态转换（simulate=false）', () => {
  // 若回放"跑当前算法"，一条 400 天前的 active 记忆会被算成 dormant/archived；
  // 但事件史里只有一条 created，没有状态事件 → 仍应为 active 或标 incomplete，不能凭空转换。
  const memory = rowToImplShape({ created_at: iso(Date.parse(T) - 400 * DAY), status: 'active' })
  const r = stateAtOf(memory, [{ id: 'a', kind: 'created', at: iso(Date.parse(T) - 400 * DAY), seq: 1 }], T)
  ok(!['dormant', 'archived'].includes(r.status), `§5.8.6-3「不重新执行当前转换算法」，实得 ${fmt(r.status)}`)
})

check(S6, 'S6-12', '两个独立参数：replay_lifecycle_events / simulate_lifecycle_transitions', () => {
  eq(DOC_RP.replay_lifecycle_events, true, '（文档解析自检）实验 B = true')
  eq(DOC_RP.simulate_lifecycle_transitions, false, '（文档解析自检）实验 B = false')
  const p = getParam('evaluation.common')
  eq(p.replay_lifecycle_events, true, '§11 evaluation.common')
  eq(p.simulate_lifecycle_transitions, false, '§11 evaluation.common')
})

check(S6, 'S6-13', '不得合并成单个布尔量（代码里不得出现 lifecycle_transitions_enabled）', () => {
  const p = getParam('evaluation.common')
  for (const k of Object.keys(p)) {
    ok(!/lifecycle_transitions_enabled/.test(k), `§5.8.6「不得用一个布尔值表达」，参数出现 ${k}`)
  }
  const bad = []
  for (const f of CORE_FILES) {
    const src = fs.readFileSync(path.join(CORE, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
    if (/lifecycle_transitions_enabled/.test(src)) bad.push(f)
  }
  ok(bad.length === 0, `§5.8.6 拆成两个独立参数；代码里仍出现单布尔名：${bad.join(',')}`)
})

check(S6, 'S6-14', '回放期间不得更新访问时间（update_access_on_recall=false）', () => {
  eq(getParam('evaluation.common').update_access_on_recall, false, '§11 evaluation.common')
})

check(S6, 'S6-15', 'memory_events 列与 §5.8.5 完全一致（多一列少一列都红）', () => {
  const db = newDb()
  const cols = db.prepare('PRAGMA table_info(memory_events)').all().map((c) => c.name)
  setEq(cols, DOC_EVCOLS, '§5.8.5 memory_events(id, memory_id, kind, at, seq, payload)')
  db.close()
})

check(S6, 'S6-16', 'memory_events.seq 必须单调可定序（NOT NULL 整数）', () => {
  const db = newDb()
  let rejected = false
  try {
    db.prepare("INSERT INTO memory_events (id, memory_id, kind, at, seq) VALUES ('x','m','created','2026-01-01T00:00:00Z',NULL)").run()
  } catch { rejected = true }
  ok(rejected, '§5.8.2-2「按事件序号（单调递增）确定先后」：seq 不得为空')
  db.close()
})

const KIND_ALIASES = {
  created: ['created', 'create', 'encoded', 'memory.created'],
  reinforced: ['reinforced', 'reinforce', 'accessed', 'access', 'consolidated'],
  corrected: ['corrected', 'correct', 'superseded', 'supersede'],
  status: ['status', 'status_changed', 'lifecycle', 'dormant', 'archived'],
  restored: ['restored', 'restore'],
}

check(S6, 'S6-17', 'memory_events.kind 的取值必须显式声明（文档未定义名字 → 自设须登记）', () => {
  const declared = declaredEventKinds()
  ok(declared.length > 0, '§5.8.5 只给出事件语义（创建/强化/纠正/状态转换），kind 字符串属实现自设：必须有 CHECK 或在 registry 登记')
  // 导出侧同样查重：EVENT_KINDS 是 recordEvent 的允许集，重复会让"允许集"看起来比实际大
  const exported = resolveVal(['EVENT_KINDS'])
  if (exported !== undefined) noDupEnums({ EVENT_KINDS: exported })
})

check(S6, 'S6-18', 'kind 覆盖文档要求的四类事件（创建/访问·强化/纠正/生命周期转换含恢复）', () => {
  const declared = declaredEventKinds()
  ok(declared.length > 0, '（前置：kind 未声明）')
  for (const [cat, aliases] of Object.entries(KIND_ALIASES)) {
    ok(declared.some((k) => aliases.includes(String(k))), `§5.8.5 事件类别「${cat}」缺对应 kind（已声明：[${declared.join(',')}]）`)
  }
})

function declaredEventKinds() {
  // ① DDL 的 CHECK（解析 schema.sql，避免依赖 sqlite 反射限制）
  const m = /CREATE TABLE IF NOT EXISTS memory_events[\s\S]*?\)\s*;/.exec(SCHEMA_SQL)
  if (m) {
    const check = /kind\s+TEXT[^\n]*CHECK\s*\(\s*kind\s+IN\s*\(([^)]*)\)/i.exec(m[0])
    if (check) return check[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''))
  }
  // ② registry 的 ENUM_OWN
  const reg = SYMBOLS.get('ENUM_OWN')?.[0]?.value
  if (Array.isArray(reg)) {
    const e = reg.find((x) => x.table === 'memory_events' && x.column === 'kind')
    if (e && Array.isArray(e.values)) return e.values
  }
  return []
}

check(S6, 'S6-19', 'access_log 记录足以重建"访问"事件（at + actor + access_source）', () => {
  const db = newDb()
  const cols = db.prepare('PRAGMA table_info(access_log)').all().map((c) => c.name)
  for (const need of ['memory_id', 'actor', 'access_source', 'at']) {
    ok(cols.includes(need), `§5.8.5 要求可重建「访问/强化」：access_log 缺 ${need}`)
  }
  db.close()
})

check(S6, 'S6-20', '真实行时间戳可作为事件时间参与回放筛选', () => {
  const fn = needFn(['eventsUpTo', 'selectEvents', 'replayEvents', 'eventsUpToT', 'eventsAtOrBefore', 'eventsUntil'], '§5.8.2')
  const evts = REAL_ROWS.map((r, i) => ({ id: `r${i}`, kind: 'created', at: r.created_at, seq: i }))
  const t = REAL_ROWS[REAL_ROWS.length - 1].created_at
  const ids = tryCall(fn, [[evts, t], [{ events: evts, T: t }], [{ events: evts, t }]], (x) => Array.isArray(x))
    .map((e) => (typeof e === 'string' ? e : e.id))
  ok(ids.includes(`r${REAL_ROWS.length - 1}`), 'created_at = T 的真实行事件必须入选')
  for (let i = 0; i < REAL_ROWS.length; i++) {
    const at = REAL_ROWS[i].created_at
    if (Date.parse(at) > Date.parse(t)) ok(!ids.includes(`r${i}`), `T 之后的真实行事件 r${i} 不得入选`)
  }
})

check(S6, 'S6-22', 'eventsUpTo 结果不得重复；同一时刻的 seq 必须严格递增', () => {
  // 重复元素 = 重放时同一事件执行两次（重复写库/重复计审计），集合比较看不出来。
  const fn = needFn(['eventsUpTo', 'selectEvents', 'replayEvents', 'eventsUpToT', 'eventsAtOrBefore', 'eventsUntil'], '§5.8.2')
  const out = tryCall(fn, [[EVENTS, T], [{ events: EVENTS, T }], [{ events: EVENTS, t: T }]], (x) => Array.isArray(x))
  const ids = out.map((e) => (typeof e === 'string' ? e : (e.id ?? e.eventId)))
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
  ok(dup.length === 0, `结果含重复事件 [${[...new Set(dup)].join(',')}]（重放会被执行两次）`)
  eq(new Set(ids).size, ids.length, 'id 必须唯一')
  eq(ids.length, 4, 'T 之前恰 4 条事件（不得多、不得少）')
  const byAt = new Map()
  for (const e of out) {
    if (typeof e === 'string') continue
    const k = String(e.at ?? e.event_time ?? e.eventTime)
    if (!byAt.has(k)) byAt.set(k, [])
    byAt.get(k).push(Number(e.seq))
  }
  for (const [k, seqs] of byAt) {
    for (let i = 1; i < seqs.length; i++) {
      ok(seqs[i] > seqs[i - 1], `同一时刻 ${k} 的 seq 必须严格递增，实得 [${seqs.join(',')}]`)
    }
  }
})

check(S6, 'S6-21', 'recordEvent 的返回值 == 库（id/kind/at/seq 逐值对账 + seq 单调 + 未登记 kind 拒收）', () => {
  const fn = needFn(['recordEvent', 'appendEvent', 'writeEvent', 'logEvent'], '§5.8.5 事件写入')
  const db = newDb()
  insertMemory(db, { id: 'm-ev', createdAt: iso(NOW - 10 * DAY) })
  const at = iso(NOW - DAY)
  const ret = tryCall(fn, [
    [db, { memoryId: 'm-ev', kind: 'status', at, payload: { from: 'active', to: 'dormant' } }],
    [{ db, memoryId: 'm-ev', kind: 'status', at }],
  ], (x) => x && typeof x === 'object')
  const row = db.prepare('SELECT * FROM memory_events WHERE id=?').get(ret.id)
  ok(row, `返回值里的 id=${fmt(ret.id)} 必须能在库里查到（返回值 == 库）`)
  eq(row.memory_id, 'm-ev', '库里 memory_id')
  eq(row.kind, ret.kind, '库里 kind 与返回一致')
  eq(String(row.at), String(ret.at), '库里 at 与返回一致（事件时间即逻辑时钟）')
  eq(Number(row.seq), Number(ret.seq), '库里 seq 与返回一致')
  eq(String(row.at), at, '写入的 at 必须是调用方给的逻辑时间，不得换墙钟')

  const second = tryCall(fn, [[db, { memoryId: 'm-ev', kind: 'reinforced', at: iso(NOW) }], [{ db, memoryId: 'm-ev', kind: 'reinforced', at: iso(NOW) }]], (x) => x && typeof x === 'object')
  ok(Number(second.seq) > Number(ret.seq), `§5.8.2-2 seq 必须单调递增（${fmt(ret.seq)} → ${fmt(second.seq)}）`)

  let rejected = false
  try { tryCall(fn, [[db, { memoryId: 'm-ev', kind: 'not-a-kind', at: iso(NOW) }]], () => true) } catch { rejected = true }
  ok(rejected, '§5.8.5 只允许已登记的事件类别；未登记 kind 必须拒收（否则事件史会被脏值污染）')
  db.close()
})

// ── Q7 + Q9（人类裁决，四态唯一口径）：重建状态必须**在返回值里**标明"这是近似" ──
// 「不能只靠注释说明，因为调用方可能只读取返回值」→ approximate / reason / historyIncomplete 是契约字段。
// Q9 定的四态（本段全覆盖）：
//   ① 完全没有事件日志                    → historyIncomplete:true,  approximate:true,  reason:'no_event_log'
//   ② 有 created 但无完整性证据           → historyIncomplete:true,  approximate:true,  reason:'history_incomplete'
//   ③ 有 created 且有**显式**完整性证据   → historyIncomplete:false, approximate:false, reason:无
//   ④ 有部分事件（created+status）但无证据 → historyIncomplete:true,  approximate:true,  reason:'history_incomplete'
// 核心：**created 存在 ≠ 历史完整**。完整性证据只有两种来源（且必须 event_time ≤ T）：
//   · 调用方声明 opts.completeness='verified'
//   · 事件流里有 kind='history_complete' 或 payload.complete===true
function stateAtRaw(memory, events, t, opts = null) {
  const fn = needFn(['stateAt', 'replayState', 'statusAt', 'rebuildState', 'replayStatus', 'stateAtT'], '§5.8.5')
  const variants = opts
    ? [[memory, events, t, opts], [{ memory, events, opts }, t], [{ memory, events, T: t, opts }]]
    : [[{ memory, events }, t], [memory, events, t], [{ memory, events, T: t }]]
  return tryCall(fn, variants, (x) => x && typeof x === 'object')
}
const q9Memory = (id, status = 'archived') => ({
  ...rowToImplShape({ created_at: iso(Date.parse(T) - 30 * DAY), status }), id,
})
const q9Ev = (id, memoryId, kind, atMs, seq, payload) => ({
  id, memoryId, memory_id: memoryId, kind, at: iso(atMs), seq, ...(payload === undefined ? {} : { payload }),
})

check(S6, 'S6-23', 'Q9①：完全没有事件日志 → approximate:true + reason:"no_event_log"', () => {
  const memory = q9Memory('m-q9a')
  const r = stateAtRaw(memory, [], T)
  eq(r.approximate, true, 'Q9①：无事件日志时必须标 approximate:true（改成 false 就是把近似当权威）')
  eq(r.reason, 'no_event_log', 'Q9①：reason 字面量必须是 no_event_log（调用方靠它分类）')
  eq(r.historyIncomplete, true, 'Q9①：historyIncomplete 必须 true（Q9 已统一，不再有"有日志就算完整"的旧口径）')
  ok(r.status === null || r.status === undefined || ['unknown', 'incomplete'].includes(r.status),
    `Q9①/§5.8.5「不得用当前状态反推历史」，实得 ${fmt(r.status)}`)
})

check(S6, 'S6-24', 'Q9③「完整」：必须有**显式**完整性证据（声明 / 水位 / payload.complete 三形态）', () => {
  const memory = q9Memory('m-q9c')
  const created = q9Ev('c1', 'm-q9c', 'created', Date.parse(T) - 30 * DAY, 1)
  // 证据来源 A：调用方显式声明
  const a = stateAtRaw(memory, [created], T, { completeness: 'verified' })
  eq(a.historyIncomplete, false, 'Q9③：显式声明完整 → historyIncomplete 必须 false')
  eq(a.approximate, false, 'Q9③：完整 → 不得再标近似（恒 true 的实现在此红）')
  ok(a.reason === null || a.reason === undefined, `Q9③：完整时 reason 必须为空，实得 ${fmt(a.reason)}`)
  ok(a.evidence !== null && a.evidence !== undefined, `P-6：complete=true 时 evidence 不得为空，实得 ${fmt(a.evidence)}`)
  // 证据来源 B：事件流里的水位标记（kind='history_complete'，event_time ≤ T）
  const wm = q9Ev('w1', 'm-q9c', 'history_complete', Date.parse(T) - 2 * DAY, 3)
  const b = stateAtRaw(memory, [created, wm], T)
  eq(b.historyIncomplete, false, 'Q9③：水位标记 ≤T → historyIncomplete 必须 false')
  eq(b.approximate, false, 'Q9③：水位标记同样是"完整"的证据，approximate 必须 false')
  ok(b.reason === null || b.reason === undefined, `Q9③：完整时 reason 为 null，实得 ${fmt(b.reason)}`)
  ok(b.evidence !== null && b.evidence !== undefined, `P-6：水位途径同样必须有 evidence，实得 ${fmt(b.evidence)}`)
  // 证据来源 C：payload.complete === true（Q9 括号里点名的另一种写法）
  const pc = q9Ev('pc1', 'm-q9c', 'status', Date.parse(T) - 1 * DAY, 4, JSON.stringify({ complete: true, to: 'dormant' }))
  const c = stateAtRaw(memory, [created, pc], T)
  eq(c.approximate, false, 'Q9③：payload.complete=true 也算显式证据（approximate 必须 false）')
  eq(c.historyIncomplete, false, 'Q9③：payload.complete=true → historyIncomplete 必须 false')
  ok(c.evidence !== null && c.evidence !== undefined, `P-6：payload.complete=true 也要给 evidence，实得 ${fmt(c.evidence)}`)
})

check(S6, 'S6-25', 'Q9②：只有 created、无完整性证据 → 仍是近似（created 存在 ≠ 历史完整）', () => {
  const memory = q9Memory('m-q9b') // 当前 status 故意是 archived
  const created = q9Ev('c2', 'm-q9b', 'created', Date.parse(T) - 30 * DAY, 1)
  const r = stateAtRaw(memory, [created], T)
  eq(r.historyIncomplete, true, 'Q9②：有 created 但无证据 → 必须仍标不完整')
  eq(r.approximate, true, 'Q9②：approximate 必须 true')
  eq(r.reason, 'history_incomplete', 'Q9②：reason 字面量必须是 history_incomplete')
  ok(r.status !== 'archived', `Q9②/§5.8.5：不得用当前 status(archived) 反推历史，实得 ${fmt(r.status)}`)
})

check(S6, 'S6-26', 'Q9④：有部分事件（created+status）但无证据 → 同样近似，但状态仍要重建', () => {
  const memory = q9Memory('m-q9d')
  const created = q9Ev('c3', 'm-q9d', 'created', Date.parse(T) - 30 * DAY, 1)
  const statusEv = q9Ev('s3', 'm-q9d', 'status', Date.parse(T) - 5 * DAY, 2, JSON.stringify({ to: 'dormant' }))
  const r = stateAtRaw(memory, [created, statusEv], T)
  eq(r.historyIncomplete, true, 'Q9④：断档 → historyIncomplete 必须 true')
  eq(r.approximate, true, 'Q9④：approximate 必须 true')
  eq(r.reason, 'history_incomplete', 'Q9④：reason 必须是 history_incomplete')
  eq(r.status, 'dormant', '近似 ≠ 不重建：事件里的状态转换仍要落到返回值（只是标明不可当权威）')
})

check(S6, 'S6-27', 'Q9③ 的边界：证据必须 event_time ≤ T（T 之后的水位标记不算数）', () => {
  const memory = q9Memory('m-q9e')
  const created = q9Ev('c4', 'm-q9e', 'created', Date.parse(T) - 30 * DAY, 1)
  const wmFuture = q9Ev('w4', 'm-q9e', 'history_complete', Date.parse(T) + 2 * DAY, 3)
  const r = stateAtRaw(memory, [created, wmFuture], T)
  eq(r.historyIncomplete, true, 'Q9③/§5.8.2-1：T 之后的完成标记不得用于 T 时刻判定')
  eq(r.approximate, true, '仍是近似')
  eq(r.reason, 'history_incomplete', 'reason 仍是 history_incomplete（不是 no_event_log）')
})

// ── P-6（人类裁决）：`evidence` 升格为**契约字段**，取值恒为 declared | watermark | null ──
// 关键一句：「缺少有效证据时，不得返回 historyIncomplete:false、approximate:false」
const EVIDENCE_ALLOWED = ['declared', 'watermark', null]

/** 四态夹具（与 Q9 表一一对应） */
function q9States() {
  const memory = q9Memory('m-p6')
  const created = q9Ev('p1', 'm-p6', 'created', Date.parse(T) - 30 * DAY, 1)
  const wm = q9Ev('p2', 'm-p6', 'history_complete', Date.parse(T) - 2 * DAY, 2)
  return {
    memory, created, wm,
    cases: [
      { name: '①无事件', events: [], opts: null, complete: false },
      { name: '②仅created', events: [created], opts: null, complete: false },
      { name: '③声明verified', events: [created], opts: { completeness: 'verified' }, complete: true },
      { name: '④水位watermark', events: [created, wm], opts: null, complete: true },
    ],
  }
}

check(S6, 'S6-28', 'P-6：historyCompleteness 的 evidence 恒在、取值受限、且必须与 complete 匹配', () => {
  const fn = needFn(['historyCompleteness', 'completenessOf', 'historyCompletenessOf'], 'P-6 / §5.8.5')
  const { memory, cases } = q9States()
  for (const c of cases) {
    const r = tryCall(fn, c.opts
      ? [[memory, c.events, c.opts], [memory, c.events]]
      : [[memory, c.events]], (x) => x && typeof x === 'object')
    ok(Object.prototype.hasOwnProperty.call(r, 'evidence'),
      `${c.name}：evidence 必须是**存在的字段**（undefined/缺键都不算，调用方读不到就当没有证据）`)
    ok(EVIDENCE_ALLOWED.includes(r.evidence),
      `${c.name}：evidence 只允许 declared | watermark | null，实得 ${fmt(r.evidence)}`)
    eq(r.complete, c.complete, `${c.name}：complete 判定`)
    // 裁决点名的匹配关系：完整 ⇒ 必须有有效证据来源
    if (c.complete) {
      ok(r.evidence === 'declared' || r.evidence === 'watermark',
        `${c.name}：complete=true ⇒ evidence 必为 declared/watermark（为 null 就是"没有证据却声称完整"）`)
    } else {
      eq(r.evidence, null, `${c.name}：complete=false ⇒ evidence 必须为 null（不得凭空造来源）`)
    }
  }
})

check(S6, 'S6-29', 'P-6：stateAt 的 evidence 与结论匹配，且两种证据来源可区分', () => {
  const { memory, created, wm } = q9States()
  const a = stateAtRaw(memory, [created], T, { completeness: 'verified' })
  const b = stateAtRaw(memory, [created, wm], T)
  // 来源可区分（同一夹具、不同证据途径）
  eq(a.evidence, 'declared', '声明途径：evidence 必须是 declared')
  eq(b.evidence, 'watermark', '水位途径：evidence 必须是 watermark')
  ok(a.evidence !== b.evidence, '两种证据来源必须可区分（否则调用方无法追溯为什么判完整）')
  eq(a.historyIncomplete, false, '声明途径：historyIncomplete 必须 false')
  eq(b.historyIncomplete, false, '水位途径：historyIncomplete 必须 false')
  // 结论 ⇒ 证据非空（裁决原文："缺少有效证据时不得判完整"）
  for (const [label, r] of [['声明', a], ['水位', b]]) {
    ok(r.evidence !== null && r.evidence !== undefined, `${label}：判为完整时 evidence 不得为 null`)
  }
  // 反向：判为不完整时必须没有"有效证据"，否则结论与证据自相矛盾
  for (const [label, events, opts] of [['无事件', [], null], ['仅created', [created], null]]) {
    const r = stateAtRaw(memory, events, T, opts)
    eq(r.historyIncomplete, true, `${label}：historyIncomplete 必须 true`)
    eq(r.evidence, null, `${label}：不完整时 evidence 必须为 null（非 null 会让调用方误以为有证据）`)
  }
})

check(S6, 'S6-30', 'P-6：replayStateAt 与 stateAt 的 evidence 必须逐例相同（口径唯一）', () => {
  const rFn = needFn(['replayStateAt', 'replayStatusAt', 'replayStateOf'], 'P-6 / §12 回放')
  const { memory, cases } = q9States()
  // replayStateAt 的 T 契约是**数值毫秒**（内部 replayAt 也是先用 timeOf(payload.now) 归一后再传），
  // 传 ISO 串会被它当作"所有事件都晚于 T"而静默返回 no_event_log —— 所以这里统一传数值，
  // 让两条路径比较的是同一件事（同一 T、同一事件集）。
  const Tms = Date.parse(T)
  const rows = []
  for (const c of cases) {
    const s = stateAtRaw(memory, c.events, Tms, c.opts)
    const rep = tryCall(rFn, [
      [memory, c.events, Tms, c.opts ?? {}],
      [memory, c.events, Tms],
      [{ memory, events: c.events, T: Tms, ...(c.opts ?? {}) }],
    ], (x) => x && typeof x === 'object')
    eq(rep.evidence, s.evidence, `${c.name}：replayStateAt 与 stateAt 的 evidence 必须一致`)
    eq(rep.history_incomplete === true, s.historyIncomplete === true, `${c.name}：两条路径的完整性结论也必须一致`)
    rows.push(`${c.name}=${fmt(s.evidence)}`)
  }
  ok(rows.length === 4, '四态都要比过')
  // 四种情形的 evidence 组合必须覆盖 {null, declared, watermark} 三类，否则"逐例相同"可能是两边同时错
  const seen = new Set(cases.map((c) => stateAtRaw(memory, c.events, Tms, c.opts).evidence))
  setEq([...seen].map((x) => String(x)), ['null', 'declared', 'watermark'], '四态合起来必须覆盖 null / declared / watermark')
})

/** §12 回放入口（T 的契约、opts 形态都有多种，统一在这里试） */
function replayAtRaw(memory, events, t, opts = null) {
  const fn = needFn(['replayStateAt', 'replayStatusAt', 'replayStateOf'], '§12 回放')
  return tryCall(fn, opts
    ? [[memory, events, t, opts], [{ memory, events, T: t, ...opts }], [memory, events, t]]
    : [[memory, events, t], [{ memory, events, T: t }]],
  (x) => x && typeof x === 'object')
}

check(S6, 'S6-31', 'T 的两种写法必须语义等价：数值毫秒与 ISO 串 → replayStateAt 逐字段相同', () => {
  const { memory, cases } = q9States()
  const Tms = Date.parse(T)
  const ISO_T = new Date(Tms).toISOString()
  const FIELDS = ['status', 'history_incomplete', 'approximate', 'evidence']
  let compared = 0
  for (const c of cases) {
    const num = replayAtRaw(memory, c.events, Tms, c.opts)
    const iso2 = replayAtRaw(memory, c.events, ISO_T, c.opts)
    for (const f of FIELDS) {
      eq(iso2[f], num[f], `${c.name}：${f} 在「数值 T」与「ISO T」下必须相同（T 未归一 → ISO 支会把事件全滤掉）`)
    }
    eq(iso2.reason ?? null, num.reason ?? null, `${c.name}：reason 也必须相同`)
    compared += 1
  }
  eq(compared, 4, '四态都要比过（只比一态会漏掉"过滤全空"的形态）')
  // 归一生效的反证：两个 T 写法必须都能看见 created（否则 ISO 那支必然落进 no_event_log）
  const createdOnly = q9States().created
  for (const [label, t] of [['数值', Tms], ['ISO', ISO_T]]) {
    const r = replayAtRaw(memory, [createdOnly], t)
    ok(r.reason !== 'no_event_log', `${label} T：必须能读到 created 事件（reason 实得 ${fmt(r.reason)}）`)
  }
})

check(S6, 'S6-32', '不可解析的 T 必须给出"明确的不存在"，不得静默变成 no_event_log', () => {
  // "错误答案"（把事件全滤掉 → no_event_log）与"明确的不存在"（created 晚于 T）必须能区分：
  // 前者会让调用方以为事件丢了，后者是可解释、可报给用户的结论。
  const { memory, created } = q9States()
  const r = replayAtRaw(memory, [created], 'not-a-time')
  eq(r.exists, false, 'T 无法解析 → 回落到 0，created > 0 ⇒ 该记忆在 T 时刻尚不存在')
  eq(r.reason, 'created_after_T', '§5.8.2-4：必须明确回 created_after_T（可解释的结论）')
  ok(r.reason !== 'no_event_log', '不得静默返回 no_event_log（那是"没有日志"，与"尚不存在"是两件事）')
  eq(r.status, null, '不存在时不得给出任何状态（更不得拿当前 status 冒充）')
})

// ════════════════════════════════════════════════════════════ 11. S7 §4.4 访问来源
const S7 = 'S7 §4.4 访问来源'

function updatesUserAccessOf(actor, source) {
  const fn = needFn(['updatesUserAccess', 'updatesLastUserAccessedAt', 'isUserAccess', 'shouldUpdateUserAccess'], '§4.4')
  return tryCall(fn, [[actor, source], [{ actor, accessSource: source, source }]], (x) => typeof x === 'boolean')
}

check(S7, 'S7-01', '§4.4 的 actor 四值与 access_source 六值与文档一致（双向）', () => {
  setEq(DOC_ACCESS.actors, ['user', 'agent', 'system', 'admin'], '（文档解析自检）actor')
  setEq(DOC_ACCESS.sources, ['auto_recall', 'explicit_query', 'user_detail_view', 'admin_view', 'timeline_view', 'eval_replay'], '（文档解析自检）access_source')
  setEq(V.values.ACTORS, DOC_ACCESS.actors, '§4.4 actor 取值')
  setEq(V.values.ACCESS_SOURCES, DOC_ACCESS.sources, '§4.4 access_source 取值')
  // 同 S5-01：重复已被集合断言覆盖，这里只为把"哪一行重复"直接点名
  noDupEnums({
    ACTORS: V.values.ACTORS,
    ACCESS_SOURCES: V.values.ACCESS_SOURCES,
    USER_ACCESS_SOURCES: V.values.USER_ACCESS_SOURCES,
  })
})

check(S7, 'S7-02', '只有 actor=user ∧ source∈{explicit_query,user_detail_view,timeline_view} 才更新', () => {
  const allowed = DOC_ACCESS.userAccessSources
  setEq(allowed, ['explicit_query', 'user_detail_view', 'timeline_view'], '（文档解析自检）合取名单')
  setEq(V.values.USER_ACCESS_SOURCES, allowed, '§4.4 白名单')
  for (const s of DOC_ACCESS.sources) {
    eq(updatesUserAccessOf('user', s), allowed.includes(s), `user × ${s}`)
  }
})

check(S7, 'S7-03', 'admin_view 不在名单内（管理员代看 ≠ 用户看过）', () => {
  eq(updatesUserAccessOf('user', 'admin_view'), false, '§4.4「admin_view 不在名单内」')
  eq(updatesUserAccessOf('admin', 'admin_view'), false, 'actor=admin 同样不更新')
})

check(S7, 'S7-04', '非 user 的 actor 一律不更新（合取的另一半）', () => {
  for (const a of ['agent', 'system', 'admin']) {
    for (const s of DOC_ACCESS.userAccessSources) eq(updatesUserAccessOf(a, s), false, `${a} × ${s}`)
  }
})

check(S7, 'S7-05', '自动召回即便由用户发起也不算主动访问（§4.4 规范）', () => {
  eq(updatesUserAccessOf('user', 'auto_recall'), false, '§4.4「不得因为这次请求由用户发起，就把自动召回算作主动访问」')
  eq(updatesUserAccessOf('user', 'eval_replay'), false, '评测回放不算用户访问')
})

check(S7, 'S7-06', 'access_log 的 actor / access_source CHECK 与文档一致（双向）', () => {
  const db = newDb()
  for (const a of DOC_ACCESS.actors) {
    db.prepare('INSERT INTO access_log (memory_id, actor, access_source, at) VALUES (?,?,?,?)').run('m', a, 'auto_recall', iso(NOW))
  }
  for (const s of DOC_ACCESS.sources) {
    db.prepare('INSERT INTO access_log (memory_id, actor, access_source, at) VALUES (?,?,?,?)').run('m', 'user', s, iso(NOW))
  }
  for (const [a, s] of [['robot', 'auto_recall'], ['user', 'manual_peek']]) {
    let rejected = false
    try { db.prepare('INSERT INTO access_log (memory_id, actor, access_source, at) VALUES (?,?,?,?)').run('m', a, s, iso(NOW)) } catch { rejected = true }
    ok(rejected, `§4.4 未登记取值必须被拒：actor=${a} / source=${s}`)
  }
  db.close()
})

function recordAccess(db, payload) {
  const fn = needFn(['recordAccess', 'logAccess', 'applyAccess', 'noteAccess', 'logMemoryAccess', 'touchAccess'], '§4.4')
  const args = { memoryId: payload.memoryId, actor: payload.actor, accessSource: payload.accessSource, source: payload.accessSource, at: payload.at }
  return callVoid(fn, [[db, args], [args, db], [{ db, ...args }]])
}
/** 返回值必须自带 updatesUserAccess 布尔（"返回值 == 库" 的校验依据），否则无从对账 */
function recordAccessRet(db, payload) {
  const r = recordAccess(db, payload)
  if (!r || typeof r !== 'object' || typeof r.updatesUserAccess !== 'boolean') {
    fail(`§4.4 recordAccess 必须返回 {updatesUserAccess: boolean} 以便与库对账，实得 ${fmt(r)}`)
  }
  return r
}
function lastUserAccess(db, id) {
  return db.prepare('SELECT last_user_accessed_at v FROM memories WHERE id=?').get(id)?.v ?? null
}

check(S7, 'S7-07', 'recordAccess(user, explicit_query)：写日志 + 更新 last_user_accessed_at', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-a', createdAt: iso(NOW - 10 * DAY) })
  const at = iso(NOW - DAY)
  recordAccess(db, { memoryId: 'm-a', actor: 'user', accessSource: 'explicit_query', at })
  eq(String(lastUserAccess(db, 'm-a')), at, '§4.4「显式查询时」写 last_user_accessed_at')
  const log = db.prepare('SELECT * FROM access_log WHERE memory_id=?').all('m-a')
  eq(log.length, 1, '§4.4 access_log 必须留有记录')
  eq(log[0].actor, 'user', '日志 actor')
  eq(log[0].access_source, 'explicit_query', '日志 access_source')
  db.close()
})

check(S7, 'S7-08', 'recordAccess(user, auto_recall)：日志要写，但不更新 last_user_accessed_at', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-b', createdAt: iso(NOW - 10 * DAY) })
  recordAccess(db, { memoryId: 'm-b', actor: 'user', accessSource: 'auto_recall', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-b'), null, '§4.4 自动召回不更新用户访问时间')
  eq(db.prepare('SELECT COUNT(*) c FROM access_log WHERE memory_id=?').get('m-b').c, 1, '日志仍要写（否则无法审计）')
  db.close()
})

check(S7, 'S7-09', 'recordAccess(admin, admin_view)：不更新用户访问时间', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-c', createdAt: iso(NOW - 10 * DAY) })
  recordAccess(db, { memoryId: 'm-c', actor: 'admin', accessSource: 'admin_view', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-c'), null, '§4.4「admin_view 不更新用户的主动访问时间」')
  db.close()
})

check(S7, 'S7-10', 'recordAccess(agent, explicit_query)：合取失败，不更新', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-d', createdAt: iso(NOW - 10 * DAY) })
  recordAccess(db, { memoryId: 'm-d', actor: 'agent', accessSource: 'explicit_query', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-d'), null, '§4.4 必须同时满足 actor=user')
  db.close()
})

check(S7, 'S7-14', '负例：actor=user + admin_view 不得更新 last_user_accessed_at', () => {
  // 变异体常把 admin_view 塞进白名单（或改成 "actor=user || 名单" 里的或关系），
  // 只有 user×admin_view 这一格能把"合取"和"来源不合法"同时钉住。
  const db = newDb()
  insertMemory(db, { id: 'm-adminview', createdAt: iso(NOW - 10 * DAY) })
  recordAccess(db, { memoryId: 'm-adminview', actor: 'user', accessSource: 'admin_view', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-adminview'), null, '§4.4「admin_view 不在名单内：管理员代看不能被记成用户自己看过」')
  // 日志仍必须写（审计需要），且原始来源不得被改写成白名单里的值
  const log = db.prepare('SELECT * FROM access_log WHERE memory_id=?').all('m-adminview')
  eq(log.length, 1, '§4.4 access_log 必须留痕')
  eq(log[0].access_source, 'admin_view', '日志里 access_source 必须原样记录，不得改写')
  eq(log[0].actor, 'user', '日志里 actor 必须原样记录')
  db.close()
})

check(S7, 'S7-16', '返回值 == 库①：user × explicit_query 必须 true **且**库里真的写了', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-ret1', createdAt: iso(NOW - 10 * DAY) })
  const before = lastUserAccess(db, 'm-ret1')
  const at = iso(NOW - DAY)
  const ret = recordAccessRet(db, { memoryId: 'm-ret1', actor: 'user', accessSource: 'explicit_query', at })
  const row = db.prepare('SELECT last_user_accessed_at v FROM memories WHERE id=?').get('m-ret1')
  eq(ret.updatesUserAccess, true, '§4.4 该组合必须更新')
  ok(row.v !== before && row.v !== null, '返回值说更新了，库里就必须真的被写')
  eq(String(row.v), at, '库里写入的值必须是本次的 at（返回与库逐值一致）')
  eq(String(ret.at), at, '返回值里的 at 与库里一致')
  db.close()
})

check(S7, 'S7-17', '返回值 == 库②：user × admin_view 必须 false **且**库里没变', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-ret2', createdAt: iso(NOW - 10 * DAY) })
  const before = lastUserAccess(db, 'm-ret2')
  const ret = recordAccessRet(db, { memoryId: 'm-ret2', actor: 'user', accessSource: 'admin_view', at: iso(NOW - DAY) })
  const after = lastUserAccess(db, 'm-ret2')
  eq(ret.updatesUserAccess, false, '§4.4 admin_view 不在名单')
  eq(after, before, '返回值说没更新，库里就必须一字未动')
  db.close()
})

check(S7, 'S7-18', '返回值 updatesUserAccess 必须与"库里到底变没变"逐格一致（4×6 全矩阵）', () => {
  // 这是"返回对象 == 库"的通用形态：只要两者不一致，说明返回的是承诺而不是事实。
  const db = newDb()
  const allowed = new Set(DOC_ACCESS.userAccessSources)
  let rows = 0
  for (const actor of DOC_ACCESS.actors) {
    for (const source of DOC_ACCESS.sources) {
      const id = `mx-${actor}-${source}`
      insertMemory(db, { id, createdAt: iso(NOW - 10 * DAY) })
      const before = lastUserAccess(db, id)
      const ret = recordAccessRet(db, { memoryId: id, actor, accessSource: source, at: iso(NOW - DAY) })
      const after = lastUserAccess(db, id)
      const changed = after !== before
      eq(changed, actor === 'user' && allowed.has(source), `${actor} × ${source}：库里应当${actor === 'user' && allowed.has(source) ? '更新' : '不变'}`)
      eq(ret.updatesUserAccess, changed, `${actor} × ${source}：返回值(${fmt(ret.updatesUserAccess)}) 与库(${fmt(changed)}) 必须一致`)
      rows += 1
    }
  }
  eq(rows, DOC_ACCESS.actors.length * DOC_ACCESS.sources.length, '4×6 全矩阵都要覆盖')
  db.close()
})

check(S7, 'S7-15', '负例：agent/system + 白名单来源都不更新；正例控制证明不是"永远不更新"', () => {
  const db = newDb()
  insertMemory(db, { id: 'm-agent', createdAt: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'm-sys', createdAt: iso(NOW - 10 * DAY) })
  insertMemory(db, { id: 'm-ctl', createdAt: iso(NOW - 10 * DAY) })
  // 负例：来源合法但 actor 不合法 → 合取的另一半
  recordAccess(db, { memoryId: 'm-agent', actor: 'agent', accessSource: 'explicit_query', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-agent'), null, '§4.4 是合取（actor=user ∧ source∈三值），不是或')
  recordAccess(db, { memoryId: 'm-sys', actor: 'system', accessSource: 'timeline_view', at: iso(NOW - DAY) })
  eq(lastUserAccess(db, 'm-sys'), null, 'actor=system 同样不更新')
  // 正例控制：同一个 DB、同一时机，合法的组合必须真的更新（否则上面两条是恒真）
  recordAccess(db, { memoryId: 'm-ctl', actor: 'user', accessSource: 'timeline_view', at: iso(NOW - DAY) })
  eq(String(lastUserAccess(db, 'm-ctl')), iso(NOW - DAY), 'user × timeline_view 必须更新（正例控制）')
  db.close()
})

check(S7, 'S7-11', '真实记忆行同样遵守合取判定', () => {
  const db = newDb()
  const real = REAL_ROWS[0]
  insertMemory(db, { id: real.id, type: real.type, createdAt: real.created_at, memoryStrength: real.memory_strength })
  recordAccess(db, { memoryId: real.id, actor: 'user', accessSource: 'user_detail_view', at: iso(NOW - DAY) })
  eq(String(lastUserAccess(db, real.id)), iso(NOW - DAY), 'user × user_detail_view 必须更新')
  recordAccess(db, { memoryId: real.id, actor: 'user', accessSource: 'eval_replay', at: iso(NOW) })
  eq(String(lastUserAccess(db, real.id)), iso(NOW - DAY), 'eval_replay 不得覆盖')
  db.close()
})

check(S7, 'S7-12', '新代码不得读取已废弃的 last_access_at（R25）', () => {
  const bad = []
  for (const f of CORE_FILES) {
    const src = fs.readFileSync(path.join(CORE, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
    if (/\blast_access_at\b|\blastAccessAt\b/.test(src)) bad.push(f)
  }
  ok(bad.length === 0, `§5.3/§4.4「last_access_at 保留列仅为历史兼容，新代码不得读取」：${bad.join(',')}`)
})

check(S7, 'S7-13', 'last_recalled_at 与 last_user_accessed_at 是两个字段（不得合并）', () => {
  const db = newDb()
  const cols = db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
  for (const c of ['last_recalled_at', 'last_user_accessed_at', 'last_reinforced_at']) ok(cols.includes(c), `§4.4 时间语义需要 ${c}`)
  db.close()
})

// ════════════════════════════════════════════════════════════ 12. S8 台账一致性（实现状态 ↔ pending.js）
const S8 = 'S8 台账一致性'
const LEDGER_PROBES = [
  ['P2-RECALL-ADMIT', 'admit', ['admit', 'admitted', 'admission', 'isAdmitted', 'passesAdmission', 'admitCandidate', 'meetsAdmission']],
  ['P2-RETENTION', 'retention_factor', ['retentionFactor', 'retention', 'toRetentionFactor']],
  ['P2-LIFECYCLE-JOB', '生命周期作业', ['restoreArchived', 'restoreMemories', 'restore']],
  ['P2-EVENTS', 'memory_events 回放', ['eventsUpTo', 'selectEvents', 'replayEvents']],
  ['P2-FUZZY', '模糊通道', ['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy']],
  ['P2-ACCESSLOG', 'access_log 写入', ['recordAccess', 'logAccess', 'applyAccess']],
]

const pendingIds = (() => {
  const v = SYMBOLS.get('PENDING_IMPLEMENTATIONS')?.[0]?.value
  return Array.isArray(v) ? v.map((x) => x.id) : null
})()

check(S8, 'S8-01', '批 2 台账与实现状态一致：实现了就必须从 pending 里移走', () => {
  ok(Array.isArray(pendingIds), 'pending.js 未导出 PENDING_IMPLEMENTATIONS', 'contract')
  for (const [id, label, aliases] of LEDGER_PROBES) {
    const implemented = resolveFn(aliases) !== null
    const listed = pendingIds.includes(id)
    ok(implemented !== listed,
      implemented
        ? `${label}（${id}）已导出实现，但仍在 pending.js 里（§pending 纪律「已实现的东西不得留在表里」）`
        : `${label} 未实现，却未在 pending.js 登记（${id}）`)
  }
})

check(S8, 'S8-02', '未登记为待批的批 2 能力必须在代码里显式自设声明', () => {
  // 文档未定义、实现又必须选一种做法的点：MMR 解析式 / memory_events.kind 字面量
  const ambiguities = fs.existsSync(path.join(CORE, 'doc-ambiguities.md'))
    ? fs.readFileSync(path.join(CORE, 'doc-ambiguities.md'), 'utf8')
    : ''
  const reg = fs.existsSync(path.join(CORE, 'registry.js'))
    ? fs.readFileSync(path.join(CORE, 'registry.js'), 'utf8')
    : ''
  const declared = (kw) => ambiguities.includes(kw) || reg.includes(kw)
  ok(declared('mmr') || declared('MMR'), '§5.6.2 只给 mmr_diversity(λ=0.7) 不给解析式 → 实现必须在 doc-ambiguities.md / registry.js 显式声明自设')
  ok(declared('memory_events') || declared('kind'), '§5.8.5 未定义 memory_events.kind 字面量 → 必须显式声明')
})

// ════════════════════════════════════════════════════════════ 13. 汇总输出
const KIND_LABEL = { contract: '实现缺失/契约未落地', impl: '实现与文档不符', doc: '文档不明确/解析失败' }
const byKind = { contract: 0, impl: 0, doc: 0 }
for (const f of failures) byKind[f.kind] = (byKind[f.kind] || 0) + 1

console.log('')
console.log('═'.repeat(78))
console.log('批 2 独立判据（记忆核心）')
console.log(`文档：${DOC_PATH}`)
console.log(`被测：${CORE}（${CORE_FILES.length} 个模块，导入失败 ${IMPORT_ERRORS.length}）`)
console.log(`文档解析：${DOC_PARSED_OK}/17 项成功（解析失败会单独列为 [doc] 项）`)
if (IMPORT_ERRORS.length) for (const e of IMPORT_ERRORS) console.log(`  ! 导入失败 ${e}`)
console.log(`真实行：采样 ${REAL_ROWS.length} 条${LIVE_ROWS.length ? ` + 活库 ${LIVE_ROWS.length} 条` : '（活库不可读，仅用采样）'}`)
console.log('═'.repeat(78))
console.log('')
for (const [sec, t] of [...tally.entries()].sort()) {
  console.log(`  ${sec.padEnd(24, ' ')} ${String(t.p).padStart(3)} 通过 / ${String(t.f).padStart(3)} 失败`)
}
console.log('')

if (failures.length) {
  console.log('失败明细：')
  for (const f of failures) {
    console.log(`  [${f.kind}] ${f.id} ${f.title}`)
    console.log(`        └─ ${f.msg}`)
  }
  console.log('')
  console.log('按类：' + Object.entries(byKind).map(([k, v]) => `${KIND_LABEL[k]}=${v}`).join(' / '))
  console.log('')
}

console.log(`结果：${pass} 通过 / ${failCount} 失败`)
if (failCount > 0) process.exit(1)
