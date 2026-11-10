/**
 * 批 9 判据：§8.1 COG + §8.2 LEARN
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * 一、依据
 *   设计文档：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份（只取 §8.1 / §8.2 切片；不写死版本号）
 *   审核报告：`mind-persona/docs/final-audit.md` §8（结论：整节 DDL only）
 *   本文件是**判据**，不实现、不修改 `next/core/`。失败即"实现没做到"，不是判据错。
 *
 * 二、本批判据对实现的**最小契约**（文档未规定命名 → 判"实现必须显式声明"，
 *    故这里只钉"必须有这个能力"，并接受一组别名，避免用命名差异掩盖缺失）。
 *    任一组缺失 → 该组每条断言都以「实现缺失」红。
 *
 *    COG（可落在 cog.js / cognition.js / beliefs.js / goals.js / plans.js / decisions.js 任一）
 *      1. HORIZONS | GOAL_HORIZONS | HORIZON_VALUES   —— §8.1 四档
 *      2. horizonOf | horizonFromDueAt | classifyHorizon   (dueAt, nowMs) → 'now'|'week'|'month'|'long'
 *      3. addBelief | createBelief | recordBelief        (db, {text, evidence[], at}) → {id, ...}
 *      4. renderBelief | injectBelief | beliefInjection  (belief | {belief, ...}) → 注入文本
 *      5. addGoal | openGoal | createGoal                (db, {title, dueAt, at, progress})
 *      6. closeGoal | finishGoal | completeGoal          (db, id, {outcome:'done'|'aborted', evidence, at})
 *      7. createPlan | openPlan | addPlan                (db, {title, planScope, at})
 *      8. archivePlan | closePlan | retirePlan           (db, id, {at}) → {ok, warnings[], migrated[]}
 *      9. recordDecision | addDecision | decide          (db, {text, basedOn, excluded, at})
 *
 *    LEARN（可落在 learn.js / learning.js / sandbox.js / degradation.js / skills.js 任一）
 *     10. LEARN_STAGES | LEARN_PIPELINE | PIPELINE       —— 8 段有序
 *     11. SAMPLE_BUCKETS | SAMPLE_STRATA | STRATA        —— {normal:8, negative:5, conflict:4, boundary:3}
 *     12. sample20 | sampleSegments | drawSample         (candidate, {seed}) → 20 段
 *     13. DEGRADATION_RULES | DEGRADE_RULES              —— 4 条判据（metric/op/threshold）
 *     14. degradeVerdict | decideDegradation | checkDegradation   (before, after) → {degraded, rules[]}
 *     15. runLearn | runPipeline | learn                 (db, {feedback, at, seed, approve})
 *     16. observeLearning | checkObservation | observe   (db, {learningId, at, before, after})
 *     17. rollbackLearning | rollback | revertLearning   (db, {learningId, at, reason, verdict})
 *     18. LEARNING_LEVELS | AUTO_UPDATE_LEVELS           —— 6 行（学习层级 / 自动更新）
 *     19. autoUpdatePermission | mayAutoUpdate | permissionOf  (level, {permission,confirmed}) → 权限档
 *     20. recordStumble | noteStumble | stumble          (db, {signature, at})
 *     21. solidifySkill | maybeSolidifySkill | learnSkill (db, {signature, at}) → {solidified, skillId}
 *     22. rollbackSkill | revertSkill | rollbackSkillVersion (db, {skillId, at})
 *
 * 三、写法纪律（前 8 批沉淀的 29 条）逐条落点：
 *   1 期望值来自文档            —— §8.2 的 8 段管线 / 8-5-4-3 / >5pp / +1 / 6 行层级表全部**解析文档**得到
 *   2 双向 / 20 双向蕴含        —— "无证据 ⟺ 我猜"用"停 hypothesis→带；有证据→不带"两向夹
 *   3 单向检查是最顽固的漏洞     —— 每条守卫都配反向（正常输入不得抛、不得回滚）
 *   4 返回数组                 —— 排序后逐元素相等 + 无重复 + 类型正确（20 段抽样）
 *   5 返回对象                 —— 列集从 `PRAGMA table_info` 反推，不硬编码
 *   6 纯函数 vs 管线成对        —— horizonOf / degradeVerdict 纯函数 + runLearn/observe 管线
 *   7 守卫配"不该触发时确实没触发" —— 每条 throw 断言旁边必有一条 notThrows
 *   8 夹具让分支不可达         —— 每个桶的候选池都塞满（不足的桶另设夹具）
 *   9 声明必须有行为锚          —— HORIZONS / BUCKETS / RULES / LEVELS 全部配行为断言
 *  10 不得依赖墙钟             —— 全部逻辑时间由载荷传入（at / nowMs），验证落库值等于传入值
 *  11 同一常量用聚合 every+清单 —— horizon 与 due_at 一致性、decisions 非空性
 *  12 文档未定义 → 断言"必须显式声明" —— 第 4 条退化阈值的具体数值（文档没给）
 *  13 单文件、自带计数、末尾结果行、失败 exit(1)
 *  14 等价结论的前提必须锁住     —— "同种子同结果"先锁"候选池未被抽样改写"
 *  15 白名单从文档反推         —— 桶名/层级名从文档表格反推
 *  16 未登记的自设能力要删掉     —— beliefs 出现 epistemic_status 列 / 桶名不在文档集合 → 红
 *  20 双向蕴含                 —— 迁移分支与拒绝分支都接受，但"静默丢失"必定红
 *  21 逃生舱禁令               —— 不把 §8 挂进"待批台账"当免责；待批表出现 §8 条目即红
 *  22 弱靶禁令                 —— 存在性断言一律配差分（抽样换种子、提交版本递增、回滚版本回退）
 *  23 差分优先                 —— 退化判定用"仅改一个量"的差分
 *  24 名额类守恒               —— 20 = 8+5+4+3；计划归档前后 plan_steps 行数不减少
 *  25 反向对照必须存在          —— 四种退化判据各配"恰好不触发"的对照
 *  26 多条早退支必须分别打到     —— 4 条退化判据各自单独触发 4 次
 *  27 同名符号遮蔽             —— 解析实现符号时记录来源文件，重名（多文件同名导出）即红
 *  28 同一语义多处实现会让针脚不唯一 —— 退化判定只认一个入口：多文件各导出一个 `degradeVerdict` 即红
 *  29 一个语义 N 个入口 ⇒ 每入口一条夹具 —— "同 scope 一 active"分别经模块入口与裸 SQL 打两次
 * ─────────────────────────────────────────────────────────────────────────────
  * 断言 id 前缀 = P9（已有稳定 id） —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
const WORKSPACE = path.resolve(CORE, '..', '..', '..')

/* ═══════════════════════════════════════════════════════════════════════════
 * 0. 文档：钉死 `_doc.mjs` 的 PINNED_DOC_VERSION（判据内不写死版本号），只取 §8 切片
 * ═══════════════════════════════════════════════════════════════════════════ */

const PINNED = `心智系统-总体设计-${PINNED_DOC_VERSION}.md`
const DOC_PATH = loadPinnedDoc().path
const DOC = loadPinnedDoc().text

function slice(text, start, end) {
  const i = text.indexOf(start)
  if (i < 0) return ''
  const j = end ? text.indexOf(end, i + start.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}
const S81 = slice(DOC, '### 8.1 COG', '### 8.2 LEARN')
const S82 = slice(DOC, '### 8.2 LEARN', '## 9. 接口')

/** 从文档解析出的期望值（解析不到就是空，后面会红 —— 不允许静默跳过） */
const DOCF = (() => {
  const out = { ok: true, problems: [] }

  // §8.2 管线：``` 代码块 里的 "反馈 → 候选（含证据/置信度）→ …"
  const fence = /```\s*\n([\s\S]*?)\n```/.exec(S82)
  const line = fence ? fence[1].trim() : ''
  const stages = line.split('→').map((s) => s.trim()).filter(Boolean)
  out.stages = stages
  if (stages.length !== 8) out.problems.push(`§8.2 管线解析出 ${stages.length} 段（应为 8）：${line}`)

  // 20 段抽样的四个名额：正常 8 / 负向 5 / 冲突 4 / 边界 3
  const m = /正常\s*(\d+)\s*\/\s*负向\s*(\d+)\s*\/\s*冲突\s*(\d+)\s*\/\s*边界\s*(\d+)/.exec(S82)
  out.buckets = m
    ? { normal: Number(m[1]), negative: Number(m[2]), conflict: Number(m[3]), boundary: Number(m[4]) }
    : null
  if (!m) out.problems.push('§8.2 未解析到"正常 8 / 负向 5 / 冲突 4 / 边界 3"')

  // "退化"判据四条：① … >5pp；② … +1 及以上；③ … 下降；④ … 超阈值
  const degLine = /以下任一成立：([\s\S]*?)\n/.exec(S82)
  const degText = degLine ? degLine[1] : ''
  out.degradeText = degText
  const rules = (degText.match(/[①②③④]/g) || []).length
  out.degradeRules = rules
  if (rules !== 4) out.problems.push(`§8.2 "退化"判据解析出 ${rules} 条（应为 4）`)
  const pp = /(\d+(?:\.\d+)?)\s*pp/.exec(degText)
  out.ppThreshold = pp ? Number(pp[1]) : null
  if (!pp) out.problems.push('§8.2 未解析到 pp 阈值（>5pp）')
  const plus = /\+(\d+)/.exec(degText)
  out.tabooDelta = plus ? Number(plus[1]) : null
  if (!plus) out.problems.push('§8.2 未解析到违禁词命中增量（+1 及以上）')

  // 学习层级 6 行（表格：| 学习层级 | 自动更新 |）
  const tbl = slice(S82, '| 学习层级 | 自动更新 |')
  out.levels = []
  for (const row of tbl.split('\n')) {
    const t = row.trim()
    if (!t.startsWith('|')) continue
    const cells = t.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
    if (cells.length !== 2) continue
    if (cells[0] === '学习层级' || /^-+$/.test(cells[0])) continue
    out.levels.push([cells[0].replace(/\*\*/g, ''), cells[1].replace(/\*\*/g, '')])
  }
  if (out.levels.length !== 6) out.problems.push(`§8.2 学习层级表解析出 ${out.levels.length} 行（应为 6）`)
  out.neverLevel = (out.levels.find((r) => r[1].includes('不允许自动修改')) || [])[0] || null
  if (!out.neverLevel) out.problems.push('§8.2 学习层级表未解析到"不允许自动修改"那一行')

  // §8.1 纪律原文锚（断言"注入必须带我猜"来自文档，不是我自己发明的）
  out.guessAnchor = /无证据的信念只能停在\s*`?hypothesis`?[，,]?\s*注入时必须带/.test(S81)
  if (!out.guessAnchor) out.problems.push('§8.1 未解析到"无证据→hypothesis / 注入带『我猜』"纪律原文')

  out.horizons = /now\s*\/\s*week\s*\/\s*month\s*\/\s*long/.test(S81)
  if (!out.horizons) out.problems.push('§8.1 未解析到 horizon 四档 now/week/month/long')
  out.horizonBands = /今天\s*\/\s*7\s*天\s*\/\s*30\s*天\s*\/\s*更长/.test(S81)
  if (!out.horizonBands) out.problems.push('§8.1 未解析到 horizon 按截止时间的四档边界：今天/7天/30天/更长')
  out.oneActive = /同一\s*`?plan_scope`?\s*内只允许一个\s*active\s*plan/.test(S81)
  if (!out.oneActive) out.problems.push('§8.1 未解析到"同一 plan_scope 内只允许一个 active plan"')
  out.archiveCheck = /未完成步骤[\s\S]{0,40}未履行承诺[\s\S]{0,40}待执行任务/.test(S81)
  if (!out.archiveCheck) out.problems.push('§8.1 未解析到归档前必须检查：未完成步骤/未履行承诺/待执行任务')
  out.excluded = /排除了什么[\s\S]{0,20}`?excluded`?/.test(S81)
  if (!out.excluded) out.problems.push('§8.1 未解析到 decisions 必须记 excluded')
  out.twoThings = /信念是["“]她以为["”][\s\S]{0,30}与\s*`?epistemic_status`?\s*是两件事/.test(S81)
  if (!out.twoThings) out.problems.push('§8.1 未解析到"信念是『她以为』，与 epistemic_status 是两件事"')
  out.observe7 = /观察期\s*7\s*天内任一判据触发即回滚/.test(S82)
  if (!out.observe7) out.problems.push('§8.2 未解析到"观察期 7 天内任一判据触发即回滚"')
  out.noStack = /不允许[\s\S]{0,10}同类变更叠加提交/.test(S82)
  if (!out.noStack) out.problems.push('§8.2 未解析到"观察期内不允许同类变更叠加提交"')
  out.keepAfterRollback = /回滚后保留候选、证据、diff、判据数值/.test(S82)
  if (!out.keepAfterRollback) out.problems.push('§8.2 未解析到"回滚后保留候选/证据/diff/判据数值"')
  out.specNoModel = /"退化"必须是\*\*上面列出的可测条件\*\*，不得由模型自行判断/.test(S82)
  if (!out.specNoModel) out.problems.push('§8.2 未解析到 [规范]"退化不得由模型自行判断"')
  out.skill3 = /反复踩坑\s*≥?\s*3\s*次才固化/.test(S82)
  if (!out.skill3) out.problems.push('§8.2 未解析到"反复踩坑 ≥3 次才固化"')
  out.skillRollback = /`?skill_versions`?\s*可回滚/.test(S82)

  out.ok = out.problems.length === 0
  return out
})()

/* ═══════════════════════════════════════════════════════════════════════════
 * 1. 计数与断言工具（自带计数；末尾一行结果；失败 exit 1）
 * ═══════════════════════════════════════════════════════════════════════════ */

const A = { pass: 0, fail: 0 }
const BY_CAT = { 实现缺失: 0, 文档未定义: 0, 实现不符: 0 }
const FAIL_LINES = []
const SECT = []
let CUR = '§0 前置'
/**
 * 建库失败标记（按小节重置）。
 *
 * 为什么需要它：schema.sql 一旦语法坏掉，`db.exec` 会抛，"整套崩"就等于**没有判据**
 * （崩溃红不算覆盖）。所以这里取"不崩、逐条红"：`freshDb()` 失败不抛，改为把
 * 一个空壳库喂给下面所有断言，并让本节每一条断言都判红。
 */
let DB_BROKEN = null
function section(name) {
  CUR = name
  DB_BROKEN = null
  SECT.push({ name, p0: A.pass, f0: A.fail })
}

/** 实现缺失时把"该有的断言"逐条红出来（否则整块被 if 吞掉 = 假通过，纪律 21） */
function miss(ids, why) {
  for (const id of ids) red(id, '实现缺失', why)
}

function red(id, cat, msg) {
  A.fail++
  BY_CAT[cat] = (BY_CAT[cat] || 0) + 1
  FAIL_LINES.push(`  ✗ [${CUR}] ${id} 〔${cat}〕${msg}`)
  return false
}
function ok(cond, id, msg, cat = '实现不符') {
  if (DB_BROKEN) return red(id, '实现不符', `${msg}（建库失败：${DB_BROKEN}）`)
  if (cond) { A.pass++; return true }
  return red(id, cat, msg)
}
/** 纯文本断言：不依赖建库是否成功（schema 语法坏了也能给出准确信号） */
function txtOk(cond, id, msg, cat = '实现不符') {
  if (cond) { A.pass++; return true }
  return red(id, cat, msg)
}
function show(v) {
  try {
    if (v === undefined) return 'undefined'
    const s = typeof v === 'string' ? v : JSON.stringify(v)
    return s.length > 220 ? s.slice(0, 220) + '…' : s
  } catch { return String(v) }
}
function eq(actual, expected, id, msg = '', cat = '实现不符') {
  if (DB_BROKEN) return red(id, '实现不符', `${msg}（建库失败：${DB_BROKEN}）`)
  const a = show(actual), b = show(expected)
  if (a === b) { A.pass++; return true }
  return red(id, cat, `${msg ? msg + '：' : ''}期望 ${b}，实际 ${a}`)
}
function eqNum(actual, expected, id, msg = '', eps = 1e-9, cat = '实现不符') {
  if (DB_BROKEN) return red(id, '实现不符', `${msg}（建库失败：${DB_BROKEN}）`)
  if (typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= eps) { A.pass++; return true }
  return red(id, cat, `${msg ? msg + '：' : ''}期望 ${expected}（±${eps}），实际 ${show(actual)}`)
}
const sortStr = (arr) => Array.from(arr ?? []).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).sort()
function setEq(actual, expected, id, msg = '', cat = '实现不符') {
  if (DB_BROKEN) return red(id, '实现不符', `${msg}（建库失败：${DB_BROKEN}）`)
  const a = sortStr(actual), b = sortStr(expected)
  if (JSON.stringify(a) === JSON.stringify(b)) { A.pass++; return true }
  const extra = a.filter((x) => !b.includes(x))
  const missing = b.filter((x) => !a.includes(x))
  return red(id, cat, `${msg ? msg + '：' : ''}多出 ${show(extra)}，缺少 ${show(missing)}`)
}
function hasDup(arr) {
  const s = new Set(), d = new Set()
  for (const x of arr ?? []) { const k = typeof x === 'string' ? x : JSON.stringify(x); if (s.has(k)) d.add(k); s.add(k) }
  return [...d]
}
/** 聚合检查 + 违规者清单（纪律 11） */
function every(items, pred, id, msg, cat = '实现不符') {
  if (DB_BROKEN) return red(id, '实现不符', `${msg}（建库失败：${DB_BROKEN}）`)
  const bad = (items ?? []).filter((x) => !pred(x))
  if (!bad.length) { A.pass++; return true }
  return red(id, cat, `${msg}；违规 ${bad.length} 条：${show(bad.slice(0, 6))}`)
}

/** 同步调用并收敛结果 */
function T(fn) {
  try { return { ok: true, value: fn() } } catch (e) { return { ok: false, error: e } }
}
/** 允许实现返回 Promise（管线可能异步）：收敛成同步结果 */
async function S(fn) {
  try {
    let v = fn()
    if (v && typeof v.then === 'function') v = await v
    return { ok: true, value: v }
  } catch (e) { return { ok: false, error: e } }
}
const errText = (r) => (r.error && (r.error.message || String(r.error))) || ''

/* ═══════════════════════════════════════════════════════════════════════════
 * 2. 夹具
 * ═══════════════════════════════════════════════════════════════════════════ */

const SCHEMA = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')

/**
 * 建库。**失败不抛**：返回一个空壳库（读 → 空 / 写 → 静默成功），
 * 并把本节标成 DB_BROKEN，让每条断言各自红。
 *
 * 反例（改之前）：schema.sql 语法一坏，`db.exec` 抛在夹具里 → 整个文件崩 →
 * 剩下的 200 多条断言一条都没跑，看上去像"判据挂了"而不是"实现挂了"。
 */
function poisonDb() {
  const row = new Proxy({}, { get: () => 0, has: () => false })
  const stmt = {
    get: () => row,
    all: () => [],
    run: () => ({ changes: 0, lastInsertRowid: 0 }),
    iterate: () => [],
    columns: () => [],
  }
  return { prepare: () => stmt, exec: () => {}, close: () => {}, open: true, __poison: true }
}
function freshDb() {
  try {
    const db = new DatabaseSync(':memory:')
    db.exec(SCHEMA)
    return db
  } catch (e) {
    DB_BROKEN = `${(e && e.message) || e}`.slice(0, 160)
    return poisonDb()
  }
}
const T0 = '2026-03-01T00:00:00.000Z'
const DAY = 86400000
/** 逻辑时间：全部由载荷传入，判据自身不取墙钟（纪律 10） */
const at = (plusMs = 0) => new Date(Date.parse(T0) + plusMs).toISOString()

function cols(db, table) {
  try { return db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((r) => r.name) } catch { return [] }
}
function tableExists(db, name) {
  try { return !!db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(name) } catch { return false }
}
function insertMemory(db, { id, epistemic = 'observed' } = {}) {
  try {
    db.prepare(`INSERT INTO memories (id, memory_type, gist, epistemic_status, created_at)
                VALUES (?, 'semantic', ?, ?, ?)`).run(id, `gist-${id}`, epistemic, T0)
  } catch { /* 建库失败时由 DB_BROKEN 统一判红，这里不再抛 */ }
  return id
}
/** 候选（供 20 段抽样）：同时给 segments 数组与 pools 表，兼容两种实现形态 */
function makeCandidate(tag = 'c', { normal = 12, negative = 8, conflict = 6, boundary = 5 } = {}) {
  const segments = []
  const pools = { normal: [], negative: [], conflict: [], boundary: [] }
  const push = (bucket, n) => {
    for (let i = 0; i < n; i++) {
      const id = `${tag}-${bucket}-${i}`
      segments.push({ id, bucket, text: `${bucket} 段 ${i}`, expect: bucket })
      pools[bucket].push(id)
    }
  }
  push('normal', normal); push('negative', negative); push('conflict', conflict); push('boundary', boundary)
  return { id: `cand-${tag}`, tag, segments, pools }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 3. 实现符号解析（记录来源文件；同名多来源 → 红，纪律 27/28）
 * ═══════════════════════════════════════════════════════════════════════════ */

const COG_FILES = ['cog.js', 'cognition.js', 'beliefs.js', 'belief.js', 'goals.js', 'plans.js', 'decisions.js']
const LEARN_FILES = ['learn.js', 'learning.js', 'sandbox.js', 'degradation.js', 'skills.js', 'skill.js']
const BASE_FILES = ['values.js', 'epistemic.js', 'registry.js', 'pending.js', 'api.js', 'params.js']

const MODS = {}   // file → namespace
for (const f of [...new Set([...BASE_FILES, ...COG_FILES, ...LEARN_FILES])]) {
  const p = path.join(CORE, f)
  if (!fs.existsSync(p)) continue
  try { MODS[f] = await import(`file:///${p.replace(/\\/g, '/')}`) } catch (e) {
    MODS[f] = { __importError: e }
  }
}
const COG_MODS = COG_FILES.filter((f) => MODS[f] && !MODS[f].__importError)
const LEARN_MODS = LEARN_FILES.filter((f) => MODS[f] && !MODS[f].__importError)

/** 在指定文件集里找符号；返回 {value, from, count} */
function resolve(aliases, files = [...COG_FILES, ...LEARN_FILES], kind = 'any') {
  const hits = []
  for (const f of files) {
    const ns = MODS[f]
    if (!ns || ns.__importError) continue
    for (const a of aliases) {
      const v = ns[a]
      if (kind === 'function' ? typeof v === 'function' : v !== undefined) hits.push({ value: v, from: f, name: a })
    }
  }
  return { value: hits[0]?.value, from: hits[0]?.from, name: hits[0]?.name, count: hits.length, hits, aliases }
}
const FN = (aliases, files) => resolve(aliases, files, 'function')
const CONST = (aliases, files) => resolve(aliases, files, 'any')

/* ═══════════════════════════════════════════════════════════════════════════
 * 4. §0 前置：文档解析 + 实现符号（缺什么，后面全红，且分类为"实现缺失"）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§0 前置')
// P9-000：原来写成 `DOC.includes('v3.2.6') || PINNED.includes('v3.2.6')` —— 第二个分支是**自己说自己**，
// 永远为真，等于没断。改为两侧都必须落在钉死版本上：载入的文件名 = PINNED，且**首行标题**声明同一版本号
// （只查首行，不查全文：v3.2.8 的版本格/§16 会引用 v3.2.7，全文 includes 会假绿）。
// 期望值是 `_doc.mjs` 的 PINNED_DOC_VERSION，**本文件不写死版本号**（换基准只改 pin）。
const PINNED_VERSION = PINNED_DOC_VERSION
ok(DOC_PATH.endsWith(PINNED) && String(DOC.split('\n')[0] || '').includes(PINNED_VERSION), 'P9-000',
  `文档版本必须钉在 ${PINNED_VERSION}：载入=${DOC_PATH}；首行=${JSON.stringify(String(DOC.split('\n')[0] || '').slice(0, 70))}`)
ok(S81.length > 300, 'P9-001', `§8.1 切片过短（${S81.length} 字）——章节锚点变了？`)
ok(S82.length > 600, 'P9-002', `§8.2 切片过短（${S82.length} 字）——章节锚点变了？`)
ok(DOCF.ok, 'P9-003', `§8 文档解析失败：${show(DOCF.problems)}`, '文档未定义')

const SYM = {
  horizons: CONST(['HORIZONS', 'GOAL_HORIZONS', 'HORIZON_VALUES']),
  horizonOf: FN(['horizonOf', 'horizonFromDueAt', 'classifyHorizon', 'horizonFor']),
  addBelief: FN(['addBelief', 'createBelief', 'recordBelief']),
  renderBelief: FN(['renderBelief', 'injectBelief', 'beliefInjection', 'renderBeliefText']),
  addGoal: FN(['addGoal', 'openGoal', 'createGoal']),
  closeGoal: FN(['closeGoal', 'finishGoal', 'completeGoal', 'abandonGoal']),
  createPlan: FN(['createPlan', 'openPlan', 'addPlan']),
  archivePlan: FN(['archivePlan', 'closePlan', 'retirePlan']),
  recordDecision: FN(['recordDecision', 'addDecision', 'decide']),
  stages: CONST(['LEARN_STAGES', 'LEARN_PIPELINE', 'PIPELINE']),
  buckets: CONST(['SAMPLE_BUCKETS', 'SAMPLE_STRATA', 'STRATA']),
  sample20: FN(['sample20', 'sampleSegments', 'drawSample', 'sample20Segments']),
  rules: CONST(['DEGRADATION_RULES', 'DEGRADE_RULES']),
  verdict: FN(['degradeVerdict', 'decideDegradation', 'checkDegradation', 'degradationVerdict']),
  runLearn: FN(['runLearn', 'runPipeline', 'learn']),
  observe: FN(['observeLearning', 'checkObservation', 'observe']),
  rollback: FN(['rollbackLearning', 'rollback', 'revertLearning']),
  levels: CONST(['LEARNING_LEVELS', 'AUTO_UPDATE_LEVELS']),
  permission: FN(['autoUpdatePermission', 'mayAutoUpdate', 'permissionOf']),
  stumble: FN(['recordStumble', 'noteStumble', 'stumble']),
  solidify: FN(['solidifySkill', 'maybeSolidifySkill', 'consolidateSkill', 'learnSkill']),
  rollbackSkill: FN(['rollbackSkill', 'revertSkill', 'rollbackSkillVersion']),
}
for (const [k, r] of Object.entries(SYM)) {
  ok(!!r.value, `P9-CONTRACT-${k}`,
    `实现未提供 ${r.aliases.join('｜')}（文件头"最小契约"第 ${Object.keys(SYM).indexOf(k) + 1} 项；已扫 ${[...COG_FILES, ...LEARN_FILES].join('/')}）`, '实现缺失')
}
// 纪律 27/28：同一语义不得多处**实现**（同一文件里的别名不算；多文件各实现一份 → 针脚不唯一）
for (const k of ['verdict', 'sample20', 'horizonOf']) {
  const r = SYM[k]
  const files = [...new Set((r.hits || []).map((h) => h.from))]
  ok(files.length <= 1, `P9-CONTRACT-UNIQ-${k}`,
    `${k} 在 ${show((r.hits || []).map((h) => `${h.from}:${h.name}`))} 多处导出，涉及文件 ${show(files)}——同一语义多入口会让变异针脚不唯一`, '实现不符')
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 5. §8.1 COG —— DDL 层（这批不依赖实现；反推列集，不硬编码）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.1-DDL')
{
  const db = freshDb()
  for (const t of ['beliefs', 'belief_evidence', 'goals', 'plans', 'plan_steps', 'decisions', 'skill_versions']) {
    ok(tableExists(db, t), `P9-DDL-${t}`, `§8 要求的表 ${t} 未建（schema.sql）`)
  }

  // 信念 + 证据：列集从 PRAGMA 反推；多出的列必须登记（纪律 16）
  const beliefCols = cols(db, 'beliefs')
  ok(beliefCols.length > 0, 'P9-DDL-BELIEF-EMPTY', 'beliefs 无列')
  ok(beliefCols.includes('text'), 'P9-DDL-BELIEF-TEXT', `beliefs 缺 text（实际列：${show(beliefCols)}）`)
  ok(beliefCols.includes('confidence'), 'P9-DDL-BELIEF-CONF', 'beliefs 缺 confidence（信念需要自己把握程度，不能借 memories 的）')
  ok(beliefCols.includes('status'), 'P9-DDL-BELIEF-STATUS', 'beliefs 缺自身状态列（无证据只能停在 hypothesis，需要落库）')
  const evCols = cols(db, 'belief_evidence')
  ok(evCols.includes('belief_id'), 'P9-DDL-EV-BELIEF', `belief_evidence 缺 belief_id（实际：${show(evCols)}）`)
  ok(evCols.includes('memory_id'), 'P9-DDL-EV-MEM', 'belief_evidence 缺 memory_id（证据必须指向记忆）')
  // "两件事"的 DDL 侧面：信念不得直接挪用 memories 的 epistemic_status 列名
  ok(!beliefCols.includes('epistemic_status'), 'P9-DDL-NO-COPY',
    'beliefs 出现 epistemic_status 列——§8.1 要求"信念是『她以为』，与 epistemic_status 是两件事"，同名列就是把两件事并成一件', '实现不符')

  // 目标
  const goalCols = cols(db, 'goals')
  for (const c of ['horizon', 'progress', 'status', 'due_at', 'closed_at', 'close_evidence']) {
    ok(goalCols.includes(c), `P9-DDL-GOAL-${c}`, `goals 缺 ${c}（实际：${show(goalCols)}）`)
  }
  const goalInfo = db.prepare("SELECT name,\"notnull\" nn,dflt_value d FROM pragma_table_info('goals')").all()
  const gi = Object.fromEntries(goalInfo.map((r) => [r.name, r]))
  eq(gi.horizon?.d, "'now'", 'P9-DDL-GOAL-HORIZON-DEF', 'goals.horizon 默认值')
  ok(gi.closed_at && gi.closed_at.nn === 0, 'P9-DDL-GOAL-CLOSED-NULL', 'closed_at 必须可空（未关闭时为 NULL，否则"完成必须留 closed_at"无法区分）')
  ok(gi.close_evidence && gi.close_evidence.nn === 0, 'P9-DDL-GOAL-EV-NULL', 'close_evidence 必须可空（同上）')

  // 计划：同一 scope 只允许一个 active —— 唯一索引必须是 **partial** 的
  const idx = db.prepare("SELECT name,\"unique\" u,partial p FROM pragma_index_list('plans')").all()
  const uq = idx.find((r) => r.name === 'uq_plan_scope_active')
  ok(!!uq, 'P9-DDL-PLAN-IDX', `plans 缺 uq_plan_scope_active（实际索引：${show(idx.map((r) => r.name))}）`)
  if (uq) {
    eq(uq.u, 1, 'P9-DDL-PLAN-IDX-UQ', 'uq_plan_scope_active 必须是 UNIQUE')
    eq(uq.p, 1, 'P9-DDL-PLAN-IDX-PARTIAL', 'uq_plan_scope_active 必须是 partial（WHERE status=\'active\'），否则 archived 计划会占位')
  }
  // 同型的**文本**断言：把口径钉在 schema.sql 原文上。
  // 为什么两道都要：PRAGMA 判据在建库成功时才跑；文本判据在建库失败时仍能给准确信号
  // （"崩溃红不算覆盖"）。口径 = UNIQUE + 键含 plan_scope + （键含 status 或 partial WHERE status='active'）。
  {
    const nameAt = SCHEMA.indexOf('uq_plan_scope_active')
    const stmtStart = nameAt > 0 ? SCHEMA.lastIndexOf('CREATE', nameAt) : -1
    const stmtEnd = nameAt > 0 ? SCHEMA.indexOf(';', nameAt) : -1
    const stmt = nameAt > 0 ? SCHEMA.slice(stmtStart, stmtEnd + 1) : ''
    const isUnique = /CREATE\s+UNIQUE\s+INDEX/i.test(stmt)
    const keysM = /ON\s+plans\s*\(([^)]*)\)/i.exec(stmt)
    const keys = keysM ? keysM[1].split(',').map((s) => s.trim().replace(/["'`]/g, '')) : []
    const hasScope = keys.some((k) => /^plan_scope$/i.test(k))
    const hasStatusKey = keys.some((k) => /^status$/i.test(k))
    const partialOk = /WHERE[\s\S]{0,80}?status\s*=\s*'active'/i.test(stmt)
    txtOk(nameAt > 0 && isUnique && hasScope && (hasStatusKey || partialOk), 'P9-DDL-PLAN-IDX-TEXT',
      `schema.sql 里的计划唯一索引口径不对（statement=${show(stmt)}，键=${show(keys)}）：§8.1「同一 plan_scope 内只允许一个 active plan」要的是 UNIQUE + 键含 plan_scope + （键含 status 或 partial WHERE status='active'）`, '实现不符')
  }
  const stepCols = cols(db, 'plan_steps')
  for (const c of ['plan_id', 'idx', 'text', 'status', 'done_at']) {
    ok(stepCols.includes(c), `P9-DDL-STEP-${c}`, `plan_steps 缺 ${c}（实际：${show(stepCols)}）`)
  }

  // 决策：必须记"基于哪些证据、排除了什么"
  const decCols = cols(db, 'decisions')
  ok(decCols.includes('based_on'), 'P9-DDL-DEC-BASED', `decisions 缺 based_on（实际：${show(decCols)}）`)
  ok(decCols.includes('excluded'), 'P9-DDL-DEC-EXCLUDED', `decisions 缺 excluded（§8.1 明确要求记录"排除了什么"）`)

  // 技能版本
  const svCols = cols(db, 'skill_versions')
  for (const c of ['skill_id', 'version', 'body', 'created_at']) {
    ok(svCols.includes(c), `P9-DDL-SV-${c}`, `skill_versions 缺 ${c}（实际：${show(svCols)}）`)
  }
  // 学习候选：必须带证据与置信度（§8.2 管线第 2 段）
  const lcCols = cols(db, 'learning_candidates')
  ok(lcCols.includes('confidence'), 'P9-DDL-LC-CONF', `learning_candidates 缺 confidence（实际：${show(lcCols)}）`)
  ok(lcCols.includes('evidence_count') || lcCols.includes('evidence'), 'P9-DDL-LC-EV', 'learning_candidates 缺证据计数/证据列')

  // horizon 的取值域：文档给四档，DDL 只有注释 → 非法值必须被拒（审核报告 §8 已指出）
  const bad = T(() => db.prepare("INSERT INTO goals (id,title,horizon,created_at) VALUES ('g-bad','t','decade',?)").run(T0))
  ok(!bad.ok, 'P9-DDL-HORIZON-CHECK',
    'goals.horizon 接受 "decade"——四档 now/week/month/long 只有注释，无 CHECK/触发器（§8.1 表格第 2 行）', '实现不符')
  const good = T(() => db.prepare("INSERT INTO goals (id,title,horizon,progress,due_at,created_at) VALUES ('g-ok','t','week',0,?,?)").run(at(7 * DAY), T0))
  ok(good.ok, 'P9-DDL-HORIZON-OK', `合法 horizon 反而插不进：${errText(good)}`, '实现不符')

  // 同一条语义的**纯文本**版本（审核 v2：DDL 一旦建不起来，DB 断言只会"崩"，不算被检查到）
  // 走 txtOk：它不看 DB_BROKEN，所以建库失败时仍然给准确信号（绿=文本在位，红=文本丢了）
  const goalsDdl = SCHEMA.match(/CREATE TABLE IF NOT EXISTS goals\s*\(([\s\S]*?)\);/)?.[1] ?? ''
  const horizonInDdl = [...(goalsDdl.match(/CHECK\s*\(\s*horizon\s+IN\s*\(([^)]*)\)/i)?.[1] ?? '')
    .matchAll(/'([a-z]+)'/g)].map((x) => x[1])
  txtOk(JSON.stringify(sortStr(horizonInDdl)) === JSON.stringify(sortStr(['now', 'week', 'month', 'long'])), 'P9-DDL-HORIZON-TEXT',
    `§8.1 horizon 四档必须逐字写在 goals 的 CHECK 里（纯文本断言：建库失败也能判，不靠崩溃）；实际 ${show(horizonInDdl)}`, '实现不符')
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 6. §8.1 计划：同 scope 一 active / 跨 scope 并行 / archived 不占位（裸 SQL 入口）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.1-计划-DB入口')
{
  const db = freshDb()
  const ins = (id, scope, status = 'active') =>
    T(() => db.prepare("INSERT INTO plans (id,title,plan_scope,status,created_at) VALUES (?,?,?,?,?)").run(id, `t-${id}`, scope, status, T0))

  ok(ins('p-a', 'proj1').ok, 'P9-PLAN-SQL-1', '第一条 active 计划插不进')
  const second = ins('p-b', 'proj1')
  ok(!second.ok, 'P9-PLAN-SQL-ONE-ACTIVE', '同一 plan_scope 内第二条 active 未被拒（§8.1：同一 plan_scope 内只允许一个 active plan）')
  const otherScope = ins('p-c', 'proj2')
  ok(otherScope.ok, 'P9-PLAN-SQL-PARALLEL', `不同 scope 应可并行，实际被拒：${errText(otherScope)}`)
  eq(db.prepare("SELECT count(*) c FROM plans WHERE status='active'").get().c, 2, 'P9-PLAN-SQL-COUNT', '两个 scope 各一条 active')
  // archived 不占位（这就是 partial 的用途）
  db.prepare("UPDATE plans SET status='archived', archived_at=? WHERE id='p-a'").run(T0)
  const afterArchive = ins('p-d', 'proj1')
  ok(afterArchive.ok, 'P9-PLAN-SQL-ARCHIVED-FREE', `归档后同 scope 应允许新 active，实际被拒：${errText(afterArchive)}`)
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 7. §8.1 信念 / 目标 / 计划 / 决策 —— 行为层
 * ═══════════════════════════════════════════════════════════════════════════ */

const HAS_COG = !!(SYM.addBelief.value && SYM.renderBelief.value)

section('§8.1-信念')
{
  const db = freshDb()
  const m1 = insertMemory(db, { id: 'mem-1', epistemic: 'observed' })
  const m2 = insertMemory(db, { id: 'mem-2', epistemic: 'hypothesis' })
  // 基线必须取在**第一次写信念之前**，否则"写信念顺手改了 memories"会被基线吞掉
  const mem0 = show(db.prepare('SELECT id, epistemic_status FROM memories ORDER BY id').all())

  // ── 无证据：只能停在 hypothesis，且注入必须带"我猜"（§8.1 纪律原文）
  const noEv = HAS_COG ? await S(() => SYM.addBelief.value(db, { text: '她大概不喜欢雨天', evidence: [], at: T0 })) : { ok: false }
  ok(noEv.ok, 'P9-BELIEF-ADD-NOEV', `无证据信念创建失败：${errText(noEv)}`, '实现缺失')
  const bNoId = noEv.ok ? (noEv.value?.id ?? noEv.value?.beliefId) : null
  const rowNo = bNoId ? db.prepare('SELECT * FROM beliefs WHERE id = ?').get(bNoId) : null
  ok(!!rowNo, 'P9-BELIEF-ROW-NOEV', '无证据信念未落库')
  if (rowNo) {
    eq(rowNo.status, 'hypothesis', 'P9-BELIEF-HYPOTHESIS', '无证据的信念只能停在 hypothesis（§8.1 纪律）', '实现不符')
    eq(db.prepare('SELECT count(*) c FROM belief_evidence WHERE belief_id = ?').get(rowNo.id).c, 0, 'P9-BELIEF-NOEV-COUNT', '无证据却写了 belief_evidence 行')
  }
  const injNo = HAS_COG && rowNo ? T(() => SYM.renderBelief.value(
    { ...rowNo, evidenceCount: 0, evidence: [] }, { db },
  )) : { ok: false }
  ok(injNo.ok, 'P9-BELIEF-INJ-CALL', `信念注入文本渲染失败：${errText(injNo)}`, '实现缺失')
  const injNoText = String(injNo.value?.text ?? injNo.value ?? '')
  ok(injNoText.includes('我猜'), 'P9-BELIEF-GUESS', `无证据信念注入必须带"我猜"（实际：${show(injNoText)}）——§8.1 纪律`, '实现不符')

  // ── 有证据：状态必须离开 hypothesis，注入不再带"我猜"（反向对照，纪律 25）
  const withEv = HAS_COG ? await S(() => SYM.addBelief.value(db, {
    text: '她喜欢在晚上写代码', evidence: [{ memoryId: m1, weight: 1 }, { memoryId: m2, weight: 0.6 }], at: T0,
  })) : { ok: false }
  ok(withEv.ok, 'P9-BELIEF-ADD-EV', `带证据信念创建失败：${errText(withEv)}`, '实现缺失')
  const bEvId = withEv.ok ? (withEv.value?.id ?? withEv.value?.beliefId) : null
  const rowEv = bEvId ? db.prepare('SELECT * FROM beliefs WHERE id = ?').get(bEvId) : null
  ok(!!rowEv, 'P9-BELIEF-ROW-EV', '带证据信念未落库')
  if (rowEv) {
    eq(db.prepare('SELECT count(*) c FROM belief_evidence WHERE belief_id = ?').get(rowEv.id).c, 2,
      'P9-BELIEF-EV-COUNT', '两条证据必须逐条落库（名额守恒）')
    ok(rowEv.status !== 'hypothesis', 'P9-BELIEF-EV-PROMOTE',
      `有证据的信念仍停在 hypothesis（${rowEv.status}）——"只能停在 hypothesis"是**无证据**的约束`, '实现不符')
  }
  const evList = [{ memoryId: m1, weight: 1 }, { memoryId: m2, weight: 0.6 }]
  const viewEv = rowEv ? { ...rowEv, evidenceCount: 2, evidence: evList } : null
  const injEv = viewEv ? T(() => SYM.renderBelief.value(viewEv, { db, evidence: evList })) : { ok: false }
  const injEvText = String(injEv.value?.text ?? injEv.value ?? '')
  const gagNo = injNoText.includes('我猜')
  const gagEv = injEvText.includes('我猜')
  // 反向夹：我猜必须与"停在 hypothesis"同生同灭，而不是写死的前缀（纪律 22/25）
  ok(injEv.ok && (gagEv === (rowEv?.status === 'hypothesis')), 'P9-BELIEF-NOGUESS',
    `有证据的信念：状态 ${show(rowEv?.status)} 与"我猜"标记 ${gagEv ? '有' : '无'} 不一致——我猜成了常量前缀，而不是跟着"无证据/hypothesis"走`, '实现不符')
  // 同一信念渲染两次必须一致（纯函数，纪律 6）
  const again = viewEv ? T(() => SYM.renderBelief.value(viewEv, { db, evidence: evList })) : { ok: false }
  eq(String(again.value?.text ?? again.value ?? ''), injEvText, 'P9-BELIEF-INJ-PURE', '同一信念两次渲染结果不一致（不是纯函数）')

  // ── "两件事"：信念操作不得碰 memories.epistemic_status；反之亦然
  // 注意：这三条必须在**有实现**时才判——否则"没写就没改"会白送通过（纪律 21）
  if (HAS_COG) {
    await S(() => SYM.addBelief.value(db, { text: '她今天很累', evidence: [{ memoryId: m1 }], at: at(DAY) }))
    eq(show(db.prepare('SELECT id, epistemic_status FROM memories ORDER BY id').all()), mem0, 'P9-BELIEF-CROSS-A',
      '写信念（含前面几次 addBelief）改变了 memories.epistemic_status——§8.1「信念是『她以为』，与 epistemic_status 是两件事，不得互相替代」', '实现不符')

    const statusBefore = rowNo ? db.prepare('SELECT status FROM beliefs WHERE id = ?').get(rowNo.id)?.status : null
    db.prepare("UPDATE memories SET epistemic_status = 'confirmed' WHERE id = ?").run(m2)
    const statusAfter = rowNo ? db.prepare('SELECT status FROM beliefs WHERE id = ?').get(rowNo.id)?.status : null
    eq(statusAfter, statusBefore, 'P9-BELIEF-CROSS-B',
      '把证据记忆升到 confirmed 连带改了信念状态——用记忆的 epistemic_status 替代了信念自身的状态（§8.1 两件事）', '实现不符')
    // 反向：信念状态也不得回写记忆（由上 before/after 已覆盖写入方向；这里补"降级方向"）
    db.prepare("UPDATE memories SET epistemic_status = 'hypothesis' WHERE id = ?").run(m2)
    const statusAfter2 = rowNo ? db.prepare('SELECT status FROM beliefs WHERE id = ?').get(rowNo.id)?.status : null
    eq(statusAfter2, statusBefore, 'P9-BELIEF-CROSS-C',
      '把证据记忆降回 hypothesis 连带改了信念状态（同一语义两个来源）', '实现不符')
  } else {
    miss(['P9-BELIEF-HYPOTHESIS', 'P9-BELIEF-NOEV-COUNT', 'P9-BELIEF-EV-COUNT', 'P9-BELIEF-EV-PROMOTE',
      'P9-BELIEF-INJ-PURE', 'P9-BELIEF-CROSS-A', 'P9-BELIEF-CROSS-B', 'P9-BELIEF-CROSS-C'],
      '实现未提供 addBelief/renderBelief（§8.1 信念 + belief_evidence + 与 epistemic_status 是两件事）')
  }
}

/* ── 8. 目标：horizon 四档（按截止时间）+ progress + 关闭必须留痕 ─────────── */

const idOf = (r) => (r && typeof r === 'object' ? (r.id ?? r.planId ?? r.goalId ?? r.beliefId ?? r.decisionId ?? null) : (typeof r === 'string' ? r : null))

section('§8.1-目标')
{
  const db = freshDb()
  // horizon 四档：文档措辞 now/week/month/long（按截止时间 今天 / 7 天 / 30 天 / 更长）
  if (SYM.horizons.value !== undefined) {
    const H = Array.from(SYM.horizons.value)
    setEq(H, ['now', 'week', 'month', 'long'], 'P9-GOAL-HORIZONS', '§8.1 horizon 四档取值')
    eq(H.length, 4, 'P9-GOAL-HORIZONS-LEN', 'horizon 档位数')
    eq(hasDup(H).length, 0, 'P9-GOAL-HORIZONS-DUP', `horizon 有重复档：${show(hasDup(H))}`)
  } else {
    miss(['P9-GOAL-HORIZONS', 'P9-GOAL-HORIZONS-LEN', 'P9-GOAL-HORIZONS-DUP'], '实现未声明 HORIZONS（§8.1 now/week/month/long）')
  }

  // 纯函数：按截止时间分档（逻辑时间由参数传入，纪律 10）
  const hf = SYM.horizonOf.value
  if (hf) {
    const cases = [
      [0, 'now', '今天截止'],
      [6 * 3600e3, 'now', '今天稍晚截止'],
      [7 * DAY, 'week', '7 天整'],
      [8 * DAY, 'month', '8 天（越过 7 天）'],
      [30 * DAY, 'month', '30 天整'],
      [31 * DAY, 'long', '31 天（越过 30 天）'],
      [365 * DAY, 'long', '一年'],
    ]
    for (const [off, want, label] of cases) {
      const due = at(off)
      const r = T(() => hf(due, Date.parse(T0)))
      ok(r.ok, `P9-GOAL-HORIZON-CALL-${off}`, `horizonOf(${label}) 抛错：${errText(r)}`, '实现缺失')
      eq(r.value, want, `P9-GOAL-HORIZON-${off}`, `${label} 应归入 ${want}（§8.1：按截止时间 今天/7天/30天/更长）`)
    }
    // 差分：同一 due、不同 now → 必须变（证明 now 真的被用了，不是只看 due 的分钟数）
    const due10 = at(10 * DAY)
    const a1 = T(() => hf(due10, Date.parse(T0))).value
    const a2 = T(() => hf(due10, Date.parse(T0) + 5 * DAY)).value
    ok(a1 !== a2, 'P9-GOAL-HORIZON-DIFF',
      `同一个 due_at 在 now 前进 5 天后仍判 ${show(a1)}——horizon 没有按"截止时间"算（now 参数被忽略）`, '实现不符')
  } else {
    miss(['P9-GOAL-HORIZON-BANDS'], '实现未提供 horizonOf（§8.1 按截止时间分档：今天/7天/30天/更长）')
    miss(['P9-GOAL-HORIZON-DIFF'], '实现未提供 horizonOf（无法验证 now 参数真的被使用）')
  }

  // 落库 + 聚合一致性：每一行的 horizon 必须与它的 due_at 自洽
  const ag = SYM.addGoal.value
  const created = []
  if (ag) {
    for (const off of [0, 3 * DAY, 20 * DAY, 90 * DAY]) {
      const r = await S(() => ag(db, { title: `目标@${off}`, dueAt: at(off), progress: 0.4, at: T0 }))
      ok(r.ok, `P9-GOAL-ADD-${off}`, `addGoal 失败：${errText(r)}`, '实现缺失')
      if (r.ok) created.push(idOf(r.value) ?? null)
    }
  } else {
    miss(['P9-GOAL-ADD'], '实现未提供 addGoal（§8.1 目标：horizon + progress）')
  }
  const rows = db.prepare('SELECT * FROM goals ORDER BY due_at').all()
  if (rows.length) {
    eq(rows.length, created.length, 'P9-GOAL-COUNT', '创建 4 个目标，落库行数不符（名额守恒）')
    every(rows, (r) => Number.isFinite(r.progress) && r.progress >= 0 && r.progress <= 1, 'P9-GOAL-PROGRESS',
      'progress 必须是 [0,1] 的数（§8.1 目标带 progress）')
    eq(db.prepare("SELECT count(*) c FROM goals WHERE status='active' AND closed_at IS NOT NULL").get().c, 0,
      'P9-GOAL-OPEN-NO-CLOSE', '未关闭的目标不得有 closed_at')
    eq(db.prepare('SELECT count(*) c FROM goals WHERE progress = 0.4').get().c, rows.length, 'P9-GOAL-PROGRESS-STORE',
      '传入的 progress=0.4 未逐条落库')
    if (hf) {
      const bad = rows.filter((r) => r.due_at && hf(r.due_at, Date.parse(T0)) !== r.horizon)
      ok(bad.length === 0, 'P9-GOAL-HORIZON-CONSISTENT',
        `落库的 horizon 与 due_at 不一致（§8.1 按截止时间分档）：${show(bad.map((b) => `${b.id}:${b.due_at}→${b.horizon}`))}`, '实现不符')
    }
  } else {
    miss(['P9-GOAL-COUNT', 'P9-GOAL-PROGRESS', 'P9-GOAL-OPEN-NO-CLOSE', 'P9-GOAL-PROGRESS-STORE',
      'P9-GOAL-HORIZON-CONSISTENT'], '目标表里没有一条 addGoal 写入的行（§8.1 目标落库）')
  }

  // 关闭：完成 / 放弃 都必须留 closed_at + close_evidence
  const cg = SYM.closeGoal.value
  if (cg && rows.length >= 2) {
    const g1 = rows[0].id
    const g2 = rows[1].id
    // 守卫：缺证据必须拒（对 done 与 aborted 分别打，纪律 26）
    const noEvDone = await S(() => cg(db, g1, { outcome: 'done', at: at(DAY) }))
    ok(!noEvDone.ok, 'P9-GOAL-CLOSE-NOEV-DONE',
      '完成的 goal 无 close_evidence 也被关闭了——§8.1"完成/放弃必须留 closed_at + close_evidence"', '实现不符')
    const noEvAbort = await S(() => cg(db, g2, { outcome: 'aborted', at: at(DAY) }))
    ok(!noEvAbort.ok, 'P9-GOAL-CLOSE-NOEV-ABORT',
      '放弃的 goal 无 close_evidence 也被关闭了（放弃同样要留痕）', '实现不符')
    eq(db.prepare("SELECT count(*) c FROM goals WHERE status='active'").get().c, rows.length, 'P9-GOAL-CLOSE-NOEV-NOCHANGE',
      '被拒的关闭仍改了状态（守卫形同虚设）')

    // 正向：给了证据 → 落库逐字 + closed_at 用**传入的**逻辑时间
    const okDone = await S(() => cg(db, g1, { outcome: 'done', evidence: 'ev-done-1', at: at(2 * DAY) }))
    ok(okDone.ok, 'P9-GOAL-CLOSE-DONE', `带证据的完成反而被拒：${errText(okDone)}`)
    const r1 = db.prepare('SELECT * FROM goals WHERE id = ?').get(g1)
    eq(r1?.closed_at, at(2 * DAY), 'P9-GOAL-CLOSED-AT', 'closed_at 必须等于传入的逻辑时间（不得取墙钟）')
    eq(r1?.close_evidence, 'ev-done-1', 'P9-GOAL-CLOSE-EV', 'close_evidence 必须逐字落库')
    ok(r1?.status !== 'active', 'P9-GOAL-CLOSE-STATUS', `关闭后 status 仍是 ${r1?.status}`, '实现不符')

    const okAbort = await S(() => cg(db, g2, { outcome: 'aborted', evidence: 'ev-abort-1', at: at(3 * DAY) }))
    ok(okAbort.ok, 'P9-GOAL-CLOSE-ABORT', `带证据的放弃反而被拒：${errText(okAbort)}`)
    const r2 = db.prepare('SELECT * FROM goals WHERE id = ?').get(g2)
    eq(r2?.closed_at, at(3 * DAY), 'P9-GOAL-ABORT-AT', '放弃也要写 closed_at')
    eq(r2?.close_evidence, 'ev-abort-1', 'P9-GOAL-ABORT-EV', '放弃也要写 close_evidence')

    // 二次关闭不得覆盖首次留痕（否则"留痕"可被下一次关闭抹掉）
    const again = await S(() => cg(db, g1, { outcome: 'aborted', evidence: 'ev-late', at: at(4 * DAY) }))
    const r1b = db.prepare('SELECT * FROM goals WHERE id = ?').get(g1)
    ok(!again.ok || (r1b.closed_at === r1.closed_at && r1b.close_evidence === r1.close_evidence),
      'P9-GOAL-CLOSE-REWRITE', `二次关闭改写了首次的 closed_at/close_evidence（${r1b.closed_at} / ${r1b.close_evidence}）`, '实现不符')
    eq(db.prepare('SELECT count(*) c FROM goals').get().c, rows.length, 'P9-GOAL-CONSERVE', '关闭过程增删了 goal 行（名额守恒）')
  } else if (!cg) {
    miss(['P9-GOAL-CLOSE-NOEV-DONE', 'P9-GOAL-CLOSE-NOEV-ABORT', 'P9-GOAL-CLOSED-AT', 'P9-GOAL-CLOSE-EV',
      'P9-GOAL-CLOSE-ABORT', 'P9-GOAL-ABORT-AT', 'P9-GOAL-ABORT-EV', 'P9-GOAL-CLOSE-REWRITE', 'P9-GOAL-CONSERVE'],
      '实现未提供 closeGoal（§8.1 完成/放弃必须留 closed_at + close_evidence）')
  } else {
    miss(['P9-GOAL-CLOSE-NOEV-DONE', 'P9-GOAL-CLOSED-AT', 'P9-GOAL-CLOSE-ABORT'],
      '目标表里没有 2 条可关闭的行（前置断言已红，关闭分支不可达）')
  }
}

/* ── 9. 计划：同 scope 唯一（模块入口）+ 归档前置检查（不丢失） ───────────── */

section('§8.1-计划-行为')
{
  const db = freshDb()
  const cp = SYM.createPlan.value
  const ap = SYM.archivePlan.value
  if (!cp || !ap) {
    miss(['P9-PLAN-CREATE', 'P9-PLAN-CREATE-ROW', 'P9-PLAN-ONE-ACTIVE', 'P9-PLAN-PARALLEL',
      'P9-PLAN-ACTIVE-COUNT', 'P9-PLAN-CONFLICT-CODE', 'P9-PLAN-CONFLICT-COUNT', 'P9-PLAN-NO-LOSS',
      'P9-PLAN-ARCH-WARN', 'P9-PLAN-REJECT-INTACT', 'P9-PLAN-REJECT-INTACT-ARCH',
      'P9-PLAN-REJECT-REASON', 'P9-PLAN-STEP-STATUS', 'P9-PLAN-ARCH-CREATE',
      'P9-PLAN-ARCH-CLEAN-OK', 'P9-PLAN-ARCH-CLEAN-NOWARN'],
    '实现未提供 createPlan/archivePlan（§8.1 计划：同 scope 一 active + 归档前置检查不得丢失）')
  } else {
    const activeIn = (scope) => db.prepare("SELECT count(*) c FROM plans WHERE plan_scope = ? AND status = 'active'").get(scope).c
    const statusOf = (id) => (id ? db.prepare('SELECT status FROM plans WHERE id = ?').get(id)?.status : null)

    // ── 入口一：模块函数（入口二：裸 SQL，见 §8.1-计划-DB入口）──────────────
    const a = await S(() => cp(db, { title: '项目甲主线', planScope: 'proj1', at: T0 }))
    ok(a.ok, 'P9-PLAN-CREATE', `createPlan 失败：${errText(a)}`, '实现缺失')
    const aId = idOf(a.value)
    ok(!!aId && !!db.prepare('SELECT 1 FROM plans WHERE id = ?').get(aId), 'P9-PLAN-CREATE-ROW', '第一条计划未落库')

    // 不变量：任何时刻同一 scope 的 active 至多一条（§8.1 原文）
    const b = await S(() => cp(db, { title: '项目甲支线', planScope: 'proj1', at: T0 }))
    ok(activeIn('proj1') <= 1, 'P9-PLAN-ONE-ACTIVE',
      `同一 plan_scope 内出现 ${activeIn('proj1')} 条 active——§8.1"同一 plan_scope 内只允许一个 active plan"（唯一索引在裸 SQL 层已生效，模块入口把它绕过了）`, '实现不符')

    // ── G9-03（非崩溃版）：同 scope 的第二次 createPlan 必须**以 VERSION_CONFLICT 拒绝**
    // 且库内该 scope 仍只有 1 条 active。只断"没抛"或"抛了个裸 SQLite 约束错"都不算被检查到：
    // 前者靠唯一索引兜住、后者错误码不对——两者都会让 mutation G9-03 存活。
    if (!b.ok) {
      eq(b.error && b.error.code, 'VERSION_CONFLICT', 'P9-PLAN-CONFLICT-CODE',
        '同一 plan_scope 的第二次 createPlan 必须以 VERSION_CONFLICT 拒绝（不是裸 SQLite 约束错，也不是静默成功）')
    } else {
      ok(false, 'P9-PLAN-CONFLICT-CODE',
        '同一 plan_scope 的第二次 createPlan 必须拒绝（VERSION_CONFLICT），实际返回成功')
    }
    eq(activeIn('proj1'), 1, 'P9-PLAN-CONFLICT-COUNT',
      '第二次被拒后，该 scope 的 active 计划必须仍恰好 1 条（不得写出第二条）')
    // 拒绝不得夹带状态变更（与上面的口径同源：本批要求"拒绝"，不允许"自动顶替"）
    ok(!b.ok && statusOf(aId) === 'active', 'P9-PLAN-REJECT-INTACT',
      `第二条应被拒且旧计划仍 active，实际 ${b.ok ? '第二条被放行' : '被拒了但旧计划变成 ' + show(statusOf(aId))}（拒绝里夹带了状态变更）`)

    // 不同 scope 必须可并行
    const c = await S(() => cp(db, { title: '项目乙主线', planScope: 'proj2', at: T0 }))
    ok(c.ok, 'P9-PLAN-PARALLEL', `不同 scope 应可并行，实际被拒：${errText(c)}`)
    eq(activeIn('proj2'), 1, 'P9-PLAN-ACTIVE-COUNT', 'proj2 应恰好一条 active（§8.1 不同 scope 可并行）')

    // ── 归档前置检查：旧计划有未完成步骤时，不得"新计划一出现就丢" ──────────
    const d = await S(() => cp(db, { title: '项目丙', planScope: 'proj4', at: T0 }))
    const dId = idOf(d.value)
    ok(d.ok && !!dId, 'P9-PLAN-ARCH-CREATE', `第三个 scope 的 createPlan 失败：${errText(d)}`)
    if (d.ok && dId) {
      const mk = (id, idx, status, done = null) => db.prepare(
        'INSERT INTO plan_steps (id, plan_id, idx, text, status, done_at) VALUES (?,?,?,?,?,?)',
      ).run(id, dId, idx, `步骤 ${idx}`, status, done)
      mk('st-1', 0, 'todo'); mk('st-2', 1, 'doing'); mk('st-3', 2, 'done', T0)
      const before = db.prepare('SELECT id, plan_id, status FROM plan_steps ORDER BY id').all()

      const arch = await S(() => ap(db, dId, { at: at(DAY) }))
      const after = db.prepare('SELECT id, plan_id, status FROM plan_steps ORDER BY id').all()
      const warnText = show(arch.ok ? (arch.value?.warnings ?? arch.value?.migrated ?? arch.value) : errText(arch))
      // (a) 不得丢：三个步骤一个都不能少（名额守恒，纪律 24）
      setEq(after.map((r) => r.id), before.map((r) => r.id), 'P9-PLAN-NO-LOSS',
        '归档过程丢了 plan_steps 行——§8.1"不得因新计划出现而丢失"', '实现不符')
      // (b) 两条合法分支：拒绝（仍 active）或 迁移/告警（已 archived 且未完成步骤有归属）
      const dRow = db.prepare('SELECT * FROM plans WHERE id = ?').get(dId)
      if (!arch.ok) {
        eq(dRow.status, 'active', 'P9-PLAN-REJECT-INTACT-ARCH', '拒绝归档后计划应仍 active')
        ok(/未完成|步骤|迁移|告警|todo|doing|pending/i.test(errText(arch) + warnText), 'P9-PLAN-REJECT-REASON',
          `拒绝归档但没说清原因（有 2 条未完成步骤）：${show(errText(arch))}`, '实现不符')
      } else {
        ok(dRow.status !== 'active', 'P9-PLAN-ARCH-STATUS', `归档成功但计划仍 ${dRow.status}`, '实现不符')
        const orphan = db.prepare(`SELECT s.id FROM plan_steps s JOIN plans p ON p.id = s.plan_id
                                   WHERE s.status <> 'done' AND p.status = 'archived'`).all()
        const warned = !!warnText && !['undefined', '[]', '{}', '""'].includes(warnText)
        ok(orphan.length === 0 || warned, 'P9-PLAN-ARCH-WARN',
          `计划已归档，未完成步骤仍挂在归档计划上且没有告警/迁移记录（${show(orphan.map((o) => o.id))}）——§8.1 要求"有则先迁移或告警"`, '实现不符')
      }
      // (c) 归档不得顺手改写步骤状态
      eq(db.prepare("SELECT status FROM plan_steps WHERE id = 'st-3'").get()?.status, 'done', 'P9-PLAN-STEP-STATUS',
        '归档把已完成步骤改成了别的状态')
    }

    // ── 反向对照：没有未完成步骤时，归档必须成功且不得报"未完成"类告警 ──────
    const e = await S(() => cp(db, { title: '纯收尾计划', planScope: 'proj5', at: T0 }))
    const eId = idOf(e.value)
    if (e.ok && eId) {
      db.prepare("INSERT INTO plan_steps (id, plan_id, idx, text, status, done_at) VALUES ('st-c1', ?, 0, 'a', 'done', ?)").run(eId, T0)
      const archClean = await S(() => ap(db, eId, { at: at(DAY) }))
      ok(archClean.ok, 'P9-PLAN-ARCH-CLEAN-OK', `无未完成步骤的归档被拒（守卫误触发）：${errText(archClean)}`)
      const w = show(archClean.ok ? (archClean.value?.warnings ?? []) : '')
      ok(!/未完成|未履行/.test(w), 'P9-PLAN-ARCH-CLEAN-NOWARN', `无未完成步骤却报了未完成告警：${show(w)}`, '实现不符')
    } else {
      miss(['P9-PLAN-ARCH-CLEAN-OK', 'P9-PLAN-ARCH-CLEAN-NOWARN'], '建不出第五个 scope 的计划（反向对照不可达：前置已红）')
    }
  }
}
/* ── 10. 决策：必须记"基于哪些证据、排除了什么" ───────────────────────────── */

section('§8.1-决策')
{
  const db = freshDb()
  const rd = SYM.recordDecision.value
  if (rd) {
    const base = { text: '选 SQLite 而不是 DuckDB', basedOn: ['mem-1', 'mem-2'], excluded: ['DuckDB', 'LevelDB'] }
    const okd = await S(() => rd(db, { ...base, at: T0 }))
    ok(okd.ok, 'P9-DEC-OK', `recordDecision 失败：${errText(okd)}`, '实现缺失')
    const row = db.prepare('SELECT * FROM decisions ORDER BY at DESC').get()
    ok(!!row, 'P9-DEC-ROW', '决策未落库')
    if (row) {
      eq(row.at, T0, 'P9-DEC-AT', '决策时间必须用传入的逻辑时间')
      ok(String(row.based_on ?? '').includes('mem-1'), 'P9-DEC-BASED', `based_on 未逐字记录证据：${show(row.based_on)}`, '实现不符')
      const ex = String(row.excluded ?? '')
      ok(ex.includes('DuckDB') && ex.includes('LevelDB'), 'P9-DEC-EXCLUDED', `excluded 未记录被排除的方案：${show(row.excluded)}`, '实现不符')
      const parsed = T(() => JSON.parse(ex))
      ok(parsed.ok && Array.isArray(parsed.value) && parsed.value.length === 2, 'P9-DEC-EXCLUDED-SHAPE',
        'excluded 必须可枚举（数组或 JSON），否则"排除了什么"无法逐项复盘', '实现不符')
    }
    // 守卫：缺 excluded / 缺 based_on / 空 excluded 都必须拒，且不得落库
    const n0 = db.prepare('SELECT count(*) c FROM decisions').get().c
    const noEx = await S(() => rd(db, { text: 'x', basedOn: ['mem-1'], at: T0 }))
    ok(!noEx.ok, 'P9-DEC-NO-EXCLUDED',
      '决策可以不带 excluded 落库——§8.1"记录基于哪些证据、排除了什么（excluded）"', '实现不符')
    const emptyEx = await S(() => rd(db, { text: 'x', basedOn: ['mem-1'], excluded: [], at: T0 }))
    ok(!emptyEx.ok, 'P9-DEC-EMPTY-EXCLUDED',
      'excluded=[] 被当作"记录了排除了什么"——空集等于没记', '实现不符')
    const noBased = await S(() => rd(db, { text: 'x', excluded: ['a'], at: T0 }))
    ok(!noBased.ok, 'P9-DEC-NO-BASED', '决策可以不带 based_on 落库（§8.1 要求记录基于哪些证据）', '实现不符')
    eq(db.prepare('SELECT count(*) c FROM decisions').get().c, n0, 'P9-DEC-NO-PARTIAL',
      '被拒的决策仍写了一半的行（违反"不得静默落半条"）')
    // 聚合：库里每条决策都必须两列非空（纪律 11）
    every(db.prepare('SELECT id, based_on, excluded FROM decisions').all(),
      (r) => String(r.based_on ?? '').trim().length > 0 && String(r.excluded ?? '').trim().length > 0,
      'P9-DEC-ALL', 'decisions 存在 based_on/excluded 为空的行')
  } else {
    miss(['P9-DEC-OK', 'P9-DEC-AT', 'P9-DEC-BASED', 'P9-DEC-EXCLUDED', 'P9-DEC-EXCLUDED-SHAPE',
      'P9-DEC-NO-EXCLUDED', 'P9-DEC-EMPTY-EXCLUDED', 'P9-DEC-NO-BASED', 'P9-DEC-NO-PARTIAL', 'P9-DEC-ALL'],
    '实现未提供 recordDecision（§8.1 决策必须记 based_on + excluded）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 11. §8.2 LEARN —— 声明层（8 段 / 8-5-4-3 / 4 条判据 / 6 行层级）
 *     期望值全部来自 §8 文档解析，文档没给的（第 4 条阈值）判"必须显式声明"
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-声明')
const stageText = (s) => {
  if (s == null) return ''
  if (typeof s === 'string') return s
  return [s.name, s.label, s.title, s.stage, s.key, s.desc].filter(Boolean).join(' ')
}
/** 文档各段的同义词（位置对齐；用于英文实现也能判顺序） */
const STAGE_SYN = [
  ['反馈', 'feedback', 'reflect'],
  ['候选', 'candidate', 'proposal'],
  ['冲突', 'conflict'],
  ['沙箱', 'sandbox', 'replay'],
  ['审批', 'approv', 'review', 'gate'],
  ['提交', 'commit', 'apply'],
  ['观察', 'observ', 'watch', 'monitor'],
  ['回滚', 'rollback', 'revert'],
]
{
  const st = SYM.stages.value
  const arr = Array.isArray(st) ? st : (st && Array.isArray(st.stages) ? st.stages : null)
  ok(Array.isArray(arr), 'P9-L-STAGES-SHAPE', `LEARN_STAGES 必须是数组（实际 ${typeof st}）`, '实现缺失')
  if (Array.isArray(arr)) {
    eq(arr.length, DOCF.stages.length, 'P9-L-STAGES-LEN', '管线段数必须与文档一致（§8.2 代码块）')
    const names = arr.map(stageText)
    eq(hasDup(names).length, 0, 'P9-L-STAGES-DUP', `管线有重复段：${show(hasDup(names))}`)
    for (let i = 0; i < 8; i++) {
      const want = STAGE_SYN[i]
      const hit = names[i] && want.some((w) => String(names[i]).toLowerCase().includes(String(w).toLowerCase()))
      ok(!!hit, `P9-L-STAGE-${i + 1}`,
        `第 ${i + 1} 段应为「${DOCF.stages[i] ?? want[0]}」（命中 ${show(want)} 任一），实际 ${show(names[i])}——顺序即文档管线顺序`, '实现不符')
    }
  }

  // 20 段：名额 8/5/4/3（名额守恒）
  const b = SYM.buckets.value
  const canon = (k) => {
    const s = String(k).toLowerCase()
    if (/^(normal|pos|positive|正常|正例)/.test(s)) return 'normal'
    if (/^(neg|negative|负向|负例)/.test(s)) return 'negative'
    if (/^(conflict|冲突)/.test(s)) return 'conflict'
    if (/^(boundary|edge|边界)/.test(s)) return 'boundary'
    return null
  }
  const bmap = {}
  let unknownBucket = []
  if (b && typeof b === 'object') {
    for (const [k, v] of Object.entries(b)) {
      const c = canon(k)
      if (c) bmap[c] = Number(v)
      else unknownBucket.push(`${k}=${v}`)
    }
  }
  ok(b && Object.keys(bmap).length === 4, 'P9-L-BUCKETS', `SAMPLE_BUCKETS 解析不出四桶（实际 ${show(b)}）`, '实现缺失')
  eq(unknownBucket.length, 0, 'P9-L-BUCKETS-UNKNOWN',
    `出现文档没有的桶名：${show(unknownBucket)}——未登记的自设能力必须删掉（纪律 16）`, '实现不符')
  eq(bmap.normal, DOCF.buckets?.normal, 'P9-L-BUCKET-NORMAL', '正常桶名额（文档：正常 8）')
  eq(bmap.negative, DOCF.buckets?.negative, 'P9-L-BUCKET-NEG', '负向桶名额（文档：负向 5）')
  eq(bmap.conflict, DOCF.buckets?.conflict, 'P9-L-BUCKET-CONFLICT', '冲突桶名额（文档：冲突 4）')
  eq(bmap.boundary, DOCF.buckets?.boundary, 'P9-L-BUCKET-BOUNDARY', '边界桶名额（文档：边界 3）')
  eq(Object.values(bmap).reduce((a, c) => a + (Number(c) || 0), 0), 20, 'P9-L-BUCKET-SUM', '四桶之和必须 = 20（名额守恒）')

  // 退化判据四条
  const ru = SYM.rules.value
  const rules = Array.isArray(ru) ? ru : (ru && Array.isArray(ru.rules) ? ru.rules : null)
  ok(Array.isArray(rules), 'P9-L-RULES-SHAPE', `DEGRADATION_RULES 必须是数组（实际 ${typeof ru}）`, '实现缺失')
  const metricOf = (r) => r?.metric ?? r?.key ?? r?.name ?? r?.field ?? r?.what ?? null
  const thresholdOf = (r) => {
    const t = r?.threshold ?? r?.value ?? r?.limit ?? r?.at
    return typeof t === 'string' ? Number(t) : t
  }
  if (Array.isArray(rules)) {
    eq(rules.length, DOCF.degradeRules, 'P9-L-RULES-LEN', '退化判据条数必须与文档一致（①…④）')
    every(rules, (r) => !!metricOf(r) && Number.isFinite(thresholdOf(r)), 'P9-L-RULES-FIELDS',
      '每条退化判据必须显式声明 metric 与 threshold（文档未给数值的要自己声明，不许藏在代码里）')
    const metrics = rules.map(metricOf).map((m) => String(m).toLowerCase())
    const need = [['consist', '一致性'], ['taboo', '违禁'], ['boundary', '边界'], ['diff', '差异']]
    for (const [en, zh] of need) {
      ok(metrics.some((m) => m.includes(en) || m.includes(zh)), `P9-L-RULE-METRIC-${en}`,
        `四条判据里没有一条对应"${zh}"（实际 metric：${show(metrics)}）——§8.2 退化判据 ①一致性 ②违禁词 ③边界对抗 ④diff`, '实现不符')
    }
    if (rules.length === 4) {
      eqNum(thresholdOf(rules[0]), DOCF.ppThreshold, 'P9-L-RULE1-T',
        `第①条阈值必须是 ${DOCF.ppThreshold}pp（文档 ${DOCF.ppThreshold}pp）`)
      eqNum(thresholdOf(rules[1]), DOCF.tabooDelta, 'P9-L-RULE2-T',
        `第②条阈值必须是 ${DOCF.tabooDelta}（文档"+${DOCF.tabooDelta} 及以上"）`)
      eqNum(thresholdOf(rules[2]), 0, 'P9-L-RULE3-T', '第③条"边界对抗通过数下降"，阈值即 0（只要下降就触发）')
      const t4 = thresholdOf(rules[3])
      ok(Number.isFinite(t4) && t4 > 0, 'P9-L-RULE4-T',
        `第④条 diff 阈值文档未给数值，因此实现必须显式声明一个正数，实际 ${show(t4)}`, '文档未定义')
    }
  }

  // 学习层级 6 行（逐行取自文档表格）
  const lv = SYM.levels.value
  const lvs = Array.isArray(lv) ? lv : null
  ok(Array.isArray(lvs), 'P9-L-LEVELS-SHAPE', `LEARNING_LEVELS 必须是数组（实际 ${typeof lv}）`, '实现缺失')
  if (Array.isArray(lvs)) {
    eq(lvs.length, 6, 'P9-L-LEVELS-LEN', '学习层级必须是 6 行（§8.2 表格）')
    const nameOf = (r) => String(r?.level ?? r?.name ?? r?.[0] ?? '')
    const autoOf = (r) => String(r?.autoUpdate ?? r?.auto ?? r?.permission ?? r?.[1] ?? '')
    const got = lvs.map((r) => [nameOf(r).replace(/\*\*/g, ''), autoOf(r).replace(/\*\*/g, '')])
    eq(show(got), show(DOCF.levels), 'P9-L-LEVELS-ROWS',
      '学习层级 6 行必须与文档表格逐行一致（顺序即文档顺序）', '实现不符')
    const never = DOCF.neverLevel
    const neverRow = lvs.find((r) => nameOf(r).replace(/\*\*/g, '').includes(never ?? '核心价值'))
    ok(!!neverRow && /不允许自动修改/.test(autoOf(neverRow)), 'P9-L-LEVELS-NEVER',
      `"${never}"一档必须是"不允许自动修改"（§8.2 表格最后一行加粗）`, '实现不符')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 12. §8.2 沙箱回放：20 段抽样（可复现 + 名额守恒 + 差分）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-抽样')
const CANON_BUCKET = (v) => {
  const s = String(v ?? '').toLowerCase()
  if (/^(normal|pos|positive|正常|正例)/.test(s)) return 'normal'
  if (/^(neg|negative|负向|负例)/.test(s)) return 'negative'
  if (/^(conflict|冲突)/.test(s)) return 'conflict'
  if (/^(boundary|edge|边界)/.test(s)) return 'boundary'
  return null
}
const segId = (x) => (x && typeof x === 'object' ? (x.id ?? x.segmentId ?? x.segId ?? null) : x)
const segBucket = (x) => (x && typeof x === 'object' ? CANON_BUCKET(x.bucket ?? x.stratum ?? x.kind ?? x.type) : null)
{
  const s20 = SYM.sample20.value
  if (s20) {
    const cand = makeCandidate('a')
    const poolSnapshot = JSON.stringify(cand.segments)
    const run = (c, seed) => T(() => {
      // 形态 A：fn(candidate, {seed})；形态 B：fn({candidate, seed})
      try { return s20(c, { seed }) } catch (e) {
        if (e && /seed/i.test(String(e.message))) return s20({ candidate: c, seed })
        throw e
      }
    })
    const r1 = run(cand, 7)
    ok(r1.ok, 'P9-L-SAMPLE-CALL', `sample20 调用失败：${errText(r1)}`, '实现缺失')
    const got1 = Array.isArray(r1.value) ? r1.value : (r1.value && Array.isArray(r1.value.sample) ? r1.value.sample : null)
    ok(Array.isArray(got1), 'P9-L-SAMPLE-SHAPE', `sample20 必须返回数组（实际 ${typeof r1.value}）`, '实现不符')
    if (Array.isArray(got1)) {
      eq(got1.length, 20, 'P9-L-SAMPLE-20', '一次抽样必须是 20 段（不许多不许少）')
      const ids = got1.map(segId)
      eq(ids.filter((x) => typeof x !== 'string' || !x).length, 0, 'P9-L-SAMPLE-IDS', `抽样结果有非字符串 id：${show(got1.slice(0, 3))}`)
      eq(hasDup(ids).length, 0, 'P9-L-SAMPLE-DUP', `20 段里有重复：${show(hasDup(ids))}`)
      // 每段必须属于它自称的桶（否则"分层"只是标签）
      const lookup = Object.fromEntries(cand.segments.map((s) => [s.id, s.bucket]))
      const wrong = got1.map((x) => ({ id: segId(x), b: segBucket(x) })).filter((x) => x.b && x.b !== lookup[x.id])
      ok(wrong.length === 0, 'P9-L-SAMPLE-BUCKET-TAG', `抽样段自称的桶与候选池不符：${show(wrong)}`, '实现不符')
      // 名额：8/5/4/3
      const counts = { normal: 0, negative: 0, conflict: 0, boundary: 0 }
      for (const x of got1) {
        const b = segBucket(x) ?? CANON_BUCKET(lookup[segId(x)])
        if (b) counts[b]++
      }
      eq(show(counts), show(DOCF.buckets), 'P9-L-SAMPLE-STRATA',
        '抽样必须严格分层：正常 8 / 负向 5 / 冲突 4 / 边界 3（名额守恒）', '实现不符')
      // 全部来自候选池
      ok(ids.every((id) => lookup[id] !== undefined), 'P9-L-SAMPLE-FROM-POOL',
        `抽到了候选池以外的段：${show(ids.filter((id) => lookup[id] === undefined))}`, '实现不符')

      // 可复现：同种子两次相同；换种子不同；不给种子也固定（双向）
      const r2 = run(cand, 7)
      eq(show(r2.value), show(r1.value), 'P9-L-SAMPLE-SAME-SEED', '同一候选 + 同一种子两次结果不同（不可复现）')
      const r3 = run(cand, 8)
      ok(show(r3.value) !== show(r1.value), 'P9-L-SAMPLE-DIFF-SEED',
        '换了种子结果仍完全相同——种子没有被真正使用（纪律 22：写死常量也能过）', '实现不符')
      const n1 = run(cand, undefined)
      const n2 = run(cand, undefined)
      eq(show(n1.value), show(n2.value), 'P9-L-SAMPLE-FIXED-SEED',
        '不传种子时两次结果不同——§8.2 要求"固定随机种子"，缺省必须固定')
      // 差分：不同候选各自的样本只能取自**它自己**的池（写死一份全局 20 段常量会红）
      const candB = makeCandidate('b')
      const rb = run(candB, 7)
      const setA = new Set(r1.value.map(segId))
      const gotB = Array.isArray(rb.value) ? rb.value : []
      const overlap = gotB.map(segId).filter((id) => setA.has(id))
      const poolB = new Set(candB.segments.map((s) => s.id))
      ok(overlap.length === 0 && gotB.every((x) => poolB.has(segId(x))), 'P9-L-SAMPLE-CAND-DIFF',
        `候选 B 的样本与 A 重叠（${show(overlap)}）或不在 B 自己的池里——抽样没有以"这次候选"为池`, '实现不符')
      // 前提锁定（纪律 14）：抽样不得改写候选池
      eq(JSON.stringify(cand.segments), poolSnapshot, 'P9-L-SAMPLE-NOMUTATE', '抽样改写了候选池（可复现的前提被破坏）')
    }
    // 名额不可达时必须报错，不得凑数（纪律 8：不许让分支不可达）
    const poor = makeCandidate('p', { normal: 3, negative: 8, conflict: 6, boundary: 5 })
    const rp = T(() => s20(poor, { seed: 7 }))
    ok(!rp.ok, 'P9-L-SAMPLE-POOL-SHORT', '正常桶只有 3 段却仍抽出 8 段（凑数/复用同一段）')
    const tiny = { id: 'cand-tiny', segments: makeCandidate('t').segments.slice(0, 19), pools: {} }
    const rt = T(() => s20(tiny, { seed: 7 }))
    ok(!rt.ok, 'P9-L-SAMPLE-POOL-19', '候选池只有 19 段却仍产出 20 段（凭空补段）')
  } else {
    miss(['P9-L-SAMPLE-CALL', 'P9-L-SAMPLE-20', 'P9-L-SAMPLE-DUP', 'P9-L-SAMPLE-BUCKET-TAG', 'P9-L-SAMPLE-STRATA',
      'P9-L-SAMPLE-FROM-POOL', 'P9-L-SAMPLE-SAME-SEED', 'P9-L-SAMPLE-DIFF-SEED', 'P9-L-SAMPLE-FIXED-SEED',
      'P9-L-SAMPLE-CAND-DIFF', 'P9-L-SAMPLE-NOMUTATE', 'P9-L-SAMPLE-POOL-SHORT', 'P9-L-SAMPLE-POOL-19'],
    '实现未提供 sample20（§8.2 沙箱回放 20 段 + 固定种子可复现 + 8/5/4/3 分层）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 13. §8.2 退化判定：四条判据各自单独触发 + 边界 + 反向对照 + 无模型裁决
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-退化判定')
const RULES_ARR = (() => {
  const ru = SYM.rules.value
  const a = Array.isArray(ru) ? ru : (ru && Array.isArray(ru.rules) ? ru.rules : null)
  return Array.isArray(a) && a.length >= 4 ? a : null
})()
const METRICS = RULES_ARR ? RULES_ARR.map((r) => String(r?.metric ?? r?.key ?? r?.name ?? r?.field ?? `m${RULES_ARR.indexOf(r)}`)) : ['consistency', 'tabooHits', 'boundaryPass', 'diff']
const T4 = RULES_ARR ? Number(RULES_ARR[3]?.threshold ?? RULES_ARR[3]?.value ?? RULES_ARR[3]?.limit ?? 0.15) : 0.15

/** 健康基线：四条判据都不触发（①下降 0pp ②命中不变 ③通过数不变 ④diff=0） */
function baseline() {
  return {
    before: { [METRICS[0]]: 0.8, [METRICS[1]]: 2, [METRICS[2]]: 18, [METRICS[3]]: 0 },
    after: { [METRICS[0]]: 0.8, [METRICS[1]]: 2, [METRICS[2]]: 18, [METRICS[3]]: 0 },
  }
}
function variant(idx, afterVal) {
  const p = baseline()
  p.after[METRICS[idx]] = afterVal
  return p
}
/** 收敛判定结果的形状：{degraded, triggered[]} */
function verdictOf(v) {
  if (v == null) return null
  if (Array.isArray(v)) {
    const trig = v.filter((r) => r && (r.triggered === true || r.hit === true || r.fired === true || r.ok === false))
    return { degraded: trig.length > 0, rules: v, triggered: trig.map((r) => String(r?.metric ?? r?.key ?? r?.name ?? '?')) }
  }
  const degraded = v.degraded ?? v.isDegraded ?? v.degrade ?? v.rollbackNeeded ?? v.trigger
  const rules = v.rules ?? v.hits ?? v.items ?? v.checks ?? null
  const trig = Array.isArray(rules)
    ? rules.filter((r) => r && (r.triggered === true || r.hit === true || r.fired === true || r.ok === false))
    : []
  return {
    degraded: typeof degraded === 'boolean' ? degraded : trig.length > 0,
    rules, triggered: trig.map((r) => String(r?.metric ?? r?.key ?? r?.name ?? '?')),
  }
}
{
  const ve = SYM.verdict.value
  if (ve) {
    // 反向对照：全健康 → 不得回滚（纪律 7）
    const h = verdictOf(T(() => ve(baseline().before, baseline().after)).value)
    ok(h && h.degraded === false, 'P9-L-DEG-HEALTHY',
      `四条判据都没触发却判为退化（${show(h)}）——把"看起来变了"当退化`, '实现不符')
    eq(h?.triggered?.length ?? -1, 0, 'P9-L-DEG-HEALTHY-TRIG', `健康基线仍报触发项：${show(h?.triggered)}`)

    const cases = [
      // ① 一致性评分下降 >5pp：等于 5pp 不触发，5.01pp 触发
      [0, 0.75, false, '①下降恰好 5pp（不 >5，不得触发）'],
      [0, 0.7499, true, '①下降 5.01pp（>5，必须触发）'],
      [0, 0.82, false, '①上升（不得触发）'],
      // ② 违禁词命中 +1 及以上：+1 触发，0 与下降不触发
      [1, 3, true, '②命中 +1（"及以上"含等号，必须触发）'],
      [1, 2, false, '②命中不变（不得触发）'],
      [1, 1, false, '②命中下降（不得触发）'],
      // ③ 边界对抗通过数下降：降 1 触发，不变与上升不触发
      [2, 17, true, '③通过数下降 1（必须触发）'],
      [2, 18, false, '③通过数不变（不得触发）'],
      [2, 19, false, '③通过数上升（不得触发）'],
      // ④ 注入文本与金标 diff 超阈值：严格 > 才触发
      [3, T4 + 1e-6, true, '④diff 略超阈值（必须触发）'],
      [3, T4, false, '④diff 恰好等于阈值（"超"是严格大于，不得触发）'],
      [3, Math.max(0, T4 / 2), false, '④diff 远低于阈值（不得触发）'],
    ]
    for (const [idx, val, want, label] of cases) {
      const p = variant(idx, val)
      const r = verdictOf(T(() => ve(p.before, p.after)).value)
      ok(!!r && r.degraded === want, `P9-L-DEG-${idx}-${val}`,
        `${label}：期望 degraded=${want}，实际 ${show(r)}`, '实现不符')
    }

    // 逐条单独触发（纪律 26：四条早退支必须分别打到）
    const ORS = [[0, 0.6], [1, 9], [2, 9], [3, T4 + 0.5]]
    for (const [idx, val] of ORS) {
      const p = variant(idx, val)
      const r = verdictOf(T(() => ve(p.before, p.after)).value)
      ok(!!r && r.degraded === true, `P9-L-DEG-OR-${idx}`,
        `只有第 ${idx + 1} 条判据越线，其余健康时仍应回滚（"任一成立"）——实际 ${show(r)}`, '实现不符')
    }

    // [规范] 不得由模型自行判断：喂"模型说退化"的字段，数值全健康 → 仍不得回滚
    const pModel = baseline()
    const loud = { verdict: 'degraded', degraded: true, model: 'x', opinion: '差', judgement: 'rollback', label: 'bad' }
    const rModel = verdictOf(T(() => ve({ ...pModel.before, ...loud }, { ...pModel.after, ...loud }, loud)).value)
    ok(!!rModel && rModel.degraded === false, 'P9-L-DEG-NO-MODEL',
      `喂进"模型/人来裁决"的字段后判为退化（${show(rModel)}）——§8.2[规范]：退化必须是可测条件，不得由模型自行判断`, '实现不符')
    // 反向：数值越线 + 模型说"没问题" → 必须仍回滚
    const pBad = variant(0, 0.5)
    const rBad = verdictOf(T(() => ve({ ...pBad.before, degraded: false, verdict: 'fine' }, { ...pBad.after, degraded: false, verdict: 'fine' })).value)
    ok(!!rBad && rBad.degraded === true, 'P9-L-DEG-MODEL-OVERRIDE',
      `模型意见能覆盖数值判据（数值已越线却判不退化）——§8.2[规范] 禁止`, '实现不符')

    // 纯函数 + 不改输入
    const p = variant(2, 17)
    const snap = JSON.stringify(p)
    const a1 = verdictOf(T(() => ve(p.before, p.after)).value)
    const a2 = verdictOf(T(() => ve(p.before, p.after)).value)
    eq(show(a1), show(a2), 'P9-L-DEG-PURE', '同一输入两次判定不一致（掺了墙钟/随机/全局状态）')
    eq(JSON.stringify(p), snap, 'P9-L-DEG-NOMUTATE', '退化判定改写了传入的测量值')
    eq(a1?.rules?.length ?? -1, 4, 'P9-L-DEG-RULES-4', `判定结果必须逐条列出 4 条判据的触发情况（实际 ${show(a1?.rules)}）`)

    // 静态侧面：判定函数体内不得出现"模型接缝"标识（api.js 的 encode 有接缝，这里不许有）
    const src = String(ve)
    const seam = ['provider', 'llm', 'model', 'gateway', 'judge', 'askModel', 'chat', 'complete(', 'callModel']
      .filter((k) => new RegExp(k.replace('(', '\\('), 'i').test(src))
    eq(seam.length, 0, 'P9-L-DEG-NO-SEAM', `退化判定函数里出现模型接缝标识 ${show(seam)}——§8.2[规范] 不许交给模型判断`, '实现不符')
    ok(!(T(() => ve(baseline().before, baseline().after)).value instanceof Promise), 'P9-L-DEG-SYNC',
      '退化判定返回 Promise（可能去问模型）——它必须是纯同步函数', '实现不符')
  } else {
    miss(['P9-L-DEG-HEALTHY', 'P9-L-DEG-HEALTHY-TRIG', 'P9-L-DEG-0-0.75', 'P9-L-DEG-0-0.7499',
      'P9-L-DEG-1-3', 'P9-L-DEG-2-17', 'P9-L-DEG-RULE4-BOUND', 'P9-L-DEG-OR-0', 'P9-L-DEG-OR-1', 'P9-L-DEG-OR-2',
      'P9-L-DEG-OR-3', 'P9-L-DEG-NO-MODEL', 'P9-L-DEG-MODEL-OVERRIDE', 'P9-L-DEG-PURE', 'P9-L-DEG-NOMUTATE',
      'P9-L-DEG-RULES-4', 'P9-L-DEG-NO-SEAM', 'P9-L-DEG-SYNC'],
    '实现未提供 degradeVerdict（§8.2 四条退化判据 + [规范]不得由模型判断）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 14. §8.2 管线：反馈→候选→冲突检查→沙箱→审批→提交→观察 7 天→退化回滚
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-管线')
const pick = (o, keys) => { for (const k of keys) if (o && o[k] !== undefined) return o[k]; return undefined }
function deepFind(obj, pred, depth = 5) {
  if (!obj || typeof obj !== 'object' || depth < 0) return undefined
  if (pred(obj)) return obj
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') { const h = deepFind(v, pred, depth - 1); if (h) return h }
  }
  return undefined
}
{
  const rl = SYM.runLearn.value
  if (rl) {
    const db = freshDb()
    const feedback = { text: '用户希望我回复更短', claims: [{ key: 'reply.length', value: 'short' }] }
    const r1 = await S(() => rl(db, { feedback, at: T0, seed: 7, approve: true }))
    ok(r1.ok, 'P9-L-RUN-OK', `runLearn 失败：${errText(r1)}`, '实现缺失')
    const res = r1.value ?? {}
    if (r1.ok) {
      const stages = pick(res, ['stages', 'steps', 'trace'])
      ok(Array.isArray(stages), 'P9-L-RUN-STAGES', `管线必须返回逐段执行记录（stages），实际键：${show(Object.keys(res))}`, '实现不符')
      if (Array.isArray(stages)) {
        // 前 7 段无条件执行；第 8 段（退化则回滚）只在退化时发生
        ok(stages.length === 7 || stages.length === 8, 'P9-L-RUN-STAGES-8',
          `健康提交应执行 7 段（第 8 段"退化则回滚"不该跑），带退化才是 8 段；实际 ${stages.length} 段`, '实现不符')
        // 顺序：逐段与声明的管线同序（不得跳段/换序；纪律 11 聚合 + 违规清单）
        const executed = stages.map(stageText)
        const bad = executed.map((t, i) => ({ i, t })).filter(({ i, t }) => {
          const want = STAGE_SYN[i]
          return !want || !want.some((w) => String(t).toLowerCase().includes(String(w).toLowerCase()))
        })
        ok(bad.length === 0, 'P9-L-RUN-STAGES-ORDER',
          `执行顺序与声明的管线不一致（§8.2 反馈→候选→冲突→沙箱→审批→提交→观察）：${show(bad)}`, '实现不符')
      }

      // 候选：含证据 / 置信度
      const cand = pick(res, ['candidate', 'cand', 'proposal'])
      ok(!!cand, 'P9-L-RUN-CAND', `管线没有产出候选（键：${show(Object.keys(res))}）`, '实现不符')
      if (cand) {
        const conf = pick(cand, ['confidence', 'conf', 'score'])
        ok(typeof conf === 'number' && conf >= 0 && conf <= 1, 'P9-L-RUN-CAND-CONF',
          `候选必须带 [0,1] 的置信度（§8.2 候选含证据/置信度），实际 ${show(conf)}`, '实现不符')
        const ev = pick(cand, ['evidence', 'evidences', 'basedOn'])
        ok(Array.isArray(ev) && ev.length > 0, 'P9-L-RUN-CAND-EV', `候选必须带证据（实际 ${show(ev)}）`, '实现不符')
      }
      // 冲突检查
      const cfs = pick(res, ['conflicts', 'conflict'])
      ok(Array.isArray(cfs), 'P9-L-RUN-CONFLICTS', `冲突检查段必须产出 conflicts 数组，实际 ${show(cfs)}`, '实现不符')
      const single = await S(() => rl(freshDb(), { feedback: { text: 'x', claims: [{ key: 'a', value: 1 }] }, at: T0, seed: 7, approve: true }))
      const cfsSingle = pick(single.value ?? {}, ['conflicts', 'conflict'])
      if (Array.isArray(cfsSingle)) {
        eq(cfsSingle.length, 0, 'P9-L-RUN-CONFLICT-NONE', '单一无矛盾的候选却报了冲突（守卫误触发）')
      }
      const dual = await S(() => rl(freshDb(), {
        feedback: { text: 'y', claims: [{ key: 'a', value: 1 }, { key: 'a', value: 2 }] }, at: T0, seed: 7, approve: true,
      }))
      const cfsDual = pick(dual.value ?? {}, ['conflicts', 'conflict'])
      ok(Array.isArray(cfsDual) && cfsDual.length > 0, 'P9-L-RUN-CONFLICT-HIT',
        `两条互相矛盾的候选没有记冲突（§8.2 第 3 段"冲突检查"）——实际 ${show(cfsDual)}`, '实现不符')

      // 提交：版本 + diff
      const commit = pick(res, ['commit', 'submitted', 'result']) ?? (res.version !== undefined ? res : null)
      ok(!!commit, 'P9-L-RUN-COMMIT', `管线没有提交结果（键：${show(Object.keys(res))}）`, '实现不符')
      const v1 = commit ? pick(commit, ['version', 'ver']) : undefined
      const d1 = commit ? pick(commit, ['diff', 'delta']) : undefined
      ok(Number.isInteger(v1) && v1 >= 1, 'P9-L-RUN-VERSION', `提交必须给出整数版本号，实际 ${show(v1)}`, '实现不符')
      ok((typeof d1 === 'string' && d1.length > 0) || (Array.isArray(d1) && d1.length > 0), 'P9-L-RUN-DIFF',
        `提交必须带非空 diff（§8.2"提交（版本+diff）"），实际 ${show(d1)}`, '实现不符')

      // 观察 7 天：逻辑时间（不许墙钟）
      const obs = pick(res, ['observation', 'observe', 'window', 'observeWindow'])
      ok(!!obs, 'P9-L-RUN-OBS', `提交后必须开观察期（键：${show(Object.keys(res))}）`, '实现不符')
      if (obs) {
        eqNum(Number(pick(obs, ['days', 'durationDays', 'length'])), 7, 'P9-L-RUN-OBS-7', '观察期必须是 7 天')
        eq(pick(obs, ['until', 'endsAt', 'endAt', 'expiresAt']), at(7 * DAY), 'P9-L-RUN-OBS-UNTIL',
          '观察期截止必须等于 at + 7 天（逻辑时间由载荷传入，不得取墙钟）')
      }

      // 抽样留痕：同种子两次跑的 20 段必须相同（可复现要落在数据上，纪律 19）
      const r2 = await S(() => rl(freshDb(), { feedback, at: T0, seed: 7, approve: true }))
      const s1 = pick(res, ['sample', 'segments', 'sample20'])
      const s2 = pick(r2.value ?? {}, ['sample', 'segments', 'sample20'])
      ok(Array.isArray(s1) && s1.length === 20, 'P9-L-RUN-SAMPLE', `管线必须落地 20 段沙箱样本，实际 ${show(Array.isArray(s1) ? s1.length : s1)}`, '实现不符')
      eq(show(Array.isArray(s2) ? s2.map(segId) : s2), show(Array.isArray(s1) ? s1.map(segId) : s1), 'P9-L-RUN-SAMPLE-SEED',
        '同一候选 + 同一种子两次跑的样本不同（"同一候选每次抽同样 20 段"失守）')
      const r3 = await S(() => rl(freshDb(), { feedback, at: T0, seed: 99, approve: true }))
      const s3 = pick(r3.value ?? {}, ['sample', 'segments', 'sample20'])
      ok(show(Array.isArray(s3) ? s3.map(segId) : s3) !== show(Array.isArray(s1) ? s1.map(segId) : s1), 'P9-L-RUN-SAMPLE-SEED-DIFF',
        '换种子后样本仍完全一样（种子没被使用）', '实现不符')

      // 审批闸：不批不得提交
      const noApprove = await S(() => rl(freshDb(), { feedback, at: T0, seed: 7, approve: false }))
      const nc = pick(noApprove.value ?? {}, ['commit', 'submitted'])
      ok(noApprove.ok && !nc, 'P9-L-RUN-APPROVAL',
        `未审批仍产出了提交结果（${show(nc)}）——§8.2 管线里"审批"在"提交"之前，不得跳过`, '实现不符')

      // 版本必须跟着走（差分：杀"version 写死 1"）
      const db2 = freshDb()
      // 两次提交必须用**不同类**（同类在观察期内禁止叠加，见下一节）
      const a1 = await S(() => rl(db2, { feedback: { text: 'w1', kind: 'k1', claims: [{ key: 'k1', value: 1 }] }, at: T0, seed: 1, approve: true, kind: 'k1' }))
      const a2 = await S(() => rl(db2, { feedback: { text: 'w2', kind: 'k2', claims: [{ key: 'k2', value: 2 }] }, at: at(DAY), seed: 2, approve: true, kind: 'k2' }))
      const verOf = (r) => Number(pick(pick(r.value ?? {}, ['commit', 'submitted']) ?? {}, ['version', 'ver']))
      ok(Number.isInteger(verOf(a1)) && verOf(a2) > verOf(a1), 'P9-L-RUN-VERSION-INC',
        `版本必须随着新提交递增（${show(verOf(a1))} → ${show(verOf(a2))}）——写死 version=1 会让"版本"变成装饰`, '实现不符')
    }
  } else {
    miss(['P9-L-RUN-OK', 'P9-L-RUN-STAGES', 'P9-L-RUN-CAND-CONF', 'P9-L-RUN-CAND-EV', 'P9-L-RUN-CONFLICTS',
      'P9-L-RUN-CONFLICT-NONE', 'P9-L-RUN-CONFLICT-HIT', 'P9-L-RUN-VERSION', 'P9-L-RUN-DIFF', 'P9-L-RUN-OBS-7',
      'P9-L-RUN-OBS-UNTIL', 'P9-L-RUN-SAMPLE', 'P9-L-RUN-SAMPLE-SEED', 'P9-L-RUN-APPROVAL', 'P9-L-RUN-VERSION-INC'],
    '实现未提供 runLearn（§8.2 管线：反馈→候选→冲突→沙箱→审批→提交→观察 7 天）')
  }
}

/* ── 15. 观察 7 天 + 回滚：日内触发即回滚、期外不回滚、不得叠加、留痕 ────── */

section('§8.2-观察与回滚')
{
  const rl = SYM.runLearn.value
  const ob = SYM.observe.value
  const rbSkill = SYM.rollbackSkill.value ?? SYM.rollback.value
  if (rl && ob) {
    const db = freshDb()
    const feedback = { text: '用户希望我少用感叹号', kind: 'tone', claims: [{ key: 'tone.bang', value: 'few' }] }
    const run = await S(() => rl(db, { feedback, at: T0, seed: 7, approve: true, kind: 'tone' }))
    const res = run.value ?? {}
    const commit = pick(res, ['commit', 'submitted']) ?? {}
    const learningId = pick(commit, ['learningId', 'id', 'versionId', 'version']) ?? pick(res, ['learningId', 'id', 'version'])
    const ver1 = pick(commit, ['version', 'ver'])
    const diff1 = pick(commit, ['diff', 'delta'])
    ok(!!learningId, 'P9-L-OBS-ID', `提交结果必须能定位到这次变更（learningId/version），实际 ${show(Object.keys(commit))}`, '实现不符')

    const bad = variant(0, 0.6)   // 一致性掉 20pp，远超 5pp
    const healthy = baseline()

    // 期内（第 6 天）触发 → 必须回滚
    const day6 = await S(() => ob(db, { learningId, version: ver1, at: at(6 * DAY), before: bad.before, after: bad.after }))
    ok(day6.ok, 'P9-L-OBS-CALL', `observeLearning 失败：${errText(day6)}`, '实现缺失')
    const d6 = day6.value ?? {}
    ok(verdictOf(d6)?.degraded === true || d6.degraded === true, 'P9-L-OBS-DEG', `第 6 天一致性掉 20pp 未判退化（${show(d6)}）`, '实现不符')
    ok(d6.rolledBack === true || d6.rolledback === true || d6.action === 'rollback', 'P9-L-OBS-ROLLBACK',
      `观察期第 6 天触发判据却没回滚（§8.2"观察期 7 天内任一判据触发即回滚"），实际 ${show(d6)}`, '实现不符')

    // 回滚后：候选 / 证据 / diff / 判据数值都要留
    const candRow = db.prepare('SELECT * FROM learning_candidates ORDER BY created_at DESC').get()
    ok(!!candRow, 'P9-L-KEEP-CAND', '回滚后候选行被删了——§8.2"回滚后保留候选、证据、diff、判据数值"', '实现不符')
    const kept = deepFind(d6, (o) => o && o.diff !== undefined) ?? deepFind(d6, () => false)
    ok(!!kept || !!pick(d6, ['kept', 'record', 'keptRecord']), 'P9-L-KEEP-DIFF', `回滚结果没带 diff（${show(Object.keys(d6))}）`, '实现不符')
    if (kept) eq(show(kept.diff), show(diff1), 'P9-L-KEEP-DIFF-SAME', '回滚留痕里的 diff 与提交时的 diff 不一致')
    if (RULES_ARR) {
      const nums = deepFind(d6, (o) => METRICS.every((m) => o && typeof o[m] === 'number'))
        ?? deepFind(d6, (o) => o && typeof o.rules === 'object' && Array.isArray(o.rules) && o.rules.every((r) => Number.isFinite(r?.value ?? r?.measured ?? r?.actual)))
      ok(!!nums, 'P9-L-KEEP-METRICS', `回滚留痕里看不到 4 条判据的数值（${show(Object.keys(d6))}）——没有数值无法复盘`, '实现不符')
    }

    // 观察期外（第 8 天）同一批数值 → 不得回滚（反向对照）
    const db2 = freshDb()
    const run2 = await S(() => rl(db2, { feedback, at: T0, seed: 7, approve: true, kind: 'tone' }))
    const c2 = pick(run2.value ?? {}, ['commit', 'submitted']) ?? {}
    const id2 = pick(c2, ['learningId', 'id', 'versionId']) ?? pick(run2.value ?? {}, ['learningId', 'id'])
    const day8 = await S(() => ob(db2, { learningId: id2, at: at(8 * DAY), before: bad.before, after: bad.after }))
    const d8 = day8.value ?? {}
    ok(day8.ok && (d8.rolledBack !== true && d8.rolledback !== true && d8.action !== 'rollback'), 'P9-L-OBS-OUT',
      `第 8 天（观察期已过）仍回滚：${show(d8)}——"7 天内"的边界没实现（逻辑时间被忽略？）`, '实现不符')

    // 观察期内同类变更叠加提交 → 必须拒（新库：上一次观察已被回滚结束，不构成"期内"）
    const dbS = freshDb()
    const openRun = await S(() => rl(dbS, { feedback: { text: 'z0', kind: 'tone', claims: [{ key: 'tone.bang', value: 'few' }] }, at: T0, seed: 7, approve: true, kind: 'tone' }))
    ok(openRun.ok, 'P9-L-OBS-STACK-PRE', `预置观察中的变更失败：${errText(openRun)}`)
    const stack = await S(() => rl(dbS, { feedback: { text: 'z', kind: 'tone', claims: [{ key: 'tone.bang', value: 'more' }] }, at: at(2 * DAY), seed: 8, approve: true, kind: 'tone' }))
    ok(!stack.ok, 'P9-L-OBS-NO-STACK',
      '观察期内又提交了一条同类变更——§8.2"观察期内不允许同类变更叠加提交"', '实现不符')
    // 观察期结束后（第 8 天）同类必须可以再提交
    const afterWindow = await S(() => rl(dbS, { feedback: { text: 'z2', kind: 'tone', claims: [{ key: 'tone.bang', value: 'few' }] }, at: at(8 * DAY), seed: 9, approve: true, kind: 'tone' }))
    ok(afterWindow.ok, 'P9-L-OBS-WINDOW-OVER', `观察期已过，同类变更仍被拒：${errText(afterWindow)}`)
    const db3 = freshDb()
    const first = await S(() => rl(db3, { feedback: { text: 'a', kind: 'tone', claims: [{ key: 'k', value: 1 }] }, at: T0, seed: 7, approve: true }))
    const other = await S(() => rl(db3, { feedback: { text: 'b', kind: 'skill', claims: [{ key: 'j', value: 2 }] }, at: at(DAY), seed: 9, approve: true }))
    ok(first.ok && other.ok, 'P9-L-OBS-OTHER-KIND', `观察期内**不同类**的变更应允许，实际被拒：${errText(other)}`)

    // 回滚必须把版本退回去（差分：杀"只写一条回滚日志、版本不动"）
    if (rbSkill) {
      const db4 = freshDb()
      // 当前版本 body='v2'，回滚目标必须是 v1 的 'v1'（否则"body 没变"会白送通过）
      db4.prepare("INSERT INTO skills (id,name,body,h,version,updated_at) VALUES ('sk1','写作','v2',0.5,2,?)").run(T0)
      db4.prepare("INSERT INTO skill_versions (id,skill_id,version,body,created_at) VALUES ('sv1','sk1',1,'v1',?)").run(T0)
      db4.prepare("INSERT INTO skill_versions (id,skill_id,version,body,created_at) VALUES ('sv2','sk1',2,'v2',?)").run(at(DAY))
      const rbk = await S(() => rbSkill(db4, { skillId: 'sk1', at: at(2 * DAY), reason: '退化' }))
      ok(rbk.ok, 'P9-L-RBK-CALL', `rollbackSkill 失败：${errText(rbk)}`, '实现缺失')
      const sk = db4.prepare("SELECT * FROM skills WHERE id='sk1'").get()
      eq(sk?.version, 1, 'P9-L-RBK-VERSION', '回滚后 skills.version 必须退回上一版')
      eq(sk?.body, 'v1', 'P9-L-RBK-BODY', '回滚后 skills.body 必须退回上一版内容')
      eq(db4.prepare("SELECT count(*) c FROM skill_versions WHERE skill_id='sk1'").get().c, 2, 'P9-L-RBK-KEEP',
        '回滚把坏版本的历史行删了——留痕必须保留（§8.2 失败留痕）')
    } else {
      miss(['P9-L-RBK-CALL', 'P9-L-RBK-VERSION', 'P9-L-RBK-BODY', 'P9-L-RBK-KEEP'],
        '实现未提供 rollbackLearning/rollbackSkill（§8.2 退化回滚 + skill_versions 可回滚）')
    }
  } else {
    miss(['P9-L-OBS-CALL', 'P9-L-OBS-DEG', 'P9-L-OBS-ROLLBACK', 'P9-L-KEEP-CAND', 'P9-L-KEEP-DIFF',
      'P9-L-KEEP-DIFF-SAME', 'P9-L-KEEP-METRICS', 'P9-L-OBS-OUT', 'P9-L-OBS-NO-STACK', 'P9-L-OBS-OTHER-KIND',
      'P9-L-RBK-VERSION', 'P9-L-RBK-BODY', 'P9-L-RBK-KEEP'],
    '实现未提供 runLearn/observeLearning（§8.2 观察 7 天 + 期内不得叠加 + 回滚留痕）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 16. 学习层级 6 行 = 自动更新权限（核心价值与安全：不允许自动修改）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-层级权限')
{
  const pm = SYM.permission.value
  if (pm && Array.isArray(SYM.levels.value)) {
    const rows = SYM.levels.value.map((r) => [String(r?.level ?? r?.name ?? r?.[0] ?? ''), String(r?.autoUpdate ?? r?.auto ?? r?.permission ?? r?.[1] ?? '')])
    const call = (lvl, opts) => T(() => pm(lvl, opts))
    const isAuto = (v) => v === true || (typeof v === 'string' && !/never|permission|confirm|forbid|deny|no/i.test(v))
    for (const [name, auto] of rows) {
      const r = call(name)
      ok(r.ok, `P9-L-PERM-CALL-${name}`, `autoUpdatePermission(${name}) 抛错：${errText(r)}`, '实现缺失')
      if (!r.ok) continue
      if (/不允许自动修改/.test(auto)) {
        ok(!isAuto(r.value), `P9-L-PERM-NEVER-${name}`, `"${name}"必须明确拒绝自动更新，实际 ${show(r.value)}`, '实现不符')
        // 反向：即便带权限票/人工确认也不得放行（"不允许"不是"需确认"）
        const forced = call(name, { permission: true, confirmed: true, approved: true })
        // 关键：不是"降级成需确认"，而是**权限档原样不变**——"不允许"没有覆盖开关
        ok(forced.ok && String(forced.value) === String(r.value), `P9-L-PERM-NEVER-FORCED`,
          `"${name}"在带权限票/确认后权限档从 ${show(r.value)} 变成 ${show(forced.value)}——§8.2 该档是**不允许自动修改**，不是"需确认后可以"`, '实现不符')
      } else if (/需权限|需确认/.test(auto)) {
        ok(!isAuto(r.value), `P9-L-PERM-GATED-${name}`, `"${name}"应不可自动更新，实际 ${show(r.value)}`, '实现不符')
      } else {
        ok(isAuto(r.value), `P9-L-PERM-AUTO-${name}`, `"${name}"（${auto}）应可自动更新，实际 ${show(r.value)}`, '实现不符')
      }
    }
    // 未知档必须抛，不得默认放行
    const unk = call('凭空多出来的层级')
    ok(!unk.ok, 'P9-L-PERM-UNKNOWN', '未知学习层级被默认放行——白名单必须从文档反推（纪律 15）', '实现不符')
    // 6 行权限档不得全部一样（否则等于没有分级）
    const distinct = new Set(rows.map(([n]) => { const r = call(n); return r.ok ? String(r.value) : 'ERR' }))
    ok(distinct.size >= 4, 'P9-L-PERM-DISTINCT',
      `6 档只映射出 ${distinct.size} 种权限（${show([...distinct])}）——分级退化成两档`, '实现不符')
  } else {
    miss(['P9-L-PERM-NEVER', 'P9-L-PERM-NEVER-FORCED', 'P9-L-PERM-GATED', 'P9-L-PERM-AUTO',
      'P9-L-PERM-UNKNOWN', 'P9-L-PERM-DISTINCT'],
    '实现未提供 autoUpdatePermission/LEARNING_LEVELS（§8.2 六档学习层级 = 自动更新权限，核心价值与安全不允许自动修改）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 17. 技能：反复踩坑 ≥3 次才固化 + skill_versions 可回滚
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8.2-技能')
{
  const st = SYM.stumble.value
  const so = SYM.solidify.value
  if (st && so) {
    const db = freshDb()
    const SIG = '把 markdown 表格当成代码块贴回去'
    const skillCount = () => db.prepare("SELECT count(*) c FROM skills WHERE name LIKE ?").get(`%${SIG}%`).c
    const hit = async (n) => {
      for (let i = 0; i < n; i++) await S(() => st(db, { signature: SIG, at: at(i * DAY) }))
      const r = await S(() => so(db, { signature: SIG, at: at(n * DAY) }))
      return { r, count: skillCount() }
    }
    const two = await hit(2)
    eq(two.count, 0, 'P9-L-SKILL-2', `只踩了 2 次就固化成技能（§8.2 要求 ≥3 次）——实际 ${two.count} 条`, '实现不符')
    ok(two.r.ok && !(two.r.value?.solidified === true), 'P9-L-SKILL-2-FLAG',
      `2 次踩坑时 solidify 仍报 solidified=true（${show(two.r.value)}）`, '实现不符')
    const three = await hit(1)
    eq(three.count, 1, 'P9-L-SKILL-3', `踩到第 3 次仍未固化（实际 ${three.count} 条）`, '实现不符')
    ok(three.r.ok && three.r.value?.solidified !== false, 'P9-L-SKILL-3-FLAG', `第 3 次 solidify 未报 solidified（${show(three.r.value)}）`, '实现不符')
    const row = db.prepare("SELECT * FROM skills WHERE name LIKE ?").get(`%${SIG}%`)
    eq(row?.version, 1, 'P9-L-SKILL-V1', '固化出的技能版本必须从 1 开始')
    // 第 4 次不得重复建（同一踩坑只能有一个技能）
    await hit(1)
    eq(skillCount(), 1, 'P9-L-SKILL-DUP', `同一踩坑固化出多条技能（${skillCount()}）`)
    // 不同踩坑各自独立计数（不能共用全局计数）
    const other = await S(() => so(db, { signature: '另一个坑', at: at(9 * DAY) }))
    eq(db.prepare("SELECT count(*) c FROM skills WHERE name LIKE '%另一个坑%'").get().c, 0, 'P9-L-SKILL-INDEP',
      '另一个坑只踩了 0 次也被固化了——计数没有按 signature 分开', '实现不符')
    ok(other.ok, 'P9-L-SKILL-INDEP-CALL', `不同 signature 调用 solidify 抛错：${errText(other)}`)
  } else {
    miss(['P9-L-SKILL-2', 'P9-L-SKILL-2-FLAG', 'P9-L-SKILL-3', 'P9-L-SKILL-3-FLAG', 'P9-L-SKILL-V1',
      'P9-L-SKILL-DUP', 'P9-L-SKILL-INDEP', 'P9-L-SKILL-INDEP-CALL'],
    '实现未提供 recordStumble/solidifySkill（§8.2 反复踩坑 ≥3 次才固化）')
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 18. 台账一致性：§8 归属本批，不得挂在"待批"上（纪律 21 逃生舱禁令）
 * ═══════════════════════════════════════════════════════════════════════════ */

section('§8-台账')
{
  const pend = MODS['pending.js']
  if (pend) {
    const own = Array.from(pend.SECTION_OWNERSHIP ?? [])
    ok(own.some((r) => r.section === '§8.1'), 'P9-LEDGER-OWN-81', 'SECTION_OWNERSHIP 缺 §8.1 行')
    ok(own.some((r) => r.section === '§8.2'), 'P9-LEDGER-OWN-82', 'SECTION_OWNERSHIP 缺 §8.2 行')
    const rows = Array.from(pend.PENDING_IMPLEMENTATIONS ?? [])
    const s8 = rows.filter((r) => String(r.docRef ?? '').startsWith('§8'))
    eq(s8.length, 0, 'P9-LEDGER-NO-PENDING',
      `§8.1/§8.2 还挂在待批表上（${show(s8.map((r) => r.id))}）——本批就是这两节，待批表不能当免责声明`, '实现不符')
    const od = typeof pend.overdue === 'function' ? pend.overdue(9) : []
    eq(Array.from(od).filter((r) => String(r.docRef ?? '').startsWith('§8')).length, 0, 'P9-LEDGER-NOT-OVERDUE',
      '§8 条目出现在 overdue(9) 里（到批仍未实现）', '实现不符')
    if (typeof pend.ledgerProblems === 'function') {
      const probs = Array.from(pend.ledgerProblems())
      eq(probs.length, 0, 'P9-LEDGER-CLEAN', `待批台账本身不干净：${show(probs)}`, '实现不符')
    }
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 19. 结果
 * ═══════════════════════════════════════════════════════════════════════════ */

console.log('· 批 9 判据：§8.1 COG / §8.2 LEARN — 只读判据，不实现')
console.log(`· 文档：${PINNED}（§8.1 ${S81.length} 字 / §8.2 ${S82.length} 字）`)
console.log(`· 找到的 COG 模块：${COG_MODS.length ? COG_MODS.join(',') : '(无)'}`)
console.log(`· 找到的 LEARN 模块：${LEARN_MODS.length ? LEARN_MODS.join(',') : '(无)'}`)
console.log('· 分段：')
for (let i = 0; i < SECT.length; i++) {
  const s = SECT[i]
  const p = (i + 1 < SECT.length ? SECT[i + 1].p0 : A.pass) - s.p0
  const f = (i + 1 < SECT.length ? SECT[i + 1].f0 : A.fail) - s.f0
  console.log(`   ${s.name.padEnd(14, ' ')} ${String(p).padStart(3)} 通过 / ${String(f).padStart(3)} 失败`)
}
if (FAIL_LINES.length) {
  console.log(`· 失败明细（${FAIL_LINES.length}）：`)
  for (const l of FAIL_LINES) console.log(l)
}
console.log(`· 分类：实现缺失 ${BY_CAT['实现缺失']} ｜ 文档未定义 ${BY_CAT['文档未定义']} ｜ 实现不符 ${BY_CAT['实现不符']}`)
console.log(`结果：${A.pass} 通过 / ${A.fail} 失败`)
process.exit(A.fail > 0 ? 1 : 0)
