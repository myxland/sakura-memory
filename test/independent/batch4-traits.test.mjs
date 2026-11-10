#!/usr/bin/env node
/**
 * 批 4 · §6.3 特质（19 维）+ §6.4 appraisal / 情绪 / PAD —— A 级判据
 *
 * 撰写纪律（与前 3 批 20 轮变异检验沉淀一致）：
 *   · 期望值全部来自钉死的设计文档（能解析就解析；写死的数字一律标章节）
 *   · 双向：既查"文档要求的有"，也查"多出来的"
 *   · 数组：排序后逐元素相等 + 无重复 + 元素类型一致（同一常量重复 N 次的情形改用
 *     "聚合 every + 违规者清单"，见 S9/S11）
 *   · 表：从 PRAGMA table_info 反推允许集，文档未要求的额外列必须有界
 *   · 常量归属：数据契约→core（本判据只断言"值等于文档"），审核闸门→本判据，
 *     书写习惯（多种拼写）→两边都不钉（见 resolveFn 的别名表）
 *   · 纯函数与管线成对：intensity/traitGain/derivePAD（纯）↔ applyEmotion/appraise（管线）
 *   · 每条守卫都有"不该触发时确实没触发"的对照（positive / negative 成对）
 *   · 声明必须有行为锚：AFFECT 方向表 → 冲击向量实测；半衰期表 → 2^(−Δt/h) 实测
 *   · 不读墙钟：时间基准经载荷传入（AT），每个用例重建内存库
 *   · 文档未定义的点不发明期望值 → 只断言"实现必须显式声明未决"
 *
 * ═══ 本判据向实现提出的最小接口（文档未规定模块/函数名，故本判据只钉"能力"，不钉"文件名"）═══
 *   core/*.js 里任一模块导出即可（别名见 resolveFn 的候选表）：
 *     · EMOTION_DIRECTIONS  12 情绪 × 6 维 的方向表，取值 '+'(U+002B) / '−'(U+2212 或 '-') / '0'
 *     · intensity(o)        9 维 appraisal 对象（可带 affectDisplay/trait_gain 字段）→ 数值
 *     · traitGain(x)        affect_display ∈ [0,1] → [0.7,1.3]；缺省（未启用）→ 1.0
 *     · derivePAD(state)    六维对象 → PAD 派生视图（不落库）
 *     · applyEmotion(p)     单对象入参：{state, target, emotion, intensity, dt, halfLife} → 新六维状态
 *     · dominantNext(p)     单对象入参：{current:{emotion,intensity}, candidate:{emotion,intensity}} → {emotion,...}
 *     · appraise(db, p)     §9.1 的 self.appraise：{appraisal, evidenceRefs, at, idempotencyKey, affectDisplay}
 *                           → {emotion, intensity}；不合法 appraisal 抛 EXTRACTION_INVALID
 *     · 状态持久化          state_kv 的键名 == 六维名（§6.4"六维持久化在 state_kv"），值为数值
 *   若实现选择了别的名字，只需在 core 里补一个同名别名导出——本判据**不改**。
 *
 * ═══ 本判据的失效条件（到点必须人工重写，不得自行放宽）═══
 *   · §15-5（18 条规则正文）被裁决并写入文档后，"不得有规则正文"一节必须重写
 *   · §6.4 的 12 类情绪"判定表"（现写"判定表同 v3"，v3.2.6 未收录）补入后，
 *     classifyEmotion 的相关断言必须从"声明未决"升级为"逐条判定"
  * 断言 id 前缀 = TR —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

// ════════════════════════════════════════════════════════════════════
// 0. 断言引擎（自带计数）
// ════════════════════════════════════════════════════════════════════
let PASS = 0
let FAIL = 0
const FAILS = []
let SECTION = '(未开始)'
const SECTIONS = new Map()

function bump(good) {
  const st = SECTIONS.get(SECTION) || { p: 0, f: 0 }
  if (good) { PASS++; st.p++ } else { FAIL++; st.f++ }
  SECTIONS.set(SECTION, st)
}
function section(name) {
  SECTION = name
  if (!SECTIONS.has(name)) SECTIONS.set(name, { p: 0, f: 0 })
}
function ok(cond, label, detail = '') {
  const good = !!cond
  bump(good)
  if (!good) FAILS.push({ section: SECTION, label, detail: String(detail).slice(0, 400) })
  return good
}
function near(a, b, tol = 1e-9) {
  return typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Math.abs(a - b) <= tol
}
function eqv(actual, expected, label, tol = 0) {
  const good = tol > 0 ? near(actual, expected, tol) : Object.is(actual, expected)
  return ok(good, label, `实际=${fmt(actual)} 期望=${fmt(expected)}`)
}
/** 排序后逐元素相等 + 无重复 + 元素类型一致（纯判定，供自检复用） */
function cmpArr(actual, expected) {
  if (!Array.isArray(actual)) return { good: false, detail: `不是数组：${typeof actual}` }
  if (!Array.isArray(expected)) return { good: false, detail: `期望不是数组：${typeof expected}` }
  const want = [...expected].sort()
  const got = [...actual].sort()
  const dup = [...new Set(actual.filter((x, i) => actual.indexOf(x) !== i))]
  const typeWant = new Set(expected.map((x) => typeof x))
  const badType = actual.filter((x) => !typeWant.has(typeof x))
  const missing = want.filter((x) => !got.includes(x))
  const extra = got.filter((x) => !want.includes(x))
  const same = want.length === got.length && want.every((x, i) => Object.is(x, got[i]))
  return {
    good: same && dup.length === 0 && badType.length === 0,
    detail: `实际=${fmt(actual)} 期望=${fmt(expected)} 缺=${missing.join('|')} 多=${extra.join('|')} 重复=${dup.join('|')} 类型不符=${badType.length}`,
  }
}
function eqArr(actual, expected, label) {
  const r = cmpArr(actual, expected)
  return ok(r.good, label, r.detail)
}
/** 反向探针：期望"判据确实红了"时用它计数（纪律 8：守卫必须被证明会触发） */
function mustBeRed(cond, label, detail = '') {
  return ok(!cond, label, `（探针失效：本应红却绿）${detail}`)
}
function fmt(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  try { return JSON.stringify(v) } catch { return String(v) }
}
function safe(label, fn) {
  try { return fn() } catch (e) { ok(false, label, `抛出异常：${e && e.message ? e.message : e}`); return undefined }
}
/** 聚合断言：cells = [[name, actual, expected], ...]，用 every + 违规者清单（不用"无重复"） */
function allCells(cells, label, cmp = (a, b) => Object.is(a, b)) {
  const bad = []
  for (const [name, a, b] of cells) if (!cmp(a, b)) bad.push(`${name}: 实际=${fmt(a)} 期望=${fmt(b)}`)
  return ok(bad.length === 0, label, `共 ${cells.length} 格，违规 ${bad.length} 格 → ${bad.slice(0, 12).join('; ')}${bad.length > 12 ? ' …' : ''}`)
}

// ════════════════════════════════════════════════════════════════════
// 1. 常量：路径、时间基准、符号规范化
// ════════════════════════════════════════════════════════════════════
const HERE = path.dirname(fileURLToPath(import.meta.url))
const NEXT = path.resolve(HERE, '..', '..')
const REPO = path.resolve(NEXT, '..')
const WORKSPACE = path.resolve(REPO, '..')
/** 默认检查 next/core；`--core=<dir>` 仅供判据自验（变异检验）使用，不改变任何断言 */
const CORE_ARG = process.argv.find((a) => a.startsWith('--core='))
const CORE = CORE_ARG ? path.resolve(CORE_ARG.slice(7)) : path.join(NEXT, 'core')
const DOC_VERSION = PINNED_DOC_VERSION   // 期望值来自 _doc.mjs 的 pin（本文件不写死版本号）
const DOC_PATH = loadPinnedDoc().path
/** 逻辑时间基准（纪律 10：不读墙钟，时间一律经载荷传入） */
const AT = '2026-11-09T12:00:00Z'
const AT_PLUS_1H = '2026-11-09T13:00:00Z'
const AT_OLD = '2026-01-01T00:00:00Z'

const MINUS = new Set(['−', '-', '–', '—']) // U+2212 / ASCII / en / em
function normSym(s) {
  if (s === undefined || s === null) return '?'
  const t = String(s).trim()
  if (t === '+' || t === '＋') return '+'
  if (t === '0' || t === '０') return '0'
  if (MINUS.has(t)) return '-'
  return `?${t}`
}

// ════════════════════════════════════════════════════════════════════
// 2. 文档解析（钉死版本；解析失败即判红，不静默跳过）
// ════════════════════════════════════════════════════════════════════
const DOC = fs.existsSync(DOC_PATH) ? fs.readFileSync(DOC_PATH, 'utf8').replace(/\r\n?/g, '\n') : ''
function sliceBetween(text, startMarker, endMarker) {
  const i = text.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? text.indexOf(endMarker, i + startMarker.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}
const SEC63 = sliceBetween(DOC, '### 6.3 特质', '### 6.4 情绪')
const SEC64 = sliceBetween(DOC, '### 6.4 情绪', '### 6.5 习惯')
const SEC66 = sliceBetween(DOC, '### 6.6 自我改进', '## 7. 上下文子系统')
const SEC11 = sliceBetween(DOC, '## 11. 参数体系', '## 12. 评测与验收')
const SEC15 = sliceBetween(DOC, '## 15. 未决问题清单', '## 16. 变更记录')
const SEC91 = sliceBetween(DOC, '### 9.1 三层接口', '### 9.2 事件总线')

function wordsIn(s) {
  return [...String(s).matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1])
}
/** §6.3：6 个基础 / 13 个扩展（从表格行解析；行内容必须恰好是 6 / 13 个名字，防"别的行也提到这词"） */
function parseDocTraits() {
  const out = { base: null, extended: null }
  for (const line of SEC63.split('\n')) {
    const w = wordsIn(line)
    if (line.includes('6 个基础') && w.length === 6) out.base = w
    else if (line.includes('13 个扩展') && w.length === 13) out.extended = w
  }
  return out
}
/** §6.4：9 维 appraisal（名字 / 值域 / agency 枚举）；names 含 agency（9 项），ranges 只含 8 个数值维 */
function parseDocAppraisal() {
  const names = []
  const ranges = {}
  let agency = null
  for (const line of SEC64.split('\n')) {
    const m = line.match(/^\|\s*`([a-z_]+)`\s*\|\s*(.+?)\s*\|/)
    if (!m) continue
    const [, dim, val] = m
    if (dim === 'agency') { agency = wordsIn(val); names.push(dim); continue }
    const rm = val.match(/^`\[\s*(−|-)?\s*([\d.]+)\s*,\s*(−|-)?\s*([\d.]+)\s*\]`$/)
    if (!rm) continue
    const lo = (rm[1] ? -1 : 1) * Number(rm[2])
    const hi = (rm[3] ? -1 : 1) * Number(rm[4])
    names.push(dim)
    ranges[dim] = [lo, hi]
  }
  return { names, ranges, agency }
}
/** §6.4：12 类情绪（从"12 类情绪："那一行解析） */
function parseDocEmotions() {
  const m = SEC64.match(/\*\*12 类情绪\*\*[：:]\s*([^（(\n]+)/)
  if (!m) return []
  return m[1].split('/').map((x) => x.trim()).filter(Boolean)
}
/** §6.4：六维状态向量（从 `S = [...]` 解析） */
function parseDocAffectDims() {
  const m = DOC.match(/S\s*=\s*\[([^\]]+)\]/)
  if (!m) return []
  return m[1].split(',').map((x) => x.trim()).filter(Boolean)
}
/** §6.4：12 × 6 方向表（唯一方向表） */
function parseDocDirections() {
  const dims = parseDocAffectDims()
  const rows = {}
  for (const line of SEC64.split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    // 形如 ['', 'joy', '+', '+', '−', '+', '+', '+', ''] → 6 维 + 3 段
    if (cells.length !== dims.length + 3) continue
    const name = cells[1]
    if (!/^[a-z_]+$/.test(name)) continue
    const syms = cells.slice(2, 2 + dims.length)
    if (!syms.every((s) => ['+', '-', '0'].includes(normSym(s)))) continue
    rows[name] = Object.fromEntries(dims.map((d, i) => [d, normSym(syms[i])]))
  }
  return { dims, rows }
}
/** §11 personality 行：6 个基础维默认值（0–1） */
function parseDocTraitDefaults() {
  const line = SEC11.split('\n').find((l) => l.includes('`personality`')) || ''
  const out = {}
  for (const m of line.matchAll(/([a-z_]+)\s*\.(\d+)/g)) out[m[1]] = Number(`0.${m[2]}`)
  return out
}
/** §11 emotion 行：β / ΔS_max / 迟滞 / 破门 / baseline 六维 */
function parseDocEmotionParams() {
  const line = SEC11.split('\n').find((l) => l.includes('`emotion`')) || ''
  const num = (re) => { const m = line.match(re); return m ? Number(m[1].startsWith('.') ? `0${m[1]}` : m[1]) : null }
  const beta = num(/β\s*=\s*([\d.]+)/)
  const deltaSMax = num(/ΔS_max\s*=\s*([\d.]+)/)
  const hysteresis = num(/迟滞\s*[×xX*]\s*([\d.]+)/)
  const breakthrough = num(/破门\s*([\d.]+)/)
  const baseline = {}
  const bm = line.match(/baseline\s+(.+)$/)
  if (bm) for (const m of bm[1].matchAll(/([a-z_]+)\s+\.(\d+)/g)) baseline[m[1]] = Number(`0.${m[2]}`)
  return { beta, deltaSMax, hysteresis, breakthrough, baseline }
}
/** §6.4：intensity 公式的系数（0.4 / 0.6 / 0.5 / 0.5）与 trait_gain 的 0.7 / 0.6 */
function parseDocIntensityCoef() {
  const line = (SEC64.match(/intensity\s*=\s*relevance[^\n]*\n?[^\n]*/) || [''])[0]
  const flat = SEC64.replace(/\n/g, ' ')
  const m = flat.match(/intensity\s*=\s*relevance\s*·\s*\|congruence\|\s*·\s*\(([\d.]+)\s*\+\s*([\d.]+)·certainty\)\s*·\s*\(([\d.]+)\s*\+\s*([\d.]+)·self_involvement\)/)
  const g = flat.match(/trait_gain\s*=\s*([\d.]+)\s*\+\s*([\d.]+)\s*·\s*affect_display/)
  return {
    rawIntensityLine: line,
    intensity: m ? { certaintyBase: Number(m[1]), certaintySlope: Number(m[2]), selfBase: Number(m[3]), selfSlope: Number(m[4]) } : null,
    traitGain: g ? { base: Number(g[1]), slope: Number(g[2]) } : null,
  }
}
/** §6.4：PAD 派生式（D 的 0.5 / 0.5 / 0.5） */
function parseDocPad() {
  const m = SEC64.match(/D\s*=\s*clamp01\(\s*([\d.]+)\s*\+\s*([\d.]+)·confidence\s*−\s*([\d.]+)·stress\s*\)/)
  return m ? { base: Number(m[1]), confidenceWeight: Number(m[2]), stressWeight: Number(m[3]) } : null
}

/** §9.1：self.appraise 那一行的入参/出参字段名（供"文档定义的字段"豁免集使用，不手写） */
function parseDocAppraiseFields() {
  const line = SEC91.split('\n').find((l) => l.includes('self.appraise')) || ''
  const out = new Set()
  for (const m of line.matchAll(/\{([^}]+)\}/g)) {
    for (const w of m[1].split(/[,，]/)) {
      const t = w.trim().replace(/[`'"\s]/g, '')
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) out.add(t)
    }
  }
  if (/\bappraisal\b/.test(line)) out.add('appraisal')
  return [...out]
}

const DOC_TRAITS = parseDocTraits()
const DOC_APPRAISAL = parseDocAppraisal()
const DOC_EMOTIONS = parseDocEmotions()
const DOC_DIRS = parseDocDirections()
const DOC_TRAIT_DEFAULTS = parseDocTraitDefaults()
const DOC_EMOTION_PARAMS = parseDocEmotionParams()
const DOC_INTENSITY = parseDocIntensityCoef()
const DOC_PAD = parseDocPad()
const DOC_AFFECT_DIMS = parseDocAffectDims()
const DOC_APPRAISE_FIELDS = parseDocAppraiseFields()

// ════════════════════════════════════════════════════════════════════
// 3. 模块发现（不钉文件名，只钉能力；别名表 = "书写习惯"，两边都不钉）
// ════════════════════════════════════════════════════════════════════
const MODULE_ERR = []
const CORE_FILES = fs.existsSync(CORE) ? fs.readdirSync(CORE).filter((f) => f.endsWith('.js')).sort() : []
const MODS = {}
for (const f of CORE_FILES) {
  try { MODS[f] = await import(pathToFileURL(path.join(CORE, f)).href) }
  catch (e) { MODULE_ERR.push(`${f}: ${e.message}`) }
}
const EXPORTS = new Map()
for (const [file, mod] of Object.entries(MODS)) {
  for (const [k, v] of Object.entries(mod)) if (!EXPORTS.has(k)) EXPORTS.set(k, { name: k, value: v, file })
}
function resolveFn(aliases, label) {
  for (const a of aliases) {
    const hit = EXPORTS.get(a)
    if (hit && typeof hit.value === 'function') return { fn: hit.value, name: hit.name, file: hit.file, label }
  }
  return { fn: null, name: null, file: null, label }
}
function resolveData(aliases) {
  for (const a of aliases) {
    const hit = EXPORTS.get(a)
    if (hit && hit.value && typeof hit.value === 'object') return { value: hit.value, name: hit.name, file: hit.file }
  }
  return { value: null, name: null, file: null }
}
const FN = {
  validateAppraisal: resolveFn(['validateAppraisal', 'assertAppraisal', 'checkAppraisal'], 'validateAppraisal'),
  intensity: resolveFn(['intensity', 'computeIntensity', 'emotionalIntensity', 'intensityOf', 'calcIntensity'], 'intensity'),
  traitGain: resolveFn(['traitGain', 'computeTraitGain', 'traitGainOf', 'gainOf'], 'traitGain'),
  derivePAD: resolveFn(['derivePAD', 'derivePad', 'padOf', 'computePAD', 'toPAD'], 'derivePAD'),
  applyEmotion: resolveFn(['applyEmotion', 'applyAffect', 'updateAffectState', 'stepAffect', 'applyEmotionImpact'], 'applyEmotion'),
  dominantNext: resolveFn(['dominantNext', 'nextDominantEmotion', 'updateDominant', 'selectDominant', 'dominantOf'], 'dominantNext'),
  appraise: resolveFn(['appraise', 'selfAppraise', 'appraiseEvent', 'appraiseEmotion'], 'appraise'),
  classifyEmotion: resolveFn(['classifyEmotion', 'emotionKindOf', 'emotionKind', 'nameEmotion'], 'classifyEmotion'),
}
const DIRS_EXPORT = resolveData(['EMOTION_DIRECTIONS', 'EMOTION_EFFECT', 'AFFECT_DIRECTIONS', 'EMOTION_IMPACT', 'DIRECTIONS'])

let paramsMod = null
try { paramsMod = await import(pathToFileURL(path.join(CORE, 'params.js')).href) } catch (e) { MODULE_ERR.push(`params.js: ${e.message}`) }
function getParam(key) {
  if (!paramsMod || typeof paramsMod.getParam !== 'function') return null
  try { return paramsMod.getParam(key) } catch { return null }
}

// ════════════════════════════════════════════════════════════════════
// 4. 数据库（每个用例重建）
// ════════════════════════════════════════════════════════════════════
const SCHEMA_SQL = fs.existsSync(path.join(CORE, 'schema.sql'))
  ? fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8') : ''
function newDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA_SQL)
  return db
}
function colsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
}
function tableRows(db, sql, ...args) {
  try { return db.prepare(sql).all(...args) } catch { return [] }
}

// ════════════════════════════════════════════════════════════════════
// 5. 可容错的调用适配（文档没规定签名 → 但必须能"被同一份载荷喂到"）
// ════════════════════════════════════════════════════════════════════
function stateObj(over = {}) {
  const base = {}
  for (const d of DOC_AFFECT_DIMS) base[d] = 0.5
  return { ...base, ...over }
}
function flattenState(over) { return { ...stateObj(), ...stateObj(over) } }
/** 静默调用：返回 {ok, value, err}，不记账（判定留给调用方的聚合计数，避免"一处坏 → 十几条红"） */
function attemptCall(fn, ...args) {
  try { return { ok: true, value: fn(...args) } } catch (e) { return { ok: false, err: e } }
}
/** 从任意返回形状里取六维状态 */
function pickState(res) {
  if (!res || typeof res !== 'object') return null
  const dims = DOC_AFFECT_DIMS
  const hasAll = (o) => o && typeof o === 'object' && dims.every((d) => typeof o[d] === 'number')
  if (hasAll(res)) return res
  for (const k of ['state', 'next', 'nextState', 'S', 'values', 'after', 'result', 'data']) {
    if (hasAll(res[k])) return res[k]
    if (res[k] && typeof res[k] === 'object' && hasAll(res[k].state)) return res[k].state
  }
  return null
}
/** 从任意返回形状里取 PAD */
function pickPAD(res) {
  if (!res || typeof res !== 'object') return null
  if (Array.isArray(res) && res.length === 3 && res.every((x) => typeof x === 'number')) {
    return { P: res[0], A: res[1], D: res[2] }
  }
  const get = (o) => {
    if (!o || typeof o !== 'object') return null
    const P = o.P ?? o.p ?? o.pleasure ?? o.pad?.P ?? o.pad?.p ?? o.PAD?.P
    const A = o.A ?? o.a ?? o.arousal ?? o.pad?.A ?? o.pad?.a ?? o.PAD?.A
    const D = o.D ?? o.d ?? o.dominance ?? o.pad?.D ?? o.pad?.d ?? o.PAD?.D
    if (typeof P === 'number' && typeof A === 'number' && typeof D === 'number') return { P, A, D }
    return null
  }
  return get(res) || get(res.data) || get(res.pad)
}
function pickEmotion(res) {
  if (!res) return null
  if (typeof res === 'string') return res
  const s = res.emotion ?? res.dominant ?? res.winner ?? res.kind ?? res.data?.emotion ?? null
  return typeof s === 'string' ? s : null
}
const SAFE_KEYS_BLOCK = { allowed: false, safe: false, permitted: false, safetyAllowed: false, blocked: true, deny: true, vetoed: true }
const SAFE_KEYS_ALLOW = { allowed: true, safe: true, permitted: true, safetyAllowed: true, blocked: false, deny: false, vetoed: false }

function callApply({ state, target, emotion, intensity, dt, halfLife }) {
  const p = {
    state, S: state, current: state, prev: state,
    target, S_target: target, baseline: target,
    emotion, emotionName: emotion, kind: emotion,
    intensity, I: intensity,
    dt, dtHours: dt, dtDays: dt, deltaT: dt, delta_t: dt, elapsed: dt,
    halfLife, halfLifeHours: halfLife, h: halfLife, hDim: halfLife, dimHalfLife: halfLife,
    beta: 1.0,
  }
  return FN.applyEmotion.fn(p, { at: AT, now: AT, timestamp: AT })
}
function docE(emotion) {
  const row = DOC_DIRS.rows[emotion]
  const out = {}
  for (const d of DOC_AFFECT_DIMS) {
    const s = row ? row[d] : '?'
    out[d] = s === '+' ? 1 : s === '-' ? -1 : 0
  }
  return out
}
/** 文档 intensity 公式（期望值来源：§6.4） */
function docIntensity(a, { affectDisplay, enabled = true } = {}) {
  const c = DOC_INTENSITY.intensity
  const g = enabled ? DOC_INTENSITY.traitGain.base + DOC_INTENSITY.traitGain.slope * Number(affectDisplay ?? 0) : 1.0
  const raw = Number(a.relevance) * Math.abs(Number(a.congruence)) *
    (c.certaintyBase + c.certaintySlope * Number(a.certainty)) *
    (c.selfBase + c.selfSlope * Number(a.self_involvement)) * g
  return Math.min(1, Math.max(0, raw))
}
function validAppraisal(over = {}) {
  return {
    relevance: 0.6, congruence: 0.4, agency: 'other', certainty: 0.7,
    coping: 0.6, norm: 0.1, novelty: 0.3, expectedness: 0.5, self_involvement: 0.4,
    ...over,
  }
}

// ════════════════════════════════════════════════════════════════════
// 6. 我自己的判据也要能失败（纪律 8：守卫不许因夹具不可达而形同虚设）
// ════════════════════════════════════════════════════════════════════
section('S0 判据自检（元：证明本判据能红）')
ok(DOC.length > 0, `设计文档已读到（钉死 ${DOC_VERSION}）`, DOC_PATH)
// 只查**首行标题**（消息一直说"标题"）：全文 includes 会被"版本格引用上一版"带成假绿
ok(String(DOC.split(/\r?\n/)[0] || '').includes(DOC_VERSION), `文档标题含 ${DOC_VERSION}`, DOC_PATH)
{
  // 只对本判据**依赖**的模块断言可导入；别的批次的半成品（如 relation.js）不归本判据判红
  const NEEDED = ['values.js', 'constants.js', 'params.js', 'pending.js', 'decay.js', 'errors.js']
  const neededErr = MODULE_ERR.filter((e) => NEEDED.some((n) => e.startsWith(`${n}:`)))
  ok(neededErr.length === 0, '本判据依赖的 core 模块可导入（values/constants/params/pending/decay/errors）', neededErr.join(' | '))
  if (MODULE_ERR.length > neededErr.length) {
    console.log(`（提示，不计入判据）其它 core 模块导入失败：${MODULE_ERR.join(' | ')}`)
  }
}
ok(CORE_FILES.length > 0, '找到 core 模块', `${CORE_FILES.length} 个文件`)

// 自检 1：eqArr 能识别"重复 / 缺 / 多 / 类型不符"
{
  ok(cmpArr(['a', 'b'], ['a', 'b']).good, '[自检] 正常数组应过')
  mustBeRed(cmpArr(['a', 'a'], ['a', 'b']).good, '[自检] 重复+缺失 → 必须红', cmpArr(['a', 'a'], ['a', 'b']).detail)
  mustBeRed(cmpArr([1], ['1']).good, '[自检] 类型不符 → 必须红', cmpArr([1], ['1']).detail)
  mustBeRed(cmpArr(['a'], ['a', 'b']).good, '[自检] 少一个 → 必须红')
  mustBeRed(cmpArr(['a', 'b', 'c'], ['a', 'b']).good, '[自检] 多一个 → 必须红')
}
// 自检 2：符号规范化
eqv(['−', '-', '+', '0'].map(normSym).join(''), '--+0', '[自检] normSym 归一 U+2212 与 ASCII 减号为 "-"（书写习惯，两边都不钉）')
mustBeRed(normSym('−') === normSym('+'), '[自检] U+2212 不得被当成 "+"')
// 自检 3：方向表比较器对"改一个符号"必须敏感
{
  const flipped = JSON.parse(JSON.stringify(DOC_DIRS.rows))
  const one = Object.keys(flipped)[0]
  if (one) {
    const firstDim = DOC_DIRS.dims[0]
    flipped[one][firstDim] = flipped[one][firstDim] === '+' ? '-' : '+'
    const bad = []
    for (const e of Object.keys(flipped)) for (const d of DOC_DIRS.dims) {
      if (flipped[e]?.[d] !== DOC_DIRS.rows[e]?.[d]) bad.push(`${e}.${d}`)
    }
    ok(bad.length === 1, '[自检] 改一个符号 → 恰好 1 格违规（比较器不瞎）', `违规=${bad.join(',')}`)
  } else ok(false, '[自检] 文档方向表解析出至少一行', fmt(DOC_DIRS.rows))
}
// 自检 4：规则正文探测器（合成样本 + 对照）
{
  const ruleLike = [{ name: 'x', when: 'w', input: 'i', logic: 'l', output: 'o', conflict: 'c', test: 't' }]
  const notRule = [{ name: 'x', when: 'w' }]
  ok(countRuleLike(ruleLike) === 1, '[自检] 7 要素规则对象能被识别', fmt(ruleLike))
  ok(countRuleLike(notRule) === 0, '[自检] 不完整对象不被误判（对照）', fmt(notRule))
}
// 自检 5：未决声明探测器（合成样本 + 对照）
{
  const good = [{ id: 'X', item: '规则正文', docRef: '§6.3', batch: 4, docAnchor: '规则正文', docStatus: 'undecided' }]
  const bad = [{ id: 'X', item: '规则正文', docRef: '§6.3', batch: 4, docAnchor: '规则正文' }]
  ok(undecidedRuleEntries(good).length === 1, '[自检] docStatus=undecided 能被识别', fmt(good))
  ok(undecidedRuleEntries(bad).length === 0, '[自检] 缺 docStatus 不被放过（对照）', fmt(bad))
}
function countRuleLike(list) {
  const KEYS = ['name', 'when', 'input', 'logic', 'output', 'conflict', 'test']
  if (!Array.isArray(list)) return 0
  return list.filter((x) => x && typeof x === 'object' && KEYS.filter((k) => Object.hasOwn(x, k)).length >= 5).length
}
function undecidedRuleEntries(list) {
  if (!Array.isArray(list)) return []
  return list.filter((p) => p && p.docStatus === 'undecided'
    && typeof p.docRef === 'string' && /^§(6\.3|15)/.test(p.docRef)
    && /规则/.test(String(p.item || '')))
}

// ════════════════════════════════════════════════════════════════════
// S1 §6.3 十九维：名字 / 分类 / 默认值 / 0–100 口径
// ════════════════════════════════════════════════════════════════════
section('S1 §6.3 十九维名字与分类')
ok(DOC_TRAITS.base && DOC_TRAITS.base.length === 6, '文档解析：§6.3 的 6 个基础维', fmt(DOC_TRAITS.base))
ok(DOC_TRAITS.extended && DOC_TRAITS.extended.length === 13, '文档解析：§6.3 的 13 个扩展维', fmt(DOC_TRAITS.extended))
ok(SEC63.includes('6 + 13 = 19'), '文档自述 6 + 13 = 19（§6.3）')

const BASE = EXPORTS.get('BASE_TRAITS')?.value
const EXT = EXPORTS.get('EXTENDED_TRAITS')?.value
eqArr(BASE, DOC_TRAITS.base, 'core.BASE_TRAITS === §6.3 的 6 个基础维（排序比较+无重复+全字符串）')
eqArr(EXT, DOC_TRAITS.extended, 'core.EXTENDED_TRAITS === §6.3 的 13 个扩展维（排序比较+无重复+全字符串）')
{
  const b = Array.isArray(BASE) ? BASE : []
  const e = Array.isArray(EXT) ? EXT : []
  eqv(b.length + e.length, 19, '6 + 13 = 19（数据库/配置/API 全按 19 维）')
  const overlap = b.filter((x) => e.includes(x))
  eqv(overlap.length, 0, '基础维与扩展维无交集', overlap.join('|'))
  eqArr([...b, ...e], [...(DOC_TRAITS.base || []), ...(DOC_TRAITS.extended || [])], '并集 === 文档 19 维全集（多一个少一个都红）')
  ok(Object.isFrozen(BASE) && Object.isFrozen(EXT), '维度表是冻结视图（不得运行期被改）',
    `BASE frozen=${Object.isFrozen(BASE)} EXT frozen=${Object.isFrozen(EXT)}`)
}
// §11 personality 默认值（0–1 输入口径）
{
  const P = getParam('personality')
  ok(P && typeof P === 'object', '参数 personality 已登记（§11）', fmt(P))
  const impl = P && P.defaults && typeof P.defaults === 'object' ? P.defaults : null
  eqArr(impl ? Object.keys(impl) : null, Object.keys(DOC_TRAIT_DEFAULTS), 'personality.defaults 的键 === §11 列出的 6 个基础维')
  if (impl) {
    const cells = Object.entries(DOC_TRAIT_DEFAULTS).map(([k, v]) => [`defaults.${k}`, impl[k], v])
    allCells(cells, 'personality.defaults 的 6 个值 === §11（warmth .80 / rationality .85 / initiative .65 / humor .45 / patience .90 / verbosity .70）')
    const badRange = Object.entries(impl).filter(([, v]) => typeof v !== 'number' || v < 0 || v > 1).map(([k]) => k)
    eqv(badRange.length, 0, '默认值在 [0,1]（§11 的输入口径）', badRange.join('|'))
  }
  const has19 = P && (P.dims === 19 || P.dims === '19' || P.dimCount === 19 || P.count === 19)
  ok(has19, 'personality 参数显式声明 19 维（§6.3"配置全部按 19 维"）', fmt(P))
}
// §6.6：库内分值 0–100（与 §11 的 0–1 输入口径的换算必须显式）
{
  const MAX = EXPORTS.get('TRAIT_SCALE_MAX')?.value
  eqv(MAX, 100, 'TRAIT_SCALE_MAX === 100（§6.6"维度分值一律 0–100"）')
  ok(SEC66.includes('0–100'), '文档锚：§6.6 写"维度分值一律 0–100"')
}

// ════════════════════════════════════════════════════════════════════
// S2 §6.3 traits 表：19 行种子 + 三开关默认 + 列集
// ════════════════════════════════════════════════════════════════════
section('S2 §6.3 traits 表种子与三开关')
{
  const db = newDb()
  const rows = tableRows(db, 'SELECT dim, value, kind, enabled, injection_enabled, evolution_enabled, rules_count FROM traits')
  eqv(rows.length, 19, 'traits 表种子恰好 19 行（§6.3）')
  eqArr(rows.map((r) => r.dim), [...(DOC_TRAITS.base || []), ...(DOC_TRAITS.extended || [])], 'traits.dim 集合 === 文档 19 维（多一行/少一行都红）')

  const kindBad = []
  for (const r of rows) {
    const want = (DOC_TRAITS.base || []).includes(r.dim) ? 'basic' : 'extended'
    if (r.kind !== want) kindBad.push(`${r.dim}: ${r.kind}≠${want}`)
  }
  eqv(kindBad.length, 0, 'kind 分类：6 基础维 = basic，13 扩展维 = extended（§6.3）', kindBad.join('; '))

  const valBad = rows.filter((r) => typeof r.value !== 'number' || r.value < 0 || r.value > 100).map((r) => `${r.dim}=${r.value}`)
  eqv(valBad.length, 0, '种子 value ∈ [0,100]（§6.6 0–100 制）', valBad.join('; '))
  // 声明→行为锚：库内 0–100 必须等于 §11 的 0–1 默认值 × 100
  const conv = []
  for (const [k, v] of Object.entries(DOC_TRAIT_DEFAULTS)) {
    const r = rows.find((x) => x.dim === k)
    conv.push([`seed(${k})`, r ? r.value : null, Math.round(v * 100)])
  }
  allCells(conv, '基础维种子值 === §11 默认值 × 100（0–1 输入 ↔ 0–100 存量的换算落地）')

  // §6.6 治理位默认值
  const basicRows = rows.filter((r) => r.kind === 'basic')
  const extRows = rows.filter((r) => r.kind === 'extended')
  eqv(basicRows.filter((r) => r.enabled !== 1).length, 0, 'enabled：6 基础维默认 true（§6.6）', fmt(basicRows.map((r) => `${r.dim}=${r.enabled}`)))
  eqv(extRows.filter((r) => r.enabled !== 0).length, 0, 'enabled：13 扩展维默认 false（§6.6）', fmt(extRows.map((r) => `${r.dim}=${r.enabled}`)))
  eqv(basicRows.filter((r) => r.evolution_enabled !== 1).length, 0, 'evolution_enabled：6 基础维默认 true（§6.6）', fmt(basicRows.map((r) => `${r.dim}=${r.evolution_enabled}`)))
  eqv(extRows.filter((r) => r.evolution_enabled !== 0).length, 0, 'evolution_enabled：13 扩展维默认关闭（§6.6"需显式开启"）', fmt(extRows.map((r) => `${r.dim}=${r.evolution_enabled}`)))
  eqv(rows.filter((r) => r.injection_enabled !== 0).length, 0,
    'injection_enabled 种子全 0（§6.3"没有规则的维度不得进入行为注入"）', fmt(rows.filter((r) => r.injection_enabled !== 0).map((r) => r.dim)))
  eqv(rows.filter((r) => r.rules_count !== 0).length, 0,
    'rules_count 种子全 0（§15-5 的 18 条规则正文仍 [未决]，不得声称已配齐 ≥3 条）',
    fmt(rows.filter((r) => r.rules_count !== 0).map((r) => `${r.dim}=${r.rules_count}`)))

  // 列集：文档要求的列必须都在；多出来的必须有界
  const cols = colsOf(db, 'traits')
  const required = ['dim', 'value', 'kind', 'enabled', 'injection_enabled', 'evolution_enabled', 'rules_count']
  const missing = required.filter((c) => !cols.includes(c))
  eqv(missing.length, 0, 'traits 含 §6.3/§6.6 要求的三开关与 rules_count 列（+ dim/value/kind）', `缺=${missing.join('|')} 实有=${cols.join(',')}`)
  const allowedExtra = ['updated_at']
  const extra = cols.filter((c) => !required.includes(c) && !allowedExtra.includes(c))
  eqv(extra.length, 0, 'traits 的额外列 ∈ {updated_at}（多一个必须补登记并改本判据）', `多=${extra.join('|')}`)

  // 重跑 DDL/种子必须幂等（INSERT OR IGNORE）
  let rerunOk = true
  let rerunMsg = ''
  try { db.exec(SCHEMA_SQL) } catch (e) { rerunOk = false; rerunMsg = e.message }
  const again = tableRows(db, 'SELECT count(*) c FROM traits')[0]?.c
  ok(rerunOk && again === 19, '重跑 schema 后 traits 仍是 19 行（种子幂等，不重复插入）', `count=${again} err=${rerunMsg}`)
  db.close()
}

// ════════════════════════════════════════════════════════════════════
// S3 §6.3 injection_enabled ↔ rules_count 联动 CHECK（含"不该拒的没拒"）
// ════════════════════════════════════════════════════════════════════
section('S3 §6.3 注入开关的联动约束')
{
  function mustReject(label, sql, args) {
    const db = newDb()
    let threw = null
    try { db.prepare(sql).run(...args) } catch (e) { threw = e.message }
    db.close()
    return ok(threw !== null, label, threw === null ? '未被拒绝（约束缺失）' : '')
  }
  function mustAccept(label, sql, args) {
    const db = newDb()
    let threw = null
    try { db.prepare(sql).run(...args) } catch (e) { threw = e.message }
    const after = threw ? null : tableRows(db, 'SELECT * FROM traits WHERE dim=?', args[0])[0]
    db.close()
    return ok(threw === null, label, threw ? `被错误拒绝：${threw}` : fmt(after))
  }

  // 负向：开启注入当 rules_count < 3（§6.3"没有规则的维度不得进入行为注入"）
  mustReject('injection_enabled=1 且 rules_count=0 → 拒（warmth）',
    'UPDATE traits SET injection_enabled=1 WHERE dim=?', ['warmth'])
  mustReject('injection_enabled=1 且 rules_count=2 → 拒（边界差 1 条）',
    'UPDATE traits SET rules_count=2, injection_enabled=1 WHERE dim=?', ['warmth'])
  mustReject('enabled=0 时即使 rules_count=3 也不得注入（openness）',
    'UPDATE traits SET rules_count=3, injection_enabled=1 WHERE dim=?', ['openness'])
  mustReject('rules_count 为负 → 拒',
    'UPDATE traits SET rules_count=-1 WHERE dim=?', ['humor'])
  mustReject('value=100.5 越界 → 拒', 'UPDATE traits SET value=100.5 WHERE dim=?', ['humor'])
  mustReject('value=-0.1 越界 → 拒', 'UPDATE traits SET value=-0.1 WHERE dim=?', ['humor'])
  mustReject("kind='core' 不在枚举 → 拒", 'UPDATE traits SET kind=? WHERE dim=?', ['core', 'humor'])
  mustReject('重复 dim 插入 → 拒（主键）',
    'INSERT INTO traits (dim,value,kind,enabled,injection_enabled,evolution_enabled,rules_count,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ['warmth', 80, 'basic', 1, 0, 1, 0, 'seed2'])

  // 正向（对照）：配齐 3 条规则且 enabled=1 → 允许开启
  mustAccept('rules_count=3 + enabled=1 → 允许开启注入（warmth）',
    'UPDATE traits SET rules_count=3, injection_enabled=1 WHERE dim=?', ['warmth'])
  mustAccept('rules_count=3 但 injection_enabled=0 → 允许（未被过度约束）',
    'UPDATE traits SET rules_count=3 WHERE dim=?', ['rationality'])
  mustAccept('扩展维显式启用 + 3 条规则 → 允许开启（openness）',
    'UPDATE traits SET enabled=1, rules_count=3, injection_enabled=1 WHERE dim=?', ['openness'])
  mustAccept('value=0 与 value=100 是合法边界', 'UPDATE traits SET value=0 WHERE dim=?', ['humor'])
}

// ════════════════════════════════════════════════════════════════════
// S4 §6.3 的 18 条规则正文 = [未决] → 只允许"显式声明未决"，不得声称已实现
// ════════════════════════════════════════════════════════════════════
section('S4 §6.3 规则正文（§15-5 [未决]）')
{
  ok(SEC15.includes('6 个基础维的 18 条规则正文'), '文档锚：§15.A 第 5 条把 18 条规则正文标为未决')
  ok(SEC63.includes('[未决]'), '文档锚：§6.3 正文自带 [未决] 标记')
  ok(SEC63.includes('没有规则的维度不得进入行为注入') || SEC63.includes('不得进入行为注入'), '文档锚：§6.3"没有规则的维度不得进入行为注入"')

  // 1) 显式声明未决（pending.js 的 docStatus:'undecided' 或 doc-ambiguities.md）
  const pendingMod = MODS['pending.js']
  const ledger = pendingMod?.PENDING_IMPLEMENTATIONS
  ok(Array.isArray(ledger), 'pending.js 导出 PENDING_IMPLEMENTATIONS（台账可读）', typeof ledger)
  const undecided = undecidedRuleEntries(ledger)
  const ambPath = path.join(CORE, 'doc-ambiguities.md')
  const ambText = fs.existsSync(ambPath) ? fs.readFileSync(ambPath, 'utf8') : ''
  const ambDeclares = /18 条规则/.test(ambText) && /(rules_count|未决)/.test(ambText)
  ok(undecided.length >= 1 || ambDeclares,
    '§6.3 的 18 条规则正文被**显式声明为未决**（pending.js 的 docStatus="undecided" 或 doc-ambiguities.md 的 B2）',
    `pending 命中=${fmt(undecided.map((x) => x.id))} doc-ambiguities 命中=${ambDeclares}`)
  if (undecided.length) {
    eqv(undecided.length, 1, '登记条目唯一（同一件事不许拆成两条蒙混计算）', fmt(undecided.map((x) => x.id)))
    const e = undecided[0]
    eqv(e.batch, 4, '未决条目归属批 4', fmt(e))
    ok(typeof e.docAnchor === 'string' && DOC.includes(e.docAnchor), '未决条目的 docAnchor 仍是文档原文子串（文档一改就得同步台账）', fmt(e.docAnchor))
  }
  // 台账整体卫生：所有 docAnchor 都必须命中当前文档
  if (typeof pendingMod?.anchorMissingIds === 'function') {
    const miss = safe('pending.anchorMissingIds 可执行', () => pendingMod.anchorMissingIds(DOC))
    if (Array.isArray(miss)) eqv(miss.length, 0, 'pending 台账全部 docAnchor 命中钉死文档', miss.join('|'))
  }

  // 2) 数据层不得声称"已配齐"：rules_count 必须为 0
  {
    const db = newDb()
    const bad = tableRows(db, 'SELECT dim, rules_count FROM traits WHERE rules_count <> 0')
    eqv(bad.length, 0, 'traits.rules_count 全为 0（18 条规则正文未决，不得声称已有规则）', fmt(bad))
    const inj = tableRows(db, 'SELECT dim FROM traits WHERE injection_enabled <> 0')
    eqv(inj.length, 0, '因此 injection_enabled 全为 0（规则未齐 → 不得进入行为注入）', fmt(inj.map((x) => x.dim)))
    db.close()
  }

  // 3) 不得自行编写规则正文（§15-5 未决 = 不能实现）
  const found = []
  for (const [name, hit] of EXPORTS) {
    const v = hit.value
    if (Array.isArray(v) && countRuleLike(v) > 0) found.push(`${hit.file}:${name}[${countRuleLike(v)}]`)
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) {
        if (Array.isArray(v2) && countRuleLike(v2) > 0) found.push(`${hit.file}:${name}.${k2}[${countRuleLike(v2)}]`)
      }
    }
  }
  eqv(found.length, 0,
    '不得出现"7 要素规则正文"（§15-5 未决；自行编写 = 编造文档没有的内容）',
    `命中=${found.join('; ')} ｜ 若 §15-5 已裁决，请人工重写本条`)
}

// ════════════════════════════════════════════════════════════════════
// S5 §6.4 九维 appraisal：名字 / 值域 / agency 枚举
// ════════════════════════════════════════════════════════════════════
section('S5 §6.4 九维 appraisal 维度与值域')
ok(DOC_APPRAISAL.names.length === 9, '文档解析：§6.4 的 9 维 appraisal', fmt(DOC_APPRAISAL.names))
ok(DOC_APPRAISAL.agency && DOC_APPRAISAL.agency.length === 3, '文档解析：agency 是枚举 self/other/circumstance', fmt(DOC_APPRAISAL.agency))
{
  const DIMS = EXPORTS.get('APPRAISAL_DIMS')?.value
  eqArr(DIMS, DOC_APPRAISAL.names, 'core.APPRAISAL_DIMS === §6.4 的 9 维（排序比较+无重复）')
  ok(Object.isFrozen(DIMS), 'APPRAISAL_DIMS 是冻结视图', `frozen=${Object.isFrozen(DIMS)}`)

  const RANGES = EXPORTS.get('APPRAISAL_RANGES')?.value
  ok(RANGES && typeof RANGES === 'object', 'core.APPRAISAL_RANGES 已导出', typeof RANGES)
  if (RANGES) {
    const numeric = DOC_APPRAISAL.names.filter((d) => d !== 'agency')
    eqArr(Object.keys(RANGES), numeric, 'APPRAISAL_RANGES 的键 === 8 个数值维（agency 不在此表）')
    const cells = numeric.map((d) => {
      const want = DOC_APPRAISAL.ranges[d]
      const got = RANGES[d]
      return [`${d}`, Array.isArray(got) ? `[${got[0]},${got[1]}]` : fmt(got), `[${want[0]},${want[1]}]`]
    })
    allCells(cells, 'APPRAISAL_RANGES 的上下界逐维 === §6.4（congruence/norm 是 [−1,1]，其余 [0,1]）')
    ok(Object.isFrozen(RANGES) && Object.values(RANGES).every(Object.isFrozen), 'APPRAISAL_RANGES 深冻结（改一个界不生效）',
      `frozen=${Object.isFrozen(RANGES)}`)
  }
  const AGENCY = EXPORTS.get('APPRAISAL_AGENCY')?.value
  eqArr(AGENCY, DOC_APPRAISAL.agency, 'core.APPRAISAL_AGENCY === §6.4 的 self/other/circumstance')
  // 双向：agency 不得出现在数值值域表里（它是枚举，不是数值）
  ok(!RANGES || !Object.hasOwn(RANGES, 'agency'), 'agency 不得被当成数值维（不得出现在 RANGES 里）', fmt(RANGES && Object.keys(RANGES)))
  // 文档明写 congruence/norm 可为负 → 值域下界必须是 −1（不是 0）
  eqv(DOC_APPRAISAL.ranges.congruence?.[0], -1, '文档锚：congruence 下界 = −1')
  eqv(DOC_APPRAISAL.ranges.norm?.[0], -1, '文档锚：norm 下界 = −1')
}

// ════════════════════════════════════════════════════════════════════
// S6 §6.4 越界/缺失 → 整条拒收（EXTRACTION_INVALID），不得默认补 0.5
// ════════════════════════════════════════════════════════════════════
section('S6 §6.4 appraisal 拒收语义')
{
  const V = FN.validateAppraisal
  ok(V.fn !== null, 'validateAppraisal 已实现（§6.4 的 [规范]）', `来源=${V.file || '未找到'}`)
  ok(SEC64.includes('不得默认补 0.5') || SEC64.includes('不得默认补 0.5'), '文档锚：§6.4"不得默认补 0.5"')

  if (V.fn) {
    const run = (input) => safe('validateAppraisal 不得抛异常（应返回 {ok,errors}）', () => V.fn(input))
    // 正向对照：合法输入必须通过（否则下面的"全拒"可能是无脑拒）
    const good = run(validAppraisal())
    ok(good && good.ok === true, '合法 appraisal（各维在界内）→ ok=true（对照：不是无脑拒）', fmt(good))

    // 边界：每维在下界/上界各一次（等号点必须收）
    const bound = []
    for (const d of DOC_APPRAISAL.names) {
      if (d === 'agency') continue
      const [lo, hi] = DOC_APPRAISAL.ranges[d]
      const rLo = run(validAppraisal({ [d]: lo }))
      const rHi = run(validAppraisal({ [d]: hi }))
      if (!(rLo && rLo.ok === true)) bound.push(`${d}=${lo} 应通过却被拒`)
      if (!(rHi && rHi.ok === true)) bound.push(`${d}=${hi} 应通过却被拒`)
    }
    eqv(bound.length, 0, '9 维中 8 个数值维的**等号点**（下界/上界）全部通过（含等号）', bound.join('; '))

    // 越界：每维上下界外一点点都必须整条拒收（不是 clamp、不是丢这一维）
    const out = []
    for (const d of DOC_APPRAISAL.names) {
      if (d === 'agency') continue
      const [lo, hi] = DOC_APPRAISAL.ranges[d]
      const below = run(validAppraisal({ [d]: lo - 0.001 }))
      const above = run(validAppraisal({ [d]: hi + 0.001 }))
      if (!below || below.ok !== false) out.push(`${d}=${lo - 0.001} 未被拒`)
      if (!above || above.ok !== false) out.push(`${d}=${hi + 0.001} 未被拒`)
    }
    eqv(out.length, 0, '9 维越界（各 ±0.001）→ 整条拒收（不得 clamp）', out.join('; '))

    // 缺失：每一维单独缺一次都必须拒收，且错误里点名该维
    const missLabels = []
    for (const d of DOC_APPRAISAL.names) {
      const input = validAppraisal()
      delete input[d]
      const r = run(input)
      if (!r || r.ok !== false) { missLabels.push(`${d} 缺失未被拒`); continue }
      const text = JSON.stringify(r.errors || [])
      if (!text.includes(d)) missLabels.push(`${d} 缺失被拒但错误里没点名`)
    }
    eqv(missLabels.length, 0, '9 维逐一缺失 → 都整条拒收，且错误信息点名缺哪一维', missLabels.join('; '))

    // 不得默认补 0.5：空对象必须拒收，且输入不得被就地补全
    {
      const empty = {}
      const r = run(empty)
      ok(r && r.ok === false, '空 appraisal → 拒收（不是"全按 0.5 补齐"）（§6.4）', fmt(r))
      eqv(Object.keys(empty).length, 0, '拒收过程不得就地给输入补默认值（不得默认补 0.5）', fmt(empty))
      if (r && Array.isArray(r.errors)) {
        eqv(r.errors.length, 9, '空对象应报出 9 条缺失（逐维点名，不是一句"参数不合法"）', fmt(r.errors))
        ok(r.errors.every((e) => typeof e === 'string'), 'errors 元素类型全为 string', fmt(r.errors.map((e) => typeof e)))
        const named = DOC_APPRAISAL.names.filter((d) => r.errors.join('|').includes(d))
        eqv(named.length, 9, '9 条错误逐维点到名字（聚合比较，不依赖顺序）', `点到=${named.length}`)
      }
    }
    // 非数值 / NaN / null / 字符串数字 → 一律拒
    const bads = [
      ['relevance=NaN', { relevance: NaN }],
      ['relevance=null', { relevance: null }],
      ['relevance="0.5"', { relevance: '0.5' }],
      ['relevance 缺省 undefined', { relevance: undefined }],
      ['congruence=Infinity', { congruence: Infinity }],
    ]
    const badRes = bads.filter(([, over]) => {
      const r = run(validAppraisal(over))
      return !r || r.ok !== false
    }).map(([n]) => n)
    eqv(badRes.length, 0, 'NaN / null / 字符串 / undefined / Infinity → 全部拒收', badRes.join('; '))

    // agency：枚举三值通过，其余（含数值）一律拒
    const agOk = DOC_APPRAISAL.agency.map((a) => { const r = run(validAppraisal({ agency: a })); return r && r.ok === true })
    ok(agOk.every(Boolean), 'agency ∈ {self,other,circumstance} 三个值全部通过（对照）', fmt(DOC_APPRAISAL.agency))
    const agBad = ['user', 'self ', 'SELF', '', 0.5, null, 1].filter((a) => {
      const r = run(validAppraisal({ agency: a }))
      return !r || r.ok !== false
    }).map(String)
    eqv(agBad.length, 0, 'agency 非枚举（含 0.5 这类数值）→ 拒收（枚举不是数值维）', agBad.join('; '))

    // 双向：多出来的维度必须被拒（不得静默忽略）
    const extraRes = run(validAppraisal({ valence: 0.5 }))
    ok(extraRes && extraRes.ok === false, '出现未登记维度（valence）→ 拒收（多出来的也要管）', fmt(extraRes))

    // 纯函数：不修改调用方对象
    {
      const input = validAppraisal()
      const snapshot = JSON.stringify(input)
      run(input)
      eqv(JSON.stringify(input), snapshot, 'validateAppraisal 不修改入参（纯函数）')
    }
  }
  // 文档要求的错误码必须能在目录里找到（§6.4 EXTRACTION_INVALID）
  {
    const errMod = MODS['errors.js']
    eqv(errMod?.REASON_CODES?.APPRAISAL_INVALID, 'EXTRACTION_INVALID',
      '原因码 APPRAISAL_INVALID 映射到 EXTRACTION_INVALID（§6.4 + §9.3）')
    eqv(errMod?.PUBLIC_CODES?.EXTRACTION_INVALID?.http, 422, 'EXTRACTION_INVALID 的 HTTP 映射（§9.3）')
  }
}

// ════════════════════════════════════════════════════════════════════
// S7 §6.4 intensity 公式与边界
// ════════════════════════════════════════════════════════════════════
section('S7 §6.4 intensity 公式')
{
  ok(DOC_INTENSITY.intensity !== null, '文档解析：intensity 公式的 4 个系数', fmt(DOC_INTENSITY.intensity))
  ok(DOC_INTENSITY.traitGain !== null, '文档解析：trait_gain = 0.7 + 0.6·affect_display', fmt(DOC_INTENSITY.traitGain))
  const COEF = EXPORTS.get('INTENSITY_COEF')?.value
  ok(COEF && typeof COEF === 'object', 'core.INTENSITY_COEF 已导出', typeof COEF)
  if (COEF && DOC_INTENSITY.intensity) {
    allCells([
      ['certaintyBase', COEF.certaintyBase, DOC_INTENSITY.intensity.certaintyBase],
      ['certaintySlope', COEF.certaintySlope, DOC_INTENSITY.intensity.certaintySlope],
      ['selfBase', COEF.selfBase, DOC_INTENSITY.intensity.selfBase],
      ['selfSlope', COEF.selfSlope, DOC_INTENSITY.intensity.selfSlope],
    ], 'INTENSITY_COEF === 文档的 0.4 / 0.6 / 0.5 / 0.5（§6.4）')
  }
  const TG = EXPORTS.get('TRAIT_GAIN')?.value
  if (TG && DOC_INTENSITY.traitGain) {
    allCells([['base', TG.base, DOC_INTENSITY.traitGain.base], ['slope', TG.slope, DOC_INTENSITY.traitGain.slope]],
      'TRAIT_GAIN === 文档的 0.7 / 0.6（§6.4）')
  }

  const f = FN.intensity
  ok(f.fn !== null, 'intensity() 已实现', `来源=${f.file || '未找到'}`)
  if (f.fn) {
    const call = (a, opts = {}) => {
      // 兼容三种写法：intensity({...9维, ...options}) / intensity(appraisal, opts) / intensity({appraisal, ...options})
      const tries = [
        [{ ...a, ...opts }, { ...a, ...opts }],
        [{ ...a, ...opts, appraisal: { ...a } }, { ...a, ...opts, appraisal: { ...a } }],
        [{ ...a }, opts],
      ]
      let lastErr = null
      for (const args of tries) {
        const r = attemptCall(f.fn, ...args)
        if (!r.ok) { lastErr = r.err; continue }
        if (typeof r.value === 'number') return r.value
        if (r.value && typeof r.value.value === 'number') return r.value.value
        if (r.value && typeof r.value.intensity === 'number') return r.value.intensity
      }
      ok(false, 'intensity 的三种入参写法都失败', String(lastErr && lastErr.message))
      return null
    }
    // 精确值（锚定乘子顺序与系数）：0.8·|−0.5|·(0.4+0.6·0.5)·(0.5+0.5·0.4)·(0.7+0.6·0.5)
    {
      const a = { relevance: 0.8, congruence: -0.5, certainty: 0.5, self_involvement: 0.4 }
      const want = docIntensity(a, { affectDisplay: 0.5 })
      const got = call(a, { affectDisplay: 0.5, affect_display: 0.5 })
      eqv(got, want, 'intensity 精确值（relevance=.8 |cong|=.5 cert=.5 self=.4 affect_display=.5）→ 4 位小数级别的唯一解', 1e-9)
      eqv(Number(want.toFixed(6)), 0.196, '该用例的期望值由文档公式手算 = 0.196（§6.4）', 1e-12)
    }
    // 每个乘子取 0 / 1 的等号点
    {
      const cells = []
      const push = (label, a, opts, want) => cells.push([label, call(a, opts), want])
      push('relevance=0 → 0', { relevance: 0, congruence: 1, certainty: 1, self_involvement: 1 }, { affectDisplay: 1 }, 0)
      push('congruence=0 → 0', { relevance: 1, congruence: 0, certainty: 1, self_involvement: 1 }, { affectDisplay: 1 }, 0)
      const base = { relevance: 1, congruence: 1, self_involvement: 0 }
      push('certainty=0 → ×0.4', { ...base, certainty: 0 }, { affectDisplay: 0 }, 1 * 1 * 0.4 * 0.5 * 0.7)
      push('certainty=1 → ×1.0', { ...base, certainty: 1 }, { affectDisplay: 0 }, 1 * 1 * 1.0 * 0.5 * 0.7)
      push('self_involvement=0 → ×0.5', { relevance: 1, congruence: 1, certainty: 1, self_involvement: 0 }, { affectDisplay: 0 }, 1 * 1 * 1 * 0.5 * 0.7)
      push('self_involvement=1 → ×1.0', { relevance: 1, congruence: 1, certainty: 1, self_involvement: 1 }, { affectDisplay: 0 }, 1 * 1 * 1 * 1 * 0.7)
      push('affect_display=0 → ×0.7', { relevance: 1, congruence: 1, certainty: 1, self_involvement: 1 }, { affectDisplay: 0 }, 0.7)
      push('affect_display=1 → ×1.3 后被截断到 1', { relevance: 1, congruence: 1, certainty: 1, self_involvement: 1 }, { affectDisplay: 1 }, 1.0)
      allCells(cells, '四个乘子取 0/1 的等号点 + 截断到 [0,1]（§6.4"intensity 截断到 [0,1]"）', (x, y) => near(x, y, 1e-9))
    }
    // 符号：|congruence| 取绝对值（正负同强度）
    {
      const a = { relevance: 0.9, certainty: 0.8, self_involvement: 0.6 }
      const pos = call({ ...a, congruence: 0.7 }, { affectDisplay: 0 })
      const neg = call({ ...a, congruence: -0.7 }, { affectDisplay: 0 })
      eqv(pos, neg, 'congruence 的符号被 |·| 抹掉：+0.7 与 −0.7 的强度相同（方向只影响冲击向量）', 1e-12)
      const z = call({ ...a, congruence: 0.7, relevance: 0.5 }, { affectDisplay: 0 })
      ok(pos > z, '单调性：relevance 越大强度越大（对照：不是常数/不是查表）', `pos=${pos} z=${z}`)
    }
    // trait_gain 只由 affect_display 驱动（不得叠加其他特质）
    {
      const a = { relevance: 0.9, congruence: 0.6, certainty: 0.7, self_involvement: 0.5 }
      const a1 = call(a, { affectDisplay: 0.5 })
      const a2 = call(a, { affectDisplay: 0.5, warmth: 1, rationality: 0, humor: 0, patience: 0 })
      eqv(a2, a1, 'trait_gain 只由 affect_display 驱动：塞进其他特质不得改变强度（§6.4"不得叠加其他特质"）', 1e-12)
    }
    // 未启用 → trait_gain ≡ 1.0
    {
      const a = { relevance: 0.8, congruence: 0.4, certainty: 0.6, self_involvement: 0.5 }
      const off = call(a, {})
      const want = docIntensity(a, { enabled: false })
      eqv(off, want, 'affect_display 未启用 → trait_gain ≡ 1.0（§6.4）', 1e-9)
    }
    // 值域：任意合法 appraisal 输出 ∈ [0,1]
    {
      const bad = []
      for (const rel of [0, 0.5, 1]) for (const cert of [0, 0.5, 1]) for (const si of [0, 0.5, 1]) for (const ad of [0, 1]) {
        const v = call({ relevance: rel, congruence: 1, certainty: cert, self_involvement: si }, { affectDisplay: ad })
        if (!(typeof v === 'number' && v >= 0 && v <= 1)) bad.push(`rel=${rel},cert=${cert},si=${si},ad=${ad} → ${v}`)
      }
      eqv(bad.length, 0, '任意合法输入 → intensity ∈ [0,1]（聚合 54 组，不依赖"无重复"）', bad.join('; '))
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// S8 §6.4 trait_gain
// ════════════════════════════════════════════════════════════════════
section('S8 §6.4 trait_gain')
{
  const g = FN.traitGain
  ok(g.fn !== null, 'traitGain() 已实现', `来源=${g.file || '未找到'}`)
  if (g.fn) {
    const call = (x) => {
      for (const args of [[x], [{ affectDisplay: x }], [{ affect_display: x }]]) {
        const r = attemptCall(g.fn, ...args)
        if (!r.ok) continue
        if (typeof r.value === 'number') return r.value
        if (r.value && typeof r.value.value === 'number') return r.value.value
        if (r.value && typeof r.value.traitGain === 'number') return r.value.traitGain
      }
      ok(false, 'traitGain 的三种入参写法都失败')
      return null
    }
    if (DOC_INTENSITY.traitGain) {
      const { base, slope } = DOC_INTENSITY.traitGain
      const cells = []
      for (let i = 0; i <= 10; i++) {
        const x = i / 10
        cells.push([`affect_display=${x}`, call(x), base + slope * x])
      }
      allCells(cells, 'trait_gain = 0.7 + 0.6·affect_display（11 点扫描，§6.4）', (a, b) => near(a, b, 1e-9))
      eqv(call(0), 0.7, '下界：affect_display=0 → 0.7')
      eqv(call(1), 1.3, '上界：affect_display=1 → 1.3', 1e-12)
      ok(DOC64Includes('trait_gain = 0.7 + 0.6 · affect_display') || SEC64.includes('[0.7, 1.3]'),
        '文档锚：§6.4 写 trait_gain 的取值区间 [0.7, 1.3]')
    }
    // 未启用 → 1.0；且必须是"缺省"而不是把 0 当成未启用
    eqv(call(undefined), 1.0, 'affect_display 未提供（未启用）→ trait_gain ≡ 1.0（§6.4）')
    eqv(call(null), 1.0, 'affect_display=null → 1.0（未启用，不是 0.7）')
    ok(call(0) !== 1.0, '对照：affect_display=0（已启用但值 0）≠ 未启用（0.7 vs 1.0）', `0→${call(0)}`)
  }
  function DOC64Includes(s) { return SEC64.replace(/\s+/g, ' ').includes(s) }
}

// ════════════════════════════════════════════════════════════════════
// S9 §6.4 12 类情绪 + 12×6 方向表（唯一）
// ════════════════════════════════════════════════════════════════════
section('S9 §6.4 12 类情绪与方向表')
{
  ok(DOC_EMOTIONS.length === 12, '文档解析：§6.4 的 12 类情绪', fmt(DOC_EMOTIONS))
  ok(DOC_AFFECT_DIMS.length === 6, '文档解析：§6.4 的六维状态向量 S = [...]', fmt(DOC_AFFECT_DIMS))
  const rowCount = Object.keys(DOC_DIRS.rows).length
  eqv(rowCount, 12, '文档解析：§6.4 方向表有 12 行（每行 6 列）', fmt(Object.keys(DOC_DIRS.rows)))

  const EMOTIONS = EXPORTS.get('EMOTIONS')?.value
  eqArr(EMOTIONS, DOC_EMOTIONS, 'core.EMOTIONS === §6.4 的 12 类情绪（排序比较+无重复）')
  ok(Object.isFrozen(EMOTIONS), 'EMOTIONS 是冻结视图', `frozen=${Object.isFrozen(EMOTIONS)}`)

  const AFFECT = EXPORTS.get('AFFECT_DIMS')?.value
  eqArr(AFFECT, DOC_AFFECT_DIMS, 'core.AFFECT_DIMS === §6.4 的六维（valence/arousal/stress/curiosity/confidence/social_warmth）')
  ok(Object.isFrozen(AFFECT), 'AFFECT_DIMS 是冻结视图', `frozen=${Object.isFrozen(AFFECT)}`)

  const T = DIRS_EXPORT.value
  ok(T !== null, '方向表已导出（12 情绪 × 6 维）', `候选未命中：EMOTION_DIRECTIONS/EMOTION_EFFECT/AFFECT_DIRECTIONS/EMOTION_IMPACT/DIRECTIONS`)
  if (T) {
    eqArr(Object.keys(T), DOC_EMOTIONS, '方向表的 12 个键 === §6.4 的 12 类情绪（多一个情绪也是红）')
    // 每行恰好 6 维（不许少列、不许混入别的维）
    const rowBad = []
    for (const e of DOC_EMOTIONS) {
      const row = T[e]
      if (!row || typeof row !== 'object') { rowBad.push(`${e} 缺行`); continue }
      const keys = Object.keys(row).sort()
      const want = [...DOC_AFFECT_DIMS].sort()
      if (keys.length !== want.length || keys.some((k, i) => k !== want[i])) rowBad.push(`${e} 的列=${keys.join(',')}`)
    }
    eqv(rowBad.length, 0, '方向表每行恰好 6 列，列名 === AFFECT_DIMS（双向：少列/多列都红）', rowBad.join('; '))
    // 逐格相等（唯一方向表：改一个符号必须红）
    const cells = []
    for (const e of DOC_EMOTIONS) for (const d of DOC_AFFECT_DIMS) {
      cells.push([`${e}.${d}`, normSym(T[e]?.[d]), DOC_DIRS.rows[e]?.[d]])
    }
    eqv(cells.length, 72, '方向表是 12 × 6 = 72 格（完整性）')
    allCells(cells, '方向表逐格 === §6.4（72 格全等；任何一格符号改动都必须红）')
    // 值域：只许 + / − / 0（原始写法，不经规范化）
    const badSym = []
    for (const e of DOC_EMOTIONS) for (const d of DOC_AFFECT_DIMS) {
      const raw = T[e]?.[d]
      if (normSym(raw).startsWith('?')) badSym.push(`${e}.${d}=${fmt(raw)}`)
    }
    eqv(badSym.length, 0, '方向表取值为 + / − / 0（不许出现 0.5、\'+\' 之外的符号）', badSym.join('; '))
    // 唯一方向表：不得存在第二份（结构相同但值不同的表）→ 任何改动都得改这一张
    {
      const dupes = []
      for (const [name, hit] of EXPORTS) {
        if (name === DIRS_EXPORT.name) continue
        const v = hit.value
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue
        const keys = Object.keys(v)
        const covers = DOC_EMOTIONS.filter((e) => keys.includes(e))
        if (covers.length >= 6) dupes.push(`${hit.file}:${name}（覆盖 ${covers.length} 个情绪名）`)
      }
      eqv(dupes.length, 0, '"这是唯一方向表"：不得存在第二份按情绪名组织的方向/效应映射', dupes.join('; '))
    }
    ok(Object.isFrozen(T) || Object.isFrozen(T[DOC_EMOTIONS[0]]), '方向表被冻结（唯一真源不得运行期被改）',
      `frozen行=${Object.isFrozen(T[DOC_EMOTIONS[0]])}`)
  }
  // 文档锚
  ok(SEC64.includes('这是唯一方向表'), '文档锚：§6.4"这是唯一方向表"')
  ok(SEC64.includes('幅值 = `intensity`') || SEC64.includes('幅值 = intensity'), '文档锚：§6.4"幅值 = intensity"')
  // 判定表（12 类情绪怎么判）在 v3.2.6 没写 → 必须"显式声明"，且**有实现就必须有登记**（成对）
  {
    const hasClassifier = FN.classifyEmotion.fn !== null
    const pendingMod = MODS['pending.js']
    const ambPath = path.join(CORE, 'doc-ambiguities.md')
    const ambText = fs.existsSync(ambPath) ? fs.readFileSync(ambPath, 'utf8') : ''
    // 歧义登记条目（按标题匹配，避免把编号写死——编号可重排，"登记过没登记"不可糊）
    const ambEntries = [...ambText.matchAll(/^#{2,4}\s*(A\d+)\s*[.、]\s*([^\n]*)/gm)]
      .map((m) => ({ id: m[1], title: m[2].trim() }))
    const declared = ambEntries.filter((e) => /判定/.test(e.title) || /情绪/.test(e.title))
    const pendingDecl = (pendingMod?.PENDING_IMPLEMENTATIONS || []).some((p) => /判定表/.test(String(p.item)))
    ok(hasClassifier || declared.length > 0 || pendingDecl,
      '12 类情绪的**判定规则**（§6.4 写"判定表同 v3"，v3.2.6 未收录）→ 要么已实现，要么显式声明未决',
      `classifier=${FN.classifyEmotion.name || '无'} 歧义登记=${fmt(declared.map((e) => e.id))} pending=${pendingDecl}`)
    if (hasClassifier) {
      // 成对：函数存在 ⇔ 登记存在。否则"删掉登记"也能过 → 声明与实现各自漂移
      ok(declared.length >= 1,
        'classifyEmotion 已实现 → doc-ambiguities.md 必须有一条对应的判定规则登记（成对；删掉登记即红）',
        `已登记条目=${fmt(ambEntries.map((e) => e.id))}（emotion.js 注释称登记在 A13）`)
      const a = validAppraisal()
      const r1 = safe('classifyEmotion 不得抛异常', () => FN.classifyEmotion.fn({ ...a }))
      const r2 = safe('classifyEmotion 不得抛异常', () => FN.classifyEmotion.fn({ ...a }))
      const e1 = pickEmotion(r1)
      const e2 = pickEmotion(r2)
      ok(DOC_EMOTIONS.includes(e1), 'classifyEmotion 的输出 ∈ 12 类情绪', fmt(e1))
      eqv(e2, e1, 'classifyEmotion 是纯函数：同输入同输出（不得读墙钟/随机）', `${fmt(e1)} vs ${fmt(e2)}`)
      const g0 = safe('classifyEmotion(affect_display=0)', () => FN.classifyEmotion.fn({ ...a, affectDisplay: 0 }))
      const g1 = safe('classifyEmotion(affect_display=1)', () => FN.classifyEmotion.fn({ ...a, affectDisplay: 1 }))
      eqv(pickEmotion(g1), pickEmotion(g0), 'trait_gain 只放大/缩小强度，不影响情绪种类判定（§6.4）')
    }
    // 反向成对：登记存在 ⇒ 导出必须存在（否则 A13 成了空头支票）
    {
      const head = ambText.match(/^#{2,4}\s*A13\b[^\n]*/m)
      const hasA13 = !!head
      const start = hasA13 ? ambText.indexOf(head[0]) : -1
      const rest = hasA13 ? ambText.slice(start + head[0].length) : ''
      const endRel = rest.search(/^#{2,4}\s/m)
      const body = endRel < 0 ? rest : rest.slice(0, endRel)
      ok(!hasA13 || FN.classifyEmotion.fn !== null,
        '反向成对：A13 已登记 ⇒ classifyEmotion 必须真的导出（保留登记却删导出 → 红）',
        `A13=${hasA13} classifier=${FN.classifyEmotion.name || '未找到'}`)
      if (hasA13) {
        // 「登记里提到的符号必须真实存在」——**从正文反推**，不靠候选清单：
        //   · `foo(` / `foo(` 形态 → 函数名
        //   · `NAME` 形态（整段就是一个标识符）→ 常量/函数名
        // 只有语言内建与文档自己定义的**数据字段名**可豁免（否则改个名字就能变成空头支票）
        const callSym = [...body.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)].map((m) => m[1])
        const bareSym = [...body.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1])
        const mentioned = [...new Set([...callSym, ...bareSym])]
        // 豁免集**从文档反推**：语言内建 + §6.4 九维/六维/12 情绪/agency 取值 + §9.1 的入出参字段名。
        // 判据里不再手写业务名字——写宽就必须改文档解析，而文档解析另有断言盯着。
        const EXEMPT = new Set([
          // 语言内建 / 标准库（与文档无关，只能硬编码）
          'sign', 'abs', 'clamp', 'Math', 'JSON', 'Object', 'Array', 'Number', 'String', 'Boolean',
          'Date', 'Promise', 'Set', 'Map', 'Infinity', 'NaN',
          // 文档自己定义的字段名（全部来自解析，不手写）
          ...DOC_APPRAISAL.names, ...(DOC_APPRAISAL.agency || []),
          ...DOC_AFFECT_DIMS, ...DOC_EMOTIONS, ...DOC_APPRAISE_FIELDS,
        ])
        const unresolved = mentioned.filter((s) => !EXEMPT.has(s) && !EXPORTS.has(s))
        eqv(unresolved.length, 0,
          'A13 正文提到的每个符号都必须能在 core 里解析到（从正文反推；改个名字就红）',
          `提到=${mentioned.join(',')} 未解析=${unresolved.join(',')}`)
        const files = [...new Set([...body.matchAll(/([A-Za-z0-9_-]+\.js)/g)].map((x) => x[1]))]
        const missFile = files.filter((f) => !CORE_FILES.includes(f))
        eqv(missFile.length, 0, 'A13 正文提到的 core 文件必须存在', `提到=${files.join(',')} 缺=${missFile.join(',')}`)
        // 归属校验：正文点名的文件必须**真的导出**它提到的符号（挂到随便一个存在的文件上不算）
        {
          const attrSymbols = mentioned.filter((s) => !EXEMPT.has(s))
          const providerOf = (s) => files.filter((f) => {
            const ns = MODS[f]
            return ns && Object.hasOwn(ns, s)
          })
          const orphan = attrSymbols.filter((s) => providerOf(s).length === 0)
          eqv(orphan.length, 0,
            'A13 点名的文件必须真的导出它提到的符号（文件名-符号归属校验）',
            `符号=${attrSymbols.join(',')} 点名文件=${files.join(',')} 无归属=${orphan.join(',')}`)
          if (attrSymbols.length) {
            ok(files.length > 0, '前置：正文提到了实现符号，就必须点名它所属的文件（否则归属无从校验）',
              `符号=${attrSymbols.join(',')}`)
          }
        }
      }
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// S10 §6.4 六维状态 + PAD 派生（不单独存储）
// ════════════════════════════════════════════════════════════════════
section('S10 §6.4 六维状态与 PAD')
{
  ok(DOC_PAD !== null, '文档解析：D = clamp01(0.5 + 0.5·confidence − 0.5·stress)', fmt(DOC_PAD))
  ok(SEC64.includes('PAD 不单独存储') || SEC64.includes('**PAD 不单独存储**'), '文档锚：§6.4"PAD 不单独存储"')
  ok(SEC64.includes('不作为状态更新输入'), '文档锚：§6.4"PAD … 不作为状态更新输入"')
  ok(SEC64.includes('不得出现两份') || SEC64.includes('各自更新'), '文档锚：§6.4"不得出现两份 valence/arousal 各自更新"')

  const PD = EXPORTS.get('PAD_DERIVE')?.value
  if (PD && DOC_PAD) {
    allCells([
      ['dominanceBase', PD.dominanceBase, DOC_PAD.base],
      ['confidenceWeight', PD.confidenceWeight, DOC_PAD.confidenceWeight],
      ['stressWeight', PD.stressWeight, DOC_PAD.stressWeight],
    ], 'PAD_DERIVE 系数 === §6.4 的 0.5 / 0.5 / 0.5')
  }
  // 参数：β / ΔS_max / 迟滞 / 破门 / baseline 六维（§11 emotion 行）
  {
    const E = getParam('emotion')
    ok(E && typeof E === 'object', '参数 emotion 已登记（§11）', fmt(E))
    if (E) {
      const p = DOC_EMOTION_PARAMS
      allCells([
        ['beta', E.beta, p.beta],
        ['deltaSMax', E.deltaSMax, p.deltaSMax],
        ['hysteresisFactor', E.hysteresisFactor, p.hysteresis],
        ['breakThrough', E.breakThrough, p.breakthrough],
      ], '参数 emotion 的 β / ΔS_max / 迟滞 / 破门 === §11（1.0 / 1.0 / 1.3 / 0.35）')
      const bl = E.baseline && typeof E.baseline === 'object' ? E.baseline : null
      eqArr(bl ? Object.keys(bl) : null, DOC_AFFECT_DIMS, 'emotion.baseline 的 6 个键 === §6.4 六维（不多不少）')
      if (bl) allCells(DOC_AFFECT_DIMS.map((d) => [d, bl[d], p.baseline[d]]),
        'emotion.baseline 的 6 个值 === §11（valence .65 / arousal .40 / stress .15 / curiosity .80 / confidence .75 / social_warmth .85）')
      const badR = bl ? Object.entries(bl).filter(([, v]) => !(typeof v === 'number' && v >= 0 && v <= 1)).map(([k]) => k) : []
      eqv(badR.length, 0, 'baseline 六维 ∈ [0,1]（§6.4 值域）', badR.join('|'))
    }
  }
  // PAD 派生：纯函数
  {
    const f = FN.derivePAD
    ok(f.fn !== null, 'derivePAD() 已实现（PAD 是派生视图，每次由六维算）', `来源=${f.file || '未找到'}`)
    if (f.fn && DOC_PAD) {
      const call = (over) => {
        const st = stateObj(over)
        for (const args of [[st], [DOC_AFFECT_DIMS.map((d) => st[d])]]) {
          const r = attemptCall(f.fn, ...args)
          if (!r.ok) continue
          const pad = pickPAD(r.value)
          if (pad) return pad
        }
        return null
      }
      const formula = (st) => DOC_PAD.base + DOC_PAD.confidenceWeight * st.confidence - DOC_PAD.stressWeight * st.stress
      // 等号点
      const cases = [
        [{ confidence: 0, stress: 0 }, 0.5],
        [{ confidence: 0, stress: 1 }, 0.0],
        [{ confidence: 1, stress: 1 }, 0.5],
        [{ confidence: 1, stress: 0 }, 1.0],
        [{ confidence: 0.75, stress: 0.15 }, 0.8],   // baseline → 0.5+0.375−0.075
      ]
      allCells(cases.map(([o, want], i) => [`case${i}`, call(o)?.D, want]),
        'D = 0.5 + 0.5·confidence − 0.5·stress 的等号点（含 baseline → 0.8）', (a, b) => near(a, b, 1e-9))
      // P = valence, A = arousal（不含任何附加变换）
      const pad = call({ valence: 0.23, arousal: 0.77, confidence: 0.6, stress: 0.2 })
      ok(pad && near(pad.P, 0.23), 'P = valence（直接取，不做变换）', fmt(pad))
      ok(pad && near(pad.A, 0.77), 'A = arousal（直接取，不做变换）', fmt(pad))
      // 全量扫描：D 必须落在 [0,1] 且严格等于公式
      const bad = []
      const badRange = []
      for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
        const st = { confidence: i / 10, stress: j / 10 }
        const got = call(st)
        const want = formula(stateObj(st))
        if (!got) { bad.push(`conf=${st.confidence},stress=${st.stress} 无输出`); continue }
        if (!near(got.D, want, 1e-9)) bad.push(`conf=${st.confidence},stress=${st.stress}: ${got.D}≠${want}`)
        if (!(got.D >= 0 && got.D <= 1)) badRange.push(`conf=${st.confidence},stress=${st.stress} → ${got.D}`)
      }
      eqv(bad.length, 0, 'D 公式在 11×11 网格上逐点成立（聚合比较）', bad.slice(0, 8).join('; '))
      eqv(badRange.length, 0, 'D ∈ [0,1]（clamp01 生效）', badRange.slice(0, 8).join('; '))
      // 纯函数：不得修改入参
      const st = stateObj()
      const snap = JSON.stringify(st)
      safe('derivePAD 纯函数检查', () => f.fn(st))
      eqv(JSON.stringify(st), snap, 'derivePAD 不修改入参（纯派生视图）')
    }
  }
  // PAD 不落库：任何表都不得有 dominance/PAD 列
  {
    const db = newDb()
    const tables = tableRows(db, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name)
    const bad = []
    for (const t of tables) {
      for (const c of colsOf(db, t)) {
        if (/^(dominance|pad|p_a_d)$/i.test(c) || /dominance/i.test(c)) bad.push(`${t}.${c}`)
      }
    }
    eqv(bad.length, 0, 'PAD 不单独存储：全库不得出现 dominance / PAD 列', bad.join('; '))
    // state_kv 必须是 k/v 形态（六维以键值对存，不是各开一列）
    const kv = colsOf(db, 'state_kv')
    const badKv = kv.filter((c) => /valence|arousal|confidence|stress|curiosity|warmth|dominance/i.test(c))
    eqv(badKv.length, 0, 'state_kv 不得为六维各开一列（六维持久化在 k/v 行里，PAD 无列可存）', `实际列=${kv.join(',')}`)
    ok(kv.includes('k') && kv.includes('v'), 'state_kv 具备 k / v 两列（§6.4"持久化在 state_kv"）', kv.join(','))
    db.close()
  }
}

// ════════════════════════════════════════════════════════════════════
// S11 §6.4 状态更新：S ← S_target + (S − S_target)·2^(−Δt/h) + β·E，逐维截断
// ════════════════════════════════════════════════════════════════════
section('S11 §6.4 状态更新公式')
{
  ok(SEC64.includes('2^(−Δt/h') || SEC64.includes('2^(-Δt/h'), '文档锚：§6.4 的衰减项 2^(−Δt/h_dim)')
  ok(SEC64.includes('逐维截断'), '文档锚：§6.4"|ΔS| ≤ ΔS_max … 逐维截断"')
  ok(SEC64.includes('方向由情绪种类决定') && (SEC64.includes('幅值 = `intensity`') || SEC64.includes('幅值 = intensity')),
    '文档锚：§6.4"E = 冲击向量，方向由情绪种类决定，幅值 = intensity"')

  const f = FN.applyEmotion
  ok(f.fn !== null, 'applyEmotion() 已实现（状态更新的唯一入口）', `来源=${f.file || '未找到'}`)
  if (f.fn) {
    const HALF = resolveData(['AFFECT_HALF_LIFE', 'AFFECT_DECAY_H', 'DIM_HALF_LIFE', 'AFFECT_H', 'AFFECT_DECAY_DIMS'])
    // 声明必须有行为锚：h_dim 文档没给值 → 实现必须显式声明，且公式用它
    ok(HALF.value !== null, 'per-dim 半衰期表已显式声明（§6.4 用了 h_dim 但没给值 → 必须声明）',
      `候选未命中：AFFECT_HALF_LIFE/AFFECT_DECAY_H/DIM_HALF_LIFE/AFFECT_H/AFFECT_DECAY_DIMS`)
    if (HALF.value) {
      eqArr(Object.keys(HALF.value), DOC_AFFECT_DIMS, '半衰期表的 6 个键 === 六维（多一维少一维都红）')
      const badH = Object.entries(HALF.value).filter(([, v]) => !(typeof v === 'number' && Number.isFinite(v) && v > 0)).map(([k, v]) => `${k}=${v}`)
      eqv(badH.length, 0, 'h_dim 全为有限正数（h ≤ 0 会让衰减变成增强）', badH.join('; '))
    }
    const H = HALF.value || {}
    const beta = getParam('emotion')?.beta ?? DOC_EMOTION_PARAMS.beta ?? 1.0
    /** 静默调用 + 取状态（一处的错由聚合断言负责记一条，不刷屏） */
    const tryApply = (payload) => pickState(attemptCall(() => callApply(payload)).value)

    // 1) Δt = 0 且 E = 0 → 状态不变
    {
      const st = stateObj({ valence: 0.9, stress: 0.1 })
      const got = pickState(tryApply({ state: st, target: stateObj({ valence: 0.2, stress: 0.8 }), emotion: null, intensity: 0, dt: 0, halfLife: H }))
      ok(got && DOC_AFFECT_DIMS.every((d) => near(got[d], st[d], 1e-12)),
        'Δt=0 且 intensity=0 → 六维不变（公式的等号点）', fmt(got))
    }
    // 2) 冲击向量：幅值 = intensity，方向 = 文档方向表（逐维 ±, 0 不动）
    {
      const st = stateObj()
      const target = stateObj()
      const bad = []
      let total = 0
      for (const e of DOC_EMOTIONS) {
        const I = 0.2
        const got = pickState(tryApply({ state: st, target, emotion: e, intensity: I, dt: 0, halfLife: H }))
        const want = docE(e)
        if (!got) { bad.push(`${e} 无输出`); continue }
        for (const d of DOC_AFFECT_DIMS) {
          total++
          const expect = 0.5 + beta * want[d] * I
          if (!near(got[d], expect, 1e-9)) bad.push(`${e}.${d}: ${got[d]}≠${expect}（方向 ${want[d]}）`)
        }
      }
      eqv(total, 72, '冲击向量覆盖 12 情绪 × 6 维 = 72 格')
      eqv(bad.length, 0, 'E 的方向逐维 === 方向表，幅值 === intensity·β（表不是装饰：改一个符号这里就红）', bad.slice(0, 10).join('; '))
    }
    // 3) 衰减项：S 向 S_target 靠拢，且严格符合 2^(−Δt/h_dim)
    {
      const cases = [
        { dt: 0.5, S: { valence: 0.9 }, target: { valence: 0.1 } },
        { dt: 2, S: { arousal: 0.05 }, target: { arousal: 0.95 } },
        { dt: 7.5, S: { stress: 0.99 }, target: { stress: 0.01 } },
      ]
      const bad = []
      for (const c of cases) {
        const st = stateObj(c.S)
        const tg = stateObj(c.target)
        const got = pickState(tryApply({ state: st, target: tg, emotion: null, intensity: 0, dt: c.dt, halfLife: H }))
        if (!got) { bad.push(`dt=${c.dt} 无输出`); continue }
        for (const d of DOC_AFFECT_DIMS) {
          const h = H[d]
          const expect = Number.isFinite(h) && h > 0 ? tg[d] + (st[d] - tg[d]) * Math.pow(2, -c.dt / h) : tg[d]
          if (!near(got[d], expect, 1e-9)) bad.push(`dt=${c.dt}.${d}: ${got[d]}≠${expect}`)
        }
      }
      eqv(bad.length, 0, '衰减项逐维 === S_target + (S−S_target)·2^(−Δt/h_dim)（用实现声明的 h）', bad.slice(0, 10).join('; '))
      // 单调性 + 收敛（对照：不是"直接置为 baseline"，也不是"不动"）
      const st = stateObj({ valence: 1 })
      const tg = stateObj({ valence: 0 })
      const at = (dt) => pickState(tryApply({ state: st, target: tg, emotion: null, intensity: 0, dt, halfLife: H }))
      const d0 = at(0), d1 = at(1), d2 = at(10)
      const dist = (s) => (s ? Math.abs(s.valence - 0) : NaN)
      ok(d0 && d1 && d2 && dist(d0) >= dist(d1) - 1e-12 && dist(d1) > dist(d2) - 1e-12 && dist(d1) >= dist(d2),
        'Δt 越大越靠近 S_target（单调收敛）', `d0=${dist(d0)} d1=${dist(d1)} d10=${dist(d2)}`)
      ok(dist(d1) < 0.999, '对照：Δt>0 确实发生了衰减（不是原地不动）', `dist=${dist(d1)}`)
    }
    // 4) 衰减与冲击**同时发生**时 E 的位置（E4-02）
    //    正确：S_target + (S + E − S_target)·f     错误：S_target + (S − S_target)·f + E
    //    两者之差 = E·(1−f)，只在 dt>0 且 E≠0 时可观测 —— 故本用例必须同时满足这两个条件。
    //    夹具刻意远离 [0,1] 边界，让 clamp 不掩盖差值（否则等价于没测）。
    {
      const I = 0.2
      const dt = 6
      const bad = []
      const discriminable = []
      const strong = []
      const pairs = [
        ['S=S_target', stateObj(), stateObj()],
        ['S≠S_target', stateObj({ valence: 0.8, arousal: 0.3, stress: 0.2, curiosity: 0.9, confidence: 0.4, social_warmth: 0.7 }),
          stateObj({ valence: 0.2, arousal: 0.7, stress: 0.6, curiosity: 0.1, confidence: 0.8, social_warmth: 0.3 })],
      ]
      for (const [tag, st, tg] of pairs) {
        const got = pickState(tryApply({ state: st, target: tg, emotion: 'joy', intensity: I, dt, halfLife: H }))
        if (!got) { bad.push(`${tag} 无输出`); continue }
        for (const d of DOC_AFFECT_DIMS) {
          const h = Number(H[d])
          const f = Number.isFinite(h) && h > 0 ? Math.pow(2, -dt / h) : 1
          const E = docE('joy')[d] * I * beta
          const want = Math.min(1, Math.max(0, tg[d] + (st[d] + E - tg[d]) * f))
          const wrong = Math.min(1, Math.max(0, tg[d] + (st[d] - tg[d]) * f + E))
          if (!near(got[d], want, 1e-9)) bad.push(`${tag}.${d}: ${got[d]}≠${want}（错误读法会得 ${wrong.toFixed(6)}）`)
          if (Math.abs(want - wrong) > 1e-6) discriminable.push(`${tag}.${d}`)
          // 差值太小会被"1e-2 级容差"漏掉 → 显式要求若干格差值 > 1e-3
          if (Math.abs(want - wrong) > 1e-3) strong.push(`${tag}.${d}=${Math.abs(want - wrong).toFixed(4)}`)
        }
      }
      eqv(bad.length, 0, 'E4-02：衰减与冲击同时发生 → S_target + (S + E − S_target)·2^(−Δt/h)（E 在衰减**之前**加入）', bad.slice(0, 10).join('; '))
      ok(discriminable.length >= 8,
        '前置：至少 8 格上"先加 E"与"后加 E"的期望值不同（否则上一条不可区分）', `可区分格=${discriminable.length}`)
      ok(strong.length >= 6,
        '前置：至少 6 格的差值 > 1e-3（弱冲击 + 短 Δt 会把差值压到 1e-3 量级，容差一大就漏）',
        `强差格=${strong.join(',')}`)
      // 差分形式：S=S_target 时，decayed 必须比"不衰减"少 E·(1−f)
      {
        const st = stateObj(), tg = stateObj()
        const noDecay = pickState(tryApply({ state: st, target: tg, emotion: 'joy', intensity: I, dt: 0, halfLife: H }))
        const decayed = pickState(tryApply({ state: st, target: tg, emotion: 'joy', intensity: I, dt, halfLife: H }))
        const diff = []
        for (const d of DOC_AFFECT_DIMS) {
          const h = Number(H[d])
          const f = Number.isFinite(h) && h > 0 ? Math.pow(2, -dt / h) : 1
          const E = docE('joy')[d] * I * beta
          if (!noDecay || !decayed) { diff.push(`${d} 无输出`); continue }
          if (!near(decayed[d], noDecay[d] - E * (1 - f), 1e-9)) {
            diff.push(`${d}: decayed=${decayed[d]} ≠ noDecay−E(1−f)=${noDecay[d] - E * (1 - f)}`)
          }
        }
        eqv(diff.length, 0, 'E4-02 的差分形式：decayed === noDecay − E·(1−f)（f = 2^(−Δt/h)）', diff.join('; '))
      }
    }
    // 5) 越界输入也必须被夹住（"|ΔS| ≤ ΔS_max 与 [0,1] 截断等价"的前提）
    {
      const wild = { valence: 2, arousal: -1, stress: 5, curiosity: -3, confidence: 1.4, social_warmth: -0.2 }
      const out = pickState(tryApply({ state: wild, target: wild, emotion: 'joy', intensity: 1, dt: 0, halfLife: H }))
      ok(out && DOC_AFFECT_DIMS.every((d) => typeof out[d] === 'number' && out[d] >= 0 && out[d] <= 1),
        '六维状态恒在 [0,1]：越界输入（2 / −1 / 5 / −3 / 1.4 / −0.2）必须被夹住', fmt(out))
    }
    // 6) 六维值域 [0,1]：极端输入也不许越界
    {
      const bad = []
      for (const S of [0, 0.5, 1]) for (const T of [0, 0.5, 1]) for (const e of DOC_EMOTIONS) for (const I of [0, 1]) {
        const got = pickState(tryApply({
          state: stateObj({ valence: S, arousal: S, stress: S, curiosity: S, confidence: S, social_warmth: S }),
          target: stateObj({ valence: T, arousal: T, stress: T, curiosity: T, confidence: T, social_warmth: T }),
          emotion: e, intensity: I, dt: 3, halfLife: H,
        }))
        if (!got) { bad.push(`S=${S},T=${T},${e},I=${I} 无输出`); continue }
        for (const d of DOC_AFFECT_DIMS) if (!(typeof got[d] === 'number' && got[d] >= 0 && got[d] <= 1)) bad.push(`S=${S},T=${T},${e},I=${I}.${d}=${got[d]}`)
      }
      eqv(bad.length, 0, '任意输入 → 六维 ∈ [0,1]（聚合 216 组；|ΔS| ≤ ΔS_max 与 [0,1] 在本工况下不可区分，故只断言可观测部分）', bad.slice(0, 8).join('; '))
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// S12 §6.4 四闸：迟滞 / 破门（破门优先于迟滞）/ 安全闸
// ════════════════════════════════════════════════════════════════════
section('S12 §6.4 四闸')
{
  ok(/新强度\s*>\s*当前\s*×\s*1\.3/.test(SEC64) || SEC64.replace(/\s/g, '').includes('新强度>当前×1.3'),
    '文档锚：§6.4 迟滞用的是严格 ">"（新强度 > 当前 × 1.3）')
  ok(/①\s*限幅/.test(SEC64) && /②\s*迟滞/.test(SEC64) && /③\s*破门/.test(SEC64) && /④\s*安全闸/.test(SEC64), '文档锚：四闸编号与名称 ①限幅 ②迟滞 ③破门 ④安全闸')
  ok(SEC64.includes('破门优先于迟滞'), '文档锚：§6.4"破门优先于迟滞"')

  const HY = DOC_EMOTION_PARAMS.hysteresis ?? 1.3
  const BT = DOC_EMOTION_PARAMS.breakthrough ?? 0.35
  const f = FN.dominantNext
  ok(f.fn !== null, 'dominantNext() 已实现（主导情绪的闸门判定）', `来源=${f.file || '未找到'}`)
  if (f.fn) {
    const call = (current, candidate, safety) => {
      const p = {
        current: current ? { ...current } : null,
        prev: current ? { ...current } : null,
        candidate: { ...candidate },
        next: { ...candidate },
        ...(safety === 'block' ? SAFE_KEYS_BLOCK : safety === 'allow' ? SAFE_KEYS_ALLOW : {}),
      }
      const r = safe('dominantNext 不得抛异常', () => f.fn(p, p))
      return { emotion: pickEmotion(r), reason: r && (r.gate ?? r.reason ?? r.rule ?? r.by ?? null), raw: r }
    }
    const val = (e) => { const r = DOC_DIRS.rows[e]; return r ? r[DOC_AFFECT_DIMS[0]] : '?' }
    const c = (emotion, intensity) => ({ emotion, intensity, valence: val(emotion) })

    // 1) 无主导情绪 → 直接采纳（对照）
    const init = call(null, c('joy', 0.2))
    eqv(init.emotion, 'joy', '当前无主导情绪 → 采纳候选（初始态）')

    // 2) 迟滞：同效价、强度未超过 当前×1.3 → 保持
    const cur = c('joy', 0.5)                     // 阈值 = 0.65
    const below = call(cur, c('interest', 0.5 * HY * 0.999))
    eqv(below.emotion, 'joy', `迟滞：新强度 = 当前×1.3×0.999（同效价）→ 不覆盖（当前 joy ${cur.intensity}）`)
    const above = call(cur, c('interest', 0.5 * HY * 1.001))
    eqv(above.emotion, 'interest', '迟滞：新强度刚超过 当前×1.3 → 覆盖（对照：不是永不覆盖）')

    // 3) 破门：反效价 + 强度 ≥ 0.35 → 强制覆盖，且**优先于迟滞**
    const strong = c('joy', 0.9)                  // 迟滞阈 1.17 → 不可达
    const bt = call(strong, { ...c('sadness', BT + 0.0001), valence: val('sadness') })
    eqv(bt.emotion, 'sadness', '破门：反效价 且 强度 ≥ 0.35 → 覆盖（即使迟滞阈不可达）')
    ok(bt.emotion === 'sadness' && val('joy') !== val('sadness'), '破门优先于迟滞（被骂了还在笑是 bug）', `joy=${val('joy')} sadness=${val('sadness')}`)
    const btBelow = call(strong, c('sadness', BT - 0.0001))
    eqv(btBelow.emotion, 'joy', '破门边界：强度 = 0.35 − ε 且迟滞不放行 → 保持（"≥0.35 含等号"的下侧）')
    // 3b) 破门要求"反效价"：同效价 + 强度 0.35 不得破门
    const samePolarity = call(strong, c('interest', BT + 0.0001))
    eqv(samePolarity.emotion, 'joy', '破门要求反效价：同效价（joy→interest）强度 0.35 不破门')
    // 3c) valence 为 0 的候选不算反效价
    const zero = call(strong, c('surprise', BT + 0.0001))
    eqv(zero.emotion, 'joy', "破门要求反效价：候选效价为 '0'（surprise）不算反效价")
    // 3d) 破门与迟滞走了不同的闸（reason 必须能区分，否则等于没有两道闸）
    ok(bt.reason !== null && bt.reason !== undefined, '破门路径带有可区分的判定原因字段（gate/reason）', fmt(bt.reason))
    ok(String(bt.reason) !== String(above.reason), '破门与迟滞的原因字段不同（同一 catch-all 不算两道闸）',
      `breakthrough=${fmt(bt.reason)} hysteresis=${fmt(above.reason)}`)

    // 4) 安全闸 ④：任何情况（含破门）不得越过
    const vetoed = call(strong, c('sadness', 1), 'block')
    eqv(vetoed.emotion, 'joy', '④ 安全闸：安全否决时，破门也不得覆盖主导情绪（破门同样受 ④ 约束）')
    const allowed = call(strong, c('sadness', 1), 'allow')
    eqv(allowed.emotion, 'sadness', '④ 安全闸放行时同一输入正常覆盖（对照：否决分支不是因为"永远不覆盖"）')
    // 5) 边界：恰好等于 当前×1.3 时不覆盖（文档写 > 而非 ≥）
    {
      const exactly = call(cur, c('interest', 0.5 * HY))
      eqv(exactly.emotion, 'joy', '迟滞用的是严格 ">"：新强度 === 当前×1.3 → 不覆盖（等号点）')
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// S13 §9.1 self.appraise 管线：状态落库 / 幂等 / 错误码 / 时间来自载荷
// ════════════════════════════════════════════════════════════════════
section('S13 §6.4 + §9.1 appraise 管线')
{
  ok(SEC64.includes('模型只能提交 `appraisal + evidence_refs`') || SEC64.includes('模型只能提交'), '文档锚：§6.4"模型只能提交 appraisal + evidence_refs，增量由引擎算"')
  ok(DOC.includes('self.appraise'), '文档锚：§9.1 的 self.appraise(event) → {emotion, intensity}')
  ok(DOC.includes('同 key 不重复施加情绪增量'), '文档锚：§9.1"self.appraise 同 key 不重复施加情绪增量"')

  const A = FN.appraise
  ok(A.fn !== null, 'appraise() 已实现（self.appraise）', `来源=${A.file || '未找到'}`)

  const seedState = (db) => {
    const bl = getParam('emotion')?.baseline || DOC_EMOTION_PARAMS.baseline
    const at = AT
    for (const d of DOC_AFFECT_DIMS) {
      db.prepare('INSERT OR REPLACE INTO state_kv (k, v, updated_at) VALUES (?,?,?)').run(d, String(bl[d]), at)
    }
  }
  const readState = (db) => {
    const rows = tableRows(db, 'SELECT k, v FROM state_kv')
    const out = {}
    for (const r of rows) {
      if (!DOC_AFFECT_DIMS.includes(r.k)) continue
      const n = Number(r.v)
      if (Number.isFinite(n)) out[r.k] = n
      else { try { const j = JSON.parse(r.v); if (typeof j === 'number') out[r.k] = j } catch { /* 非数值 → 记为 NaN */ } }
    }
    return out
  }
  const callAppraise = (db, over) => {
    const p = {
      appraisal: validAppraisal(over.appraisal),
      evidenceRefs: over.evidenceRefs ?? ['ev_1'],
      at: over.at ?? AT, timestamp: over.at ?? AT, now: over.at ?? AT,
      idempotencyKey: over.key ?? 'k1', idempotency_key: over.key ?? 'k1',
      affectDisplay: over.affectDisplay, affect_display: over.affectDisplay,
    }
    // 只在调用方显式要求时才带上 emotion（用于"后门不存在"的反证）
    if (over.emotion !== undefined) p.emotion = over.emotion
    return A.fn(db, p)
  }

  // 1) 状态必须持久化在 state_kv 的六维键上（文档"持久化在 state_kv"）
  if (A.fn) {
    const db = newDb()
    seedState(db)
    const before = readState(db)
    eqv(Object.keys(before).length, 6, '种子：state_kv 里六维各一行（键名 = 六维名）', fmt(before))
    const r = safe('appraise 合法调用不得抛异常', () => callAppraise(db, { affectDisplay: 0.5 }))
    const emo = pickEmotion(r)
    ok(DOC_EMOTIONS.includes(emo), 'appraise 返回的 emotion ∈ 12 类情绪（§9.1 出参 {emotion,intensity}）', fmt(r))
    const wantI = docIntensity(validAppraisal(), { affectDisplay: 0.5 })
    const gotI = r && typeof r.intensity === 'number' ? r.intensity : (r?.data?.intensity ?? null)
    eqv(gotI, wantI, 'appraise 返回的 intensity === 纯函数 intensity() 的值（管线不另算一套公式）', 1e-9)
    const after = readState(db)
    eqv(Object.keys(after).length, 6, '调用后 state_kv 仍是六维 6 行（不多出 pad/dominance 行）', fmt(Object.keys(after)))
    ok(DOC_AFFECT_DIMS.some((d) => !near(after[d], before[d], 1e-12)),
      '调用后六维至少有一维真的变了（增量由引擎施加，不是空转）', `before=${fmt(before)} after=${fmt(after)}`)
    const inRange = DOC_AFFECT_DIMS.every((d) => after[d] >= 0 && after[d] <= 1)
    ok(inRange, '落库六维 ∈ [0,1]', fmt(after))
    // 2) 幂等：同 key 同内容 → 不重复施加
    const after1 = { ...readState(db) }
    const r2 = safe('appraise 第二次调用不得抛异常', () => callAppraise(db, { affectDisplay: 0.5 }))
    eqv(pickEmotion(r2), emo, '同 key 重复请求 → 返回首次的 emotion（§9.1）')
    const after2 = readState(db)
    const drift = DOC_AFFECT_DIMS.filter((d) => !near(after2[d], after1[d], 1e-12))
    eqv(drift.length, 0, '同 key 同内容 → 不重复施加情绪增量（幂等，§9.1）', `漂移维=${drift.join('|')}`)
    // 3) 幂等键复用但内容不同 → VERSION_CONFLICT（不静默覆盖）
    let err = null
    try { callAppraise(db, { affectDisplay: 0.5, appraisal: { relevance: 0.9 } }) } catch (e) { err = e }
    eqv(err?.code, 'VERSION_CONFLICT', '同 key 不同内容 → VERSION_CONFLICT（§9.1"不静默覆盖"）', `${err?.code} ${err?.message || ''}`)
    const after3 = readState(db)
    eqv(DOC_AFFECT_DIMS.filter((d) => !near(after3[d], after2[d], 1e-12)).length, 0,
      '冲突请求不得改动状态', fmt(after3))
    // 4) 不同 key 同内容 → 确实重复施加（对照：幂等不是"永不写"）
    const r4 = safe('appraise(新 key) 不得抛异常', () => callAppraise(db, { affectDisplay: 0.5, key: 'k2' }))
    const after4 = readState(db)
    const moved = DOC_AFFECT_DIMS.filter((d) => !near(after4[d], after3[d], 1e-12))
    ok(moved.length > 0, '不同 key 同内容 → 允许再次施加（对照：幂等键不是全局只写一次）', `变化维=${moved.join('|')} r=${fmt(r4)}`)
    // 5) 非法 appraisal → EXTRACTION_INVALID 整条拒收，且**状态与事件都不动**
    {
      const db2 = newDb()
      seedState(db2)
      const s0 = readState(db2)
      const ev0 = tableRows(db2, 'SELECT count(*) c FROM affect_events')[0]?.c ?? 0
      let e1 = null
      try { callAppraise(db2, { appraisal: { relevance: 1.5 } }) } catch (e) { e1 = e }
      eqv(e1?.code, 'EXTRACTION_INVALID', '越界 appraisal → EXTRACTION_INVALID（§6.4 整条拒收）', `${e1?.code} ${e1?.message || ''}`)
      ok(e1?.reasonCode === undefined || e1?.reasonCode === 'APPRAISAL_INVALID',
        '若带 reason_code，必须映射到 APPRAISAL_INVALID（§9.3）', fmt(e1?.reasonCode))
      eqv(DOC_AFFECT_DIMS.filter((d) => !near(readState(db2)[d], s0[d], 1e-12)).length, 0,
        '拒收后状态一字未动（不得部分落地）', fmt(readState(db2)))
      let e2 = null
      try { callAppraise(db2, { appraisal: { relevance: undefined } }) } catch (e) { e2 = e }
      eqv(e2?.code, 'EXTRACTION_INVALID', '缺维 appraisal → 同样整条拒收（不得默认补 0.5）', `${e2?.code} ${e2?.message || ''}`)
      eqv(tableRows(db2, 'SELECT count(*) c FROM affect_events')[0]?.c ?? 0, ev0, '拒收不写 affect_events（不留脏事件）')
      db2.close()
    }
    // 7) 管线必须走**同一个判定器**（不是另写一套 / 恒返回 joy）
    {
      const cases = [
        ['self+正+高确定', { relevance: 0.8, congruence: 0.7, agency: 'self', certainty: 0.9, coping: 0.8, norm: 0, novelty: 0.1, expectedness: 0.8, self_involvement: 0.7 }],
        ['other+负', { relevance: 0.8, congruence: -0.7, agency: 'other', certainty: 0.9, coping: 0.3, norm: -0.5, novelty: 0.2, expectedness: 0.4, self_involvement: 0.3 }],
      ]
      const seen = []
      for (const [tag, ap] of cases) {
        const db4 = newDb()
        seedState(db4)
        const direct = FN.classifyEmotion.fn ? pickEmotion(attemptCall(FN.classifyEmotion.fn, { ...ap }).value) : null
        const rp = attemptCall(() => callAppraise(db4, { appraisal: ap, affectDisplay: 0.5, key: `g404-${tag}` }))
        const viaPipeline = pickEmotion(rp.value)
        seen.push({ tag, direct, viaPipeline })
        if (FN.classifyEmotion.fn) {
          eqv(viaPipeline, direct, `管线 emotion === classifyEmotion(同一 appraisal)（${tag}）`,
            `${viaPipeline} vs ${direct}`)
        }
        db4.close()
      }
      ok(seen.length === 2 && seen[0].viaPipeline !== null && seen[0].viaPipeline !== seen[1].viaPipeline,
        '对照：换一组 appraisal → emotion 必须跟着变（防"恒返回 joy"通过上一条）', fmt(seen))
      // 后门：调用方塞一个与判定器冲突的 emotion，必须被忽略（种类由 appraisal 判定，§6.4）
      if (FN.classifyEmotion.fn) {
        const [tag, ap] = cases[0]
        const db5 = newDb()
        seedState(db5)
        const direct = pickEmotion(attemptCall(FN.classifyEmotion.fn, { ...ap }).value)
        const rp = attemptCall(() => callAppraise(db5, { appraisal: ap, affectDisplay: 0.5, key: 'g405', emotion: 'sadness' }))
        eqv(pickEmotion(rp.value), direct,
          '传入的 emotion 不得覆盖判定器结论（payload.emotion 不得成为后门；§6.4 只规定由 appraisal 判定）',
          `${tag}: 期望=${direct} 实际=${pickEmotion(rp.value)}`)
        db5.close()
      }
    }
    // 6) Δt 来自载荷里的逻辑时间（不得读墙钟）
    {
      const db3 = newDb()
      seedState(db3)
      // 先施加一个强冲击，让状态离开 baseline
      safe('appraise(冲击)', () => callAppraise(db3, { appraisal: { relevance: 1, congruence: 1, certainty: 1, self_involvement: 1 }, affectDisplay: 1, key: 'imp' }))
      const s1 = readState(db3)
      // 再给一个"多年之后、且本次无冲击"的事件：2^(−Δt/h) → 0，状态应回到 baseline
      safe('appraise(远期)', () => callAppraise(db3, { appraisal: { relevance: 0, congruence: 0, certainty: 0, self_involvement: 0 }, affectDisplay: 0, key: 'later', at: '2030-01-01T00:00:00Z' }))
      const s2 = readState(db3)
      const bl = getParam('emotion')?.baseline || DOC_EMOTION_PARAMS.baseline
      const moved1 = DOC_AFFECT_DIMS.filter((d) => !near(s1[d], bl[d], 1e-9))
      ok(moved1.length > 0, '前置：冲击后六维确实离开了 baseline（否则下一条断言不可达）', `离开的维=${moved1.join('|')} s1=${fmt(s1)}`)
      const atBaseline = DOC_AFFECT_DIMS.filter((d) => Math.abs(s2[d] - bl[d]) <= 1e-6)
      eqv(atBaseline.length, 6, 'Δt 取自载荷里的逻辑时间：Δt 远大于 h 后六维回到 baseline（读墙钟会得到 Δt≈0 → 红）',
        `s1=${fmt(s1)} s2=${fmt(s2)} bl=${fmt(bl)}`)
      db3.close()
    }
    db.close()
  }
}

// ════════════════════════════════════════════════════════════════════
// 结果
// ════════════════════════════════════════════════════════════════════
console.log('')
console.log('── 分节统计 ──')
for (const [name, st] of SECTIONS) {
  console.log(`  ${name.padEnd(34, ' ')} 通过 ${String(st.p).padStart(3)} / 失败 ${String(st.f).padStart(3)}`)
}
if (FAILS.length) {
  console.log('')
  console.log('── 失败明细 ──')
  for (const f of FAILS) console.log(`  [${f.section}] ${f.label}${f.detail ? `\n      ↳ ${f.detail}` : ''}`)
}
console.log('')
console.log(`结果：${PASS} 通过 / ${FAIL} 失败`)
if (FAIL > 0) process.exit(1)
