/**
 * 批 2 独立判据 —— §5.2 去重/合并/取代 · §5.3 强度（三数/强化/衰减锚点）·
 *                    §5.3.1 retention_factor · §5.4 认知状态与来源 · §5.5 巩固
 *
 * 纪律（本文件自己的约束）：
 *   1. **期望值来自设计文档**：能在 §5.2/§5.3/§5.3.1/§5.4/§4.5/§11 里解析的，一律现场解析；
 *      解析不到的才写死，并标章节号。
 *   2. **双向**：既查"文档要求的代码里有"，也查"代码里有文档没有的"（额外键/额外枚举/额外公式）。
 *   3. **必须能失败**：每条都能说出"改坏哪里会红"。没有 `typeof`、`length > 0` 这类恒真句。
 *   4. **注入自测两类数据**：
 *      · 合成探针 `zzz_probe_*`（证明函数真的在看传入内容）
 *      · 真实行（按 next/core/schema.sql 建库、真实列名、真实 CHECK）＋真实字段名
 *
 * 关于"实现接口还没定"：本文件不假设模块名，改为在 `next/**` 里**发现能力**：
 *   · 合并/去重：导出名匹配 /dedup|merge|supersede|coalesce|upsert/
 *   · retention：导出名匹配 /retention/
 *   · 认知：/approve.*epistemic/、/consolidat/、/source.*priorit|priorit.*source/
 * 参数形状容错见 MERGE_SHAPES / RET_SHAPES（实现用别的签名 → 本组红，并把尝试记录打出来，
 * 由实现方补接口或由判据方按文档裁决，**不许把期望语义改松**）。
 *
 * 运行：node --no-warnings batch2-strength.test.mjs
  * 断言 id 前缀 = ST —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
 * 例外：末节 RF-1…RF-8（§5.6.2⑤ 复合分 + §5.3 强化链，第八轮 A 组两条 P0）按任务书要求用 RF- 前缀。
*/

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc } from '../_doc.mjs'

// ───────────────────────────── 路径 ─────────────────────────────
const HERE = path.dirname(fileURLToPath(import.meta.url))
const NEXT = path.resolve(HERE, '../..')          // .../mind-persona/next
const PERSONA = path.resolve(NEXT, '..')          // .../mind-persona
const CORE = path.join(NEXT, 'core')
const DOC_PATH = loadPinnedDoc().path
const DOC_CANDIDATES = [DOC_PATH]

// ───────────────────────────── 计数器 ─────────────────────────────
let pass = 0
let fail = 0
const fails = []
const sectionStats = new Map()

function record(section, ok) {
  const s = sectionStats.get(section) || { pass: 0, fail: 0 }
  if (ok) s.pass += 1
  else s.fail += 1
  sectionStats.set(section, s)
}

/** fn 返回 true/undefined 视为通过；返回字符串或抛错视为失败（字符串即失败原因） */
function check(section, name, fn) {
  try {
    const r = fn()
    if (r === true || r === undefined) {
      pass += 1
      record(section, true)
      return
    }
    throw new Error(typeof r === 'string' ? r : '断言未通过')
  } catch (e) {
    fail += 1
    record(section, false)
    fails.push({ section, name, msg: e && e.message ? e.message : String(e) })
  }
}

const fmt = (v) => {
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  if (v === Infinity) return 'Infinity'
  try { return JSON.stringify(v) } catch { return String(v) }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg) }
const needEq = (actual, expected, msg) =>
  need(Object.is(actual, expected), `${msg}｜实际=${fmt(actual)} 期望=${fmt(expected)}`)
const needNear = (actual, expected, tol, msg) => {
  const ok = typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= tol
  need(ok, `${msg}｜实际=${fmt(actual)} 期望=${expected}±${tol}`)
}
const iso = (days) => new Date(Date.now() + days * 86400000).toISOString()
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')

// ───────────────────────────── 文档解析 ─────────────────────────────
const DOC_TEXT = DOC_PATH ? fs.readFileSync(DOC_PATH, 'utf8') : ''

function sliceDoc(start, end) {
  const i = DOC_TEXT.indexOf(start)
  if (i < 0) return null
  const j = DOC_TEXT.indexOf(end, i + start.length)
  if (j < 0) return null
  return DOC_TEXT.slice(i, j)
}

const S = {
  s45: sliceDoc('### 4.5 状态双轴', '## 5. 记忆子系统 MEM'),
  s52: sliceDoc('### 5.2 去重、合并、取代', '### 5.3 强度'),
  s53: sliceDoc('### 5.3 强度', '#### 5.3.2 半衰期'),
  s532: sliceDoc('#### 5.3.2 半衰期', '#### 5.3.1 `retention_factor`'),
  s531: sliceDoc('#### 5.3.1 `retention_factor`', '### 5.4 认知状态'),
  s54: sliceDoc('### 5.4 认知状态与来源', '### 5.5 巩固'),
  s55: sliceDoc('### 5.5 巩固', '### 5.6 检索'),
  s57: sliceDoc('### 5.7 生命周期与归档', '### 5.8 检索与评测'),
  s11: sliceDoc('## 11. 参数体系', '## 12. 评测与验收'),
}

function safe(fn, label) {
  try { return { ok: true, value: fn() } } catch (e) { return { ok: false, error: `${label}：${e.message}` } }
}
function grab(re, text, label) {
  if (!text) throw new Error(`文档切片缺失（${label}）`)
  const m = text.match(re)
  if (!m) throw new Error(`无法从文档解析「${label}」（正则 ${re}）`)
  return m
}

/** §5.3 的 9 个数值 */
const DOC_DECAY = safe(() => {
  const s53 = S.s53
  const out = {}
  out.gain = Number(grab(/Δmemory_strength\s*=\s*([0-9.]+)\s*·\s*\(1\s*[−-]\s*memory_strength\)/, s53, '§5.3 ΔR 系数')[1])
  out.rFloor = Number(grab(/地板\s*([0-9.]+)/, s53, '§5.3 R 地板')[1])
  out.spacingScale = Number(grab(/spacing\s*=\s*min\(1,\s*ln\(1\s*\+\s*相隔天数\)\s*\/\s*([0-9.]+)\)/, s53, '§5.3 spacing 分母')[1])
  out.reviewDiscount = Number(grab(/reviewDiscount\s*×\s*Δmemory_strength[\s\S]{0,40}?默认\s*([0-9.]+)/, s53, '§5.3 reviewDiscount 默认')[1])
  const mS = grab(/S \+= ([0-9.]+)（首次）\s*\/\s*\+([0-9.]+)（成功提取）\s*\/\s*\+([0-9.]+)（高唤醒 ≥([0-9.]+)）/, s53, '§5.3 S 三档增量')
  out.sFirst = Number(mS[1])
  out.sRetrieve = Number(mS[2])
  out.sHighArousal = Number(mS[3])
  out.highArousal = Number(mS[4])
  out.alpha = Number(grab(/τ_eff\s*=\s*τ_type\s*·\s*\(1\s*\+\s*([0-9.]+)\s*·\s*ln\(1\s*\+\s*S\)\)/, s53, '§5.3 alpha')[1])
  return out
}, '§5.3 数值')
const DD = () => { need(DOC_DECAY.ok, `文档数值解析失败：${DOC_DECAY.error}`); return DOC_DECAY.value }

/** §5.3.2 的 alpha 默认值（与 §5.3 交叉核对） */
const DOC_ALPHA_532 = safe(() => Number(grab(/alpha\s*默认\s*([0-9.]+)/, S.s532, '§5.3.2 alpha 默认')[1]), '§5.3.2 alpha')

/** §5.3 半衰期表：type → H */
const DOC_HALF_LIFE = safe(() => {
  const out = {}
  for (const line of String(S.s53).split('\n')) {
    const m = line.match(/^\|\s*([a-z]+)\s*\|\s*(∞|[0-9.]+)\s*\|\s*(∞|[0-9.]+)/)
    if (!m) continue
    out[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
  }
  need(Object.keys(out).length === 7, `§5.3 半衰期表应解析出 7 型，实际 ${Object.keys(out).length}`)
  return out
}, '§5.3 半衰期表')

function slashRow(text, cellRe, label) {
  if (!text) throw new Error(`文档章节缺失（${label}）`)
  const line = text.split('\n').find((l) => cellRe.test(l))
  need(line, `文档里找不到「${label}」那一行`)
  const vals = line.split('|')[2].replace(/\*\*/g, '').replace(/`/g, '').split('/').map((s) => s.trim()).filter(Boolean)
  need(vals.length > 0, `「${label}」解析出 0 个取值`)
  return vals
}
const DOC_EPISTEMIC = safe(() => slashRow(S.s54, /^\|\s*`epistemic_status`/, '§5.4 epistemic_status'), '§5.4 epistemic')
const DOC_ORIGIN = safe(() => slashRow(S.s54, /^\|\s*`origin`/, '§5.4 origin'), '§5.4 origin')
const DOC_STATUS = safe(() => slashRow(S.s45, /^\|\s*`status`/, '§4.5 status'), '§4.5 status')
const DOC_CONSOLIDATION = safe(() => {
  const m = grab(/巩固作业只能产出\s*`([^`]+)`/, S.s54, '§5.4 巩固可产出状态')
  return m[1].split('/').map((s) => s.trim()).filter(Boolean)
}, '§5.4 巩固三态')

/** §11 参数键 */
const DOC_PARAM_KEYS = safe(() => {
  if (!S.s11) throw new Error('文档 §11 缺失')
  const keys = [...S.s11.matchAll(/^\|\s*`([A-Za-z_.]+)`\s*\|/gm)].map((m) => m[1])
  need(keys.length > 0, '§11 解析出 0 个参数键')
  return keys
}, '§11 参数键')

// ───────────────────────────── 载入 core（发现能力） ─────────────────────────────
const MODS = new Map()
const IMPORT_ERRORS = []
function walkJs(dir, out = []) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (e.name === 'node_modules') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      // 只枚举**实现**模块：`test/`（判据自身）与 `scripts/`（构建/体检脚本）都不是被检查对象。
      // 为什么必须排除 `scripts/`：本循环会**执行**每个 .mjs 的顶层代码，而脚本在"被 import"时的行为
      // 并不等同于"被直接运行"——`build-v327.mjs` 会重写设计文档、`doc-consistency.mjs` 曾末尾
      // `process.exit()`，一 import 就把本进程终止，本文件 155 条断言**一条都跑不到**却仍打印
      // 一行 `结果：PASS 13 / FAIL 0 / SKIP 11`（那是被 import 脚本的结果行，属于"断言不存在"型假绿）。
      if (e.name === 'test' || e.name === 'scripts') continue
      walkJs(p, out)
    } else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) out.push(p)
  }
  return out
}
for (const f of walkJs(NEXT)) {
  try { MODS.set(path.relative(NEXT, f).replace(/\\/g, '/'), await import(pathToFileURL(f).href)) }
  catch (e) { IMPORT_ERRORS.push(`${path.relative(NEXT, f)}: ${e.message}`) }
}
const EXPORTS = []
for (const [file, mod] of MODS) for (const [name, value] of Object.entries(mod)) EXPORTS.push({ file, name, value })
const FN_LIST = EXPORTS.filter((x) => typeof x.value === 'function')
const modOf = (rel) => MODS.get(rel) || null
const V = modOf('core/values.js')
const P = modOf('core/params.js')
const DEC = modOf('core/decay.js')
const REG = modOf('core/registry.js')
const PEND = modOf('core/pending.js')

function req(mod, label) { need(mod, `无法载入 next/core/${label}（导入错误：${IMPORT_ERRORS.join('；') || '无'}）`); return mod }
const fnsMatching = (re, notRe = null) => FN_LIST.filter((x) => re.test(x.name) && !(notRe && notRe.test(x.name)))

// ───────────────────────────── DB（真实 schema、真实列名） ─────────────────────────────
const SCHEMA_TEXT = safe(() => fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'), 'schema.sql')
const schemaSql = () => { need(SCHEMA_TEXT.ok, `schema.sql 不可读：${SCHEMA_TEXT.error}`); return SCHEMA_TEXT.value }
function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(schemaSql())
  return db
}
function insertMem(db, o = {}) {
  const id = o.id || `m_${crypto.randomUUID()}`
  const content = o.content ?? `zzz_probe_content_${id}`
  const row = {
    id,
    memory_type: o.memory_type ?? 'episodic',
    gist: o.gist ?? content.slice(0, 40),
    content,
    detail: o.detail !== undefined ? o.detail : content,     // 允许显式 null（NULL ≠ ''）
    quote: o.quote !== undefined ? o.quote : content,
    epistemic_status: o.epistemic_status ?? 'observed',
    origin: o.origin ?? 'heard',
    confidence: o.confidence ?? 0.6,
    importance: o.importance ?? 0.5,
    s_strength: o.s_strength ?? 1,
    memory_strength: o.memory_strength ?? 1,
    r_strength: o.memory_strength ?? 1,   // 与 memory_strength 必须相等（同表 CHECK）
    access_count: o.access_count ?? 0,
    fact_key: o.fact_key ?? null,
    value: o.value ?? null,
    content_hash: o.content_hash ?? sha256(content),
    status: o.status ?? 'active',
    sensitivity: o.sensitivity ?? 'normal',
    scope_type: o.scope_type ?? 'global',
    half_life_days: o.half_life_days ?? null,
    last_reinforced_at: o.last_reinforced_at ?? null,
    last_recalled_at: o.last_recalled_at ?? null,
    last_user_accessed_at: o.last_user_accessed_at ?? null,
    last_access_at: o.last_access_at ?? null,
    supersedes_memory_id: o.supersedes_memory_id ?? null,
    created_at: o.created_at ?? new Date().toISOString(),
  }
  const cols = Object.keys(row)
  db.prepare(`INSERT INTO memories (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]))
  return row
}

// ───────────────────────────── 能力解析（签名容错） ─────────────────────────────
function actionOf(v) {
  if (!v || typeof v !== 'object') return null
  const raw = v.action ?? v.op ?? v.decision ?? v.kind ?? v.result ?? v.disposition ?? null
  if (typeof raw !== 'string') return null
  const s = raw.toLowerCase()
  if (/merge|dedup|coalesce|absorb/.test(s)) return 'merge'
  if (/supersede|replace/.test(s)) return 'supersede'
  if (/insert|create|new|write|append/.test(s)) return 'insert'
  if (/reject|duplicate|conflict|deny|skip/.test(s)) return 'reject'
  return s
}
function planNum(v, keys) {
  if (!v || typeof v !== 'object') return null
  for (const k of keys) if (typeof v[k] === 'number') return v[k]
  for (const nest of ['merged', 'row', 'memory', 'next', 'result']) {
    if (v[nest] && typeof v[nest] === 'object') {
      const inner = planNum(v[nest], keys)
      if (inner !== null) return inner
    }
  }
  return null
}

/** 合并/取代入口的参数形状（实现用别的形状 → 记录并红，而不是静默放过） */
const MERGE_SHAPES = [
  ['(db, candidate)', (db, c, e) => [db, c]],
  ['(candidate, db)', (db, c, e) => [c, db]],
  ['(candidate, existing)', (db, c, e) => [c, e]],
  ['(db, candidate, existing)', (db, c, e) => [db, c, e]],
  ['({db, candidate})', (db, c, e) => [{ db, candidate: c }]],
  ['({db, candidate, existing})', (db, c, e) => [{ db, candidate: c, existing: e }]],
  ['({store, candidate})', (db, c, e) => [{ store: db, candidate: c }]],
  ['(candidate)', (db, c, e) => [c]],
]

const MERGE_CAP = (() => {
  const cands = fnsMatching(/(dedup|dedupe|merge|supersede|coalesce|upsert|writeMemory|commitMemory)/i, /conflict/i)
  const errs = []
  for (const f of cands) {
    for (const [label, mk] of MERGE_SHAPES) {
      const db = freshDb()
      const seed = insertMem(db, { content: 'zzz_probe_shape_probe_alpha', access_count: 1 })
      const cand = {
        id: 'zzz_probe_shape_cand', memory_type: 'episodic', content: seed.content,
        content_hash: seed.content_hash, access_count: 2, status: 'active',
        epistemic_status: 'observed', origin: 'heard', confidence: 0.5, importance: 0.5,
        s_strength: 1, memory_strength: 1, created_at: new Date().toISOString(),
      }
      try { f.value(...mk(db, cand, seed)); return { fn: f.value, name: `${f.file}#${f.name}`, label, mk, errs } }
      catch (e) { errs.push(`${f.name}${label}: ${e.message}`) }
    }
  }
  return { none: true, errs, candidates: cands.map((f) => `${f.file}#${f.name}`) }
})()
const mergeCap = () => {
  need(!MERGE_CAP.none,
    `§5.2 需要可调用的去重/合并/取代入口，未发现（候选导出=${fmt(MERGE_CAP.candidates)}；` +
    `尝试过的签名=${fmt(MERGE_CAP.errs.slice(0, 6))}）`)
  return MERGE_CAP
}
const callMerge = (db, cand, existing) => mergeCap().fn(...mergeCap().mk(db, cand, existing))

/** retention_factor 的参数形状 */
const RET_SHAPES = [
  ['(memory_strength, memory_type)', (s, t) => [s, t]],
  ['({memory_strength, memory_type})', (s, t) => [{ memory_strength: s, memory_type: t }]],
  ['({memoryStrength, memoryType})', (s, t) => [{ memoryStrength: s, memoryType: t }]],
  ['({memory_strength, type})', (s, t) => [{ memory_strength: s, type: t }]],
]
const RET_CAP = (() => {
  const cands = fnsMatching(/retention/i)
  const errs = []
  for (const f of cands) {
    for (const [label, mk] of RET_SHAPES) {
      try {
        const v = f.value(...mk(0.42, 'episodic'))
        if (typeof v === 'number' && v >= 0 && v <= 1) return { fn: f.value, name: `${f.file}#${f.name}`, label, mk, errs }
        errs.push(`${f.name}${label}: 返回 ${fmt(v)}（不是 [0,1] 的数）`)
      } catch (e) { errs.push(`${f.name}${label}: ${e.message}`) }
    }
  }
  return { none: true, errs, candidates: cands.map((f) => `${f.file}#${f.name}`) }
})()
const retCap = () => {
  need(!RET_CAP.none,
    `§5.3.1 需要 retention_factor 的实现（retention_factor = clamp01(memory_strength / normalize_by_type(type))），` +
    `未发现可调用导出（候选=${fmt(RET_CAP.candidates)}；尝试=${fmt(RET_CAP.errs.slice(0, 4))}）`)
  return RET_CAP
}
const ret = (strength, type) => retCap().fn(...retCap().mk(strength, type))

// ───────────────────────────── 代码扫描工具 ─────────────────────────────
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/[^\n]*/g, '')
}
/**
 * 抹掉**字符串字面量的内容**（保留引号本身与模板插值 `${…}` 里的代码，换行原样保留以免行号错位）。
 * 口径对齐 `core-contract` 的 `stripForCount`（"去掉注释与字符串，保留模板插值"）。
 *
 * 为什么需要它：`scripts/build-v327.mjs` 是**生成设计文档**的脚本，它的替换表里逐字写着
 * `'… 代码仍用 `last_access_at` …'`（v3.2.6 → v3.2.7 的原文）。那是**数据**，不是读取；
 * 不去字符串就会把"文档生成器"误判成"实现读了废弃列"（实测 2 处误报，见 §5.3 R25 那条）。
 *
 * 为什么不能只靠它：去掉字符串后，`db.exec('UPDATE memories SET last_access_at = ?')` 这种
 * **写在 SQL 字符串里**的真实读写点就看不见了 —— 那才是真的放宽。故 §5.3 那条同时扫两个视图：
 *   ① 代码视图（本函数）：抓 `mem.last_access_at` 这类**点号/标识符**读取；
 *   ② SQL 上下文视图（保留字符串）：抓写在字符串里的 SQL 里对该列的读写（见 DEPRECATED_SQL）。
 */
function stripStrings(src) {
  let out = ''
  let i = 0
  let quote = null
  while (i < src.length) {
    const ch = src[i]
    if (!quote) {
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; i += 1; continue }
      out += ch
      i += 1
      continue
    }
    if (ch === '\\') { out += '  '; i += 2; continue }        // 转义：连转义符一起抹
    if (ch === quote) { out += quote; quote = null; i += 1; continue }
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {   // 模板插值：里面的仍是代码
      let depth = 1
      let j = i + 2
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth += 1
        else if (src[j] === '}') depth -= 1
        j += 1
      }
      out += ` ${stripStrings(src.slice(i + 2, j - 1))} `
      i = j
      continue
    }
    out += ch === '\n' ? '\n' : ' '                            // 其余字符抹成空格（换行保留）
    i += 1
  }
  return out
}
/** §5.3 废弃列：任何形态的命中 */
const DEPRECATED_FIELD = /last_access_at|lastAccessAt/
/** 写在字符串里的 SQL 里对该列的读写（第二视图；堵"去字符串 = 放宽"的洞） */
const DEPRECATED_SQL = /\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|WHERE|ORDER\s+BY|GROUP\s+BY|SET)\b[^\n]{0,160}?(last_access_at|lastAccessAt)/i
const JS_SOURCES = [...MODS.keys()].filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
function srcOf(rel) {
  try { return stripComments(fs.readFileSync(path.join(NEXT, rel), 'utf8')) } catch { return '' }
}

/**
 * origin 写路径判定（§5.4「origin 编码时定，不因阅读而改变」）
 * 只认真的写：SQL `SET origin`、属性/变量赋值。
 * 排除两类误报：模板串插值 `origin=${origin}`、解构默认值 `{ origin = 'heard' }`；
 * 比较 `origin === 'heard'` / `origin != x` 也不算写。
 */
function originWriteHit(line) {
  if (/SET\s+origin\b/i.test(line)) return true
  if (/\[\s*['"]origin['"]\s*\]\s*=(?!=)/.test(line)) return true   // mem['origin'] = x
  const m = line.match(/(.{0,4})origin\s*=(?!\s*\$\{)(?!=)/)
  if (!m) return false
  const lead = line.slice(0, m.index + m[1].length)
  if (/[{,]\s*$/.test(lead)) return false
  return true
}

// ═════════════════════════════  A. 文档 ↔ 常量对账  ═════════════════════════════
const A = '§5.3/§4.5 文档对账'

check(A, '文档可读且 §5.2/§5.3/§5.3.1/§5.4 四节都在', () => {
  need(DOC_PATH, `设计文档找不到（试过 ${fmt(DOC_CANDIDATES)}）`)
  for (const [k, v] of Object.entries(S)) need(v !== null && v.length > 40, `文档切片 ${k} 缺失或过短`)
  return true
})

check(A, '§5.3 的 9 个数值可从文档解析（gain/floor/spacing/discount/S 三档/高唤醒/alpha）', () => {
  const d = DD()
  needEq(d.gain, 0.45, '§5.3 Δmemory_strength 系数')
  needEq(d.rFloor, 0.02, '§5.3 地板')
  needEq(d.spacingScale, 3, '§5.3 spacing 分母')
  needEq(d.reviewDiscount, 0.5, '§5.3 reviewDiscount 默认')
  needEq(`${d.sFirst}/${d.sRetrieve}/${d.sHighArousal}/${d.highArousal}`, '1/0.5/2/0.7', '§5.3 S 三档与高唤醒阈值')
  needEq(d.alpha, 0.6, '§5.3 alpha')
  return true
})

check(A, '§5.3.2 的 alpha 默认值与 §5.3 公式里的 alpha 一致（文档内部自洽）', () => {
  need(DOC_ALPHA_532.ok, DOC_ALPHA_532.error)
  needEq(DOC_ALPHA_532.value, DD().alpha, '§5.3.2 alpha 默认 vs §5.3 公式 alpha')
  return true
})

check(A, 'schema.sql 能在 :memory: 上执行（后面所有"真实行"断言的前提）', () => {
  const db = freshDb()
  const t = db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type = 'table'").get()
  need(t.c >= 43, `建表数 ${t.c} < 43：§4.1 要求 43 张逻辑表一张不少（若 schema 无法执行，本文件后续断言全部失真）`)
  return true
})

const DECAY_FIELDS = [
  ['gain', 'Δmemory_strength 系数（§5.3）'],
  ['rFloor', 'R 地板（§5.3）'],
  ['spacingScale', 'spacing 分母（§5.3）'],
  ['reviewDiscount', 'reviewDiscount 默认（§5.3）'],
  ['sFirst', '首次强化 S 增量（§5.3）'],
  ['sRetrieve', '成功提取 S 增量（§5.3）'],
  ['sHighArousal', '高唤醒 S 增量（§5.3）'],
  ['highArousal', '高唤醒阈值 ≥0.7（§5.3）'],
  ['alpha', 'alpha（§5.3.2）'],
]
for (const [field, label] of DECAY_FIELDS) {
  check(A, `values.DECAY.${field} == 文档 ${label}`, () => {
    const values = req(V, 'values.js')
    need(values.DECAY, 'values.js 缺 DECAY')
    needEq(values.DECAY[field], DD()[field], `values.DECAY.${field} 与文档不一致（${label}）`)
    return true
  })
}

check(A, 'DECAY 里没有文档外的额外键（双向：多一个也算漂移）', () => {
  const values = req(V, 'values.js')
  const docKeys = DECAY_FIELDS.map(([f]) => f).sort()
  const codeKeys = Object.keys(values.DECAY).sort()
  const extra = codeKeys.filter((k) => !docKeys.includes(k))
  const missing = docKeys.filter((k) => !codeKeys.includes(k))
  need(extra.length === 0 && missing.length === 0,
    `DECAY 键集必须与 §5.3 逐项对应（多=${fmt(extra)} 少=${fmt(missing)}）；多出来的常量要么进 §11 参数表，要么登记为自设`)
  return true
})

for (const [type, H] of Object.entries(DOC_HALF_LIFE.ok ? DOC_HALF_LIFE.value : {})) {
  check(A, `values.HALF_LIFE_DAYS.${type} == 文档 ${H} 天（§5.3 表）`, () => {
    const values = req(V, 'values.js')
    needEq(values.HALF_LIFE_DAYS[type], H, `半衰期 ${type}`)
    return true
  })
}

check(A, '半衰期表的类型集合与数值表一致（双向）', () => {
  need(DOC_HALF_LIFE.ok, DOC_HALF_LIFE.error)
  const values = req(V, 'values.js')
  const docTypes = Object.keys(DOC_HALF_LIFE.value).sort()
  const codeTypes = Object.keys(values.HALF_LIFE_DAYS).sort()
  need(JSON.stringify(docTypes) === JSON.stringify(codeTypes),
    `半衰期类型集合不一致：文档=${fmt(docTypes)} 代码=${fmt(codeTypes)}`)
  return true
})

check(A, 'values.EPISTEMIC_VALUES == §5.4（6 态，含 retracted）', () => {
  need(DOC_EPISTEMIC.ok, DOC_EPISTEMIC.error)
  const values = req(V, 'values.js')
  need(JSON.stringify([...values.EPISTEMIC_VALUES].sort()) === JSON.stringify([...DOC_EPISTEMIC.value].sort()),
    `epistemic 取值必须逐字等于 §5.4：文档=${fmt(DOC_EPISTEMIC.value)} 代码=${fmt(values.EPISTEMIC_VALUES)}`)
  return true
})

check(A, 'values.ORIGIN_VALUES == §5.4（5 类来源）', () => {
  need(DOC_ORIGIN.ok, DOC_ORIGIN.error)
  const values = req(V, 'values.js')
  need(JSON.stringify([...values.ORIGIN_VALUES].sort()) === JSON.stringify([...DOC_ORIGIN.value].sort()),
    `origin 取值必须逐字等于 §5.4：文档=${fmt(DOC_ORIGIN.value)} 代码=${fmt(values.ORIGIN_VALUES)}`)
  return true
})

check(A, 'values.STATUS_VALUES == §4.5（6 态生命周期轴）', () => {
  need(DOC_STATUS.ok, DOC_STATUS.error)
  const values = req(V, 'values.js')
  need(JSON.stringify([...values.STATUS_VALUES].sort()) === JSON.stringify([...DOC_STATUS.value].sort()),
    `status 取值必须逐字等于 §4.5：文档=${fmt(DOC_STATUS.value)} 代码=${fmt(values.STATUS_VALUES)}`)
  return true
})

check(A, 'CONSOLIDATION_EPISTEMIC == §5.4 硬规则（observed/inferred/hypothesis）', () => {
  need(DOC_CONSOLIDATION.ok, DOC_CONSOLIDATION.error)
  const values = req(V, 'values.js')
  need(JSON.stringify([...values.CONSOLIDATION_EPISTEMIC].sort()) === JSON.stringify([...DOC_CONSOLIDATION.value].sort()),
    `巩固可产出状态必须等于 §5.4：文档=${fmt(DOC_CONSOLIDATION.value)} 代码=${fmt(values.CONSOLIDATION_EPISTEMIC)}`)
  return true
})

check(A, '巩固不得直接产出 confirmed（§5.4 硬规则）', () => {
  const values = req(V, 'values.js')
  need(!values.CONSOLIDATION_EPISTEMIC.includes('confirmed'),
    'CONSOLIDATION_EPISTEMIC 含 confirmed：§5.4 要求升 confirmed 必须走 approve_epistemic() 且带证据')
  return true
})

check(A, 'schema.sql 的 epistemic_status CHECK == §5.4 六态（双向）', () => {
  need(DOC_EPISTEMIC.ok, DOC_EPISTEMIC.error)
  const m = schemaSql().match(/epistemic_status[\s\S]{0,300}?CHECK\s*\(\s*epistemic_status\s+IN\s*\(([^)]*)\)/)
  need(m, 'memories 表找不到 epistemic_status 的 CHECK(IN ...)')
  const vals = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
  need(JSON.stringify([...vals].sort()) === JSON.stringify([...DOC_EPISTEMIC.value].sort()),
    `DDL 的 epistemic 枚举与 §5.4 不一致：DDL=${fmt(vals)} 文档=${fmt(DOC_EPISTEMIC.value)}`)
  return true
})

check(A, 'schema.sql 的 origin CHECK == §5.4 五值（双向）', () => {
  need(DOC_ORIGIN.ok, DOC_ORIGIN.error)
  const m = schemaSql().match(/origin[\s\S]{0,300}?CHECK\s*\(\s*origin\s+IN\s*\(([^)]*)\)/)
  need(m, 'memories 表找不到 origin 的 CHECK(IN ...)')
  const vals = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
  need(JSON.stringify([...vals].sort()) === JSON.stringify([...DOC_ORIGIN.value].sort()),
    `DDL 的 origin 枚举与 §5.4 不一致：DDL=${fmt(vals)} 文档=${fmt(DOC_ORIGIN.value)}`)
  return true
})

check(A, 'schema.sql 的 status CHECK == §4.5 六态（retracted 不得在生命周期轴）', () => {
  need(DOC_STATUS.ok, DOC_STATUS.error)
  const m = schemaSql().match(/status\s+TEXT[\s\S]{0,300}?CHECK\s*\(\s*status\s+IN\s*\(([^)]*)\)/)
  need(m, 'memories 表找不到 status 的 CHECK(IN ...)')
  const vals = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
  need(JSON.stringify([...vals].sort()) === JSON.stringify([...DOC_STATUS.value].sort()),
    `DDL 的 status 枚举与 §4.5 不一致：DDL=${fmt(vals)} 文档=${fmt(DOC_STATUS.value)}`)
  return true
})

check(A, 's_strength 有 ≥0 约束（§5.3「S 只增」，负 S 会让 sqrt(1+S) 无意义）', () => {
  const m = schemaSql().match(/s_strength\s+REAL[^\n]*?CHECK\s*\(\s*s_strength\s*>=\s*0\s*\)/)
  need(m, 's_strength 缺 CHECK (s_strength >= 0)')
  return true
})

check(A, 'memory_strength 与库内兼容列 r_strength 由 CHECK 强制相等（§4.2）', () => {
  const m = schemaSql().match(/CHECK\s*\(\s*r_strength\s*=\s*memory_strength\s*\)/)
  need(m, '缺 CHECK (r_strength = memory_strength)：两列可各写各的，语义分叉')
  return true
})

check(A, 'content_hash 必须是普通索引、不得 UNIQUE（§5.2「同 hash → 合并」而非插入失败）', () => {
  const idx = [...schemaSql().matchAll(/CREATE\s+(UNIQUE\s+)?INDEX[^;]*?ON\s+memories\s*\(([^)]*)\)/gi)]
    .map((m) => ({ unique: Boolean(m[1]), cols: m[2].split(',').map((s) => s.trim()) }))
  const onHash = idx.filter((i) => i.cols.some((c) => c === 'content_hash'))
  need(onHash.length > 0, 'content_hash 上没有索引（§5.2 去重要按键查重）')
  need(onHash.every((i) => !i.unique), 'content_hash 上存在 UNIQUE 索引：同 hash 第二次写入会直接失败，把"合并"变成"报错"')
  return true
})

// ═════════════════════════════  B. §5.3 三个数  ═════════════════════════════
const B = '§5.3 三个数'
function decayNumbers() {
  const params = req(P, 'params.js')
  const values = req(V, 'values.js')
  const d = params.getParam('memory.decay')
  const H = params.getParam('memory.half_life')
  need(typeof d.alpha === 'number' && typeof d.rFloor === 'number', 'getParam(memory.decay) 缺 alpha/rFloor')
  return { d, H, values }
}
/** 文档公式：R(t) = R_0 · e^(−Δt/τ_eff)，τ_eff = (H/ln2)·(1+alpha·ln(1+S))，地板 rFloor */
function expectedR(type, r0, sStrength, days) {
  const { d, H } = decayNumbers()
  const h = H[type]
  if (h === Infinity) return r0
  const tau = (h / Math.LN2) * (1 + d.alpha * Math.log1p(sStrength))
  return Math.max(d.rFloor, r0 * Math.exp(-days / tau))
}
function expectedDelta(R, spacing, sStrength) {
  const { d } = decayNumbers()
  const { gain } = DD()
  return gain * (1 - R) * (1 + spacing) / Math.sqrt(1 + sStrength) * d.reviewDiscount
}
function solveDays(type, r0, sStrength, r) {
  const { d, H } = decayNumbers()
  const tau = (H[type] / Math.LN2) * (1 + d.alpha * Math.log1p(sStrength))
  return -tau * Math.log(r / r0)
}

check(B, 'S 只增：强化返回的 sStrength 不得小于输入（§5.3 单调性）', () => {
  const dec = req(DEC, 'decay.js')
  const cases = [
    { type: 'episodic', createdAt: iso(-30), rStrength: 0.5, sStrength: 0 },
    { type: 'semantic', createdAt: iso(-400), rStrength: 0.9, sStrength: 12, lastReinforcedAt: iso(-7) },
    { type: 'social', createdAt: iso(-2), rStrength: 0.1, sStrength: 40, lastReinforcedAt: iso(-300) },
  ]
  for (const mem of cases) {
    const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0 })
    need(typeof res.sStrength === 'number', `sStrength 非数字：${fmt(res.sStrength)}`)
    need(res.sStrength >= mem.sStrength, `S 变少了：${mem.sStrength} → ${res.sStrength}（§5.3 S 只增）`)
  }
  return true
})

check(B, 'S 只增：连续三次强化严格递增（三档增量都 > 0）', () => {
  const dec = req(DEC, 'decay.js')
  let mem = { type: 'episodic', createdAt: new Date().toISOString(), rStrength: 1, sStrength: 1 }
  const seen = [mem.sStrength]
  for (let i = 0; i < 3; i += 1) {
    const res = dec.reinforceMemory(mem, Date.now() + i * 86400000, { arousal: 0 })
    mem = { ...mem, rStrength: res.rStrength, sStrength: res.sStrength, lastReinforcedAt: res.lastReinforcedAt }
    seen.push(res.sStrength)
  }
  for (let i = 1; i < seen.length; i += 1) need(seen[i] > seen[i - 1], `S 未严格递增：${fmt(seen)}`)
  return true
})

check(B, 'memory_strength 随 Δt 衰减到文档公式值（§5.3 R(t)）', () => {
  const dec = req(DEC, 'decay.js')
  const cases = [
    ['episodic', 1, 0, 10],
    ['episodic', 0.8, 5, 100],
    ['semantic', 1, 0, 277],
    ['affective', 0.6, 20, 83],
  ]
  for (const [type, r0, s, days] of cases) {
    const got = dec.decayFactor({ type, r0, sStrength: s, days })
    needNear(got, expectedR(type, r0, s, days), 1e-12, `${type} r0=${r0} S=${s} Δt=${days} 的衰减值不符 §5.3 公式`)
  }
  return true
})

check(B, '地板 0.02：Δt 极大时 R 收敛到 rFloor 而不是 0（§5.3「地板 0.02」）', () => {
  const dec = req(DEC, 'decay.js')
  const { d } = decayNumbers()
  needNear(d.rFloor, DD().rFloor, 1e-12, '参数里的 rFloor 与文档地板不一致')
  const got = dec.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 1e6 })
  needNear(got, DD().rFloor, 1e-12, '极大 Δt 未落到地板')
  return true
})

check(B, 'S 越大衰减越慢（§5.3 τ_eff = τ_type·(1+0.6·ln(1+S))）', () => {
  const dec = req(DEC, 'decay.js')
  const low = dec.decayFactor({ type: 'semantic', r0: 1, sStrength: 0, days: 120 })
  const high = dec.decayFactor({ type: 'semantic', r0: 1, sStrength: 20, days: 120 })
  need(high > low, `S=20 的残留(${fmt(high)}) 未高于 S=0(${fmt(low)})：S 没进入 τ_eff`)
  return true
})

check(B, 'I（importance）不参与衰减：只改 importance 不改变 decay/reinforce 结果（§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  const now = Date.parse('2026-11-09T12:00:00.000Z')   // 同一次 now：两次 Date.now() 的毫秒漂移会造成假红
  const base = { type: 'semantic', createdAt: iso(-100), rStrength: 0.7, sStrength: 3, lastReinforcedAt: iso(-40) }
  const a = dec.reinforceMemory({ ...base, importance: 0.05 }, now, { arousal: 0 })
  const b = dec.reinforceMemory({ ...base, importance: 0.95 }, now, { arousal: 0 })
  needEq(b.rStrength, a.rStrength, 'importance 混进了衰减/强化（§5.3：I 不参与衰减）')
  needEq(b.delta, a.delta, 'importance 影响了 Δmemory_strength')
  return true
})

check(B, 'memory_strength 不参与生命周期（§5.3/§5.7：只影响排序与呈现）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { status: 'active', createdAt: iso(-100), lastReinforcedAt: iso(-100) }
  const strong = dec.lifecycleState({ ...mem, rStrength: 1 }, Date.now())
  const weak = dec.lifecycleState({ ...mem, rStrength: 0.001 }, Date.now())
  needEq(weak, strong, 'memory_strength 影响了生命周期判定（§5.7「memory_strength 不再触发生命周期」）')
  return true
})

check(B, '无穷分支：identity 的 R(t) ≡ R_0（§5.3.2，不进退指数运算）', () => {
  const dec = req(DEC, 'decay.js')
  const got = dec.decayFactor({ type: 'identity', r0: 0.37, sStrength: 5, days: 100000 })
  needEq(got, 0.37, 'identity 不得衰减')
  const got2 = dec.decayFactor({ type: 'semantic', r0: 0.37, sStrength: 5, days: 100000, pinned: true })
  needEq(got2, 0.37, 'pinned=true 不得衰减（§5.3.2）')
  return true
})

// ═════════════════════════════  C. §5.3 强化  ═════════════════════════════
const C = '§5.3 强化'

check(C, 'Δmemory_strength 公式精确（0.45·(1−R)·(1+spacing)/sqrt(1+S)·reviewDiscount）', () => {
  const dec = req(DEC, 'decay.js')
  const now = Date.parse('2026-11-09T12:00:00.000Z')
  const at = (days) => new Date(now - days * 86400000).toISOString()
  const cases = [
    { type: 'episodic', createdAt: at(10), rStrength: 1, sStrength: 0 },
    { type: 'semantic', createdAt: at(100), lastReinforcedAt: at(3), rStrength: 0.8, sStrength: 6 },
    { type: 'affective', createdAt: at(60), lastReinforcedAt: at(30), rStrength: 0.5, sStrength: 15 },
  ]
  for (const mem of cases) {
    const anchor = Math.max(Date.parse(mem.createdAt), Date.parse(mem.lastReinforcedAt || '') || 0)
    const days = Math.max(0, (now - anchor) / 86400000)
    const R = expectedR(mem.type, mem.rStrength, mem.sStrength, days)
    const spacing = Math.min(1, Math.log1p(days) / DD().spacingScale)
    const res = dec.reinforceMemory(mem, now, { arousal: 0 })
    needNear(res.delta, expectedDelta(R, spacing, mem.sStrength), 1e-12, `${mem.type} 的 ΔR 与 §5.3 公式不符`)
  }
  return true
})

check(C, 'spacing = min(1, ln(1+相隔天数)/3)（§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  // 固定同一个 now 再构造 createdAt：两次 Date.now() 之间的毫秒漂移会被 1e-9 容差放大成假红
  const now = Date.parse('2026-11-09T12:00:00.000Z')
  for (const days of [0, 1, 3, 30]) {
    const at = new Date(now - days * 86400000).toISOString()
    const mem = { type: 'episodic', createdAt: at, lastReinforcedAt: at, rStrength: 1, sStrength: 1 }
    const res = dec.reinforceMemory(mem, now, { arousal: 0 })
    const want = Math.min(1, Math.log1p(days) / DD().spacingScale)
    needNear(res.spacing, want, 1e-12, `相隔 ${days} 天的 spacing`)
  }
  return true
})

check(C, 'spacing 封顶 1：相隔 ≥ e^3−1 ≈ 19.09 天后 spacing 恒为 1', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'semantic', createdAt: iso(-365), lastReinforcedAt: iso(-365), rStrength: 1, sStrength: 1 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0 })
  needNear(res.spacing, 1, 1e-12, '相隔 365 天的 spacing 未封顶到 1')
  return true
})

check(C, 'reviewDiscount 真从参数读（改参数 → ΔR 按比例变）', () => {
  const dec = req(DEC, 'decay.js')
  const params = req(P, 'params.js')
  const mem = { type: 'episodic', createdAt: iso(-10), lastReinforcedAt: iso(-10), rStrength: 1, sStrength: 1 }
  const now = Date.now()
  const before = dec.reinforceMemory(mem, now, { arousal: 0 }).delta
  const original = params.getParam('memory.decay')
  try {
    params.setParam('memory.decay', { ...original, reviewDiscount: original.reviewDiscount * 2 })
    const after = dec.reinforceMemory(mem, now, { arousal: 0 }).delta
    needNear(after, before * 2, Math.abs(before) * 1e-9 + 1e-15, 'reviewDiscount 改 2× 后 ΔR 未按 2× 变化（参数未接线）')
  } finally {
    params.resetParams()
  }
  return true
})

check(C, 'S 三档：首次强化（无 last_reinforced_at）+1（§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-5), rStrength: 0.9, sStrength: 4 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0 })
  needNear(res.sStrength, 4 + DD().sFirst, 1e-12, '首次强化未 +1')
  return true
})

check(C, 'S 三档：成功提取（有 last_reinforced_at，低唤醒）+0.5（§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-20), lastReinforcedAt: iso(-2), rStrength: 0.9, sStrength: 4 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0.1 })
  needNear(res.sStrength, 4 + DD().sRetrieve, 1e-12, '成功提取未 +0.5')
  return true
})

check(C, 'S 三档：高唤醒 arousal ≥0.7 时 +2（含等号，§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-20), lastReinforcedAt: iso(-2), rStrength: 0.9, sStrength: 4 }
  const at = dec.reinforceMemory(mem, Date.now(), { arousal: DD().highArousal })
  needNear(at.sStrength, 4 + DD().sHighArousal, 1e-12, `arousal 恰好 =${DD().highArousal} 时未走高唤醒档（"≥"含等号）`)
  return true
})

check(C, 'S 三档边界：arousal 0.69 仍走成功提取档（不得提前触发 +2）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-20), lastReinforcedAt: iso(-2), rStrength: 0.9, sStrength: 4 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0.69 })
  needNear(res.sStrength, 4 + DD().sRetrieve, 1e-12, 'arousal=0.69 被误判为高唤醒')
  return true
})

check(C, '三段时间语义①：先用【上一次强化时间】算当前值（不是 created_at）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-100), lastReinforcedAt: iso(-1), rStrength: 1, sStrength: 0 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0 })
  const gotDays = solveDays('episodic', 1, 0, res.decayedFrom)
  needNear(gotDays, 1, 0.01, `第 1 步应按 last_reinforced_at（1 天）算当前 R，反解出 Δt=${gotDays.toFixed(3)} 天`)
  return true
})

check(C, '三段时间语义③：强化后把 last_reinforced_at 置为"现在"', () => {
  const dec = req(DEC, 'decay.js')
  const now = Date.now()
  const mem = { type: 'episodic', createdAt: iso(-50), lastReinforcedAt: iso(-20), rStrength: 0.5, sStrength: 2 }
  const res = dec.reinforceMemory(mem, now, { arousal: 0 })
  const t = Date.parse(res.lastReinforcedAt)
  need(Number.isFinite(t), `lastReinforcedAt 不是可解析时间：${fmt(res.lastReinforcedAt)}`)
  need(Math.abs(t - now) < 2000, `lastReinforcedAt 未置为 now（差 ${(t - now) / 1000}s）`)
  return true
})

check(C, '三段时间语义③④：强化结果作为新 R_0，链式强化不双重衰减', () => {
  const dec = req(DEC, 'decay.js')
  const t0 = Date.now()
  const mem = { type: 'semantic', createdAt: iso(-300), rStrength: 0.9, sStrength: 3 }
  const r1 = dec.reinforceMemory(mem, t0, { arousal: 0 })
  const r2 = dec.reinforceMemory(
    { ...mem, rStrength: r1.rStrength, sStrength: r1.sStrength, lastReinforcedAt: r1.lastReinforcedAt },
    t0 + 86400000,
    { arousal: 0 },
  )
  const want = expectedR('semantic', r1.rStrength, r1.sStrength, 1)
  needNear(r2.decayedFrom, want, 1e-9,
    `第 2 次强化的起点应从"上次强化结果 + 1 天衰减"算（期望 ${want}），实际 ${fmt(r2.decayedFrom)}；` +
    '若等于从 created_at 重算，即为双重衰减（§5.3 三段时间语义第 4 步）')
  return true
})

check(C, '强化使 memory_strength 上升（ΔR>0），且不超过 1（§5.3）', () => {
  const dec = req(DEC, 'decay.js')
  const mem = { type: 'episodic', createdAt: iso(-5), lastReinforcedAt: iso(-5), rStrength: 0.5, sStrength: 1 }
  const res = dec.reinforceMemory(mem, Date.now(), { arousal: 0 })
  need(res.rStrength > res.decayedFrom, `强化后 ${fmt(res.rStrength)} 未高于强化前衰减值 ${fmt(res.decayedFrom)}`)
  need(res.rStrength <= 1 + 1e-12, `强化后 ${fmt(res.rStrength)} 超过 1`)
  return true
})

// ═════════════════════════════  D. §5.3 衰减锚点（R25）  ═════════════════════════════
const D = '§5.3 R25 衰减锚点'

function daysFromReinforce(mem, nowMs = Date.now()) {
  const dec = req(DEC, 'decay.js')
  const res = dec.reinforceMemory(mem, nowMs, { arousal: 0 })
  const s = mem.sStrength ?? 1
  const r0 = mem.rStrength ?? 1
  const type = mem.type || 'episodic'
  return { days: solveDays(type, r0, s, res.decayedFrom), res }
}

check(D, '文档锚点原文：t_decay = max(created_at, last_reinforced_at)', () => {
  need(S.s53, '文档 §5.3 切片缺失')
  need(/t_decay\s*=\s*max\(created_at,\s*last_reinforced_at\)/.test(S.s53),
    '§5.3 公式块里找不到 t_decay = max(created_at, last_reinforced_at)（文档被改 → 判据需同步复核）')
  need(/last_recalled_at[\s\S]{0,80}?❌/.test(S.s53), '§5.3 表格应写明 last_recalled_at 不参与衰减')
  need(/last_user_accessed_at[\s\S]{0,80}?❌/.test(S.s53), '§5.3 表格应写明 last_user_accessed_at 默认不参与衰减')
  return true
})

check(D, 'last_reinforced_at 早于 created_at 时，锚点取 created_at（max 语义）', () => {
  const { days } = daysFromReinforce({ type: 'episodic', createdAt: iso(-10), lastReinforcedAt: iso(-100), rStrength: 1, sStrength: 0 })
  needNear(days, 10, 0.05, `锚点应取 max(created_at, last_reinforced_at)=created_at（10 天），反解出 ${days.toFixed(3)} 天`)
  return true
})

check(D, '负向对照：last_reinforced_at 更新时锚点取它（证明函数在读这个真实字段）', () => {
  const { days } = daysFromReinforce({ type: 'episodic', createdAt: iso(-10), lastReinforcedAt: iso(-1), rStrength: 1, sStrength: 0 })
  needNear(days, 1, 0.02, `锚点应取 last_reinforced_at（1 天），反解出 ${days.toFixed(3)} 天`)
  return true
})

check(D, 'last_recalled_at 不参与衰减（R25）：合成探针 lastRecalledAt=now 不得改变 Δt', () => {
  const { days } = daysFromReinforce({
    type: 'episodic', createdAt: iso(-30), lastReinforcedAt: iso(-20),
    lastRecalledAt: iso(0), last_recalled_at: iso(0),
    rStrength: 1, sStrength: 0,
  })
  needNear(days, 20, 0.05, `last_recalled_at 参与了衰减（Δt 应为 20 天，实得 ${days.toFixed(3)} 天）。§5.3：被系统检索到 ≠ 被强化`)
  return true
})

check(D, 'last_user_accessed_at 不参与衰减（R25）：用户查看不得延缓衰减', () => {
  const { days } = daysFromReinforce({
    type: 'episodic', createdAt: iso(-30), lastReinforcedAt: iso(-20),
    lastUserAccessedAt: iso(0), last_user_accessed_at: iso(0),
    rStrength: 1, sStrength: 0,
  })
  needNear(days, 20, 0.05, `last_user_accessed_at 参与了衰减（Δt 应为 20 天，实得 ${days.toFixed(3)} 天）`)
  return true
})

check(D, 'last_access_at（已废弃混合字段）不参与衰减', () => {
  const { days } = daysFromReinforce({
    type: 'episodic', createdAt: iso(-30), lastReinforcedAt: iso(-20),
    lastAccessAt: iso(0), last_access_at: iso(0),
    rStrength: 1, sStrength: 0,
  })
  needNear(days, 20, 0.05, `last_access_at 仍被当作衰减输入（Δt 应为 20 天，实得 ${days.toFixed(3)} 天）；§5.3 要求该列新代码不得读取`)
  return true
})

/**
 * §5.3「新代码不得读取 last_access_at」。两个视图都必须是 0 命中：
 *   ① 代码视图 = 剥注释 + 剥字符串 → 抓 `mem.last_access_at` / `row.lastAccessAt` 这类标识符读取，
 *      同时**不再**把"文件里逐字引用了这个列名的数据/文档文本"算成读取（原先的误报源）；
 *   ② SQL 视图 = 只剥注释 → 抓写在字符串里的 SQL 对该列的读写（`… SET last_access_at = ?`）。
 * 下面先自证两个视图各自真的会红（合成样本），再对真实源码求并集 —— 否则"期望 0 命中"可以靠
 * 扫描器写坏来达成，那才是放宽。
 */
check(D, '源码里不得读取 last_access_at / lastAccessAt（§5.3「新代码不得读取」）：代码视图 + SQL 视图并集为 0', () => {
  // ── 自证：三行样本，只允许两行命中（点号读取、SQL 串里的读写），纯数据一行必须被放过 ──
  const SAMPLE = [
    'const d = decayAnchorMs(mem.last_access_at)',                     // ① 代码视图应命中
    "db.exec('UPDATE memories SET last_access_at = ?', [t])",          // ② SQL 视图应命中
    "rep('§15.B 行 17', '代码仍用 `last_access_at`')",                   // ③ 数据，两个视图都不许命中
  ].join('\n')
  const SAMPLE_CODE = stripStrings(SAMPLE)
  const codeHits = SAMPLE_CODE.split('\n').filter((l) => DEPRECATED_FIELD.test(l)).length
  const sqlHits = SAMPLE.split('\n').filter((l) => DEPRECATED_SQL.test(l)).length
  const dataHitInCode = DEPRECATED_FIELD.test(SAMPLE_CODE.split('\n')[2])
  /** 扫描器自检：任一视图失效都必须先在这里红，而不是在"真实源码 0 命中"里假绿 */
  need(codeHits === 1, `剥字符串后应只剩 1 条点号读取（实得 ${codeHits}）——扫描器失效，本条结论不可信`)
  need(sqlHits === 1, `SQL 视图应命中 1 条写在字符串里的读写（实得 ${sqlHits}）——SQL 洞没堵住`)
  need(!dataHitInCode, '纯数据行（文档替换表里的列名）被代码视图误命中 —— 误报没修好')

  const hits = []
  for (const rel of JS_SOURCES) {
    const raw = srcOf(rel)
    const code = stripStrings(raw)
    raw.split('\n').forEach((line, i) => {
      if (DEPRECATED_SQL.test(line)) hits.push(`${rel}:${i + 1} [sql] ${line.trim()}`)
    })
    code.split('\n').forEach((line, i) => {
      if (DEPRECATED_FIELD.test(line)) hits.push(`${rel}:${i + 1} [code] ${line.trim()}`)
    })
  }
  need(hits.length === 0, `发现 ${hits.length} 处对已废弃字段的读取：${hits.slice(0, 3).join(' | ')}`)
  return true
})

check(D, '两轴锚点必须不同：生命周期含 last_user_accessed_at，衰减不含（§5.7 vs §5.3）', () => {
  const dec = req(DEC, 'decay.js')
  need(typeof dec.lifecycleAnchorMs === 'function', 'decay.js 缺 lifecycleAnchorMs（§5.7 需要独立锚点）')
  const mem = { createdAt: iso(-300), lastUserAccessedAt: iso(0), lastReinforcedAt: iso(-300) }
  const lifeAnchor = dec.lifecycleAnchorMs(mem)
  needNear(lifeAnchor, Date.now(), 5000, '§5.7 生命周期锚点应含 last_user_accessed_at')
  // 用 semantic（H=277 → τ≈400 天）避开 0.02 地板，使 300 天仍可反解
  const { days } = daysFromReinforce({ type: 'semantic', createdAt: mem.createdAt, lastReinforcedAt: mem.lastReinforcedAt, lastUserAccessedAt: mem.lastUserAccessedAt, rStrength: 1, sStrength: 0 })
  needNear(days, 300, 1, `衰减仍应按 300 天算（实得 ${days.toFixed(2)} 天）：两轴不得共用时间基准（§5.3 明示）`)
  return true
})

check(D, '真实行注入：按 schema.sql 建库的真实行（snake_case）必须能被正确解读（或存在显式适配器）', () => {
  const dec = req(DEC, 'decay.js')
  const db = freshDb()
  const created = iso(-40)
  const lastReinf = iso(-25)
  const row = insertMem(db, {
    content: 'zzz_probe_real_row_decay', created_at: created, last_reinforced_at: lastReinf,
    s_strength: 0, memory_strength: 1, memory_type: 'episodic',
    last_recalled_at: iso(0), last_user_accessed_at: iso(0), last_access_at: iso(0),
  })
  const stored = db.prepare('SELECT * FROM memories WHERE id = ?').get(row.id)

  // 实现可以要求先过一层 row→view 映射，但映射必须**显式存在**（不能靠猜字段名）
  const adapter = EXPORTS.find((x) => typeof x.value === 'function' && /(toMem|fromRow|rowTo|toView|toMemoryView|mapRow)/i.test(x.name))
  let view = stored
  let via = '真实行直传'
  if (adapter) { view = adapter.value(stored); via = `${adapter.name}(真实行)` }

  const res = dec.reinforceMemory(view, Date.now(), { arousal: 0 })
  const days = solveDays('episodic', 1, 0, res.decayedFrom)
  needNear(days, 25, 0.05,
    `${via} 喂给强化函数时，Δt 应按 last_reinforced_at（25 天）算，实得 ${days.toFixed(3)} 天。` +
    '若为 0，说明实现只认 camelCase 视图对象、且没有显式适配器——真实数据会被静默当成"刚创建、首次强化"')
  return true
})

// ═════════════════════════════  E. §5.3.1 retention_factor  ═════════════════════════════
const E = '§5.3.1 retention_factor'

check(E, '文档 §5.3.1 的硬要求齐全（公式/clamp01/默认恒等/禁二次衰减/读一次/版本记录）', () => {
  need(S.s531, '文档 §5.3.1 切片缺失')
  const s = S.s531
  need(/retention_factor\s*=\s*clamp01\(\s*memory_strength\s*\/\s*normalize_by_type\(type\)\s*\)/.test(s), '找不到 retention_factor 公式原文')
  need(/线性截断到\s*`?\[0,\s*1\]`?/.test(s), '找不到 clamp01 的定义（线性截断到 [0,1]）')
  need(/默认\s*1\.0（恒等映射）/.test(s), '找不到 normalize_by_type 默认恒等（1.0）')
  need(/不得再执行一次时间衰减/.test(s), '找不到"禁止二次时间衰减"')
  need(/读一次/.test(s), '找不到"召回时读一次"')
  need(/algorithmVersion/.test(s), '找不到 algorithmVersion 记录要求')
  return true
})

check(E, '存在 retention_factor 实现（§5.3.1 要求它与 memory_strength 分开命名）', () => {
  const cap = retCap()
  need(!/memory_?strength$/i.test(cap.name.split('#')[1] || ''), `retention 能力被命名为 ${cap.name}：与 memory_strength 混用，§5.3.1 明令两者必须分开命名`)
  return true
})

check(E, 'retentionOf 以 memory_strength 为权威列（§4.2「对外名／唯一权威」），只有缺列才回退 r_strength', () => {
  const entry = fnsMatching(/^retentionOf$/i)[0]
  need(entry, '未发现 retentionOf（§5.3.1「召回时读一次」的入口）；没有它就只能在排序循环里临时算，无法保证只读一次')
  const fn = entry.value
  // 库内两列被 CHECK 强制相等，所以只有在"普通对象"上才观测得到读列优先级
  needNear(fn({ memory_strength: 0.6, r_strength: 0.9, memory_type: 'semantic' }), 0.6, 1e-12,
    '两列都在时必须读 memory_strength（§4.2：memory_strength 是对外名、r_strength 只是库内兼容列）；' +
    '读 r_strength 会让对外展示的强度与排序用的强度分叉')
  needNear(fn({ memory_strength: 0.6, memory_type: 'semantic' }), 0.6, 1e-12, '缺 r_strength 时应读 memory_strength')
  needNear(fn({ r_strength: 0.9, memory_type: 'semantic' }), 0.9, 1e-12, '只有 r_strength（历史行）时应回退到它，不得变成 0')
  needNear(fn({ memory_strength: 1.5, r_strength: 0.2 }), 1, 1e-12,
    '选定权威列后仍须 clamp01（这里应得 1）；若按 r_strength 夹会得到 0.2，说明读列优先级错了')
  return true
})

check(E, 'clamp01 + normalize_by_type 默认恒等：retention_factor(s, type) == clamp01(s / norm(type))', () => {
  const values = req(V, 'values.js')
  const normEntry = EXPORTS.find((x) => /normalize.*by.*type|normalizeByType/i.test(x.name))
  const normTable = normEntry && normEntry.value && typeof normEntry.value === 'object' ? normEntry.value : null
  for (const type of values.MEMORY_TYPES) {
    const divisor = Number(normTable?.[type] ?? 1)
    const want = Math.min(1, Math.max(0, 0.42 / divisor))
    const got = ret(0.42, type)
    needNear(got, want, 1e-12, `${type}：retention_factor(0.42) 应为 ${want}（normalize=${divisor}），实得 ${fmt(got)}`)
  }
  return true
})

check(E, 'clamp01 上截断：strength=1.8 时 retention_factor 恰为 1（不得 >1，也不得做对数/幂变换）', () => {
  const got = ret(1.8, 'episodic')
  needNear(got, 1, 1e-12, `线性截断到 [0,1]，实得 ${fmt(got)}`)
  return true
})

check(E, 'clamp01 下截断：strength=-0.3 时 retention_factor 恰为 0', () => {
  const got = ret(-0.3, 'episodic')
  needNear(got, 0, 1e-12, `线性截断到 [0,1]，实得 ${fmt(got)}`)
  return true
})

check(E, '禁止二次时间衰减：retention_factor 只依赖 (memory_strength, type)，不依赖任何时间', () => {
  const a = ret(0.6, 'semantic')
  const b = ret(0.6, 'semantic')
  needEq(b, a, '同一输入两次调用结果不同（存在隐藏时间依赖）')
  // 若实现接受第三个参数（选项/记忆对象），传入悬殊时间字段也必须不变
  const cap = retCap()
  let withTime
  try {
    withTime = cap.fn(0.6, 'semantic', { now: Date.now(), created_at: '2000-01-01T00:00:00Z', days: 9999 })
  } catch { withTime = a }
  needNear(withTime, a, 1e-12, `时间字段改变了 retention_factor（${fmt(a)} → ${fmt(withTime)}）：§5.3.1 明令不得再衰减一次`)
  return true
})

check(E, 'retention_factor 是线性截断，不做对数/幂变换（§5.3.1「保证可复现」）', () => {
  const seq = [0, 0.25, 0.5, 0.75, 1].map((s) => ret(s, 'semantic'))
  for (let i = 1; i < seq.length; i += 1) {
    need(seq[i] > seq[i - 1], `retention_factor 在 [0,1] 上应严格递增：${fmt(seq)}`)
  }
  const d1 = seq[1] - seq[0]
  const d2 = seq[2] - seq[1]
  needNear(d2, d1, 1e-12, `线性截断要求等间距（d=${fmt([d1, d2])}）：出现对数/幂变换会破坏可复现性`)
  return true
})

check(E, 'retention_factor 幂等：同输入多次调用结果一致（支持"召回时读一次"）', () => {
  const a = ret(0.37, 'episodic')
  const b = ret(0.37, 'episodic')
  needEq(b, a, '同一输入两次调用结果不同：排序迭代里重算会得到不同值，违反 §5.3.1「读一次」')
  return true
})

check(E, '启用归一化必须落参数/可追溯；未启用则全类型恒等（§5.3.1）', () => {
  const values = req(V, 'values.js')
  const params = req(P, 'params.js')
  const normEntry = EXPORTS.find((x) => /normalize.*by.*type|normalizeByType/i.test(x.name))
  const normTable = normEntry && normEntry.value && typeof normEntry.value === 'object' ? normEntry.value : {}
  const nonIdentity = Object.entries(normTable).filter(([, v]) => Number(v) !== 1)
  if (nonIdentity.length === 0) {
    for (const type of values.MEMORY_TYPES) needNear(ret(0.5, type), 0.5, 1e-12, `${type} 默认归一化必须是恒等（§5.3.1）`)
    return true
  }
  const paramText = JSON.stringify(params.getAllParams())
  need(/normal/i.test(paramText),
    `normalize_by_type 启用了非恒等映射（${fmt(nonIdentity)}），但参数表里没有对应键：§5.3.1 要求"必须写入参数并在评分记录里带 algorithmVersion"`)
  return true
})

check(E, 'clamp01 作用在"商"上：clamp01(s / norm)，不是 clamp01(s) / norm（§5.3.1 公式形状）', () => {
  // 归一化表现在全为 1，只有 divisor ≠ 1 时两种写法才分得开（s=1.5, norm=2 → 0.75 vs 0.5）
  const table = EXPORTS.find((x) => /NORMALIZE_BY_TYPE/i.test(x.name))
  const injectable = table && table.value && typeof table.value === 'object' && !Object.isFrozen(table.value)
  if (injectable) {
    const saved = table.value.episodic
    try {
      table.value.episodic = 2
      needNear(ret(1.5, 'episodic'), 0.75, 1e-12,
        'strength=1.5、norm=2 时应得 clamp01(1.5/2)=0.75；若得 0.5，说明是先夹后除')
    } finally {
      table.value.episodic = saved          // 务必还原，否则污染其它用例
    }
    return true
  }
  // 没有注入点（归一化表冻结且恒等）→ 退回源码形状判定：把每个 clamp01(...) 的**平衡括号实参**取出来
  const src = srcOf('core/retention.js')
  need(src.length > 200, `读不到 retention 模块源码（${src.length} 字符），无法判定 clamp 的位置`)
  const calls = []
  for (let i = src.indexOf('clamp01('); i >= 0; i = src.indexOf('clamp01(', i + 1)) {
    let depth = 0
    let j = i + 'clamp01'.length
    for (; j < src.length; j += 1) {
      if (src[j] === '(') depth += 1
      else if (src[j] === ')') { depth -= 1; if (depth === 0) break }
    }
    calls.push({ arg: src.slice(i + 'clamp01('.length, j), after: src.slice(j + 1, j + 40) })
  }
  const quotient = calls.filter((c) => c.arg.includes('/'))
  need(quotient.length > 0,
    '找不到 clamp01(… / …) 形式：§5.3.1 的公式是 clamp01(memory_strength / normalize_by_type(type))，夹的是"商"。' +
    '若写成 clamp01(strength) / norm，strength > norm 时会被低估')
  for (const c of quotient) {
    need(!/^\s*\//.test(c.after),
      `发现 "clamp01(${c.arg.trim()}) ${c.after.trim().slice(0, 12)}"：除法跑到了 clamp01 外面（先夹后除），与 §5.3.1 公式不符`)
  }
  return true
})

check(E, '可复现性原料：ALGORITHM_VERSION 与 configVersion() 同源（§5.3.1 记录要求）', () => {
  const values = req(V, 'values.js')
  const params = req(P, 'params.js')
  const weights = params.getParam('memory.scoring.weights')
  need(typeof values.ALGORITHM_VERSION === 'string' && values.ALGORITHM_VERSION.length > 0, 'ALGORITHM_VERSION 缺失')
  needEq(weights.algorithmVersion, values.ALGORITHM_VERSION, '参数里的 algorithmVersion 与 values.ALGORITHM_VERSION 不是同一真源')
  needEq(typeof params.configVersion(), 'number', 'configVersion() 不可用（§5.3.1 要求每次召回记录 config_version）')
  return true
})

check(E, 'retention_factor 权重入表：§11 的 retention_factor 权重 = 0.20（双向）', () => {
  const params = req(P, 'params.js')
  need(/retention_factor:?\s*\.?20|retention_factor:\s*0\.2/.test(String(S.s11 || '')), '§11 参数表里找不到 retention_factor 权重 0.20')
  needEq(params.getParam('memory.scoring.weights').retention_factor, 0.2, '参数里的 retention_factor 权重')
  return true
})

check(E, '不得出现第二套衰减公式（除 decay 模块外，源码里不应有 Math.exp）', () => {
  const hits = []
  for (const rel of JS_SOURCES) {
    if (/(^|\/)decay\.js$/.test(rel)) continue
    const src = srcOf(rel)
    src.split('\n').forEach((line, i) => {
      if (/Math\.exp\s*\(/.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`)
    })
  }
  need(hits.length === 0, `发现第二处指数衰减：${hits.join(' | ')}（§5.3 只允许一套衰减公式；retention_factor 尤其不得再衰减）`)
  return true
})

// ═════════════════════════════  F. §5.2 去重 / 合并 / 取代  ═════════════════════════════
const F = '§5.2 去重/合并/取代'

check(F, '文档 §5.2 三条硬规则原文在（合并/取代/相似度）', () => {
  need(S.s52, '文档 §5.2 切片缺失')
  const s = S.s52
  need(/同\s*`content_hash`\s*→\s*合并（取更强证据，`access_count` 相加）/.test(s), '找不到「同 content_hash → 合并（取更强证据，access_count 相加）」')
  need(/同\s*`fact_key`\s*且值不同\s*→\s*旧条\s*`status='superseded'`（\*\*不删\*\*），新建 active/.test(s), '找不到 fact_key 取代规则原文')
  need(/2-gram/.test(s), '找不到"当前用 2-gram 相似度"')
  return true
})

function memoryColumns(db) {
  return new Set(db.prepare('PRAGMA table_info(memories)').all().map((r) => r.name))
}
const camelToSnake = (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
/** 返回对象里的行快照（不同实现可能叫 merged / row / memory，或直接返回行本身） */
function snapshotOf(res) {
  if (!res || typeof res !== 'object') return null
  for (const k of ['merged', 'row', 'memory', 'record', 'item', 'result']) {
    if (res[k] && typeof res[k] === 'object' && !Array.isArray(res[k])) return res[k]
  }
  if (res.id !== undefined && res.action === undefined) return res
  return null
}
function sameValue(dbVal, snapVal) {
  if (dbVal === null || dbVal === undefined) return true
  if (snapVal === null || snapVal === undefined) return false
  if (typeof snapVal === 'boolean') return Boolean(dbVal) === snapVal
  if (typeof dbVal === 'number' && typeof snapVal === 'number') return dbVal === snapVal
  return String(dbVal) === String(snapVal)
}
/**
 * 通用"返回快照 == 再读库"对账：把快照里每个能映射到 memories 列的字段与库值逐项比对。
 * 只比库里非 NULL 的列；返回 { compared, diffs }。
 */
function compareSnapshotToDb(db, snap) {
  const cols = memoryColumns(db)
  const row = snap && snap.id !== undefined ? db.prepare('SELECT * FROM memories WHERE id = ?').get(snap.id) : null
  need(row, `返回值里的 id=${fmt(snap && snap.id)} 在 memories 里不存在：返回了库外的行`)
  const compared = []
  const diffs = []
  for (const [k, v] of Object.entries(snap)) {
    const col = cols.has(k) ? k : camelToSnake(k)
    if (!cols.has(col)) continue
    if (row[col] === null || row[col] === undefined) continue
    compared.push(col)
    if (!sameValue(row[col], v)) diffs.push(`${col}: 返回=${fmt(v)} 库=${fmt(row[col])}`)
  }
  return { compared, diffs, row }
}

function scenarioSameHash() {
  const db = freshDb()
  const content = 'zzz_probe_merge_alpha'
  // 刻意**不给 fact_key**：只靠同一个 content_hash 触发合并，避免被 §5.2 的 fact_key 取代分支吃掉
  const a = insertMem(db, { content, access_count: 3, confidence: 0.4, epistemic_status: 'observed', fact_key: null, memory_strength: 0.4 })
  // 无关行（不同 hash）：合并只能动同 hash 的那一条，不得"UPDATE 漏 WHERE"扫全表
  const decoy = insertMem(db, {
    content: 'zzz_probe_unrelated_row', access_count: 7, confidence: 0.33, fact_key: null,
    detail: 'detail_of_unrelated',
  })
  const cand = {
    id: 'zzz_probe_cand_hash', memory_type: 'episodic', content, content_hash: a.content_hash,
    fact_key: null, value: null,
    detail: 'detail_of_candidate_zzz_longer_than_existing',
    access_count: 5, confidence: 0.9, epistemic_status: 'observed', origin: 'heard',
    importance: 0.5, s_strength: 1, memory_strength: 0.8, status: 'active',
    created_at: new Date().toISOString(),
  }
  let res = null
  let threw = null
  try { res = callMerge(db, cand, a) } catch (e) { threw = e }
  return { db, a, cand, res, threw, decoy }
}

check(F, '同 content_hash（无 fact_key）→ action 必须是 merge，不得 insert/supersede', () => {
  const { db, a, res, threw } = scenarioSameHash()
  need(!threw, `调用去重入口抛错（${threw && threw.message}）：§5.2 要求合并，不是失败`)
  const plan = actionOf(res)
  // 精确判 merge：只判"不是 reject"会让"插第二条"或"取代旧条"蒙混过关
  needEq(plan, 'merge', `同 content_hash 的写入决策必须是 merge，实际 ${fmt(plan)}（§5.2「同 content_hash → 合并」）`)
  const rows = db.prepare('SELECT * FROM memories WHERE content_hash = ?').all(a.content_hash)
  const active = rows.filter((r) => r.status === 'active')
  needEq(active.length, 1, `合并后同 hash 的 active 行必须只有 1 条，实际 ${active.length} 条（共 ${rows.length} 条同 hash）`)
  needEq(active[0].id, a.id, '合并应更新既有行，而不是新建一条（幸存行必须是原行）')
  return true
})

check(F, '同 content_hash 合并（结果只有 1 条 active），不得拒绝、不得插第二条', () => {
  const { db, a, res, threw } = scenarioSameHash()
  const rows = db.prepare('SELECT * FROM memories WHERE content_hash = ?').all(a.content_hash)
  const active = rows.filter((r) => r.status === 'active')
  const plan = actionOf(res)
  need(plan !== 'reject', `收到 action=${plan}：§5.2 同 hash 的语义是"合并"，不是拒绝/报错`)
  need(!threw, `调用去重入口抛错（${threw && threw.message}）：§5.2 要求合并，不是失败`)
  need(active.length === 1 || plan === 'merge',
    `同 content_hash 应合并成 1 条 active，实际 ${active.length} 条 active（同 hash 共 ${rows.length} 条），返回动作=${plan ?? '无返回值'}`)
  return true
})

check(F, '合并不得波及无关行（防 UPDATE 漏 WHERE）（§5.2）', () => {
  const { db, decoy } = scenarioSameHash()
  const after = db.prepare('SELECT * FROM memories WHERE id = ?').get(decoy.id)
  need(after, '无关行被删除了：合并只能动同 hash 的那一条')
  needEq(after.access_count, 7, '无关行的 access_count 被改动（UPDATE 少了 id 条件，扫了全表）')
  needEq(after.confidence, 0.33, '无关行的 confidence 被改动')
  needEq(after.status, 'active', '无关行的 status 被改动')
  needEq(after.detail, 'detail_of_unrelated', '无关行的 detail 被改动（§4.2 detail 永不改写）')
  return true
})

check(F, '合并返回值必须与库一致（返回快照 == 再读库，防"库更新了、返回旧快照"）', () => {
  const { db, a, res } = scenarioSameHash()
  const snap = snapshotOf(res)
  need(snap, `合并没有返回行快照（res=${fmt(res)}）：调用方拿到旧值就会写出错误的回执`)
  const { compared, diffs } = compareSnapshotToDb(db, snap)
  need(compared.includes('access_count'),
    `返回快照里没有 access_count，无法与库对账（比过的字段：${fmt([...new Set(compared)])}）`)
  need(diffs.length === 0,
    `返回快照与库不一致：${diffs.join(' | ')}。合并后库已更新（access_count=${a.access_count}+5、memory_strength=max），` +
    '返回值必须是更新后的行，不能是更新前的快照')
  return true
})

check(F, '合并时 access_count 相加（3 + 5 = 8，§5.2 明文）', () => {
  const { db, a, res } = scenarioSameHash()
  const rows = db.prepare('SELECT * FROM memories WHERE content_hash = ?').all(a.content_hash)
  const active = rows.filter((r) => r.status === 'active')
  const dbCount = active.length ? active[0].access_count : null
  const planCount = planNum(res, ['access_count', 'accessCount'])
  need(dbCount === 8 || planCount === 8,
    `合并后 access_count 应为 8（3+5）：库内=${fmt(dbCount)} 计划=${fmt(planCount)}。` +
    '取 max/覆盖/丢失都是错的——§5.2 明写"access_count 相加"')
  return true
})

check(F, '合并结果的证据字段取自输入之一（不得取平均/凭空造值）', () => {
  const { db, a, res } = scenarioSameHash()
  const rows = db.prepare('SELECT * FROM memories WHERE content_hash = ?').all(a.content_hash)
  const active = rows.filter((r) => r.status === 'active')
  const picked = active.length ? active[0] : (res && (res.merged || res.row || res.memory) ? (res.merged || res.row || res.memory) : null)
  need(picked, '合并后既没有库内行也没有返回行')
  need([0.4, 0.9].includes(picked.confidence), `合并后 confidence=${fmt(picked.confidence)}：应取自两行之一（0.4 或 0.9），不得插值`)
  need(['observed', 'confirmed', 'inferred', 'hypothesis', 'disputed', 'retracted'].includes(picked.epistemic_status),
    `合并后 epistemic_status=${fmt(picked.epistemic_status)} 不是 §5.4 的合法值`)
  return true
})

check(F, '不同内容不得合并（合成探针，防"永远返回 merge"的假实现）', () => {
  const db = freshDb()
  // 探针刻意选**零共享 2-gram** 的两段文本：§5.2 允许"语义相似"作为合并判据，
  // 但相似度阈值文档未定义，因此这里只判"明显不同"的必须各自成条。
  const seedText = 'zzz_probe_distinct_alpha'
  const otherText = '完全不同话题：2026 年暴雨预警，出门带伞'
  const a = insertMem(db, { content: seedText, access_count: 1 })
  const cand = {
    id: 'zzz_probe_cand_distinct', memory_type: 'episodic', content: otherText,
    content_hash: sha256(otherText), access_count: 2, status: 'active',
    epistemic_status: 'observed', origin: 'heard', confidence: 0.5, importance: 0.5,
    s_strength: 1, memory_strength: 1, created_at: new Date().toISOString(),
  }
  let res = null
  try { res = callMerge(db, cand, a) } catch { /* 纯决策函数可能不需要 db */ }
  const plan = actionOf(res)
  const rows = db.prepare('SELECT * FROM memories WHERE content_hash IN (?, ?)').all(a.content_hash, cand.content_hash)
  const hashes = new Set(rows.map((r) => r.content_hash))
  need(plan !== 'merge', '两段毫无共同 2-gram 的合成探针被判为 merge：去重函数没有真的看 content_hash / 内容')
  need(hashes.size === 2 || plan === 'insert',
    `不同 hash 且不相似的内容应各自成条（或返回 insert），实际库内只有 ${hashes.size} 个 hash、动作=${plan ?? '无返回值'}`)
  // 补充探针：若实现接受"显式传入已存在行"，它一定能看到 existing —— 此时本断言才对相似度阈值敏感
  const db2 = freshDb()
  const a2 = insertMem(db2, { content: seedText, access_count: 1 })
  let resExplicit = null
  let explicitOk = false
  try { resExplicit = mergeCap().fn(db2, cand, a2); explicitOk = true } catch { explicitOk = false }
  if (explicitOk) {
    const rows2 = db2.prepare('SELECT * FROM memories WHERE content_hash IN (?, ?)').all(a2.content_hash, cand.content_hash)
    const hashes2 = new Set(rows2.map((r) => r.content_hash))
    need(actionOf(resExplicit) !== 'merge' || hashes2.size === 2,
      `显式传入 existing 后，两段零共享 2-gram 的内容被判为 merge（库内仅剩 ${hashes2.size} 个 hash）：` +
      '相似度阈值把"不相似"也当成了"同一件事"，候选内容被静默丢弃')
  }
  return true
})

check(F, '"取更强证据"的强弱序必须显式声明（文档未定义 → 不得自己发明）', () => {
  const decl = EXPORTS.find((x) => /(merge|dedup|evidence).*(strong|winner|prefer|rank|order|key)/i.test(x.name))
  const registryHit = REG ? JSON.stringify([REG.ENUM_OWN || [], REG.CONSTRAINT_OWN || []]) : ''
  const ambig = (() => { try { return fs.readFileSync(path.join(CORE, 'doc-ambiguities.md'), 'utf8') } catch { return '' } })()
  need(decl || /更强证据|stronger/i.test(registryHit) || /更强证据|stronger/i.test(ambig),
    '§5.2 只说"取更强证据"，**未定义**什么算更强（confidence？epistemic 等级？来源优先级？）。' +
    '实现必须显式声明这个序（导出的策略表，或写进 registry.js / doc-ambiguities.md 待裁决），不得隐式拍脑袋')
  return true
})

function scenarioFact(oldValue, newValue, { badKey = null } = {}) {
  const db = freshDb()
  const fk = badKey ?? 'user.zzz_probe.city'
  const a = insertMem(db, { content: `zzz_probe_fact_${oldValue}`, fact_key: fk, value: oldValue, detail: `detail_of_${oldValue}` })
  // 无关行（不同 fact_key）：取代/合并都不得波及其他事实
  const decoy = insertMem(db, {
    content: 'zzz_probe_unrelated_fact', fact_key: 'user.zzz_probe.other', value: 'Other',
    detail: 'detail_of_other', access_count: 7, confidence: 0.33,
  })
  const cand = {
    id: `zzz_probe_cand_${String(newValue).replace(/\W/g, '')}`, memory_type: 'episodic',
    content: `zzz_probe_fact_${newValue}`, content_hash: sha256(`zzz_probe_fact_${newValue}`),
    fact_key: fk, value: newValue, status: 'active', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.6, importance: 0.5, s_strength: 1, memory_strength: 1, access_count: 0,
    created_at: new Date().toISOString(),
  }
  const active = db.prepare("SELECT * FROM memories WHERE fact_key = ? AND status = 'active'").get(fk)
  let res = null
  let threw = null
  try { res = callMerge(db, cand, active || a) } catch (e) { threw = e }
  return { db, a, cand, fk, res, threw, before: active || a, decoy }
}

check(F, '同 fact_key 且值不同 → 旧条 status=superseded（§5.2）', () => {
  const { db, a, fk } = scenarioFact('Beijing', 'Shanghai')
  const old = db.prepare('SELECT * FROM memories WHERE id = ?').get(a.id)
  need(old, '旧条被物理删除了：§5.2 明文"（不删）"')
  needEq(old.status, 'superseded', `旧条 status 应为 superseded，实际 ${fmt(old.status)}`)
  const rows = db.prepare('SELECT * FROM memories WHERE fact_key = ?').all(fk)
  need(rows.some((r) => r.status === 'active'), '同 fact_key 没有 active 条目（新建 active 失败）')
  return true
})

check(F, '取代不得波及别的 fact_key（防 UPDATE 扫全表）（§5.2）', () => {
  const { db, decoy } = scenarioFact('Beijing', 'Shanghai')
  const after = db.prepare('SELECT * FROM memories WHERE id = ?').get(decoy.id)
  need(after, '无关事实被删除了：取代只能动目标 fact_key')
  needEq(after.status, 'active', '别的 fact_key 被误标 superseded（UPDATE 少了 fact_key 条件）')
  needEq(after.value, 'Other', '别的 fact_key 的 value 被改动')
  needEq(after.access_count, 7, '别的 fact_key 的 access_count 被改动')
  return true
})

check(F, '取代返回值必须与库一致（返回快照 == 再读库，防"返回旧行/半成品行"）', () => {
  const { db, res, cand } = scenarioFact('Beijing', 'Shanghai')
  const snap = snapshotOf(res)
  need(snap, `取代没有返回行快照（res=${fmt(res)}）：调用方无法得知新行的 id 与取代链`)
  const { compared, diffs } = compareSnapshotToDb(db, snap)
  need(compared.includes('status') && diffs.length === 0,
    `返回快照与库不一致：${fmt(diffs)}（比过的字段：${fmt([...new Set(compared)])}）`)
  needEq(snap.id ?? null, cand.id, '取代返回的应是新插入的 active 行（id 应为候选的 id），不是被取代的旧行')
  return true
})

check(F, '被取代的旧条不删：detail/content 原样保留（§5.2「不删」）', () => {
  const { db, a } = scenarioFact('Beijing', 'Shanghai')
  const old = db.prepare('SELECT * FROM memories WHERE id = ?').get(a.id)
  need(old, '旧条不存在了')
  needEq(old.detail, 'detail_of_Beijing', '旧条 detail 被改写/清空：§4.2 detail 永不删除')
  needEq(old.value, 'Beijing', '旧条 value 被覆盖：应保留历史，仅改 status')
  return true
})

check(F, '新条为 active，且 supersedes_memory_id 指向旧条（取代链的可遍历性）', () => {
  const { db, fk, a } = scenarioFact('Beijing', 'Shanghai')
  const rows = db.prepare('SELECT * FROM memories WHERE fact_key = ?').all(fk)
  const act = rows.filter((r) => r.status === 'active')
  needEq(act.length, 1, '同 fact_key 只能有 1 条 active（§5.4 干扰抑制 / §5.7「同 fact_key 出现更新事实」）')
  needEq(act[0].supersedes_memory_id, a.id,
    '新条的 supersedes_memory_id 未指向旧条（§4.2 该列用于取代链；否则链断，回放与冲突分析无从下手）')
  needEq(act[0].value, 'Shanghai', 'active 行应是新值')
  return true
})

check(F, '取代链两跳可遍历：A←B←C，A/B 均 superseded，C active', () => {
  const { db, a, fk } = scenarioFact('Beijing', 'Shanghai')
  const b = db.prepare("SELECT * FROM memories WHERE fact_key = ? AND status = 'active'").get(fk)
  need(b, '第二次取代前没有 active 行（第一次取代未成功）')
  const cand = {
    id: 'zzz_probe_cand_shenzhen', memory_type: 'episodic', content: 'zzz_probe_fact_Shenzhen',
    content_hash: sha256('zzz_probe_fact_Shenzhen'), fact_key: fk, value: 'Shenzhen',
    status: 'active', epistemic_status: 'observed', origin: 'heard', confidence: 0.6,
    importance: 0.5, s_strength: 1, memory_strength: 1, access_count: 0, created_at: new Date().toISOString(),
  }
  try { callMerge(db, cand, b) } catch (e) { need(false, `第二次取代抛错：${e.message}`) }
  const rows = db.prepare('SELECT * FROM memories WHERE fact_key = ?').all(fk)
  const act = rows.filter((r) => r.status === 'active')
  needEq(act.length, 1, '同 fact_key 出现多条 active')
  const c = act[0]
  needEq(c.value, 'Shenzhen', 'active 行应为最新值')
  const mb = db.prepare('SELECT * FROM memories WHERE id = ?').get(b.id)
  const ma = db.prepare('SELECT * FROM memories WHERE id = ?').get(a.id)
  needEq(mb.status, 'superseded', '中间条应 superseded')
  needEq(ma.status, 'superseded', '最早条应仍 superseded（不得被复活成 active）')
  needEq(c.supersedes_memory_id, b.id, 'C.supersedes 应指向 B')
  needEq(mb.supersedes_memory_id, a.id, 'B.supersedes 应指向 A')
  return true
})

check(F, '同 fact_key 且值相同 → 走去重/合并，不得 superseded（§5.2 只对"值不同"要求取代）', () => {
  const { db, a, fk, res, threw } = scenarioFact('Beijing', 'Beijing')
  const old = db.prepare('SELECT * FROM memories WHERE id = ?').get(a.id)
  const act = db.prepare("SELECT * FROM memories WHERE fact_key = ? AND status = 'active'").all(fk)
  needEq(act.length, 1, `同 fact_key 同值后 active 条数应为 1，实际 ${act.length}`)
  need(act[0].id === a.id || threw, '同值不应造出第二条记录（应合并到原有记录）')
  needEq(old.status, 'active', '同 fact_key 且值相同时旧条不得变 superseded')
  need(actionOf(res) !== 'supersede', `同值返回了 action=${actionOf(res)}`)
  return true
})

check(F, 'fact_key 键里禁止写值（§4.2）：键里含 value 必须被拒', () => {
  const badKey = 'user.zzz_probe.city=Shanghai'
  const { db, res, threw } = scenarioFact('Beijing', 'Shanghai', { badKey })
  const rows = db.prepare('SELECT * FROM memories WHERE fact_key = ?').all(badKey)
  const rejected = Boolean(threw) || actionOf(res) === 'reject'
  need(rejected || rows.length === 0,
    `fact_key="${badKey}" 被接受并写入：§4.2 明写"键里禁止写值"，实现必须校验并拒绝（写错误码或返回 reject）`)
  return true
})

check(F, '2-gram 语义相似度能力存在（§5.2：合并判定需要语义相似度，当前用 2-gram）', () => {
  const cap = fnsMatching(/(2_?gram|bigram|similar|similari)/i)
  const pend = PEND && typeof PEND.hasPending === 'function' ? PEND.hasPending('相似') || PEND.hasPending('2-gram') : false
  need(cap.length > 0 || pend,
    '未发现 2-gram 相似度实现，且 pending 台账未登记：§5.2 说合并判定需要语义相似度（当前用 2-gram）；' +
    '若改用向量余弦，须按 §5.2 的 [未决] 走裁决，不能默认换成向量')
  return true
})

// ═════════════════════════════  G. §5.4 认知状态与来源  ═════════════════════════════
const G = '§5.4 认知状态与来源'

check(G, 'approve_epistemic() 入口存在（§5.4：升 confirmed 必须走它且带证据）', () => {
  const cap = fnsMatching(/approve.*epistemic|epistemic.*approve/i)
  need(cap.length > 0,
    `未发现 approve_epistemic 入口（现有导出里匹配 0 个）：§5.4「升 confirmed 必须走 approve_epistemic() 且带证据」`)
  return true
})

check(G, 'approve_epistemic 必须带证据，且只改 epistemic 轴（§5.4）', () => {
  const cap = fnsMatching(/approve.*epistemic|epistemic.*approve/i)
  need(cap.length > 0, '未发现 approve_epistemic 入口（§5.4：升 confirmed 必须走它且带证据）')
  const fn = cap[0].value
  const db = freshDb()
  // (b) 主路径先行：带证据应能升到 confirmed，且 origin 不变（origin 编码时定）
  const okRow = insertMem(db, { content: 'zzz_probe_approve_ok', epistemic_status: 'hypothesis', origin: 'inferred' })
  let okRes = null
  try { okRes = fn(db, okRow.id, ['ev_zzz_probe_1']) }
  catch (e) { need(false, `带证据调用 approve_epistemic(db, id, evidence) 失败：${e.message}（契约：db, id, evidence）`) }
  const after = db.prepare('SELECT * FROM memories WHERE id = ?').get(okRow.id)
  needEq(after.epistemic_status, 'confirmed', '带证据后 epistemic_status 应升为 confirmed')
  needEq(after.origin, 'inferred', 'approve_epistemic 改了 origin：§5.4 规定 origin 编码时定、不因阅读/确认而改变')
  need(okRes === undefined || okRes === true || (okRes && okRes.ok !== false), '带证据却返回失败')
  // (a) 无证据必须拒（且不得留下 confirmed）
  const badRow = insertMem(db, { content: 'zzz_probe_approve_bad', epistemic_status: 'hypothesis', origin: 'inferred' })
  let rejected = false
  try {
    const r = fn(db, badRow.id, null)
    rejected = Boolean(r && r.ok === false)
  } catch { rejected = true }
  const badAfter = db.prepare('SELECT * FROM memories WHERE id = ?').get(badRow.id)
  need(rejected, '无证据也放行：§5.4 明写"升 confirmed 必须走 approve_epistemic() 且带证据"，缺证据必须拒绝')
  needEq(badAfter.epistemic_status, 'hypothesis', '无证据被拒后仍改了 epistemic_status（应完全不动）')
  return true
})

check(G, 'approve_epistemic 返回体键集固定：{ok,id,from,to,evidence}，多一个键都不行（§5.4）', () => {
  const entry = fnsMatching(/approve.*epistemic|epistemic.*approve/i)[0]
  need(entry, '未发现 approve_epistemic 入口（§5.4）')
  const db = freshDb()
  const row = insertMem(db, { content: 'zzz_probe_approve_keyset', epistemic_status: 'inferred', origin: 'heard' })
  const ret = entry.value(db, row.id, ['ev_zzz_probe_keyset'])
  need(ret && typeof ret === 'object', `approve_epistemic 应返回对象，实际 ${fmt(ret)}`)
  needEq(JSON.stringify(Object.keys(ret).sort()), JSON.stringify(['evidence', 'from', 'id', 'ok', 'to']),
    `返回体键集必须是 ['evidence','from','id','ok','to']，实际 ${fmt(Object.keys(ret).sort())}：` +
    '多出的键（cacheKey 之类）会顺着返回值泄漏到调用层；少键则调用方拿不到审计所需信息')
  return true
})

check(G, 'approve_epistemic 返回的 from 必须来自库、to 必须 confirmed（§5.4；写常量会掩盖真实前值）', () => {
  const entry = fnsMatching(/approve.*epistemic|epistemic.*approve/i)[0]
  need(entry, '未发现 approve_epistemic 入口（§5.4）')
  const db = freshDb()
  const row = insertMem(db, { content: 'zzz_probe_approve_from', epistemic_status: 'inferred', origin: 'heard' })
  const before = db.prepare('SELECT * FROM memories WHERE id = ?').get(row.id).epistemic_status
  const ret = entry.value(db, row.id, ['ev_zzz_probe_from'])
  need(ret && typeof ret === 'object', `approve_epistemic 应返回审计结果对象，实际 ${fmt(ret)}`)
  needEq(ret.from, before,
    `返回的 from=${fmt(ret.from)} 与库里改前的值 ${fmt(before)} 不一致：from 必须来自库行，写常量（如 'observed'）会让纠正链丢失真实前值`)
  needEq(ret.to, 'confirmed', '返回的 to 必须是 confirmed')
  const after = db.prepare('SELECT * FROM memories WHERE id = ?').get(row.id)
  needEq(after.epistemic_status, 'confirmed', '库里的 epistemic_status 应已变为 confirmed')
  needEq(after.origin, 'heard', 'approve_epistemic 改了 origin：§5.4 规定 origin 编码时定')
  return true
})

check(G, '巩固产出的 epistemic 必须 ⊆ {observed, inferred, hypothesis}（§5.4）', () => {
  need(DOC_CONSOLIDATION.ok, DOC_CONSOLIDATION.error)
  const guard = fnsMatching(/(consolidat|promote|advance).*(epistemic|status)|canConsolidate|assertConsolidat/i)
  const values = req(V, 'values.js')
  need(guard.length > 0,
    `未发现巩固状态守卫（可判定"哪些 epistemic 允许由巩固产出"的实现）：文档要求巩固只能产出 ${fmt(DOC_CONSOLIDATION.value)}，` +
    '这条规则必须有人执行，不能只躺在 values.CONSOLIDATION_EPISTEMIC 里')
  for (const fnEntry of guard) {
    for (const bad of ['confirmed']) {
      let allowed
      try { allowed = fnEntry.value(bad) } catch { allowed = false }
      need(allowed !== true, `${fnEntry.name}("${bad}") 返回 true：巩固不得直接产出 confirmed`)
    }
    for (const good of values.CONSOLIDATION_EPISTEMIC) {
      let allowed
      try { allowed = fnEntry.value(good) } catch { allowed = undefined }
      if (allowed !== undefined) need(allowed === true, `${fnEntry.name}("${good}") 返回 ${fmt(allowed)}：允许的巩固状态被拒`)
    }
  }
  return true
})

check(G, 'origin 不因阅读而改变（§5.4）：源码里没有任何 origin 写路径', () => {
  const hits = []
  for (const rel of JS_SOURCES) {
    const src = srcOf(rel)
    src.split('\n').forEach((line, i) => {
      if (originWriteHit(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`)
    })
  }
  need(hits.length === 0,
    `发现 ${hits.length} 处写 origin 的地方：${hits.slice(0, 3).join(' | ')}。§5.4 规定 origin「编码时定，不因阅读而改变」`)
  return true
})

check(G, '自检：origin 扫描器真的会认写路径、也真的放过插值（否则"没命中"可能是扫描器瞎了）', () => {
  const mustHit = [
    "row.origin = 'said'",
    "  SET origin = ?",
    "mem['origin'] = x",
  ]
  const mustMiss = [
    'throw new Error(`origin=${origin} 不在允许取值内`)',
    "const { origin = 'heard' } = m",
    "if (origin === 'heard') {}",
    "if (origin != null) {}",
  ]
  for (const line of mustHit) need(originWriteHit(line) === true, `扫描器漏判写路径：${line}`)
  for (const line of mustMiss) need(originWriteHit(line) === false, `扫描器误判（这不属于写路径）：${line}`)
  return true
})

check(G, '自检：源码读取器不是空的（"没找到"必须真的是"文件里没有"）', () => {
  const decaySrc = srcOf('core/decay.js')
  need(decaySrc.length > 500, `srcOf('core/decay.js') 只读到 ${decaySrc.length} 字符：读取器坏了，所有"源码里不得出现…"的断言都会假绿`)
  need(/Math\.exp/.test(decaySrc), 'srcOf 读到的 decay.js 里没有 Math.exp：读取路径不对')
  const schemaSrc = srcOf('core/schema.sql')
  need(/last_access_at/.test(schemaSrc), 'srcOf 读不到 schema.sql 里的 last_access_at：下一条"不得读取"的判据会假绿')
  return true
})

check(G, '来源优先级六档有序表存在（§5.4：冲突时参考，不机械覆盖）', () => {
  const cap = EXPORTS.find((x) => /source.*priorit|priorit.*source|origin.*rank/i.test(x.name))
  need(cap, '未发现来源优先级的有序声明（§5.4 给了六档：用户明确表达 > 用户确认 > 原始事件记录 > 多次归纳 > 模型推断 > 未证实假设）')
  const arr = Array.isArray(cap.value) ? cap.value : (cap.value?.order || cap.value?.priority)
  need(Array.isArray(arr) && arr.length === 6, `来源优先级应为 6 档有序数组，实际 ${fmt(arr)}`)
  return true
})

check(G, '两轴互斥：epistemic 与 status 的取值集合不得相交（§4.5）', () => {
  const values = req(V, 'values.js')
  const inter = values.EPISTEMIC_VALUES.filter((v) => values.STATUS_VALUES.includes(v))
  needEq(inter.length, 0, `两轴取值相交：${fmt(inter)}（§4.5：retracted 只属于 epistemic，status 不得有 retracted）`)
  need(values.EPISTEMIC_VALUES.includes('retracted'), 'epistemic 缺 retracted')
  need(!values.STATUS_VALUES.includes('retracted'), 'status 出现 retracted（§4.5 已移除）')
  return true
})

check(G, 'confirmed 不得是默认值（§5.4：只有用户确认或可信证据能升到 confirmed）', () => {
  const m = schemaSql().match(/epistemic_status\s+TEXT\s+NOT NULL\s+DEFAULT\s+'([^']+)'/)
  need(m, 'epistemic_status 没有 NOT NULL DEFAULT 声明')
  need(m[1] !== 'confirmed', `epistemic_status 默认值=${m[1]}：默认 confirmed 等于"没确认就算事实"`)
  return true
})

check(G, 'origin 默认值必须是"heard/said/inferred"之一（编码时定，不由阅读定）', () => {
  need(DOC_ORIGIN.ok, DOC_ORIGIN.error)
  const m = schemaSql().match(/origin\s+TEXT\s+NOT NULL\s+DEFAULT\s+'([^']+)'/)
  need(m, 'origin 缺 NOT NULL DEFAULT 声明')
  need(DOC_ORIGIN.value.includes(m[1]), `origin 默认值 ${fmt(m[1])} 不在 §5.4 五值内`)
  return true
})

// ═════════════════════════════  I. §5.5 巩固  ═════════════════════════════
const I5 = '§5.5 巩固'

const S55 = {
  jobs: safe(() => {
    const out = {}
    for (const line of String(S.s55 || '').split('\n')) {
      const m = line.match(/^\|\s*`(micro|replay|schema)`\s*\|[^\n]*?\*\*(\d+)\s*条\*\*/)
      if (m) out[m[1]] = Number(m[2])
    }
    need(Object.keys(out).length === 3, `§5.5 作业上限表应解析出 micro/replay/schema 三条，实际 ${fmt(out)}`)
    return out
  }, '§5.5 作业上限表'),
  recon: safe(() => {
    const m = String(S.s55 || '').match(/再巩固[\s\S]{0,120}?(\d+)\s*小时窗口[、,]\s*≤\s*(\d+)\s*次[\s\S]{0,80}?confidence\s*>\s*(0?\.\d+)/)
    need(m, '找不到再巩固限幅原文（「6 小时窗口、≤3 次、新证据 confidence >0.7」）')
    return { windowHours: Number(m[1]), maxTimes: Number(m[2]), confidenceMin: Number(m[3]) }
  }, '§5.5 再巩固限幅'),
  summary: safe(() => {
    const m = String(S.s55 || '').match(/摘要质量八检查[^：:]*[：:]\s*([^\n]+)/)
    need(m, '找不到「摘要质量八检查」原文')
    const items = m[1].replace(/[。．.]\s*$/, '').split('/').map((x) => x.trim()).filter(Boolean)
    need(items.length === 8, `§5.5 摘要检查应为 8 项，解析出 ${items.length} 项：${fmt(items)}`)
    return items
  }, '§5.5 摘要八检查'),
  semantic: safe(() => {
    const t = String(S.s55 || '')
    need(/语义化（双痕迹）/.test(t), '找不到「语义化（双痕迹）」原文')
    need(/`detail` 永不删除/.test(t), '找不到「detail 永不删除，只压 R」原文')
    need(/只压 R/.test(t), '找不到「只压 R」原文')
    return true
  }, '§5.5 语义化双痕迹'),
}

/** 再巩固限幅的固定 now（用真实日期但固定，避免 Date.now 抖动） */
const RECON_NOW = Date.parse('2026-11-09T12:00:00.000Z')
const hoursAgo = (h) => new Date(RECON_NOW - h * 3600000).toISOString()

function canRe(patch = {}) {
  const entry = fnsMatching(/^canReconsolidate$/i)[0]
  need(entry, '未发现 canReconsolidate（§5.5「再巩固（读也是写，限幅）」是批 2 范围，必须有人执行）')
  const base = {
    now: new Date(RECON_NOW).toISOString(),
    lastConsolidatedAt: hoursAgo(1),      // 窗口内
    withinWindowCount: 0,
    evidenceConfidence: 0.9,
    contradictsOldGist: false,
    wouldRewriteQuote: false,
    origin: 'inferred',
    wouldRewriteOriginal: false,
  }
  const res = entry.value({ ...base, ...patch })
  need(res && typeof res === 'object' && typeof res.allowed === 'boolean',
    `canReconsolidate 应返回 {allowed:boolean, reasons[]}，实际 ${fmt(res)}`)
  return res
}

check(I5, '§5.5 再巩固限幅原文可解析（窗口小时 / 次数上限 / confidence 门槛）', () => {
  need(S55.recon.ok, S55.recon.error)
  const r = S55.recon.value
  needEq(r.windowHours, 6, '§5.5「6 小时窗口」')
  needEq(r.maxTimes, 3, '§5.5「≤3 次」')
  needEq(r.confidenceMin, 0.7, '§5.5「confidence >0.7」')
  return true
})

check(I5, '§5.5 三作业上限原文可解析（micro/replay/schema）', () => {
  need(S55.jobs.ok, S55.jobs.error)
  needEq(`${S55.jobs.value.micro}/${S55.jobs.value.replay}/${S55.jobs.value.schema}`, '30/60/20', '§5.5 作业上限表')
  return true
})

check(I5, '再巩固正向基线：所有条件都满足时必须 allowed=true（否则后面"拒绝"可能恒真）', () => {
  const res = canRe()
  needEq(res.allowed, true, `干净载荷被判拒绝：${fmt(res.reasons)}`)
  return true
})

check(I5, 'confidence 门槛是严格 ">"0.7：0.7 必须拒、0.71 必须放（§5.5）', () => {
  need(S55.recon.ok, S55.recon.error)
  const c = S55.recon.value.confidenceMin
  needEq(canRe({ evidenceConfidence: c }).allowed, false, `confidence 恰为 ${c} 必须拒（文档写 >，不是 ≥）`)
  needEq(canRe({ evidenceConfidence: c + 0.01 }).allowed, true, `confidence=${c + 0.01} 应允许`)
  needEq(canRe({ evidenceConfidence: c - 0.01 }).allowed, false, `confidence=${c - 0.01} 必须拒`)
  return true
})

check(I5, '窗口内次数上限正好是 3：0/1/2 放行、3 拒绝（§5.5「≤3 次」）', () => {
  need(S55.recon.ok, S55.recon.error)
  const max = S55.recon.value.maxTimes
  for (let n = 0; n < max; n += 1) needEq(canRe({ withinWindowCount: n }).allowed, true, `窗口内已 ${n} 次应放行`)
  needEq(canRe({ withinWindowCount: max }).allowed, false, `窗口内已 ${max} 次必须拒（再来一次就超 ≤${max} 次）`)
  return true
})

check(I5, '6 小时窗口边界正好在 6h（方向不论，但边界位置必须对）（§5.5）', () => {
  need(S55.recon.ok, S55.recon.error)
  const w = S55.recon.value.windowHours
  const inward = canRe({ lastConsolidatedAt: hoursAgo(w - 0.1) }).allowed
  const earlier = canRe({ lastConsolidatedAt: hoursAgo(w - 1) }).allowed
  const outward = canRe({ lastConsolidatedAt: hoursAgo(w + 0.1) }).allowed
  const far = canRe({ lastConsolidatedAt: hoursAgo(w * 2) }).allowed
  needEq(earlier, inward, `窗口内 ${w - 1}h 与 ${w - 0.1}h 必须同侧（实得 ${fmt([earlier, inward])}）`)
  needEq(outward, far, `窗口外 ${w + 0.1}h 与 ${w * 2}h 必须同侧（实得 ${fmt([outward, far])}）`)
  need(inward !== outward,
    `窗口边界必须落在 ${w}h：${w - 0.1}h=${fmt(inward)} 与 ${w + 0.1}h=${fmt(outward)} 结果相同，` +
    '说明窗口长度不是 6 小时（把 6h 改成 12h 这类改动会在这里红）')
  return true
})

check(I5, 'quote 永不改写：wouldRewriteQuote=true 必须拒（§5.5）', () => {
  needEq(canRe({ wouldRewriteQuote: true }).allowed, false, '改写 quote 不得放行（§4.2/§5.5：quote 永不改写）')
  needEq(canRe({ wouldRewriteQuote: false }).allowed, true, '不改写 quote 时不应因此被拒')
  return true
})

check(I5, 'origin=heard 的原话永不改写；非 heard 不受此限（§5.5）', () => {
  needEq(canRe({ origin: 'heard', wouldRewriteOriginal: true }).allowed, false, 'origin=heard 且要改写原话，必须拒')
  needEq(canRe({ origin: 'inferred', wouldRewriteOriginal: true }).allowed, true,
    'origin 不是 heard 时不应套用"原话永不改写"（该保护是 §5.5 专为 origin=heard 设的）')
  return true
})

check(I5, '与旧 gist 矛盾必须拒（§5.5「且不与旧 gist 矛盾」）', () => {
  needEq(canRe({ contradictsOldGist: true }).allowed, false, 'contradictsOldGist=true 必须拒')
  needEq(canRe({ contradictsOldGist: false }).allowed, true, '不矛盾时不应被拒')
  return true
})

const jobsDoc = S55.jobs.ok ? S55.jobs.value : {}
for (const job of Object.keys(jobsDoc)) {
  check(I5, `withinJobLimit('${job}') 边界正好在上限 ${jobsDoc[job]} 条（含等号，§5.5 表）`, () => {
    const entry = fnsMatching(/^withinJobLimit$/i)[0]
    need(entry, '未发现 withinJobLimit（§5.5 的三条上限必须有人执行）')
    const limit = jobsDoc[job]
    needEq(entry.value(job, limit), true, `${job} 恰好 ${limit} 条应允许（"上限 N 条"含等号）`)
    needEq(entry.value(job, limit + 1), false, `${job} ${limit + 1} 条必须拒绝`)
    return true
  })
}

check(I5, 'canReconsolidate 的返回形状不随结论变化（放行与拒绝的键集必须一致）', () => {
  const passing = canRe()
  const refusing = canRe({ evidenceConfidence: 0.1, wouldRewriteQuote: true, contradictsOldGist: true })
  needEq(refusing.allowed, false, '构造的拒绝载荷竟然被放行')
  needEq(JSON.stringify(Object.keys(refusing).sort()), JSON.stringify(Object.keys(passing).sort()),
    `放行与拒绝的返回键集不同：${fmt(Object.keys(passing).sort())} vs ${fmt(Object.keys(refusing).sort())}。` +
    '形状随结论变化会让调用方在某个分支上读到 undefined')
  return true
})

check(I5, 'checkSummary 的返回形状不随结论变化（发布与拦截的键集必须一致）', () => {
  const entry = fnsMatching(/^checkSummary$/i)[0]
  need(entry, '未发现 checkSummary')
  need(S55.summary.ok, S55.summary.error)
  const okRes = entry.value([])
  const badRes = entry.value([S55.summary.value[0]])
  needEq(JSON.stringify(Object.keys(badRes).sort()), JSON.stringify(Object.keys(okRes).sort()),
    `发布与拦截的返回键集不同：${fmt(Object.keys(okRes).sort())} vs ${fmt(Object.keys(badRes).sort())}`)
  return true
})

check(I5, 'semanticize 的返回形状不随入参变化（带/不带 detailR 的键集必须一致）', () => {
  const entry = fnsMatching(/^semanticize$/i)[0]
  need(entry, '未发现 semanticize')
  const plain = entry.value({ detail: 'D1', gist: 'G1' })
  const withR = entry.value({ detail: 'D1', gist: 'G1' }, { detailR: 0.05 })
  needEq(JSON.stringify(Object.keys(withR).sort()), JSON.stringify(Object.keys(plain).sort()),
    `带/不带 detailR 的返回键集不同：${fmt(Object.keys(plain).sort())} vs ${fmt(Object.keys(withR).sort())}`)
  return true
})

check(I5, '语义化保留 detail（detail 永不删除，只压 R）（§5.5）', () => {
  need(S55.semantic.ok, S55.semantic.error)
  const entry = fnsMatching(/^semanticize$/i)[0]
  need(entry, '未发现 semanticize（§5.5 语义化双痕迹）')
  const src = { detail: 'D1', gist: 'G1', quote: 'Q1', occurred_at: '2026-11-09T00:00:00.000Z', valence: 0.2, arousal: 0.6, entities: ['e1'], memory_strength: 0.4 }
  const out = entry.value(src, { detailR: 0.05 })
  need(out && typeof out === 'object', `semanticize 返回 ${fmt(out)}，不是对象`)
  needEq(out.detail, 'D1', 'detail 被删除或改写：§5.5 明写「detail 永不删除，只压 R」')
  for (const f of ['gist', 'quote', 'occurred_at']) need(out[f] !== undefined, `双痕迹字段 ${f} 在语义化后丢失`)
  need(out.valence !== undefined && out.arousal !== undefined, '双痕迹要求保留情绪（valence/arousal），语义化后丢失')
  need(Array.isArray(out.entities), '双痕迹要求保留实体，语义化后 entities 不是数组')
  if (out.detailR !== undefined && out.detailR !== null) {
    needEq(out.detailR, 0.05, 'detailR 应与传入的压缩值一致（"只压 R"指的是这个量，不是 detail）')
  }
  return true
})

check(I5, 'SUMMARY_CHECKS 与 §5.5 八项逐字一致（双向：改一项或加第九项都红）', () => {
  need(S55.summary.ok, S55.summary.error)
  const entry = EXPORTS.find((x) => x.name === 'SUMMARY_CHECKS')
  need(entry, '未导出 SUMMARY_CHECKS（§5.5 摘要质量八检查）')
  const code = entry.value
  need(Array.isArray(code), `SUMMARY_CHECKS 不是数组：${fmt(code)}`)
  needEq(code.length, 8, '§5.5 明写"八检查"，条目数必须为 8')
  const doc = S55.summary.value
  const missing = doc.filter((d) => !code.some((c) => String(c).includes(d) || d.includes(String(c))))
  const extra = code.filter((c) => !doc.some((d) => String(c).includes(d) || d.includes(String(c))))
  need(missing.length === 0 && extra.length === 0,
    `八检查与 §5.5 不一致：代码缺=${fmt(missing)} 文档外=${fmt(extra)}`)
  return true
})

check(I5, '摘要检查：无失败项才发布；任一项失败即不发布（§5.5）', () => {
  const entry = fnsMatching(/^checkSummary$/i)[0]
  need(entry, '未发现 checkSummary（§5.5「任一失败 → 不发布」必须有人执行）')
  const ok = entry.value([])
  needEq(ok && ok.published, true, '没有任何失败项时 published 应为 true')
  need(S55.summary.ok, S55.summary.error)
  const bad = S55.summary.value[0]
  const one = entry.value([bad])
  needEq(one && one.published, false, `命中「${bad}」时 published 应为 false`)
  return true
})

for (const item of (S55.summary.ok ? S55.summary.value : [])) {
  check(I5, `摘要检查逐项生效：「${item}」失败必须不发布（§5.5）`, () => {
    const entry = fnsMatching(/^checkSummary$/i)[0]
    need(entry, '未发现 checkSummary')
    const res = entry.value([item])
    needEq(res && res.published, false, `「${item}」是 §5.5 的八检查之一，命中后不得发布`)
    return true
  })
}

// ═════════════════════════════  J. §4.2 行适配器（rowToMemory）  ═════════════════════════════
const ADP = '§4.2 行适配器'

/** 两行"逐列都不同"的夹具：用来判定某个键是真别名（两行同值）还是凭空多出来的键 */
function adapterFixtures() {
  const db = freshDb()
  const a = insertMem(db, {
    content: 'zzz_probe_map_A', gist: 'gistA', detail: 'detailA', quote: 'quoteA',
    value: 'valA', fact_key: 'zzz_probe_map_key_a',
    memory_strength: 0.31, s_strength: 0.31, access_count: 2, confidence: 0.21, importance: 0.11,
    half_life_days: 31,
  })
  const b = insertMem(db, {
    content: 'zzz_probe_map_B', gist: 'gistB', detail: 'detailB', quote: 'quoteB',
    value: 'valB', fact_key: 'zzz_probe_map_key_b',
    memory_strength: 0.72, s_strength: 0.72, access_count: 9, confidence: 0.83, importance: 0.64,
    half_life_days: 83,
  })
  const read = (r) => db.prepare('SELECT * FROM memories WHERE id = ?').get(r.id)
  return { db, rows: [read(a), read(b)] }
}

/**
 * 视图别名契约 —— **住在实现侧**（`core/memory.js` 的 `VIEW_ALIAS`），判据只读不定义。
 * 理由：契约常量若住在判据里，就没有任何变异体能打到它（判据改自己 = 永远测不出）。
 * 允许集 = PRAGMA 的列名 ∪ 列的 camelCase ∪ VIEW_ALIAS。
 */
function viewAlias() {
  const mem = req(modOf('core/memory.js'), 'memory.js')
  const alias = mem.VIEW_ALIAS
  need(alias && typeof alias === 'object',
    'memory.js 未导出 VIEW_ALIAS：别名契约必须由实现声明（判据里自带一份 = 测不出"偷偷加别名"）')
  return alias
}

check(ADP, 'VIEW_ALIAS 契约逐字：恰好一条 type→memory_type，且冻结（§2.2 数据所有权）', () => {
  const alias = viewAlias()
  needEq(JSON.stringify(Object.keys(alias)), JSON.stringify(['type']),
    `别名表必须恰好是 ['type']，实际 ${fmt(Object.keys(alias))}：多一条就多放行一类越界字段`)
  needEq(alias.type, 'memory_type', '别名 type 必须精确映射到 memory_type（改名即契约变更，需人工复核）')
  need(Object.isFrozen(alias), '别名表必须冻结：可变 = 运行时能被悄悄加宽，变异检验打不到')
  return true
})

check(ADP, 'rowToMemory 只允许 DB 列 / 列的 camelCase / 登记过的别名（不得带出库外键）', () => {
  const entry = fnsMatching(/^rowToMemory$/i)[0]
  need(entry, '未发现 rowToMemory：§5.2 的返回值必须来自库行，需要一个显式适配器，不能靠猜列名')
  const { db, rows } = adapterFixtures()
  const views = rows.map((r) => entry.value(r))
  need(views[0] && typeof views[0] === 'object' && views[1] && typeof views[1] === 'object',
    'rowToMemory 未返回对象')
  const keysA = Object.keys(views[0]).sort()
  const keysB = Object.keys(views[1]).sort()
  needEq(JSON.stringify(keysA), JSON.stringify(keysB),
    '同一个适配器对两行返回的键集必须一致（键集会随数据变化 = 动态拼字段，越界查不出来）')
  const cols = memoryColumns(db)
  const ALIAS = viewAlias()
  const extra = keysA.filter((k) => !cols.has(k) && !cols.has(camelToSnake(k)) && !Object.hasOwn(ALIAS, k))
  needEq(extra.length, 0,
    `适配器带出库外的键：${fmt(extra)}。允许集只有"memories 的列 + 列的 camelCase + ${fmt(Object.keys(ALIAS))}"（§2.2 数据所有权：` +
    '内部字段（cacheKey / displayName / 各种缓存标记）不得出现在交给渲染层的对象上）')
  // 别名必须是真别名：两行都要与目标列的值相等
  for (const [alias, target] of Object.entries(ALIAS)) {
    need(cols.has(target), `别名 ${alias} 指向的列 ${target} 不在 memories 里`)
    for (let i = 0; i < views.length; i += 1) {
      if (!Object.hasOwn(views[i], alias)) continue
      need(sameValue(rows[i][target], views[i][alias]),
        `别名 ${alias} 的值与库列 ${target} 不一致（行${i + 1}）：别名不是"再起个名字"，必须同值`)
    }
  }
  return true
})

/** 视图与视图逐键比对（null/undefined 归为一类，其余严格相等） */
const sameViewValue = (a, b) => {
  const aNull = a === null || a === undefined
  const bNull = b === null || b === undefined
  if (aNull || bNull) return aNull && bNull
  return Object.is(a, b) || (typeof a === 'number' && typeof b === 'number' && a === b)
}

check(ADP, '合并返回值 merged 必须与"再读库 + 同一适配器"逐键相等（键集也要相等）', () => {
  const adapter = fnsMatching(/^rowToMemory$/i)[0]
  need(adapter, '未发现 rowToMemory：无法给 merged 做同源对账')
  const { db, res } = scenarioSameHash()
  const snap = snapshotOf(res)
  need(snap, `合并没有返回行快照（res=${fmt(res)}）`)
  const row = snap.id !== undefined ? db.prepare('SELECT * FROM memories WHERE id = ?').get(snap.id) : null
  need(row, `merged.id=${fmt(snap.id)} 在库里不存在`)
  const fresh = adapter.value(row)
  need(fresh && typeof fresh === 'object', 'rowToMemory(库行) 未返回对象')
  const ka = Object.keys(snap).sort()
  const kb = Object.keys(fresh).sort()
  needEq(JSON.stringify(ka), JSON.stringify(kb),
    `merged 的键集与适配器输出不一致：多=${fmt(ka.filter((k) => !kb.includes(k)))} 少=${fmt(kb.filter((k) => !ka.includes(k)))}。` +
    '包装层不得额外塞字段（渲染层会依赖不该存在的字段）')
  const diffs = kb.filter((k) => !sameViewValue(snap[k], fresh[k])).map((k) => `${k}: merged=${fmt(snap[k])} 重映射=${fmt(fresh[k])}`)
  needEq(diffs.length, 0, `merged 与"再读库再映射"的值不一致：${diffs.join(' | ')}`)
  return true
})

check(ADP, '取代返回值 merged 同样必须与"再读库 + 适配器"逐键相等', () => {
  const adapter = fnsMatching(/^rowToMemory$/i)[0]
  need(adapter, '未发现 rowToMemory')
  const { db, res } = scenarioFact('Beijing', 'Shanghai')
  const snap = snapshotOf(res)
  need(snap, `取代没有返回行快照（res=${fmt(res)}）`)
  const row = snap.id !== undefined ? db.prepare('SELECT * FROM memories WHERE id = ?').get(snap.id) : null
  need(row, `merged.id=${fmt(snap.id)} 在库里不存在`)
  const fresh = adapter.value(row)
  const ka = Object.keys(snap).sort()
  const kb = Object.keys(fresh).sort()
  needEq(JSON.stringify(ka), JSON.stringify(kb),
    `取代返回的 merged 键集与适配器输出不一致：多=${fmt(ka.filter((k) => !kb.includes(k)))} 少=${fmt(kb.filter((k) => !ka.includes(k)))}`)
  const diffs = kb.filter((k) => !sameViewValue(snap[k], fresh[k])).map((k) => `${k}: merged=${fmt(snap[k])} 重映射=${fmt(fresh[k])}`)
  needEq(diffs.length, 0, `取代 merged 与重映射不一致：${diffs.join(' | ')}`)
  return true
})

check(ADP, 'rowToMemory 必须保留 NULL：detail=NULL 不得变 ""（§4.2：NULL 与空串不是一回事）', () => {
  const entry = fnsMatching(/^rowToMemory$/i)[0]
  need(entry, '未发现 rowToMemory')
  const db = freshDb()
  const rNull = insertMem(db, { content: 'zzz_probe_null_detail', detail: null })
  const rEmpty = insertMem(db, { content: 'zzz_probe_empty_detail', detail: '' })
  const read = (r) => db.prepare('SELECT * FROM memories WHERE id = ?').get(r.id)
  const vNull = entry.value(read(rNull))
  const vEmpty = entry.value(read(rEmpty))
  need(vNull && 'detail' in vNull, '适配器没有 detail 键：无法判定 NULL 是否被保留')
  needEq(vNull.detail, null, `detail=NULL 被映射成 ${fmt(vNull.detail)}：NULL（从未写过）与 ""（写了个空的）不能合并`)
  needEq(vEmpty.detail, '', `detail='' 应保持空串，实际 ${fmt(vEmpty.detail)}`)
  need(!Object.is(vNull.detail, vEmpty.detail), 'NULL 与 "" 被映射成同一个值：下游无法区分两种情况')
  return true
})

check(ADP, 'rowToMemory 必须保留 NULL 时间：last_reinforced_at=NULL 不得变 0/""（否则"从未强化"会被当成已强化）', () => {
  const entry = fnsMatching(/^rowToMemory$/i)[0]
  need(entry, '未发现 rowToMemory')
  const db = freshDb()
  const r = insertMem(db, { content: 'zzz_probe_null_reinforced', last_reinforced_at: null })
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(r.id)
  const v = entry.value(row)
  const has = v && ('lastReinforcedAt' in v || 'last_reinforced_at' in v)
  need(has, '适配器里没有 lastReinforcedAt / last_reinforced_at 键：无法判定 NULL 时间是否被保留')
  const val = 'lastReinforcedAt' in v ? v.lastReinforcedAt : v.last_reinforced_at
  need(val === null || val === undefined,
    `last_reinforced_at=NULL 被映射成 ${fmt(val)}：` +
    '§5.3 里"从未强化"（null）与"某个时刻强化过"是两种状态，填 0/""/默认日期会让 S 档位判错')
  return true
})

// ═════════════════════════════  H. 台账 / 双向 / 自设声明  ═════════════════════════════
const H = '台账与双向'

check(H, 'pending 台账本身干净（缺字段/重复 id/docRef 形状）', () => {
  const pend = req(PEND, 'pending.js')
  const problems = pend.ledgerProblems()
  need(Array.isArray(problems), 'ledgerProblems() 未返回数组')
  needEq(problems.length, 0, `台账问题：${problems.slice(0, 5).join(' | ')}`)
  return true
})

check(H, '台账 docAnchor 全部仍在文档里（文档改了就必须同步台账）', () => {
  const pend = req(PEND, 'pending.js')
  need(DOC_TEXT, '文档不可读')
  const missing = pend.anchorMissingIds(DOC_TEXT)
  needEq(missing.length, 0, `锚点失效：${missing.join(',')}`)
  return true
})

check(H, '§5.2 若未实现，必须在批 2 台账显式登记（不得静默空缺）', () => {
  const pend = req(PEND, 'pending.js')
  const implemented = !MERGE_CAP.none
  const rows = pend.pendingByBatch(2).filter((p) => String(p.docRef).includes('§5.2'))
  need(implemented || rows.length > 0,
    `去重/合并/取代（§5.2）既没有实现，也没有在 pending.js 的批 2 登记：` +
    `这会让"没做"看起来像"做完了"。批 2 现有条目=${fmt(pend.pendingByBatch(2).map((p) => p.id))}`)
  if (implemented) {
    need(rows.length === 0, `已实现却在台账里仍挂 ${fmt(rows.map((p) => p.id))}：已实现的条目不得留在待批表`)
  }
  return true
})

check(H, '§5.4 若未实现，必须在批 2 台账显式登记（认知状态/来源）', () => {
  const pend = req(PEND, 'pending.js')
  const implemented = fnsMatching(/approve.*epistemic/i).length > 0
  const rows = pend.pendingByBatch(2).filter((p) => String(p.docRef).includes('§5.4'))
  need(implemented || rows.length > 0,
    `认知状态与来源（§5.4）既没有实现（无 approve_epistemic），也没有批 2 台账条目`)
  if (implemented) need(rows.length === 0, `已实现却仍挂在台账：${fmt(rows.map((p) => p.id))}`)
  return true
})

check(H, '§5.3.1 的台账状态与实现相反（未实现 → 有 P2-RETENTION；已实现 → 台账必须清空）', () => {
  const pend = req(PEND, 'pending.js')
  const entry = pend.pendingById ? pend.pendingById('P2-RETENTION') : null
  const implemented = !RET_CAP.none
  // 两种状态互斥：只能用"实现状态"决定该查哪一边（不得同时要求"必须有"和"必须为 null"）
  if (implemented) {
    needEq(entry, null,
      'retention_factor 已实现（retention.js 可调用），但 P2-RETENTION 仍在待批台账里：' +
      'pending.js 自己的纪律是"已实现的东西不得留在表里"，否则"待批"会变成永久欠条')
    return true
  }
  need(entry, '台账缺 P2-RETENTION：§5.3.1 属批 2 范围且未实现，不登记就会变成"无人负责"')
  needEq(entry.batch, 2, 'P2-RETENTION.batch 应为 2')
  need(String(entry.docRef).includes('§5.3.1'), `P2-RETENTION.docRef=${entry.docRef}，应指向 §5.3.1`)
  return true
})

check(H, '参数键集合与 §11 一致（双向：多一个未登记的参数键也要红）', () => {
  const params = req(P, 'params.js')
  need(DOC_PARAM_KEYS.ok, DOC_PARAM_KEYS.error)
  const codeKeys = Object.keys(params.PARAM_DEFAULTS).sort()
  const docKeys = [...DOC_PARAM_KEYS.value].sort()
  const extra = codeKeys.filter((k) => !docKeys.includes(k))
  const missing = docKeys.filter((k) => !codeKeys.includes(k))
  need(extra.length === 0 && missing.length === 0,
    `参数键与 §11 不一致：代码多=${fmt(extra)} 文档多=${fmt(missing)}。新增参数键（如 memory.dedup.*）必须先回写 §11 或登记为自设`)
  return true
})

check(H, '参数与常量的单一真源校验为空（assertSingleSource）', () => {
  const params = req(P, 'params.js')
  const diffs = params.assertSingleSource()
  needEq(diffs.length, 0, `单一真源被破坏：${fmt(diffs)}`)
  return true
})

check(H, '参数注册表与消费者台账一致（PENDING_CONSUMERS）', () => {
  const params = req(P, 'params.js')
  params.assertRegistryConsistent()
  return true
})

check(H, '批 2 覆盖：§5.2/§5.3.1/§5.4 每条都必须"有实现 或 有台账"（防漏批）', () => {
  const pend = req(PEND, 'pending.js')
  const batch2 = pend.pendingByBatch(2).map((p) => `${p.docRef}`)
  const implementedOf = {
    '§5.2': !MERGE_CAP.none,
    '§5.3.1': !RET_CAP.none,
    '§5.4': fnsMatching(/approve.*epistemic/i).length > 0,
  }
  for (const [sec, implemented] of Object.entries(implementedOf)) {
    // "归属"的两种合法形态：已实现（有模块可调用）或 未实现但已登记待批。
    // 台账里条目被清掉是**实现完成后的正确动作**，因此这里不得再要求 §5.3.1 常驻批 2 台账。
    need(implemented || batch2.some((d) => d.includes(sec)),
      `${sec} 既没有实现、也没有批 2 台账条目（批 2 条目=${fmt(batch2)}）：漏批会让"没做"看起来像"做完了"`)
  }
  return true
})

// ═══════════════════  RF. §5.6.2⑤ 复合分 + §5.3 强化链（第八轮 A 组两条 P0）  ═══════════════════
/**
 * 第八轮 A 组判定两条 P0：
 *   ① 只有衰减没有强化：`decay.reinforceMemory` / `memory.touchRecalled` 零调用者
 *      → `last_recalled_at` / `last_reinforced_at` 从不更新；
 *   ② `retention_factor` 无生产者 → §5.6.2⑤ 复合分里 0.20 的权重恒 0，组装路径从没按文档公式排过序。
 *
 * 本节的 8 条（RF-1…RF-8）全部走**组装/维护的真实入口**（`dlcm.assembleContext({db,…})`、
 * `api.createApi({db})['memory.maintain']`），不碰内部小函数——
 * 因为这两条 P0 的病根正是"内部函数是对的，但没人调用它"。
 *
 * 期望值来源：
 *   · 复合分五个权重：现场从 §5.6.2 ⑤ 的公式块解析（RF-2），并要求与参数表逐项相等；
 *   · retention_factor：§5.3.1 `clamp01(memory_strength / normalize_by_type(type))`；
 *   · S 三档：§5.3 `S += 1（首次）/ +0.5（成功提取）/ +2（高唤醒）`（RF-8）；
 *   · 其余（mood_congruence / time_fit / importance 的取值）来自夹具本身，可手算。
 *
 * 已上报的口径冲突（**本节能红但不替人裁决**）：
 *   §5.3「`last_reinforced_at` 的更新来源（统一口径）：成功提取（recall 命中且**在后续被用户使用**）、
 *   再巩固、高唤醒事件（arousal ≥0.7）。**单纯被召回不更新 `last_reinforced_at`**」
 *   vs 实现 ⑤b 的触发条件 = `last_recalled_at > last_reinforced_at`（召回本身就触发强化）。
 *   RF-6/RF-7 按实现方口径钉住 ⑤b 的**行为**（有则改之、无则红），
 *   但"召回单独能否触发强化"这一条文档裁决**未被任何断言固定**，避免把实现方锁在自相矛盾的期望上。
 */
const RF = '§5.6.2⑤/§5.3 强化链'
const RF_NOW_MS = Date.parse('2026-11-10T09:00:00.000Z')
const RF_ISO = (ms) => new Date(ms).toISOString()
const RF_QUERY = '会议安排'

function rfMem(db, o = {}) {
  const row = insertMem(db, o)
  if (o.valence !== undefined) db.prepare('UPDATE memories SET valence = ? WHERE id = ?').run(o.valence, row.id)
  return row
}
function rfAssemble(db, o = {}) {
  const dlcm = req(modOf('core/dlcm.js'), 'dlcm.js')
  const nowMs = o.nowMs ?? RF_NOW_MS
  return dlcm.assembleContext({
    db, now: RF_ISO(nowMs), nowMs, at: RF_ISO(nowMs),
    query: o.query ?? RF_QUERY, privacyMode: 'local', topK: o.topK ?? 5,
    budget: 2050, available: 2050, sessionId: 'rf-session', turn: 1, model: 'rf-fixture',
    ...(o.extra || {}),
  })
}
function rfRefs(res, label) {
  const refs = res && res.refs
  need(Array.isArray(refs) && refs.length > 0, `${label}：组装结果 refs 为空（refs=${fmt(refs)}）`)
  return refs
}
function rfRef(refs, id) {
  const r = refs.find((x) => String(x.id) === String(id))
  need(r, `refs 里没有 ${id}（实际顺序=${fmt(refs.map((x) => String(x.id)))}）`)
  return r
}
function rfRow(db, id) {
  const r = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
  need(r, `库里没有 ${id}`)
  return r
}
function rfStrengthDump(db) {
  return JSON.stringify(db.prepare(
    'SELECT id, memory_strength, s_strength, r_strength FROM memories ORDER BY id').all())
}
function rfMaintain(db, nowMs = RF_NOW_MS, opts = {}) {
  const apiMod = req(modOf('core/api.js'), 'api.js')
  const inst = apiMod.createApi({ db })
  const out = inst['memory.maintain'](nowMs, opts)
  const data = (out && out.data) ? out.data : out
  need(data && typeof data === 'object', `maintain 返回体不可解析（${fmt(out)}）`)
  need(typeof data.reinforced === 'number',
    `maintain 出参缺 reinforced 计数（实际键=${fmt(Object.keys(data || {}))}）：没有它就无法判定强化步是否真的跑了`)
  return { data, raw: out }
}
/** retention_factor 的期望值（§5.3.1：clamp01(strength / normalize_by_type(type))） */
const RF_NORM = (() => {
  const e = EXPORTS.find((x) => x.name === 'NORMALIZE_BY_TYPE')
  return e && e.value && typeof e.value === 'object' ? e.value : {}
})()
const rfRetentionOf = (strength, type = 'episodic') =>
  Math.min(1, Math.max(0, Number(strength) / (Number(RF_NORM[type] ?? 1) || 1)))

/** §5.6.2 ⑤ 的五个权重：**从文档现场解析**（写死常量会让"文档改了判据不红"） */
const RF_DOC_WEIGHTS = safe(() => {
  const text = sliceDoc('### 5.6.2 融合、门槛与三档召回', '#### 5.6.3')
  need(text && text.length > 200, `§5.6.2 切片缺失或过短（${text ? text.length : 0} 字符）`)
  const m = grab(
    /base\s*=\s*([0-9.]+)·rel_norm\s*\+\s*([0-9.]+)·retention_factor\s*\+\s*([0-9.]+)·I\s*\+\s*([0-9.]+)·mood_congruence\s*\+\s*([0-9.]+)·time_fit/,
    text, '§5.6.2 ⑤ 复合分公式')
  const w = { rel: Number(m[1]), retention_factor: Number(m[2]), I: Number(m[3]), moodFit: Number(m[4]), timeFit: Number(m[5]) }
  const sum = Object.values(w).reduce((a, b) => a + b, 0)
  needNear(sum, 1, 1e-9, `§5.6.2 ⑤ 五个权重之和必须是 1`)
  return w
}, '§5.6.2 ⑤ 复合分公式')

check(RF, 'RF-1 §5.3.1 retention_factor 不再恒 0：refs[].retentionFactor 分别等于各自 strength（clamp01 后），且至少一个非 0', () => {
  const db = freshDb()
  rfMem(db, { id: 'rf1_weak', gist: '会议安排 明天下午三点', memory_strength: 0.35, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  rfMem(db, { id: 'rf1_strong', gist: '会议安排 后天上午十点', memory_strength: 0.95, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  const refs = rfRefs(rfAssemble(db), 'RF-1')
  needEq(refs.length, 2, 'RF-1 夹具应产出 2 条 refs')
  const weak = rfRef(refs, 'rf1_weak')
  const strong = rfRef(refs, 'rf1_strong')
  for (const [id, ref, strength] of [['rf1_weak', weak, 0.35], ['rf1_strong', strong, 0.95]]) {
    need(typeof ref.retentionFactor === 'number',
      `RF-1 ${id} 的 refs[].retentionFactor 不是数字（${fmt(ref.retentionFactor)}）：§5.3.1 的生产者没接到组装路径上`)
    needNear(ref.retentionFactor, rfRetentionOf(strength), 1e-6,
      `RF-1 ${id}：retention_factor 应为 clamp01(${strength}/normalize)=${fmt(rfRetentionOf(strength))}，实际 ${fmt(ref.retentionFactor)}`)
  }
  need(weak.retentionFactor !== 0 || strong.retentionFactor !== 0,
    'RF-1 两条候选的 retention_factor 全是 0：§5.6.2⑤ 里 0.20 的权重仍是死权重')
  need(strong.retentionFactor > weak.retentionFactor,
    `RF-1 strength 0.95 的 retention_factor(${fmt(strong.retentionFactor)}) 未高于 0.35 的(${fmt(weak.retentionFactor)})：retention_factor 没在跟踪 memory_strength`)
  return true
})

check(RF, 'RF-2 §5.6.2⑤ 复合分逐项等于文档公式（0.45·rel_norm+0.20·retention+0.15·I+0.10·mood+0.10·time），误差 < 1e-6；并做 Δfinal=0.20·Δretention 的定量对照', () => {
  need(RF_DOC_WEIGHTS.ok, RF_DOC_WEIGHTS.error)
  const W = RF_DOC_WEIGHTS.value
  const params = req(P, 'params.js')
  const wP = params.getParam('memory.scoring.weights')
  for (const [k, v] of Object.entries(W)) {
    needNear(Number(wP[k]), v, 1e-12, `参数 memory.scoring.weights.${k}=${fmt(wP[k])} 与 §5.6.2 ⑤ 的 ${v} 不一致`)
  }
  const moodValence = 0.6
  const nowMs = RF_NOW_MS                       // "现在" = 2026-11-10T09:00Z（time_fit 的参考时刻）
  const anchorIso = '2026-11-02T00:00:00.000Z'  // 时间锚 ≠ 现在：故意分开，用于判别力自证
  const anchorMs = Date.parse(anchorIso)
  const db = freshDb()
  rfMem(db, { id: 'rf2_p', gist: '会议安排 明天下午三点', memory_strength: 0.35, s_strength: 1, importance: 0.8, valence: 0.4, created_at: '2026-11-01T00:00:00.000Z' })
  rfMem(db, { id: 'rf2_q', gist: '会议安排 后天上午十点', memory_strength: 0.95, s_strength: 1, importance: 0.66, valence: 0.9, created_at: '2026-11-03T00:00:00.000Z' })
  const refs = rfRefs(rfAssemble(db, { nowMs, extra: { moodValence, timeAnchor: anchorIso } }), 'RF-2')
  need(refs.length >= 2, `RF-2 需要 2 条 refs，实际 ${refs.length}`)
  // ── mood_congruence / time_fit 的期望值：从**唯一真源**取，判据里不写第三份公式 ──
  // 依据（逐行可核）：
  //   · 设计文档 §5.6.2 ⑤ 只规定**线性组合与五个权重**（v3.2.8 文档 513–514 行：
  //     `base = 0.45·rel_norm + 0.20·retention_factor + 0.15·I + 0.10·mood_congruence + 0.10·time_fit`）；
  //     同节 593–603 行只规定两项的身份 =「重排特征、独立计算、**不得由 A / T 通道复用**」，
  //     **没有**给出数值口径（"同号=1"、"半衰期 180 天"这类取值文档未定义，
  //     属于 core/doc-ambiguities.md 里登记过的"文档未细化 → 实现须显式声明"一类）。
  //   · 因此这两项的**取值**从唯一真源 `core/retrieval.js` 取：
  //       moodCongruenceOf（retrieval.js:67–81）同号且非零 = 1，异号/零 = 0
  //       timeFitOf      （retrieval.js:48–64）0.5^(|Δt|/180)，**Δt 对"现在"取值**
  //     它们的**语义**由 batch3-pipeline.test.mjs:429–458 / 557–584 独立钉住
  //     （time_fit 随年龄单调不增、与时间锚无关；mood 同号>0 / 负负同号也加分 / 异号=0 /
  //     valence=0 → 0 / 单调），故此处取实现不构成实现自证。
  //   · **参考时刻是"现在"不是"时间锚"**：§5.6.2（v3.2.8 第 603 行）原文
  //     「`time_fit` 回答"它离**现在**多久、该给多少新鲜度权重"」，故期望值里 now = 本次组装的 nowMs。
  //     RF-2 的夹具故意让 时间锚(11-02) ≠ 现在(11-10)，两种取法在 final 上的差 ≈ 3e-3 > 1e-6，
  //     所以"把 now 传成时间锚"这一种回退会被下面的逐项相等直接抓到（更极端的对照见 RF-2b）。
  //   · 本条判据的强度不在这两项的公式上，而在**逐项相加 == refs[].final（<1e-6）**
  //     与**Δfinal = 0.20·Δretention** 两件事上，二者都在本函数里独立算，未放宽。
  const retrieval = req(modOf('core/retrieval.js'), 'retrieval.js')
  const seen = []
  const discriminability = []
  for (const ref of refs) {
    const row = rfRow(db, String(ref.id))
    const tOf = new Date(row.occurred_at ?? row.created_at).getTime() || 0
    const timeFit = retrieval.timeFitOf({ occurred_at: tOf || null, now: nowMs })
    const moodCongruence = retrieval.moodCongruenceOf({ valence: row.valence, moodValence })
    const expected = W.rel * Number(ref.fused) + W.retention_factor * Number(ref.retentionFactor)
      + W.I * Number(row.importance) + W.moodFit * moodCongruence + W.timeFit * timeFit
    needNear(Number(ref.final), expected, 1e-6,
      `RF-2 ${ref.id}：§5.6.2⑤ 期望 ${expected}（rel_norm=${fmt(ref.fused)} retention=${fmt(ref.retentionFactor)} ` +
      `I=${fmt(row.importance)} mood=${fmt(moodCongruence)} time=${fmt(timeFit)}），实际 final=${fmt(ref.final)}；` +
      '逐项权重错、retention 恒 0、mood/time 未参与都会在这里红（不许只判"递增"）')
    seen.push(Number(ref.retentionFactor))
    // 判别力自证（锁住两种回退必须能被上面这条抓到）：
    //   回退 A（旧 dlcm 内联口径）：mood = max(0, 1−|Δvalence|)，time = max(0, 1−|Δt|/365 天)
    //   回退 B（时间锚口径）：time_fit 的参考时刻用 payload.timeAnchor 而不是 now
    // 只有当"权重 × 新旧差值 > 1e-6"时，逐项相等才会红 —— 夹具漂移到"两种口径同值"就等于空测。
    discriminability.push({
      id: String(ref.id),
      moodGap: W.moodFit * Math.abs(moodCongruence - Math.max(0, 1 - Math.abs(moodValence - Number(row.valence ?? 0)))),
      timeGapLinear: W.timeFit * Math.abs(timeFit - (tOf ? Math.max(0, 1 - Math.abs(tOf - nowMs) / (365 * 86400000)) : 0)),
      timeGapAnchor: W.timeFit * Math.abs(timeFit - retrieval.timeFitOf({ occurred_at: tOf || null, now: anchorMs })),
    })
  }
  need(seen.some((x) => x > 0), 'RF-2 夹具里 retention_factor 全为 0：公式的 0.20 项没有被检验到')
  need(discriminability.some((d) => d.moodGap > 1e-6),
    `RF-2 夹具对"mood_congruence 回退成线性差"不可判别（各条 权重×差值=${fmt(discriminability.map((d) => d.moodGap))}）：` +
    '两种口径在本夹具上同值，逐项相等就抓不到回退，必须换 valence 夹具')
  need(discriminability.some((d) => d.timeGapLinear > 1e-6),
    `RF-2 夹具对"time_fit 回退成 365 天线性衰减"不可判别（各条 权重×差值=${fmt(discriminability.map((d) => d.timeGapLinear))}）：` +
    '两种衰减曲线在本夹具上同值，逐项相等就抓不到回退，必须挪 now/created_at')
  need(discriminability.some((d) => d.timeGapAnchor > 1e-6),
    `RF-2 夹具对"time_fit 的参考时刻回退成时间锚"不可判别（各条 权重×差值=${fmt(discriminability.map((d) => d.timeGapAnchor))}）：` +
    '本夹具里 时间锚 与 现在 取值太近，两种取法同值；必须让 anchor≠now（更硬的对照见 RF-2b）')

  // 定量对照：两次单条组装只差 memory_strength → Δfinal 必须恰好 = 0.20 · Δretention
  const single = (strength) => {
    const d = freshDb()
    rfMem(d, { id: 'rf2_only', gist: '会议安排 明天下午三点', memory_strength: strength, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
    const r = rfRefs(rfAssemble(d), 'RF-2 单条对照')
    return rfRef(r, 'rf2_only')
  }
  const lo = single(0.2)
  const hi = single(0.8)
  needNear(Number(hi.fused), Number(lo.fused), 1e-6,
    `RF-2 对照前提被破坏：两次单条组装的 rel_norm 不相等（${fmt(lo.fused)} vs ${fmt(hi.fused)}），Δfinal 不可比`)
  const dRet = Number(hi.retentionFactor) - Number(lo.retentionFactor)
  needNear(dRet, 0.6, 1e-6, `RF-2 对照前提被破坏：Δretention 应为 0.6，实际 ${fmt(dRet)}`)
  needNear(Number(hi.final) - Number(lo.final), W.retention_factor * dRet, 1e-6,
    `RF-2 定量对照：strength 0.2→0.8 时 Δfinal 应恰为 ${fmt(W.retention_factor * dRet)}（0.20×0.6），` +
    `实际 ${fmt(Number(hi.final) - Number(lo.final))}；若为 0，说明 0.20 的权重仍恒 0`)
  return true
})

/**
 * RF-2b：把"time_fit 的参考时刻 = 现在（不是时间锚）"单独判一条。
 *
 * 为什么必须单独一条：RF-2 的夹具里 时间锚(11-02) 与 现在(11-10) 只差 8 天，
 * 两种取法在 final 上的差 ≈ 3e-3 —— 能抓到，但不是"判别性证据"（换一组夹具就可能同值）。
 * 这里把两者拉开到 300+ 天：
 *   · now        = 2026-11-09 → |Δt| = 1 天   → time_fit ≈ 0.996
 *   · timeAnchor = 2026-01-01 → |Δt| = 311 天 → time_fit ≈ 0.302
 *   · 候选 occurred_at = 2026-11-08（明确写库；不用 created_at 兜底，避免"其实没写进去"逃掉）
 * 断言三条：
 *   ① 前提自证：两种取法的 final 期望差 > 0.05（否则本条退化成空测）；
 *   ② refs[].final 必须等于"**按 now** 算"的期望（<1e-6）；
 *   ③ refs[].final 必须与"按锚算"的期望**明显不等**（> 0.05）。
 * 依据：§5.6.2（v3.2.8 第 603 行）「`time_fit` 回答"它离**现在**多久、该给多少新鲜度权重"」，
 *       以及同节 599 行「`time_fit` 是重排特征，独立计算，不得由 T 通道复用」。
 * 反证：把 dlcm 的 `timeFitOf({…, now: nowMs})` 改回 `now: anchorMs` → 本条必红（②红）。
 */
check(RF, 'RF-2b §5.6.2(L603) time_fit 的参考时刻是「现在」不是「时间锚」：now=11-09 / 锚=01-01 / occurred_at=11-08 → final 等于按 now 算（<1e-6）且与按锚算明显不等（>0.05）', () => {
  need(RF_DOC_WEIGHTS.ok, RF_DOC_WEIGHTS.error)
  const W = RF_DOC_WEIGHTS.value
  const retrieval = req(modOf('core/retrieval.js'), 'retrieval.js')
  const nowMs = Date.parse('2026-11-09T00:00:00.000Z')
  const anchorMs = Date.parse('2026-01-01T00:00:00.000Z')
  const occurredMs = Date.parse('2026-11-08T00:00:00.000Z')
  const moodValence = 0.6
  const db = freshDb()
  rfMem(db, {
    id: 'rf2b_only', gist: '会议安排 明天下午三点', memory_strength: 1, s_strength: 1,
    importance: 0.5, valence: 0.4, created_at: new Date(occurredMs).toISOString(),
  })
  const wrote = db.prepare('UPDATE memories SET occurred_at = ? WHERE id = ?')
    .run(new Date(occurredMs).toISOString(), 'rf2b_only')
  needEq(Number(wrote.changes), 1, 'RF-2b 夹具前提：occurred_at 没写进库（候选的时间来源不明确）')
  const refs = rfRefs(rfAssemble(db, {
    nowMs, extra: { moodValence, timeAnchor: new Date(anchorMs).toISOString() },
  }), 'RF-2b')
  const ref = rfRef(refs, 'rf2b_only')
  const row = rfRow(db, 'rf2b_only')
  const tOf = new Date(row.occurred_at).getTime()
  needEq(tOf, occurredMs, `RF-2b 夹具前提：库里的 occurred_at 不是 11-08（实际 ${fmt(row.occurred_at)}）`)

  const tfNow = retrieval.timeFitOf({ occurred_at: tOf, now: nowMs })
  const tfAnchor = retrieval.timeFitOf({ occurred_at: tOf, now: anchorMs })
  const expected = (tf) => W.rel * Number(ref.fused) + W.retention_factor * Number(ref.retentionFactor)
    + W.I * Number(row.importance)
    + W.moodFit * retrieval.moodCongruenceOf({ valence: row.valence, moodValence })
    + W.timeFit * tf
  const byNow = expected(tfNow)
  const byAnchor = expected(tfAnchor)
  // ① 前提自证：两种口径必须差得足够远，否则本条抓不到任何东西
  need(W.timeFit * Math.abs(tfNow - tfAnchor) > 0.05,
    `RF-2b 前提不成立：按 now 的 time_fit(${fmt(tfNow)}) 与按锚的(${fmt(tfAnchor)}) 贡献差只有 ` +
    `${fmt(W.timeFit * Math.abs(tfNow - tfAnchor))} ≤ 0.05，本条会退化成空测（必须让 锚 与 现在 相隔数百天）`)
  // ② final 必须等于"按现在算"
  needNear(Number(ref.final), byNow, 1e-6,
    `RF-2b：§5.6.2(L603)「time_fit 回答"它离现在多久"」—— final 应等于按 **now=${new Date(nowMs).toISOString()}** 算的 ` +
    `${byNow}（time_fit=${fmt(tfNow)}），实际 ${fmt(ref.final)}；` +
    `若实际接近按锚算的 ${byAnchor}（time_fit=${fmt(tfAnchor)}），说明 dlcm 把参考时刻传成了 payload.timeAnchor`)
  // ③ 且必须与"按锚算"明显不等（判别性，不是"两个都接近"）
  need(Math.abs(Number(ref.final) - byAnchor) > 0.05,
    `RF-2b：final(${fmt(ref.final)}) 与"按时间锚算"的期望(${byAnchor}) 差 ${fmt(Math.abs(Number(ref.final) - byAnchor))} ≤ 0.05 —— ` +
    '无法排除"参考时刻用的是时间锚"，本夹具失去判别力')
  return true
})

check(RF, 'RF-3 排序按复合分：「相关性略低但很强」必须排在「相关性高但很弱」之前（判别性证据，非"递增"）', () => {
  const db = freshDb()
  rfMem(db, { id: 'rf3_weak_relevant', gist: '会议安排', memory_strength: 0.05, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  rfMem(db, { id: 'rf3_strong_less', gist: '会议纪要', memory_strength: 1.0, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  const refs = rfRefs(rfAssemble(db), 'RF-3')
  needEq(refs.length, 2, `RF-3 夹具应产出 2 条 refs，实际 ${refs.length}`)
  const weak = rfRef(refs, 'rf3_weak_relevant')
  const strong = rfRef(refs, 'rf3_strong_less')
  // 前提自证：相关性确实是"弱"的那条更高（否则本夹具测不出复合分与纯相关性的差别）
  need(Number(weak.fused) > Number(strong.fused),
    `RF-3 前提不成立：弱候选的 rel_norm(${fmt(weak.fused)}) 未高于强候选(${fmt(strong.fused)})——` +
    '若两者相等，说明 query 没有真正命中（词面通道没跑），这条断言就退化成空测，必须先修夹具/通道')
  need(Number(strong.retentionFactor) > Number(weak.retentionFactor),
    `RF-3 前提不成立：强候选的 retention_factor(${fmt(strong.retentionFactor)}) 未高于弱候选(${fmt(weak.retentionFactor)})`)
  needEq(String(refs[0].id), 'rf3_strong_less',
    `RF-3 顺序错了：refs[0]=${fmt(refs[0].id)}（final=${fmt(refs[0].final)} / rel_norm=${fmt(refs[0].fused)}）。` +
    `§5.6.2⑤ 要求按复合分排序，"强而略低相关"(${fmt(strong.final)}) 应压过"弱而高相关"(${fmt(weak.final)})；` +
    '当前顺序等价于只按 rel_norm 排（0.45 单权重），即复合分没有生效')
  need(Number(refs[0].final) >= Number(refs[1].final),
    `RF-3 refs 顺序与 final 不一致：refs[0].final=${fmt(refs[0].final)} < refs[1].final=${fmt(refs[1].final)}`)
  return true
})

check(RF, 'RF-4 召回触碰：组装后 memories.last_recalled_at 被写成传入的 now，recalledTouched === min(topK, 命中条数)', () => {
  const db = freshDb()
  const ids = ['rf4_a', 'rf4_b', 'rf4_c']
  for (const [i, id] of ids.entries()) {
    rfMem(db, { id, gist: `会议安排 议题${i}`, memory_strength: 0.9 - i * 0.2, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  }
  const topK = 2
  const res = rfAssemble(db, { topK })
  const refs = rfRefs(res, 'RF-4')
  needEq(refs.length, 3, `RF-4 三条候选都应出现在 refs 里，实际 ${refs.length}`)
  need(typeof res.recalledTouched === 'number',
    `RF-4 出参缺 recalledTouched（实际键=${fmt(Object.keys(res || {}))}）：触碰不可观测 = 无法判定 last_recalled_at 有没有写`)
  needEq(res.recalledTouched, Math.min(topK, refs.length),
    `RF-4 recalledTouched 应为 ${Math.min(topK, refs.length)}（topK=${topK} 且命中 ${refs.length} 条）`)
  const nowIso = RF_ISO(RF_NOW_MS)
  const touched = db.prepare('SELECT id, last_recalled_at FROM memories WHERE last_recalled_at IS NOT NULL ORDER BY id').all()
  needEq(touched.length, res.recalledTouched, `RF-4 库内 last_recalled_at 非空的行数(${touched.length}) 与 recalledTouched(${res.recalledTouched}) 不一致`)
  for (const r of touched) needEq(r.last_recalled_at, nowIso, `RF-4 ${r.id} 的 last_recalled_at 必须等于传入的 now(${nowIso})`)
  const topIds = refs.slice(0, topK).map((r) => String(r.id)).sort()
  needEq(JSON.stringify(touched.map((r) => String(r.id)).sort()), JSON.stringify(topIds),
    `RF-4 被触碰的应是 topK 内的那几条（${fmt(topIds)}），实际 ${fmt(touched.map((r) => r.id))}；` +
    '触碰全部候选或只触碰第一条都不对')
  return true
})

check(RF, 'RF-5 触碰不改强度：同一次组装不得修改 memory_strength / s_strength / r_strength（组装前后逐字相同）', () => {
  const db = freshDb()
  rfMem(db, { id: 'rf5_a', gist: '会议安排 明天下午三点', memory_strength: 0.4, s_strength: 1, importance: 0.5, created_at: '2026-11-01T00:00:00.000Z' })
  rfMem(db, { id: 'rf5_b', gist: '会议安排 后天上午十点', memory_strength: 0.72, s_strength: 3, importance: 0.5, created_at: '2026-11-02T00:00:00.000Z' })
  const before = rfStrengthDump(db)
  const res = rfAssemble(db)
  const refs = rfRefs(res, 'RF-5')
  need(refs.length >= 2, `RF-5 需要 ≥2 条 refs，实际 ${refs.length}`)
  need(Number(res.recalledTouched) > 0, 'RF-5 前提不成立：这次组装一条都没触碰（recalledTouched=0），"没改强度"就成了空测')
  const after = rfStrengthDump(db)
  needEq(after, before,
    'RF-5 组装改了强度列：§5.3 三段时间语义里"召回"只记 last_recalled_at，' +
    '强化归 memory.maintain 的强化步；在组装里改 memory_strength 会让"被系统提起一次"就等于"被强化"')
  const r0 = rfRow(db, 'rf5_a')
  needEq(r0.last_reinforced_at, null, 'RF-5 组装写了 last_reinforced_at：§5.3 明写"单纯被召回不更新 last_reinforced_at"')
  return true
})

check(RF, 'RF-6 maintain 强化：last_recalled_at 晚于 last_reinforced_at 的行被强化（strength↑、S↑、时间更新），且不误伤未到期行', () => {
  const db = freshDb()
  rfMem(db, {
    id: 'rf6_due', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: '2026-11-01T00:00:00.000Z', last_recalled_at: '2026-11-10T08:00:00.000Z',
  })
  rfMem(db, {
    id: 'rf6_not_due', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: '2026-11-05T00:00:00.000Z', last_recalled_at: '2026-11-03T00:00:00.000Z',
  })
  rfMem(db, {
    id: 'rf6_never_recalled', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: null, last_recalled_at: null,
  })
  const before = { due: rfRow(db, 'rf6_due'), skip: rfRow(db, 'rf6_not_due'), idle: rfRow(db, 'rf6_never_recalled') }
  const skipDump = (db2) => JSON.stringify(db2.prepare(
    "SELECT id, memory_strength, s_strength, r_strength, last_reinforced_at, last_recalled_at FROM memories WHERE id IN ('rf6_not_due','rf6_never_recalled') ORDER BY id").all())
  const skipBefore = skipDump(db)
  const { data } = rfMaintain(db)
  needEq(data.reinforced, 1,
    `RF-6 reinforced 应为 1（只有 rf6_due 到期），实际 ${fmt(data.reinforced)}；` +
    '0 = 强化步没跑（P0 复发），>1 = 把未到期行也强化了')
  const after = rfRow(db, 'rf6_due')
  need(after.memory_strength > before.due.memory_strength,
    `RF-6 memory_strength 未上升：${fmt(before.due.memory_strength)} → ${fmt(after.memory_strength)}`)
  need(after.memory_strength <= 1 + 1e-12, `RF-6 memory_strength 超过 1：${fmt(after.memory_strength)}`)
  need(after.s_strength > before.due.s_strength,
    `RF-6 s_strength（S）未上升：${fmt(before.due.s_strength)} → ${fmt(after.s_strength)}；§5.3「S 只增」`)
  needEq(after.r_strength, after.memory_strength,
    `RF-6 r_strength 与 memory_strength 不等（${fmt(after.r_strength)} vs ${fmt(after.memory_strength)}）：库内 CHECK 要求两者恒等`)
  needEq(after.last_reinforced_at, RF_ISO(RF_NOW_MS),
    `RF-6 last_reinforced_at 应置为维护时刻 ${RF_ISO(RF_NOW_MS)}，实际 ${fmt(after.last_reinforced_at)}`)
  needEq(skipDump(db), skipBefore,
    'RF-6 未到期的行被改动了（last_reinforced_at ≥ last_recalled_at 或从未召回的行必须一字不动）')
  return true
})

check(RF, 'RF-7 强化幂等：紧接着再跑一次 maintain → reinforced === 0，且三个值逐字不变', () => {
  const db = freshDb()
  rfMem(db, {
    id: 'rf7_due', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: '2026-11-01T00:00:00.000Z', last_recalled_at: '2026-11-10T08:00:00.000Z',
  })
  const first = rfMaintain(db)
  needEq(first.data.reinforced, 1, `RF-7 第一次 maintain 应强化 1 条，实际 ${fmt(first.data.reinforced)}`)
  const snap = JSON.stringify(db.prepare(
    'SELECT id, memory_strength, s_strength, r_strength, last_reinforced_at FROM memories ORDER BY id').all())
  const second = rfMaintain(db)
  needEq(second.data.reinforced, 0,
    `RF-7 第二次 maintain 仍报了 ${fmt(second.data.reinforced)} 条强化：同一次召回被反复强化（§5.3 三段时间语义：强化后 last_reinforced_at 已晚于 last_recalled_at）`)
  const snap2 = JSON.stringify(db.prepare(
    'SELECT id, memory_strength, s_strength, r_strength, last_reinforced_at FROM memories ORDER BY id').all())
  needEq(snap2, snap, 'RF-7 第二次 maintain 改动了强度/时间列（应当完全幂等）')
  return true
})

check(RF, 'RF-8 首次强化的 S 增量 = sFirst（不是 sRetrieve）：从未强化过的行（last_reinforced_at 为空）走「首次」档，两用例对比', () => {
  const d = DD()
  need(d.sFirst !== d.sRetrieve, `§5.3 两档增量必须可区分（实际 sFirst=${fmt(d.sFirst)} sRetrieve=${fmt(d.sRetrieve)}）`)
  const db = freshDb()
  rfMem(db, {
    id: 'rf8_never', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: null, last_recalled_at: '2026-11-10T08:00:00.000Z',
  })
  rfMem(db, {
    id: 'rf8_before', memory_strength: 0.4, s_strength: 1, created_at: '2026-10-01T00:00:00.000Z',
    last_reinforced_at: '2026-11-06T00:00:00.000Z', last_recalled_at: '2026-11-10T08:00:00.000Z',
  })
  const { data } = rfMaintain(db)
  needEq(data.reinforced, 2, `RF-8 两行都应到期被强化，实际 ${fmt(data.reinforced)}`)
  const neverAfter = rfRow(db, 'rf8_never')
  const beforeAfter = rfRow(db, 'rf8_before')
  const dNever = Number(neverAfter.s_strength) - 1
  const dBefore = Number(beforeAfter.s_strength) - 1
  needNear(dBefore, d.sRetrieve, 1e-9,
    `RF-8 对照用例（last_reinforced_at 有值）的 ΔS 应为 sRetrieve=${fmt(d.sRetrieve)}，实际 ${fmt(dBefore)}`)
  needNear(dNever, d.sFirst, 1e-9,
    `RF-8 从未强化过（last_reinforced_at 为空）的行，ΔS 必须是「首次」档 sFirst=${fmt(d.sFirst)}，实际 ${fmt(dNever)}` +
    (Math.abs(dNever - d.sRetrieve) < 1e-9
      ? '（等于 sRetrieve：强化步把 last_reinforced_at 用 created_at 填了，"从未强化"被当成"很久以前强化过"，§5.3.5/§5.3 的「首次」档永远不可达）'
      : ''))
  needNear(dNever - dBefore, d.sFirst - d.sRetrieve, 1e-9,
    `RF-8 两用例的 ΔS 差值应为 sFirst−sRetrieve=${fmt(d.sFirst - d.sRetrieve)}，实际 ${fmt(dNever - dBefore)}`)
  return true
})

// ═════════════════════════════  汇总  ═════════════════════════════
console.log('')
if (fails.length) {
  console.log('=== 失败明细 ===')
  for (const f of fails) {
    console.log(`✗ [${f.section}] ${f.name}`)
    console.log(`    ${f.msg}`)
  }
  console.log('')
}
console.log('=== 分节统计 ===')
for (const [section, s] of sectionStats) {
  console.log(`  ${section}：${s.pass} 通过 / ${s.fail} 失败`)
}
console.log('')
console.log(`结果：${pass} 通过 / ${fail} 失败`)
if (fail > 0) process.exit(1)
