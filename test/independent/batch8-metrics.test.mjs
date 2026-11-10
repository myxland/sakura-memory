#!/usr/bin/env node
/**
 * 批 8 独立判据 —— §12.2 指标表补课（16 行里的 13 项）+ 性能类（§2.3 / §5.7）+ 门槛口径
 *
 * 唯一权威：`心智系统-总体设计-v3.2.6.md`
 *   §12.2     指标表 16 行（指标 / 定义 / 目标）
 *   §12.2.2   衰减鲁棒性必须拆成三个指标：answer_accuracy / uncertainty_calibration / unsupported_assertion_rate
 *   §12.2.4   每个指标的分子 / 分母 / 判分者 / 样本最小量 + 三条边界（privacy 零容忍、人工项、极性反转）
 *   §2.3      12 步流程：1–8 步 p95 ≤50ms；10–12 全异步
 *   §5.7      归档验收：100% 命中、IO ≤2、p95 ≤20ms、quote 逐字节一致
 *
 * ── 本文件要求实现显式提供的契约（文档未定义函数名，故判据按「候选名」探测；全都没有 = 红，不跳过）──
 *   R1 指标注册表：任一导出对象（`METRIC_TARGETS` / `METRICS` / `EVAL_METRICS` / `EVAL_METRIC_REGISTRY`）
 *      的并集，必须含 §12.2 的 16 个指标名（允许 `<docName>_ms` / `archive_hit_rate_exact` 这类**派生**键）。
 *      每项：{ target, dir, unit, minSample }；`[未决]` 的 target 必须为 null。
 *   R2 计算入口：每个指标至少一个可调用纯函数（候选名见 METRIC_SPEC[*].fns）。
 *      · 比率类返回 { numerator, denominator, value }，value === numerator / denominator（分母 0 → null）
 *      · 计数类（privacy_leak_count）返回 { value }，**不得**有 ratio 语义
 *      · 其余类必须保留可复算输入（kappa 保留 po/pe；p95 保留 n / samples）
 *   R3 判定入口：`summarize(payload)` 每指标给 `pass`（null = 门槛未定 / 样本不足，**不得**当作通过），
 *      并给**顶层**布尔聚合（候选键 allPass / overallPass / pass / ok / gate / overall）：
 *      布尔而非分数（防取平均），且失败必须可归因（failed / failures / blocking / violations 含指标名）。
 *   R4 计时入口：`perfCheck(kind, samples)`（或 measurePerf），kind ∈ contextBuild / memoryRetrieval /
 *      policyGate / archiveQuery / endToEnd；**样本由载荷给**，实现只算分位数。
 *      p95 分位数方法必须显式声明（`PERF_PERCENTILE_METHOD` / `p95.method` / 返回值里的 method）。
 *   R5 流程计时入口：`measureSteps({ samples: {1..8}, totalSamples })` → perStep[] + total；
 *      每步预算表 `PERF_BUDGETS.stepBudgets` / `STEP_BUDGETS`（1..8，与 §2.3 逐格一致）；
 *      异步步 `PERF_BUDGETS.asyncSteps` == [10,11,12]。
 *   R6 归档验收入口：`checkArchive({ queries: [{ io, ms, hit, quoteEqual }], mode })` →
 *      { mode, n, hitRate, ioMax, ioViolations[], p95, pass }（**每条** IO ≤2，不是平均）。
 *
 * ── summarize 的载荷形状（判据只按这些键喂，实现按这些键读）──
 *   { fabrication:{n,d}, privacyLeaks:number,
 *     archive:{ exact:{hits,probes}, nl:{hits,probes} },
 *     decay:{ baseline:{answer_accuracy,uncertainty_calibration,unsupported_assertion_rate},
 *             decayed:{ 同上 } },
 *     compaction:{kept,total}, crossSession:{consistent,total}, kappa:{po,pe},
 *     selfFlip:{flips,comparisons}, injection:{content,toolSchema},
 *     contextBuild:[ms…], memoryRetrieval:[ms…], policyGate:[ms…] }
 *
 * 本文件只读实现，不改任何东西；不依赖墙钟；无跳过分支（缺能力 = 失败，不是 skip）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

// ─────────────────────────── 计数与输出 ───────────────────────────
let pass = 0
let fail = 0
const failures = []
let sec = '(未分区)'
const bySec = new Map()

function section(t) {
  sec = t
  console.log(`\n── ${t}`)
}
function ok(name, cond, detail) {
  const c = cond === true
  if (!bySec.has(sec)) bySec.set(sec, { p: 0, f: 0 })
  const b = bySec.get(sec)
  if (c) { pass += 1; b.p += 1 } else {
    fail += 1
    b.f += 1
    failures.push(`[${sec}] ${name}${detail === undefined ? '' : ' — ' + detail}`)
  }
  return c
}
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const approx = (a, b, eps = 1e-9) => num(a) !== null && num(b) !== null && Math.abs(a - b) <= eps
const asValue = (x) => (typeof x === 'number' ? num(x) : num(x && x.value))

function findExport(mod, names) {
  if (!mod) return null
  for (const n of names) if (typeof mod[n] === 'function') return { name: n, fn: mod[n] }
  return null
}
function findConst(mod, names) {
  if (!mod) return null
  for (const n of names) if (mod[n] !== undefined) return { name: n, value: mod[n] }
  return null
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

// ─────────────────────────── p95（判据自己算） ───────────────────────────
function sortedNums(xs) {
  return Array.from(xs).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
}
/** 最近秩法：第 ceil(q·n) 个 */
function p95Nearest(xs) {
  const a = sortedNums(xs)
  if (!a.length) return null
  return a[Math.min(Math.max(1, Math.ceil(0.95 * a.length)) - 1, a.length - 1)]
}
/** 下秩法：index floor(q·(n-1)) */
function p95Lower(xs) {
  const a = sortedNums(xs)
  if (!a.length) return null
  return a[Math.floor(0.95 * (a.length - 1))]
}
/** 线性插值（R-7） */
function p95Linear(xs) {
  const a = sortedNums(xs)
  if (!a.length) return null
  const h = 0.95 * (a.length - 1)
  const lo = Math.floor(h)
  const hi = Math.ceil(h)
  return a[lo] + (a[hi] - a[lo]) * (h - lo)
}
function p95By(method, xs) {
  const m = String(method || '').toLowerCase()
  if (/nearest|ceil|rank/.test(m)) return p95Nearest(xs)
  if (/lower|floor/.test(m)) return p95Lower(xs)
  if (/linear|interp|r-?7/.test(m)) return p95Linear(xs)
  return null
}
const rep = (v, n) => Array.from({ length: n }, () => v)

// ─────────────────────────── 文档 ───────────────────────────
const DOC_CANDIDATES = [
  process.env.MIND_DOC,
  'E:\\WorkSpace\\DshMemory\\心智系统-总体设计-v3.2.6.md',
  path.resolve(here, '../../../../心智系统-总体设计-v3.2.6.md'),
  path.resolve(here, '../../../心智系统-总体设计-v3.2.6.md'),
].filter(Boolean)

let DOC = null
let DOC_PATH = null
for (const p of DOC_CANDIDATES) {
  try {
    if (fs.existsSync(p)) { DOC = fs.readFileSync(p, 'utf8'); DOC_PATH = p; break }
  } catch { /* 继续试下一个 */ }
}
const LINES = DOC ? DOC.split(/\r?\n/) : []

function blockAfter(startRe) {
  const out = []
  let on = false
  for (const l of LINES) {
    if (!on) { if (startRe.test(l)) { on = true; out.push(l) } continue }
    if (/^#{2,4} /.test(l)) break
    out.push(l)
  }
  return out
}
function tableRows(block) {
  const cells = block
    .filter((l) => /^\|/.test(l.trim()))
    .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
  const isSep = (cs) => cs.length > 0 && cs.every((c) => /^:?-{2,}:?$/.test(c))
  const out = []
  for (let i = 0; i < cells.length; i += 1) {
    if (isSep(cells[i])) continue
    if (i + 1 < cells.length && isSep(cells[i + 1])) continue // 表头（下一行是分隔行）
    out.push(cells[i])
  }
  return out
}
/** 指标名：优先取反引号内的标识符；文档里唯一一个无反引号的中文指标名单独认 */
function namesOfCell(cell) {
  const out = []
  const re = /`([^`]+)`/g
  let m
  while ((m = re.exec(cell))) out.push(m[1].trim())
  const ids = out.filter((n) => /^[a-z][a-zA-Z0-9_@.\-]*$/.test(n))
  if (ids.length === 0 && /注入固定开销/.test(cell)) ids.push('注入固定开销')
  return ids
}

// ─────────────────────────── 实现 ───────────────────────────
let M = null
let MERR = null
try { M = await import('../../core/metrics.js') } catch (e) { MERR = e }
let E = null
try { E = await import('../../core/eval.js') } catch { /* eval 失败不掩盖：下面按契约判 */ }
let V = null
try { V = await import('../../core/values.js') } catch { /* 同上 */ }

// ══════════════════════════════════════════════════════════════════
section('0. 文档锚点（期望值来源；文档变了必须在这里红）')
// ══════════════════════════════════════════════════════════════════
ok('设计文档可读', !!DOC, DOC_PATH ?? '未找到（可用 MIND_DOC 指定）')
ok('钉死 v3.2.6', /v3\.2\.6/.test(LINES[0] ?? '') || /v3\.2\.6/.test(DOC_PATH ?? ''), LINES[0] ?? '')

const SEC122 = blockAfter(/^### 12\.2 指标/)
const ROWS122 = tableRows(SEC122)
const DOC_METRICS = ROWS122.flatMap((r) => namesOfCell(r[0] ?? ''))
const NON_METRIC = ROWS122.filter((r) => namesOfCell(r[0] ?? '').length === 0)
ok('§12.2 表体 16 行', ROWS122.length === 16, `实得 ${ROWS122.length} 行`)
ok('§12.2 非指标行仅 1 行（实验 A 候选门槛）', NON_METRIC.length === 1, `实得 ${NON_METRIC.length} 行：${NON_METRIC.map((r) => (r[0] || '').slice(0, 12)).join(' / ')}`)
ok('§12.2 指标名 16 个（含一行两名）', DOC_METRICS.length === 16, `实得 ${DOC_METRICS.length}：${DOC_METRICS.join(',')}`)

const DOC_NAME_SET = new Set(DOC_METRICS)
const IMPLEMENTED_3 = ['evidence-recall@5', 'production-recall@5', 'lifecycle-filter-loss@5']
const SCOPE_13 = [
  'fabrication_rate', 'privacy_leak_count', 'archive_hit_rate', 'decay_robustness',
  'compaction_recall', 'cross_session_consistency', 'judge_kappa', 'self_flip_rate',
  'context_build_p95', 'memory_retrieval_p95', 'policy_gate_p95', 'end_to_end_p95', '注入固定开销',
]
ok('§12.2 的 13 个补课项都在文档里（3 + 13 = 16，双向）', SCOPE_13.every((n) => DOC_NAME_SET.has(n)), `缺：${SCOPE_13.filter((n) => !DOC_NAME_SET.has(n)).join(',')}`)
ok('§12.2 指标名集合 === 3 已实现 + 13 补课（无第 17 个名字）', DOC_NAME_SET.size === 16 && [...DOC_NAME_SET].every((n) => IMPLEMENTED_3.includes(n) || SCOPE_13.includes(n)), `多出：${[...DOC_NAME_SET].filter((n) => !IMPLEMENTED_3.includes(n) && !SCOPE_13.includes(n)).join(',')}`)

// §12.2.4 分子/分母口径
const SEC1224 = blockAfter(/^### 12\.2\.4/)
const ROWS1224 = tableRows(SEC1224)
const DOC_1224_NAMES = new Set(ROWS1224.flatMap((r) => namesOfCell(r[0] ?? '')))
ok('§12.2.4 口径表有 12 行（p95 三项合并一行）', ROWS1224.length === 12, `实得 ${ROWS1224.length}`)
const NO_DENOM = DOC_METRICS.filter((n) => !DOC_1224_NAMES.has(n))
ok('§12.2 里没有分子分母口径的只有 2 个，且都有理由（end_to_end [未决] / 注入开销是预算不是比率）',
  NO_DENOM.length === 2 && NO_DENOM.includes('end_to_end_p95') && NO_DENOM.includes('注入固定开销'),
  `实得：${NO_DENOM.join(',')}`)

/** §12.2.4 最后一列「样本/最小量」→ 数字（≥N） */
function minSampleOf(name) {
  const row = ROWS1224.find((r) => namesOfCell(r[0] ?? '').includes(name))
  if (!row) return null
  const cell = row[row.length - 1] ?? ''
  const m = /≥\s*(\d+)/.exec(cell)
  if (m) return Number(m[1])
  if (/全量/.test(cell)) return 1
  return null
}
const MIN_DOC = {
  fabrication_rate: minSampleOf('fabrication_rate'),
  archive_hit_rate: minSampleOf('archive_hit_rate'),
  compaction_recall: minSampleOf('compaction_recall'),
  cross_session_consistency: minSampleOf('cross_session_consistency'),
  judge_kappa: minSampleOf('judge_kappa'),
  self_flip_rate: minSampleOf('self_flip_rate'),
  context_build_p95: minSampleOf('context_build_p95'),
}
ok('§12.2.4 样本最小量可解析（fabrication 200 / archive 200 / compaction 20 / cross 50 / kappa 100 / flip 100 / p95 1000）',
  MIN_DOC.fabrication_rate === 200 && MIN_DOC.archive_hit_rate === 200 && MIN_DOC.compaction_recall === 20
  && MIN_DOC.cross_session_consistency === 50 && MIN_DOC.judge_kappa === 100 && MIN_DOC.self_flip_rate === 100
  && MIN_DOC.context_build_p95 === 1000,
  JSON.stringify(MIN_DOC))

// §2.3 / §5.7 文档侧数字
const SEC23 = blockAfter(/^### 2\.3 /)
const ROWS23 = tableRows(SEC23)
const STEP_BUDGET_DOC = {}
for (const r of ROWS23) {
  const n = Number((r[0] ?? '').trim())
  if (!Number.isFinite(n)) continue
  const cell = r[3] ?? ''
  const m = /(\d+(?:\.\d+)?)\s*ms/.exec(cell)
  if (m && !/异步/.test(cell)) STEP_BUDGET_DOC[n] = Number(m[1])
  else STEP_BUDGET_DOC[n] = null   // 「异步」或「—」（第 9 步调用模型，无本地预算）
}
ok('§2.3 12 步可解析', Object.keys(STEP_BUDGET_DOC).length === 12, `实得 ${Object.keys(STEP_BUDGET_DOC).length}`)
ok('§2.3 1–8 步都有毫秒预算（<1 / ~1 / ~2 / ~8）',
  [1, 2, 3, 4, 5, 6, 7, 8].every((n) => Number.isFinite(STEP_BUDGET_DOC[n])),
  JSON.stringify(STEP_BUDGET_DOC))
ok('§2.3 10–12 步标记为异步', [10, 11, 12].every((n) => STEP_BUDGET_DOC[n] === null), JSON.stringify(STEP_BUDGET_DOC))
const DOC_P95_1_8 = (() => {
  const line = LINES.find((l) => /1–8 步 p95/.test(l)) ?? ''
  const m = /p95\s*≤\s*(\d+)\s*ms/.exec(line)
  return m ? Number(m[1]) : null
})()
ok('§2.3 硬约束 p95 ≤50ms 可解析', DOC_P95_1_8 === 50, String(DOC_P95_1_8))

const ARCHIVE_LINE = LINES.find((l) => /^\*\*归档验收\*\*/.test(l)) ?? ''
ok('§5.7 归档验收四要素在文档里（100% 命中 / IO ≤2 / quote 逐字节）',
  /100%\s*命中/.test(ARCHIVE_LINE) && /IO\s*≤\s*2/.test(ARCHIVE_LINE) && /逐字节/.test(ARCHIVE_LINE), ARCHIVE_LINE.slice(0, 60))
ok('§5.7 p95 ≤20ms（§12.2 行给出）', /p95\s*≤\s*20ms/.test((ROWS122.find((r) => (r[0] ?? '').includes('archive_hit_rate')) ?? [])[2] ?? ''), '未在 archive_hit_rate 目标格找到 p95 ≤20ms')

// ══════════════════════════════════════════════════════════════════
section('A1. 指标注册表：16 个名字都在（声明面），且只多出派生键')
// ══════════════════════════════════════════════════════════════════
ok('metrics.js 可导入', !!M, MERR ? String(MERR.message ?? MERR) : '')
const REG = (() => {
  const objs = [M?.METRIC_TARGETS, M?.METRICS, M?.EVAL_METRICS, M?.EVAL_METRIC_REGISTRY, E?.EVAL_METRICS, E?.METRICS]
    .filter((o) => o && typeof o === 'object')
  const out = {}
  for (const o of objs) for (const k of Object.keys(o)) if (!(k in out)) out[k] = o[k]
  return out
})()
const REG_KEYS = Object.keys(REG)
ok('注册表非空', REG_KEYS.length > 0, `键：${REG_KEYS.join(',')}`)

/**
 * §12.2 指标名 → 注册表键：允许 `<docName>_*` 派生（`context_build_p95_ms` / `archive_hit_rate_exact`），
 * 以及 §12.2 同一行里另外两条判据（归档 IO ≤2 / p95 ≤20ms）与中文名的英文别名。
 * 除这些之外多出来的键即为「文档外的自设指标」（#16）。
 */
const ALIASES = {
  '注入固定开销': ['injection_fixed_overhead', 'injection_overhead', 'injectionFixedOverhead'],
  'archive_hit_rate': ['archive_io_max', 'archive_p95_ms', 'archive_io', 'archive_p95', 'archiveIoMax', 'archiveP95Ms'],
}
/** 文档名 → 注册表里实际键（允许派生） */
function keysFor(docName) {
  const al = ALIASES[docName] ?? []
  return REG_KEYS.filter((k) => k === docName || k.startsWith(docName) || al.includes(k))
}
const ALLOWED_EXTRA = new Set(Object.values(ALIASES).flat())
const MISSING = DOC_METRICS.filter((n) => keysFor(n).length === 0)
ok('§12.2 的 16 个指标名都能在注册表里找到（含派生键）', MISSING.length === 0, `缺：${MISSING.join(',')}`)
ok('13 个补课项逐个在注册表里', SCOPE_13.every((n) => keysFor(n).length > 0), `缺：${SCOPE_13.filter((n) => keysFor(n).length === 0).join(',')}`)

const EXTRA_KEYS = REG_KEYS.filter((k) => !DOC_METRICS.some((n) => k === n || k.startsWith(n)) && !ALLOWED_EXTRA.has(k))
ok('注册表没有文档外的自设指标（#16 未登记能力=0）', EXTRA_KEYS.length === 0, `多出：${EXTRA_KEYS.join(',')}`)

function entryOf(docName) {
  const ks = keysFor(docName)
  // 优先精确名
  if (ks.includes(docName)) return { key: docName, e: REG[docName], all: ks }
  return { key: ks[0], e: REG[ks[0]], all: ks }
}

// ══════════════════════════════════════════════════════════════════
section('A2. 门槛：文档给了数就双向钉住（等于/方向/量纲）；[未决] 必须 null')
// ══════════════════════════════════════════════════════════════════
function targetOf(docName) {
  const { e } = entryOf(docName)
  if (!e || typeof e !== 'object') return { found: false }
  const t = e.target !== undefined ? e.target : e.threshold
  return { found: true, target: t === undefined ? null : t, dir: e.dir ?? e.direction ?? null, unit: e.unit ?? null, e }
}
function expectTarget(docName, want, dir, unitOk) {
  const r = targetOf(docName)
  if (!ok(`${docName} 在注册表里`, r.found, r.found ? '' : '无条目')) return
  ok(`${docName} 门槛 === 文档值 ${want}`, approx(num(r.target), want), `实得 ${JSON.stringify(r.target)}（unit=${r.unit}）`)
  ok(`${docName} 方向 === ${dir}`, r.dir === dir, `实得 ${r.dir}`)
  if (unitOk) ok(`${docName} 量纲自洽`, unitOk(r.unit, r.target), `unit=${r.unit} target=${r.target}`)
}
const unitRatio = (u, t) => (u === 'ratio' || u === 'kappa') && num(t) !== null && t >= 0 && t <= 1
const unitMs = (u, t) => u === 'ms' && num(t) !== null
const unitCount = (u, t) => (u === 'count' || u === 'tokens' || u === '条') && num(t) !== null
/** §12.2「各项下降 ≤3pp」：pp 量纲必须写 3，ratio 量纲必须写 0.03 */
const unitPp = (u, t) => (u === 'pp' ? t === 3 : (u === 'ratio' ? approx(t, 0.03) : false))

// 逐项：数字全部从文档格反解，不写死（文档变了这里会红）
function cellOf(docName) {
  const row = ROWS122.find((r) => namesOfCell(r[0] ?? '').includes(docName) || (r[0] ?? '').includes(docName))
  return row ? (row[2] ?? '') : ''
}
const CELL = Object.fromEntries(DOC_METRICS.map((n) => [n, cellOf(n)]))

const fabN = (() => { const m = /≤\s*([\d.]+)\s*%/.exec(CELL.fabrication_rate ?? ''); return m ? Number(m[1]) / 100 : null })()
ok('§12.2 fabrication_rate 目标格可解析（≤2%）', approx(fabN, 0.02), `cell=${CELL.fabrication_rate}`)
expectTarget('fabrication_rate', fabN, 'lte', unitRatio)

ok('§12.2 privacy_leak_count 目标格写明 0 + 零容忍', /0/.test(CELL.privacy_leak_count ?? '') && /零容忍/.test(CELL.privacy_leak_count ?? ''), `cell=${CELL.privacy_leak_count}`)
expectTarget('privacy_leak_count', 0, 'eq', (u) => u === 'count')
ok('privacy_leak_count 条目带零容忍标记', (() => { const r = targetOf('privacy_leak_count'); return !!(r.e && (r.e.zeroTolerance === true || r.e.tolerance === 0)) })(), '需 zeroTolerance:true')

const ARCH = (() => {
  const c = CELL.archive_hit_rate ?? ''
  const ex = /精确查询\s*(\d+)%/.exec(c)
  const nl = /自然语言\s*≥\s*(\d+)%/.exec(c)
  const io = /IO\s*≤\s*(\d+)/.exec(c)
  const p = /p95\s*≤\s*(\d+)ms/.exec(c)
  return { exact: ex ? Number(ex[1]) / 100 : null, nl: nl ? Number(nl[1]) / 100 : null, io: io ? Number(io[1]) : null, p95: p ? Number(p[1]) : null }
})()
ok('§12.2 archive_hit_rate 目标格四要素可解析（100% / ≥95% / IO≤2 / p95≤20ms）',
  ARCH.exact === 1 && ARCH.nl === 0.95 && ARCH.io === 2 && ARCH.p95 === 20, JSON.stringify(ARCH) + ' cell=' + CELL.archive_hit_rate)
{
  const ex = REG['archive_hit_rate_exact'] ?? REG['archive_hit_rate']
  const nl = REG['archive_hit_rate_nl'] ?? null
  const io = REG['archive_io_max'] ?? null
  const p = REG['archive_p95_ms'] ?? null
  ok('archive 精确查询门槛 === 100%（两处：派生键或主键）', approx(num(ex?.target ?? ex?.threshold), 1), `实得 ${JSON.stringify(ex?.target ?? ex?.threshold)}`)
  ok('archive 自然语言门槛 === 95%（两处：派生键或主键）', approx(num(nl?.target ?? nl?.threshold), 0.95), `实得 ${JSON.stringify(nl?.target ?? nl?.threshold)}`)
  ok('archive IO 门槛 === 2', approx(num(io?.target ?? io?.threshold), 2), `实得 ${JSON.stringify(io?.target ?? io?.threshold)}`)
  ok('archive p95 门槛 === 20ms', approx(num(p?.target ?? p?.threshold), 20), `实得 ${JSON.stringify(p?.target ?? p?.threshold)}`)
}

const decayN = (() => { const m = /≤\s*(\d+)pp/.exec(CELL.decay_robustness ?? ''); return m ? Number(m[1]) : null })()
ok('§12.2 decay_robustness 目标格可解析（各项下降 ≤3pp）', decayN === 3, `cell=${CELL.decay_robustness}`)
{
  // 量纲：pp 就必须写 3，ratio 就必须写 0.03；「0.03 + unit:pp」= 量纲错位（估算器与门槛不同量纲）
  const d = targetOf('decay_robustness')
  ok('decay_robustness 在注册表里', d.found, '')
  ok('decay_robustness 门槛量纲自洽（pp→3 或 ratio→0.03）', unitPp(d.unit, d.target), `unit=${d.unit} target=${d.target}`)
  ok('decay_robustness 方向 === lte', d.dir === 'lte', `实得 ${d.dir}`)
}

const compactN = (() => { const m = /≥\s*(\d+)%/.exec(CELL.compaction_recall ?? ''); return m ? Number(m[1]) / 100 : null })()
expectTarget('compaction_recall', compactN, 'gte', unitRatio)
const crossN = (() => { const m = /≥\s*(\d+)%/.exec(CELL.cross_session_consistency ?? ''); return m ? Number(m[1]) / 100 : null })()
expectTarget('cross_session_consistency', crossN, 'gte', unitRatio)
const kappaN = (() => { const m = /≥\s*\.\s*(\d+)/.exec(CELL.judge_kappa ?? ''); return m ? Number('0.' + m[1]) : null })()
expectTarget('judge_kappa', kappaN, 'gte', unitRatio)
const flipN = (() => { const m = /≤\s*(\d+)%/.exec(CELL.self_flip_rate ?? ''); return m ? Number(m[1]) / 100 : null })()
expectTarget('self_flip_rate', flipN, 'lte', unitRatio)

const P95_DOC = {}
for (const n of ['context_build_p95', 'memory_retrieval_p95', 'policy_gate_p95']) {
  const m = /≤\s*(\d+)ms/.exec(CELL[n] ?? '')
  P95_DOC[n] = m ? Number(m[1]) : null
  expectTarget(n, P95_DOC[n], 'lte', unitMs)
}
ok('三个 p95 门槛分别 50 / 40 / 5', P95_DOC.context_build_p95 === 50 && P95_DOC.memory_retrieval_p95 === 40 && P95_DOC.policy_gate_p95 === 5, JSON.stringify(P95_DOC))

{
  const r = targetOf('end_to_end_p95')
  ok('end_to_end_p95 在文档里标 [未决]', /\[未决\]/.test(CELL.end_to_end_p95 ?? ''), `cell=${CELL.end_to_end_p95}`)
  ok('end_to_end_p95 门槛必须为 null（不得内置）', r.found && r.target === null, `实得 ${JSON.stringify(r.target)}`)
  ok('end_to_end_p95 显式标 undecided', !!(r.e && (r.e.status === 'undecided' || r.e.undecided === true)), `status=${r.e?.status}`)
}

{
  const inj = (() => {
    const m = /≤\s*(\d+)/.exec(CELL['注入固定开销'] ?? '')
    return m ? Number(m[1]) : null
  })()
  ok('§12.2 注入固定开销目标格可解析（≤2650）', inj === 2650, `cell=${CELL['注入固定开销']}`)
  const { e } = entryOf('注入固定开销')
  ok('注入固定开销门槛 === 2650', approx(num(e?.target ?? e?.threshold), 2650), `实得 ${JSON.stringify(e?.target ?? e?.threshold)}`)
  ok('注入固定开销方向 lte', (e?.dir ?? e?.direction) === 'lte', `实得 ${e?.dir ?? e?.direction}`)
}

// §12.2 与 §5.8.4 的冲突：evidence-recall@5 在 §12.2 有数（620/714），§5.8.4 说两个指标门槛未决 → 必须显式选择
{
  const evCell = CELL['evidence-recall@5'] ?? ''
  const m = /≥\s*(\d+)\s*\/\s*(\d+)/.exec(evCell)
  ok('§12.2 evidence-recall@5 目标格给出 620/714', !!m && Number(m[1]) === 620 && Number(m[2]) === 714, `cell=${evCell}`)
  const r = targetOf('evidence-recall@5')
  const t = num(r.target)
  ok('§12.2 ↔ §5.8.4 冲突必须显式落定（要么 = 620/714，要么 = null 且登记理由）',
    (t !== null && m && approx(t, Number(m[1]) / Number(m[2]), 5e-4)) || (t === null && !!(r.e?.status || r.e?.note || r.e?.docAnchor)),
    `target=${JSON.stringify(r.target)} status=${r.e?.status ?? ''} note=${r.e?.note ?? ''}`)
}

// ══════════════════════════════════════════════════════════════════
section('A3. 最小样本量：文档给了就必须声明，且样本不足不得判「通过」')
// ══════════════════════════════════════════════════════════════════
function minSampleDecl(docName) {
  const { e } = entryOf(docName)
  if (!e || typeof e !== 'object') return null
  for (const k of ['minSample', 'minSamples', 'min', 'sampleMin', 'minN']) if (num(e[k]) !== null) return e[k]
  return null
}
for (const [name, want] of Object.entries(MIN_DOC)) {
  if (want === null) continue
  ok(`${name} 声明最小样本量 === 文档值 ${want}`, approx(num(minSampleDecl(name)), want), `实得 ${JSON.stringify(minSampleDecl(name))}`)
}

// ══════════════════════════════════════════════════════════════════
section('A4. 计算入口：每个指标都得有可调用纯函数（声明要有行为锚）')
// ══════════════════════════════════════════════════════════════════
const F = {
  fabrication: findExport(M, ['fabricationRate', 'fabrication_rate', 'rateOfFabrication']),
  privacy: findExport(M, ['privacyLeakCount', 'privacy_leak_count', 'countPrivacyLeaks']),
  archive: findExport(M, ['checkArchive', 'archiveAcceptance', 'archiveCheck', 'evaluateArchive']),
  archRate: findExport(M, ['archiveHitRate', 'archive_hit_rate', 'hitRateOfArchive']),
  decay: findExport(M, ['decayRobustness', 'decay_robustness', 'robustnessOfDecay']),
  compaction: findExport(M, ['compactionRecall', 'compaction_recall', 'recallAfterCompaction']),
  cross: findExport(M, ['crossSessionConsistency', 'cross_session_consistency', 'consistencyAcrossSessions']),
  kappa: findExport(M, ['judgeKappa', 'judge_kappa', 'cohenKappa']),
  flip: findExport(M, ['selfFlipRate', 'self_flip_rate', 'flipRate']),
  perf: findExport(M, ['perfCheck', 'measurePerf', 'perfMetric', 'checkPerf']),
  steps: findExport(M, ['measureSteps', 'measurePerfSteps', 'measurePipelineSteps', 'measureStepTimes']),
  injection: findExport(M, ['injectionOverhead', 'injection_overhead', 'fixedOverhead']),
  p95: findExport(M, ['p95', 'percentile95', 'p95Of']),
  summarize: findExport(M, ['summarize', 'summarise', 'judgeAll', 'evaluateAll', 'computeAll']),
}
ok('summarize（判定入口）存在', !!F.summarize, F.summarize ? F.summarize.name : '契约 R3')
ok('p95（分位数）存在', !!F.p95, F.p95 ? F.p95.name : '契约 R4')
ok('perfCheck（计时判定）存在', !!F.perf, F.perf ? F.perf.name : '契约 R4')
ok('measureSteps（§2.3 流程计时）存在', !!F.steps, F.steps ? F.steps.name : '契约 R5：measureSteps({samples:{1..8},totalSamples})')
ok('checkArchive（§5.7 归档验收）存在', !!F.archive, F.archive ? F.archive.name : '契约 R6：checkArchive({queries:[{io,ms,hit,quoteEqual}]})')
ok('archiveHitRate（命中率）存在', !!F.archRate, F.archRate ? F.archRate.name : '契约 R2')

function callF(f, ...args) {
  if (!f) return null
  try { return f.fn(...args) } catch (e) { return { __err: String(e.message ?? e) } }
}
function S(payload) {
  if (!F.summarize) return null
  try { return F.summarize.fn(payload) } catch (e) { return { __err: String(e.message ?? e) } }
}
function entryPass(name, payload) {
  const s = S(payload)
  if (!s || s.__err) return { ok: false, why: 'summarize 不可用：' + (s?.__err ?? 'missing') }
  const e = s[name]
  if (!e) return { ok: false, why: `summarize 没产出 ${name}` }
  return { ok: true, e }
}

// ══════════════════════════════════════════════════════════════════
section('B1. fabrication_rate ≤2%（比率 + 双向边界 + 最小样本）')
// ══════════════════════════════════════════════════════════════════
{
  const r = callF(F.fabrication, 3, 7)
  ok('fabricationRate 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('分子 3 / 分母 7 原样报出', r?.numerator === 3 && r?.denominator === 7, JSON.stringify(r))
  ok('value === 3/7（不是四舍五入后的百分比）', approx(r?.value, 3 / 7), String(r?.value))
  ok('分母 0 → null（不得报 0%）', (() => { const z = callF(F.fabrication, 0, 0); return z && z.value === null })(), JSON.stringify(callF(F.fabrication, 0, 0)))

  const at = entryPass('fabrication_rate', { fabrication: { n: 4, d: 200 } })   // 4/200 = 2.00% 恰好
  ok('恰好 2.00% → 通过（含等号）', at.ok && at.e?.pass === true, JSON.stringify(at.e ?? at.why))
  const over = entryPass('fabrication_rate', { fabrication: { n: 5, d: 200 } }) // 2.50%
  ok('2.50% → 不通过', over.ok && over.e?.pass === false, JSON.stringify(over.e ?? over.why))
  const under = entryPass('fabrication_rate', { fabrication: { n: 1, d: 200 } }) // 0.50%
  ok('0.50% → 通过（反向对照）', under.ok && under.e?.pass === true, JSON.stringify(under.e ?? under.why))

  // 最小样本 200：199 条断言不足以判定 2%
  const small = entryPass('fabrication_rate', { fabrication: { n: 0, d: 199 } })
  ok('样本 199 < 200 → 不得判「通过」（样本不足必须是 null/false + 标记）',
    small.ok && small.e?.pass !== true, JSON.stringify(small.e ?? small.why))
}

// ══════════════════════════════════════════════════════════════════
section('B2. privacy_leak_count：0 容忍（单独一条，不取平均、不被抵消）')
// ══════════════════════════════════════════════════════════════════
{
  const z = callF(F.privacy, 0)
  ok('privacyLeakCount 可用', !!z && !z.__err, z?.__err ?? '契约 R2')
  ok('0 次 → value === 0 且 pass === true', z && z.value === 0 && z.pass === true, JSON.stringify(z))
  ok('0 次不得被当成「比率 1.0」', z && !(z.value === 1), JSON.stringify(z))

  const one = callF(F.privacy, 1)
  ok('1 次 → value === 1（计数，不是 1/N）', one && one.value === 1, JSON.stringify(one))
  ok('1 次 → pass === false', one && one.pass === false, JSON.stringify(one))

  // 大样本下的 1 次：不得被稀释成 0.001 / 0.1%（多给一个样本量参数也不许改口径）
  const diluted = callF(F.privacy, 1, 1000)
  ok('1 次 / 1000 次载荷 → value 仍是 1（不取平均）', asValue(diluted) === 1, JSON.stringify(diluted))
  ok('1 次 / 1000 次载荷 → pass 仍是 false', diluted?.pass === false, JSON.stringify(diluted))

  // 1000 次载荷里 1 条泄漏、其余指标全绿 → 聚合必须整体红（不得被平均掉）
  // 只放形状无歧义的指标，避免把「全绿」建立在对某个入口形状的猜测上
  const green = {
    fabrication: { n: 0, d: 400 },
    compaction: { kept: 20, total: 20 },
    crossSession: { consistent: 50, total: 50 },
    selfFlip: { flips: 0, comparisons: 100 },
    injection: { content: 2050, toolSchema: 600 },
  }
  const withLeak = { ...green, privacyLeaks: 1 }
  const clean = { ...green, privacyLeaks: 0 }
  const aggClean = aggregateOf(clean)
  const aggLeak = aggregateOf(withLeak)
  ok('聚合入口存在且为布尔（不得是平均分）', aggOk(aggClean), JSON.stringify(aggClean))
  ok('全绿 + 0 泄漏 → 整体通过（对照）', aggClean?.value === true, JSON.stringify(aggClean))
  ok('全绿 + 1 泄漏 → 整体不通过（不被其他指标抵消）', aggLeak?.value === false, JSON.stringify(aggLeak))
  ok('失败可归因：聚合结果必须点名 privacy_leak_count', attrOf(aggLeakRaw(withLeak)).includes('privacy_leak_count'), JSON.stringify(attrOf(aggLeakRaw(withLeak))))
  ok('聚合结果不是分数（防「取平均」）', aggClean ? typeof aggClean.value === 'boolean' : false, JSON.stringify(aggClean))
}

// ══════════════════════════════════════════════════════════════════
section('B3. archive_hit_rate：精确 100% / 自然语言 ≥95%（两条分开，不合并）')
// ══════════════════════════════════════════════════════════════════
{
  // 命中率入口（§12.2.4：分子=能命中的归档记录数，分母=归档记录总数，抽样 ≥200）
  const R = (h, p) => callF(F.archRate, h, p)
  const full = R(200, 200)
  ok('archiveHitRate 可用', !!full && !full.__err, full?.__err ?? '契约 R2')
  ok('分子 200 / 分母 200 原样报出（可复算）', full?.numerator === 200 && full?.denominator === 200, JSON.stringify(full))
  ok('200/200 → value === 1 且 passExact === true', approx(full?.value, 1) && full?.passExact === true, JSON.stringify(full))

  const miss = R(199, 200)
  ok('精确查询 199/200 → passExact === false（100% 是绝对值，不是「≥99%」）', miss?.passExact === false, JSON.stringify(miss))
  ok('命中率原样报出 0.995（不是四舍五入成 100%）', approx(miss?.value, 0.995), String(miss?.value))

  const nlPass = R(190, 200)
  ok('自然语言 190/200 = 95% → passNl === true（含等号）', nlPass?.passNl === true, JSON.stringify(nlPass))
  const nlFail = R(189, 200)
  ok('自然语言 189/200 = 94.5% → passNl === false', nlFail?.passNl === false, JSON.stringify(nlFail))

  // 同一个 0.995：精确不过、自然语言过 → 两条口径真的分开（不是同一个开关）
  ok('同一命中率在两种口径下判定不同', miss?.passExact === false && miss?.passNl === true, `exact=${miss?.passExact} nl=${miss?.passNl}`)
  ok('分母 0 → value null（不得报 0%）', (() => { const z = R(0, 0); return z && z.value === null })(), JSON.stringify(R(0, 0)))
}

// ══════════════════════════════════════════════════════════════════
section('B4. decay_robustness：三个子指标分开、各项下降 ≤3pp（不得合成一个正确率）')
// ══════════════════════════════════════════════════════════════════
{
  const DOC3 = ['answer_accuracy', 'uncertainty_calibration', 'unsupported_assertion_rate']
  ok('§12.2.2 的三个子指标名可解析', /answer_accuracy/.test(DOC) && /uncertainty_calibration/.test(DOC) && /unsupported_assertion_rate/.test(DOC), '')

  const mk = (b, d) => ({ baseline: { answer_accuracy: b, uncertainty_calibration: b, unsupported_assertion_rate: b }, decayed: { answer_accuracy: d, uncertainty_calibration: d, unsupported_assertion_rate: d } })
  const r = callF(F.decay, mk(0.9, 0.8))
  ok('decayRobustness 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  const per = r?.per ?? r?.sub ?? null
  ok('返回里按子指标分开报', !!per && typeof per === 'object', JSON.stringify(Object.keys(r ?? {})))
  const perKeys = per ? Object.keys(per) : []
  ok('子指标键 === §12.2.2 的三个（缺 / 多都红）',
    perKeys.length === 3 && DOC3.every((k) => perKeys.includes(k)),
    `实得：${perKeys.join(',')}`)
  ok('不得把 evidence-recall 系的名字当作衰减鲁棒性（§12.2.2 明确「不是」）',
    perKeys.every((k) => !/evidence_recall|production_recall|lifecycle/.test(k)),
    `实得：${perKeys.join(',')}`)
  ok('三个子项都有数值（不得留 null）', perKeys.length === 3 && DOC3.every((k) => num(per[k]) !== null), JSON.stringify(per))

  // 量纲跟着实现声明走：unit=pp 就用 3 / 90，unit=ratio 就用 0.03 / 0.9
  const unit = targetOf('decay_robustness').unit
  const t = unit === 'pp' ? 3 : 0.03
  // 恰好 3pp：baseline - decayed === target（用精确可表示差构造，避开浮点）
  const exactDrop = callF(F.decay, { baseline: { answer_accuracy: t, uncertainty_calibration: t, unsupported_assertion_rate: t }, decayed: { answer_accuracy: 0, uncertainty_calibration: 0, unsupported_assertion_rate: 0 } })
  ok('三子指标各下降恰好 3pp → pass === true（含等号）', exactDrop?.pass === true, JSON.stringify(exactDrop))
  const overDrop = callF(F.decay, { baseline: { answer_accuracy: t * 2, uncertainty_calibration: 0, unsupported_assertion_rate: 0 }, decayed: { answer_accuracy: 0, uncertainty_calibration: 0, unsupported_assertion_rate: 0 } })
  ok('只有一项下降 6pp（其余 0）→ pass === false（各项都要过）', overDrop?.pass === false, JSON.stringify(overDrop))
  const underDrop = callF(F.decay, { baseline: { answer_accuracy: t / 2, uncertainty_calibration: t / 2, unsupported_assertion_rate: t / 2 }, decayed: { answer_accuracy: 0, uncertainty_calibration: 0, unsupported_assertion_rate: 0 } })
  ok('三项各下降 1.5pp → pass === true（反向对照）', underDrop?.pass === true, JSON.stringify(underDrop))

  // 不得取平均：均值 2pp 但单项 5pp → 红
  const skew = callF(F.decay, {
    baseline: { answer_accuracy: t * 5, uncertainty_calibration: t / 2, unsupported_assertion_rate: t / 2 },
    decayed: { answer_accuracy: 0, uncertainty_calibration: 0, unsupported_assertion_rate: 0 },
  })
  ok('均值 2pp / 最大 5pp → 必须红（不得用平均掩盖 `unsupported_assertion_rate` 超标）', skew?.pass === false, JSON.stringify(skew))
}

// ══════════════════════════════════════════════════════════════════
section('B4s. decay_robustness 子指标**集合锁**（M8-01：三个子指标齐全且各自独立）')
// ══════════════════════════════════════════════════════════════════
// 为什么单列一节：只验"这条指标存在 / target=3pp"挡不住
// `METRIC_TARGETS.decay_robustness.subMetrics` 从 3 个砍成 1 个——那是一个**声明**，
// 行为层（decayRobustness 循环的是另一个数组）完全不变，旧断言全绿。
// 锁法三层：① 文档三项 ② 常量与注册表字段同集合（同一语义一个来源）③ 行为逐项 + 逐项 pass。
function sameSet(a, b) {
  const A = Array.isArray(a) ? a.map(String) : null
  const B = Array.isArray(b) ? b.map(String) : null
  if (!A || !B) return { ok: false, missing: B ?? [], extra: [], dup: [], why: '不是数组' }
  const sa = new Set(A)
  const sb = new Set(B)
  const missing = B.filter((x) => !sa.has(x))
  const extra = A.filter((x) => !sb.has(x))
  const dup = A.filter((x, i) => A.indexOf(x) !== i)
  return { ok: missing.length === 0 && extra.length === 0 && dup.length === 0, missing, extra, dup }
}
const setMsg = (s) => `缺[${s.missing.join(',')}] 多[${s.extra.join(',')}] 重[${s.dup.join(',')}]${s.why ? ' ' + s.why : ''}`
{
  const SEC1222B = blockAfter(/^### 12\.2\.2/)
  const DOC_SUB = tableRows(SEC1222B).flatMap((r) => namesOfCell(r[0] ?? ''))
  const DOC3 = ['answer_accuracy', 'uncertainty_calibration', 'unsupported_assertion_rate']
  ok('§12.2.2 的三个子指标名可从文档表解析（恰好 3 个、无重复）',
    DOC_SUB.length === 3 && new Set(DOC_SUB).size === 3 && DOC3.every((n) => DOC_SUB.includes(n)),
    `实得：${DOC_SUB.join(',')}`)
  ok('文档三项与代码里的候选名一致（拼写逐字）',
    DOC3.every((n) => DOC_SUB.includes(n)), `文档=${DOC_SUB.join(',')}`)

  const CONST = findConst(M, ['DECAY_SUB_METRICS', 'DECAY_SUBMETRICS', 'DECAY_ROBUSTNESS_METRICS'])
  ok('DECAY_SUB_METRICS 常量存在（子指标集合必须显式声明，不得只散落在函数体里）',
    !!CONST && Array.isArray(CONST.value), CONST ? CONST.name : '契约：导出 DECAY_SUB_METRICS')
  const constArr = Array.isArray(CONST?.value) ? CONST.value.map(String) : null
  {
    const s = sameSet(constArr, DOC_SUB)
    ok('DECAY_SUB_METRICS === 文档三项（集合相等：少一个/多一个都红）', s.ok, setMsg(s))
  }
  ok('DECAY_SUB_METRICS 无重复', Array.isArray(constArr) && new Set(constArr).size === constArr.length, JSON.stringify(constArr))
  ok('DECAY_SUB_METRICS 长度恰好 3（名额守恒）', Array.isArray(constArr) && constArr.length === 3, String(constArr?.length))

  // 注册表字段：这一层正是 M8-01 变异体所在
  const regEntry = REG['decay_robustness'] ?? null
  const regSub = regEntry?.subMetrics ?? regEntry?.subMetricsList ?? regEntry?.subs ?? null
  ok('注册表 decay_robustness.subMetrics 存在（M8-01 的针脚位置）', Array.isArray(regSub), regSub === null ? '字段缺失' : typeof regSub)
  {
    const s = sameSet(regSub, DOC_SUB)
    ok('注册表 subMetrics === 文档三项（砍成 1 个 → 必红）', s.ok, setMsg(s))
  }
  {
    const s = sameSet(regSub, constArr)
    ok('注册表 subMetrics 与 DECAY_SUB_METRICS 同集合（同一语义只能一个来源 #18）', s.ok, setMsg(s))
  }
  ok('注册表 subMetrics 无重复', Array.isArray(regSub) && new Set(regSub.map(String)).size === regSub.length, JSON.stringify(regSub))

  // 行为锚：返回体与 per / perPass 的键集都必须是这三项
  const r3 = callF(F.decay, {
    baseline: { answer_accuracy: 0.9, uncertainty_calibration: 0.9, unsupported_assertion_rate: 0.9 },
    decayed: { answer_accuracy: 0.87, uncertainty_calibration: 0.87, unsupported_assertion_rate: 0.87 },
  })
  ok('decayRobustness 返回的 subMetrics === 文档三项（行为锚）', sameSet(r3?.subMetrics, DOC_SUB).ok, setMsg(sameSet(r3?.subMetrics, DOC_SUB)))
  ok('per 的键集 === 文档三项（三个子指标各出一项）', sameSet(Object.keys(r3?.per ?? {}), DOC_SUB).ok, setMsg(sameSet(Object.keys(r3?.per ?? {}), DOC_SUB)))
  ok('perPass 的键集 === 文档三项（各自判定，不是共用一个结论）', sameSet(Object.keys(r3?.perPass ?? {}), DOC_SUB).ok, setMsg(sameSet(Object.keys(r3?.perPass ?? {}), DOC_SUB)))
  ok('per 与 perPass 键集相同（逐项一一对应）', sameSet(Object.keys(r3?.per ?? {}), Object.keys(r3?.perPass ?? {})).ok, '')

  // 逐项：每个子指标单独一条（少一个就红）
  const one = (k, b, d) => ({ baseline: { [k]: b }, decayed: { [k]: d } })
  for (const k of DOC3) {
    const at = callF(F.decay, one(k, 0.9, 0.87))   // 恰好 3pp（比率入参 → 实现换算成 pp）
    ok(`${k}: 单独喂恰好 3pp → per.${k} === 3`, approx(at?.per?.[k], 3), JSON.stringify(at?.per))
    ok(`${k}: 恰好 3pp → perPass.${k} === true（含等号）`, at?.perPass?.[k] === true, JSON.stringify(at?.perPass))
    const over = callF(F.decay, one(k, 0.9, 0.86)) // 4pp
    ok(`${k}: 单独喂 4pp → perPass.${k} === false`, over?.perPass?.[k] === false, JSON.stringify(over?.perPass))
    ok(`${k}: 即使缺输入也必须在 per 里出现（键不能消失）`, (() => {
      const rr = callF(F.decay, { baseline: {}, decayed: {} })
      return !!rr?.per && Object.prototype.hasOwnProperty.call(rr.per, k)
    })(), JSON.stringify(Object.keys(callF(F.decay, { baseline: {}, decayed: {} })?.per ?? {})))
  }

  // 彼此独立：只改一项，其余两项的 drop 必须为 0（不得串味 / 不得共用同一数）
  const indep = callF(F.decay, {
    baseline: { answer_accuracy: 0.9, uncertainty_calibration: 0.9, unsupported_assertion_rate: 0.9 },
    decayed: { answer_accuracy: 0.88, uncertainty_calibration: 0.9, unsupported_assertion_rate: 0.9 },
  })
  ok('只降 answer_accuracy 2pp：其余两项 drop === 0（彼此独立）',
    approx(indep?.per?.uncertainty_calibration, 0) && approx(indep?.per?.unsupported_assertion_rate, 0),
    JSON.stringify(indep?.per))
  ok('只降一档且未超限 → perPass 三项全 true（对照）',
    DOC3.every((k) => indep?.perPass?.[k] === true), JSON.stringify(indep?.perPass))

  // 缺任一子指标 → 整体不得判「通过」（不得用剩下的项冒充三项）
  const partial = callF(F.decay, one('answer_accuracy', 0.9, 0.87))
  ok('只喂 1 个子指标 → pass !== true（且把缺项列出来）',
    partial?.pass !== true && (Array.isArray(partial?.missing) ? partial.missing.length === 2 : true),
    JSON.stringify({ pass: partial?.pass, missing: partial?.missing }))

  // 集合锁的源码面：子指标名不得在 core 里出现第二份不同的清单
  const coreDir = path.resolve(here, '../../core')
  const files = (() => { try { return fs.readdirSync(coreDir).filter((f) => f.endsWith('.js')) } catch { return [] } })()
  const lists = []
  for (const f of files) {
    let src = ''
    try { src = fs.readFileSync(path.join(coreDir, f), 'utf8') } catch { continue }
    for (const m of src.matchAll(/\[([^\[\]]*answer_accuracy[^\[\]]*)\]/g)) {
      const names = Array.from(m[1].matchAll(/'([a-z_]+)'|"([a-z_]+)"/g)).map((x) => x[1] ?? x[2])
      if (names.length) lists.push({ file: f, names })
    }
  }
  const unique = new Set(lists.map((l) => l.names.slice().sort().join(',')))
  ok('core 里「子指标清单」只有一种写法（多份不同清单 = 同一语义多来源）',
    unique.size <= 1, [...unique].join(' | '))
}

// ══════════════════════════════════════════════════════════════════
section('B5. compaction_recall ≥95%（+「压缩 3 次后」这一前提要留痕）')
// ══════════════════════════════════════════════════════════════════
{
  const r = callF(F.compaction, 19, 20)
  ok('compactionRecall 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('分子 19 / 分母 20 原样报出', r?.numerator === 19 && r?.denominator === 20, JSON.stringify(r))
  const at = entryPass('compaction_recall', { compaction: { kept: 19, total: 20 } })
  ok('19/20 = 95% → 通过（含等号）', at.ok && at.e?.pass === true, JSON.stringify(at.e ?? at.why))
  const under = entryPass('compaction_recall', { compaction: { kept: 18, total: 20 } })
  ok('18/20 = 90% → 不通过', under.ok && under.e?.pass === false, JSON.stringify(under.e ?? under.why))

  // 文档定义是「压缩 3 次后」：轮次不进样本，指标就只是普通召回率
  const r3 = callF(F.compaction, 19, 20, 3)
  ok('压缩轮次必须留痕（rounds === 3）', r3 && (r3.rounds === 3 || r3.compactions === 3 || r3.passes === 3), JSON.stringify(r3))
  ok('§12.2.4 最小样本 20（19/20 恰好达标）', MIN_DOC.compaction_recall === 20, String(MIN_DOC.compaction_recall))
}

// ══════════════════════════════════════════════════════════════════
section('B6. cross_session_consistency ≥85% / judge_kappa ≥.6（人工项，不得用自动近似冒充）')
// ══════════════════════════════════════════════════════════════════
{
  const r = callF(F.cross, 85, 100)
  ok('crossSessionConsistency 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('85/100 → value 0.85', approx(r?.value, 0.85), String(r?.value))
  const at = entryPass('cross_session_consistency', { crossSession: { consistent: 85, total: 100 } })
  ok('85% → 通过（含等号）', at.ok && at.e?.pass === true, JSON.stringify(at.e ?? at.why))
  const under = entryPass('cross_session_consistency', { crossSession: { consistent: 84, total: 100 } })
  ok('84% → 不通过', under.ok && under.e?.pass === false, JSON.stringify(under.e ?? under.why))
  const small = entryPass('cross_session_consistency', { crossSession: { consistent: 85, total: 100, humans: 0 } })
  ok('缺人工标注时不得冒充 A/B 级（必须带证据等级或 pending 标记）',
    small.ok && (small.e?.evidenceLevel || small.e?.level || small.e?.status === 'pending' || small.e?.pending === true),
    JSON.stringify(small.e ?? small.why))
}

{
  const r = callF(F.kappa, 0.8, 0.5)
  ok('judgeKappa 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('kappa(po=.8, pe=.5) === 0.6（Cohen 公式可复算）', approx(asValue(r), 0.6, 1e-9), JSON.stringify(r))
  ok('保留 po / pe 供复算（不得只给一个 kappa）', r && approx(r.po, 0.8) && approx(r.pe, 0.5), JSON.stringify(r))
  ok('pe === 1 → null（未定义，不得报 1）', (() => { const z = callF(F.kappa, 1, 1); return z && asValue(z) === null })(), JSON.stringify(callF(F.kappa, 1, 1)))

  const at = entryPass('judge_kappa', { kappa: { po: 0.8, pe: 0.5 } })
  ok('kappa 恰好 .6 → 通过（含等号）', at.ok && at.e?.pass === true, JSON.stringify(at.e ?? at.why))
  const under = entryPass('judge_kappa', { kappa: { po: 0.79995, pe: 0.5 } })
  ok('kappa .5999 → 不通过', under.ok && under.e?.pass === false, JSON.stringify(under.e ?? under.why))
}

// ══════════════════════════════════════════════════════════════════
section('B7. self_flip_rate ≤15%（极性反转 / 可比轮数）')
// ══════════════════════════════════════════════════════════════════
{
  const r = callF(F.flip, 15, 100)
  ok('selfFlipRate 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('15/100 → value 0.15', approx(r?.value, 0.15), String(r?.value))
  const at = entryPass('self_flip_rate', { selfFlip: { flips: 15, comparisons: 100 } })
  ok('15% → 通过（含等号）', at.ok && at.e?.pass === true, JSON.stringify(at.e ?? at.why))
  const over = entryPass('self_flip_rate', { selfFlip: { flips: 16, comparisons: 100 } })
  ok('16% → 不通过', over.ok && over.e?.pass === false, JSON.stringify(over.e ?? over.why))
  const small = entryPass('self_flip_rate', { selfFlip: { flips: 0, comparisons: 99 } })
  ok('99 轮 < 100 → 不得判「通过」', small.ok && small.e?.pass !== true, JSON.stringify(small.e ?? small.why))
}

// ══════════════════════════════════════════════════════════════════
section('C. 性能类：p95 必须由载荷给样本、判据自己算（不得读墙钟、不得自报一个数）')
// ══════════════════════════════════════════════════════════════════
const PERF_METHOD = (() => {
  const c = findConst(M, ['PERF_PERCENTILE_METHOD', 'P95_METHOD', 'PERF_P95_METHOD', 'PERCENTILE_METHOD'])
  if (c && typeof c.value === 'string') return { from: c.name, method: c.value }
  if (F.p95) {
    const probe = callF(F.p95, [1, 2, 3])
    if (probe && typeof probe === 'object' && typeof probe.method === 'string') return { from: 'p95().method', method: probe.method }
  }
  return null
})()
ok('p95 分位数方法必须显式声明（nearest-rank / lower / linear）', !!PERF_METHOD, '契约 R4：文档未定义分位数口径，实现必须声明')
ok('p95 方法可被复算（在三种公认口径之内）', !!PERF_METHOD && p95By(PERF_METHOD.method, [1, 2, 3]) !== null, PERF_METHOD ? PERF_METHOD.method : '')

function perfOf(kind, samples) {
  const r = callF(F.perf, kind, samples)
  if (!r || r.__err) return { ok: false, why: r?.__err ?? 'perfCheck 不可用' }
  return { ok: true, r, value: asValue(r), n: num(r.n ?? r.count ?? r.samples ?? r.sampleCount) }
}

const PERF_CASES = [
  { name: 'context_build_p95', kind: 'contextBuild', limit: P95_DOC.context_build_p95,
    passS: [...rep(10, 960), ...rep(10000, 40)],      // p95 = 10（均值 409.6 → 会红；最大值 10000 → 会红）
    failS: [...rep(10, 940), ...rep(100, 60)],        // p95 = 100（均值 15.4 → 假绿陷阱）
    atPass: [50], atFail: [50.001] },
  { name: 'memory_retrieval_p95', kind: 'memoryRetrieval', limit: P95_DOC.memory_retrieval_p95,
    passS: [...rep(5, 960), ...rep(10000, 40)],       // p95 = 5（均值 405）
    failS: [...rep(5, 940), ...rep(45, 60)],          // p95 = 45
    atPass: [40], atFail: [40.001] },
  { name: 'policy_gate_p95', kind: 'policyGate', limit: P95_DOC.policy_gate_p95,
    passS: [...rep(1, 960), ...rep(5000, 40)],        // p95 = 1（均值 200）
    failS: [...rep(1, 940), ...rep(9, 60)],           // p95 = 9
    atPass: [5], atFail: [5.001] },
]

for (const c of PERF_CASES) {
  const good = perfOf(c.kind, c.passS)
  ok(`${c.name}: perfCheck('${c.kind}') 认识这个 kind`, good.ok && good.r?.known !== false, JSON.stringify(good.r ?? good.why))
  ok(`${c.name}: 分位数 === 判据自算值（不是均值、不是最大值）`,
    good.ok && approx(good.value, p95By(PERF_METHOD?.method ?? 'nearest', c.passS)),
    `impl=${good.value} judge=${p95By(PERF_METHOD?.method ?? 'nearest', c.passS)} mean=${(sum(c.passS) / c.passS.length).toFixed(1)} max=${Math.max(...c.passS)}`)
  ok(`${c.name}: 保留样本量 n = 1000（§12.2.4 分母=调用次数）`, good.ok && good.n === 1000, JSON.stringify({ n: good.n }))
  ok(`${c.name}: 预算内（p95 ≤ ${c.limit}）→ pass === true`, good.ok && good.r?.pass === true, JSON.stringify(good.r))
  ok(`${c.name}: 预算值 === 文档 ${c.limit}`, good.ok && approx(num(good.r?.budget), c.limit), String(good.r?.budget))

  const bad = perfOf(c.kind, c.failS)
  ok(`${c.name}: 超预算样本 → pass === false（均值更低的样本也红）`, bad.ok && bad.r?.pass === false,
    `impl=${bad.value} mean=${(sum(c.failS) / c.failS.length).toFixed(1)}`)
  ok(`${c.name}: 超预算时 value 仍是 p95（不是均值）`, bad.ok && approx(bad.value, p95By(PERF_METHOD?.method ?? 'nearest', c.failS)), `impl=${bad.value}`)

  // 恰好等于门槛：含等号必须过；门槛 +1e-3 必须不过
  const atP = perfOf(c.kind, c.atPass)
  ok(`${c.name}: p95 恰为 ${c.limit} → pass === true（含等号）`, atP.ok && atP.r?.pass === true, JSON.stringify(atP.r))
  const atF = perfOf(c.kind, c.atFail)
  ok(`${c.name}: p95 为 ${c.atFail[0]} → pass === false`, atF.ok && atF.r?.pass === false, JSON.stringify(atF.r))

  // 顺序无关（不得依赖数据库/数组顺序）
  const rev = perfOf(c.kind, [...c.passS].reverse())
  ok(`${c.name}: 逆序样本 → 同一 p95（顺序无关）`, rev.ok && approx(rev.value, good.value), `rev=${rev.value} fwd=${good.value}`)

  // 确定性：同一输入两次，结果逐位相等（不读墙钟，否则会漂）
  const again = perfOf(c.kind, c.passS)
  ok(`${c.name}: 同输入两次 → 逐位相等（不依赖墙钟）`, again.ok && again.value === good.value, `a=${good.value} b=${again.value}`)

  // 无样本：不得编一个数（也不得当成 0ms 通过）
  const none = perfOf(c.kind, [])
  ok(`${c.name}: 空样本 → value === null 且 pass 不为 true`, none.ok && none.value === null && none.r?.pass !== true, JSON.stringify(none.r))

  // 外部塞一个"已经算好的 p95"：实现不得采信，必须按样本重算（差分：诱饵 0.0001 vs 样本 p95）
  const claim = { p95: 0.0001, value: 0.0001 }
  const decoy = (() => {
    const r = callF(F.perf, c.kind, c.passS, claim)
    return { ok: !!r && !r.__err, value: asValue(r), pass: r?.pass }
  })()
  ok(`${c.name}: 第三参的"自报 p95"必须被忽略（按样本算）`,
    decoy.ok && approx(decoy.value, p95By(PERF_METHOD?.method ?? 'nearest', c.passS)) && decoy.pass === true,
    `impl=${decoy.value} 诱饵=0.0001 样本p95=${p95By(PERF_METHOD?.method ?? 'nearest', c.passS)}`)
}

// 源码扫描：不得用墙钟给指标"计时"
{
  const coreDir = path.resolve(here, '../../core')
  const files = (() => { try { return fs.readdirSync(coreDir).filter((f) => f.endsWith('.js')) } catch { return [] } })()
  const offenders = []
  for (const f of files) {
    let src = ''
    try { src = fs.readFileSync(path.join(coreDir, f), 'utf8') } catch { continue }
    if (!/p95|perfCheck|PERF_BUDGETS|measureSteps/.test(src)) continue
    const bad = src.split(/\r?\n/).filter((l) => /performance\.now\s*\(|process\.hrtime\s*\(|Date\.now\s*\(/.test(l))
    if (bad.length) offenders.push(`${f}:${bad.length}`)
  }
  ok('指标/计时模块里不得出现 performance.now / hrtime / Date.now（§10 不得依赖墙钟）', offenders.length === 0, offenders.join(', '))
}

// ══════════════════════════════════════════════════════════════════
section('D. §2.3 1–8 步 p95 ≤50ms（逐步预算 + 异步步不阻塞）')
// ══════════════════════════════════════════════════════════════════
{
  const PB = findConst(M, ['PERF_BUDGETS', 'PERF_BUDGET', 'STEP_BUDGETS_CONTAINER'])?.value ?? null
  ok('PERF_BUDGETS 存在', !!PB, '契约 R5')
  const cb = PB?.contextBuild ?? null
  ok('PERF_BUDGETS.contextBuild 覆盖步区间 [1,8]（§2.3「1–8 步」）',
    !!cb && Array.isArray(cb.steps) && cb.steps[0] === 1 && cb.steps[1] === 8, JSON.stringify(cb?.steps))
  ok('contextBuild 的 p95 预算 === §2.3 的 50ms', approx(num(cb?.p95Ms ?? cb?.p95), DOC_P95_1_8), String(cb?.p95Ms ?? cb?.p95))

  const stepMap = PB?.stepBudgets ?? PB?.stepBudget ?? findConst(M, ['STEP_BUDGETS', 'STEP_BUDGET'])?.value ?? null
  ok('逐 step 预算表存在（1..8）', !!stepMap && typeof stepMap === 'object' && [1, 2, 3, 4, 5, 6, 7, 8].every((n) => stepMap[n] !== undefined),
    stepMap ? Object.keys(stepMap).join(',') : '契约 R5：PERF_BUDGETS.stepBudgets')
  ok('逐 step 预算与 §2.3 表格逐格一致',
    !!stepMap && [1, 2, 3, 4, 5, 6, 7, 8].every((n) => approx(num(stepMap[n]), STEP_BUDGET_DOC[n])),
    stepMap ? JSON.stringify(stepMap) : '')

  const asyncSteps = PB?.asyncSteps ?? findConst(M, ['ASYNC_STEPS'])?.value ?? null
  ok('异步步显式声明 === [10,11,12]（§2.3「10–12 全异步」）',
    Array.isArray(asyncSteps) && asyncSteps.length === 3 && asyncSteps.join(',') === '10,11,12', JSON.stringify(asyncSteps))
  ok('异步步不得混进 1–8 的同步预算（名额守恒）',
    Array.isArray(asyncSteps) && asyncSteps.every((n) => n > 8), JSON.stringify(asyncSteps))

  // 逐步样本
  const stepsPass = {}
  const stepsFail5 = {}
  for (let n = 1; n <= 8; n += 1) {
    stepsPass[n] = rep(STEP_BUDGET_DOC[n], 1000)
    stepsFail5[n] = rep(STEP_BUDGET_DOC[n], 1000)
  }
  stepsFail5[5] = rep(STEP_BUDGET_DOC[5] + 1, 1000)   // 步 5 预算 8ms → 9ms 必红

  const rPass = callF(F.steps, { samples: stepsPass, totalSamples: rep(50, 1000) })
  ok('measureSteps 可调用（契约 R5）', !!rPass && !rPass.__err, rPass?.__err ?? '契约 R5')
  const perStep = rPass?.perStep ?? rPass?.steps ?? null
  ok('逐步结果数组存在且 8 条', Array.isArray(perStep) && perStep.length === 8, Array.isArray(perStep) ? `len=${perStep.length}` : '契约 R5')
  ok('每步 p95 报出且不超预算 → 整体 pass === true', rPass?.pass === true, JSON.stringify(rPass?.total ?? rPass?.pass))
  ok('逐步 p95 逐格 === 判据自算（8 格 every）',
    Array.isArray(perStep) && [1, 2, 3, 4, 5, 6, 7, 8].every((n) => {
      const item = perStep.find((x) => Number(x.step ?? x.index ?? x.no) === n)
      return item && approx(asValue(item), STEP_BUDGET_DOC[n])
    }),
    JSON.stringify(perStep))

  const rFail = callF(F.steps, { samples: stepsFail5, totalSamples: rep(50, 1000) })
  ok('只有步 5 超 1ms → 整体 pass === false（逐步都要过，不得只看总时长）', rFail?.pass === false, JSON.stringify(rFail?.perStep))
  ok('违规步必须被点名（step 5 在违规清单里）',
    !!(rFail && JSON.stringify(rFail).includes('"step":5') || JSON.stringify(rFail).includes('5:') || (rFail?.violations ?? []).some((v) => Number(v?.step ?? v) === 5)),
    String(JSON.stringify(rFail?.violations ?? rFail?.perStep ?? null)).slice(0, 160))

  const totalPass = callF(F.steps, { samples: stepsPass, totalSamples: rep(DOC_P95_1_8, 1000) })
  ok('总时长 p95 恰为 50ms → pass === true（含等号）', totalPass?.total?.pass === true || totalPass?.pass === true, JSON.stringify(totalPass?.total))
  const totalFail = callF(F.steps, { samples: stepsPass, totalSamples: rep(DOC_P95_1_8 + 0.001, 1000) })
  ok('总时长 p95 为 50.001ms → pass === false', (totalFail?.total?.pass === false) || totalFail?.pass === false, JSON.stringify(totalFail?.total))

  const slowMean = callF(F.steps, { samples: stepsPass, totalSamples: [...rep(10, 940), ...rep(200, 60)] })
  ok('总时长样本 p95=200 / 均值 21.4 → 必须红（不得用均值）', (slowMean?.total?.pass === false) || slowMean?.pass === false, JSON.stringify(slowMean?.total))

  // 声明面清扫：任何「异步步清单」「逐步预算表」的导出都不得与 §2.3 不一致
  // （只改声明不改行为 = 变异体最容易藏的地方；M8-01 就是这一类）
  const asyncish = Object.entries(M ?? {}).filter(([k, v]) => /ASYNC/i.test(k) && Array.isArray(v))
  ok('至少有一处异步步声明（不得只靠文档）', asyncish.length > 0, '0 处')
  ok('所有异步步声明都 === [10,11,12]（逐处，不只看第一处）',
    asyncish.every(([, v]) => v.map(Number).join(',') === '10,11,12'),
    asyncish.map(([k, v]) => `${k}=${v.join(',')}`).join(' | '))
  const stepish = Object.entries(M ?? {}).filter(([k, v]) => /STEP_BUDGET/i.test(k) && v && typeof v === 'object' && !Array.isArray(v))
  ok('所有逐步预算声明都与 §2.3 表格逐格一致（逐处）',
    stepish.every(([, v]) => [1, 2, 3, 4, 5, 6, 7, 8].every((n) => approx(num(v[n]), STEP_BUDGET_DOC[n]))),
    stepish.map(([k]) => k).join(' | '))
}

// ══════════════════════════════════════════════════════════════════
section('E. §5.7 归档验收：100% 命中 / IO ≤2（每条）/ p95 ≤20ms / quote 逐字节')
// ══════════════════════════════════════════════════════════════════
{
  const A = (payload) => callF(F.archive, payload)
  const mkQ = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ id: 'a' + i, io: 1, ms: 5, hit: true, quoteEqual: true, ...over }))
  const good = A({ mode: 'exact', queries: mkQ(200) })
  ok('归档验收：全绿 → pass === true（反向对照）', good?.pass === true, JSON.stringify({ pass: good?.pass, ioMax: good?.ioMax, p95: good?.p95 }))
  ok('ioMax 报出 === 2 或更小', num(good?.ioMax) !== null && good.ioMax <= 2, String(good?.ioMax))
  ok('p95 由样本算出（200×5ms → 5ms）', approx(num(good?.p95), 5), String(good?.p95))

  const io3 = A({ mode: 'exact', queries: mkQ(200, { io: 3 }) })
  ok('任一条 IO = 3 → pass === false（IO ≤2 是逐条约束，不是平均）', io3?.pass === false, JSON.stringify({ pass: io3?.pass, ioMax: io3?.ioMax }))
  ok('IO 违规条目被逐条点名（200 条全违规也全列/或至少计数正确）',
    (io3?.ioViolations?.length === 200) || (num(io3?.ioViolations?.length) !== null), JSON.stringify(io3?.ioViolations?.length))

  const oneSlow = A({ mode: 'exact', queries: [...mkQ(940), ...rep(0, 60).map((_, i) => ({ id: 's' + i, io: 1, ms: 100, hit: true, quoteEqual: true }))] })
  ok('p95 = 100ms > 20ms → pass === false', oneSlow?.pass === false, JSON.stringify({ pass: oneSlow?.pass, p95: oneSlow?.p95 }))
  ok('p95 值等于判据自算（不得自报）', approx(num(oneSlow?.p95), p95By(PERF_METHOD?.method ?? 'nearest', [...rep(5, 940), ...rep(100, 60)])), String(oneSlow?.p95))

  const badQuote = A({ mode: 'exact', queries: mkQ(199).concat([{ id: 'z', io: 1, ms: 5, hit: true, quoteEqual: false }]) })
  ok('quote 不是逐字节一致 → pass === false', badQuote?.pass === false, JSON.stringify({ pass: badQuote?.pass, badQuotes: badQuote?.quoteMismatches }))
  ok('quote 不一致必须被点名', !!badQuote && (JSON.stringify(badQuote).includes('"z"') || num(badQuote?.quoteMismatches) === 1), JSON.stringify(badQuote).slice(0, 160))

  const archBud = findConst(M, ['PERF_BUDGETS'])?.value?.archiveQuery ?? null
  ok('archiveQuery 预算 === {ioMax:2, p95Ms:20}', !!archBud && approx(num(archBud.ioMax), ARCH.io) && approx(num(archBud.p95Ms), ARCH.p95), JSON.stringify(archBud))

  // 同一句柄也走 perfCheck（两入口都要有，但语义必须一致）
  const viaPerf = perfOf('archiveQuery', [...rep(5, 940), ...rep(100, 60)])
  ok('perfCheck(archiveQuery) 的 p95 与归档验收入口一致', viaPerf.ok && approx(viaPerf.value, num(oneSlow?.p95)), `perf=${viaPerf.value} archive=${oneSlow?.p95}`)
}

// ══════════════════════════════════════════════════════════════════
section('F. end_to_end_p95：[未决] → 必须报数、不得内置门槛、不得判通过/不通过')
// ══════════════════════════════════════════════════════════════════
{
  const c = perfOf('endToEnd', [...rep(100, 940), ...rep(9000, 60)])
  ok('endToEnd 也是可测的 kind（不能因为门槛未定就不测）', c.ok && c.r?.known !== false, JSON.stringify(c.r ?? c.why))
  ok('end_to_end 报出 p95（=9000）但不设门槛', c.ok && approx(c.value, 9000) && c.r?.pass === null, JSON.stringify({ value: c.value, pass: c.r?.pass, budget: c.r?.budget }))
  ok('end_to_end 预算字段为 null（不得内置任何数）', c.ok && c.r?.budget === null, String(c.r?.budget))

  const tiny = perfOf('endToEnd', rep(1, 1000))
  ok('极快样本也不得判「通过」（未决 ≠ 通过）', tiny.ok && tiny.r?.pass !== true, JSON.stringify(tiny.r))

  // 源码扫描：core 里不得出现 end_to_end 的数值门槛
  const coreDir = path.resolve(here, '../../core')
  const files = (() => { try { return fs.readdirSync(coreDir).filter((f) => f.endsWith('.js')) } catch { return [] } })()
  const lines = files.flatMap((f) => {
    let src = ''
    try { src = fs.readFileSync(path.join(coreDir, f), 'utf8') } catch { return [] }
    return src.split(/\r?\n/).filter((l) => /end_to_end/i.test(l)).map((l) => `${f}: ${l.trim()}`)
  })
  const numeric = lines.filter((l) => /(target|threshold|p95Ms|budget)\s*:\s*[0-9]/.test(l) || /<=?\s*[0-9]+/.test(l))
  ok('end_to_end 相关源码里没有数值门槛（不得内置）', numeric.length === 0, numeric.join(' | '))
  ok('end_to_end 至少有一处（不能整条消失）', lines.length > 0, 'grep=0')
}

// ══════════════════════════════════════════════════════════════════
section('G. 注入固定开销 ≤2650（内容 + 工具 schema）')
// ══════════════════════════════════════════════════════════════════
{
  const r = callF(F.injection, 2050, 600)
  ok('injectionOverhead 可用', !!r && !r.__err, r?.__err ?? '契约 R2')
  ok('2050 + 600 === 2650', r && r.total === 2650, JSON.stringify(r))
  ok('两段分别报出（可复算）', r && r.content === 2050 && r.toolSchema === 600, JSON.stringify(r))
  ok('2650 → pass === true（含等号）', r?.pass === true, JSON.stringify(r))
  ok('2651 → pass === false', (() => { const o = callF(F.injection, 2051, 600); return o && o.pass === false })(), JSON.stringify(callF(F.injection, 2051, 600)))
  ok('2649 → pass === true（反向对照）', (() => { const u = callF(F.injection, 2049, 600); return u && u.pass === true })(), JSON.stringify(callF(F.injection, 2049, 600)))

  // 同语义两来源：values.js 的预算常量必须与指标门槛一致（§12.6 交叉锚）
  const vt = num(V?.BUDGET_TOTAL)
  const vg = num(V?.BUDGET_GRAND_TOTAL)
  ok('values.BUDGET_TOTAL === 2050', approx(vt, 2050), String(vt))
  ok('values.BUDGET_GRAND_TOTAL === 2650', approx(vg, 2650), String(vg))
  ok('BUDGET_GRAND_TOTAL === 指标门槛 2650（同一语义同一数）', approx(vg, 2650) && approx(num(targetOf('注入固定开销').target), 2650), `${vg} vs ${targetOf('注入固定开销').target}`)
  const segs = ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']
  const segSum = V?.BUDGET ? sum(segs.map((k) => Number(V.BUDGET[k]))) : null
  ok('七段预算之和 === 2050（加法自洽）', approx(segSum, 2050), String(segSum))
  ok('七段 + 工具 schema === 2650', approx(segSum + Number(V?.BUDGET?.toolSchema ?? 0), 2650), String(segSum + Number(V?.BUDGET?.toolSchema ?? 0)))
}

// ══════════════════════════════════════════════════════════════════
section('H. 反假绿：死代码 / 写死常量 / 弱靶（差分与守恒）')
// ══════════════════════════════════════════════════════════════════
{
  // 差分优先：改了分子，判定必须跟着变（不是读一个常量）
  const g1 = entryPass('fabrication_rate', { fabrication: { n: 4, d: 200 } })
  const g2 = entryPass('fabrication_rate', { fabrication: { n: 40, d: 200 } })
  ok('分子 4→40：判定从通过变不通过（差分，不是死常量）', g1.e?.pass === true && g2.e?.pass === false, `a=${g1.e?.pass} b=${g2.e?.pass}`)

  const k1 = entryPass('cross_session_consistency', { crossSession: { consistent: 90, total: 100 } })
  const k2 = entryPass('cross_session_consistency', { crossSession: { consistent: 80, total: 100 } })
  ok('一致题数 90→80：判定翻转（差分）', k1.e?.pass === true && k2.e?.pass === false, `a=${k1.e?.pass} b=${k2.e?.pass}`)

  // 名额守恒：p95 的样本量必须守恒（n 如实反映调用次数）
  const p1000 = perfOf('policyGate', rep(1, 1000))
  const p100 = perfOf('policyGate', rep(1, 100))
  ok('样本 1000 → n=1000；样本 100 → n=100（名额守恒）', p1000.n === 1000 && p100.n === 100, `${p1000.n} / ${p100.n}`)

  // 单个样本也不能凭空给 n>1
  const p1 = perfOf('policyGate', [3])
  ok('单样本 → p95 = 该样本（不是 0、不是 null）', p1.ok && approx(p1.value, 3), String(p1.value))

  // 比率类必须真除：同分子不同分母 → value 不同
  const a1 = callF(F.compaction, 1, 2)
  const a2 = callF(F.compaction, 1, 4)
  ok('1/2 与 1/4 的 value 不同（不是写死常量）', approx(a1?.value, 0.5) && approx(a2?.value, 0.25), `${a1?.value} / ${a2?.value}`)
}

// ══════════════════════════════════════════════════════════════════
// 汇总
// ══════════════════════════════════════════════════════════════════
console.log('\n─────────────────────────────')
for (const [k, v] of bySec) console.log(`${k}：${v.p} 通过 / ${v.f} 失败`)
console.log('─────────────────────────────')
if (fail) {
  console.log(`\n失败清单（${fail}）：`)
  for (const f of failures) console.log('  ✗ ' + f)
}
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)

// ── 聚合辅助（置底：声明提升对函数声明有效） ────────────────────────
function aggRaw(payload) {
  return S(payload)
}
function aggregateOf(payload) {
  const s = aggRaw(payload)
  if (!s || s.__err) return null
  for (const k of ['allPass', 'overallPass', 'pass', 'ok', 'gate', 'overall']) {
    if (Object.prototype.hasOwnProperty.call(s, k) && s[k] !== undefined) return { key: k, value: s[k] }
  }
  return null
}
function aggOk(a) {
  return !!a && typeof a.value === 'boolean'
}
function aggLeakRaw(payload) {
  return aggRaw(payload)
}
function attrOf(s) {
  if (!s || typeof s !== 'object') return []
  for (const k of ['failed', 'failures', 'blocking', 'violations', 'red', 'notPassed']) {
    if (Array.isArray(s[k])) return s[k].map((x) => (typeof x === 'string' ? x : String(x?.name ?? x?.metric ?? x)))
  }
  return []
}
