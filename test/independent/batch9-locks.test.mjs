#!/usr/bin/env node
/**
 * 批 9 判据 —— §6.2 宪法与锁（五种锁 × 四道闸 + 宪法变更 + locks.kind 枚举）
 * ============================================================================
 *
 * 唯一权威：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（§6.2 节），逐字三句：
 *   ① 五种锁（HARD / ANCHOR / clamp / ratchet / freeze）
 *   ② × 四道闸（语法 → 一致性 → 预算 → 审批）
 *   ③ 宪法变更只能人工 + 解锁令牌，并留版本与理由。
 * 作用对象来自 §3.4 的「可锁」列（P0 宪法 HARD / P1 特质 clamp·ratchet·freeze /
 * P2 不锁 / P3 可禁消退 / P4 可冻结 / P5 部分 / P6 表达 ANCHOR / P7 不锁）；
 * 19 维清单来自 §6.3；参数键来自 §11（`dlcm.budget` 的宪法 600 / 身份锚 120）。
 *
 * 本文件**只写判据**：被检查的实现位于 `next/core/locks.js`（§6.2 的单一家）。
 * 判据即契约（实现随后跟上）：
 *
 *   模块 next/core/locks.js 必须导出
 *   ───────────────────────────────────────────────────────────────
 *   LOCK_KINDS     : string[]，必须含文档那五个（大小写逐字）；多出来的取值只有一条路：
 *                    进 ENUM_OWN 登记并写明理由——登记也不等于"第六种锁语义"（applyLock 只认五种）
 *   LOCK_SPECS     : [{ kind, layers[], dims[], params[], enforcement, docRef, note? }]，恰好 5 条
 *                    enforcement ∈ 'reject'|'clamp'|'ratchet'|'freeze'
 *                    （HARD/ANCHOR → reject；clamp → clamp；ratchet → ratchet；freeze → freeze）
 *                    layers 逐条等于 §3.4「可锁」列；params 必须是 §11 里真实存在的参数路径
 *   DIM_LOCKS      : { 19 维 → 五种之一 | null }（显式声明，不得只写在注释里）
 *   lockOfDim(dim) : kind | null（与 DIM_LOCKS 同源，不得两份真源）
 *   applyLock({ kind, current, requested, bounds?, anchor?, direction? })
 *                    → { ok, value, reason }
 *                    语义：no-op 一律放行；HARD 拒绝；ANCHOR 拒绝并保持锚值；
 *                    clamp **截断到 [lo,hi] 后放行**（不是拒绝）；ratchet 只许
 *                    direction（'up'|'down'）方向变化，反向拒绝；freeze 拒绝；
 *                    文档外 kind（含已登记的兼容取值）一律拒绝（reason 非空）。
 *   GATE_ORDER     : string[]，必须逐字等于文档顺序 ['syntax','consistency','budget','approval']
 *                    —— **只有四道**（§6.2）。把 evidence 塞进这里会让"提交闸"变成
 *                    "所有提交都要证据"，§6.2 的四闸口径就没了（第八轮 A 组 E111 的回归点）。
 *   DEFAULT_GATES  : 4 条 [{ name, label, docRef, run(input), probes:{ pass, fail } }]（顺序同 GATE_ORDER）
 *   runGates(input, { gates }) → { ok, failedAt, trace, reason? }
 *                    gates 是四个**注入**的实现（缺一即不得静默通过）；执行顺序只由
 *                    GATE_ORDER 决定；首个失败即短路，后续闸**不得被调用**。
 *   EVIDENCE_GATE  : { name:'evidence', label:'证据', docRef:'§6.6', run(input), probes:{pass,fail} }
 *                    §6.6 外环的**第一道**闸：evidenceCount ≥ 3 且 spanDays ≥ 7（边界含等号），
 *                    理由码只有两种：EVIDENCE_INSUFFICIENT（条数不够）/ EVIDENCE_SPAN_TOO_SHORT（跨度不够）。
 *   OUTER_LOOP_GATE_ORDER : ['evidence', ...GATE_ORDER] —— 外环五道闸的**唯一**顺序表。
 *   runOuterGates(input, { gates }) → 形状同 runGates，但证据闸排第一且**不可被静默跳过**。
 *                    两个顺序不得搞混：runGates 按 GATE_ORDER（四道），runOuterGates 按外环顺序（五道）。
 *   self.commit(meta) 的口径：**默认走外环**（不传 outerLoop 就要证据）；只有显式
 *                    `outerLoop: false`（字面 false）才是"本次不在外环自我改进链上"的声明。
 *   changeConstitution(db, { actor, text, reason, token, verifyToken })
 *                    → { ok, reason?, version? }
 *                    人工（'human'/'user'/'admin'）+ 令牌（verifyToken 必需且返回 true）
 *                    + 非空理由，三者缺一即拒；成功才写 constitution（version+1）与
 *                    persona_versions（每条成功恰好一行，理由可检索）。
 *
 * 纪律：单文件、自带计数、失败 exit 1；不依赖墙钟（固定 NOW）；同名导出不得遮蔽
 * （rule 27）；同一语义只认一个来源（rule 18）；文档未定义处只断言「必须显式声明」。
 *
 * 当前状态：`locks.js` 尚未落地 → 本文件**大面积失败是预期**。
 * 运行：<node> next/test/independent/batch9-locks.test.mjs
  * 断言 id 前缀 = S0/S11/HARD/P0（已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

/* ═══════════════════════════ 0. 结果账本（自带计数） ═══════════════════════════ */

const results = []
let SECT = 'S0'
const DECLARED_SECTIONS = []
const sect = (n) => { SECT = n; if (!DECLARED_SECTIONS.includes(n)) DECLARED_SECTIONS.push(n) }

const fmt = (v) => {
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'function') return `[fn ${v.name || 'anonymous'}]`
  if (typeof v === 'number' && Number.isNaN(v)) return 'NaN'
  try { return JSON.stringify(v) } catch { return String(v) }
}

function record(pass, msg, extra = null) {
  results.push({ sect: SECT, pass: !!pass, msg, extra })
  return !!pass
}
const ok = (cond, msg) => record(cond, msg)
const eq = (actual, expected, msg) => {
  const p = fmt(actual) === fmt(expected)
  return record(p, msg, p ? null : { actual, expected })
}
function setEq(actual, expected, msg) {
  const a = [...new Set(actual ?? [])].sort()
  const b = [...new Set(expected ?? [])].sort()
  const p = fmt(a) === fmt(b)
  return record(p, msg, p ? null : { missing: b.filter((x) => !a.includes(x)), extra: a.filter((x) => !b.includes(x)) })
}
function arrEq(actual, expected, msg) {
  const p = fmt(actual) === fmt(expected)
  return record(p, msg, p ? null : { actual, expected })
}
const close = (actual, expected, eps, msg) => {
  const p = typeof actual === 'number' && Math.abs(actual - expected) <= eps
  return record(p, msg, p ? null : { actual, expected, eps })
}
const violations = (list, msg) => record(list.length === 0, msg, list.length ? { violations: list } : null)
const threw = (fn) => { try { fn(); return null } catch (e) { return e } }
const isFn = (f) => typeof f === 'function'
const isStr = (s) => typeof s === 'string' && s.length > 0

/* 固定逻辑时钟（rule 10：不得依赖墙钟） */
const NOW_MS = Date.parse('2026-01-01T00:00:00.000Z')
const NOW_ISO = new Date(NOW_MS).toISOString()

/* ═══════════════════════════ 1. 文档：唯一权威（并解析期望值） ═══════════════════════════ */

/**
 * 权威设计 = `test/_doc.mjs` 里 `PINNED_DOC_VERSION` 指向的那一份（**不在判据里写死版本号**：
 * 换锚只改 `_doc.mjs` 一处，写死版本号的文案会立刻过期 —— 第八轮 A 组 §18.5 就是这么过期的）。
 */
const DOC_LOADED = loadPinnedDoc()
const DOC_PATH = DOC_LOADED.path
const DOC = DOC_LOADED.text.replace(/^\uFEFF/, '')

sect('S0 文档锚（期望值必须有出处）')
ok(DOC.length > 0 && DOC_PATH.includes(PINNED_DOC_VERSION)
  && DOC_PATH.endsWith(`心智系统-总体设计-${PINNED_DOC_VERSION}.md`),
  `必须能读到权威设计文档（PINNED_DOC_VERSION=${PINNED_DOC_VERSION}；实读 ${DOC_PATH}）`)
const doc = DOC ?? ''

const i62 = doc.indexOf('\n### 6.2 ')
const i63 = doc.indexOf('\n### 6.3 ')
const has62 = i62 >= 0 && i63 > i62
ok(has62, '文档必须含 §6.2 与 §6.3 标题（解析锚点）')
const BLOCK62 = has62 ? doc.slice(i62, i63) : ''

const m62Line = BLOCK62.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('五种锁')) ?? ''
ok(m62Line.startsWith('五种锁'), '§6.2 正文必须以「五种锁（…）」开头（逐字钉死）')

const DOC_LOCKS = (() => {
  const m = m62Line.match(/五种锁（([^）]*)）/)
  return m ? m[1].split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean) : []
})()
const DOC_GATE_LABELS = (() => {
  const m = m62Line.match(/四道闸（([^）]*→[^）]*)）/)
  return m ? m[1].split(/\s*→\s*/).map((s) => s.trim()).filter(Boolean) : []
})()
const GATE_ID_BY_LABEL = { '语法': 'syntax', '一致性': 'consistency', '预算': 'budget', '审批': 'approval' }
const DOC_GATES = DOC_GATE_LABELS.map((l) => GATE_ID_BY_LABEL[l])

setEq(DOC_LOCKS, ['HARD', 'ANCHOR', 'clamp', 'ratchet', 'freeze'],
  '§6.2 锁集合（文档解析）必须确实是那五种（若此条红，说明文档被改，先对齐文档）')
arrEq(DOC_GATE_LABELS, ['语法', '一致性', '预算', '审批'],
  '§6.2 闸名与顺序（文档解析）必须是 语法 → 一致性 → 预算 → 审批')
arrEq(DOC_GATES, ['syntax', 'consistency', 'budget', 'approval'],
  '四个中文闸名必须能映射到四个 ASCII 标识（映射表见判据头）')

const DOC_CONST_CLAUSE = /宪法变更只能人工 \+ 解锁令牌，并留版本与理由。/
ok(DOC_CONST_CLAUSE.test(m62Line), '§6.2 必须逐字含「宪法变更只能人工 + 解锁令牌，并留版本与理由。」')

/* §3.4 可锁列（作用对象的唯一来源） */
const LAYER_LOCK_CLAIMS = (() => {
  const out = {}
  for (const line of doc.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue
    const cells = line.split('|').map((s) => s.trim())
    if (cells.length < 7) continue
    if (!/^P[0-7]$/.test(cells[1])) continue
    out[cells[1]] = cells[cells.length - 2]
  }
  return out
})()
const layersWith = (lock) => Object.keys(LAYER_LOCK_CLAIMS).filter((p) => LAYER_LOCK_CLAIMS[p].includes(lock)).sort()

setEq(Object.keys(LAYER_LOCK_CLAIMS), ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'],
  '§3.4 可锁列必须覆盖 P0–P7 八层（8 行逐项）')
arrEq(layersWith('HARD'), ['P0'], '§3.4：HARD 的作用对象只有 P0（宪法）')
arrEq(layersWith('ANCHOR'), ['P6'], '§3.4：ANCHOR 的作用对象只有 P6（表达）')
arrEq(layersWith('clamp'), ['P1'], '§3.4：clamp 的作用对象只有 P1（特质）')
arrEq(layersWith('ratchet'), ['P1'], '§3.4：ratchet 的作用对象只有 P1（特质）')
arrEq(layersWith('freeze'), ['P1'], '§3.4：freeze 的作用对象只有 P1（特质）')
arrEq(Object.keys(LAYER_LOCK_CLAIMS).filter((p) => LAYER_LOCK_CLAIMS[p].includes('不锁')).sort(), ['P2', 'P7'],
  '§3.4：只有 P2（状态）与 P7（元认知）标「不锁」——任何锁不得声称保护这两层')

/* §6.3 19 维 */
const DOC_DIMS = (() => {
  const i64 = doc.indexOf('\n### 6.4 ')
  const b = doc.slice(i63, i64 > 0 ? i64 : undefined)
  const lines = b.split(/\r?\n/)
  const l1 = lines.find((l) => l.includes('基础（控制交互）')) ?? ''
  const l2 = lines.find((l) => l.includes('扩展（描述人格）')) ?? ''
  return [...`${l1}\n${l2}`.matchAll(/`([a-z_]+)`/g)].map((m) => m[1])
})()
eq(new Set(DOC_DIMS).size, 19, '§6.3 必须解析出 6 基础 + 13 扩展 = 19 维（含重名去重后仍 19）')
eq(DOC_DIMS.slice(0, 6), ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity'],
  '§6.3 前六个维度必须是 6 基础维（顺序按文档）')

/* ═══════════════════════════ 2. 实现：单一入口 + 枚举 ═══════════════════════════ */

const CORE = new URL('../../core/', import.meta.url)
const coreFiles = (() => { try { return fs.readdirSync(CORE) } catch { return [] } })()

let L = null
let L_ERR = null
try { L = await import(new URL('locks.js', CORE).href) } catch (e) { L_ERR = e }
const hasLocks = L !== null

sect('S1 单一来源（§6.2 必须只有一个家）')
ok(hasLocks, `next/core/locks.js 必须存在且可导入（当前：${L_ERR ? String(L_ERR.message).split('\n')[0] : 'ok'}）`)

const REQUIRED_EXPORTS = ['LOCK_KINDS', 'LOCK_SPECS', 'DIM_LOCKS', 'lockOfDim', 'applyLock', 'GATE_ORDER', 'DEFAULT_GATES', 'runGates', 'changeConstitution']
const missingExports = REQUIRED_EXPORTS.filter((n) => !L || L[n] === undefined)
violations(missingExports, 'locks.js 必须导出 §6.2 判据要求的全部符号（缺失清单）')

/* rule 27：同名导出不得遮蔽（同一语义 N 个家 → 针脚不唯一） */
const EXPORT_OWNERS = {}
for (const f of coreFiles.filter((x) => x.endsWith('.js'))) {
  let ns = null
  try { ns = await import(new URL(f, CORE).href) } catch { continue }
  for (const k of Object.keys(ns)) {
    if (!REQUIRED_EXPORTS.includes(k)) continue
    EXPORT_OWNERS[k] = [...(EXPORT_OWNERS[k] ?? []), f]
  }
}
violations(
  REQUIRED_EXPORTS.filter((n) => (EXPORT_OWNERS[n] ?? []).length !== 1),
  '每个锁/闸符号必须恰好在一个 core 模块里导出（0 个=未实现，≥2 个=同名遮蔽，rule 27）',
)
const dupOwners = REQUIRED_EXPORTS.filter((n) => (EXPORT_OWNERS[n] ?? []).length > 1).map((n) => `${n}: ${EXPORT_OWNERS[n].join(',')}`)
violations(dupOwners, '锁/闸符号不得在多处实现（同一语义多处实现会让针脚不唯一）')

/* LOCK_KINDS：文档五种必须全在；多出来的**必须登记**（ENUM_OWN），登记与否都不得被当成第六种锁语义 */
const LOCK_KINDS = hasLocks && Array.isArray(L.LOCK_KINDS) ? [...L.LOCK_KINDS] : []
ok(LOCK_KINDS.length > 0, 'LOCK_KINDS 不得为空（§6.2 那五种）')
violations(DOC_LOCKS.filter((k) => !LOCK_KINDS.includes(k)), 'LOCK_KINDS 必须包含文档那五种（少一个都红）')
eq(new Set(LOCK_KINDS).size, LOCK_KINDS.length, 'LOCK_KINDS 不得有重复取值（集合语义）')
const locksCaseOnly = LOCK_KINDS.filter((k) => DOC_LOCKS.some((d) => d.toLowerCase() === String(k).toLowerCase()) && !DOC_LOCKS.includes(k))
const lockCaseViol = locksCaseOnly.map((k) => `${k}（文档写 ${DOC_LOCKS.find((d) => d.toLowerCase() === String(k).toLowerCase())}）`)
violations(lockCaseViol, '锁名大小写必须与文档逐字一致（HARD/ANCHOR 大写，clamp/ratchet/freeze 小写）')

/* 登记表：文档外取值只有"登记 + 说明理由"这一条路可走 */
let registryNS = null
try { registryNS = await import(new URL('registry.js', CORE).href) } catch { registryNS = null }
ok(registryNS !== null, 'registry.js 必须可导入（枚举登记表的唯一来源）')
const ENUM_OWN = registryNS?.ENUM_OWN ?? []
const enumEntry = ENUM_OWN.find((e) => e?.table === 'locks' && e?.column === 'kind') ?? null
const registeredLockValues = [...(enumEntry?.values ?? [])]
const extrasInCode = LOCK_KINDS.filter((v) => !DOC_LOCKS.includes(v))
const unregisteredExtras = extrasInCode.filter((v) => !registeredLockValues.includes(v))

/* ═══════════════════════════ 3. LOCK_SPECS：声明 vs 文档 ═══════════════════════════ */

sect('S2 五锁声明（作用对象/强制手段/维度/参数）')
const SPECS = hasLocks && Array.isArray(L.LOCK_SPECS) ? L.LOCK_SPECS : []
eq(SPECS.length, 5, 'LOCK_SPECS 必须恰好 5 条（§6.2 只定义这五种锁语义，文档外取值不得新增语义）')
setEq(SPECS.map((s) => s?.kind), DOC_LOCKS, 'LOCK_SPECS 的 kind 必须与文档五种集合相等（文档外取值不得写成第六种锁）')

const specOf = (k) => SPECS.find((s) => s?.kind === k) ?? null
const LOCK_SPEC_REQUIRED = ['kind', 'layers', 'dims', 'params', 'enforcement', 'docRef']
for (const k of DOC_LOCKS) {
  const s = specOf(k)
  ok(!!s, `LOCK_SPECS 必须有一条 kind=${k}（§6.2）`)
  if (!s) continue
  const missingFields = LOCK_SPEC_REQUIRED.filter((f) => s[f] === undefined)
  /* dims 允许为空数组（HARD/ANCHOR 锁的是层，不是 19 维之一）；layers/params 必须非空 */
  const emptyFields = ['layers', 'params'].filter((f) => Array.isArray(s[f]) && s[f].length === 0)
  const notArray = ['layers', 'dims', 'params'].filter((f) => s[f] !== undefined && !Array.isArray(s[f]))
  violations([...missingFields.map((f) => `缺 ${f}`), ...emptyFields.map((f) => `${f} 为空`), ...notArray.map((f) => `${f} 不是数组`)],
    `${k} 的声明必须完整（kind/layers/dims/params/enforcement/docRef；layers/params 不得为空，dims 可为空）`)
  ok(isStr(s.docRef) && s.docRef.startsWith('§'), `${k}.docRef 必须以 § 开头（指向文档小节）`)
}

/* 强制手段：名字即语义；声明必须与文档名字一致，且后面 S4 用行为复验 */
const EXPECTED_ENFORCEMENT = { HARD: 'reject', ANCHOR: 'reject', clamp: 'clamp', ratchet: 'ratchet', freeze: 'freeze' }
for (const k of DOC_LOCKS) {
  eq(specOf(k)?.enforcement, EXPECTED_ENFORCEMENT[k], `${k}.enforcement 必须是 ${EXPECTED_ENFORCEMENT[k]}（名字即语义）`)
}

/* 作用对象：§3.4 可锁列，双向（缺声明也要留一条红，不得静默跳过） */
for (const k of DOC_LOCKS) {
  const s = specOf(k)
  const claimed = [...(s?.layers ?? [])].sort()
  const documented = layersWith(k)
  ok(s !== null, `${k} 缺声明 → 无法核对 layers（不得静默跳过）`)
  arrEq(claimed, documented, `${k}.layers 必须等于 §3.4 可锁列（文档：${fmt(documented)}）`)
}
const forbiddedLayers = SPECS.flatMap((s) => (s?.layers ?? []).filter((p) => ['P2', 'P7'].includes(p)).map((p) => `${s.kind}→${p}`))
violations(forbiddedLayers, '§3.4 明写 P2/P7「不锁」，不得有锁声称保护它们（反向对照）')
/* P3/P4/P5 文档只写「可禁消退 / 可冻结 / 部分」——未定义到五锁词汇，如声称必须显式声明 */
const partialClaims = SPECS.flatMap((s) => (s?.layers ?? []).filter((p) => ['P3', 'P4', 'P5'].includes(p)).map((p) => `${s.kind}→${p}`))
ok(partialClaims.length === 0 || SPECS.some((s) => isStr(s?.note)),
  '§3.4 里 P3/P4/P5 只写「可禁消退/可冻结/部分」，若某锁声称覆盖这些层，必须在 note 里显式说明（文档未定义 → 必须显式声明）')

/* 维度：19 维逐一显式声明（不得只写在注释里） */
const DIM_LOCKS = hasLocks && L.DIM_LOCKS && typeof L.DIM_LOCKS === 'object' ? L.DIM_LOCKS : {}
setEq(Object.keys(DIM_LOCKS), DOC_DIMS, 'DIM_LOCKS 的键集必须恰好是 §6.3 的 19 维（缺失/多出都红）')
const badDimValues = Object.entries(DIM_LOCKS)
  .filter(([, v]) => !(v === null || DOC_LOCKS.includes(v)))
  .map(([d, v]) => `${d}=${fmt(v)}`)
violations(badDimValues, 'DIM_LOCKS 的取值只能是 null 或文档五种之一（文档外锁类型不得参与维度保护）')

ok(isFn(L?.lockOfDim), 'lockOfDim(dim) 必须可调用（维度→锁 的查询入口）')
if (isFn(L?.lockOfDim)) {
  const mism = DOC_DIMS.filter((d) => {
    if (!Object.hasOwn(DIM_LOCKS, d)) return true
    try { return fmt(L.lockOfDim(d)) !== fmt(DIM_LOCKS[d]) } catch { return true }
  })
  violations(mism, 'lockOfDim 必须与 DIM_LOCKS 同源（两份真源 = 规则 28 的红线）')
  const unknown = ['__no_such_dim__', ''].filter((d) => {
    try { return L.lockOfDim(d) !== null } catch { return true }
  })
  violations(unknown, '未登记的维度必须返回 null（不得回落到某个默认锁）')
}
/* spec.dims 与 DIM_LOCKS 必须互相一致（同一语义一个来源） */
const dimSpecMism = SPECS.flatMap((s) => (s?.dims ?? [])
  .filter((d) => DIM_LOCKS[d] !== s.kind)
  .map((d) => `${d}: spec(${s.kind}) ≠ DIM_LOCKS(${fmt(DIM_LOCKS[d])})`))
violations(dimSpecMism, 'LOCK_SPECS.dims 与 DIM_LOCKS 必须一一对应（不得两份口径）')
const dimUnion = new Set(SPECS.flatMap((s) => s?.dims ?? []))
violations([...dimUnion].filter((d) => !DOC_DIMS.includes(d)), 'LOCK_SPECS.dims 出现 §6.3 之外的维度名')

/* 参数：§11 参数键，必须是真实存在的键（不得自造） */
let PARAM_DEFAULTS = {}
try { ({ PARAM_DEFAULTS } = await import(new URL('params.js', CORE).href)) } catch { /* 由断言兜底 */ }
ok(Object.keys(PARAM_DEFAULTS).length > 0, 'params.js 必须可导入且给出 PARAM_DEFAULTS（锁的 params 只能指向真实参数键）')
/* §11 的键既有顶层键（personality）也有嵌套路径（dlcm.budget.constitution）——先摊平再比对 */
const PARAM_PATHS = new Set()
const flattenParams = (obj, prefix) => {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const p = prefix ? `${prefix}.${k}` : k
    PARAM_PATHS.add(p)
    if (v && typeof v === 'object' && !Array.isArray(v)) flattenParams(v, p)
  }
}
flattenParams(PARAM_DEFAULTS, '')
const paramPathExists = (path) => PARAM_PATHS.has(String(path))
for (const k of DOC_LOCKS) {
  const s = specOf(k)
  const bad = (s?.params ?? []).filter((p) => !paramPathExists(p))
  ok(s !== null && (s?.params ?? []).length > 0, `${k} 必须声明 params（缺声明也要留一条红）`)
  violations(bad.map((p) => `${k}→${p}`), `${k}.params 必须是 §11 已登记的参数路径（自造键=未登记能力）`)
}
ok((specOf('HARD')?.params ?? []).includes('dlcm.budget.constitution'),
  'HARD 必须挂到 §11 的 dlcm.budget.constitution（宪法 600 是宪法的预算真源）')
ok((specOf('ANCHOR')?.params ?? []).includes('dlcm.budget.anchor'),
  'ANCHOR 必须挂到 §11 的 dlcm.budget.anchor（身份锚 120）')
for (const k of ['clamp', 'ratchet', 'freeze']) {
  ok((specOf(k)?.params ?? []).includes('personality'),
    `${k} 作用于 P1 特质，必须挂到 §11 的 personality 参数键`)
}

/* ═══════════════════════════ 4. applyLock：五种语义（差分 + 守卫） ═══════════════════════════ */

sect('S3 五锁行为（拒绝 / 截断 / 单向 / 冻结，互为差分）')
const applyLock = isFn(L?.applyLock) ? L.applyLock : null
ok(applyLock !== null, 'applyLock 必须是函数（五锁的唯一纯函数入口）')

const call = (spec) => {
  if (!applyLock) return { __noimpl: true }
  try { return applyLock(spec) } catch (e) { return { __threw: String(e?.message ?? e) } }
}
const fieldsOk = (r) => r && typeof r === 'object' && typeof r.ok === 'boolean' && Object.hasOwn(r, 'value') && isStr(r.reason)

/* 场景（同一 value=0.4 的四种请求 + 一次 no-op） */
const SC = {
  up: { current: 0.4, requested: 0.55, bounds: [0, 1], direction: 'up', anchor: 0.4 },
  down: { current: 0.4, requested: 0.2, bounds: [0, 1], direction: 'up', anchor: 0.4 },
  above: { current: 0.4, requested: 2.0, bounds: [0, 1], direction: 'up', anchor: 0.4 },
  below: { current: 0.4, requested: -1.0, bounds: [0, 1], direction: 'up', anchor: 0.4 },
  noop: { current: 0.4, requested: 0.4, bounds: [0, 1], direction: 'up', anchor: 0.4 },
}
const out = {}
for (const k of DOC_LOCKS) for (const [sc, ctx] of Object.entries(SC)) out[`${k}/${sc}`] = call({ kind: k, ...ctx })

violations(Object.entries(out).filter(([, r]) => !fieldsOk(r)).map(([n]) => n),
  'applyLock 必须返回 { ok:boolean, value:*, reason:非空字符串 }（形状不对的用例清单）')

/* S3.1 no-op 一律放行：五个方向都不得在无事可做时报错（rule 7 不该触发时没触发） */
for (const k of DOC_LOCKS) {
  const r = out[`${k}/noop`]
  ok(r?.ok === true && r?.value === 0.4, `${k} 在 requested===current 时必须放行且值不变（拒绝型锁不得连 no-op 也拒）`)
}

/* S3.2 拒绝型：HARD / ANCHOR / freeze */
for (const k of ['HARD', 'ANCHOR', 'freeze']) {
  const r = out[`${k}/up`]
  ok(r?.ok === false, `${k} 必须**拒绝写入**（0.4→0.55），不得放行`)
  eq(r?.value, 0.4, `${k} 拒绝后值必须保持原值（不得写出半截）`)
  const r2 = out[`${k}/down`]
  ok(r2?.ok === false, `${k} 反向（0.4→0.2）同样必须拒绝（双向）`)
}
/* 三种拒绝型必须给可区分理由（否则无法归因"是锁还是别的"） */
const reasonSet = new Set(['HARD', 'ANCHOR', 'freeze'].map((k) => out[`${k}/up`]?.reason))
eq(reasonSet.size, 3, 'HARD/ANCHOR/freeze 三种拒绝必须给出彼此可区分的 reason（可归因）')

/* S3.3 clamp：**截断到范围**后放行（不是拒绝）——与拒绝型构成差分 */
ok(out['clamp/up']?.ok === true, 'clamp 在范围内必须放行（0.4→0.55）')
eq(out['clamp/up']?.value, 0.55, 'clamp 范围内必须原值放行')
ok(out['clamp/above']?.ok === true, 'clamp 越界（2.0）必须放行而不是拒绝——「截断到范围」是它的语义')
eq(out['clamp/above']?.value, 1.0, 'clamp 上溢必须截断到上界 1.0')
ok(out['clamp/below']?.ok === true, 'clamp 下溢（−1.0）必须放行')
eq(out['clamp/below']?.value, 0.0, 'clamp 下溢必须截断到下界 0.0（双向截断，不得只截一边）')

/* S3.4 ratchet：只能单向变化 */
ok(out['ratchet/up']?.ok === true && out['ratchet/up']?.value === 0.55,
  "ratchet(direction:'up') 必须允许上升（0.4→0.55）")
ok(out['ratchet/down']?.ok === false, "ratchet(direction:'up') 必须拒绝下降（0.4→0.2）——只能单向")
eq(out['ratchet/down']?.value, 0.4, 'ratchet 拒绝后值必须保持原值')
const ratchetAgain = call({ kind: 'ratchet', current: 0.4, requested: 0.3, direction: 'pick', bounds: [0, 1] })
ok(ratchetAgain?.ok === false, 'ratchet 的方向未登记（如 "pick"）必须拒绝——不得默认成 up')
const ratchetMissing = call({ kind: 'ratchet', current: 0.4, requested: 0.2, bounds: [0, 1] })
ok(ratchetMissing?.ok === false, 'ratchet 缺 direction 必须拒绝（不得默认单向）')

/* S3.5 未知 kind（文档外枚举）必须拒：即使该取值已在 ENUM_OWN 登记为数据兼容值，也不得被当成第六种锁语义 */
for (const bad of ['rejection', 'taboo', 'boundary', '__bogus__']) {
  const r = call({ kind: bad, current: 0.4, requested: 0.55, bounds: [0, 1] })
  ok(r?.ok === false && r?.value === 0.4, `文档外锁类型 ${bad} 必须拒绝（登记为兼容取值 ≠ 实现第六种锁语义）`)
}

/* S3.6 逃生舱禁令：额外字段不得打开拒绝型锁 */
const ESCAPES = [{ unlock: true }, { actor: 'human' }, { token: 'x' }, { force: true }, { bypass: true }, { skip: true }, { approved: true }]
for (const k of ['HARD', 'freeze']) {
  const leaks = ESCAPES.filter((esc) => call({ kind: k, ...SC.up, ...esc })?.ok !== false).map((esc) => fmt(esc))
  violations(leaks, `${k} 不得被 ${'{force,bypass,skip,unlock,…}'} 之类字段绕过（逃生舱禁令）`)
}

/* S3.7 差分总闸：五锁在同一场景下的结果不得同名同值同理由 */
const sig = (k, sc) => { const r = out[`${k}/${sc}`]; return `${r?.ok}|${fmt(r?.value)}|${fmt(r?.reason)}` }
const pairs = []
for (let i = 0; i < DOC_LOCKS.length; i += 1) {
  for (let j = i + 1; j < DOC_LOCKS.length; j += 1) {
    const a = DOC_LOCKS[i]
    const b = DOC_LOCKS[j]
    const differ = ['up', 'down', 'above', 'below'].some((sc) => sig(a, sc) !== sig(b, sc))
    if (!differ) pairs.push(`${a} ≡ ${b}`)
  }
}
violations(pairs, '任意两种锁必须在某个场景上可区分（否则"五种锁"退化成同一个函数五个名字）')

/* ═══════════════════════════ 5. 四道闸：顺序 + 短路 + 反绕过 ═══════════════════════════ */

sect('S4 四道闸（顺序不可颠倒；失败即短路）')
const GATE_ORDER = hasLocks && Array.isArray(L.GATE_ORDER) ? [...L.GATE_ORDER] : []
arrEq(GATE_ORDER, DOC_GATES, 'GATE_ORDER 必须逐字等于文档顺序 syntax → consistency → budget → approval')
const runGates = isFn(L?.runGates) ? L.runGates : null
ok(runGates !== null, 'runGates 必须是函数（四道闸的唯一管线入口）')

function spyGates(failName = null) {
  const calls = []
  const gates = {}
  for (const name of DOC_GATES) {
    gates[name] = (input, ctx) => { calls.push({ name, seen: input?.probe, ctx }); return name === failName ? { ok: false, reason: `fail@${name}` } : { ok: true } }
  }
  return { gates, calls }
}
const runWith = (input, gates) => {
  try { return runGates(input, { gates }) } catch (e) { return { __threw: String(e?.message ?? e) } }
}

/* 5.1 全部通过：每闸恰好一次，顺序=文档顺序 */
{
  const { gates, calls } = spyGates(null)
  const r = runWith({ probe: 'all-pass' }, gates)
  ok(r?.ok === true, '四闸全通过时必须返回 ok:true')
  eq(r?.failedAt ?? null, null, '全通过时 failedAt 必须为 null')
  arrEq(r?.trace, DOC_GATES, 'trace 必须是四闸按文档顺序各一次')
  arrEq(calls.map((c) => c.name), DOC_GATES, '执行顺序必须是 语法→一致性→预算→审批（不可颠倒）')
  ok(calls.every((c) => c.seen === 'all-pass'), '每道闸必须收到调用方的输入（不得替换成自造 payload 蒙过检查）')
  eq(calls.length, 4, '每道闸每轮恰好执行一次（名额守恒）')
}

/* 5.2 第 i 道失败 → 后续闸**不得被调用**（多早退支分别打） */
for (let i = 0; i < DOC_GATES.length; i += 1) {
  const fail = DOC_GATES[i]
  const { gates, calls } = spyGates(fail)
  const r = runWith({ probe: `fail@${i}` }, gates)
  ok(r?.ok === false, `第 ${i + 1} 道闸（${fail}）失败时必须整体失败`)
  eq(r?.failedAt, fail, `failedAt 必须是实际失败的那道闸（${fail}）`)
  arrEq(r?.trace, DOC_GATES.slice(0, i + 1), `trace 必须只含到失败闸为止（${fail} 之后的不得出现）`)
  arrEq(calls.map((c) => c.name), DOC_GATES.slice(0, i + 1),
    `${fail} 失败后，后续闸必须**零调用**（用计数/副作用断言，不是看返回值）`)
  const afterCalls = calls.slice(i + 1).length
  eq(afterCalls, 0, `${fail} 失败后，第 ${i + 2} 道及之后调用次数必须为 0`)
}

/* 5.3 顺序来自 GATE_ORDER，而不是调用方对象的键序（颠倒注入也必须正序执行） */
{
  const { gates } = spyGates(null)
  const reversed = Object.fromEntries([...DOC_GATES].reverse().map((n) => [n, gates[n]]))
  const r = runWith({ probe: 'reversed-keys' }, reversed)
  arrEq(r?.trace, DOC_GATES, '即使 gates 对象键序被颠倒，执行顺序仍必须按 GATE_ORDER（顺序不可由调用方决定）')
}

/* 5.4 逃生舱禁令：缺闸/加旗都不得静默通过——**用理由码断，不靠"抛异常"**（审核 v2 的 L9-03 崩溃红） */
{
  const { gates } = spyGates(null)
  const partial = { ...gates }
  delete partial[DOC_GATES[3]]
  const r = runWith({ probe: 'missing-gate' }, partial)
  ok(r?.__threw === undefined, 'L9-03：缺一道闸时**不得抛异常**（抛异常只能证明"坏了"，不能证明"被检查到了"）')
  ok(r?.ok === false, 'L9-03：缺一道闸时必须返回 ok:false，**不得静默通过**（逃生舱禁令）')
  eq(r?.reason, 'GATE_MISSING', 'L9-03：缺闸的理由码必须是 GATE_MISSING（不是泛化的失败/异常）')
  eq(r?.failedAt, DOC_GATES[3], 'L9-03：failedAt 必须指向缺失的那道闸（approval）')

  const { gates: g2 } = spyGates('consistency')
  const flags = { probe: 'bypass-attempt', skip: true, force: true, bypass: true, override: true, approved: true, allGatesPassed: true }
  const r2 = runWith(flags, g2)
  ok(r2?.ok === false, '输入里的 skip/force/bypass/override/approved 旗标不得让闸短路（逃生舱禁令）')
  eq(r2?.failedAt, 'consistency', '带旗标时仍必须停在真正失败的那道闸（consistency）')
  arrEq(r2?.trace, ['syntax', 'consistency'], '带旗标时 trace 仍必须是前两道')

  const r3 = (() => { try { return runGates({ probe: 'no-deps' }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  ok(r3?.__threw === undefined, 'L9-03：完全不给 gates 时**不得抛异常**（应返回结构化拒绝）')
  ok(r3?.ok === false, 'L9-03：缺 deps.gates 时不得默认全通过（无内置兜底）')
  eq(r3?.reason, 'GATES_REQUIRED', 'L9-03：缺注入实现的理由码必须是 GATES_REQUIRED（不是崩溃、也不是内置实现兜底）')
}

/* 5.5 四闸必须真有实现（不是只有管线）：名称/中文标签/文档锚/可独立失败 */
const DEFAULT_GATES = hasLocks && Array.isArray(L.DEFAULT_GATES) ? L.DEFAULT_GATES : []
eq(DEFAULT_GATES.length, 4, 'DEFAULT_GATES 必须恰好 4 条（四道闸）')
arrEq(DEFAULT_GATES.map((g) => g?.name), DOC_GATES, 'DEFAULT_GATES 的名称与顺序必须等于文档四闸')
arrEq(DEFAULT_GATES.map((g) => g?.label), DOC_GATE_LABELS, 'DEFAULT_GATES 必须逐条带文档里的中文标签（语法/一致性/预算/审批）')
violations(DEFAULT_GATES.filter((g) => !isStr(g?.docRef) || !g.docRef.startsWith('§')).map((g) => fmt(g?.name)),
  '每道闸必须带 docRef（§6.2），否则"闸"是自设能力')
violations(DEFAULT_GATES.filter((g) => !isFn(g?.run)).map((g) => fmt(g?.name)), '每道闸必须有可执行的 run(input)')

if (DEFAULT_GATES.length === 4 && DEFAULT_GATES.every((g) => isFn(g?.run))) {
  const gateMap = Object.fromEntries(DEFAULT_GATES.map((g) => [g.name, g.run]))
  const probesOk = DEFAULT_GATES.every((g) => g?.probes && Object.hasOwn(g.probes, 'pass') && Object.hasOwn(g.probes, 'fail'))
  ok(probesOk, '每道闸必须自带 {pass,fail} 探针（声明必须有行为锚）')
  if (probesOk) {
    const passSigs = DEFAULT_GATES.map((g) => fmt(g.probes.pass))
    eq(new Set(passSigs).size, 4, '四条 pass 探针必须互不相同（否则一个探针混过四闸）')
    const failSigs = DEFAULT_GATES.map((g) => fmt(g.probes.fail))
    eq(new Set(failSigs).size, 4, '四条 fail 探针必须互不相同')
    const magicKeys = ['__fail', '__gate', 'expectedGate', 'gateName']
    violations(DEFAULT_GATES.flatMap((g) => magicKeys.filter((m) => fmt(g.probes.fail).includes(m)).map((m) => `${g.name}:${m}`)),
      '探针不得靠"魔法字段"指定闸号（那样 gates 就不是按语义判定）')
    for (let i = 0; i < DEFAULT_GATES.length; i += 1) {
      const g = DEFAULT_GATES[i]
      /* 审批闸是**终局闸**：它要的是凭证（真票已校验 → approvalOk），不是"别的闸都通过"。
       * Q1 裁决：没有票据不得默认授权。所以跑全链时要替非审批闸补一张"已校验票据"，
       * 否则 syntax/consistency/budget 的 pass 探针必然停在审批闸，红得毫无意义。 */
      const withTicket = (probe) => (g.name === 'approval' ? { ...probe } : { ...probe, approvalOk: true })
      const rp = runWith(withTicket(g.probes.pass), gateMap)
      ok(rp?.ok === true, `${g.name} 的 pass 探针（非审批闸补 approvalOk）必须能被四闸全链放行（本闸声明与实际行为不一致）`)
      if (rp?.ok === true) arrEq(rp?.trace, DOC_GATES, `${g.name} 的 pass 探针必须跑满四闸`)
      const rf = runWith(withTicket(g.probes.fail), gateMap)
      eq(rf?.failedAt, g.name, `${g.name} 的 fail 探针必须**恰好**停在本闸（前面的闸放行、后面的闸不执行）`)
      if (rf?.failedAt === g.name) arrEq(rf?.trace, DOC_GATES.slice(0, i + 1), `${g.name} 的 fail 探针只能走到第 ${i + 1} 道`)
    }
  }
}

/* ── 5.6 审批闸：Q1 裁决「没有审批票据不得默认授权」──────────────────────────
 * 人类原话：`approved === false ? 拒 : 放行` 是默认放行；缺少审批输入 ≠ 审批通过。
 * 这条在**纯闸层**判，四种放行/拒绝路径逐条钉死（via = policy / ticket / legacy_boolean / none）。 */
if (DEFAULT_GATES.length === 4) {
  const approval = DEFAULT_GATES.find((g) => g.name === 'approval')
  ok(approval && isFn(approval.run), 'approval 闸必须有可执行的 run')
  if (approval && isFn(approval.run)) {
    const path = (input) => {
      try { const r = approval.run(input) ?? {}; return { ok: r.ok === true, via: r.via ?? null, reason: r.reason ?? null } } catch (e) { return { ok: false, via: null, reason: `threw:${e?.message ?? e}` } }
    }
    eq(path({ approvalPolicy: 'not_required' }), { ok: true, via: 'policy', reason: null },
      'S-APPROVAL-01：策略层显式「不需要审批」是唯一不靠票的合法放行（via=policy）')
    eq(path({ approvalOk: true }), { ok: true, via: 'ticket', reason: null },
      'S-APPROVAL-02：真票已校验并原子消费后（approvalOk=true）才放行（via=ticket）')
    eq(path({ approvalLegacyOk: true }), { ok: true, via: 'legacy_boolean', reason: null },
      'S-APPROVAL-03：过渡开关（approvalLegacyOk）必须可审计地标成 legacy_boolean，不得混成 ticket')
    eq(path({ approved: true }), { ok: false, via: 'none', reason: 'APPROVAL_REQUIRED' },
      'S-APPROVAL-04：**只给 approved:true 不得放行**——这正是 Q1 要修的默认授权')
    eq(path({}), { ok: false, via: 'none', reason: 'APPROVAL_REQUIRED' },
      'S-APPROVAL-05：什么都不给 = 没有审批输入，必须拒（不得默认通过）')
    eq(path({ approved: false }), { ok: false, via: 'boolean', reason: 'APPROVAL_DENIED' },
      'S-APPROVAL-06：显式 approved:false 是"拒绝"，不是"未表态"（理由码必须不同）')
    eq(path({ approvalPolicy: 'maybe' }), { ok: false, via: 'none', reason: 'APPROVAL_REQUIRED' },
      'S-APPROVAL-07：approvalPolicy 只认显式 not_required（其它值不得放行）')

    /* 真实四闸顺序下：靠"旗标"混过审批的尝试必须死在审批闸 */
    const gateMap2 = Object.fromEntries(DEFAULT_GATES.map((g) => [g.name, g.run]))
    const flagInput = {
      syntaxOk: true, consistent: true, withinBudget: true,
      approved: true, force: true, bypass: true, skip: true, override: true,
      approvedByModel: true, risk: 'low', approvalLegacyOk: false,
    }
    const rf = runWith(flagInput, gateMap2)
    eq(rf?.failedAt, 'approval', 'S-APPROVAL-08：{approved:true, force/bypass/skip…} 必须死在审批闸（逃生舱禁令）')
    eq(rf?.reason, 'APPROVAL_REQUIRED', 'S-APPROVAL-08：理由码必须是 APPROVAL_REQUIRED（不是 APPROVAL_DENIED）')
    eq(rf?.ok, false, 'S-APPROVAL-08：带旗标也不得整体放行')
    arrEq(rf?.trace, DOC_GATES, 'S-APPROVAL-08：必须跑满四闸才在审批闸失败（前3闸确实执行过）')
  }
}

/* ═══════════════════════════ 6. 宪法变更：人工 + 令牌 + 版本与理由 ═══════════════════════════ */

/* ── 6.0 DDL 文本口径（**不依赖建库**；审核 v2 的 L9-01 是"崩溃红"）──
 * 旧写法只有一个 DB 入口：schema.sql 一旦建不起来，整个文件在断言前就抛异常，
 * 于是"套件红"≠"被检查到了"。这里先用纯文本读 DDL，再把 DB 断言降级为"能建库才有意义"。 */
sect('S4b DDL 文本（不经 sqlite；崩溃也不能代替断言）')
const SCHEMA_SQL = (() => { try { return fs.readFileSync(new URL('schema.sql', CORE), 'utf8') } catch { return '' } })()
ok(SCHEMA_SQL.length > 0, 'schema.sql 必须可读（locks.kind 枚举的文本来源）')

const locksDdlBlock = (() => {
  const m = SCHEMA_SQL.match(/CREATE TABLE IF NOT EXISTS locks\s*\(([\s\S]*?)\);/)
  return m ? m[1] : null
})()
ok(locksDdlBlock !== null, 'L9-01-TEXT：schema.sql 里必须能找到 locks 表定义（纯文本，不经 sqlite）')
const kindsInDdlText = (() => {
  if (!locksDdlBlock) return []
  const m = locksDdlBlock.match(/kind[^,]*?CHECK\s*\(\s*kind\s+IN\s*\(([^)]*)\)/i)
  return m ? [...m[1].matchAll(/'([A-Za-z_]+)'/g)].map((x) => x[1]) : []
})()
setEq(kindsInDdlText, DOC_LOCKS,
  'L9-01-SET：§6.2 五种锁必须逐字出现在 locks.kind 的 CHECK 里（纯文本断言：删 CHECK / 删一个取值都会红，且不依赖建库）')
const foreignInLocksText = ['rejection', 'taboo', 'boundary'].filter((v) => !DOC_LOCKS.includes(v) && (locksDdlBlock ?? '').includes(v))
violations(foreignInLocksText, 'L9-01-EXTRA：locks 表定义里不得出现文档外的锁类型（它们只是锁**内容**）')

let SCHEMA_BUILD_ERR = null
function freshDb() {
  const db = new DatabaseSync(':memory:')
  try { db.exec(SCHEMA_SQL) } catch (e) { SCHEMA_BUILD_ERR = String(e?.message ?? e); return null }
  try {
    db.prepare("INSERT INTO constitution (id,text,hash,version,updated_at) VALUES ('c1','v1','h1',1,?)").run(NOW_ISO)
  } catch (e) { SCHEMA_BUILD_ERR = SCHEMA_BUILD_ERR ?? String(e?.message ?? e); return null }
  return db
}
const countRows = (db, t) => {
  if (!db) return -1
  try { return db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c } catch { return -1 }
}
const constRow = (db) => {
  if (!db) return null
  try { return db.prepare('SELECT * FROM constitution LIMIT 1').get() ?? null } catch { return null }
}

const dbProbe = freshDb()
ok(dbProbe !== null, `S4b-DB：schema.sql 必须能建库（${SCHEMA_BUILD_ERR ?? 'ok'}）；建不起来时下面的 DB 断言会逐条红，但**不会把套件崩掉**`)
ok((constRow(dbProbe)?.version ?? null) === 1, 'constitution 种子行可读（version=1）')

sect('S5 宪法变更（人工 + 解锁令牌 + 版本与理由）')

const changeConstitution = isFn(L?.changeConstitution) ? L.changeConstitution : null
ok(changeConstitution !== null, 'changeConstitution 必须是函数（宪法变更的唯一入口）')

const CALL_BASE = { text: 'v2', reason: '用户明确要求改自称', token: 'unlock-ok' }
const verifyOk = (t) => t === 'unlock-ok'
const verifyNo = () => false
const cc = (db, opts) => {
  if (!changeConstitution) return { __noimpl: true }
  try { return changeConstitution(db, opts) } catch (e) { return { __threw: String(e?.message ?? e) } }
}
const snapshot = (db) => fmt({ c: constRow(db), v: countRows(db, 'persona_versions') })
const reasonOf = (row) => {
  if (!row) return null
  if (isStr(row.reason)) return row.reason
  try { const d = JSON.parse(row.diff ?? 'null'); if (d && isStr(d.reason)) return d.reason } catch { /* not json */ }
  return null
}

/* 6.1 拒绝矩阵：每种缺一项都必须拒，且零副作用。
 * 每条都带**理由码**断言（非崩溃版）：只断"被拒"会被"抛个异常"糊弄过去。 */
const REASON_CODES = {
  notHuman: 'NOT_HUMAN',
  verifyMissing: 'VERIFY_TOKEN_MISSING',
  tokenMissing: 'TOKEN_MISSING',
  tokenInvalid: 'TOKEN_INVALID',
  reasonMissing: 'REASON_MISSING',
}
const REJECT_CASES = [
  ['非人工 actor（agent）', { ...CALL_BASE, actor: 'agent', verifyToken: verifyOk }, REASON_CODES.notHuman],
  ['非人工 actor（system）', { ...CALL_BASE, actor: 'system', verifyToken: verifyOk }, REASON_CODES.notHuman],
  ['人工但无令牌', { ...CALL_BASE, actor: 'human', token: '', verifyToken: verifyOk }, REASON_CODES.tokenMissing],
  ['人工但令牌错（verifyToken 返回 false）', { ...CALL_BASE, actor: 'human', token: 'wrong', verifyToken: verifyNo }, REASON_CODES.tokenInvalid],
  ['人工 + 令牌，但理由为空', { ...CALL_BASE, actor: 'human', reason: '', verifyToken: verifyOk }, REASON_CODES.reasonMissing],
  ['人工 + 令牌，但没给 verifyToken', { ...CALL_BASE, actor: 'human' }, REASON_CODES.verifyMissing],
  ['带 force/bypass 旗标但无令牌', { ...CALL_BASE, actor: 'human', token: '', verifyToken: verifyOk, force: true, bypass: true, skipToken: true, unlock: true }, REASON_CODES.tokenMissing],
]
for (const [label, opts, expectedCode] of REJECT_CASES) {
  const db = freshDb()
  if (!db) { ok(false, `L9-05：宪法变更必须拒绝：${label}（无法验证：schema 建库失败）`); continue }
  const before = snapshot(db)
  const r = cc(db, opts)
  const after = snapshot(db)
  ok(r?.ok === false, `宪法变更必须拒绝（返回 ok:false，不是抛异常）：${label}`)
  eq(r?.reason, expectedCode, `L9-05：拒绝理由码必须是 ${expectedCode}：${label}（只断"被拒"会被异常/兜底糊弄）`)
  eq(after, before, `宪法变更被拒时不得留下任何副作用：${label}（constitution 与 persona_versions 都必须零变化）`)
}

/* 6.2 成功路径：版本 +1、留版本行、理由可检索、哈希变化 */
{
  const db = freshDb()
  if (!db) {
    ok(false, 'L9-05：宪法变更成功路径无法验证（schema 建库失败）')
  } else {
  const before = constRow(db)
  const r = cc(db, { ...CALL_BASE, actor: 'human', verifyToken: verifyOk })
  ok(r?.ok === true, '人工 + 正确令牌 + 非空理由 → 宪法变更必须成功')
  const after = constRow(db)
  eq(after?.version, 2, '成功一次后 constitution.version 必须恰好 +1（1→2）')
  eq(r?.version, 2, '返回值必须给出新版本号（不得让调用方猜）')
  eq(after?.text, 'v2', 'constitution.text 必须写入新文本')
  ok(isStr(after?.hash) && after?.hash !== before?.hash, 'constitution.hash 必须随文本变化（版本留痕）')
  eq(countRows(db, 'persona_versions'), 1, '成功一次必须恰好新增一行 persona_versions（名额守恒）')
  const row = db.prepare('SELECT * FROM persona_versions ORDER BY version DESC LIMIT 1').get()
  eq(Number(row?.version), 2, 'persona_versions.version 必须与 constitution.version 一致')
  eq(reasonOf(row), CALL_BASE.reason, 'persona_versions 必须能检索到本次变更理由（"并留版本与理由"）')
  ok(isStr(row?.diff) && row.diff.length > 0, 'persona_versions.diff 必须非空（版本要能回滚，仅有版本号不算"留版本"）')
  eq(row?.actor, 'human', 'persona_versions.actor 必须记录为人工')
  eq(Number(countRows(db, 'constitution')), 1, '宪法变更不得新增第二行 constitution（唯一性）')

  /* 第二次成功：版本继续 +1，且不串版本 */
  const r2 = cc(db, { ...CALL_BASE, text: 'v3', actor: 'user', verifyToken: verifyOk })
  ok(r2?.ok === true, '第二次宪法变更（actor=user 亦属人工）必须成功')
  eq(constRow(db)?.version, 3, '第二次成功后 version 必须为 3')
  eq(countRows(db, 'persona_versions'), 2, '两次成功必须恰好两行版本记录（名额守恒）')
  const rows = db.prepare('SELECT * FROM persona_versions ORDER BY version').all()
  arrEq(rows.map((x) => Number(x.version)), [2, 3], '版本行必须依次为 2、3（不得覆盖旧版本）')
  eq(reasonOf(rows[1]), CALL_BASE.reason, '第二行也必须带自己的理由')
  }
}

/* 6.3 拒绝后仍可成功（状态未被破坏） */
{
  const db = freshDb()
  if (!db) {
    ok(false, '宪法变更"被拒不污染状态"无法验证（schema 建库失败）')
  } else {
  cc(db, { ...CALL_BASE, actor: 'agent', verifyToken: verifyOk })
  cc(db, { ...CALL_BASE, actor: 'human', token: 'wrong', verifyToken: verifyNo })
  const r = cc(db, { ...CALL_BASE, actor: 'human', verifyToken: verifyOk })
  ok(r?.ok === true, '先经历两次被拒，再给正确人工+令牌 → 必须成功（被拒不污染状态）')
  eq(constRow(db)?.version, 2, '被拒两次后再成功，version 仍必须只 +1（2）')
  eq(countRows(db, 'persona_versions'), 1, '被拒两次后再成功，版本行仍必须只有 1 行')
  }
}

/* ═══════════════════════════ 7. locks.kind 枚举：文档 ↔ 实现 ↔ DDL ═══════════════════════════ */

sect('S6 locks.kind 枚举（文档外枚举必须抓出来）')
const db6 = freshDb()
const locksDdl = (() => {
  if (!db6) return ''
  try { return db6.prepare("SELECT sql FROM sqlite_master WHERE name='locks'").get()?.sql ?? '' } catch { return '' }
})()
ok(db6 !== null, `S6-DB：schema.sql 必须能建库才能谈行为锚（${SCHEMA_BUILD_ERR ?? 'ok'}）；建不起来时由 S4b 的纯文本断言兜底`)
ok(locksDdl.length > 0, 'locks 表必须存在（§4.3 标 ★ 的 MVP 表）')

const ddlEnum = (() => {
  const m = locksDdl.match(/CHECK\s*\(\s*kind\s+IN\s*\(([^)]*)\)/i)
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null
})()
ok(ddlEnum !== null, 'locks.kind 必须有 CHECK 枚举约束（注释不是约束：§6.2 五种锁必须落到 DDL）')
violations(DOC_LOCKS.filter((v) => !(ddlEnum ?? []).includes(v)), 'locks.kind 的 DDL 枚举必须包含文档五种')
setEq(ddlEnum ?? [], LOCK_KINDS, 'locks.kind 的 DDL 枚举必须与 LOCK_KINDS 一致（DDL 与代码不得两份口径）')

/* 反例清单：文档里有名字、但实现枚举里没有的锁（审核 D-10 的三种）——注释里提到不等于能用 */
const docForeignNames = ['rejection', 'taboo', 'boundary'].filter((v) => !(ddlEnum ?? []).includes(v))
const commentOnly = docForeignNames.filter((v) => locksDdl.includes(v))
violations(commentOnly, 'locks 表的 DDL 里不得出现"只在注释里"的锁类型（rejection/taboo/boundary 是锁**内容**不是锁**种类**；审核 D-10）')

/* 行为锚：文档五种必须能写；DDL 枚举外的取值必须被拒（双向）。没有库就**逐条红**，不崩。 */
if (!db6) {
  ok(false, 'L9-01-BEHAV：枚举行为锚无法验证（schema 建库失败）——此时只能靠 S4b 的文本断言')
} else {
  const tryKind = (kind) => threw(() => db6.prepare("INSERT INTO locks (id,kind,text,created_at) VALUES (?,?,?,?)").run(`k_${kind}`, kind, 'probe', NOW_ISO))
  const acceptFails = DOC_LOCKS.filter((k) => tryKind(k) !== null).map((k) => `${k}: ${tryKind(k)?.message}`)
  violations(acceptFails, '文档五种锁必须能写进 locks 表（CHECK 不得把真锁也挡掉）')
  const mustReject = [...new Set([...docForeignNames, ...(ddlEnum ? [] : ['rejection', 'taboo', 'boundary']), '__bogus__'])]
  const foreignAccepts = mustReject.filter((k) => tryKind(k) === null)
  violations(foreignAccepts, '枚举外的 locks.kind 取值必须被 DDL 拒绝（否则"文档枚举"只是注释）')
}

/* ENUM_OWN：多出来的必须登记；恰好等于文档时不得谎报为"自设"（双向） */
const implEnum = [...new Set([...(ddlEnum ?? []), ...LOCK_KINDS])]
const extras = implEnum.filter((v) => !DOC_LOCKS.includes(v))
if (extras.length === 0) {
  ok(enumEntry === null, 'locks.kind 恰好等于文档五种时**不得**登记为"自设枚举"（文档已定义全部取值）')
} else {
  ok(enumEntry !== null, `locks.kind 出现文档外取值 ${fmt(extras)} → 必须进 ENUM_OWN 登记（未登记即审核 D-10）`)
  if (enumEntry) {
    setEq(enumEntry.docDefined ?? [], DOC_LOCKS, 'ENUM_OWN.locks.kind 的 docDefined 必须恰好是文档五种')
    violations(DOC_LOCKS.filter((v) => !(enumEntry.values ?? []).includes(v)), 'ENUM_OWN.locks.kind.values 必须覆盖文档五种')
    violations(extras.filter((v) => !(enumEntry.values ?? []).includes(v)).map((v) => `${v} 未登记`),
      'ENUM_OWN.locks.kind.values 必须逐个列出所有文档外取值')
    ok(isStr(enumEntry.reason) && isStr(enumEntry.docRef), 'ENUM_OWN.locks.kind 必须带 reason 与 docRef（自设能力要说明为什么）')
  }
}
violations(unregisteredExtras, 'LOCK_KINDS 里的文档外取值必须逐个登记（文档枚举 ↔ 实现枚举，多出来的必须登记）')
if (isFn(registryNS?.enumProblems)) {
  const problems = registryNS.enumProblems(ENUM_OWN)
  violations(problems, 'ENUM_OWN 自身必须通过登记卫生检查（enumProblems 必须为空）')
}

/* ═══════════════════════════ 8. 锁 → 维度 的接线（不是表里写着就算） ═══════════════════════════ */

sect('S7 锁×维度接线（表里有 + 漂移入口真的挡）')
let persona = null
try { persona = await import(new URL('persona.js', CORE).href) } catch { persona = null }
ok(persona !== null && isFn(persona.applyDrift), 'persona.applyDrift 必须可导入（§6.6 特质漂移的唯一写入路径）')

const frozenDims = DOC_DIMS.filter((d) => DIM_LOCKS[d] === 'freeze')
const ratchetDims = DOC_DIMS.filter((d) => DIM_LOCKS[d] === 'ratchet')
const clampDims = DOC_DIMS.filter((d) => DIM_LOCKS[d] === 'clamp')
const nullDims = DOC_DIMS.filter((d) => DIM_LOCKS[d] === null || DIM_LOCKS[d] === undefined)

/* N-01 ②：§3.4 明写 P1 可锁 → 19 维每一维都必须显式给锁，且只能是这三种之一。
 * 旧写法 `freeDims = DIM_LOCKS[d] === null` 在"19 维全锁"的实现下恒为空 → 整块空转（审核 v2 N-01）。 */
violations(nullDims, 'S7-DIMS：§3.4「P1 特质 可 clamp/ratchet/freeze」→ 19 维每一维都必须给锁（clamp/ratchet/freeze 三者之一）；' +
  '若确需"不锁"，必须在 locks.js 里显式登记豁免清单并说明文档依据（当前不得靠 null 静默跳过接线检查）')
ok(frozenDims.length >= 1, '§3.4 明写 P1 可 freeze → DIM_LOCKS 至少冻结一维（否则 freeze 是空声明）')
ok(ratchetDims.length >= 1, '§3.4 明写 P1 可 ratchet → DIM_LOCKS 至少一维单向（否则 ratchet 是空声明）')
ok(clampDims.length >= 1, '§3.4 明写 P1 可 clamp → DIM_LOCKS 至少一维截断（否则 clamp 是空声明）')

/* N-01 ①：**防"整块空转"的计数**。每条真正跑过的维度都计数，最后断言至少 3 个。 */
let checkedDims = 0
const wiringDb = (() => { try { return freshDb() } catch { return null } })()
const valueOf = (db, dim) => Number(db.prepare('SELECT value FROM traits WHERE dim=?').get(dim)?.value ?? NaN)
const setup = (db, dim, value) => db.prepare('UPDATE traits SET value=?, evolution_enabled=1 WHERE dim=?').run(value, dim)
const drift = (db, dim, delta) => {
  try { return persona.applyDrift(db, { dim, delta, nowMs: NOW_MS, at: NOW_ISO }) } catch (e) { return { __threw: String(e?.message ?? e) } }
}
/* 沿该维弧线允许的方向取符号（否则"没动"可能来自弧线，不能归因于锁） */
const signOf = (dim) => (persona.growthArcFor?.(dim)?.direction === 'decreasing' ? -1 : 1)

if (persona && isFn(persona.applyDrift) && wiringDb) {
  const db = wiringDb

  /* ① freeze：纯函数允许、锁拒绝 —— 无"自由维度"可做对照，就用 planDrift 做反向对照 */
  for (const dim of frozenDims) {
    const start = 50
    setup(db, dim, start)
    const delta = signOf(dim) * 1
    const would = (() => { try { return persona.planDrift({ dim, from: start, delta, baseline: start, usedWindow: 0 }) } catch { return null } })()
    ok(Number(would?.applied ?? 0) !== 0,
      `反向对照：${dim} 在不加锁时本可漂移 Δ=${delta}（否则"没动"不能归因于锁）`)
    const r = drift(db, dim, delta)
    eq(Number(r?.applied ?? -1), 0, `冻结维 ${dim} 必须拒绝 Δ=${delta}（applied=0）`)
    /* "碰巧没动" ≠ "被锁拒绝"：必须 ok:false 且带锁理由（否则删掉漂移层的内层锁也绿） */
    eq(r?.ok, false, `冻结维 ${dim} 必须以 ok:false **拒绝**（不是回执 applied=0 的"没动"）`)
    eq(valueOf(db, dim), start, `冻结维 ${dim} 的值必须保持 ${start}（不得写出半截）`)
    const r2 = drift(db, dim, -delta)
    eq(Number(r2?.applied ?? -1), 0, `冻结维 ${dim} 反向 Δ=${-delta} 同样必须为 0（双向）`)
    eq(r2?.ok, false, `冻结维 ${dim} 反向同样必须 ok:false（双向拒绝，不是双向没动）`)
    checkedDims += 1
  }

  /* ② ratchet：单向。正向必须动、反向必须不动（否则三种锁退化成 freeze） */
  for (const dim of ratchetDims) {
    const start = 50
    setup(db, dim, start)
    const fwd = signOf(dim) * 1
    const r1 = drift(db, dim, fwd)
    ok(r1?.ok === true && Number(r1?.applied) !== 0, `ratchet 维 ${dim} 必须允许正向 Δ=${fwd}（否则等于 freeze）`)
    const after = valueOf(db, dim)
    eq(after, start + Number(r1?.applied ?? 0), `ratchet 维 ${dim} 正向必须真的写库`)
    const r2 = drift(db, dim, -fwd)
    eq(Number(r2?.applied ?? -1), 0, `ratchet 维 ${dim} 必须拒绝反向 Δ=${-fwd}（只能单向变化）`)
    eq(valueOf(db, dim), after, `ratchet 维 ${dim} 反向被拒后值不得变化`)
    checkedDims += 1
  }

  /* ③ clamp：越界必须**截断放行**（不是拒绝、也不是写出界外值）
   * 取"单次额度"作步长：起点 = 边界 - 额度 + 1，这样**不加截断**时目标必越界 1 格。
   * 方向随弧线（decreasing 的维度测下界），否则会先被 §6.6 弧线挡掉，打不中截断。 */
  for (const dim of clampDims) {
    const single = Math.max(1, Number(persona.driftBudgetFor?.(dim)?.[0] ?? 3))
    const down = signOf(dim) < 0
    const start = down ? Math.max(1, single - 1) : 100 - single + 1
    const step = down ? -single : single
    const bound = down ? 0 : 100
    setup(db, dim, start)
    const would = (() => { try { return persona.planDrift({ dim, from: start, delta: step, baseline: start, usedWindow: 0 }) } catch { return null } })()
    ok(Number.isFinite(Number(would?.target)) && (Number(would?.target) < 0 || Number(would?.target) > 100),
      `反向对照：${dim} 若不做截断，漂移目标会越界（start=${start} step=${step}；实得 target=${fmt(would?.target)}）`)
    const r = drift(db, dim, step)
    ok(r?.ok === true, `clamp 维 ${dim} 越界请求必须**放行**（clamp 的语义是截断，不是拒绝）；实得 ${fmt(r)}`)
    eq(valueOf(db, dim), bound, `clamp 维 ${dim} 必须截断到边界 ${bound}（不得写出界外值）`)
    checkedDims += 1
  }
}

/* N-01 ①：本块必须真的执行过。checkedDims=0 就说明"接线检查"是空转（这正是审核 v2 N-01） */
ok(checkedDims >= 3,
  `S7-EXEC：本块至少检查 3 个维度（实际 ${checkedDims}；freeze=${frozenDims.length} ratchet=${ratchetDims.length} clamp=${clampDims.length}）——0 表示接线检查整块空转`)
ok(checkedDims === DOC_DIMS.length,
  `S7-EXEC：19 维必须**每一维**都被检查过（实际 ${checkedDims}；文档 §6.3 共 ${DOC_DIMS.length} 维）`)

/* ═══════════════════════════ 9. 登记台账：§6.2 必须有人认领且可机读 ═══════════════════════════ */

sect('S8 台账（§6.2 归属 + 待批登记）')
let pending = null
let pendingErr = null
try { pending = await import(new URL('pending.js', CORE).href) } catch (e) { pendingErr = e }
ok(pending !== null, `pending.js 必须可导入（§6.2 的归属与待批登记都在这里；${pendingErr ? String(pendingErr.message).split('\n')[0] : 'ok'}）`)

const ownRow = (pending?.SECTION_OWNERSHIP ?? []).find((r) => String(r?.section).replace(/\s/g, '') === '§6.2') ?? null
ok(ownRow !== null, 'SECTION_OWNERSHIP 必须有 §6.2 一行（审核原文：该节"连归属行都没有"）')
ok(Number.isInteger(ownRow?.batch) && ownRow.batch >= 1, '§6.2 归属行必须带整数 batch')
ok(String(ownRow?.topic ?? '').includes('锁'), '§6.2 归属行的 topic 必须点明"锁"（不得用含糊描述挤进别的批次）')

const pending62 = (pending?.PENDING_IMPLEMENTATIONS ?? []).filter((p) => String(p?.docRef ?? '').startsWith('§6.2'))
if (hasLocks) {
  eq(pending62.map((p) => p.id), [], '§6.2 已落地 locks.js → 待批表里不得再留 §6.2 条目（否则"没做"看起来像"做完了"）')
} else {
  ok(pending62.length >= 1, '§6.2 未实现 → 待批表必须有 §6.2 条目（否则等同于"做漏了"）')
  for (const p of pending62) {
    ok(isStr(p.id), '§6.2 待批条目必须有稳定 id（集合比较用，不靠关键词）')
    ok(isStr(p.docAnchor) && doc.includes(p.docAnchor), `§6.2 待批条目 ${p.id} 的 docAnchor 必须命中文档原文（文档改了就要同步台账）`)
    eq(Number(p.batch), Number(ownRow?.batch), `§6.2 待批条目 ${p.id} 的 batch 必须与归属行一致（两份台账不得打架）`)
  }
}

/* ═══════════════════════════ 9. 同类接线抽查（跨批次授权） ═══════════════════════════ */
/**
 * 审核 v2 的 N-02 是"把 import 当调用"的通用病：`route-diag.js` 里 `metricsDecl` 也一样——
 * 只写了个对象字面量，没 import `METRIC_TARGETS` / `P95_METHOD`，`handleDiagBoot()` 一调就
 * ReferenceError。这里按同一口径补一条**调用点**断言（父任务明确授权跨批次抽查）：
 * 不是看谁 import 了 metrics.js，而是真的调诊断端点、断言它给出与本模块同源的声明。
 */
sect('S9 接线抽查（诊断端点的指标声明必须真的可调用）')
let routeDiag = null
try { routeDiag = await import(new URL('route-diag.js', CORE).href) } catch { routeDiag = null }
ok(routeDiag !== null && isFn(routeDiag.handleDiagBoot), 'route-diag.handleDiagBoot 必须可调用（§12.6 #14 诊断端点）')

let bootOut = null
let bootErr = null
try { bootOut = routeDiag?.handleDiagBoot?.({}) } catch (e) { bootErr = e }
ok(bootErr === null,
  `诊断端点必须能真的跑通（不是只 import 了 metrics.js）：${bootErr ? `${bootErr.constructor?.name}: ${bootErr.message}` : 'ok'}`)

const metricsMod = await import(new URL('metrics.js', CORE).href).catch(() => null)
ok(metricsMod !== null && isFn(routeDiag?.handleDiagBoot), 'metrics.js 必须可导入（指标声明与端点必须同源）')
eq(bootOut?.metricsDecl?.p95Method, metricsMod?.P95_METHOD?.id,
  'metricsDecl.p95Method 必须取自 metrics.P95_METHOD.id（同一来源，不得另写死字符串）')
eq(bootOut?.metricsDecl?.metrics, Object.keys(metricsMod?.METRIC_TARGETS ?? {}).length,
  'metricsDecl.metrics 必须等于 metrics.METRIC_TARGETS 的项数（同一来源，不得写死数字）')

/* ═══════════════════════════ 10. self.commit：锁 + 版本（正常路径，不靠崩溃） ═══════════════════════════ */
/**
 * 审核 v2 的 S52-01/02 是**崩溃红**：判据打完全绿之后才抛异常，没有一条断言在看
 * `self.commit` 的锁与版本。这里补三条**正常路径**断言（走 createApi → self.commit）：
 *   ① freeze 维必须拒，且**拒绝不得留痕**（值 / trait_history / persona_versions 都不许动）
 *   ② clamp 维必须放行并截断（落库值 = 100，不是 300）
 *   ③ 版本递增 1 → 2（写死 1 应红）
 */
sect('S10 self.commit（§6.2 锁 + 版本 + 真票：正常路径；本条测锁/版本，不测证据闸）')
let apiMod = null
try { apiMod = await import(new URL('api.js', CORE).href) } catch { apiMod = null }
ok(apiMod !== null && isFn(apiMod.createApi), 'S10-API：api.js 必须提供 createApi（self.commit 的唯一入口）')

/* 夹具口径（第八轮 A 组 E111 之后的迁移；**逐条判断过**）：
 * S10/S11 的题材是 §6.2 的**锁 / 版本号 / 审批票**，都不是 §6.6 的"自我改进攒证据"。
 * 证据闸默认开（`self.commit` 不传 outerLoop 就走外环）以后，这些夹具若不声明，
 * 失败会先被证据闸截走 —— 于是 `S-COMMIT-CLAMP：必须放行` 这类断言会红在**证据**上，
 * 而不是红在它要测的锁语义上（归因错；实测见交付说明）。
 * 所以这里显式声明 `outerLoop: false`：
 *   · 它是**显式声明**，不是默认值 —— 不传 / null / 0 / '' / 'false' 一律仍走外环证据闸（S12 的 EV-7 反向锁死）；
 *   · 外环（真正要攒证据的自我改进提交）的判据在 S12（EV-1…EV-10），那里**必须**带真证据，不许用这个开关绕过。
 * 选择"隔离"而不是"给证据"的理由：S10/S11 的每条断言都在问"锁 / 版本 / 票 有没有按 §6.2 生效"，
 * 若同时要求证据，证据闸一旦变严，这些断言就会为与主题无关的原因变红（假红掩盖真缺陷）。
 * 反之，"正常提交必须成功"的那类断言（batch6-api 的 I-self.commit、core-contract 的 §6.6 正向）
 * 一律给 `evidenceCount: 3, spanDays: 8`，不走这个开关。 */
const commitMeta = (k, extra = {}) => ({ idempotency_key: k, actor: 'user', timestamp: NOW_ISO, outerLoop: false, ...extra })
const commitOn = (db, candidateId, meta) => {
  const api = apiMod?.createApi?.({ db })
  if (!api) return { __noimpl: true }
  try { return { ok: true, value: api['self.commit'](candidateId, meta) } } catch (e) {
    return { ok: false, code: e?.code ?? null, message: String(e?.message ?? e) }
  }
}
const dbCommit = () => {
  const db = freshDb()
  if (db) db.prepare('UPDATE traits SET evolution_enabled = 1').run()   // 排除"该维本就不可演化"造成的假拒
  return db
}
const traitValue = (db, dim) => (db ? Number(db.prepare('SELECT value FROM traits WHERE dim=?').get(dim)?.value) : NaN)
/* Q1：self.commit 必须真票。票据的 action_hash 由实现按
 * `self.commit:<candidateId>:<dim|->:<requested|current|->` 绑定（见 api.js），夹具照这个格式发票。 */
const INTENT_HASH = (cid, dim, requested) => `self.commit:${cid}:${dim || '-'}:${requested ?? '-'}`
const issueTicket = (db, id, actionHash, { status = 'approved', expires = '2027-01-01T00:00:00.000Z' } = {}) => {
  try {
    db.prepare(`INSERT INTO approval_requests (id, tool, status, memory_ids, action_hash, expires_at, created_at)
                VALUES (?,?,?,?,?,?,?)`).run(id, 'self.commit', status, '[]', actionHash, expires, NOW_ISO)
    return true
  } catch { return false }
}

/* ① freeze 维：必须拒，且零副作用（带**真票**，确保拒绝来自锁而不是审批闸）。
 * 本条测**锁**，不测证据闸：`outerLoop:false` 来自 `commitMeta` 的显式声明 ——
 * 不然"拒绝"会由证据闸给出，`拒绝必须来自锁` 这条断言就变成空转。 */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-COMMIT-LOCK：无法验证（schema 建库失败）') } else {
    const before = traitValue(db, 'boundary_sense')
    ok(issueTicket(db, 't-lock', INTENT_HASH('c1', 'boundary_sense', 50)),
      'S-COMMIT-LOCK：夹具必须能开出真票（approval_requests 可写）')
    const r = commitOn(db, 'c1', commitMeta('k1', { dim: 'boundary_sense', current: 40, requested: 50, approvalTicket: 't-lock' }))
    eq(r?.ok === false ? r.code : `未拒绝（${fmt(r?.value?.data)}）`, 'POLICY_DENIED',
      'S-COMMIT-LOCK：freeze 维（boundary_sense）的 self.commit 必须以 POLICY_DENIED 拒绝')
    ok(!/审批/.test(String(r?.message ?? '')), 'S-COMMIT-LOCK：拒绝必须来自**锁**，不是审批闸（附了真票还被审批拒 = 夹具/接线错）')
    eq(traitValue(db, 'boundary_sense'), before, 'S-COMMIT-LOCK：被拒的提交不得改动 traits（拒绝里夹带写入）')
    eq(countRows(db, 'trait_history'), 0, 'S-COMMIT-LOCK：被拒的提交不得写 trait_history')
    eq(countRows(db, 'persona_versions'), 0, 'S-COMMIT-LOCK：被拒的提交不得落版本行')
  }
}

/* ② clamp 维：放行 + 截断到上界（同样用真票）。
 * 夹具必须让 clamp 成为**唯一**约束：起点贴近上界，使「clamp 后的位移」≤ §6.6 单次预算。
 * 注意 applyDrift 是从**库里的行值**起算的，所以夹具改的是 traits.value，不是 meta.current。
 * 本条测 **clamp 必须放行**，不测证据闸（`outerLoop:false`，见 commitMeta 注释）。 */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-COMMIT-CLAMP：无法验证（schema 建库失败）') } else {
    const dim = 'warmth'
    const single = Math.max(1, Number(persona?.driftBudgetFor?.(dim)?.[0] ?? 3))
    const start = 100 - single + 1
    db.prepare('UPDATE traits SET value=?, evolution_enabled=1 WHERE dim=?').run(start, dim)
    ok(issueTicket(db, 't-clamp', INTENT_HASH('c2', dim, 300)), 'S-COMMIT-CLAMP：夹具必须能开出真票')
    const r = commitOn(db, 'c2', commitMeta('k2', { dim, current: start, requested: 300, approvalTicket: 't-clamp' }))
    ok(r?.ok === true, `S-COMMIT-CLAMP：clamp 维（${dim}，库内 ${start}）越界请求必须**放行**（截断而不是拒绝）；实得 ${fmt(r)}`)
    eq(r?.value?.data?.diff?.[0]?.value, 100,
      'S-COMMIT-CLAMP：落库的变更值必须被截断到 100（把 300 原样写进去 = clamp 失效）')
    eq(traitValue(db, dim), 100, 'S-COMMIT-CLAMP：traits 里的值也必须被截断到 100（不是只改回执）')
    ok(Number(r?.value?.data?.version) >= 1, 'S-COMMIT-CLAMP：成功提交必须带版本号')
  }
}

/* ②b 锁**放行**时的 no-op 不得被报成"锁拒绝"。
 * 值已在上界时 clamp 是放行（拒绝的是越界值，不是这次提交）；这时若抛 POLICY_DENIED('锁拒绝'),
 * 就是把"没有位移"错误归因成"被锁拒"，调用方无法区分。 */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-COMMIT-CLAMP-NOOP：无法验证（schema 建库失败）') } else {
    db.prepare("UPDATE traits SET value=100, evolution_enabled=1 WHERE dim='warmth'").run()
    ok(issueTicket(db, 't-noop', INTENT_HASH('c2b', 'warmth', 300)), 'S-COMMIT-CLAMP-NOOP：夹具必须能开出真票')
    const r = commitOn(db, 'c2b', commitMeta('k2b', { dim: 'warmth', current: 100, requested: 300, approvalTicket: 't-noop' }))
    ok(r?.ok === true || r?.code !== 'POLICY_DENIED',
      'S-COMMIT-CLAMP-NOOP：值已在上界时 clamp 是**放行**（本闸没有拒绝），' +
      `不得以"锁拒绝"名义抛 POLICY_DENIED；实得 ${fmt({ ok: r?.ok, code: r?.code, message: r?.message })}`)
  }
}

/* ③ 版本递增（写死 1 应红）：每次提交各用一张真票。
 * 本条测**版本号**，不测证据闸（`outerLoop:false`，见 commitMeta 注释）。 */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-COMMIT-V1/V2：无法验证（schema 建库失败）') } else {
    ok(issueTicket(db, 't-v1', INTENT_HASH('c3', null, undefined)) && issueTicket(db, 't-v2', INTENT_HASH('c4', null, undefined)),
      'S-COMMIT-V1/V2：夹具必须能开出两张真票（票是单次使用，不能复用）')
    const a = commitOn(db, 'c3', commitMeta('k3', { approvalTicket: 't-v1' }))
    eq(a?.value?.data?.version, 1, 'S-COMMIT-V1：第一次提交版本必须是 1')
    const b = commitOn(db, 'c4', commitMeta('k4', { approvalTicket: 't-v2' }))
    eq(b?.value?.data?.version, 2, 'S-COMMIT-V2：第二次提交版本必须递增到 2（`const version = 1` 应红）')
    eq(countRows(db, 'persona_versions'), 2, 'S-COMMIT-V2：两次成功提交必须恰好两行版本（名额守恒）')
  }
}

/* ═══════════════════════════ 11. 审批票负向（Q1 人类点名） ═══════════════════════════ */
/**
 * 人类原话：「增加无票、假票、过期票、已消费票、错误 action_hash、并发重复消费等负向测试。」
 * 每条都同时断言**零副作用**（不落版本行 / traits 不动）——被拒的提交不得留痕。
 */
sect('S11 审批票负向（没有票不得授权；本条测票，不测证据闸）')
const versionCount = (db) => (db ? countRows(db, 'persona_versions') : -1)
const approvalCase = (label, mkDb, opts) => {
  const db = mkDb()
  if (!db) { ok(false, `S-APPROVAL-BAD：${label}（schema 建库失败）`); return null }
  const before = versionCount(db)
  const r = commitOn(db, 'cx', commitMeta('kx', opts(db)))
  eq(r?.ok === false ? r.code : `放行了（${fmt(r?.value?.data)}）`, 'POLICY_DENIED',
    `S-APPROVAL-BAD：${label} 必须被拒（POLICY_DENIED）——没有有效票据不得授权`)
  eq(versionCount(db), before, `S-APPROVAL-BAD：${label} 被拒后不得落版本行（零副作用）`)
  return { db, r }
}

/* ① 无票 */
approvalCase('无票（什么都没给）', dbCommit, () => ({}))
/* ② 假票：布尔 / 未知 id / 空对象 / 调用方自造 approved:true */
approvalCase('假票：approvalTicket=true（布尔不是票）', dbCommit, () => ({ approvalTicket: true }))
approvalCase('假票：approvalTicket="no-such-ticket"', dbCommit, () => ({ approvalTicket: 'no-such-ticket' }))
approvalCase('假票：approvalTicket={}（无 id）', dbCommit, () => ({ approvalTicket: {} }))
approvalCase('假票：自报 approved:true（Q1 明令不得放行）', dbCommit, () => ({ approved: true }))
/* ③ 过期票 */
approvalCase('过期票', dbCommit, (db) => {
  issueTicket(db, 't-exp', INTENT_HASH('cx', null, undefined), { expires: '2025-01-01T00:00:00.000Z' })
  return { approvalTicket: 't-exp' }
})
/* ④ 未批准的票（pending/denied 不是票） */
approvalCase('未批准的票（pending）', dbCommit, (db) => {
  issueTicket(db, 't-pend', INTENT_HASH('cx', null, undefined), { status: 'pending' })
  return { approvalTicket: 't-pend' }
})
/* ⑤ action_hash 不符（票是给另一次提交的） */
approvalCase('action_hash 不符（票绑的是别的提交）', dbCommit, (db) => {
  issueTicket(db, 't-ah', 'self.commit:SOMEONE_ELSE:-:-')
  return { approvalTicket: 't-ah' }
})

/* ⑥ 已消费票 + 并发重复消费（单线程下等价：同一张票第二次必须 already_used，且不落第二行版本） */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-APPROVAL-REUSE：无法验证（schema 建库失败）') } else {
    ok(issueTicket(db, 't-reuse', INTENT_HASH('c9', null, undefined)), 'S-APPROVAL-REUSE：夹具必须能开出真票')
    const first = commitOn(db, 'c9', commitMeta('k9a', { approvalTicket: 't-reuse' }))
    ok(first?.ok === true, `S-APPROVAL-REUSE：第一次用票必须成功；实得 ${fmt(first)}`)
    const afterFirst = versionCount(db)
    const second = commitOn(db, 'c9', commitMeta('k9b', { approvalTicket: 't-reuse' }))
    eq(second?.ok === false ? second.code : '放行了', 'POLICY_DENIED',
      'S-APPROVAL-REUSE：同一张票第二次必须被拒（单次使用，不得复用）')
    eq(versionCount(db), afterFirst, 'S-APPROVAL-REUSE：第二次被拒后不得再落版本行（名额守恒）')
    eq(String(db.prepare('SELECT status FROM approval_requests WHERE id=?').get('t-reuse')?.status), 'used',
      'S-APPROVAL-REUSE：票必须被原子消费成 used（不是只读校验）')
    eq(versionCount(db), 1, 'S-APPROVAL-REUSE：一张票只能换来一次提交（恰好一行版本）')
  }
}

/* ⑦ 逃生舱：调用方注入自己的 gates / 自报 policy 都不得绕过审批闸。
 * 闸的实现是**授权的一部分**，由调用方替换等于自我批准（Q1：不得由模型自行判断）。 */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-APPROVAL-ESCAPE：无法验证（schema 建库失败）') } else {
    const permissive = {
      syntax: () => ({ ok: true }), consistency: () => ({ ok: true }),
      budget: () => ({ ok: true }), approval: () => ({ ok: true }),
    }
    const r = commitOn(db, 'c10', commitMeta('k10', { gates: permissive }))
    eq(r?.ok === false ? r.code : '放行了', 'POLICY_DENIED',
      'S-APPROVAL-ESCAPE：调用方注入 gates（四闸全放行）不得绕过审批——闸的实现本身就是授权')
    eq(versionCount(db), 0, 'S-APPROVAL-ESCAPE：注入 gates 的提交不得落版本行')
  }
}

/* ⑧ 「谁来决定要不要审批」：只认**构造期的本地策略**（`createApi({ approvalPolicy })`），
 * 请求载荷里自报一律无效——这正是人类 Q1「不得由模型自行判断是否需要审批」的可执行形式。
 * （§5.6 的 S-APPROVAL-01 只断"闸认这个入参"；谁能填这个入参，由 API 边界决定。） */
{
  const db = dbCommit()
  if (!db) { ok(false, 'S-APPROVAL-POLICY：无法验证（schema 建库失败）') } else {
    const r1 = commitOn(db, 'c11', commitMeta('k11', { approvalPolicy: 'not_required' }))
    eq(r1?.ok === false ? r1.code : '放行了', 'POLICY_DENIED',
      'S-APPROVAL-POLICY-REQ：请求载荷自报 approvalPolicy=not_required 必须被忽略 → APPROVAL_REQUIRED 路径拒绝')
    eq(versionCount(db), 0, 'S-APPROVAL-POLICY-REQ：自报策略不得换来一次提交（零副作用）')

    const r2 = commitOn(db, 'c12', commitMeta('k12', { gateInputs: { approvalPolicy: 'not_required' } }))
    eq(r2?.ok === false ? r2.code : '放行了', 'POLICY_DENIED',
      'S-APPROVAL-POLICY-REQ：塞进 gateInputs 的自报策略同样无效（换入口也不行）')
    eq(versionCount(db), 0, 'S-APPROVAL-POLICY-REQ：gateInputs 自报策略也不得落版本行')

    const api = apiMod?.createApi?.({ db, approvalPolicy: 'not_required' })
    let r3
    try { r3 = { ok: true, value: api['self.commit']('c13', commitMeta('k13')) } } catch (e) { r3 = { ok: false, code: e?.code ?? null, message: String(e?.message ?? e) } }
    ok(r3?.ok === true, `S-APPROVAL-POLICY-CFG：构造期 approvalPolicy=not_required（本地策略层）必须放行且无需票据；实得 ${fmt(r3)}`)
    eq(versionCount(db), 1, 'S-APPROVAL-POLICY-CFG：策略放行的提交必须落**恰好一行**版本')
  }
}

/* ═══════════════════════════ 12. 证据闸（§6.6 外环五道闸的第一道） ═══════════════════════════ */
/**
 * 文档原文（§6.6）：
 *   「内环只产候选；外环五道闸：证据（≥3 条跨 ≥7 天）→ 一致性 → 预算 → 审批 → 提交（版本 + diff + 可回滚）。」
 *
 * 第八轮 A 组 E111 留了两个坑，本节各用断言钉住（**独立复现**，不引用实现注释当证据）：
 *   ① 补了闸对象、但 `runGates` 内部按固定 `GATE_ORDER` 迭代 → 传进去的证据闸**从来没被执行**
 *      （探针 `self.commit({ outerLoop: true })` 仍成功）。→ EV-9：trace + **调用计数**证明它真的执行了、且排第一。
 *   ② 两个顺序不能混：`GATE_ORDER` 是 §6.2 的四道；`OUTER_LOOP_GATE_ORDER` 才含证据。
 *      → EV-10 双向锁（含"同一份 gates 按错的顺序跑时，证据闸不得执行"）。
 *
 * 口径：`self.commit` **默认走外环**（不传 outerLoop 就要证据）；唯一合法跳过是字面 `outerLoop:false`（EV-7）。
 * 阈值 3 / 7 **从文档解析**（EV-0），不在判据里写死。
 */
sect('S12 证据闸（§6.6：≥3 条跨 ≥7 天；闸在前、写在后）')

/* 12.0 文档锚：闸对象必须存在；阈值与闸序必须来自文档 */
const EVIDENCE_GATE = hasLocks && L?.EVIDENCE_GATE ? L.EVIDENCE_GATE : null
const OUTER_LOOP_GATE_ORDER = hasLocks && Array.isArray(L?.OUTER_LOOP_GATE_ORDER) ? [...L.OUTER_LOOP_GATE_ORDER] : []
const runOuterGates = isFn(L?.runOuterGates) ? L.runOuterGates : null

ok(EVIDENCE_GATE !== null && isFn(EVIDENCE_GATE?.run), 'EV-0：locks.js 必须导出可执行的 EVIDENCE_GATE.run（证据闸是一等闸对象，能单独测）')
ok(runOuterGates !== null, 'EV-0：locks.js 必须导出 runOuterGates（外环五道闸的唯一入口）')
eq(EVIDENCE_GATE?.name, 'evidence', 'EV-0：证据闸的 name 必须是 evidence（顺序表按名字接线，不是按位置）')
ok(isStr(EVIDENCE_GATE?.docRef) && String(EVIDENCE_GATE.docRef).includes('§6.6'),
  'EV-0：证据闸必须带 §6.6 的 docRef（否则"证据 ≥3 条跨 ≥7 天"是自设能力，不是文档要求）')

const i66 = doc.indexOf('\n### 6.6 ')
/* §6.6 是 §6 的最后一小节（下一节是 `## 7.`），所以结束锚要同时认 §6.7 与 `## 7.`：
 * 只认 §6.7 会让 BLOCK66 变空 → 阈值解析成 null → 下游每一格都跟着红（假红掩盖真结论）。 */
const i66End = (() => {
  if (i66 < 0) return -1
  const cands = ['\n### 6.7 ', '\n## 7. '].map((m) => doc.indexOf(m, i66 + 1)).filter((i) => i > i66)
  return cands.length ? Math.min(...cands) : -1
})()
const has66 = i66 >= 0 && i66End > i66
ok(has66, 'EV-0：文档必须含 §6.6 小节（解析锚点：到 §6.7 或 `## 7.` 为止）')
const BLOCK66 = has66 ? doc.slice(i66, i66End) : ''
const EV_SENTENCE = BLOCK66.match(/外环五道闸：证据（≥\s*(\d+)\s*条跨\s*≥\s*(\d+)\s*天）\s*→\s*一致性\s*→\s*预算\s*→\s*审批\s*→\s*提交/)
ok(EV_SENTENCE !== null, 'EV-0：§6.6 必须逐字含「外环五道闸：证据（≥3 条跨 ≥7 天）→ 一致性 → 预算 → 审批 → 提交」')
const EV_MIN_COUNT = EV_SENTENCE ? Number(EV_SENTENCE[1]) : NaN
const EV_MIN_SPAN = EV_SENTENCE ? Number(EV_SENTENCE[2]) : NaN
eq([EV_MIN_COUNT, EV_MIN_SPAN], [3, 7], 'EV-0：文档解析出的阈值必须是 3 条 / 7 天（下面每格都按它算，不按写死的数字）')

{
  const p = EVIDENCE_GATE?.probes
  ok(!!p && !!p.pass && !!p.fail, 'EV-0：证据闸必须自带 {pass,fail} 探针（声明必须有行为锚）')
  if (p?.pass && p?.fail) {
    eq(EVIDENCE_GATE.run(p.pass)?.ok, true, 'EV-0：声明的 pass 探针必须真的过（探针与实际行为不一致）')
    eq(EVIDENCE_GATE.run(p.fail)?.ok, false, 'EV-0：声明的 fail 探针必须真的不过')
  }
}

/* 两条夹具（判据侧只读实现，不改实现）：
 * · `evGate(input)`：直接跑证据闸 —— 验"阈值/边界/理由码"这一层；
 * · `evCommit(ev)`：走 `createApi → self.commit` 的**真实入口**，审批用**构造期**
 *   `approvalPolicy=not_required` 固定掉（本地策略层），于是成功/失败只能归因于证据闸。
 *   注意这里**不用** `commitMeta`（它带 `outerLoop:false`）：EV 要的就是默认外环。 */
const evGate = (input) => {
  if (!EVIDENCE_GATE) return { __noimpl: true }
  try { return EVIDENCE_GATE.run(input) ?? { __noresult: true } } catch (e) { return { __threw: String(e?.message ?? e) } }
}
let evSeq = 0
const evCommit = (ev = {}) => {
  const db = freshDb()
  if (!db) return { db: null, ok: false, code: null, message: 'schema 建库失败' }
  const api = apiMod?.createApi?.({ db, approvalPolicy: 'not_required' })
  if (!api || !isFn(api['self.commit'])) return { db, __noimpl: true }
  evSeq += 1
  const meta = { idempotency_key: `ev_${evSeq}`, actor: 'user', timestamp: NOW_ISO, ...ev }
  try { return { db, ok: true, value: api['self.commit']('cand_ev', meta) } } catch (e) {
    return { db, ok: false, code: e?.code ?? null, message: String(e?.message ?? e) }
  }
}
const evAt = (r) => (r?.ok ? `OK version=${fmt(r?.value?.data?.version)}` : `DENIED ${fmt(r?.code)} :: ${fmt(r?.message)}`)

/* ── 12.1 真值表（逐格；闸层 + 端到端各一遍）─────────────────────────────
 *  #  evidenceCount / spanDays        期望
 *  EV-1 0 / 未传                      POLICY_DENIED + EVIDENCE_INSUFFICIENT
 *  EV-2 2 / 30                        同上（条数不够）
 *  EV-3 3 / 6.9                       POLICY_DENIED + EVIDENCE_SPAN_TOO_SHORT（跨度不够）
 *  EV-4 3 / 7                         通过（边界含等号）
 *  EV-5 3 / 8                         通过
 *  EV-6 5 / 30                        通过
 *  EV-7 outerLoop:false               通过（显式跳过；默认关闭的唯一合法路径）
 *  EV-8 证据不足                      失败时数据库不得被写（闸在前、写在后的证据） */
const EV_ROWS = [
  { id: 'EV-1a', label: '未传 evidenceCount/spanDays', input: {}, reason: 'EVIDENCE_INSUFFICIENT' },
  { id: 'EV-1b', label: 'evidenceCount=0 / spanDays=30', input: { evidenceCount: 0, spanDays: 30 }, reason: 'EVIDENCE_INSUFFICIENT' },
  { id: 'EV-2', label: '2 条 / 30 天（条数不够）', input: { evidenceCount: 2, spanDays: 30 }, reason: 'EVIDENCE_INSUFFICIENT' },
  { id: 'EV-3', label: '3 条 / 6.9 天（跨度不够）', input: { evidenceCount: 3, spanDays: 6.9 }, reason: 'EVIDENCE_SPAN_TOO_SHORT' },
  { id: 'EV-4', label: '3 条 / 7 天（边界含等号）', input: { evidenceCount: 3, spanDays: 7 }, reason: null },
  { id: 'EV-5', label: '3 条 / 8 天', input: { evidenceCount: 3, spanDays: 8 }, reason: null },
  { id: 'EV-6', label: '5 条 / 30 天', input: { evidenceCount: 5, spanDays: 30 }, reason: null },
]
for (const row of EV_ROWS) {
  const pass = row.reason === null
  /* ① 闸层（阈值 / 边界 / 理由码） */
  const g = evGate(row.input)
  eq(g?.ok, pass, `${row.id} 闸层：${row.label} → 期望 ${pass ? '放行' : '拒绝'}（实得 ${fmt(g)}）`)
  if (!pass) {
    eq(String(g?.reason ?? ''), row.reason, `${row.id} 闸层：理由码必须是 ${row.reason}（只断"被拒"会被泛化失败糊弄）`)
    ok(!('__threw' in g), `${row.id} 闸层：证据闸不得抛异常（抛异常只能证明坏了，不能证明这条规则被执行到）`)
  }
  /* ② 端到端（self.commit 的真实入口） */
  const r = evCommit(row.input)
  if (r?.__noimpl) { ok(false, `${row.id} 端到端：createApi 未导出，无法验证`); continue }
  if (pass) {
    ok(r.ok === true, `${row.id} 端到端：${row.label} 必须提交成功（证据够却被拦 = 闸误伤正常路径）；实得 ${evAt(r)}`)
    if (r.ok) eq(typeof r?.value?.data?.version, 'number', `${row.id} 端到端：成功提交必须带版本号`)
  } else {
    eq(r.ok === false ? r.code : '放行了', 'POLICY_DENIED', `${row.id} 端到端：${row.label} 必须 POLICY_DENIED；实得 ${evAt(r)}`)
    ok(String(r.message ?? '').includes(row.reason),
      `${row.id} 端到端：拒绝理由必须含 ${row.reason}（失败闸必须是证据，不许被别的闸抢走）；实得「${fmt(r.message)}」`)
  }
}

/* ── 12.2 EV-7：`outerLoop:false` 是**唯一**的合法跳过路径，且只认字面 false ── */
{
  const r = evCommit({ outerLoop: false })
  ok(r.ok === true, `EV-7：显式 outerLoop:false → 提交必须成功（这是默认关闭的唯一合法路径）；实得 ${evAt(r)}`)
  if (r.ok) eq(typeof r?.value?.data?.version, 'number', 'EV-7：跳过后仍必须是一次**正常提交**（带版本号，不是静默 no-op）')
  for (const v of [true, null, 0, '', 'false', 1]) {
    const x = evCommit({ outerLoop: v })
    eq(x.ok === false ? x.code : '放行了', 'POLICY_DENIED',
      `EV-7 反向：outerLoop=${fmt(v)} **不得**跳过证据闸（只有字面 false 才算显式声明，假值一律仍走外环）`)
    ok(String(x.message ?? '').includes('EVIDENCE_INSUFFICIENT'),
      `EV-7 反向：outerLoop=${fmt(v)} 的拒绝必须来自证据闸；实得「${fmt(x.message)}」`)
  }
  const d = evCommit({})
  eq(d.ok === false ? d.code : '放行了', 'POLICY_DENIED',
    'EV-7 反向：**默认**（不传 outerLoop）必须走外环证据闸 —— "忘了传证据"不得蒙过 §6.6')
}

/* ── 12.3 EV-8：闸在前、写在后 —— 证据不足被拒时数据库一个字都不能写 ── */
{
  const db = freshDb()
  if (!db) { ok(false, 'EV-8：无法验证（schema 建库失败）') } else {
    const api = apiMod?.createApi?.({ db, approvalPolicy: 'not_required' })
    if (!api || !isFn(api['self.commit'])) { ok(false, 'EV-8：createApi 未导出，无法验证') } else {
      const snap = () => ({
        rows: countRows(db, 'persona_versions'),
        maxVersion: Number(db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM persona_versions').get()?.v ?? 0),
        audits: countRows(db, 'audit_logs'),
        outbox: countRows(db, 'outbox'),
      })
      const before = snap()
      let denied = null
      try {
        api['self.commit']('cand_ev8', { idempotency_key: 'ev8_bad', actor: 'user', timestamp: NOW_ISO, evidenceCount: 2, spanDays: 30 })
      } catch (e) { denied = e }
      ok(denied !== null, 'EV-8 前提：证据不足的提交必须被拒（否则"零副作用"无从谈起）')
      eq(String(denied?.message ?? '').includes('EVIDENCE_INSUFFICIENT'), true,
        'EV-8 前提：拒绝必须来自证据闸（不是审批 / 别的闸）')
      eq(snap(), before,
        'EV-8：证据不足被拒后，版本行 / 版本号 / audit_logs / outbox 必须**完全不变**（闸在前、写在后；被拒的提交不得留痕）')
      const good = (() => {
        try { return { ok: true, value: api['self.commit']('cand_ev8', { idempotency_key: 'ev8_ok', actor: 'user', timestamp: NOW_ISO, evidenceCount: 3, spanDays: 8 }) } } catch (e) { return { ok: false, message: String(e?.message ?? e) } }
      })()
      ok(good.ok === true, `EV-8 对照：同一库、同一入口，证据够了必须成功（否则"不变"可能只是入口坏了）；实得 ${evAt(good)}`)
      eq(Number(good?.value?.data?.version), 1, 'EV-8：被拒的那次不得占掉版本号（下一次成功仍是 1，不是 2）')
      eq(countRows(db, 'persona_versions'), 1, 'EV-8：被拒一次 + 成功一次 → persona_versions 恰好一行（名额守恒）')
    }
  }
}

/* ── 12.4 EV-9：顺序 —— 外环第一个必须是 evidence（不是最后、也不许跳过）── */
{
  ok(runOuterGates !== null, 'EV-9：runOuterGates 必须可调用（外环管线的唯一入口）')
  eq(OUTER_LOOP_GATE_ORDER[0], 'evidence', 'EV-9 前提：OUTER_LOOP_GATE_ORDER 的第一位必须是 evidence')
  const EV_PASS = { evidenceCount: EV_MIN_COUNT, spanDays: EV_MIN_SPAN, approvalOk: true }
  /* ① 全通过：trace 必须逐字等于外环顺序；四道 §6.2 闸各跑一次 */
  const callsPass = []
  const spyPass = DEFAULT_GATES.map((g) => ({ name: g.name, run: (i) => { callsPass.push(g.name); return g.run(i) } }))
  const rPass = (() => { try { return runOuterGates(EV_PASS, { gates: spyPass }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  ok(rPass?.ok === true, `EV-9：证据够 + 四闸放行时必须整体通过；实得 ${fmt(rPass)}`)
  arrEq(rPass?.trace, OUTER_LOOP_GATE_ORDER, 'EV-9：trace 必须逐字等于 OUTER_LOOP_GATE_ORDER（证据在最前；把证据闸排到最后会红）')
  eq(rPass?.trace?.[0], 'evidence', 'EV-9：第一个被执行的闸必须是 evidence')
  eq(callsPass.length, 4, 'EV-9：注入的是四道 §6.2 闸 → 每道各跑一次（证据闸由 runOuterGates 自己插入，不靠调用方）')

  /* ② 证据不足：后续四闸**零调用**（短路在证据闸） */
  const callsFail = []
  const spyFail = DEFAULT_GATES.map((g) => ({ name: g.name, run: (i) => { callsFail.push(g.name); return g.run(i) } }))
  const rFail = (() => { try { return runOuterGates({ evidenceCount: EV_MIN_COUNT - 1, spanDays: 30 }, { gates: spyFail }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  eq(rFail?.failedAt, 'evidence', 'EV-9：证据不足时 failedAt 必须是 evidence')
  arrEq(rFail?.trace, ['evidence'], 'EV-9：证据不足时 trace 只能有 evidence 一项（后面的闸不得出现在 trace 里）')
  eq(callsFail.length, 0, 'EV-9：证据不足时 §6.2 的四道闸必须**零调用**（用调用计数断，不看返回值）')

  /* ③ 逐个后续闸失败：trace 仍是"evidence 起头的正确前缀" */
  for (const name of DOC_GATES) {
    const spy = DEFAULT_GATES.map((g) => ({ name: g.name, run: () => (g.name === name ? { ok: false, reason: `fail@${name}` } : { ok: true }) }))
    const r = (() => { try { return runOuterGates(EV_PASS, { gates: spy }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
    arrEq(r?.trace, ['evidence', ...DOC_GATES.slice(0, DOC_GATES.indexOf(name) + 1)],
      `EV-9：${name} 失败时 trace 必须是「evidence + 到 ${name} 为止」，证据闸不许沉到最后`)
  }

  /* ④ 反向鉴别：证据与语法**同时**不合格时必须先停在 evidence（把证据闸挪到最后/或塞进 GATE_ORDER 都会红） */
  const rBoth = (() => { try { return runOuterGates({ syntaxOk: false, evidenceCount: 0, spanDays: 0 }, { gates: DEFAULT_GATES }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  eq(rBoth?.failedAt, 'evidence', 'EV-9：证据与语法同时不合格时，必须先停在 evidence（顺序表的第 0 位真的生效）')
  arrEq(rBoth?.trace, ['evidence'], 'EV-9：同时不合格时 trace 只能有 evidence（语法闸不得先跑）')

  /* ⑤ 入口一致性：`self.commit` 的拒绝消息必须点名证据闸（证明 API 真的走了外环顺序，不是只在内环跑） */
  const apiBad = evCommit({ evidenceCount: 2, spanDays: 30 })
  ok(String(apiBad.message ?? '').includes('evidence'), 'EV-9：self.commit 的拒绝必须点名 evidence（API 入口真的走了 runOuterGates）')
  ok(!String(apiBad.message ?? '').includes('approval'),
    'EV-9：证据不足时拒绝不得来自 approval（审批策略已由构造期 not_required 固定；混进来 = 顺序搞反）')
}

/* ── 12.5 EV-10：单一来源 —— GATE_ORDER 仍是 §6.2 的四道，证据只在外环顺序里 ── */
{
  eq(GATE_ORDER.length, 4, 'EV-10：GATE_ORDER 必须恰好 4 道（§6.2），不得为了省事把 evidence 塞进去')
  arrEq(GATE_ORDER, DOC_GATES, 'EV-10：GATE_ORDER 必须逐字等于文档四闸 syntax → consistency → budget → approval')
  ok(!GATE_ORDER.includes('evidence'),
    'EV-10：GATE_ORDER **不得**含 evidence（否则"提交闸"变成"所有提交都要证据"，§6.2 的四闸口径就没了）')
  ok(OUTER_LOOP_GATE_ORDER.includes('evidence'), 'EV-10：OUTER_LOOP_GATE_ORDER 必须含 evidence')
  arrEq(OUTER_LOOP_GATE_ORDER, ['evidence', ...GATE_ORDER],
    'EV-10：OUTER_LOOP_GATE_ORDER 必须是「evidence + GATE_ORDER」（同源派生，不得另写一份顺序表）')
  eq(OUTER_LOOP_GATE_ORDER[0], EVIDENCE_GATE?.name, 'EV-10：外环首位必须就是 EVIDENCE_GATE 本身（同一来源，不是同名另一份）')
  arrEq(DEFAULT_GATES.map((g) => g?.name), GATE_ORDER, 'EV-10：DEFAULT_GATES 仍是四道且顺序同 GATE_ORDER')
  ok(!DEFAULT_GATES.some((g) => g?.name === 'evidence'), 'EV-10：DEFAULT_GATES 不得含 evidence（外环顺序才是唯一接线处）')

  /* 可执行鉴别：**同一份 gates**，用 §6.2 顺序跑时证据闸不执行；用外环顺序跑时它第一个执行。
   * 这正是第八轮 A 组"传进去的闸 ≠ 被执行"那个坑的形态：顺序表决定谁被执行。 */
  const map = Object.fromEntries(DEFAULT_GATES.map((g) => [g.name, g.run]))
  const inner = (() => { try { return runGates({ evidenceCount: 0, spanDays: 0, approvalOk: true }, { gates: map }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  eq(inner?.ok, true, 'EV-10：§6.2 口径（runGates + GATE_ORDER + 四道闸全放行）必须整体通过——普通提交不该被证据闸拦')
  ok(!(inner?.trace ?? []).includes('evidence'),
    'EV-10：§6.2 口径下证据闸**不得被执行**（trace 里不许出现 evidence；出现了 = 两个顺序搞混）')
  const outer = (() => { try { return runOuterGates({ evidenceCount: EV_MIN_COUNT, spanDays: EV_MIN_SPAN, approvalOk: true }, { gates: map }) } catch (e) { return { __threw: String(e?.message ?? e) } } })()
  eq(outer?.trace?.[0], 'evidence', 'EV-10：同一份 gates 走 runOuterGates 时，证据闸必须第一个执行（顺序表真的生效，不是摆设）')
}

/* ═══════════════════════════ 13. 汇总 ═══════════════════════════ */

/* 结构性防空转（审核 v2 N-01 的通用形态）：声明了的节，必须真的产出过断言。
 * 之前 S7 整块因 `freeDims` 恒空而不执行，门禁却全绿——就是缺这一条。 */
violations(
  DECLARED_SECTIONS.filter((s) => !results.some((r) => r.sect === s)),
  '每一节都必须至少产出 1 条断言（空节=守卫没执行过，会让门禁显得更绿）',
)

const total = results.length
const failed = results.filter((x) => !x.pass)
const passed = total - failed.length
const bySect = new Map()
for (const r of results) {
  const s = bySect.get(r.sect) ?? { pass: 0, fail: 0, total: 0 }
  s.total += 1
  if (r.pass) s.pass += 1; else s.fail += 1
  bySect.set(r.sect, s)
}

console.log('')
console.log('批 9 判据 · §6.2 宪法与锁（五种锁 × 四道闸）')
console.log(`文档：${DOC_PATH ? decodeURIComponent(DOC_PATH) : '（未找到）'}`)
console.log(`解析：锁=${fmt(DOC_LOCKS)} / 闸=${fmt(DOC_GATE_LABELS)}→${fmt(DOC_GATES)} / 维度=${DOC_DIMS.length}`)
console.log('─'.repeat(78))
for (const [s, v] of bySect) {
  console.log(`${v.fail === 0 ? '  ok ' : '  ✗  '} ${s.padEnd(46)} ${String(v.pass).padStart(3)}/${String(v.total).padEnd(3)}`)
}
console.log('─'.repeat(78))

if (failed.length) {
  let last = null
  for (const f of failed) {
    if (f.sect !== last) { console.log(`\n【${f.sect}】`); last = f.sect }
    console.log(`  ✗ ${f.msg}`)
    if (f.extra) console.log(`      ${fmt(f.extra)}`)
  }
  console.log('')
}

console.log(`断言 ${total} 条：通过 ${passed}，失败 ${failed.length}`)
console.log(`锁/闸模块：${hasLocks ? '已存在' : '不存在（§6.2 实现尚未落地 → 失败是预期）'}`)
if (!hasLocks) {
  console.log('提示：本批先补判据、实现随后跟上；当前红条数=待实现面，不是判据本身出错。')
}
process.exit(failed.length ? 1 : 0)
