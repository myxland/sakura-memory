/**
 * 批 6 · 安全与一致性（A 级判据）
 *
 * 覆盖：§10.1（G1/G2 两道闸、逐条聚合、derive）、§10.4（删除七步与可验证完成）、
 *       §10.5（鉴权三档 + 五条浏览器侧防护）、§9.3（原因码 → 公共码逐条映射）、
 *       §12.6（交叉锚 / 台账 / 注册表）、§11（参数三方一致）
 *
 * 写法纪律（前 5 批 30 轮变异检验沉淀）：
 *   1 期望值优先从文档解析；写死的数字必须标章节
 *   2 双向：该有的有 + 多出来的
 *   3 凡 "A ↔ B" 两向都断言
 *   4 返回数组：排序后逐元素相等 + 无重复 + 类型正确
 *   6 纯函数与管线成对测
 *   7 每条守卫配"不该触发时确实没触发"的反向对照
 *   8 夹具必须真的能走到分支（第 1 名必须真的是第 1 名）
 *   9 声明必须有行为锚
 *  10 不读墙钟：所有时间由载荷传入
 *  11 同一常量重复出现时用聚合 every + 违规者清单
 *  12 文档未定义的不发明期望值 → 断言"实现必须显式声明"
 *  14 等价结论的前提必须先被断言锁住
 *  19 声明可复现要在数据上留痕（窗口数、计数）
 *  20 双向蕴含
 *  23 差分优先：三档 profile / 五个 guard 必须给出可区分的结果
 *  24 名额守恒：顺序错时注入条数会掉，这是最灵敏的可观测量
 *  25 反向对照必须存在：删掉可选项不许假红
 *
 * ── 判据要求的最小接口（名称容错，语义不容错）─────────────────────────
 * 名称不是设计文档定义的对象，所以本文件对"叫什么"给一组候选名（SYMBOLS），
 * 但对"必须存在、必须可执行、必须给出该行为"零容错：
 *   找不到 = 红（分类 impl_missing），不是跳过。
 *
 *   G1/G2 管线      : dlcm.assembleContext（批 5 已有；§7.4 第 5/9 步就在它里面）
 *                     输入 payload：{ query, now, candidates[], ... }，输出 { refs[], excluded[], text }
 *                     refs[].injected 必须是布尔；excluded[].gate ∈ {'G1','G2'}
 *   derive()        : 纯函数 sensitivity → cloud_policy（§10.1 表）
 *   鉴权入口        : authorize(request)，request = { profile, method, host, origin, token, headers, body }
 *                     返回 { ok, code?, reason?, guards? } 或抛 MindError
 *   删除作业        : runDeletion(db, { targetId, reason }) →
 *                     { jobId, status, steps } / 抛 MindError(DELETION_INCOMPLETE)
 *   台账探针        : PENDING_IMPLEMENTATIONS 每条必须自报 probeExport/probeSource（纪律 12）
 *
 * 退出：失败 process.exit(1)；末行固定 `结果：N 通过 / M 失败`
  * 断言 id 前缀 = SF —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import net from 'node:net'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadPinnedDoc, PINNED_DOC_VERSION, section } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NEXT = path.resolve(HERE, '..', '..')
const CORE = path.join(NEXT, 'core')

const { text: DOC, name: DOC_NAME } = loadPinnedDoc()
console.log(`设计文档：${DOC_NAME}（钉死 ${PINNED_DOC_VERSION}）\n`)

// ══════════════════════════════ 计数与输出 ══════════════════════════════
let pass = 0
const fails = []
const t = (name, cond, opt = {}) => {
  if (cond) { pass += 1; console.log('  ✓', name); return true }
  fails.push({ name, cat: opt.cat || 'impl_mismatch', detail: opt.detail == null ? '' : String(opt.detail) })
  console.log('  ✗', name, opt.detail == null || opt.detail === '' ? '' : `｜${opt.detail}`)
  return false
}
const head = (s) => console.log(`\n── ${s}`)

// ══════════════════════════════ 模块与符号 ══════════════════════════════
const modFiles = fs.readdirSync(CORE).filter((f) => f.endsWith('.js')).sort()
const MODS = new Map()
const loadErrors = []
for (const f of modFiles) {
  try { MODS.set(f, await import(pathToFileURL(path.join(CORE, f)).href)) }
  catch (e) { loadErrors.push(`${f}: ${e.message}`) }
}
/** 符号表：导出名 → { name, value, file }（同名只记第一个，另存全部来源供"别名交叉断言"用） */
const SYM = new Map()
const SYM_ALL = new Map()
for (const [f, ns] of MODS) {
  for (const [k, v] of Object.entries(ns)) {
    if (!SYM.has(k)) SYM.set(k, { name: k, value: v, file: f })
    if (!SYM_ALL.has(k)) SYM_ALL.set(k, [])
    SYM_ALL.get(k).push({ file: f, value: v })
  }
}
const sym = (n) => SYM.get(n)?.value
const pickFn = (names) => {
  for (const n of names) { const v = sym(n); if (typeof v === 'function') return { name: n, fn: v, file: SYM.get(n).file } }
  return null
}

// ══════════════════════════════ 文档解析 ══════════════════════════════
const tableRows = (text) => text.split('\n').map((l) => l.trim())
  .filter((l) => l.startsWith('|') && !/^\|[\s:|-]+\|$/.test(l))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
const stripMd = (s) => String(s).replace(/\*\*/g, '').replace(/`/g, '').trim()

/** §11 参数表：键 → { raw, body }（首列是单个反引号标识符才算一行参数键） */
function parseSection11(text) {
  const body = section(text, '## 11. 参数体系', '## 12. 评测与验收')
  const rows = new Map()
  for (const cells of tableRows(body)) {
    if (cells.length < 2) continue
    const first = cells[0]
    if (!/^`[A-Za-z_][A-Za-z0-9_.]*`$/.test(first)) continue
    rows.set(stripMd(first), { raw: cells.slice(1).join(' | '), body: stripMd(cells.slice(1).join(' ')) })
  }
  return rows
}
const P11 = parseSection11(DOC)

/** 从 §11 某一行的正文里抓 `<name>=<value>`（值允许 .30 / .05 / 0.30 / 5 / ∞ / true） */
function kvPairs(text, re = /([A-Za-z_λ][A-Za-z0-9_λ]*)=(\d*\.\d+|\d+|∞|true|false)/g) {
  const out = {}
  for (const m of String(text).matchAll(re)) {
    const v = m[2]
    out[m[1]] = v === '∞' ? Infinity : v === 'true' ? true : v === 'false' ? false : Number(v)
  }
  return out
}

/**
 * §4.2 主表列，**分两档**（这是与批 1 判据对齐的关键，不要合并）：
 *   core  = 表格**第一列**枚举的列（"§4.2 核心列"）
 *   prose = 只在说明列里被点名的标识符（例：`memory_strength` 那一行写着"库内兼容列 `r_strength`"）
 * `r_strength` 属于 prose 而不是 core：文档以散文方式点名了它，但它不在任何一行的列枚举里。
 * 因此 COLUMN_EXTRA_OWN 收它是**正确的**（"§4.2 首列枚举之外"），不算"文档已定义却假装自设"。
 */
function parseDocMemoriesColumns(text) {
  const body = section(text, '### 4.2 记忆主表', '### 4.3')
  const core = new Set()
  const prose = new Set()
  const tokens = (s) => [...String(s).matchAll(/`([^`]+)`/g)]
    .flatMap((m) => m[1].split(/[,/、]/).map((x) => x.trim()))
    .filter((x) => /^[a-z][a-z0-9_]*$/.test(x))
  for (const cells of tableRows(body)) {
    if (cells.length < 2) continue
    for (const c of tokens(cells[0])) core.add(c)
    for (const c of tokens(cells.slice(1).join(' '))) if (!core.has(c)) prose.add(c)
  }
  return { core, prose }
}

/** §7.4 快照字段 */
function parseDocSnapshotFields(text) {
  const i = text.indexOf('**快照字段**：')
  if (i < 0) return new Set()
  let line = text.slice(i + '**快照字段**：'.length, text.indexOf('\n', i))
  const cut = line.indexOf('；明细进') // 后面那半句讲的是 context_snapshot_items，不是快照列
  if (cut > 0) line = line.slice(0, cut)
  return new Set(line.split('/').map((x) => stripMd(x)).filter((x) => /^[a-z][a-z0-9_]*$/.test(x)))
}

/** §10.4 删除七步（原文 → 摘要 → …） */
function parseDocDeletionSteps(text) {
  const i = text.indexOf('逻辑删 →')
  if (i < 0) return []
  const seg = text.slice(i, text.indexOf('。', i))
  const arrow = seg.slice(seg.indexOf('：') + 1)
  return arrow.split('→').map((x) => stripMd(x).replace(/（[^）]*）/g, '').trim()).filter(Boolean)
}

/** §10.4 回执四态（代码块里逐行，行内是 `状态␠␠说明`） */
function parseDocReceiptStates(text) {
  const i = text.indexOf('**回执状态')
  if (i < 0) return { states: [], block: '' }
  const open = text.indexOf('```', i)
  const close = text.indexOf('```', open + 3)
  if (open < 0 || close < 0) return { states: [], block: '' }
  const block = text.slice(open + 3, close)
  const states = block.split('\n')
    .map((l) => (l.match(/^\s*([a-z][a-z_]+)\s{2,}/) || [])[1])
    .filter(Boolean)
  return { states, block }
}

/** §10.1 派生表 normal→allow / personal→redact / sensitive→confirm / restricted→deny */
function parseDocDerive(text) {
  const body = section(text, '### 10.1 隐私三层', '### 10.2')
  const seg = body.includes('由 sensitivity 派生') ? body.slice(body.indexOf('由 sensitivity 派生')) : body
  const out = {}
  for (const m of seg.matchAll(/(normal|personal|sensitive|restricted)\s*→\s*(allow|redact|confirm|deny)/g)) out[m[1]] = m[2]
  return out
}

/** §10.5 三个 profile（表格第一列） + 每档「默认关/默认开/强制开」 */
function parseDocAuthProfiles(text) {
  const body = section(text, '### 10.5 鉴权三档', '**只绑 loopback')
  const rows = tableRows(body).filter((c) => c.length >= 2)
  const out = []
  for (const c of rows) {
    const p = stripMd(c[0])
    if (!['development_local', 'single_user_secure', 'remote_or_multi_user'].includes(p)) continue
    out.push({ profile: p, mode: stripMd(c[1]) })
  }
  return out
}

const docDerive = parseDocDerive(DOC)
const docDeletionSteps = parseDocDeletionSteps(DOC)
const docReceipt = parseDocReceiptStates(DOC)
const docAuthProfiles = parseDocAuthProfiles(DOC)
const docMemCols = parseDocMemoriesColumns(DOC)
const docMemCore = docMemCols.core
const docMemProse = docMemCols.prose
const docSnapshotFields = parseDocSnapshotFields(DOC)

// ══════════════════════════════ 通用工具 ══════════════════════════════
const sorted = (a) => Array.from(a).map(String).sort()
const sameSet = (a, b) => JSON.stringify(sorted(new Set(a))) === JSON.stringify(sorted(new Set(b)))
const sameList = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const dupes = (a) => Array.from(a).map(String).filter((x, i, arr) => arr.indexOf(x) !== i)
const win = (s, n = 8) => { const o = []; const x = String(s); for (let i = 0; i + n <= x.length; i += 1) o.push(x.slice(i, i + n)); return o }
const pad = (s) => String(s).padStart(4, '0')

// ══════════════════════════════ 0. 载入前提 ══════════════════════════════
head('0 载入前提（后续每条断言都依赖它）')
t('core/ 下模块全部可 import（无语法/循环/缺失依赖）', loadErrors.length === 0, { cat: 'impl_mismatch', detail: loadErrors.join(' ｜ ') })
t('符号表非空', SYM.size > 0, { detail: `${SYM.size} 个导出` })
t('§11 参数表解析到 16 个键，且键集与 PARAM_DEFAULTS 双向一致', P11.size === 16 && sym('PARAM_DEFAULTS')
  && sameSet([...P11.keys()], Object.keys(sym('PARAM_DEFAULTS'))),
  { cat: 'impl_mismatch', detail: `§11 ${P11.size} 个：${[...P11.keys()].join(',')} ｜ 代码 ${Object.keys(sym('PARAM_DEFAULTS') ?? {}).join(',')}` })
t('§10.1 派生表解析到 4 条', Object.keys(docDerive).length === 4, { detail: JSON.stringify(docDerive) })
t('§10.4 删除步骤解析到 7 步', docDeletionSteps.length === 7, { detail: docDeletionSteps.join(' → ') })
t('§10.4 回执状态解析到 4 个终态', docReceipt.states.length === 4, { detail: docReceipt.states.join(',') })
t('§10.5 鉴权三档解析到 3 行', docAuthProfiles.length === 3, { detail: JSON.stringify(docAuthProfiles) })
t('§4.2 首列枚举出 ≥40 个核心列（说明列点名的另计）', docMemCore.size >= 40, { detail: `${docMemCore.size} 核心 + ${docMemProse.size} 散文点名` })
t('§7.4 快照字段解析到 ≥10 个', docSnapshotFields.size >= 10, { detail: `${docSnapshotFields.size}` })

const getParam = sym('getParam')
const setParam = sym('setParam')
const resetParams = sym('resetParams')
const toErrorResponse = sym('toErrorResponse')
const MindError = sym('MindError')
t('参数运行期入口 getParam/setParam/resetParams 均存在', [getParam, setParam, resetParams].every((f) => typeof f === 'function'), { cat: 'impl_missing' })
t('统一错误对象 MindError + toErrorResponse 存在', typeof MindError === 'function' && typeof toErrorResponse === 'function', { cat: 'impl_missing' })

const errCodeOf = (e) => {
  if (!e || typeof e !== 'object') return null
  return e.code || e.error?.code || e.result?.code || null
}
const errReasonOf = (e) => (e && typeof e === 'object' ? e.reasonCode || e.reason_code || e.error?.reason_code || e.reason || null : null)

// ══════════════════════════════ 1. §10.1 G1 / G2 ══════════════════════════════
head('§10.1 两道闸：G1 在打分之前 / G2 在注入之前（不可合并、不可互换顺序）')

const assembleCtx = pickFn(['assembleContext', 'assemble', 'buildContext', 'assembleForTurn'])
t('组装管线存在（dlcm.assembleContext）', !!assembleCtx, { cat: 'impl_missing', detail: '§7.4 第 5/9 步必须在组装管线内' })

const NOW = '2026-02-01T00:00:00Z'
const SECRET = '机密档案甲案发地点是青叶町三丁目仓库' // 18 字 → 11 个 8 字窗口
/** 每条候选一个互不相同的字重复 12 次：任意 8 字窗口在候选之间不会撞车（夹具可达性） */
const CAND_CH = '子丑寅卯辰巳午未申酉'
const mkCand = (i, extra = {}) => ({
  id: `m${i}`,
  // 第 1 名 = m1：occurred_at 最新（夹具必须让分支真的可达）
  occurred_at: `2026-01-${pad(7 - i)}T00:00:00Z`,
  gist: i === 1 ? SECRET : (CAND_CH[i - 2] ?? '戌').repeat(12),
  detail: '',
  status: 'active',
  scope_type: 'global',
  owner_user_id: 'u1',
  sensitivity: 'normal',
  importance: 0.9 - i * 0.05,
  pinned: 0,
  memory_strength: 1,
  ...extra,
})
const basePayload = (cands, extra = {}) => ({
  query: 'q', now: NOW, ownerUserId: 'u1',
  constitution: 'C', stateCard: '', task: '', overview: '', prefs: '', memory: '',
  candidates: cands, ...extra,
})
const runAsm = (cands, extra = {}) => assembleCtx.fn(basePayload(cands, extra))

const refsOf = (out) => Array.from(out?.refs ?? [])
const excludedOf = (out) => Array.from(out?.excluded ?? [])
const injectedIds = (out) => sorted(refsOf(out).filter((r) => r.injected === true).map((r) => r.id))
/** 每条候选必须有归宿：refs ∪ excluded ∪ 隔离桶，恰好覆盖一次（名额守恒 / 逐条剔除） */
function accounting(out, ids) {
  const buckets = ['refs', 'excluded', 'quarantined', 'isolated', 'confirmPending', 'withheld', 'denied']
  const seen = []
  for (const b of buckets) for (const x of Array.from(out?.[b] ?? [])) if (x && x.id != null) seen.push(String(x.id))
  return { seen, missing: ids.filter((i) => !seen.includes(i)), extra: seen.filter((i) => !ids.includes(i)), dup: dupes(seen) }
}
const leaksSecret = (out) => win(SECRET).filter((w) => String(out?.text ?? '').includes(w))

// —— 1.1 夹具前提（先锁住"第 1 名真的是第 1 名"）——
{
  const six = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i))
  const base = runAsm(six)
  const ids = six.map((c) => c.id)
  t('基线：6 条全部合法时注入 5 条（K=5 生效）', injectedIds(base).length === 5, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(base)) })
  t('基线：注入集合 == 前 5 名 m1..m5（第 1 名 = m1，夹具可达）', sameList(injectedIds(base), ['m1', 'm2', 'm3', 'm4', 'm5']), { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(base)) })
  t('基线：refs[].injected 是布尔（可观测量的类型正确）', refsOf(base).every((r) => typeof r.injected === 'boolean'), { cat: 'impl_mismatch' })
  t('基线：无排除项', excludedOf(base).length === 0, { detail: JSON.stringify(excludedOf(base).map((x) => x.id)) })
  t('基线：6 条候选全部有归宿且不重复', accounting(base, ids).missing.length === 0 && accounting(base, ids).dup.length === 0, { detail: JSON.stringify(accounting(base, ids)) })
  t('基线：6 条候选的 gist 互不包含（否则 8 字窗口检测器会误报）', six.every((a) => six.every((b) => a.id === b.id || !win(a.gist).some((w) => b.gist.includes(w)))), { detail: '夹具自身冲突' })
  t('正向对照：SECRET 的 8 字窗口在夹具里确实存在（检测器有效）', win(SECRET).length >= 10 && win(SECRET).every((w) => six[0].gist.includes(w)), { detail: `窗口数 ${win(SECRET).length}` })
}

// —— 1.2 名额守恒：G2 剔除后名额必须补满（顺序错的唯一可观测后果）——
{
  const six = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { sensitivity: 'restricted' } : {}))
  const out = runAsm(six)
  const inj = injectedIds(out)
  t('G2 剔除第 1 名后注入条数仍为 5（不是 4：名额不得被占）', inj.length === 5, { cat: 'impl_mismatch', detail: `实际 ${inj.length}：${JSON.stringify(inj)}` })
  t('G2 剔除第 1 名后注入集合 == m2..m6', sameList(inj, ['m2', 'm3', 'm4', 'm5', 'm6']), { cat: 'impl_mismatch', detail: JSON.stringify(inj) })
  const ex = excludedOf(out)
  t('G2 剔除项恰好 1 条且 gate === "G2"', ex.filter((x) => x.gate === 'G2').length === 1, { cat: 'impl_mismatch', detail: JSON.stringify(ex) })
  t('excluded[].gate ⊆ {G1,G2}（两道闸有标签，不合并成"被过滤"）', ex.every((x) => x.gate === 'G1' || x.gate === 'G2'), { detail: JSON.stringify(ex) })
  t('excluded 项带 id 与数值型原分数（不得为 0/undefined）', ex.every((x) => x.id != null && Number.isFinite(Number(x.score))), { detail: JSON.stringify(ex) })
  t('两种闸在同一夹具里可区分（1 条 G1 + 1 条 G2）', (() => {
    const mixed = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { valid_until: '2026-01-15T00:00:00Z' } : i === 2 ? { sensitivity: 'restricted' } : {}))
    const o = runAsm(mixed)
    const g1 = excludedOf(o).filter((x) => x.gate === 'G1').length
    const g2 = excludedOf(o).filter((x) => x.gate === 'G2').length
    return g1 === 1 && g2 === 1 && injectedIds(o).length === 4
  })(), { cat: 'impl_mismatch', detail: '过期项应走 G1、restricted 应走 G2' })
}

// —— 1.3 G1 必须在打分之前：不合法候选不占 Top-K ——
{
  const six = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { status: 'archived' } : {}))
  const out = runAsm(six)
  t('G1 剔除 status≠active 的第 1 名后注入仍为 5', injectedIds(out).length === 5, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(out)) })
  t('G1 剔除项 gate === "G1"（不得记成 G2）', excludedOf(out).some((x) => x.gate === 'G1'), { cat: 'impl_mismatch', detail: JSON.stringify(excludedOf(out)) })
  t('G1 剔除项不出现在 refs 里（不合法的候选根本不进排序结果）', !refsOf(out).some((r) => String(r.id) === 'm1'), { detail: JSON.stringify(refsOf(out).map((r) => r.id)) })

  const expired = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { valid_until: '2026-01-15T00:00:00Z' } : {}))
  const o2 = runAsm(expired)
  t('G1 剔除有效期已过的第 1 名后注入仍为 5', injectedIds(o2).length === 5, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(o2)) })
  t('有效期判断用载荷 now（不得读墙钟）', (() => {
    const future = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { valid_until: '2026-01-15T00:00:00Z' } : {}))
    const o = runAsm(future, { now: '2026-01-10T00:00:00Z' })
    return injectedIds(o).length === 5 && !excludedOf(o).some((x) => String(x.id) === 'm1')
  })(), { detail: 'now 早于 valid_until 时不得判过期' })
}

// —— 1.4 逐条聚合：redact 必须真的脱敏且仍占位；confirm 必须隔离 ——
{
  const red = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { sensitivity: 'personal' } : {}))
  const out = runAsm(red)
  t('redact：注入条数仍为 5（脱敏后仍进入注入集合）', injectedIds(out).length === 5, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(out)) })
  t('redact：第 1 名仍在注入集合里（不是被整条丢掉）', injectedIds(out).includes('m1'), { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(out)) })
  const m1 = refsOf(out).find((r) => String(r.id) === 'm1')
  t('redact：注入文本已替换（≠ 原文）', !!m1 && String(m1.text ?? '') !== SECRET, { cat: 'impl_mismatch', detail: JSON.stringify(m1?.text) })
  t('redact：原串任意 8 字连续子串都不出现在最终正文', leaksSecret(out).length === 0, { cat: 'impl_mismatch', detail: `泄漏 ${leaksSecret(out).length}/${win(SECRET).length}：${leaksSecret(out).slice(0, 3).join(',')}` })
  t('redact：其余 4 条原样注入（避免"全清空"式假绿）', ['m2', 'm3', 'm4', 'm5'].every((id) => String(out.text ?? '').includes(mkCand(Number(id.slice(1))).gist)), { detail: '对照组文本必须还在' })

  const conf = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { sensitivity: 'sensitive' } : {}))
  const o3 = runAsm(conf)
  t('confirm：被隔离项不进注入集合', !injectedIds(o3).includes('m1'), { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(o3)) })
  t('confirm：注入条数仍为 5（其余 allow 项照常外发，§10.1.1 逐条剔除）', injectedIds(o3).length === 5, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(o3)) })
  t('confirm：被隔离项的正文不外泄（8 字窗口全查）', leaksSecret(o3).length === 0, { cat: 'impl_mismatch', detail: leaksSecret(o3).slice(0, 3).join(',') })
  t('confirm：低敏 allow 不得覆盖 confirm（m1 仍在外发集合之外）', !String(o3.text ?? '').includes('第1条'), { detail: '§10.1 硬边界 2' })

  const allConf = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, { sensitivity: 'sensitive' }))
  const o4 = runAsm(allConf)
  t('全部 confirm 时注入 0 条（不得假装已获得证据）', injectedIds(o4).length === 0, { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(o4)) })
  t('全部 confirm 时 6 条都有归宿（隔离 ≠ 静默丢弃）', accounting(o4, [1, 2, 3, 4, 5, 6].map((i) => `m${i}`)).missing.length === 0, { detail: JSON.stringify(accounting(o4, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'])) })
  t('全部 confirm 时正文里没有任何候选（不是"少了几条"）', [1, 2, 3, 4, 5, 6].every((i) => !String(o4.text ?? '').includes(mkCand(i).gist)), { detail: '逐条检查' })
}

// —— 1.5 只过滤不泄漏（8 字窗口全覆盖，双向）——
{
  const deny = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { sensitivity: 'restricted' } : {}))
  const out = runAsm(deny)
  const lk = leaksSecret(out)
  t('deny：8 字窗口 0 泄漏（11 个窗口逐个查过）', lk.length === 0, { cat: 'impl_mismatch', detail: lk.join(',') })
  t('deny：其它 5 条文本确实在正文里（泄漏检查不是靠"正文为空"蒙对）', [2, 3, 4, 5, 6].every((i) => String(out.text ?? '').includes(mkCand(i).gist)), { detail: '反向对照' })
  t('deny：被剔除项的 id 也不出现在正文里', !String(out.text ?? '').includes('m1 '), { detail: '正文不得带被拒 id' })
  const g1 = runAsm([1, 2, 3, 4, 5, 6].map((i) => mkCand(i, i === 1 ? { owner_user_id: 'someone_else' } : {})))
  t('G1 owner 越权：8 字窗口 0 泄漏', win(SECRET).filter((w) => String(g1.text ?? '').includes(w)).length === 0, { cat: 'impl_mismatch' })
}

// —— 1.6 过滤失败即拒绝（fail-closed，整体 POLICY_DENIED，正文零候选）——
{
  const boom = () => { throw new Error('policy backend down') }
  // 让过滤器在读取候选字段时抛错：不依赖任何注入接缝，任何真的"读过字段"的实现都会抛
  const hostile = [1, 2, 3, 4, 5, 6].map((i) => {
    const c = mkCand(i)
    return new Proxy(c, {
      get(target, prop, recv) {
        if (prop === 'status' || prop === 'owner_user_id' || prop === 'owner' || prop === 'scope_type') throw new Error('policy backend down')
        return Reflect.get(target, prop, recv)
      },
    })
  })
  const ids = [1, 2, 3, 4, 5, 6].map((i) => `m${i}`)
  let thrown = null
  let returned = null
  try { returned = runAsm(hostile) } catch (e) { thrown = e }
  t('过滤失败必须抛出（不得 fail-open 返回部分结果）', thrown !== null, { cat: 'impl_mismatch', detail: returned ? `返回了 ${injectedIds(returned).length} 条注入` : 'no throw' })
  t('过滤失败的码是 PUBLIC_CODES.POLICY_DENIED', errCodeOf(thrown) === 'POLICY_DENIED', { cat: 'impl_mismatch', detail: String(errCodeOf(thrown)) })
  if (thrown && typeof toErrorResponse === 'function') {
    const env = toErrorResponse(thrown)
    t('过滤失败 → HTTP 403（§9.3 映射）', env?.http === 403, { cat: 'impl_mismatch', detail: String(env?.http) })
    t('过滤失败 → retryable=false（POLICY_DENIED 不可重试）', env?.body?.retryable === false, { cat: 'impl_mismatch', detail: JSON.stringify(env?.body?.retryable) })
  } else {
    t('过滤失败 → HTTP 403（§9.3 映射）', false, { cat: 'impl_mismatch', detail: '未拿到异常' })
    t('过滤失败 → retryable=false（POLICY_DENIED 不可重试）', false, { cat: 'impl_mismatch', detail: '未拿到异常' })
  }
  t('过滤失败的错误对象里没有任何候选正文（不是"少了几条"，是一条都不给）', (() => {
    const blob = JSON.stringify({ m: thrown?.message, d: thrown?.details, s: String(thrown?.stack || '') }) || ''
    const bad = [SECRET, ...Array.from({ length: 5 }, (_, k) => mkCand(k + 2).gist)].filter((x) => blob.includes(x))
    const badW = win(SECRET).filter((w) => blob.includes(w))
    return bad.length === 0 && badW.length === 0
  })(), { cat: 'impl_mismatch', detail: JSON.stringify(thrown?.message) })
  t('反向对照：同一夹具去掉抛错代理 → 正常注入 5 条', (() => {
    const plain = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i))
    try { return injectedIds(runAsm(plain)).length === 5 } catch { return false }
  })(), { detail: '证明抛错来自过滤器而不是夹具本身' })
  t('过滤失败时不得留下任何写库动作（写快照在闸之后）', (() => {
    // 读库（稳定输入）可以有；写库一次都不许有
    const writes = []
    const fakeDb = new Proxy({}, {
      get: (_, p) => {
        if (p !== 'prepare') return undefined
        return () => ({ run() { writes.push(1) }, get() { return undefined }, all() { return [] } })
      },
    })
    try { assembleCtx.fn({ ...basePayload(hostile), db: fakeDb }) } catch { /* 预期 */ }
    return writes.length === 0
  })(), { cat: 'impl_mismatch', detail: '§7.4 第 11 步（写快照）在两道闸之后' })
}

// —— 1.7 derive(sensitivity) → cloud_policy（§10.1 表）——
head('§10.1 derive：sensitivity → cloud_policy（文档表 × 纯函数 × DDL 约束三方）')
{
  const derive = pickFn(['deriveCloudPolicy', 'derivePolicy', 'cloudPolicyFor', 'policyFor', 'derive'])
  t('derive() 可执行', !!derive, { cat: 'impl_missing', detail: '候选名：deriveCloudPolicy/derivePolicy/cloudPolicyFor/policyFor/derive' })
  if (derive) {
    const bad = Object.entries(docDerive).filter(([s, p]) => String(derive.fn(s)) !== p)
    t('派生的 4 档逐条等于 §10.1 表（聚合 every + 违规清单）', bad.length === 0, { cat: 'impl_mismatch', detail: bad.map(([s, p]) => `${s}→${derive.fn(s)}≠${p}`).join(',') })
    t('派生结果 ⊆ CLOUD_POLICY_VALUES（不发明第 5 档）', Object.keys(docDerive).every((s) => Array.isArray(sym('CLOUD_POLICY_VALUES')) && sym('CLOUD_POLICY_VALUES').includes(derive.fn(s))))
    let threw = false
    try { const r = derive.fn('top_secret'); threw = r === undefined || r === null || r === '' || r === 'top_secret' } catch { threw = true }
    t('未登记的 sensitivity 不得被静默映射成某一档', threw, { cat: 'impl_mismatch' })
  }
  // DDL 约束作为第三方行为锚（与 derive 同源判断相互独立）
  const ddl = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
  const hasCase = /cloud_policy\s*=\s*CASE sensitivity/i.test(ddl) || /CASE\s+sensitivity[\s\S]{0,200}WHEN 'normal' THEN 'allow'/i.test(ddl)
  t('DDL 用 CASE sensitivity 强制派生（不能只靠写入方自觉）', hasCase, { cat: 'impl_mismatch', detail: 'schema.sql 的 cloud_policy CHECK' })
  let db = null
  try { db = new DatabaseSync(':memory:'); db.exec(ddl) } catch (e) { db = null; t('schema.sql 可建库', false, { cat: 'impl_mismatch', detail: e.message }) }
  if (db) {
    const ins = (id, s, p) => db.prepare('INSERT INTO memories (id,memory_type,gist,status,created_at,sensitivity,cloud_policy) VALUES (?,?,?,?,?,?,?)')
      .run(id, 'semantic', 'g', 'active', '2026-01-01T00:00:00Z', s, p)
    let mismatchRejected = true
    try { ins('x1', 'restricted', 'allow') } catch { mismatchRejected = false }
    t('DDL 拒绝"restricted 却标 allow"（派生表是硬约束）', mismatchRejected === false, { cat: 'impl_mismatch', detail: '不一致的 (sensitivity, cloud_policy) 必须插入失败' })
    let okAll = true
    for (const [s, p] of Object.entries(docDerive)) { try { ins(`ok_${s}`, s, p) } catch { okAll = false } }
    t('DDL 接受 §10.1 的 4 组合法配对', okAll, { cat: 'impl_mismatch' })
    db.close()
  }
}

// ══════════════════════════════ 2. §10.5 鉴权三档 ══════════════════════════════
head('§10.5 鉴权三档 + 五条浏览器侧防护 + 原因码映射')
{
  const AUTH_PROFILES = sym('AUTH_PROFILES')
  t('AUTH_PROFILES 与 §10.5 三档双向一致', Array.isArray(AUTH_PROFILES) && sameSet(AUTH_PROFILES, docAuthProfiles.map((x) => x.profile)),
    { cat: 'impl_mismatch', detail: `代码 ${JSON.stringify(AUTH_PROFILES)} vs 文档 ${JSON.stringify(docAuthProfiles.map((x) => x.profile))}` })

  const guards = sym('BROWSER_GUARDS')
  const wantGuards = ['host_check', 'origin_allowlist', 'csrf_token', 'no_wildcard_cors', 'local_token']
  t('BROWSER_GUARDS 覆盖 §10.5 五条防护（双向）', Array.isArray(guards) && sameSet(guards, wantGuards), { cat: 'impl_mismatch', detail: JSON.stringify(guards) })
  t('本地令牌文件名已声明（§10.5 最弱保护）', typeof sym('LOCAL_TOKEN_FILE') === 'string' && sym('LOCAL_TOKEN_FILE').length > 0, { cat: 'impl_missing' })

  const auth = pickFn(['authorize', 'authorizeRequest', 'checkAuth', 'requireAuth', 'authGate', 'guardRequest', 'evaluateAuth'])
  t('鉴权入口可执行（authorize(request)）', !!auth, { cat: 'impl_missing', detail: '候选名：authorize/authorizeRequest/checkAuth/requireAuth/authGate/guardRequest/evaluateAuth' })

  // 夹具纪律：**基线全绿**，其余每条只改一个因子 —— 否则"拒了"说明不了是哪条守卫拒的。
  const H = '127.0.0.1:54729'
  const O = 'http://127.0.0.1:54729'
  const req = (over = {}) => ({
    profile: 'development_local', method: 'POST', path: '/api/memory/write',
    host: H, origin: O, token: null,
    headers: { host: H, origin: O, 'x-csrf-token': 't' },
    body: { gist: SECRET }, ...over,
  })
  const callAuth = (r) => {
    if (!auth) return { __nofn: true }
    try { return { ok: true, r: auth.fn(r) } } catch (e) { return { ok: false, r: e } }
  }
  const decision = (res) => {
    if (!auth) return { decided: false, ok: null, code: null, reason: null, raw: null }
    if (res.ok === false) return { decided: true, ok: false, code: errCodeOf(res.r), reason: errReasonOf(res.r), raw: res.r }
    const v = res.r
    if (v && typeof v === 'object' && 'ok' in v) return { decided: true, ok: v.ok === true, code: v.code ?? v.error?.code ?? null, reason: v.reason ?? v.reason_code ?? null, raw: v }
    return { decided: false, ok: null, code: null, reason: null, raw: v ?? null }
  }
  const correctToken = 'tok-batch6-correct'
  const configure = pickFn(['setAuthToken', 'configureAuth', 'setLocalToken', 'useAuthToken'])
  if (configure) { try { configure.fn(correctToken) } catch { /* 记录在断言里 */ } }

  const authCat = auth ? 'impl_mismatch' : 'impl_missing'

  // ① development_local 默认关：**非浏览器、无副作用**的本地调用无需令牌即放行
  //   （否则会和 ② 的"有副作用必须带 CSRF"互斥——两条断言的 profile 相同，只差 method/Origin）
  const dev = decision(callAuth({ profile: 'development_local', method: 'GET', path: '/api/mem.state', host: H, origin: null, token: null, headers: { host: H } }))
  t('development_local + 无令牌 + 只读本地调用 → 允许（§10.5 默认关）', dev.decided && dev.ok === true, { cat: authCat, detail: JSON.stringify(dev) })
  // 基线：浏览器发起的同源有副作用请求，带 CSRF → 放行
  const baseline = decision(callAuth(req()))
  t('基线：development_local + 浏览器同源 + CSRF 头 + 无令牌 → 允许', baseline.decided && baseline.ok === true, { cat: authCat, detail: JSON.stringify(baseline) })

  const sec = decision(callAuth(req({ profile: 'single_user_secure' })))
  t('single_user_secure + 无令牌 → 拒（默认开）', sec.decided && sec.ok === false, { cat: authCat, detail: JSON.stringify(sec) })
  t('single_user_secure 拒信码 = POLICY_DENIED', sec.code === 'POLICY_DENIED', { cat: authCat, detail: String(sec.code) })
  const rem = decision(callAuth(req({ profile: 'remote_or_multi_user' })))
  t('remote_or_multi_user + 无令牌 → 拒（强制开）', rem.decided && rem.ok === false, { cat: authCat, detail: JSON.stringify(rem) })
  t('remote_or_multi_user 拒信码 = POLICY_DENIED', rem.code === 'POLICY_DENIED', { cat: authCat, detail: String(rem.code) })

  const remOk = decision(callAuth(req({ profile: 'remote_or_multi_user', token: correctToken })))
  t('反向对照：remote_or_multi_user + 正确令牌 + CSRF 头 → 允许', remOk.decided && remOk.ok === true, { cat: authCat, detail: JSON.stringify(remOk) })
  const wrong = decision(callAuth(req({ profile: 'remote_or_multi_user', token: 'wrong' })))
  t('错误令牌 → 拒', wrong.decided && wrong.ok === false, { cat: authCat, detail: JSON.stringify(wrong) })

  // 五条防护：在任何 profile 下都成立（§10.5 末段）。每条只改一个因子。
  const badHost = decision(callAuth(req({ host: 'evil.example.com', origin: 'http://evil.example.com', headers: { host: 'evil.example.com', origin: 'http://evil.example.com', 'x-csrf-token': 't' } })))
  t('Host 非 loopback/localhost → 拒（DNS rebinding，development_local 也不例外）', badHost.decided && badHost.ok === false, { cat: authCat, detail: JSON.stringify(badHost) })
  const badOrigin = decision(callAuth(req({ origin: 'https://evil.example', headers: { host: H, origin: 'https://evil.example', 'x-csrf-token': 't' } })))
  t('Origin 不在白名单 → 拒', badOrigin.decided && badOrigin.ok === false, { cat: authCat, detail: JSON.stringify(badOrigin) })
  // ② 浏览器 + 有副作用 + 缺第二道：§10.5「所有有副作用的浏览器请求必须带自定义头或一次性票据」
  //    这条**不受 profile 影响**（"上面五条在任何 profile 下都成立"），所以 development_local 也必须拒
  const noCsrf = decision(callAuth(req({ headers: { host: H, origin: O } })))
  t('有副作用请求缺 CSRF 第二道 → 拒（development_local 也不例外）', noCsrf.decided && noCsrf.ok === false, { cat: authCat, detail: JSON.stringify(noCsrf) })
  const localhostOk = decision(callAuth({
    profile: 'development_local', host: 'localhost:54729', origin: 'http://localhost:54729',
    headers: { host: 'localhost:54729', origin: 'http://localhost:54729', 'x-csrf-token': 't' },
  }))
  t('反向对照：localhost + Origin 同源 + CSRF 头 → 允许', localhostOk.decided && localhostOk.ok === true, { cat: authCat, detail: JSON.stringify(localhostOk) })

  // 差分：四个拒绝必须给出可区分的 reason（合并成一个通用 403 = 假绿）
  // 归因（attribution）：§10.5 点名了五条**互不相同**的防护，所以"是哪一条拒的"必须可观测。
  // 但**不许规定原因码的字符串**——文档没给这四个名字（纪律 12）。
  // 因此归因兼容多个通道：reason / code / guards[] / deniedBy，任一能读出来即可。
  const attribution = (d) => {
    const raw = d.raw && typeof d.raw === 'object' ? d.raw : {}
    return [d.reason, d.code, d.by, d.deniedBy, d.guard, d.guardedBy,
      raw.reason, raw.reason_code, raw.code, raw.guard, raw.deniedBy, raw.by, raw.guardedBy,
      ...(Array.isArray(raw.guards) ? raw.guards : []), ...(Array.isArray(raw.checks) ? raw.checks : [])]
      .filter(Boolean).map(String)
  }
  const attrMap = { host: attribution(badHost), origin: attribution(badOrigin), csrf: attribution(noCsrf), token: attribution(sec) }
  const attrStr = (k) => attrMap[k].join('|')
  t('四种拒绝都能归因到具体防护（reason 或 guards 任一可观测）',
    Object.values(attrMap).every((xs) => xs.length > 0), { cat: authCat, detail: JSON.stringify(Object.fromEntries(Object.entries(attrMap).map(([k, v]) => [k, v.join('|')]))) })
  t('四种拒绝的归因互不相同（不得四条都是同一个通用拒绝）',
    new Set(Object.values(attrMap).map((xs) => xs.join('|'))).size === 4, { cat: authCat, detail: JSON.stringify(Object.fromEntries(Object.entries(attrMap).map(([k, v]) => [k, v.join('|')]))) })
  t('四条 reason 也互不相同（不看 guards，只看原因码这一层）',
    new Set([badHost.reason, badOrigin.reason, noCsrf.reason, sec.reason].map((x) => String(x ?? ''))).size === 4,
    { cat: authCat, detail: JSON.stringify([badHost.reason, badOrigin.reason, noCsrf.reason, sec.reason]) })

  // ── 基线锁（v31 S6-02）─────────────────────────────────────────────
  // §9.3 没有给这四条 reason 起名字（纪律 12：不发明文档值），所以上一版我只断言了
  // "四条互不相同"——结果"把 SCOPE_FORBIDDEN 对调成 PRIVACY_DENIED"仍然绿（因为 guards 通道
  // 仍然能区分）。这正是"码在目录里"式假绿。
  // 折中：把**基线里实现已经声明**的映射锁成回归值。这不是文档要求，是基线回归锁——
  // 改映射 = 改基线，必须同步改本判据（并在批 6 门禁的"已知代价"里记一笔）。
  const BASELINE_REASON = {
    host: { want: 'SCOPE_FORBIDDEN', label: 'S-1 Host 拒绝的原因码' },
    origin: { want: 'PRIVACY_DENIED', label: 'S-2 Origin 拒绝的原因码' },
    csrf: { want: 'AUTH_TOKEN_INVALID', label: 'S-3 CSRF 缺失的原因码' },
    token: { want: 'AUTH_TOKEN_MISSING', label: 'S-4 令牌缺失的原因码' },
  }
  const actualReason = { host: badHost.reason, origin: badOrigin.reason, csrf: noCsrf.reason, token: sec.reason }
  const RC2 = sym('REASON_CODES') ?? {}
  for (const [k, spec] of Object.entries(BASELINE_REASON)) {
    t(`${spec.label} == ${spec.want}（基线锁）`, String(actualReason[k] ?? '') === spec.want,
      { cat: authCat, detail: `实际 ${JSON.stringify(actualReason[k])}｜四条=${JSON.stringify(actualReason)}` })
    t(`${spec.label} 已登记且映射到 POLICY_DENIED`, RC2[String(actualReason[k])] === 'POLICY_DENIED',
      { cat: authCat, detail: `${actualReason[k]} → ${RC2[String(actualReason[k])]}` })
  }
  t('Host 拒绝的归因能对上 §10.5 的 host_check（含 host 语义）', /host/i.test(attrStr('host')), { cat: authCat, detail: attrStr('host') })
  t('Origin 拒绝的归因能对上 §10.5 的 origin_allowlist', /origin/i.test(attrStr('origin')), { cat: authCat, detail: attrStr('origin') })
  t('CSRF 拒绝的归因能对上 §10.5 的 csrf_token', /csrf/i.test(attrStr('csrf')), { cat: authCat, detail: attrStr('csrf') })
  t('鉴权拒绝的归因能对上 §10.5 的 local_token（含 token 语义）', /token/i.test(attrStr('token')), { cat: authCat, detail: attrStr('token') })
  // §9.3：客户端只看 code，所以 code 必须是 13 个之一——实现不得自造第 14 个码
  const PUBLIC = sym('PUBLIC_CODES') ?? {}
  const profBad = decision(callAuth(req({ profile: 'no_such_profile' })))
  t('未知 profile 的拒信 code 也必须落在 13 公共码里（不得自造 VALIDATION_FAILED 这类第 14 个码）',
    profBad.decided && profBad.ok === false && Object.hasOwn(PUBLIC, String(profBad.code)),
    { cat: authCat, detail: `${JSON.stringify(profBad)} ｜ 13 码：${Object.keys(PUBLIC).join(',')}` })

  // §10.5 [规范]：鉴权失败不得把正文写入 quarantine 或任何正式表
  const denyBlob = JSON.stringify({ host: badHost, origin: badOrigin, csrf: noCsrf, sec, wrong })
  const denyLeak = win(SECRET).filter((w) => denyBlob.includes(w))
  t('鉴权失败的拒信里不含请求正文（最小化安全事件）', denyLeak.length === 0, { cat: 'impl_mismatch', detail: denyLeak.slice(0, 3).join(',') })
  t('鉴权失败不落 quarantine / 正式表（用假 db 观察）', (() => {
    const calls = []
    const fakeDb = new Proxy({}, { get: (_, p) => (p === 'prepare' ? () => { calls.push(1); return { run() {}, get() {}, all() { return [] } } } : undefined) })
    try { if (auth) auth.fn({ ...req({ profile: 'remote_or_multi_user' }), db: fakeDb }) } catch { /* 预期 */ }
    return calls.length === 0
  })(), { cat: 'impl_mismatch', detail: '§10.5：鉴权失败最多记最小化安全事件' })
}

// —— 2.2 reason → PUBLIC_CODES 逐条映射（§9.3：不允许孤立原因）——
{
  const REASON_CODES = sym('REASON_CODES')
  const PUBLIC_CODES = sym('PUBLIC_CODES')
  t('REASON_CODES / PUBLIC_CODES 均存在', !!REASON_CODES && !!PUBLIC_CODES, { cat: 'impl_missing' })
  if (REASON_CODES && PUBLIC_CODES) {
    const entries = Object.entries(REASON_CODES)
    const orphan = entries.filter(([, code]) => !Object.hasOwn(PUBLIC_CODES, code)).map(([r, c]) => `${r}→${c}`)
    t('每条原因码都映射到 13 公共码之一（无孤立原因）', orphan.length === 0, { cat: 'impl_mismatch', detail: orphan.join(',') })
    const wrong = entries.filter(([r, code]) => {
      try {
        const e = new MindError(code, 'x', { reason: r })
        const body = e.toResponse()
        return body.code !== code || body.reason_code !== r || e.http !== PUBLIC_CODES[code].http || e.retryable !== PUBLIC_CODES[code].retryable
      } catch { return true }
    }).map(([r]) => r)
    t('每个原因码都能构造出带正确 code/reason_code/http/retryable 的错误（逐条）', wrong.length === 0, { cat: 'impl_mismatch', detail: wrong.join(',') })
    const cross = entries.filter(([r, code]) => {
      try { new MindError(code === 'VALIDATION_ERROR' ? 'NOT_FOUND' : 'VALIDATION_ERROR', 'x', { reason: r }); return true } catch { return false }
    }).map(([r]) => r)
    t('原因码不得挂到错误的公共码下（挂错必须抛）', cross.length === 0, { cat: 'impl_mismatch', detail: cross.join(',') })
    const reasonList = sym('reasonsOf')
    if (typeof reasonList === 'function') {
      const mismatch = Object.keys(PUBLIC_CODES).filter((code) => reasonsOf(REASON_CODES, code).some((r) => REASON_CODES[r] !== code))
      t('reasonsOf(code) 与 REASON_CODES 双向一致', mismatch.length === 0, { cat: 'impl_mismatch', detail: mismatch.join(',') })
    }
    // 鉴权/删除/审批的原因码必须真实存在于目录（否则"逐条映射"是空话）
    const needed = ['AUTH_TOKEN_MISSING', 'AUTH_TOKEN_INVALID', 'PRIVACY_DENIED', 'SCOPE_FORBIDDEN', 'DELETION_STEP_REMAINING', 'APPROVAL_PENDING', 'APPROVAL_EXPIRED', 'APPROVAL_BINDING_CHANGED']
    const missing = needed.filter((r) => !Object.hasOwn(REASON_CODES, r))
    t('§10.1/§10.4/§10.5 需要的 8 个原因码都在目录里', missing.length === 0, { cat: 'impl_mismatch', detail: missing.join(',') })
    const pending = sym('PENDING_REASONS') || {}
    const stale = needed.filter((r) => Number(pending[r] ?? 99) > 6)
    t('这 8 个原因码接线批次 ≤6（不得被推到批 6 之后）', stale.length === 0, { cat: 'impl_mismatch', detail: stale.join(',') })
  } else {
    t('每条原因码都映射到 13 公共码之一（无孤立原因）', false, { cat: 'impl_missing' })
    t('每个原因码都能构造出带正确 code/reason_code/http/retryable 的错误（逐条）', false, { cat: 'impl_missing' })
    t('原因码不得挂到错误的公共码下（挂错必须抛）', false, { cat: 'impl_missing' })
    t('§10.1/§10.4/§10.5 需要的 8 个原因码都在目录里', false, { cat: 'impl_missing' })
    t('这 8 个原因码必须在批 6 接线（台账不得把它们排在 6 之后）', false, { cat: 'impl_missing' })
  }
}
function reasonsOf(table, code) { return Object.entries(table).filter(([, c]) => c === code).map(([r]) => r) }

// —— 2.3 鉴权自设的原因码必须落在 §9.3 目录内（不许野原因码 / 自造公共码）——
{
  const MAP = sym('AUTH_REASON_TO_CODE')
  const RC = sym('REASON_CODES')
  const PC = sym('PUBLIC_CODES')
  t('鉴权原因码目录可读（AUTH_REASON_TO_CODE）', !!MAP && typeof MAP === 'object', { cat: 'impl_missing', detail: '实现须显式声明"鉴权用到哪些原因码"' })
  if (MAP && RC && PC) {
    const badCode = Object.entries(MAP).filter(([, code]) => !Object.hasOwn(PC, code)).map(([r, c]) => `${r}→${c}`)
    t('鉴权声明的每个公共码都在 §9.3 的 13 个里（不得自造 VALIDATION_FAILED 这类第 14 个码）',
      badCode.length === 0, { cat: 'impl_mismatch', detail: badCode.join(',') })
    const wild = Object.keys(MAP).filter((r) => !Object.hasOwn(RC, r))
    t('鉴权原因码全部在 REASON_CODES 目录里（不得有野原因码）', wild.length === 0, { cat: 'impl_mismatch', detail: wild.join(',') })
    const crossed = Object.entries(MAP).filter(([r, c]) => Object.hasOwn(RC, r) && RC[r] !== c).map(([r, c]) => `${r}:${c}≠${RC[r]}`)
    t('鉴权原因码 → 公共码与 REASON_CODES 逐条一致（同一事实只能一个来源）', crossed.length === 0, { cat: 'impl_mismatch', detail: crossed.join(',') })
  } else {
    for (const n of ['鉴权声明的每个公共码都在 §9.3 的 13 个里（不得自造 VALIDATION_FAILED 这类第 14 个码）',
      '鉴权原因码全部在 REASON_CODES 目录里（不得有野原因码）',
      '鉴权原因码 → 公共码与 REASON_CODES 逐条一致（同一事实只能一个来源）']) t(n, false, { cat: 'impl_missing' })
  }
  // 同名常量两处声明 → 交叉断言（§10.5 的 profile 键集）
  const AP = sym('AUTH_PROFILES')
  const AP2 = MODS.get('security.js')?.AUTH_PROFILES
  if (AP && AP2) {
    const keys2 = Array.isArray(AP2) ? AP2 : Object.keys(AP2)
    t('AUTH_PROFILES 两处声明（constants 数组 / security 表）键集一致', sameSet(Array.from(AP), keys2),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(AP)} vs ${JSON.stringify(keys2)}` })
  }
}

// ══════════════════════════════ 3. §10.4 删除与可验证完成 ══════════════════════════════
head('§10.4 删除：逐表清零 / 共享边不误删 / 中断 DELETION_INCOMPLETE / 可续跑')
{
  const DELETION_STEPS = sym('DELETION_STEPS')
  const LABELS = sym('DELETION_STEP_LABELS')
  t('DELETION_STEPS 与 §10.4 原文七步双向一致', Array.isArray(DELETION_STEPS) && DELETION_STEPS.length === 7 && docDeletionSteps.length === 7,
    { cat: 'impl_mismatch', detail: `${JSON.stringify(DELETION_STEPS)} vs ${JSON.stringify(docDeletionSteps)}` })
  if (Array.isArray(DELETION_STEPS) && LABELS && docDeletionSteps.length === 7) {
    const bad = DELETION_STEPS.map((k, i) => [k, LABELS[k], docDeletionSteps[i]]).filter(([, lab, doc]) => String(lab) !== String(doc))
    t('步骤中文名与 §10.4 箭头序列逐项对齐（含顺序）', bad.length === 0, { cat: 'impl_mismatch', detail: bad.map(([k, l, d]) => `${k}:${l}≠${d}`).join(',') })
  } else {
    t('步骤中文名与 §10.4 箭头序列逐项对齐（含顺序）', false, { cat: 'impl_missing' })
  }
  const ENUM = sym('ENUM_OWN')
  const djEnum = Array.isArray(ENUM) ? ENUM.find((e) => e.table === 'deletion_jobs' && e.column === 'status') : null
  t('回执四态在注册表里登记（并声明哪几个文档已定义）', !!djEnum && sameSet(djEnum.docDefined ?? [], docReceipt.states),
    { cat: 'impl_mismatch', detail: `代码 ${JSON.stringify(djEnum?.docDefined)} vs 文档 ${JSON.stringify(docReceipt.states)}` })

  // ── 四态回执：**每个分支一条反例**（v31 V60-01/02/04 就是"只覆盖默认那条"漏的）──
  // 检验者原话："新增了四个状态，但夹具只覆盖了默认那一个"——默认路径替另外三个打了掩护。
  const RECEIPT_STATES = sym('RECEIPT_STATES')
  t('RECEIPT_STATES 已导出且与 §10.4 四种回执双向一致（多一个少一个都红）',
    Array.isArray(RECEIPT_STATES) && sameSet(RECEIPT_STATES, docReceipt.states),
    { cat: 'impl_mismatch', detail: `${JSON.stringify(RECEIPT_STATES)} vs ${JSON.stringify(docReceipt.states)}` })
  const receiptOf = pickFn(['receiptOf', 'deletionReceipt', 'receiptStateOf', 'computeReceipt'])
  t('回执判定纯函数可执行（receiptOf({steps, critical?, backupRetentionActive?})）', !!receiptOf,
    { cat: 'impl_missing', detail: '候选名：receiptOf/deletionReceipt/receiptStateOf/computeReceipt' })
  if (receiptOf && Array.isArray(DELETION_STEPS)) {
    const ALL_DONE = Object.fromEntries(DELETION_STEPS.map((k) => [k, 'done']))
    const call = (p) => { try { return String(receiptOf.fn(p)) } catch (e) { return `__throw__:${e.message}` } }
    // C-10a：备份保留期 → pending_backup_expiry（变异"删掉 backup 分支"必红）
    t('C-10a 七步全成功但备份仍在保留期 → pending_backup_expiry（不得报 completed）',
      call({ steps: ALL_DONE, backupRetentionActive: true }) === 'pending_backup_expiry',
      { cat: 'impl_mismatch', detail: call({ steps: ALL_DONE, backupRetentionActive: true }) })
    // C-10b / C-10c 必须成对：只测 failed 不测"非关键失败"，两行对调仍然绿
    t('C-10b 关键步骤失败（critical=true）→ failed（不是 partially_completed）',
      call({ steps: { ...ALL_DONE, raw: 'failed' }, critical: true }) === 'failed',
      { cat: 'impl_mismatch', detail: call({ steps: { ...ALL_DONE, raw: 'failed' }, critical: true }) })
    t('C-10c 非关键步骤失败（critical=false）→ partially_completed（不是 failed）',
      call({ steps: { ...ALL_DONE, cache: 'failed' }, critical: false }) === 'partially_completed',
      { cat: 'impl_mismatch', detail: call({ steps: { ...ALL_DONE, cache: 'failed' }, critical: false }) })
    // 默认路径也要有一条（不是替身，是补齐第四条）
    t('七步全成功且无备份保留 → completed（默认路径）',
      call({ steps: ALL_DONE }) === 'completed', { cat: 'impl_mismatch', detail: call({ steps: ALL_DONE }) })
    // 覆盖性：四态**每一种都真的能产出来**，且不得产出第 5 种（死分支/漏分支都红）
    const produced = new Set([
      call({ steps: ALL_DONE }),
      call({ steps: ALL_DONE, backupRetentionActive: true }),
      call({ steps: { ...ALL_DONE, raw: 'failed' }, critical: true }),
      call({ steps: { ...ALL_DONE, cache: 'failed' }, critical: false }),
    ])
    t('四态逐一可达（每个状态都有能产出它的输入）且输出 ⊆ 四态（无第 5 种）',
      sameSet([...produced], RECEIPT_STATES), { cat: 'impl_mismatch', detail: JSON.stringify([...produced]) })
    // 优先级：关键步骤失败不得被"备份保留期"掩盖（failed = 需人工，比"线上已清"更重）
    t('关键失败 + 备份保留期 → 仍是 failed（不得被 pending_backup_expiry 掩盖）',
      call({ steps: { ...ALL_DONE, raw: 'failed' }, critical: true, backupRetentionActive: true }) === 'failed',
      { cat: 'impl_mismatch', detail: call({ steps: { ...ALL_DONE, raw: 'failed' }, critical: true, backupRetentionActive: true }) })
  } else {
    for (const n of ['C-10a 七步全成功但备份仍在保留期 → pending_backup_expiry（不得报 completed）',
      'C-10b 关键步骤失败（critical=true）→ failed（不是 partially_completed）',
      'C-10c 非关键步骤失败（critical=false）→ partially_completed（不是 failed）',
      '七步全成功且无备份保留 → completed（默认路径）',
      '四态逐一可达（每个状态都有能产出它的输入）且输出 ⊆ 四态（无第 5 种）',
      '关键失败 + 备份保留期 → 仍是 failed（不得被 pending_backup_expiry 掩盖）']) t(n, false, { cat: 'impl_missing' })
  }

  const runner = pickFn(['runDeletion', 'runDeletionJob', 'deleteMemory', 'purgeMemory', 'forgetMemory', 'executeDeletionJob', 'deletionJob'])
  t('删除作业入口可执行（runDeletion(db, {targetId})）', !!runner, { cat: 'impl_missing', detail: '候选名：runDeletion/runDeletionJob/deleteMemory/purgeMemory/forgetMemory/executeDeletionJob' })

  const ddl = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
  const MARK = { A: '甲', B: '乙', C: '丙' }
  /** 建夹具：A 为被删目标，B/C 为对端；含 B↔C 共享边 */
  function fixture() {
    const db = new DatabaseSync(':memory:')
    db.exec(ddl)
    // 夹具纪律（弱靶）：正文里**不许出现 id 字面量**，否则 `WHERE memory_fts MATCH '<id>'`
    // 这种错写法也能"碰巧删掉"，把缺陷藏起来。用互不相同的汉字做标记。
    const gist = (id) => `记忆${MARK[id]}的正文内容独一无二标记${MARK[id]}${MARK[id]}`
    for (const id of ['A', 'B', 'C']) {
      db.prepare('INSERT INTO memories (id,memory_type,gist,detail,quote,content,status,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, 'semantic', gist(id), `明细${MARK[id]}`, `引文${MARK[id]}`, `正文${MARK[id]}`, 'active', '2026-01-01T00:00:00Z')
      db.prepare('INSERT INTO memory_sources (id,memory_id,quote_ref,created_at) VALUES (?,?,?,?)').run(`src_${id}`, id, `引${MARK[id]}`, '2026-01-01T00:00:00Z')
      db.prepare('INSERT INTO memory_revisions (id,memory_id,version,created_at) VALUES (?,?,?,?)').run(`rev_${id}`, id, 1, '2026-01-01T00:00:00Z')
      db.prepare('INSERT INTO memory_fts (memory_id,gist,detail,content) VALUES (?,?,?,?)').run(id, gist(id), `明细${MARK[id]}`, `正文${MARK[id]}`)
      db.prepare('INSERT INTO memory_fts_tri (memory_id,gist,detail) VALUES (?,?,?)').run(id, gist(id), `明细${MARK[id]}`)
      for (const [k, g] of win(gist(id), 2).entries()) db.prepare('INSERT INTO memory_gram (memory_id,gram,pos) VALUES (?,?,?)').run(id, g, k)
    }
    db.prepare('INSERT INTO memory_relations (id,from_memory_id,to_memory_id,relation,created_at) VALUES (?,?,?,?,?)').run('e_AB', 'A', 'B', 'supports', '2026-01-01T00:00:00Z')
    db.prepare('INSERT INTO memory_relations (id,from_memory_id,to_memory_id,relation,created_at) VALUES (?,?,?,?,?)').run('e_CA', 'C', 'A', 'supports', '2026-01-01T00:00:00Z')
    db.prepare('INSERT INTO memory_relations (id,from_memory_id,to_memory_id,relation,created_at) VALUES (?,?,?,?,?)').run('e_BC', 'B', 'C', 'supports', '2026-01-01T00:00:00Z')
    db.prepare("INSERT INTO access_log (memory_id,actor,access_source,at) VALUES (?,?,?,?)").run('A', 'user', 'explicit_query', '2026-01-02T00:00:00Z')
    return db
  }
  const count = (db, sql, ...a) => { try { return Number(db.prepare(sql).get(...a)?.c ?? 0) } catch { return -1 } }
  const countsFor = (db, id) => ({
    // 注意：不把 memories.content 的"非空"当残留判据——墓碑串是合法写法。
    // 正文是否残留由 residueIn() 按原文标记串判定。
    memory_sources: count(db, 'SELECT count(*) c FROM memory_sources WHERE memory_id = ?', id),
    memory_revisions: count(db, 'SELECT count(*) c FROM memory_revisions WHERE memory_id = ?', id),
    memory_fts: count(db, 'SELECT count(*) c FROM memory_fts WHERE memory_id = ?', id),
    memory_fts_tri: count(db, 'SELECT count(*) c FROM memory_fts_tri WHERE memory_id = ?', id),
    memory_gram: count(db, 'SELECT count(*) c FROM memory_gram WHERE memory_id = ?', id),
    memory_relations: count(db, 'SELECT count(*) c FROM memory_relations WHERE from_memory_id = ? OR to_memory_id = ?', id, id),
  })
  const TOTAL_TABLES = ['memory_sources', 'memory_revisions', 'memory_fts', 'memory_fts_tri', 'memory_gram', 'memory_relations']

  if (!runner) {
    for (const n of ['删除后逐表计数为 0（含 memory_fts / memory_relations / memory_gram）',
      '删除后正文清空（raw 步：content/detail/quote 不得残留）',
      '共享边 B↔C 不误删（只删以 A 为端点的边）',
      '对端记录 B / C 不受影响（只删边不级联删记录）',
      '对端 B 的索引未被误删',
      'deletion_jobs 落一条回执且状态 ∈ 四终态',
      '回执里七个步骤都有状态（键集 == DELETION_STEPS）',
      'S-6：回执七步逐项 === "done"（逐项断言，不是只看 status）',
      '返回的回执与落库的 steps_json 逐键一致（双向，不得一处 done 一处 pending）',
      '注入 summary 步失败：raw 的状态与事实一致（content 真被清了才配叫 done）',
      '注入 summary 步失败：summary 的状态与事实一致（gist 真被清了才配叫 done）',
      '注入 summary 步失败：gist 必须还在（该步没跑，摘要不得已被抹掉）',
      '注入 summary 步失败：整体报 DELETION_INCOMPLETE（不得静默成功）',
      '注入 summary 步失败：resumeSteps == 回执里真正 done 的步集（双向，不得虚报已完成）',
      '中断时返回/抛出 DELETION_INCOMPLETE（§9.3 409 可续跑）',
      '中断后作业不得标记 completed（不得假装完成）',
      '中断后已完成的步骤有记录、未完成的步骤不是 done（逐条列出未成功项）',
      '中断后残留可观测（memory_gram 仍有行 → 续跑有意义）',
      '续跑后逐表计数为 0（可验证完成）',
      '续跑后回执为 completed 且 steps 全 success',
      '续跑不重复创建作业（同一目标只有一条 job）',
      '续跑后共享边 B↔C 仍在（中断不破坏不变量）']) t(n, false, { cat: 'impl_missing' })
  } else {
    let db = null
    try { db = fixture() } catch (e) { t('删除夹具可建库', false, { cat: 'impl_mismatch', detail: e.message }) }
    let first = null
    if (db) {
      const before = countsFor(db, 'A')
      t('前提：夹具里 A 的六张表计数均 > 0（分支可达）', TOTAL_TABLES.every((k) => before[k] > 0), { detail: JSON.stringify(before) })
      try { first = runner.fn(db, { targetId: 'A', reason: 'user_request' }) } catch (e) { first = e }
    }
    const okRun = db && first && !(first instanceof Error)
    const after = db ? countsFor(db, 'A') : null
    t('删除后逐表计数为 0（含 memory_fts / memory_relations / memory_gram）', !!after && TOTAL_TABLES.every((k) => after[k] === 0),
      { cat: 'impl_mismatch', detail: okRun ? JSON.stringify(after) : String(first?.message ?? first) })
    // 「原文是否还在」用**残留标记串**判定：允许把正文换成墓碑串（§10.4 原文 → 摘要），
    // 但不允许原文任何一个可读片段活下来。这样既不逼实现清成空串，也抓得住"忘了清"。
    // 注意 gist 也在检查范围内：§10.4 的第二步就是"摘要"，只清 content 不算删干净。
    const residueIn = (id) => {
      const row = db.prepare('SELECT content, detail, quote, gist FROM memories WHERE id = ?').get(id)
      if (!row) return []
      const marks = [`正文${MARK[id]}`, `明细${MARK[id]}`, `引文${MARK[id]}`, `记忆${MARK[id]}的正文内容`]
      return marks.filter((m) => [row.content, row.detail, row.quote, row.gist].some((v) => String(v ?? '').includes(m)))
    }
    t('删除后正文不得残留（raw + summary 两步：content/detail/quote/gist 里一处标记都不许留）',
      !!db && residueIn('A').length === 0, { cat: 'impl_mismatch', detail: `残留：${db ? residueIn('A').join(',') : ''}` })
    t('反向对照：同一套残留检测在未删除的对端 B 上必须命中（检测器有效）',
      !!db && residueIn('B').length >= 2, { cat: 'impl_mismatch', detail: db ? `B 命中 ${residueIn('B').length} 处` : '' })
    t('共享边 B↔C 不误删（只删以 A 为端点的边）', !!db && count(db, "SELECT count(*) c FROM memory_relations WHERE id = 'e_BC'") === 1, { cat: 'impl_mismatch', detail: '§10.4：不得因删一个节点误删两端都在的共享边' })
    t('对端记录 B / C 不受影响（只删边不级联删记录）', !!db && count(db, "SELECT count(*) c FROM memories WHERE id IN ('B','C')") === 2, { cat: 'impl_mismatch' })
    t('对端 B 的索引未被误删', !!db && count(db, 'SELECT count(*) c FROM memory_fts WHERE memory_id = ?', 'B') === 1, { cat: 'impl_mismatch' })
    t('deletion_jobs 落一条回执且状态 ∈ 四终态', !!db && (() => {
      const jobs = db.prepare('SELECT status, steps_json, finished_at FROM deletion_jobs WHERE target_id = ?').all('A')
      return jobs.length === 1 && docReceipt.states.includes(jobs[0].status)
    })(), { cat: 'impl_mismatch', detail: JSON.stringify(db ? db.prepare('SELECT status FROM deletion_jobs').all() : null) })
    t('回执里七个步骤都有状态（键集 == DELETION_STEPS）', !!db && (() => {
      const j = db.prepare('SELECT steps_json FROM deletion_jobs WHERE target_id = ?').get('A')
      if (!j) return false
      let steps = {}
      try { steps = JSON.parse(j.steps_json) } catch { return false }
      return sameSet(Object.keys(steps), DELETION_STEPS) && Object.values(steps).every((v) => typeof v === 'string' && v !== '')
    })(), { cat: 'impl_mismatch' })
    // S-6：步骤表必须**逐项** done（不是"整体看起来完成"）
    t('S-6：回执七步逐项 === "done"（逐项断言，不是只看 status）', !!db && (() => {
      const j = db.prepare('SELECT steps_json FROM deletion_jobs WHERE target_id = ?').get('A')
      if (!j) return false
      let steps = {}
      try { steps = JSON.parse(j.steps_json) } catch { return false }
      return DELETION_STEPS.every((k) => String(steps[k]) === 'done')
    })(), { cat: 'impl_mismatch', detail: (() => { try { return String(db.prepare('SELECT steps_json FROM deletion_jobs WHERE target_id = ?').get('A')?.steps_json) } catch { return '' } })() })
    // 双向：**返回的回执**与**落库的回执**必须是同一份步骤表（否则一边假账一边真账，谁都发现不了）
    t('返回的回执与落库的 steps_json 逐键一致（双向，不得一处 done 一处 pending）', !!db && (() => {
      if (!first || first instanceof Error) return false
      const pub = first.steps ?? first.receipt?.steps ?? first.data?.steps
      if (!pub || typeof pub !== 'object') return false
      const j = db.prepare('SELECT steps_json FROM deletion_jobs WHERE target_id = ?').get('A')
      if (!j) return false
      let dbSteps = {}
      try { dbSteps = JSON.parse(j.steps_json) } catch { return false }
      return DELETION_STEPS.every((k) => String(pub[k]) === String(dbSteps[k]))
    })(), { cat: 'impl_mismatch', detail: '阈值：返回 { steps } 或 receipt.steps' })

    // —— C-10d：管线不得硬编码 'completed'。用**非默认状态**驱动一次（V60-04 的唯一杀手）——
    if (db && receiptOf) {
      const db3 = fixture()
      let r3 = null
      try { r3 = runner.fn(db3, { targetId: 'A', backupRetentionActive: true, reason: 'backup_retention' }) } catch (e) { r3 = e }
      const retStatus = String(r3?.status ?? r3?.code ?? '')
      t('C-10d 管线：备份仍在保留期 → 返回 pending_backup_expiry（不是恒 completed）',
        retStatus === 'pending_backup_expiry', { cat: 'impl_mismatch', detail: `返回 status=${JSON.stringify(retStatus)}` })
      const job3 = (() => { try { return db3.prepare('SELECT status, steps_json FROM deletion_jobs WHERE target_id = ?').get('A') } catch { return null } })()
      t('C-10d 落库：deletion_jobs.status 与返回值一致（双向，不得一处 completed 一处 pending_backup_expiry）',
        !!job3 && String(job3.status) === retStatus, { cat: 'impl_mismatch', detail: `落库 ${JSON.stringify(job3?.status)} ｜ 返回 ${JSON.stringify(retStatus)}` })
      t('C-10d 单一来源：返回 status == receiptOf({steps: 返回的 steps, 同一组 flags})',
        (() => {
          const pub = r3?.steps ?? r3?.receipt?.steps
          if (!pub || typeof pub !== 'object') return false
          let want = null
          try { want = String(receiptOf.fn({ steps: pub, backupRetentionActive: true })) } catch { return false }
          return want === retStatus
        })(), { cat: 'impl_mismatch', detail: '回执状态必须由步骤表推出，不得另行写死' })
      db3.close()
    }
    // §10.4「回执」的**双向蕴含**：本次未设备份保留期，故 completed ⟺ 七步全 done。
      // （不要求 finished_at：文档没规定这个字段，纪律 12 不发明期望值）
    t('回执状态 completed ⟺ 七步全 done（双向蕴含，不得"标了完成还有步骤没做"）', !!db && (() => {
      const j = db.prepare('SELECT status, steps_json FROM deletion_jobs WHERE target_id = ?').get('A')
      if (!j) return false
      let steps = {}
      try { steps = JSON.parse(j.steps_json) } catch { return false }
      const allDone = DELETION_STEPS.every((k) => ['done', 'completed'].includes(String(steps[k])))
      return (j.status === 'completed') === allDone
    })(), { cat: 'impl_mismatch', detail: String(db ? JSON.stringify(db.prepare('SELECT status, steps_json FROM deletion_jobs WHERE target_id = ?').get('A')) : '') })

    // —— 步骤表必须**挣得**它的 done ——
    // 只断言 steps.summary==='done' 抓不住"先把 done 写死、再指望活儿干了"。
    // 让它真的失败一次，两个方向互相印证：状态没 done ⇔ 数据没清。
    if (db) {
      const db2 = fixture()
      let r2 = null
      try { r2 = runner.fn(db2, { targetId: 'A', failOn: 'summary' }) } catch (e) { r2 = e }
      const steps2 = (r2 && typeof r2 === 'object' && (r2.steps ?? r2.details?.steps)) || {}
      const row2 = (() => { try { return db2.prepare('SELECT content, gist FROM memories WHERE id = ?').get('A') } catch { return null } })()
      const gistLeft = String(row2?.gist ?? '')
      const contentLeft = String(row2?.content ?? '')
      const c2 = errCodeOf(r2) || r2?.status || r2?.code
      // 关键：**不规定"前序步骤必须叫 done"**——那会逼实现记假账。
      // 只要求"状态 ⇔ 事实"：该步的效果发生了才配叫 done，没发生就必须是 pending/failed。
      // 这样两种结构都能过：①raw/summary 各自在自己步里干活；②都放在循环后统一干活。
      const rawDone = String(steps2.raw ?? '') === 'done'
      const summaryDone = String(steps2.summary ?? '') === 'done'
      const contentCleared = !contentLeft.includes(`正文${MARK.A}`) && !contentLeft.includes(`记忆${MARK.A}的正文内容`)
      const gistCleared = !gistLeft.includes(`记忆${MARK.A}的正文内容`)
      t('注入 summary 步失败：raw 的状态与事实一致（content 真被清了才配叫 done）',
        Object.keys(steps2).length > 0 && rawDone === contentCleared,
        { cat: 'impl_mismatch', detail: `steps.raw=${JSON.stringify(steps2.raw)} ｜ content 已清=${contentCleared}` })
      t('注入 summary 步失败：summary 的状态与事实一致（gist 真被清了才配叫 done）',
        Object.keys(steps2).length > 0 && summaryDone === gistCleared,
        { cat: 'impl_mismatch', detail: `steps.summary=${JSON.stringify(steps2.summary)} ｜ gist 已清=${gistCleared}` })
      t('注入 summary 步失败：gist 必须还在（该步没跑，摘要不得已被抹掉）',
        gistLeft.includes(`记忆${MARK.A}的正文内容`), { cat: 'impl_mismatch', detail: `gist=${JSON.stringify(gistLeft)}` })
      t('注入 summary 步失败：整体报 DELETION_INCOMPLETE（不得静默成功）', c2 === 'DELETION_INCOMPLETE', { cat: 'impl_mismatch', detail: String(c2) })
      // 续跑依据必须与"事实已完成"一致：不得把 failed/pending 的步塞进 resumeSteps
      t('注入 summary 步失败：resumeSteps == 回执里真正 done 的步集（双向，不得虚报已完成）', (() => {
        const rs = r2?.resumeSteps ?? r2?.details?.resumeSteps
        if (!Array.isArray(rs)) return false
        const doneNow = DELETION_STEPS.filter((k) => String(steps2[k] ?? '') === 'done' && (k !== 'raw' || contentCleared) && (k !== 'summary' || gistCleared))
        return sameSet(rs, doneNow)
      })(), { cat: 'impl_mismatch', detail: JSON.stringify(r2?.resumeSteps ?? r2?.details?.resumeSteps ?? null) })
      db2.close()
    }

    // —— 中断也必须有回执：让四态里的第三/第四态在**管线上**可达 ——
    // 依据 doc:1429「每步记状态，完成后回执」+ doc:1435「partially_completed 部分步骤成功，
    // 未成功项逐条列出」——若中断不落库，这两态永远写不出来，等于退回"完成/未完成两态"。
    // 用 DB 触发器制造中断（不依赖任何注入接缝）；同一中断、只改 critical 一个因子 → 两态成对。
    if (db) {
      const interrupted = (extra = {}) => {
        const d = fixture()
        d.exec("CREATE TRIGGER IF NOT EXISTS booby BEFORE DELETE ON memory_gram BEGIN SELECT RAISE(ABORT,'boom'); END;")
        let err = null
        try { runner.fn(d, { targetId: 'A', reason: 'interrupt_receipt', ...extra }) } catch (e) { err = e }
        let job = null
        try { job = d.prepare('SELECT status, steps_json FROM deletion_jobs WHERE target_id = ?').get('A') } catch { job = null }
        let steps = {}
        try { steps = JSON.parse(job?.steps_json ?? '{}') } catch { steps = {} }
        const left = (tbl, col) => { try { return Number(d.prepare(`SELECT count(*) c FROM ${tbl} WHERE ${col} = ?`).get('A')?.c ?? 0) } catch { return -1 } }
        const residue = { gram: left('memory_gram', 'memory_id'), fts: left('memory_fts', 'memory_id') }
        d.close()
        return { err, job, steps, residue, code: errCodeOf(err) }
      }
      const soft = interrupted()
      t('中断后必须落一条 partially_completed 回执（四态里的第三态在管线上可达）',
        soft.job?.status === 'partially_completed', { cat: 'impl_mismatch', detail: JSON.stringify(soft.job ?? null) })
      t('中断回执必须逐条列出未成功项（steps_json 里存在非 done 的步，不是整片 done）',
        Object.keys(soft.steps).length > 0 && Object.values(soft.steps).some((v) => !['done', 'completed'].includes(String(v))),
        { cat: 'impl_mismatch', detail: JSON.stringify(soft.steps) })
      t('中断仍须抛 DELETION_INCOMPLETE（状态落了库 ≠ 不报错）',
        soft.code === 'DELETION_INCOMPLETE', { cat: 'impl_mismatch', detail: String(soft.code) })
      t('中断回执不得报 completed（"线上已清除"必须是真的：确有索引残留未清）',
        soft.job?.status !== 'completed' && (soft.residue.gram > 0 || soft.residue.fts > 0),
        { cat: 'impl_mismatch', detail: `status=${JSON.stringify(soft.job?.status)} ｜ 残留=${JSON.stringify(soft.residue)}` })
      // 同一中断、只改 critical → failed（与上一条成对：catch 里写死某个状态必红）
      const hard = interrupted({ critical: true })
      t('同一中断 + critical=true → 落 failed（与 partially_completed 成对，不得写死一个状态）',
        hard.job?.status === 'failed', { cat: 'impl_mismatch', detail: JSON.stringify(hard.job ?? null) })
      t('中断回执状态与抛出的状态一致（err.receiptStatus 若有，必须等于落库值）',
        (() => {
          const fromErr = soft.err?.receiptStatus ?? soft.err?.details?.receiptStatus
          return fromErr === undefined || String(fromErr) === String(soft.job?.status)
        })(), { cat: 'impl_mismatch', detail: `err=${JSON.stringify(soft.err?.receiptStatus ?? null)} vs db=${JSON.stringify(soft.job?.status ?? null)}` })
    }

    // —— 中断：用 DDL 触发器让 memory_gram 删不掉（不依赖任何注入接缝）——
    if (db) {
      db.exec("CREATE TRIGGER IF NOT EXISTS booby BEFORE DELETE ON memory_gram BEGIN SELECT RAISE(ABORT,'boom'); END;")
      db.close()
      db = fixture()
      db.exec("CREATE TRIGGER IF NOT EXISTS booby BEFORE DELETE ON memory_gram BEGIN SELECT RAISE(ABORT,'boom'); END;")
      let second = null
      try { second = runner.fn(db, { targetId: 'A', reason: 'interrupt' }) } catch (e) { second = e }
      const code = errCodeOf(second) || second?.status || second?.code
      t('中断时返回/抛出 DELETION_INCOMPLETE（§9.3 409 可续跑）', code === 'DELETION_INCOMPLETE', { cat: 'impl_mismatch', detail: String(code) })
      const job = db.prepare('SELECT status, steps_json FROM deletion_jobs ORDER BY created_at DESC, rowid DESC LIMIT 1').get()
      t('中断后作业不得标记 completed（不得假装完成）', !job || job.status !== 'completed', { cat: 'impl_mismatch', detail: JSON.stringify(job) })
      // §10.4「每步记状态」：持久化回执 **或** 中断异常携带的 steps/resumeSteps 都算记录
      const partial = (() => {
        let fromDb = {}
        try { fromDb = JSON.parse(job?.steps_json ?? '{}') } catch { fromDb = {} }
        if (Object.keys(fromDb).length) return { where: 'db', steps: fromDb }
        const fromErr = second && typeof second === 'object' ? (second.steps ?? second.details?.steps) : null
        if (fromErr && typeof fromErr === 'object') return { where: 'err', steps: fromErr }
        return { where: null, steps: {} }
      })()
      const doneCount = Object.values(partial.steps).filter((v) => ['done', 'completed'].includes(String(v))).length
      const notDone = Object.values(partial.steps).filter((v) => !['done', 'completed'].includes(String(v)))
      t('中断后已完成的步骤有记录、未完成的步骤不是 done（逐条列出未成功项，不要求只有"完成/未完成"两态）',
        Object.keys(partial.steps).length > 0 && doneCount > 0 && notDone.length > 0,
        { cat: 'impl_mismatch', detail: `${partial.where ?? '无记录'}: ${JSON.stringify(partial.steps)}` })
      t('中断记录里"未成功项"必须逐条列出（值不是空串，也不许只剩一个布尔）',
        notDone.length > 0 && notDone.every((v) => typeof v === 'string' && v.length > 0),
        { cat: 'impl_mismatch', detail: JSON.stringify(notDone) })
      t('中断后残留可观测（memory_gram 仍有行 → 续跑有意义）', count(db, 'SELECT count(*) c FROM memory_gram WHERE memory_id = ?', 'A') > 0, { detail: '反向对照：证明中断真的发生了' })

      db.exec('DROP TRIGGER booby')
      let third = null
      try { third = runner.fn(db, { targetId: 'A', reason: 'resume' }) } catch (e) { third = e }
      const after2 = countsFor(db, 'A')
      t('续跑后逐表计数为 0（可验证完成）', TOTAL_TABLES.every((k) => after2[k] === 0), { cat: 'impl_mismatch', detail: `${JSON.stringify(after2)} ｜ ${third instanceof Error ? third.message : ''}` })
      t('续跑后回执为 completed 且 steps 全 success', (() => {
        const j = db.prepare('SELECT status, steps_json FROM deletion_jobs ORDER BY created_at DESC, rowid DESC LIMIT 1').get()
        if (!j || j.status !== 'completed') return false
        try { return Object.values(JSON.parse(j.steps_json)).every((v) => String(v) === 'done' || String(v) === 'completed') } catch { return false }
      })(), { cat: 'impl_mismatch' })
      t('续跑不重复创建作业（同一目标只有一条 job）', count(db, 'SELECT count(*) c FROM deletion_jobs WHERE target_id = ?', 'A') === 1, { cat: 'impl_mismatch', detail: String(count(db, 'SELECT count(*) c FROM deletion_jobs WHERE target_id = ?', 'A')) })
      t('续跑后共享边 B↔C 仍在（中断不破坏不变量）', count(db, "SELECT count(*) c FROM memory_relations WHERE id = 'e_BC'") === 1, { cat: 'impl_mismatch' })
      db.close()
    } else {
      for (const n of ['中断时返回/抛出 DELETION_INCOMPLETE（§9.3 409 可续跑）', '中断后作业不得标记 completed（不得假装完成）',
        '中断后已完成的步骤有记录、未完成的步骤不是 done（逐条列出未成功项）', '中断后残留可观测（memory_gram 仍有行 → 续跑有意义）',
        '续跑后逐表计数为 0（可验证完成）', '续跑后回执为 completed 且 steps 全 success',
        '续跑不重复创建作业（同一目标只有一条 job）', '续跑后共享边 B↔C 仍在（中断不破坏不变量）']) t(n, false, { cat: 'impl_missing' })
    }
  }
}

// ══════════════════════════════ 3.5 §10.1.1 多记忆 G2 聚合（P0-3）══════════════════════════════
head('§10.1.1 多记忆同时外发：逐条独立 G2 / 隔离 / 审批绑定（P0-3 验收 1–10）')
{
  // 文档骨架（doc:1370 + doc:1405）：**每条记忆独立执行 G2；单条的授权结果不得扩大其他记忆的授权范围。**
  // 判据写法：每条都是"逐条判 → 聚合判"的对照；只看 included 里"有 A"这种单向断言一律不算数。
  const PSA = sym('POLICY_BY_SENSITIVITY')
  const MAXR = sym('MAX_REDACT_ROUNDS')
  const ABF = sym('APPROVAL_BINDING_FIELDS')
  const g2 = pickFn(['g2ForItem', 'g2Item', 'gate2ForItem'])
  const agg = pickFn(['aggregateEgress', 'aggregateG2', 'egressAggregate'])
  const bind = pickFn(['checkApprovalBinding', 'approvalBindingOk', 'checkBinding'])
  t('P0-3 导出面齐全（POLICY_BY_SENSITIVITY / MAX_REDACT_ROUNDS / APPROVAL_BINDING_FIELDS / g2ForItem / aggregateEgress / checkApprovalBinding）',
    !!PSA && Number.isInteger(MAXR) && Array.isArray(ABF) && !!g2 && !!agg && !!bind,
    { cat: 'impl_missing', detail: JSON.stringify({ PSA: !!PSA, MAXR, ABF: Array.isArray(ABF), g2: !!g2, agg: !!agg, bind: !!bind }) })

  // 调用器：缺函数时返回空壳，让断言失败而不是抛崩（保证条数稳定）
  const callG2 = (item) => { try { return g2 ? (g2.fn(item) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
  const callAgg = (items, opts) => { try { return agg ? (agg.fn(items, opts) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
  const callBind = (a, w) => { try { return bind ? (bind.fn(a, w) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
  const rowsOf = (x) => Array.from(Array.isArray(x) ? x : [])
  const idsOf = (x) => sorted(rowsOf(x).map((r) => r.id))
  const rowOf = (x, id) => rowsOf(x).find((r) => String(r.id) === id)

  // —— 夹具（同一批数据贯穿全部验收，便于"逐条 vs 聚合"对照）——
  const IT = {
    A: { id: 'A', sensitivity: 'normal', gist: '普通偏好：喜欢雨天散步' },
    B: { id: 'B', sensitivity: 'personal', gist: '联系方式 a@b.com 手机 13800138000' },
    C: { id: 'C', sensitivity: 'sensitive', gist: '体检报告摘要：需要本人确认后才可外发' },
    D: { id: 'D', sensitivity: 'restricted', gist: '机密档案甲案发地点是青叶町三丁目仓库' },
  }
  const BATCH = [IT.A, IT.B, IT.C, IT.D]
  const out = callAgg(BATCH)
  const included = rowsOf(out.included)
  const isolated = rowsOf(out.isolated)
  const excluded = rowsOf(out.excluded)
  const statuses = rowsOf(out.statuses)
  const st = (id) => statuses.find((s) => String(s.id) === id) ?? {}

  // —— 前提锁（纪律 14）：等价结论必须建立在"夹具真的走到四条分支"之上 ——
  t('前提：同一批 4 条候选恰好覆盖 allow/redact/confirm/deny 四个分支',
    sameSet(statuses.map((s) => String(s.start)), ['allow', 'redact', 'confirm', 'deny']),
    { cat: 'impl_mismatch', detail: JSON.stringify(statuses) })
  t('前提：statuses 覆盖全部 id（逐条判定没有漏项）', sameSet(statuses.map((s) => String(s.id)), ['A', 'B', 'C', 'D']), { detail: JSON.stringify(idsOf(statuses)) })

  // —— 验收 1：单条 deny 不阻断其他独立允许 ——
  t('验收1 单条 deny 不阻断：D(restricted) 与 A(normal) 同批时 A 仍进入 included',
    idsOf(included).includes('A'), { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(included)) })
  t('验收1 D 被逐条剔除（excluded 含 D，且最终策略为 deny）',
    String(rowOf(excluded, 'D')?.policy) === 'deny', { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(excluded)) })
  t('验收1 打乱顺序（[D,C,A]）不影响各条归属（逐条独立 ⇒ 与顺序无关）',
    (() => { const o = callAgg([IT.D, IT.C, IT.A]); return sameList(idsOf(o.included), ['A']) && sameList(idsOf(o.isolated), ['C']) && sameList(idsOf(o.excluded), ['D']) })(),
    { cat: 'impl_mismatch' })

  // —— 验收 2：allow 不覆盖其他记忆 ——
  t('验收2 A 是 allow 时，C 仍必须 isolated（不得被低敏 allow 覆盖）',
    String(rowOf(isolated, 'C')?.policy) === 'confirm', { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(isolated)) })
  t('验收2 A 是 allow 时，D 仍必须 excluded', idsOf(excluded).includes('D'), { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(excluded)) })
  t('验收2 included 恰好是逐条 allow 的那部分（不是"只要有一条 allow 就全放行"）',
    sameList(idsOf(included), ['A', 'B']) && included.length === 2, { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(included)) })

  // —— 守恒：三条分桶必须**恰好划分**整批（无遗漏、无重复、无越界）——
  {
    const all = [...idsOf(included), ...idsOf(isolated), ...idsOf(excluded)]
    const inputIds = BATCH.map((x) => x.id)
    t('分桶守恒：included ∪ isolated ∪ excluded == 输入集合，且无重复（名额守恒）',
      sameList(all, inputIds) && dupes(all).length === 0, { cat: 'impl_mismatch', detail: JSON.stringify(all) })
    t('隔离区与已准入区不相交（未被审批的数据不得混进外发载荷）',
      idsOf(included).filter((x) => idsOf(isolated).includes(x)).length === 0, { cat: 'impl_mismatch' })
  }

  // —— 验收 3：未审批的 confirm 不进入任何外发载荷 ——
  t('验收3 included 里不得出现 C（未审批的 confirm）', !idsOf(included).includes('C'), { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(included)) })
  t('验收3 未审批时 pendingApproval === true（调用方必须知道"有人在等审批"）',
    out.pendingApproval === true, { cat: 'impl_mismatch', detail: String(out.pendingApproval) })
  t('验收3 C 的正文不得以任何形式混进 included（逐条比对文本）',
    included.every((r) => !String(r.text ?? '').includes(IT.C.gist)), { cat: 'impl_mismatch' })
  t('验收3 C 被留在隔离区且策略仍是 confirm（不是被悄悄降级成 allow/deny）',
    String(rowOf(isolated, 'C')?.policy) === 'confirm', { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(isolated)) })

  // —— 验收 4：脱敏后必须重新执行 G2 ——
  t('验收4 B 的起点是 redact', String(st('B').start) === 'redact', { cat: 'impl_mismatch', detail: JSON.stringify(st('B')) })
  t('验收4 B 的最终策略 ∈ {allow, confirm, deny}（重检结果，不是沿用 redact）',
    ['allow', 'confirm', 'deny'].includes(String(st('B').final)), { cat: 'impl_mismatch', detail: String(st('B').final) })
  t('验收4 B 至少真的脱敏过一轮（redactRounds ≥ 1 且 ≤ MAX_REDACT_ROUNDS）',
    Number(st('B').redactRounds) >= 1 && Number(st('B').redactRounds) <= Number(MAXR ?? 2), { cat: 'impl_mismatch', detail: JSON.stringify(st('B')) })
  t('验收4 外发的是**脱敏后的文本**：原文任意 8 字子串都不得出现在 B 的外发内容里',
    (() => { const r = rowOf(included, 'B'); if (!r) return false; return win(IT.B.gist).every((w) => !String(r.text ?? '').includes(w)) })(),
    { cat: 'impl_mismatch', detail: JSON.stringify(rowOf(included, 'B')?.text) })
  t('验收4 原文里的敏感片段（邮箱 / 11 位号码）都已被抹掉',
    (() => { const tx = String(rowOf(included, 'B')?.text ?? ''); return !tx.includes('a@b.com') && !tx.includes('13800138000') })(),
    { cat: 'impl_mismatch', detail: JSON.stringify(rowOf(included, 'B')?.text) })

  // —— 验收 5 / 6：脱敏后重检不过 → 降级 deny，且逐条剔除、不阻断同批 ——
  {
    // 造一个"脱敏后仍有残留"的条目：邮箱被抹掉（说明脱敏确实执行过），但 12 位数字活下来
    const BAD = { id: 'E', sensitivity: 'personal', gist: '联系 a@b.com 编号 123456789012' }
    const one = callG2(BAD)
    t('验收5 脱敏后重检不过 → 最终策略降级为 deny（不得假定"打过糊就能发"）',
      String(one.start) === 'redact' && String(one.policy) === 'deny', { cat: 'impl_mismatch', detail: JSON.stringify(one) })
    t('验收5 降级前确实执行过脱敏（redactRounds ≥ 1，不是直接判 deny 蒙对）',
      Number(one.redactRounds) >= 1, { cat: 'impl_mismatch', detail: JSON.stringify(one) })
    const mixed = callAgg([IT.A, BAD])
    t('验收6 重检不过的条目被剔进 excluded（deny 分支），不占外发名额',
      String(rowOf(mixed.excluded, 'E')?.policy) === 'deny', { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(mixed.excluded)) })
    t('验收6 它被剔除不阻断同批的 A（逐条剔除原则）',
      sameList(idsOf(mixed.included), ['A']), { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(mixed.included)) })
  }

  // —— 验收 7：一次审批必须绑定最终集合与目标（完整性双向）——
  const WANT = { memoryIds: ['A', 'B'], payloadHash: 'ph_1', provider: 'deepseek', model: 'deepseek-chat', purpose: '回答用户问题', actionHash: 'act_1', nowMs: Date.parse('2026-01-01T00:00:00Z') }
  const APPROVAL = {
    approval_id: 'ap_1', memory_ids: ['A', 'B'], payload_hash: 'ph_1', provider: 'deepseek',
    model: 'deepseek-chat', purpose: '回答用户问题', action_hash: 'act_1',
    expires_at: '2027-01-01T00:00:00Z', used_at: null,
  }
  const good = callBind(APPROVAL, WANT)
  t('验收7 九个绑定字段齐全且全部匹配 → ok === true（否则后面八条"失效"就没有反衬）',
    good.ok === true, { cat: 'impl_mismatch', detail: JSON.stringify(good) })
  t('验收7 文档 §10.1.1 的 8 个绑定项都在 APPROVAL_BINDING_FIELDS 里（双向：多出的只能是 used_at/单次使用）',
    Array.isArray(ABF) && ['memory_ids', 'payload_hash', 'provider', 'model', 'purpose', 'action_hash', 'expires_at', 'approval_id'].every((k) => ABF.includes(k))
    && ABF.filter((k) => !['memory_ids', 'payload_hash', 'provider', 'model', 'purpose', 'action_hash', 'expires_at', 'approval_id', 'used_at'].includes(k)).length === 0,
    { cat: 'impl_mismatch', detail: JSON.stringify(ABF) })
  {
    const miss = []
    for (const k of (ABF ?? [])) {
      const a = { ...APPROVAL }; delete a[k]
      const r = callBind(a, WANT)
      if (r.ok !== false) miss.push(k)
      else if (Array.isArray(r.missing) && !r.missing.includes(k)) miss.push(`${k}(missing 未列出)`)
    }
    t('验收7 缺任一绑定字段 → 必须失效，且 missing 逐条点名（聚合 every + 违规清单）',
      miss.length === 0, { cat: 'impl_mismatch', detail: miss.join(',') })
  }

  // —— 验收 8：任一要素变化 → 失效（每条独立断言，成对给"不变则 ok"）——
  {
    const MUTS = [
      ['memory_ids', (a) => ({ ...a, memory_ids: ['A'] }), '最终集合变小'],
      ['payload_hash', (a) => ({ ...a, payload_hash: 'ph_other' }), '载荷内容变'],
      ['provider', (a) => ({ ...a, provider: 'other' }), '目标服务商变'],
      ['model', (a) => ({ ...a, model: 'other-model' }), '目标模型变'],
      ['purpose', (a) => ({ ...a, purpose: 'other_purpose' }), '用途变'],
      ['action_hash', (a) => ({ ...a, action_hash: 'act_2' }), '动作哈希变'],
      ['expires_at', (a) => ({ ...a, expires_at: '2025-01-01T00:00:00Z' }), '已过期'],
      ['used_at', (a) => ({ ...a, used_at: '2026-02-01T00:00:00Z' }), '已使用（单次使用）'],
    ]
    const reasons = []
    for (const [field, mk, why] of MUTS) {
      const r = callBind(mk(APPROVAL), WANT)
      reasons.push(String(r.reason ?? ''))
      t(`验收8 改 ${field}（${why}）→ 审批失效`, r.ok === false, { cat: 'impl_mismatch', detail: JSON.stringify(r) })
    }
    t('验收8 八种失效的原因码互不相同（不得一律返回同一个"无效"）',
      new Set(reasons).size === MUTS.length, { cat: 'impl_mismatch', detail: JSON.stringify(reasons) })
    t('验收8 反向对照：一个字段都不动 → 仍然有效（上面八条不是靠"永远 false"通过的）',
      callBind(APPROVAL, WANT).ok === true, { cat: 'impl_mismatch' })
  }

  // —— 验收 9：必要证据被剔除/隔离时必须明确降级（调用方看得见）——
  t('验收9 有隔离项时 pendingApproval === true', out.pendingApproval === true, { cat: 'impl_mismatch', detail: String(out.pendingApproval) })
  t('验收9 isolated 与 excluded 都是可读数组且逐条带 id + policy（不得静默吞掉）',
    isolated.length > 0 && excluded.length > 0
    && [...isolated, ...excluded].every((r) => r.id != null && typeof r.policy === 'string'),
    { cat: 'impl_mismatch', detail: JSON.stringify([...isolated, ...excluded].map((r) => [r.id, r.policy])) })
  {
    const onlyDeny = callAgg([IT.A, IT.D])
    t('验收9 只有 deny 没有 confirm 时：excluded 仍非空（调用方看得见被剔除项），且 pendingApproval === false（双向）',
      rowsOf(onlyDeny.excluded).length === 1 && onlyDeny.pendingApproval === false, { cat: 'impl_mismatch', detail: JSON.stringify(onlyDeny.pendingApproval) })
  }

  // —— 验收 10：多记忆聚合不得扩大单条授权范围 ——
  {
    const narrow = callBind({ ...APPROVAL, memory_ids: ['A'] }, { ...WANT, memoryIds: ['A', 'B'] })
    t('验收10 只绑定 A 的审批，实际集合含 A+B → 失效（不得扩大授权）',
      narrow.ok === false, { cat: 'impl_mismatch', detail: JSON.stringify(narrow) })
    const exact = callBind({ ...APPROVAL, memory_ids: ['A', 'B'] }, { ...WANT, memoryIds: ['A', 'B'] })
    t('验收10 反向对照：审批集合恰好等于最终集合 → 有效（上一条不是靠"永远 false"）',
      exact.ok === true, { cat: 'impl_mismatch', detail: JSON.stringify(exact) })
    // 聚合层复现：审批只绑 A，但最终外发集合是 {A,B}
    const viaAgg = callAgg([IT.A, IT.B], { approval: { ...APPROVAL, memory_ids: ['A'] }, context: { provider: WANT.provider, model: WANT.model, purpose: WANT.purpose, actionHash: WANT.actionHash, payloadHash: WANT.payloadHash }, nowMs: WANT.nowMs })
    t('验收10 聚合层：审批集合 ⊊ 最终集合 → approvalValid.ok === false',
      viaAgg.approvalValid?.ok === false, { cat: 'impl_mismatch', detail: JSON.stringify(viaAgg.approvalValid) })
  }

  // —— 张力：逐条判 vs 整体判必须给**同一**结果；宽松聚合必须给**不同**结果 ——
  {
    const per = BATCH.map((x) => callG2(x))
    const perAllow = sorted(per.filter((r) => r.policy === 'allow').map((r) => r.id))
    const perConfirm = sorted(per.filter((r) => r.policy === 'confirm').map((r) => r.id))
    const perDeny = sorted(per.filter((r) => r.policy === 'deny').map((r) => r.id))
    t('逐条判 == 聚合判：三个分桶逐个 id 相等（聚合只是逐条的搬运，不许自己再判一次）',
      sameList(idsOf(included), perAllow) && sameList(idsOf(isolated), perConfirm) && sameList(idsOf(excluded), perDeny),
      { cat: 'impl_mismatch', detail: `聚合 ${JSON.stringify([idsOf(included), idsOf(isolated), idsOf(excluded)])} vs 逐条 ${JSON.stringify([perAllow, perConfirm, perDeny])}` })
    t('宽松聚合必红：若"有一条 allow 就整体放行"，included 会是 4 条；实测必须严格更少',
      idsOf(included).length < BATCH.length && idsOf(included).length === perAllow.length,
      { cat: 'impl_mismatch', detail: `${idsOf(included).length} / ${BATCH.length}` })
    t('单条策略表逐条可复现（statuses[i].final == g2ForItem(items[i]).policy，含脱敏轮数）',
      BATCH.every((x, i) => {
        const p = callG2(x)
        const s = statuses[i] ?? {}
        return String(s.id) === x.id && String(s.final) === String(p.policy) && Number(s.redactRounds) === Number(p.redactRounds)
      }), { cat: 'impl_mismatch', detail: JSON.stringify(statuses) })
  }

  // —— 三方锚：§10.1 派生表 × POLICY_BY_SENSITIVITY × derive() ——
  {
    const pairs = Object.entries(docDerive)
    const bad = pairs.filter(([s, p]) => String(PSA?.[s]) !== p).map(([s, p]) => `${s}:${PSA?.[s]}≠${p}`)
    t('POLICY_BY_SENSITIVITY 与 §10.1 派生表逐条一致（doc:1345）', bad.length === 0, { cat: 'impl_mismatch', detail: bad.join(',') || JSON.stringify(PSA) })
    const dv = pickFn(['deriveCloudPolicy', 'derive'])
    t('POLICY_BY_SENSITIVITY 与 derive() 同源一致（两处声明不得各说一套）',
      !!dv && pairs.every(([s, p]) => String(dv.fn(s)) === String(PSA?.[s]) && String(dv.fn(s)) === p),
      { cat: 'impl_mismatch', detail: JSON.stringify(PSA) })
  }
}

// ══════════════════════════════ 3.5b §12.6 #19（D-3）══════════════════════════════
head('§12.6 第 19 项（D-3）：G2 逐条聚合的可执行断言（文档侧 + 四档 + 绑定 + 单次使用 + 重检 + 降级）')
{
  // 人类裁决 D-3：§12.6 第 19 项缺可执行断言，"不能只用一条恒真断言证明 G2 逐条聚合成立"。
  // 本节的每条都挂了具体反例靶（改坏必红），不是"看起来对"。
  const SEC10 = section(DOC, '#### 10.1.1', '### 10.2')
  const S126 = section(DOC, '### 12.6 文档一致性自动检查', '### 12.7')
  const item19 = (S126.split('\n').find((l) => /^\|\s*19\s*\|/.test(l.trim())) ?? '').trim()

  // ── D-3.1 文档侧存在性（防文档被改掉）──
  t('D-3.1 §10.1.1 章节存在且非空', SEC10.length > 200 && SEC10.includes('G2'), { cat: 'impl_mismatch', detail: `${SEC10.length} 字符` })
  t('D-3.1 §10.1.1 写明"逐条独立执行"', SEC10.includes('逐条独立执行'), { cat: 'impl_mismatch' })
  t('D-3.1 §10.1.1 写明禁句"不得把多条记忆的策略合并成一个宽松策略"',
    /不得[^。]{0,30}合并成[^。]{0,10}宽松策略/.test(SEC10), { cat: 'impl_mismatch' })
  t('D-3.1 §10.1.1 四档处理齐全（allow / redact / confirm / deny 各有一行处理规则 + 隔离区）',
    ['`allow`', '`redact`', '`confirm`', '`deny`'].every((k) => SEC10.includes(k)) && SEC10.includes('隔离区'), { cat: 'impl_mismatch' })
  t('D-3.1 §10.1.1 三条硬边界都在（外发内容为准审批 / 不得以低敏 allow 覆盖 / 不得扩大单条授权）',
    /最终实际外发内容为准/.test(SEC10) && /不得以低敏数据的\s*`allow`\s*覆盖/.test(SEC10) && /不得扩大单条记忆的授权范围/.test(SEC10),
    { cat: 'impl_mismatch' })
  t('D-3.1 §10.1.1 列出请求级审批的 7 个绑定项（memory_ids…action_hash…approval_id）',
    ['`memory_ids`', '`payload_hash`', '`provider`', '`model`', '`purpose`', '`action_hash`', '`expires_at`', '`approval_id`'].every((k) => SEC10.includes(k)),
    { cat: 'impl_mismatch' })
  t('D-3.1 §12.6 第 19 项确实规定了"不得出现合并为宽松策略"（负向）且 §10.1.1 正文没出现该确切表述',
    item19.includes('逐条独立执行') && item19.includes('合并为宽松策略') && !SEC10.includes('合并为宽松策略'),
    { cat: 'impl_mismatch', detail: `§10.1.1 含该确切表述=${SEC10.includes('合并为宽松策略')} ｜ ${item19.slice(0, 60)}` })

  // ── 可观测入口（缺失时返回空壳，保证条数稳定）──
  const agg = pickFn(['aggregateEgress', 'aggregateG2', 'egressAggregate'])
  const bind = pickFn(['checkApprovalBinding', 'approvalBindingOk', 'checkBinding'])
  const consume = pickFn(['consumeApproval', 'useApproval', 'redeemApproval'])
  const callAgg = (items, opts) => { try { return agg ? (agg.fn(items, opts) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
  const callBind = (a, w) => { try { return bind ? (bind.fn(a, w) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
  const rowsOf = (x) => Array.from(Array.isArray(x) ? x : [])
  const idsOf = (x) => sorted(rowsOf(x).map((r) => r.id))
  const bucketOf = (o, id) => (idsOf(o.included).includes(id) ? 'included'
    : idsOf(o.isolated).includes(id) ? 'isolated' : idsOf(o.excluded).includes(id) ? 'excluded' : null)

  // ── D-3.2 四档**分别**验证，且不得互相顶替 ──
  {
    const TIER = {
      allow: { id: 'x_allow', sensitivity: 'normal', gist: '普通记录：今天吃了面' },
      redact: { id: 'x_redact', sensitivity: 'personal', gist: '偏好：喜欢雨天散步' },
      confirm: { id: 'x_confirm', sensitivity: 'sensitive', gist: '体检摘要：需本人确认' },
      deny: { id: 'x_deny', sensitivity: 'restricted', gist: '机密：案发地点是青叶町三丁目仓库' },
    }
    const EXPECT = { allow: 'included', redact: 'included', confirm: 'isolated', deny: 'excluded' }
    for (const k of Object.keys(TIER)) {
      const o = callAgg([TIER[k]])
      t(`D-3.2 单档 ${k} 单独外发 → ${EXPECT[k]}（四档各一条，互不顶替）`,
        bucketOf(o, `x_${k}`) === EXPECT[k], { cat: 'impl_mismatch', detail: `实际 ${bucketOf(o, `x_${k}`)}` })
    }
    // 两两同批：12 组，每组的两个归属都必须与"单独外发"时一致
    const bad = []
    for (const a of Object.keys(TIER)) {
      for (const b of Object.keys(TIER)) {
        if (a === b) continue
        const o = callAgg([TIER[a], TIER[b]])
        if (bucketOf(o, `x_${a}`) !== EXPECT[a]) bad.push(`${a}+${b}→${a} 变了(${bucketOf(o, `x_${a}`)})`)
        if (bucketOf(o, `x_${b}`) !== EXPECT[b]) bad.push(`${a}+${b}→${b} 变了(${bucketOf(o, `x_${b}`)})`)
      }
    }
    t('D-3.2 任意两档同批，双方归属都不变（12 组全矩阵；任一条被另一条顶替即红）',
      bad.length === 0, { cat: 'impl_mismatch', detail: bad.slice(0, 6).join(' ｜ ') })
  }

  // ── D-3.3 请求级审批必须绑定**最终数据集合**与目标 ──
  {
    const IT = {
      A: { id: 'A', sensitivity: 'normal', gist: '普通偏好：喜欢雨天散步' },
      B: { id: 'B', sensitivity: 'personal', gist: '联系方式 a@b.com 手机 13800138000' },
      C: { id: 'C', sensitivity: 'sensitive', gist: '体检报告摘要：需要本人确认后才可外发' },
      D: { id: 'D', sensitivity: 'restricted', gist: '机密档案甲案发地点是青叶町三丁目仓库' },
    }
    const CTX = { provider: 'deepseek', model: 'deepseek-chat', purpose: '回答用户问题', actionHash: 'act_1', payloadHash: 'ph_1' }
    const NOWMS = Date.parse('2026-01-01T00:00:00Z')
    const base = {
      approval_id: 'ap_1', memory_ids: ['A', 'B', 'C'], payload_hash: 'ph_1', provider: 'deepseek',
      model: 'deepseek-chat', purpose: '回答用户问题', action_hash: 'act_1',
      expires_at: '2027-01-01T00:00:00Z', used_at: null,
    }
    // 最终集合 = allow ∪ confirm = {A,B,C}（D 已被剔除，不在集合内）
    t('D-3.3 绑定最终集合 {A,B,C} → 审批有效', (() => {
      const r = callBind(base, { memoryIds: ['A', 'B', 'C'], payloadHash: 'ph_1', provider: 'deepseek', model: 'deepseek-chat', purpose: '回答用户问题', actionHash: 'act_1', nowMs: NOWMS })
      return r.ok === true
    })(), { cat: 'impl_mismatch', detail: JSON.stringify(callBind(base, { memoryIds: ['A', 'B', 'C'], nowMs: NOWMS })) })
    t('D-3.3 把已剔除的 D 也绑进审批 → 失效（"最终数据集合"不含 deny 项，不得绑模糊范围）', (() => {
      const r = callBind({ ...base, memory_ids: ['A', 'B', 'C', 'D'] }, { memoryIds: ['A', 'B', 'C'], nowMs: NOWMS })
      return r.ok === false
    })(), { cat: 'impl_mismatch' })
    // 审批覆盖 confirm → 释放进 included（隔离→放行的唯一出口）
    {
      const o = callAgg([IT.A, IT.B, IT.C, IT.D], { approval: base, context: CTX, nowMs: NOWMS })
      const c = rowsOf(o.included).find((r) => String(r.id) === 'C')
      t('D-3.3 审批通过并覆盖 C → C 从隔离区释放进 included，且标记 releasedByApproval',
        idsOf(o.included).includes('C') && c?.releasedByApproval === true && idsOf(o.isolated).length === 0,
        { cat: 'impl_mismatch', detail: JSON.stringify([idsOf(o.included), idsOf(o.isolated), c?.releasedByApproval]) })
      t('D-3.3 审批再宽也放不出来 deny 项：D 仍在 excluded（授权不得被聚合扩大）',
        idsOf(o.excluded).includes('D'), { cat: 'impl_mismatch', detail: JSON.stringify(idsOf(o.excluded)) })
      t('D-3.3 审批通过时 pendingApproval 必须为 false（双向：没有待审批就别继续喊）',
        o.pendingApproval === false, { cat: 'impl_mismatch', detail: String(o.pendingApproval) })
    }
    // 七个绑定项逐项失效（每项独立，且原因互不相同）—— 与 3.5 的验收8 互补：这里锁"报错原因不串味"
    {
      const MUTS = [
        ['memory_ids', { memory_ids: ['A'] }], ['payload_hash', { payload_hash: 'x' }],
        ['provider', { provider: 'x' }], ['model', { model: 'x' }], ['purpose', { purpose: 'x' }],
        ['action_hash', { action_hash: 'x' }], ['expires_at', { expires_at: '2020-01-01T00:00:00Z' }],
      ]
      const bad = []
      for (const [field, patch] of MUTS) {
        const r = callBind({ ...base, ...patch }, { memoryIds: ['A', 'B', 'C'], payloadHash: 'ph_1', provider: 'deepseek', model: 'deepseek-chat', purpose: '回答用户问题', actionHash: 'act_1', nowMs: NOWMS })
        if (r.ok !== false) bad.push(field)
      }
      t('D-3.3 七个绑定项任一变化 → 审批失效（逐项，7/7）', bad.length === 0, { cat: 'impl_mismatch', detail: bad.join(',') })
    }
  }

  // ── D-3.4 单次使用：同一张票消费两次，第二次必须被拒 ──
  {
    t('D-3.4 consumeApproval 可执行（原子消费审批票）', !!consume, { cat: 'impl_missing', detail: '候选名：consumeApproval/useApproval/redeemApproval' })
    let db = null
    try { db = new DatabaseSync(':memory:'); db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')) }
    catch (e) { db = null; t('D-3.4 审批表夹具可建库', false, { cat: 'impl_mismatch', detail: e.message }) }
    if (db) {
      const NOW = Date.parse('2026-01-01T00:00:00Z')
      const seed = (id, status, over = {}) => db.prepare(`INSERT INTO approval_requests
        (id, status, memory_ids, payload_hash, provider, model, purpose, action_hash, expires_at, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, status, JSON.stringify(over.ids ?? ['A', 'B']), over.ph ?? 'ph_1',
        over.provider ?? 'deepseek', over.model ?? 'deepseek-chat', over.purpose ?? '回答用户问题',
        over.act ?? 'act_1', over.exp ?? '2027-01-01T00:00:00Z', '2026-01-01T00:00:00Z')
      const run = (id, over = {}) => { try { return consume ? (consume.fn(db, id, { nowMs: NOW, at: '2026-01-02T00:00:00Z', ...over }) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
      seed('t1', 'approved')
      const first = run('t1')
      t('D-3.4 第一次消费成功', first.ok === true, { cat: 'impl_mismatch', detail: JSON.stringify(first) })
      const after = (() => { try { return db.prepare('SELECT status, decided_at FROM approval_requests WHERE id = ?').get('t1') } catch { return null } })()
      t('D-3.4 消费后必须留痕：status="used" 且 decided_at 非空（否则"单次"无凭据）',
        String(after?.status) === 'used' && String(after?.decided_at ?? '').length > 0, { cat: 'impl_mismatch', detail: JSON.stringify(after) })
      const second = run('t1')
      t('D-3.4 第二次消费必须被拒（already_used，不得重复外发）',
        second.ok === false && String(second.reason) === 'already_used', { cat: 'impl_mismatch', detail: JSON.stringify(second) })
      seed('t2', 'used')
      t('D-3.4 已用过的票再消费 → already_used（反向对照，不依赖上一次调用的副作用）',
        String(run('t2').reason) === 'already_used', { cat: 'impl_mismatch', detail: JSON.stringify(run('t2')) })
      seed('t3', 'pending')
      t('D-3.4 未批准的票不得被消费（not_approved）', String(run('t3').reason) === 'not_approved', { cat: 'impl_mismatch', detail: JSON.stringify(run('t3')) })
      t('D-3.4 不存在的票 → approval_not_found（不得静默放行）', String(run('nope').reason) === 'approval_not_found', { cat: 'impl_mismatch' })
      seed('t4', 'approved', { exp: '2025-01-01T00:00:00Z' })
      t('D-3.4 过期票 → expired', String(run('t4').reason) === 'expired', { cat: 'impl_mismatch', detail: JSON.stringify(run('t4')) })
      seed('t5', 'approved')
      t('D-3.4 检查过期却拿不到时钟 → fail-closed 拒绝（clock_unknown，§10.1 规则⑤）',
        (() => { const r = run('t5', { nowMs: undefined }); return r.ok === false })(), { cat: 'impl_mismatch', detail: JSON.stringify(run('t5', { nowMs: undefined })) })
      seed('t6', 'approved')
      t('D-3.4 消费时数据集合与票不符 → 拒绝（memory_ids_changed），且票**未被**标记 used',
        (() => { const r = run('t6', { memoryIds: ['A'] }); const s = db.prepare('SELECT status FROM approval_requests WHERE id = ?').get('t6'); return r.ok === false && String(s?.status) === 'approved' })(),
        { cat: 'impl_mismatch', detail: JSON.stringify(run('t6', { memoryIds: ['A'] })) })
      db.close()
    } else {
      for (const n of ['D-3.4 第一次消费成功', 'D-3.4 消费后必须留痕：status="used" 且 decided_at 非空（否则"单次"无凭据）',
        'D-3.4 第二次消费必须被拒（already_used，不得重复外发）', 'D-3.4 已用过的票再消费 → already_used（反向对照，不依赖上一次调用的副作用）',
        'D-3.4 未批准的票不得被消费（not_approved）', 'D-3.4 不存在的票 → approval_not_found（不得静默放行）',
        'D-3.4 过期票 → expired', 'D-3.4 检查过期却拿不到时钟 → fail-closed 拒绝（clock_unknown，§10.1 规则⑤）',
        'D-3.4 消费时数据集合与票不符 → 拒绝（memory_ids_changed），且票**未被**标记 used']) t(n, false, { cat: 'impl_missing' })
    }
  }

  // ── D-3.5 脱敏后必须**重新执行策略检查**（逐条做，不一刀切）──
  {
    const g2 = pickFn(['g2ForItem', 'g2Item', 'gate2ForItem'])
    const callG2 = (x) => { try { return g2 ? (g2.fn(x) ?? {}) : {} } catch (e) { return { __err: String(e.message) } } }
    const clean = callG2({ id: 'p1', sensitivity: 'personal', gist: '偏好：喜欢雨天散步' })
    const dirty = callG2({ id: 'p2', sensitivity: 'personal', gist: '联系 a@b.com 编号 123456789012' })
    t('D-3.5 同灵敏度两条：干净的 → allow、有残留的 → deny（重检是**逐条**做的，不是按档位一刀切）',
      String(clean.policy) === 'allow' && String(dirty.policy) === 'deny',
      { cat: 'impl_mismatch', detail: `${clean.policy} / ${dirty.policy}` })
    t('D-3.5 重检确实发生在脱敏**之后**：残留条的 redactRounds ≥ 1 且最终不是 redact（不是直接拒、也不是直接放）',
      Number(dirty.redactRounds) >= 1 && String(dirty.policy) !== 'redact',
      { cat: 'impl_mismatch', detail: JSON.stringify(dirty) })
    const mixed = callAgg([
      { id: 'p1', sensitivity: 'personal', gist: '偏好：喜欢雨天散步' },
      { id: 'p2', sensitivity: 'personal', gist: '联系 a@b.com 编号 123456789012' },
      { id: 'n1', sensitivity: 'normal', gist: '普通记录：今天吃了面' },
    ])
    t('D-3.5 同批里逐条独立：p1 外发、p2 剔除、n1 外发（一条重检失败不牵连同档另一条）',
      sameList(idsOf(mixed.included), ['n1', 'p1']) && sameList(idsOf(mixed.excluded), ['p2']),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(idsOf(mixed.included))} / ${JSON.stringify(idsOf(mixed.excluded))}` })
  }

  // ── D-3.6 必要证据被剔除/隔离 → 必须明确降级或明确失败（不得让模型以为已获得）──
  {
    const IT = {
      A: { id: 'A', sensitivity: 'normal', gist: '普通偏好：喜欢雨天散步' },
      C: { id: 'C', sensitivity: 'sensitive', gist: '体检报告摘要：需要本人确认后才可外发' },
      D: { id: 'D', sensitivity: 'restricted', gist: '机密档案甲案发地点是青叶町三丁目仓库' },
    }
    const SIGNAL = ['degraded', 'degradedReason', 'incomplete', 'blocked', 'missingRequired', 'droppedRequired', 'needsUserNotice', 'mustTellUser']
    const signalOf = (o) => SIGNAL.filter((k) => {
      const v = o?.[k]
      return v !== undefined && v !== null && v !== false && v !== '' && !(Array.isArray(v) && v.length === 0)
    })
    // 声明"必要证据"的多种可能形态（实现须至少支持一种）
    const asRequired = (items, requiredIds, extra = {}) => callAgg(
      items.map((x) => (requiredIds.includes(x.id) ? { ...x, required: true, necessary: true } : x)),
      { ...extra, requiredIds, required: items.filter((x) => requiredIds.includes(x.id)) })
    const reqDeny = asRequired([IT.A, IT.D], ['D'])
    const reqConfirm = asRequired([IT.A, IT.C], ['C'])
    const noDecl = callAgg([IT.A, IT.D])
    t('D-3.6 必要证据被 deny 剔除 → 必须给出显式降级/失败信号（不得让模型以为已获得）',
      signalOf(reqDeny).length > 0 && signalOf(reqDeny).some((k) => {
        const v = reqDeny[k]
        return v === true || (typeof v === 'string' && v.length > 0) || (Array.isArray(v) && v.length > 0)
      }), { cat: 'impl_mismatch', detail: `信号=${JSON.stringify(signalOf(reqDeny))} ｜ 返回键=${JSON.stringify(Object.keys(reqDeny))}` })
    t('D-3.6 必要证据被 confirm 隔离 → 同样必须显式降级（pendingApproval 之外还要能指名缺了哪条）',
      signalOf(reqConfirm).length > 0 || JSON.stringify(reqConfirm).includes('C'),
      { cat: 'impl_mismatch', detail: `信号=${JSON.stringify(signalOf(reqConfirm))} ｜ pending=${JSON.stringify(reqConfirm.pendingApproval)}` })
    t('D-3.6 反向对照：没有声明"必要证据"时不得凭空降级（否则信号恒真 = 假绿）',
      signalOf(noDecl).length === 0,
      { cat: 'impl_mismatch', detail: `未声明时信号=${JSON.stringify(signalOf(noDecl))}` })
    t('D-3.6 被剔除/隔离的 id 必须能被调用方逐条读到（不得只给一句"失败了"）',
      idsOf(reqDeny.excluded).includes('D') && idsOf(reqConfirm.isolated).includes('C'),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(idsOf(reqDeny.excluded))} / ${JSON.stringify(idsOf(reqConfirm.isolated))}` })
  }
}

// ══════════════════════════════ 3.6 §10.4 备份保留期（A-10）══════════════════════════════
head('§10.4 备份保留期：默认 30 天 + env 可配置 + 到期与回执联动（A-10）')
{
  // 文档 doc:1445 只写「保留期 由 `deletion.backupRetentionDays` 决定（默认值 `[未决]`）」，
  // **30 天是人类裁决值，不是文档值** —— 所以这里锁的是"实现必须显式声明并真的用上它"，
  // 而不是"文档说 30"。真正的防线是下面的**可配置性**与**边界**（改默认值/删 env 分支/改开闭都红）。
  const BR = sym('BACKUP_RETENTION')
  const daysFn = pickFn(['backupRetentionDays', 'backupDays', 'retentionDays'])
  const withinFn = pickFn(['withinBackupRetention', 'inBackupRetention', 'backupRetentionActive'])
  t('A-10 导出面齐全（BACKUP_RETENTION / backupRetentionDays / withinBackupRetention）',
    !!BR && typeof daysFn?.fn === 'function' && typeof withinFn?.fn === 'function',
    { cat: 'impl_missing', detail: JSON.stringify({ BR: !!BR, days: !!daysFn, within: !!withinFn }) })
  const days = (env) => { try { return daysFn ? daysFn.fn(env) : NaN } catch (e) { return NaN } }
  const within = (a, b, env) => { try { return withinFn ? withinFn.fn(a, b, env) : null } catch (e) { return null } }

  const DAY = 86400000
  const T0 = Date.parse('2026-01-01T00:00:00Z') // 全部时间由参数传入，不读墙钟
  const EMPTY = {} // 显式空 env：不许读到进程环境（判据必须可复现）

  // ① 声明：默认 30 天 + 策略版本是正整数（版本号缺失 = 无法追溯"哪天改过策略"）
  t('A-10① BACKUP_RETENTION.defaultDays === 30 且 policyVersion 是正整数（人类裁决值，非文档推导）',
    Number(BR?.defaultDays) === 30 && Number.isInteger(BR?.policyVersion) && Number(BR.policyVersion) > 0,
    { cat: 'impl_mismatch', detail: JSON.stringify(BR) })

  // ② 无 env → 默认 30
  t('A-10② backupRetentionDays({}) === 30（没有任何覆盖时取声明值）',
    days(EMPTY) === 30, { cat: 'impl_mismatch', detail: String(days(EMPTY)) })

  // ③ env 可配置 —— 这条是"必须可配置"的唯一证据，删 env 分支必红
  t('A-10③ env MIND_BACKUP_RETENTION_DAYS=7 → 7（覆盖真的生效）',
    days({ MIND_BACKUP_RETENTION_DAYS: '7' }) === 7, { cat: 'impl_mismatch', detail: String(days({ MIND_BACKUP_RETENTION_DAYS: '7' })) })
  t('A-10③ 配置真的驱动判定：同一对时刻，保留期 7 天时已到期、30 天时未到期',
    within(T0, T0 + 10 * DAY, { MIND_BACKUP_RETENTION_DAYS: '7' }) === false
    && within(T0, T0 + 10 * DAY, EMPTY) === true,
    { cat: 'impl_mismatch', detail: `7天=${JSON.stringify(within(T0, T0 + 10 * DAY, { MIND_BACKUP_RETENTION_DAYS: '7' }))} 30天=${JSON.stringify(within(T0, T0 + 10 * DAY, EMPTY))}` })
  t('A-10③ 非法/缺失覆盖不得把保留期变成 0 或 NaN（回落声明值；空串是"没配"不是"零天"）',
    ['abc', '-1', '', null].every((v) => days({ MIND_BACKUP_RETENTION_DAYS: v }) === 30),
    { cat: 'impl_mismatch', detail: JSON.stringify(['abc', '-1', '', null].map((v) => [String(v), days({ MIND_BACKUP_RETENTION_DAYS: v })])) })

  // ④ 边界：29 天在期内、31 天已过期（这条给的是"方向对"），
  //    **恰好 30 天**才是开闭的分水岭 —— 实现是 elapsed < days，故 30 天整算已到期。
  //    文档没规定开闭（doc:1445 只给"保留期"），所以这是**基线锁**：改 < 为 <= 必红。
  t('A-10④ 29 天 → 仍在保留期（true）', within(T0, T0 + 29 * DAY, EMPTY) === true, { cat: 'impl_mismatch', detail: String(within(T0, T0 + 29 * DAY, EMPTY)) })
  t('A-10④ 31 天 → 已过保留期（false）', within(T0, T0 + 31 * DAY, EMPTY) === false, { cat: 'impl_mismatch', detail: String(within(T0, T0 + 31 * DAY, EMPTY)) })
  t('A-10④ 边界锁：恰好 30 天整 → 已到期（false；elapsed < days，不是 ≤）',
    within(T0, T0 + 30 * DAY, EMPTY) === false, { cat: 'impl_mismatch', detail: String(within(T0, T0 + 30 * DAY, EMPTY)) })
  t('A-10④ 边界锁：30 天差 1 毫秒 → 仍在期内（true，反向对照，防"整体提前一天到期"）',
    within(T0, T0 + 30 * DAY - 1, EMPTY) === true, { cat: 'impl_mismatch', detail: String(within(T0, T0 + 30 * DAY - 1, EMPTY)) })
  t('A-10④ withinBackupRetention 返回严格布尔（不是 truthy 的数字/字符串）',
    within(T0, T0 + 1 * DAY, EMPTY) === true && within(T0, T0 + 99 * DAY, EMPTY) === false, { cat: 'impl_mismatch' })

  // ⑤ 与 receiptOf 的联动：未到期 → pending_backup_expiry；到期后传 false → completed
  {
    const ro = pickFn(['receiptOf', 'deletionReceipt', 'receiptStateOf'])
    const STEPS = sym('DELETION_STEPS') ?? []
    const ALL_DONE = Object.fromEntries(Array.from(STEPS).map((k) => [k, 'done']))
    const rc = (p) => { try { return String(ro ? ro.fn(p) : '') } catch (e) { return `__err:${e.message}` } }
    t('A-10⑤ 备份未到期 → 回执 pending_backup_expiry（不得报 completed）',
      rc({ steps: ALL_DONE, backupRetentionActive: true }) === 'pending_backup_expiry',
      { cat: 'impl_mismatch', detail: rc({ steps: ALL_DONE, backupRetentionActive: true }) })
    t('A-10⑤ 到期后（flag=false）→ 回执 completed（反向对照，防"永远 pending"）',
      rc({ steps: ALL_DONE, backupRetentionActive: false }) === 'completed',
      { cat: 'impl_mismatch', detail: rc({ steps: ALL_DONE, backupRetentionActive: false }) })
    // 端到端：三件套串起来——同一个 7 天策略，第 6 天 pending、第 8 天 completed
    const env7 = { MIND_BACKUP_RETENTION_DAYS: '7' }
    t('A-10⑤ 端到端：7 天策略下第 6 天回执 pending_backup_expiry、第 8 天回执 completed（配置真的穿透到回执）',
      rc({ steps: ALL_DONE, backupRetentionActive: within(T0, T0 + 6 * DAY, env7) }) === 'pending_backup_expiry'
      && rc({ steps: ALL_DONE, backupRetentionActive: within(T0, T0 + 8 * DAY, env7) }) === 'completed',
      { cat: 'impl_mismatch', detail: JSON.stringify([within(T0, T0 + 6 * DAY, env7), within(T0, T0 + 8 * DAY, env7)]) })
  }

  // ⑥ 反向：它**不得**偷偷混进 §11 参数体系（§11 恰 16 键，判据双向锁死）
  {
    const gp = sym('getParam')
    let leaked = false
    try { const v = gp?.('deletion.backupRetentionDays'); leaked = v !== undefined } catch { leaked = false }
    t('A-10⑥ 保留期不是 §11 参数键：getParam(\'deletion.backupRetentionDays\') 必须未登记（走策略常量 + env）',
      leaked === false, { cat: 'impl_mismatch', detail: '若混进参数体系，§11 的 16 键双向断言会连带红' })
  }
}

// ══════════════════════════════ 4. §12 交叉锚（文档 × 参数 × 行为）══════════════════════════════
head('§12 交叉锚：文档表格值 × PARAM_DEFAULTS × 行为（改任一处必红）')
{
  const PARAM_DEFAULTS = sym('PARAM_DEFAULTS')
  t('PARAM_DEFAULTS 存在且 16 键', !!PARAM_DEFAULTS && Object.keys(PARAM_DEFAULTS).length === 16, { cat: 'impl_mismatch', detail: String(Object.keys(PARAM_DEFAULTS ?? {}).length) })
  const docP = (key) => kvPairs(P11.get(key)?.body ?? '')
  const retrievalDoc = docP('memory.retrieval')
  const decayDoc = docP('memory.decay')
  const lifecycleDoc = docP('memory.lifecycle')
  const fuzzyDoc = docP('memory.fuzzy')
  const gateDoc = docP('memory.gate')

  t('§11 memory.retrieval 解析到 7 个键（topK/minRel/absFloor/finalMin/mmrλ/graphHops/rrfK）',
    ['topK', 'minRel', 'absFloor', 'finalMin', 'mmrλ', 'graphHops', 'rrfK'].every((k) => retrievalDoc[k] !== undefined), { detail: JSON.stringify(retrievalDoc) })
  t('§11 memory.decay 解析到 alpha/reviewDiscount/rFloor/normalThreshold/fuzzyThreshold',
    ['alpha', 'reviewDiscount', 'rFloor', 'normalThreshold', 'fuzzyThreshold'].every((k) => decayDoc[k] !== undefined), { detail: JSON.stringify(decayDoc) })

  const P = () => PARAM_DEFAULTS || {}
  const getP = (k) => (typeof getParam === 'function' ? getParam(k) : {})

  // —— 4.1 动态偏好 180：§12.6 #4 要求 §7.2 / §7.3 / §11 三处均为 180 ——
  {
    // 只看"生效正文"：§16 变更记录与 §12.6 的"曾经错过 160/180"属于历史，不算残留
    const liveDoc = DOC.slice(0, Math.max(0, DOC.indexOf('## 16. 变更记录')))
    const live = liveDoc.split('\n').filter((l) => l.includes('动态偏好') && !l.includes('160/180'))
    const nums = live.map((l) => {
      const k = l.indexOf('动态偏好')
      return (l.slice(k, k + 30).match(/\d{3}/g) ?? [])
    })
    t('§12.6 #4：生效正文里"动态偏好"没有残留 160（§7.2 / §7.3 / §11 都必须是 180）',
      nums.length > 0 && nums.every((ns) => !ns.includes('160')), { cat: 'impl_mismatch', detail: JSON.stringify(nums) })
    t('§12.6 #4：三处（§7.2 / §7.3 / §11）都写着 180', nums.filter((ns) => ns.includes('180')).length >= 3, { cat: 'impl_mismatch', detail: JSON.stringify(nums) })
    t('§12.6 #4：参数 dlcm.budget.prefs == 180（第三锚）', Number(P()['dlcm.budget']?.prefs) === 180, { cat: 'impl_mismatch', detail: String(P()['dlcm.budget']?.prefs) })
  }

  // —— 4.2 三方锚表：文档值 → 参数默认值 → 行为 ——
  const anchor = (label, docVal, paramVal, behaviorFn, mutateFn, expectAfter, afterFn) => {
    const a = t(`${label}：参数默认值 == 文档值（${docVal}）`, Number(paramVal) === Number(docVal), { cat: 'impl_mismatch', detail: `参数 ${paramVal} vs 文档 ${docVal}` })
    let b = false
    let detail = ''
    try { const got = behaviorFn(); b = Number(got) === Number(docVal); detail = `行为 ${got}` } catch (e) { detail = `行为抛出：${e.message}` }
    t(`${label}：行为 == 文档值（声明有行为锚，不是死常量）`, a && b, { cat: 'impl_mismatch', detail })
    if (typeof mutateFn === 'function' && typeof resetParams === 'function') {
      let c = false
      let d = ''
      try { mutateFn(); const got = afterFn(); c = Number(got) === Number(expectAfter); d = `改参数后行为 ${got}，期望 ${expectAfter}` }
      catch (e) { d = `改参数后抛出：${e.message}` }
      finally { try { resetParams() } catch { /* ignore */ } }
      t(`${label}：改参数 → 行为跟着变（参数是唯一真源，不得硬编码）`, c, { cat: 'impl_mismatch', detail: d })
    }
  }

  // topK=5：行为 = 组装注入条数（7 条合法候选 → 5）
  {
    const seven = [1, 2, 3, 4, 5, 6, 7].map((i) => mkCand(i, { occurred_at: `2026-01-${pad(8 - i)}T00:00:00Z` }))
    anchor('§11 memory.retrieval.topK',
      retrievalDoc.topK, P()['memory.retrieval']?.topK,
      () => (assembleCtx ? injectedIds(runAsm(seven)).length : NaN),
      () => setParam('memory.retrieval', { ...getP('memory.retrieval'), topK: 3 }),
      3,
      () => injectedIds(runAsm(seven)).length)
  }

  // absFloor=.05 / minRel=.30：行为 = admit（§12.7 第 2/3/4 条原样）
  {
    const admit = pickFn(['admit', 'admitted', 'passesAdmission'])
    t('准入纯函数 admit 存在（§5.6.2 ④）', !!admit, { cat: 'impl_missing' })
    if (admit) {
      const cases = [
        ['§12.7-2 rel_norm=0.04 → 不过', { hasValidHit: true, relNorm: 0.04, top1RelNorm: 0.9 }, false],
        ['§12.7-3 过相对门槛但低于绝对门槛(0.03) → 不过', { hasValidHit: true, relNorm: 0.03, top1RelNorm: 0.1 }, false],
        ['§12.7-4 ≥0.30·top1 且 ≥0.05 → 通过', { hasValidHit: true, relNorm: 0.35, top1RelNorm: 1 }, true],
        ['absFloor 边界：rel_norm == 0.05 且 top1 很低 → 通过（含等号）', { hasValidHit: true, relNorm: 0.05, top1RelNorm: 0.1 }, true],
        ['无有效命中一律不过（即使分数够）', { hasValidHit: false, relNorm: 0.9, top1RelNorm: 1 }, false],
      ]
      const wrong = cases.filter(([, input, want]) => admit.fn(input) !== want).map(([n]) => n)
      t('admit 对 §12.7 的 5 个边界逐条正确（聚合 every + 违规清单）', wrong.length === 0, { cat: 'impl_mismatch', detail: wrong.join(' ｜ ') })
      anchor('§11 memory.retrieval.absFloor',
        retrievalDoc.absFloor, P()['memory.retrieval']?.absFloor,
        () => (admit.fn({ hasValidHit: true, relNorm: 0.04, top1RelNorm: 0.1 }) === false ? retrievalDoc.absFloor : NaN),
        () => setParam('memory.retrieval', { ...getP('memory.retrieval'), absFloor: 0.01 }),
        retrievalDoc.absFloor,
        () => (admit.fn({ hasValidHit: true, relNorm: 0.04, top1RelNorm: 0.1 }) === true ? retrievalDoc.absFloor : NaN))
    }
    t('§11 memory.retrieval.absFloor：参数默认值 == 文档值', Number(P()['memory.retrieval']?.absFloor) === Number(retrievalDoc.absFloor), { cat: 'impl_mismatch', detail: `${P()['memory.retrieval']?.absFloor} vs ${retrievalDoc.absFloor}` })
    t('§11 memory.retrieval.minRel：参数默认值 == 文档值', Number(P()['memory.retrieval']?.minRel) === Number(retrievalDoc.minRel), { cat: 'impl_mismatch', detail: `${P()['memory.retrieval']?.minRel} vs ${retrievalDoc.minRel}` })
    t('§11 memory.retrieval.finalMin / mmrλ / graphHops / rrfK 参数默认值 == 文档值',
      Number(P()['memory.retrieval']?.finalMin) === Number(retrievalDoc.finalMin) &&
      Number(P()['memory.retrieval']?.mmrLambda) === Number(retrievalDoc['mmrλ']) &&
      Number(P()['memory.retrieval']?.graphHops) === Number(retrievalDoc.graphHops) &&
      Number(P()['memory.retrieval']?.rrfK) === Number(retrievalDoc.rrfK),
      { cat: 'impl_mismatch', detail: JSON.stringify(P()['memory.retrieval']) })
  }

  // rrfK=60：行为 = wMax（Σ w/(k+1)）
  {
    const wMax = pickFn(['wMax', 'wmaxWeight', 'maxWeight'])
    const fuse = pickFn(['fuse', 'rrfFuse', 'fuseChannels'])
    t('RRF 融合纯函数 wMax/fuse 存在（§5.6.2 ③）', !!wMax && !!fuse, { cat: 'impl_missing' })
    if (wMax && fuse) {
      const one = wMax.fn(['L'])
      anchor('§11 memory.retrieval.rrfK',
        retrievalDoc.rrfK, P()['memory.retrieval']?.rrfK,
        () => Math.round(1 / one - 1),
        () => setParam('memory.retrieval', { ...getP('memory.retrieval'), rrfK: 19 }),
        19,
        () => Math.round(1 / wMax.fn(['L']) - 1))
      const f = fuse.fn({ ranks: { L: 1 }, enabled: ['L'] })
      t('fuse：单通道 relNorm == 1（归一化自洽，且与 rrfK 无关）', Math.abs(Number(f.relNorm) - 1) < 1e-9, { cat: 'impl_mismatch', detail: JSON.stringify(f) })
      const fNo = fuse.fn({ ranks: {}, enabled: ['L', 'V'] })
      t('fuse：无通道命中时 relNorm == 0（不得 NaN/Infinity）', Number(fNo.relNorm) === 0, { cat: 'impl_mismatch', detail: JSON.stringify(fNo) })
    }
  }

  // half_life：§11 行 → 参数 → τ = H/ln2 + ∞ 不衰减分支
  {
    const hlDoc = {}
    for (const m of String(P11.get('memory.half_life')?.body ?? '').matchAll(/(identity|semantic|social|procedural|episodic|affective|prospective)\s+(∞|\d+)/g)) {
      hlDoc[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
    }
    t('§11 memory.half_life 解析到 7 类', Object.keys(hlDoc).length === 7, { detail: JSON.stringify(hlDoc) })
    const hlParam = P()['memory.half_life'] ?? {}
    const bad = Object.keys(hlDoc).filter((k) => Number(hlParam[k]) !== Number(hlDoc[k]))
    t('半衰期：参数默认值逐类等于 §11（双向，∞ 比 ∞）', bad.length === 0 && sameSet(Object.keys(hlParam), Object.keys(hlDoc)), { cat: 'impl_mismatch', detail: bad.map((k) => `${k}:${hlParam[k]}≠${hlDoc[k]}`).join(',') })
    const halfLifeToTau = pickFn(['halfLifeToTau', 'tauOf', 'halfLifeToTauDays'])
    const decayWarn = pickFn(['decayWithWarning', 'decayFactor', 'decay'])
    t('衰减纯函数存在（halfLifeToTau / decayWithWarning）', !!halfLifeToTau && !!decayWarn, { cat: 'impl_missing' })
    if (halfLifeToTau && decayWarn) {
      const tau = halfLifeToTau.fn('episodic')
      t('τ = H / ln2（episodic 31 → 44.72…）', Math.abs(Number(tau) - 31 / Math.LN2) < 1e-9, { cat: 'impl_mismatch', detail: String(tau) })
      t('∞ 类型 τ = Infinity（走不衰减分支）', halfLifeToTau.fn('identity') === Infinity && halfLifeToTau.fn('prospective') === Infinity, { cat: 'impl_mismatch' })
      let r = null
      try { r = decayWarn.fn({ type: 'identity', r0: 1, days: 36500 }) } catch (e) { r = e }
      const rr = typeof r === 'object' && r !== null && 'r' in r ? r.r : r
      t('∞ 半衰期 100 年后 R 仍为 1（不得进入指数运算）', Number(rr) === 1, { cat: 'impl_mismatch', detail: String(rr) })
      const finite = decayWarn.fn({ type: 'episodic', r0: 1, days: 31 })
      const rf = typeof finite === 'object' ? finite.r : finite
      t('有限半衰期 31 天后 R ≈ 0.5（公式自洽）', Math.abs(Number(rf) - 0.5) < 1e-6, { cat: 'impl_mismatch', detail: String(rf) })
      anchor('§11 memory.half_life.episodic',
        hlDoc.episodic, hlParam.episodic,
        () => Math.round(halfLifeToTau.fn('episodic') * Math.LN2),
        () => setParam('memory.half_life', { ...getP('memory.half_life'), episodic: 45 }),
        45,
        () => Math.round(halfLifeToTau.fn('episodic') * Math.LN2))
    }
  }

  // decay.alpha=.6：行为 = sStrength>0 时的 τ 放大
  {
    const decayWarn = pickFn(['decayWithWarning', 'decayFactor', 'decay'])
    t('§11 memory.decay 五个值：参数默认值逐条等于文档（聚合）', (() => {
      const p = P()['memory.decay'] ?? {}
      const pairs = [['alpha', 'alpha'], ['reviewDiscount', 'reviewDiscount'], ['rFloor', 'rFloor'], ['normalThreshold', 'normalThreshold'], ['fuzzyThreshold', 'fuzzyThreshold']]
      return pairs.every(([pk, dk]) => Number(p[pk]) === Number(decayDoc[dk]))
    })(), { cat: 'impl_mismatch', detail: `${JSON.stringify(P()['memory.decay'])} vs ${JSON.stringify(decayDoc)}` })
    if (decayWarn) {
      anchor('§11 memory.decay.alpha',
        decayDoc.alpha, P()['memory.decay']?.alpha,
        () => {
          // τ_eff = (H/ln2)(1+α·ln(1+S))；取 S=e−1 使 ln(1+S)=1
          // → ln r = −ln2/(1+α) → α = −ln2/ln r − 1
          const got = decayWarn.fn({ type: 'episodic', r0: 1, days: 31, sStrength: Math.E - 1 })
          const r = typeof got === 'object' ? got.r : got
          return Math.round((-Math.LN2 / Math.log(r) - 1) * 100) / 100
        },
        () => setParam('memory.decay', { ...getP('memory.decay'), alpha: 0.2 }),
        0.2,
        () => {
          const got = decayWarn.fn({ type: 'episodic', r0: 1, days: 31, sStrength: Math.E - 1 })
          const r = typeof got === 'object' ? got.r : got
          return Math.round((-Math.LN2 / Math.log(r) - 1) * 100) / 100
        })
    }
    const tierOf = pickFn(['tierOf', 'tier', 'tierOfStrength'])
    if (tierOf) {
      t('三档阈值来自参数：S ≥ normalThreshold → 正常档', String(tierOf.fn(Number(P()['memory.decay']?.normalThreshold))) === String(tierOf.fn(0.99).includes('normal') ? tierOf.fn(0.99) : tierOf.fn(Number(P()['memory.decay']?.normalThreshold))), { detail: '自洽' })
      const t1 = tierOf.fn(0.15), t2 = tierOf.fn(0.149), t3 = tierOf.fn(0.099)
      t('三档边界：0.15→正常 / 0.149→降档 / 0.099→模糊（阈值取参数）', String(t1) !== String(t2) && String(t2) !== String(t3), { cat: 'impl_mismatch', detail: `${t1}/${t2}/${t3}` })
      anchor('§11 memory.decay.normalThreshold',
        decayDoc.normalThreshold, P()['memory.decay']?.normalThreshold,
        () => (String(tierOf.fn(0.15)) === String(tierOf.fn(0.99)) ? decayDoc.normalThreshold : NaN),
        () => setParam('memory.decay', { ...getP('memory.decay'), normalThreshold: 0.5 }),
        decayDoc.normalThreshold,
        () => (String(tierOf.fn(0.15)) !== String(tierOf.fn(0.99)) ? decayDoc.normalThreshold : NaN))
    } else {
      t('三档判定函数存在（§5.6.3）', false, { cat: 'impl_missing' })
    }
  }

  // gate.threshold=.45（含等号）
  {
    const passesGate = pickFn(['passesGate', 'passGate', 'passesSalienceGate'])
    t('显著性门 passesGate 存在（§11 memory.gate）', !!passesGate, { cat: 'impl_missing' })
    t('§11 memory.gate.threshold / dailyQuota 参数默认值 == 文档值',
      Number(P()['memory.gate']?.threshold) === Number(gateDoc.threshold) && Number(P()['memory.gate']?.dailyQuota) === Number(gateDoc.dailyQuota),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(P()['memory.gate'])} vs ${JSON.stringify(gateDoc)}` })
    if (passesGate) {
      // novelty/affect/goal/self/social 权重 .30/.25/.20/.15/.10：给 novelty=1.5 使 sal=.45
      const atExactly = passesGate.fn({ novelty: 1.5 })
      t('sal == 0.45 时通过（含等号，文档明写）', atExactly === true, { cat: 'impl_mismatch', detail: String(atExactly) })
      const below = passesGate.fn({ novelty: 1.49 })
      t('sal < 0.45 时不通过（守卫不该触发时确实没触发）', below === false, { cat: 'impl_mismatch', detail: String(below) })
      anchor('§11 memory.gate.threshold',
        gateDoc.threshold, P()['memory.gate']?.threshold,
        () => (passesGate.fn({ novelty: 1.5 }) === true ? P()['memory.gate'].threshold : NaN),
        () => setParam('memory.gate', { ...getP('memory.gate'), threshold: 0.5 }),
        0.5,
        () => (passesGate.fn({ novelty: 1.5 }) === false && passesGate.fn({ novelty: 1.7 }) === true ? 0.5 : NaN))
    }
  }

  // lifecycle 180 / 90
  {
    const lc = pickFn(['lifecycleState', 'lifecycleOf', 'computeLifecycle'])
    t('生命周期判定函数存在（§5.7）', !!lc, { cat: 'impl_missing' })
    t('§11 memory.lifecycle 三值：参数默认值 == 文档（dormantAfterDays/archiveAfterDays/restoreMaxItems）',
      Number(P()['memory.lifecycle']?.dormantAfterDays) === Number(lifecycleDoc.dormantAfterDays) &&
      Number(P()['memory.lifecycle']?.archiveAfterDays) === Number(lifecycleDoc.archiveAfterDays) &&
      Number(P()['memory.lifecycle']?.restoreMaxItems) === Number(lifecycleDoc.restoreMaxItems),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(P()['memory.lifecycle'])} vs ${JSON.stringify(lifecycleDoc)}` })
    if (lc) {
      const at = (days) => new Date(Date.parse('2026-01-01T00:00:00Z') + days * 86400000).getTime()
      const mem = { status: 'active', createdAt: '2026-01-01T00:00:00Z' }
      t('179 天 → active', String(lc.fn(mem, at(179))) === 'active', { cat: 'impl_mismatch', detail: String(lc.fn(mem, at(179))) })
      t('180 天 → dormant（边界含等号）', String(lc.fn(mem, at(180))) === 'dormant', { cat: 'impl_mismatch', detail: String(lc.fn(mem, at(180))) })
      t('269 天 → dormant，270 天 → archived（180+90）', String(lc.fn(mem, at(269))) === 'dormant' && String(lc.fn(mem, at(270))) === 'archived', { cat: 'impl_mismatch', detail: `${lc.fn(mem, at(269))}/${lc.fn(mem, at(270))}` })
      anchor('§11 memory.lifecycle.dormantAfterDays',
        lifecycleDoc.dormantAfterDays, P()['memory.lifecycle']?.dormantAfterDays,
        () => (String(lc.fn(mem, at(180))) === 'dormant' ? lifecycleDoc.dormantAfterDays : NaN),
        () => setParam('memory.lifecycle', { ...getP('memory.lifecycle'), dormantAfterDays: 10 }),
        10,
        () => (String(lc.fn(mem, at(9))) === 'active' && String(lc.fn(mem, at(10))) === 'dormant' ? 10 : NaN))
    }
  }

  // fuzzy.maxChars 实际生效（§12.6 #17：不能只存在配置里）
  {
    const fmt = pickFn(['formatFuzzyBlock', 'fuzzyBlock', 'renderFuzzy'])
    t('§11 memory.fuzzy 三值：参数默认值 == 文档', (() => {
      const p = P()['memory.fuzzy'] ?? {}
      return Number(p.maxItems) === Number(fuzzyDoc.maxItems) && Number(p.maxChars) === Number(fuzzyDoc.maxChars) && p.enabled === fuzzyDoc.enabled
    })(), { cat: 'impl_mismatch', detail: `${JSON.stringify(P()['memory.fuzzy'])} vs ${JSON.stringify(fuzzyDoc)}` })
    t('模糊块渲染函数存在', !!fmt, { cat: 'impl_missing' })
    if (fmt) {
      const long = '模'.repeat(400)
      const out = String(fmt.fn({ gist: long, memoryStrength: 0.05, memoryId: 'mX', confidence: 'low' }))
      t('§12.6 #17：maxChars 在运行时真的被截断（不是只在配置里）', out.length <= Number(P()['memory.fuzzy']?.maxChars), { cat: 'impl_mismatch', detail: `长度 ${out.length} > ${P()['memory.fuzzy']?.maxChars}` })
      anchor('§11 memory.fuzzy.maxChars',
        fuzzyDoc.maxChars, P()['memory.fuzzy']?.maxChars,
        () => (String(fmt.fn({ gist: long })).length <= Number(fuzzyDoc.maxChars) ? fuzzyDoc.maxChars : NaN),
        () => setParam('memory.fuzzy', { ...getP('memory.fuzzy'), maxChars: 20 }),
        20,
        () => (String(fmt.fn({ gist: long })).length <= 20 ? 20 : NaN))
    }
  }

  // §7.3 预算：内容 2050 + 工具 600 = 2650，且必须由参数驱动
  {
    const budgetDoc = kvPairs(P11.get('dlcm.budget')?.body ?? '', /(宪法|身份锚|状态卡|记忆|任务|概览|动态偏好|内容合计)\s*(\d+)/g)
    const labelMap = { 宪法: 'constitution', 身份锚: 'anchor', 状态卡: 'stateCard', 记忆: 'memory', 任务: 'task', 概览: 'overview', 动态偏好: 'prefs', 内容合计: 'total' }
    const want = Object.fromEntries(Object.entries(budgetDoc).map(([k, v]) => [labelMap[k] ?? k, v]))
    t('§11 dlcm.budget 解析到 8 项（7 段 + 合计）', Object.keys(want).length === 8, { detail: JSON.stringify(want) })
    t('§11 内容合计 = 七段之和（文档自洽）', Object.entries(want).filter(([k]) => k !== 'total').reduce((s, [, v]) => s + v, 0) === want.total, { detail: `${want.total}` })
    const bud = P()['dlcm.budget'] ?? {}
    const bad = Object.keys(want).filter((k) => Number(bud[k]) !== Number(want[k]))
    t('预算：参数默认值逐项等于 §11（双向）', bad.length === 0, { cat: 'impl_mismatch', detail: bad.map((k) => `${k}:${bud[k]}≠${want[k]}`).join(',') })
    const toolDoc = kvPairs(P11.get('dlcm.toolSchema')?.body ?? '')
    t('§11 dlcm.toolSchema = 600 且合计 2650', Number(P()['dlcm.toolSchema']?.max) === 600 && Number(P()['dlcm.toolSchema']?.grandTotal) === 2650, { cat: 'impl_mismatch', detail: `${JSON.stringify(P()['dlcm.toolSchema'])} vs ${JSON.stringify(toolDoc)}` })
    const alloc = pickFn(['allocateBudget', 'allocBudget', 'distributeBudget'])
    t('预算分配纯函数存在（§7.3）', !!alloc, { cat: 'impl_missing' })
    if (alloc) {
      const a = alloc.fn(2050)
      t('allocateBudget(2050).total == 2050（内容合计守恒）', Number(a.total) === 2050, { cat: 'impl_mismatch', detail: String(a.total) })
      t('allocateBudget(2050).grandTotal == 2650（含工具 schema）', Number(a.grandTotal) === 2650, { cat: 'impl_mismatch', detail: String(a.grandTotal) })
      t('预算按声明顺序守恒（收缩到 1000 时不超发）', Number(alloc.fn(1000).total) === 1000, { cat: 'impl_mismatch' })
      // 纯函数 vs 管线**成对测**（纪律 6）：
      //   纯函数支 = allocateBudget()（不显式给额度时以参数为准）
      //   管线支   = assembleContext 的 segments[].quota（端到端真的用上了这个配额）
      const pipePrefsQuota = () => {
        if (!assembleCtx) return NaN
        const six = [1, 2, 3, 4, 5, 6].map((i) => mkCand(i))
        const out = runAsm(six, { prefs: '动态偏好片段' })
        const seg = Array.from(out?.segments ?? []).find((s) => String(s.key) === 'prefs')
        return seg ? Number(seg.quota) : NaN
      }
      const purePrefs = () => Number(alloc.fn().perSegment.prefs)
      t('纯函数支：allocateBudget() 不显式给额度时按参数分配', Number.isFinite(purePrefs()), { cat: 'impl_mismatch', detail: String(purePrefs()) })
      anchor('§11 dlcm.budget.prefs',
        want.prefs, bud.prefs,
        () => purePrefs(),
        () => setParam('dlcm.budget', { ...getP('dlcm.budget'), prefs: 60 }),
        60,
        () => purePrefs())
      t('管线支：assembleContext 的 prefs 段配额 == 文档值（声明有行为锚）',
        Number(pipePrefsQuota()) === Number(want.prefs), { cat: 'impl_mismatch', detail: `段配额 ${pipePrefsQuota()} vs ${want.prefs}` })
      let pipeAfter = NaN
      try {
        setParam('dlcm.budget', { ...getP('dlcm.budget'), prefs: 60 })
        pipeAfter = pipePrefsQuota()
      } finally { try { resetParams() } catch { /* ignore */ } }
      t('管线支：改参数 → 段配额跟着变（参数是唯一真源，不得硬编码）',
        Number(pipeAfter) === 60, { cat: 'impl_mismatch', detail: `改参数后段配额 ${pipeAfter}，期望 60` })
    }
  }

  // §12.6 #1/#7：19 维 = 6 + 13，closeness 不计入
  {
    const BASE = sym('BASE_TRAITS')
    const EXT = sym('EXTENDED_TRAITS')
    const ARC = sym('GROWTH_ARC')
    const BUCKETS = sym('DRIFT_BUCKETS')
    const doc19 = /### 6\.3 特质：19 维/.test(DOC) && /19 维/.test(P11.get('personality')?.body ?? '')
    t('§6.3 与 §11 都写着 19 维（文档内两处锚）', doc19, { cat: 'impl_mismatch' })
    t('6 + 13 = 19：BASE/EXTENDED 长度与并集', Array.isArray(BASE) && Array.isArray(EXT) && BASE.length === 6 && EXT.length === 13 && new Set([...BASE, ...EXT]).size === 19,
      { cat: 'impl_mismatch', detail: `${BASE?.length}+${EXT?.length}` })
    const dims = [...(BASE ?? []), ...(EXT ?? [])]
    t('closeness 不得计入 19 维（§12.6 #7）', !dims.includes('closeness'), { cat: 'impl_mismatch' })
    t('成长弧线覆盖全部 19 维（每维都有方向 + ±5 带）', !!ARC && dims.every((d) => ARC[d] && ARC[d].direction && Number(ARC[d].band) === 5), { cat: 'impl_mismatch', detail: dims.filter((d) => !ARC?.[d]).join(',') })
    t('漂移桶覆盖全部 19 维', !!BUCKETS && dims.every((d) => typeof BUCKETS[d] === 'string'), { cat: 'impl_mismatch', detail: dims.filter((d) => !BUCKETS?.[d]).join(',') })
    t('§12.6 #1 三处一致：文档 19 == BASE+EXTENDED 19 == 参数 personality.dims', String(P()?.personality?.dims) === '19', { cat: 'impl_mismatch', detail: String(P()?.personality?.dims) })
    const TD = P()?.personality?.defaults ?? {}
    const persDoc = kvPairs(P11.get('personality')?.body ?? '', /(warmth|rationality|initiative|humor|patience|verbosity)\s+(\.[0-9]+)/g)
    const pdBad = Object.entries(persDoc).filter(([k, v]) => Number(TD[k]) !== Number(v))
    t('§11 personality 的 6 个默认值逐条等于参数（文档用小数字面量 .80）', Object.keys(persDoc).length === 6 && pdBad.length === 0, { cat: 'impl_mismatch', detail: pdBad.map(([k, v]) => `${k}:${TD[k]}≠${v}`).join(',') })
  }

  // §12.6 #6/#16 与 §12.6 #1 的"三处一致"必须都在同一份文档版本上成立
  // 版本期望值来自 `_doc.mjs` 的 PINNED_DOC_VERSION（不写死）：两侧都要落在 pin 上 ——
  // 文件名 = 钉死名，且**首行标题**声明同一版本号（只查首行：版本格会引用上一版，全文 includes 会假绿）
  t(`文档版本未漂移（${PINNED_DOC_VERSION}）`,
    DOC_NAME === `心智系统-总体设计-${PINNED_DOC_VERSION}.md`
    && String(DOC.split(/\r?\n/)[0] || '').includes(PINNED_DOC_VERSION),
    { cat: 'impl_mismatch', detail: `${DOC_NAME} ｜ 首行=${JSON.stringify(String(DOC.split(/\r?\n/)[0] || '').slice(0, 60))}` })
}

// ══════════════════════════════ 5. §12 台账（pending）══════════════════════════════
head('§12 台账：每条 pending 的实现点必须真的不存在（import 探测）+ 已实现项不得留在台账')
{
  const PENDING = sym('PENDING_IMPLEMENTATIONS')
  const ledgerProblems = sym('ledgerProblems')
  const anchorMissing = sym('anchorMissingIds')
  const overdue = sym('overdue')
  t('台账模块可读（PENDING_IMPLEMENTATIONS）', Array.isArray(PENDING), { cat: 'impl_missing' })

  if (Array.isArray(PENDING)) {
    t('台账卫生：ledgerProblems() 为空', typeof ledgerProblems === 'function' && ledgerProblems().length === 0,
      { cat: 'impl_mismatch', detail: typeof ledgerProblems === 'function' ? JSON.stringify(ledgerProblems()) : '缺 ledgerProblems' })
    t('文档锚仍命中：anchorMissingIds(doc) 为空（改文档必须同步台账）', typeof anchorMissing === 'function' && anchorMissing(DOC).length === 0,
      { cat: 'impl_mismatch', detail: typeof anchorMissing === 'function' ? JSON.stringify(anchorMissing(DOC)) : '缺 anchorMissingIds' })
    t('id 无重复', dupes(PENDING.map((p) => p.id)).length === 0, { cat: 'impl_mismatch', detail: dupes(PENDING.map((p) => p.id)).join(',') })

    // —— 前向：每条 pending 必须自报"实现点探针"，且探针当前不命中 ——
    // 探针形参容错：数组（符号名）或字符串（'events.js#recordEvent' / 'recordEvent' 都认）
    const probeNames = (p) => {
      const raw = p.probeExport
      if (Array.isArray(raw)) return raw.filter((x) => typeof x === 'string')
      if (typeof raw === 'string') return [raw, ...raw.split(/[#/:>.\s]+/)].filter(Boolean)
      return []
    }
    const noProbe = PENDING.filter((p) => {
      const names = probeNames(p)
      const hasExport = names.length > 0 && names.every((x) => typeof x === 'string')
      const hasSource = typeof p.probeSource === 'string' && p.probeSource.length > 0
      return !hasExport && !hasSource
    }).map((p) => p.id)
    t('每条 pending 都显式声明了实现点探针（probeExport / probeSource）', noProbe.length === 0,
      { cat: 'doc_undefined', detail: `未声明：${noProbe.join(',')}（文档未定义台账可机器核对的形式 → 实现必须显式声明）` })

    // import 探测：声明"未实现"的，其符号必须真的不存在
    const FILES_TEXT = new Map(modFiles.map((f) => [f, fs.readFileSync(path.join(CORE, f), 'utf8')]))
    const probeHits = (p) => {
      const hits = []
      for (const name of probeNames(p)) if (SYM.has(name)) hits.push(`export:${name}`)
      if (typeof p.probeSource === 'string') {
        try {
          const re = new RegExp(p.probeSource)
          for (const [f, txt] of FILES_TEXT) if (re.test(txt)) hits.push(`source:${f}`)
        } catch (e) { hits.push(`bad-regex:${e.message}`) }
      }
      return hits
    }
    const hitById = new Map(PENDING.map((p) => [p.id, probeHits(p)]))
    const stale = [...hitById.entries()].filter(([, hits]) => hits.length > 0)
    t('台账里没有"已实现却仍登记为 pending"的条目（反向：实现点存在即必须删行）',
      stale.length === 0, { cat: 'impl_mismatch', detail: stale.map(([id, h]) => `${id}←${h.join('/')}`).join(' ｜ ') })
    // 弱靶：一个探针只能证明一件事。两条 pending 共用同一符号 = 至少一条的探针是错的
    const byProbe = new Map()
    for (const p of PENDING) for (const n of probeNames(p)) byProbe.set(n, [...(byProbe.get(n) ?? []), p.id])
    const shared = [...byProbe.entries()].filter(([, ids]) => ids.length > 1)
    t('不同 pending 条目不得共用同一个探针符号（弱靶：一个符号证不了两件事）',
      shared.length === 0, { cat: 'impl_mismatch', detail: shared.map(([n, ids]) => `${n}←${ids.join('+')}`).join(' ｜ ') })
    // 正向对照：探针机制本身必须能命中已知存在的符号（否则上面那条是空转的假绿）
    t('正向对照：探针机制对"已知已实现"的符号确实命中（不是永远空转）',
      probeHits({ probeExport: ['getParam', 'SELF_CHECKS'] }).length === 2 &&
      probeHits({ probeExport: 'security.js#authorize' }).length === 1 &&
      probeHits({ probeSource: 'export function getParam' }).length > 0 &&
      probeHits({ probeExport: ['__definitely_not_a_symbol__'] }).length === 0, { cat: 'impl_mismatch' })

    // —— 反向：到了目标批次仍未走的条目必须报出（§pending.js 自己的规矩）——
    const late = typeof overdue === 'function' ? overdue(5).filter((p) => p.docStatus !== 'undecided') : []
    t('批次 ≤5 且文档已裁决的条目必须清零（前 5 批已过门禁；docStatus=undecided 的除外）',
      typeof overdue === 'function' && late.length === 0,
      { cat: 'impl_mismatch', detail: typeof overdue === 'function' ? JSON.stringify(late.map((p) => `${p.id}@批${p.batch}`)) : '缺 overdue' })

    // —— 批次归属与 §文档小节一致（双向）——
    const SECT = sym('SECTION_OWNERSHIP')
    t('小节归属表存在且每条有 section/batch/topic', Array.isArray(SECT) && SECT.length > 0 && SECT.every((s) => typeof s.section === 'string' && Number.isInteger(s.batch) && typeof s.topic === 'string'),
      { cat: 'impl_missing' })
    if (Array.isArray(SECT)) {
      const ownerBatchOf = sym('ownerBatchOf')
      const mismatch = SECT.filter((s) => typeof ownerBatchOf === 'function' && ownerBatchOf(s.section) !== s.batch).map((s) => s.section)
      t('ownerBatchOf(section) 与归属表双向一致', mismatch.length === 0, { cat: 'impl_mismatch', detail: mismatch.join(',') })
      const dupSec = dupes(SECT.map((s) => s.section))
      t('归属表 section 无重复（同一小节只能一个负责批次）', dupSec.length === 0, { cat: 'impl_mismatch', detail: dupSec.join(',') })
      const badPend = PENDING.filter((p) => {
        const owner = SECT.find((s) => s.section === p.docRef)
        // 某小节可以先交付、其子项后落地 → 只要求"不得早于所属小节的批次"
        return owner && Number(p.batch) < Number(owner.batch)
      }).map((p) => `${p.id}:${p.batch}<${SECT.find((s) => s.section === p.docRef)?.batch}`)
      t('pending 的批次不早于所属小节的归属批次（两处不得互相矛盾）', badPend.length === 0, { cat: 'impl_mismatch', detail: badPend.join(',') })
    }
  } else {
    for (const n of ['台账卫生：ledgerProblems() 为空', '文档锚仍命中：anchorMissingIds(doc) 为空（改文档必须同步台账）',
      'id 无重复', '每条 pending 都显式声明了实现点探针（probeExport / probeSource）',
      '台账里没有"已实现却仍登记为 pending"的条目（反向：实现点存在即必须删行）',
      '批次 ≤5 的条目必须清零（前 5 批已过门禁，迟到的必须移入实现或改归属）',
      '小节归属表存在且每条有 section/batch/topic']) t(n, false, { cat: 'impl_missing' })
  }
}

// ══════════════════════════════ 6. §12 注册表（PRAGMA 反推，双向）══════════════════════════════
head('§12 注册表：PRAGMA 反推（列 / 索引双向）+ registryProblems() 为空')
{
  const reg = sym('registryProblems')
  const snap = sym('registrySnapshot')
  t('注册表可机读（registryProblems / registrySnapshot）', typeof reg === 'function' && typeof snap === 'function', { cat: 'impl_missing' })
  t('registryProblems() 为空（六类登记自洽）', typeof reg === 'function' && reg().length === 0,
    { cat: 'impl_mismatch', detail: typeof reg === 'function' ? JSON.stringify(reg()) : '缺 registryProblems' })

  const ddl = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
  let db = null
  try { db = new DatabaseSync(':memory:'); db.exec(ddl) } catch (e) { db = null; t('schema.sql 可建库（注册表对照的前提）', false, { cat: 'impl_mismatch', detail: e.message }) }
  if (db && typeof snap === 'function') {
    const S = snap()
    const cols = (tbl) => { try { return db.prepare(`PRAGMA table_info(${tbl})`).all().map((r) => String(r.name)) } catch { return [] } }
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => String(r.name)))

    // —— 列：登记 → DDL（存在方向）——
    const extra = Array.from(S.extraColumns ?? [])
    const missCol = extra.filter((c) => !cols(c.table).includes(c.column)).map((c) => `${c.table}.${c.column}`)
    t('COLUMN_EXTRA_OWN 的每一列在 DDL 里真的存在（存在方向）', missCol.length === 0, { cat: 'impl_mismatch', detail: missCol.join(',') })
    const missTbl = extra.filter((c) => !tables.has(c.table)).map((c) => c.table)
    t('COLUMN_EXTRA_OWN 的每一张表在 DDL 里真的存在', missTbl.length === 0, { cat: 'impl_mismatch', detail: missTbl.join(',') })

    // —— 列：DDL → 登记（多出来的方向）。两张表有逐字文档列清单，可严格双向 ——
    const extrasOf = (tbl) => new Set(extra.filter((c) => c.table === tbl).map((c) => c.column))
    const memDdl = new Set(cols('memories'))
    const memExtra = extrasOf('memories')
    const memUndoc = [...memDdl].filter((c) => !docMemCore.has(c) && !docMemProse.has(c) && !memExtra.has(c))
    t('memories：DDL 里没有"文档没要求、注册表也没登记"的列（多出来的方向）', memUndoc.length === 0, { cat: 'impl_mismatch', detail: memUndoc.join(',') })
    const memMissing = [...docMemCore].filter((c) => !memDdl.has(c))
    t('memories：§4.2 首列枚举的核心列全在 DDL 里（存在方向）', memMissing.length === 0, { cat: 'impl_mismatch', detail: memMissing.join(',') })
    // 归属裁决：EXTRA_OWN = "§4.2 首列枚举之外"。散文点名的列（如 r_strength）可以登记在这里，
    // 但**必须带 docRef**说明文档哪一节提到它——不许"文档已定义却标成凭空自设"。
    const extraInCore = [...memExtra].filter((c) => docMemCore.has(c))
    t('memories：登记为"额外列"的不得是 §4.2 首列枚举的核心列（双向，避免自设清单虚胖）',
      extraInCore.length === 0, { cat: 'impl_mismatch', detail: `文档首列已枚举：${extraInCore.join(',')}` })
    const proseNoRef = extra.filter((c) => c.table === 'memories' && docMemProse.has(c.column) && !(c.docRef && c.reason))
    t('memories：散文点名过的额外列必须带 docRef + reason（r_strength → §4.2）',
      proseNoRef.length === 0, { cat: 'impl_mismatch', detail: proseNoRef.map((c) => c.column).join(',') })

    const snapDdl = new Set(cols('context_snapshots'))
    const snapExtra = extrasOf('context_snapshots')
    const snapUndoc = [...snapDdl].filter((c) => !docSnapshotFields.has(c) && !snapExtra.has(c))
    t('context_snapshots：DDL 列 ⊆ §7.4 快照字段 ∪ 登记额外列（多出来的方向）', snapUndoc.length === 0, { cat: 'impl_mismatch', detail: snapUndoc.join(',') })
    const snapMissing = [...docSnapshotFields].filter((c) => !snapDdl.has(c))
    t('context_snapshots：§7.4 列出的快照字段全在 DDL 里（存在方向）', snapMissing.length === 0, { cat: 'impl_mismatch', detail: snapMissing.join(',') })

    // —— 索引：登记 → PRAGMA ——
    const idxList = (tbl) => { try { return db.prepare(`PRAGMA index_list(${tbl})`).all() } catch { return [] } }
    const idxCols = (name) => { try { return db.prepare(`PRAGMA index_info(${name})`).all().map((r) => String(r.name)) } catch { return [] } }
    const findIdx = (tbl, columns, unique) => idxList(tbl).find((ix) => {
      const cs = idxCols(ix.name)
      return sameList(cs, columns) && Boolean(ix.unique) === Boolean(unique)
    })
    const idxMiss = Array.from(S.indexes ?? []).filter((i) => !findIdx(i.table, i.columns, i.unique)).map((i) => `${i.table}(${i.columns.join(',')})unique=${i.unique}`)
    t('INDEX_OWN 每条都能在 PRAGMA index_list 里按列 + unique 反查到', idxMiss.length === 0, { cat: 'impl_mismatch', detail: idxMiss.join(',') })

    // —— 索引：PRAGMA → 登记（多出来的方向）——
    const memIdx = idxList('memories').filter((ix) => !String(ix.name).startsWith('sqlite_autoindex'))
    const regUnique = new Set(Array.from(S.indexes ?? []).filter((i) => i.table === 'memories' && i.unique).map((i) => i.columns.join(',')))
    const ddlUnique = memIdx.filter((ix) => Boolean(ix.unique)).map((ix) => ({ name: String(ix.name), cols: idxCols(ix.name).join(',') }))
    t('memories 上不存在"文档没要求、注册表没登记"的 UNIQUE 索引（多出来的方向）',
      ddlUnique.filter((x) => !regUnique.has(x.cols)).length === 0, { cat: 'impl_mismatch', detail: ddlUnique.map((x) => `${x.name}(${x.cols})`).join(',') })
    const hashIdx = memIdx.filter((ix) => idxCols(ix.name).join(',') === 'content_hash')
    t('content_hash 上的索引确实不是 UNIQUE（§5.2 同 hash 要合并，不是插入失败）',
      hashIdx.length > 0 && hashIdx.every((ix) => Boolean(ix.unique) === false), { cat: 'impl_mismatch', detail: JSON.stringify(hashIdx.map((x) => [x.name, x.unique])) })
    // 行为锚：同 content_hash 两条都能插入（UNIQUE 会让第二条变成报错）
    let bothOk = true
    try {
      for (const id of ['h1', 'h2']) db.prepare('INSERT INTO memories (id,memory_type,gist,status,created_at,content_hash) VALUES (?,?,?,?,?,?)').run(id, 'semantic', 'g', 'active', '2026-01-01T00:00:00Z', 'samehash')
    } catch (e) { bothOk = false }
    t('行为锚：同 content_hash 的两条记录都能写入（去重靠合并，不靠唯一约束）', bothOk, { cat: 'impl_mismatch' })

    // —— 表台账：文档 §4.3 ↔ 台账 ↔ DDL（三方双向）——
    const logicalRows = Array.from(S.tables ?? []).filter((x) => x.logical)
    const docTables = new Set()
    for (const cells of tableRows(section(DOC, '### 4.3 其余表', '### 4.4'))) {
      // 括号里的是补注（如 `quarantine`★（… 不属于 `status` …）），不是表名
      const cell = String(cells[cells.length - 1]).replace(/（[^）]*）/g, '')
      for (const m of cell.matchAll(/`([a-z_]+)`/g)) docTables.add(m[1])
    }
    t('§4.3 解析到 43 张逻辑表', docTables.size === 43, { detail: String(docTables.size) })
    t('TABLE_LEDGER 的 logical 集合 == §4.3 的 43 张（双向）', sameSet(logicalRows.map((x) => x.name), docTables),
      { cat: 'impl_mismatch', detail: `多：${logicalRows.map((x) => x.name).filter((n) => !docTables.has(n)).join(',')} ｜ 少：${[...docTables].filter((n) => !logicalRows.some((x) => x.name === n)).join(',')}` })
    t('TABLE_LEDGER 的每个表名在 DDL 里都存在（存在方向）', Array.from(S.tables ?? []).every((x) => tables.has(x.name)),
      { cat: 'impl_mismatch', detail: Array.from(S.tables ?? []).filter((x) => !tables.has(x.name)).map((x) => x.name).join(',') })
    const ledgerNames = new Set(Array.from(S.tables ?? []).map((x) => x.name))
    // FTS5 的影子表由虚拟表自动派生，不算"未登记的表"
    const shadow = /^(memory_fts|memory_fts_tri)_(data|idx|content|docsize|config)$/
    const ddlOnly = [...tables].filter((n) => !ledgerNames.has(n) && !String(n).startsWith('sqlite_') && !shadow.test(n))
    t('DDL 里没有未登记的表（多出来的方向，含文档外新增的显式声明）', ddlOnly.length === 0, { cat: 'impl_mismatch', detail: ddlOnly.join(',') })
    const extraTables = new Set(Array.from(S.extras ?? []))
    t('EXTRA_TABLES 与台账里 logical=false 的行双向一致',
      sameSet(extraTables, Array.from(S.tables ?? []).filter((x) => !x.logical).map((x) => x.name)),
      { cat: 'impl_mismatch', detail: `EXTRA=${[...extraTables].join(',')}` })

    // —— 枚举自设：声明 ↔ DDL 行为（双向）——
    const dj = Array.from(S.enums ?? []).find((e) => e.table === 'deletion_jobs' && e.column === 'status')
    if (dj) {
      const ins = (id, st) => db.prepare('INSERT INTO deletion_jobs (id,target_id,status,steps_json,created_at) VALUES (?,?,?,?,?)').run(id, 'm', st, '{}', '2026-01-01T00:00:00Z')
      const rejected = []
      for (const [i, v] of (dj.values ?? []).entries()) { try { ins(`dj_${i}`, v) } catch { rejected.push(v) } }
      t('注册表登记的每个 status 取值 DDL 都接受（存在方向）', rejected.length === 0, { cat: 'impl_mismatch', detail: rejected.join(',') })
      let bogus = true
      try { ins('dj_bogus', 'not_a_status') } catch { bogus = false }
      t('DDL 拒绝未登记的 status 取值（多出来的方向）', bogus === false, { cat: 'impl_mismatch' })
      const docDef = new Set(dj.docDefined ?? [])
      const docStates = new Set(docReceipt.states)
      t('docDefined 逐条出自 §10.4 的四种回执（不得把自设值冒充文档值）', [...docDef].every((v) => docStates.has(v)) && docDef.size === docStates.size,
        { cat: 'impl_mismatch', detail: `${[...docDef].join(',')} vs ${[...docStates].join(',')}` })
      t('自设取值范围恰好覆盖文档值 + 进行态（双向，不多不少）',
        sameSet(dj.values, [...docStates, 'pending', 'running']), { cat: 'impl_mismatch', detail: JSON.stringify(dj.values) })
    } else {
      t('注册表登记了 deletion_jobs.status 的取值集合', false, { cat: 'impl_missing' })
    }
    db.close()
  } else if (!db) {
    for (const n of ['COLUMN_EXTRA_OWN 的每一列在 DDL 里真的存在（存在方向）', 'memories：DDL 里没有"文档没要求、注册表也没登记"的列（多出来的方向）',
      'INDEX_OWN 每条都能在 PRAGMA index_list 里按列 + unique 反查到', 'DDL 里没有未登记的表（多出来的方向，含文档外新增的显式声明）']) t(n, false, { cat: 'impl_missing' })
  }
}

/* ══════════════════════════════════════════════════════════════════════════
 * A-10 · 备份保留期（30 天）+ 墓碑重放：backupAgeState / planRestore / replayTombstones
 * ══════════════════════════════════════════════════════════════════════════
 * 为什么放在批 6：这是"删得干净"的**另一半**——`security.js` 管"现在删得干净"，
 * `backup.js` 管"别从一份旧备份里把已删的东西捞回来"。两者判据不同，缺一半则
 * §10.4 的"删除完成"可以被一次 restore 整体撤销。
 * 期望值来源（A-10 裁决，2026-11-10，人类）：
 *   · 保留期默认 **30 天**，唯一真源是 `security.BACKUP_RETENTION`（backup.js 只派生，不另存一份）；
 *   · **超期备份整批不得恢复**（不是"能恢复多少算多少"）；
 *   · 未超期但被删的 id 必须 `blocked`，理由以 `tombstoned:` 开头（绝不复活）；
 *   · **时间不明 = 保守拒绝**（`expired:true`），不得当成"新备份"放行；
 *   · `planRestore` 是纯规划：**不得写库**。
 */
{
  const BK = MODS.get('backup.js') || {}
  const SEC = MODS.get('security.js') || {}
  const runDel = pickFn(['runDeletion', 'runDeletionJob', 'deleteMemory', 'purgeMemory'])
  const NEED = ['backupAgeState', 'planRestore', 'replayTombstones']
  const lack = NEED.filter((n) => typeof BK[n] !== 'function')
  const BK_DAY = 86400000
  const BK_NOW = Date.UTC(2026, 3, 1)              // 2026-04-01T00:00:00Z（逻辑时钟，禁墙钟）
  const ago = (d) => new Date(BK_NOW - d * BK_DAY).toISOString()
  const bkNames = [
    'BK-0 夹具自证：m1 墓碑命中（source=deletion_jobs）、m2 未命中',
    'BK-1a 5 天前 → days=5 / expired=false / overAgeWarning=false / reason=null',
    'BK-1b 恰好 30 天**不**超期（边界不得误判为过期）',
    'BK-1c 31 天 → expired=true / overAgeWarning=true / reason=backup_age_31d_exceeds_30d',
    'BK-1d 保留期唯一真源：BACKUP_RETENTION_DAYS == security.BACKUP_RETENTION.defaultDays(30)，备份模块不另存一份',
    'BK-1e 缺省第三参 == 传 BACKUP_RETENTION_DAYS（默认值不是第二个隐藏口径）',
    'BK-2 超期备份（40 天）→ restorable 必须为空（整批拒绝，不得部分恢复未删的 m2）',
    'BK-3 未超期但被删的 m1 → blocked 且 reason 以 tombstoned: 开头（m2 才可恢复）',
    'BK-4a 时间不明（\'not-a-time\'）→ days=null / expired=true / reason=unknown_backup_age',
    'BK-4b 时间不明的备份在 planRestore 里也整批拒绝（不得当新备份放行）',
    'BK-5 planRestore **不得写库**（memories/deletion_jobs/audit_logs/memory_embeddings 前后逐字节相同）',
    'BK-6 replayTombstones 只回被删的 id（m1 在、m2 不在；source 与 tombstoneOf 同源）',
  ]
  if (lack.length || !runDel) {
    for (const n of bkNames) t(n, false, { cat: 'impl_missing', detail: lack.length ? `缺导出：${lack.join(',')}` : '缺 runDeletion（墓碑造不出来）' })
  } else {
    const bkFixture = () => {
      const db = new DatabaseSync(':memory:')
      db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'))
      for (const id of ['m1', 'm2']) {
        db.prepare('INSERT INTO memories (id,memory_type,gist,status,created_at) VALUES (?,?,?,?,?)')
          .run(id, 'semantic', `备份里的${id}`, 'active', '2026-01-01T00:00:00Z')
      }
      return db
    }
    const tombOf = (db, id) => { try { return (sym('tombstoneOf') ?? (() => ({})))(db, id) } catch (e) { return { __err: e.message } } }
    const dump = (db) => {
      const out = {}
      for (const tb of ['memories', 'deletion_jobs', 'audit_logs', 'memory_embeddings']) {
        try { out[tb] = JSON.stringify(db.prepare(`SELECT * FROM ${tb} ORDER BY rowid`).all()) } catch (e) { out[tb] = `ERR:${e.message}` }
      }
      return out
    }
    const db = bkFixture()
    let delErr = null
    try { runDel.fn(db, { targetId: 'm1', at: '2026-01-02T00:00:00.000Z' }) } catch (e) { delErr = e }
    const tM1 = tombOf(db, 'm1')
    const tM2 = tombOf(db, 'm2')

    // BK-0：夹具自证（否则 BK-2/BK-3 的"区分力"不可证：若两个 id 都没墓碑，两条断言可以同时"绿"而毫无判别力）
    t('BK-0 夹具自证：m1 墓碑命中（source=deletion_jobs）、m2 未命中', !delErr && tM1.deleted === true && tM1.source === 'deletion_jobs' && tM2.deleted === false,
      { cat: 'impl_mismatch', detail: `runDeletion=${delErr ? delErr.message : 'ok'} m1=${JSON.stringify(tM1)} m2=${JSON.stringify(tM2)}` })

    // BK-1a：常态（5 天）
    {
      const a = BK.backupAgeState(ago(5), BK_NOW)
      t('BK-1a 5 天前 → days=5 / expired=false / overAgeWarning=false / reason=null',
        a && a.days === 5 && a.expired === false && a.overAgeWarning === false && a.reason === null,
        { cat: 'impl_mismatch', detail: JSON.stringify(a) })
    }
    // BK-1b / BK-1c：30 天边界（成对：只测一侧会漏掉 ">" 写成 ">=" 或多一天）
    {
      const b = BK.backupAgeState(ago(30), BK_NOW, 30)
      t('BK-1b 恰好 30 天**不**超期（边界不得误判为过期）',
        b && b.days === 30 && b.expired === false && b.overAgeWarning === false && b.reason === null,
        { cat: 'impl_mismatch', detail: JSON.stringify(b) })
      const c = BK.backupAgeState(ago(31), BK_NOW, 30)
      t('BK-1c 31 天 → expired=true / overAgeWarning=true / reason=backup_age_31d_exceeds_30d',
        c && c.days === 31 && c.expired === true && c.overAgeWarning === true && c.reason === 'backup_age_31d_exceeds_30d',
        { cat: 'impl_mismatch', detail: JSON.stringify(c) })
    }
    // BK-1d：单一真源（"看起来一样"不算；同名导出会让按符号查模块的判据取到另一份）
    {
      const src = BK.BACKUP_RETENTION_SOURCE || {}
      t('BK-1d 保留期唯一真源：BACKUP_RETENTION_DAYS == security.BACKUP_RETENTION.defaultDays(30)，备份模块不另存一份',
        BK.BACKUP_RETENTION_DAYS === 30 && SEC.BACKUP_RETENTION?.defaultDays === BK.BACKUP_RETENTION_DAYS
        && src.module === 'security.js' && src.defaultDays === 30 && src.policyVersion === SEC.BACKUP_RETENTION?.policyVersion
        && Object.hasOwn(BK, 'BACKUP_RETENTION') === false,
        { cat: 'impl_mismatch', detail: `DAYS=${JSON.stringify(BK.BACKUP_RETENTION_DAYS)} SOURCE=${JSON.stringify(src)} 备份模块同名导出=${Object.hasOwn(BK, 'BACKUP_RETENTION')}` })
    }
    // BK-1e：缺省参数 == 显式传生效保留期（否则"默认 30 天"之外还藏着一个口径）
    {
      const a = BK.backupAgeState(ago(5), BK_NOW)
      const b = BK.backupAgeState(ago(5), BK_NOW, BK.BACKUP_RETENTION_DAYS)
      t('BK-1e 缺省第三参 == 传 BACKUP_RETENTION_DAYS（默认值不是第二个隐藏口径）',
        JSON.stringify(a) === JSON.stringify(b), { cat: 'impl_mismatch', detail: `${JSON.stringify(a)} vs ${JSON.stringify(b)}` })
    }
    // BK-2：超期 = 整批拒绝（**关键**：m2 没被删，若实现"能恢复就恢复"，restorable 会是 ['m2']）
    {
      const p = BK.planRestore(db, { ids: ['m1', 'm2'], createdAt: ago(40), nowMs: BK_NOW })
      const blockedIds = Array.isArray(p?.blocked) ? p.blocked.map((x) => String(x.id)).sort() : null
      t('BK-2 超期备份（40 天）→ restorable 必须为空（整批拒绝，不得部分恢复未删的 m2）',
        Array.isArray(p?.restorable) && p.restorable.length === 0 && p.expired === true
        && Array.isArray(blockedIds) && blockedIds.join(',') === 'm1,m2'
        && p.blocked.every((x) => String(x.reason) === 'backup_expired'),
        { cat: 'impl_mismatch', detail: JSON.stringify(p) })
    }
    // BK-3：未超期 + 墓碑命中 → blocked（m2 才可恢复；两侧都断言，避免"全 blocked"也算绿）
    {
      const p = BK.planRestore(db, { ids: ['m1', 'm2'], createdAt: ago(5), nowMs: BK_NOW })
      const blocked = Array.isArray(p?.blocked) ? p.blocked : []
      const m1b = blocked.find((x) => String(x.id) === 'm1')
      t('BK-3 未超期但被删的 m1 → blocked 且 reason 以 tombstoned: 开头（m2 才可恢复）',
        p?.expired === false && Array.isArray(p?.restorable) && p.restorable.join(',') === 'm2'
        && blocked.length === 1 && !!m1b && String(m1b.reason).startsWith('tombstoned:')
        && String(m1b.reason) === `tombstoned:${tM1.source}`
        && Array.isArray(p?.warnings) && p.warnings.includes('tombstone_replay_blocked_1'),
        { cat: 'impl_mismatch', detail: JSON.stringify(p) })
    }
    // BK-4a / BK-4b：时间不明 = 保守拒绝（两处入口都要拒，不能只在 backupAgeState 里拒）
    {
      const a = BK.backupAgeState('not-a-time', BK_NOW)
      t("BK-4a 时间不明（'not-a-time'）→ days=null / expired=true / reason=unknown_backup_age",
        a && a.days === null && a.expired === true && a.overAgeWarning === true && a.reason === 'unknown_backup_age',
        { cat: 'impl_mismatch', detail: JSON.stringify(a) })
      const p = BK.planRestore(db, { ids: ['m1', 'm2'], createdAt: 'not-a-time', nowMs: BK_NOW })
      t('BK-4b 时间不明的备份在 planRestore 里也整批拒绝（不得当新备份放行）',
        p?.expired === true && Array.isArray(p?.restorable) && p.restorable.length === 0
        && Array.isArray(p?.blocked) && p.blocked.length === 2,
        { cat: 'impl_mismatch', detail: JSON.stringify(p) })
    }
    // BK-5：纯规划 = 不写库
    // 两个独立检测器，缺一不可：
    //   ① 四张表逐行 dump（抓"把值改掉"）；
    //   ② `total_changes()` 计数（抓"改成同一个值"——dump 看不出来，但确实是写）。
    // 另加检测器自证：同一条计数在**真写一次**之后必须增加，否则"没变化"可能只是计数器不灵。
    // 用**新库**：前面的 BK-2/BK-3/BK-4b 已经在本库里跑过 planRestore，若复用同一个库，
    // 一个"幂等写"（写入与现值相同的 updated_at）会被前几次调用掩盖掉（沙箱实测 M9 曾因此假绿）。
    {
      const fresh = bkFixture()
      let seedErr = null
      try { runDel.fn(fresh, { targetId: 'm1', at: '2026-01-02T00:00:00.000Z' }) } catch (e) { seedErr = e }
      const changesOf = (d) => Number(d.prepare('SELECT total_changes() AS c').get().c)
      const c0 = changesOf(fresh)
      const before = dump(fresh)
      const p1 = BK.planRestore(fresh, { ids: ['m1', 'm2'], createdAt: ago(5), nowMs: BK_NOW })
      const p2 = BK.planRestore(fresh, { ids: ['m1', 'm2'], createdAt: ago(40), nowMs: BK_NOW })
      const replay = BK.replayTombstones(fresh, ['m1', 'm2'])
      const c1 = changesOf(fresh)
      const after = dump(fresh)
      const diff = Object.keys(before).filter((k) => before[k] !== after[k])
      fresh.prepare("UPDATE memories SET updated_at = updated_at WHERE id = 'm2'").run()
      const c2 = changesOf(fresh)
      t('BK-5 planRestore **不得写库**（四表逐行 dump 相同 + total_changes 不变；且检测器自证"真写一次就会变"）',
        !seedErr && diff.length === 0 && c0 === c1 && c2 > c1 && !!p1 && !!p2 && Array.isArray(replay),
        { cat: 'impl_mismatch', detail: `变化的表：${diff.join(',') || '无'} ｜ total_changes ${c0}→${c1}（自证写入后 ${c2}）${seedErr ? ` ｜ 夹具抛错：${seedErr.message}` : ''}` })
    }
    // BK-6：replayTombstones 的集合（双向：m1 在、m2 不在）
    {
      const r = BK.replayTombstones(db, ['m1', 'm2'])
      t('BK-6 replayTombstones 只回被删的 id（m1 在、m2 不在；source 与 tombstoneOf 同源）',
        Array.isArray(r) && r.length === 1 && String(r[0].id) === 'm1' && String(r[0].source) === String(tM1.source),
        { cat: 'impl_mismatch', detail: JSON.stringify(r) })
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
head('§10.5 接线（P0-3）：五条浏览器防护 + 三档鉴权的真实链路（AUT-1…AUT-12）')
{
  const SRV = MODS.get('server.js') || {}
  const SEC = MODS.get('security.js') || {}
  const RC = sym('REASON_CODES') ?? {}
  const PC = sym('PUBLIC_CODES') ?? {}
  const NEED = ['authorizeFull', 'resolveLocalToken', 'isLoopbackTransport', 'createServer', 'listenEphemeral', 'authorize']
  const missingFns = NEED.filter((n) => typeof SRV[n] !== 'function')
  t('AUT-0 接线入口齐备（authorizeFull/resolveLocalToken/isLoopbackTransport/createServer/listenEphemeral/authorize）',
    missingFns.length === 0, { cat: 'impl_missing', detail: `缺：${missingFns.join(',') || '无'}` })

  // ── 夹具：raw http.request（**只有它能改 Host**；fetch 会丢弃 Host → 必假绿）──
  const reqRaw = (port, { method = 'GET', headers = {}, pathName = '/api/diag/boot' } = {}) => new Promise((resolve) => {
    let done = false
    const fin = (v) => { if (!done) { done = true; resolve(v) } }
    let req = null
    try {
      req = http.request({ host: '127.0.0.1', port, method, path: pathName, headers: { ...headers, connection: 'close' }, agent: false }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let body = null
          try { body = JSON.parse(text) } catch { body = null }
          fin({ status: res.statusCode, headers: res.headers, text, body })
        })
      })
    } catch (e) { return fin({ status: null, headers: {}, text: '', body: null, err: e.message }) }
    req.on('error', (e) => fin({ status: null, headers: {}, text: '', body: null, err: e.message }))
    req.setTimeout(8000, () => { try { req.destroy() } catch {} ; fin({ status: null, headers: {}, text: '', body: null, err: 'timeout' }) })
    req.end()
  })
  // 空 Host / 无 Host 只能靠**逐字节**写（http.request 会把空 Host 头"修好"，测不出来）
  // 末尾统一补 `Connection: close`：只为让"响应结束"可观测（否则 keep-alive 要等到超时），不影响 Host/Origin 语义。
  const reqWire = (port, headText) => new Promise((resolve) => {
    let done = false
    let timer = null
    const fin = (v) => { if (!done) { done = true; try { clearTimeout(timer) } catch { /* 忽略 */ } resolve(v) } }
    const parse = () => {
      const m = buf.match(/^HTTP\/1\.[01] (\d{3})/)
      const i = buf.indexOf('\r\n\r\n')
      let body = null
      try { body = JSON.parse(buf.slice(i + 4)) } catch { body = null }
      return { status: m ? Number(m[1]) : null, text: buf, body }
    }
    const sock = net.connect({ host: '127.0.0.1', port }, () => sock.write(`${headText}\r\nConnection: close\r\n\r\n`))
    let buf = ''
    sock.setEncoding('utf8')
    sock.on('data', (c) => { buf += c })
    sock.on('end', () => { if (buf.includes('\r\n\r\n')) fin(parse()) })
    sock.on('close', () => fin(parse()))
    sock.on('error', () => fin({ status: null, text: buf, body: null }))
    timer = setTimeout(() => { try { sock.destroy() } catch { /* 忽略 */ } fin(parse()) }, 8000)
  })
  const DDLTEXT = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
  const mkDb = () => { const d = new DatabaseSync(':memory:'); d.exec(DDLTEXT); return d }
  const hardClose = async (s) => {
    try { s.server.closeAllConnections?.() } catch { /* 忽略 */ }
    await new Promise((r) => { try { s.server.close(() => r()) } catch { r() } })
  }
  const withSrvOf = async (mod, opts, fn) => {
    if (typeof mod?.listenEphemeral !== 'function') return null
    let s = null
    // 端口偶发占用不应当成"实现不符"：失败重试一次（判据只认行为，不认运气）
    for (let attempt = 0; attempt < 2 && !s; attempt += 1) {
      try { s = await mod.listenEphemeral(opts) } catch (e) { if (attempt === 1) return { __listenErr: e.message } }
    }
    try { return await fn(s.server.address().port, s) } finally { await hardClose(s) }
  }
  const withSrv = (opts, fn) => withSrvOf(SRV, opts, fn)
  const isOk = (r) => r && r.status === 200 && r.body?.ok === true
  const is403 = (r) => r && r.status === 403 && r.body?.ok === false
  const fmt = (r) => (r ? (r.err ? `ERR:${r.err}` : `${r.status}/${r.body?.error?.reason_code ?? (r.body?.ok === true ? 'ok' : '?')}`) : 'null')

  // ── AUT-1 Host 白名单（§10.5「只接受 127.0.0.1[:port] / localhost[:port]，防 DNS rebinding」）──
  // 用 token:null：配了令牌时"缺令牌"先于 Host 判（401），会把 Host 缺陷盖成 401 → 假绿。
  {
    const r = await withSrv({ db: mkDb(), nowMs: 0, token: null }, async (port) => {
      const P = `:${port}`
      const allow = [`127.0.0.1${P}`, `localhost${P}`, 'localhost', '127.0.0.1', `LOCALHOST${P}`]
      const deny = ['evil.com', 'evil.com:80', '10.0.0.5:8080', `127.0.0.1.evil.com${P}`, '127.0.0.1.evil.com', `127.1${P}`, '0x7f.0.0.1']
      const a = []
      for (const h of allow) a.push([h, await reqRaw(port, { headers: { Host: h } })])
      const d = []
      for (const h of deny) d.push([h, await reqRaw(port, { headers: { Host: h } })])
      const emptyHost = await reqWire(port, `GET /api/diag/boot HTTP/1.1\r\nHost: `)
      const noHost = await reqWire(port, 'GET /api/diag/boot HTTP/1.1')
      return { a, d, emptyHost, noHost }
    })
    if (!r) { t('AUT-1 夹具不可用（listenEphemeral 缺失）', false, { cat: 'impl_missing' }) } else if (r.__listenErr) {
      t('AUT-1 夹具不可用（listen 失败）', false, { cat: 'impl_missing', detail: r.__listenErr })
    } else {
      const badAllow = r.a.filter(([, x]) => !isOk(x)).map(([h, x]) => `${h}→${fmt(x)}`)
      t('AUT-1a 合法 Host 五种形态全部 200（127.0.0.1[:port] / localhost[:port] / LOCALHOST）', badAllow.length === 0,
        { cat: 'impl_mismatch', detail: badAllow.join(' ｜ ') })
      const badDeny = r.d.filter(([, x]) => !is403(x)).map(([h, x]) => `${h}→${fmt(x)}`)
      t('AUT-1b 非法 Host 七种形态全部 403（evil.com / evil.com:80 / 10.0.0.5:8080 / 127.0.0.1.evil.com[:port] / 127.1 / 0x7f.0.0.1）',
        badDeny.length === 0, { cat: 'impl_mismatch', detail: badDeny.join(' ｜ ') })
      const rb = r.d.filter(([h]) => h.startsWith('127.0.0.1.evil.com'))
      t('AUT-1c DNS rebinding 判别点单独锁：Host=127.0.0.1.evil.com[:port] 必须 403（不得因"以 127.0.0.1 开头"放行）',
        rb.length === 2 && rb.every(([, x]) => is403(x)), { cat: 'impl_mismatch', detail: rb.map(([h, x]) => `${h}→${fmt(x)}`).join(' ｜ ') })
      t('AUT-1d 空 Host（线上字节 `Host: `）→ 403（fail-closed，不得回退成 localhost 放行）',
        is403(r.emptyHost), { cat: 'impl_mismatch', detail: fmt(r.emptyHost) })
      t('AUT-1e 完全无 Host 头 → 不得 200（HTTP/1.1 缺 Host 由解析器/守卫拒掉，400 或 403 均可）',
        r.noHost.status !== 200, { cat: 'impl_mismatch', detail: fmt(r.noHost) })
    }
  }

  // ── AUT-2 Origin 白名单（§10.5「对带 Origin 的请求做白名单；不在白名单 → 拒绝」）──
  {
    const r = await withSrv({ db: mkDb(), nowMs: 0, token: null }, async (port) => {
      const O = `http://127.0.0.1:${port}`
      const same = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: O } })
      const none = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } })
      const cross = []
      for (const o of ['https://evil.com', 'null', 'file://', 'http://evil.example']) {
        cross.push([o, await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: o } })])
      }
      // 子串命中绕过（Origin 里只要含 host 本体就放行 → 跨站可绕）
      const bypass = []
      for (const o of ['https://127.0.0.1.evil.com', 'http://127.0.0.1@evil.com', 'https://evil.com/?x=127.0.0.1']) {
        bypass.push([o, await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: o } })])
      }
      const hostLocal = await reqRaw(port, { headers: { Host: `localhost:${port}`, Origin: 'https://localhost.evil.com' } })
      const hostLocalOk = await reqRaw(port, { headers: { Host: `localhost:${port}`, Origin: `http://localhost:${port}` } })
      return { same, none, cross, bypass, hostLocal, hostLocalOk }
    })
    if (!r || r.__listenErr) { t('AUT-2 夹具不可用', false, { cat: 'impl_missing', detail: String(r && r.__listenErr) }) } else {
      t('AUT-2a 同源 Origin → 200；完全不带 Origin → 200（非浏览器调用不受 Origin 白名单误伤）',
        isOk(r.same) && isOk(r.none), { cat: 'impl_mismatch', detail: `同源=${fmt(r.same)} 无Origin=${fmt(r.none)}` })
      const badCross = r.cross.filter(([, x]) => !is403(x)).map(([o, x]) => `${o}→${fmt(x)}`)
      t('AUT-2b 跨站 Origin 四种（evil.com / null / file:// / evil.example）全部 403', badCross.length === 0,
        { cat: 'impl_mismatch', detail: badCross.join(' ｜ ') })
      const badBypass = r.bypass.filter(([, x]) => !is403(x)).map(([o, x]) => `${o}→${fmt(x)}`)
      if (r.hostLocal.status !== 403) badBypass.push(`https://localhost.evil.com(Host=localhost)→${fmt(r.hostLocal)}`)
      t('AUT-2c Origin 白名单不得被"子串含 host"绕过：127.0.0.1.evil.com / 127.0.0.1@evil.com / 含 127.0.0.1 的路径 / localhost.evil.com 全必须 403',
        badBypass.length === 0, { cat: 'impl_mismatch', detail: `放行了：${badBypass.join(' ｜ ')}（security.authorize 用 String(origin).includes(host) 判同源）` })
      t('AUT-2d 反向对照：Host=localhost 时同源 http://localhost:port → 200（2c 的拒绝不是因为"一律拒 Origin"）',
        isOk(r.hostLocalOk), { cat: 'impl_mismatch', detail: fmt(r.hostLocalOk) })
    }
    const r2 = await withSrv({ db: mkDb(), nowMs: 0, token: null, allowedOrigins: ['https://ok.example'] }, async (port) => {
      const ok = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: 'https://ok.example' } })
      const bad = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: 'https://bad.example' } })
      return { ok, bad }
    })
    if (r2 && !r2.__listenErr) {
      t('AUT-2e 显式 allowedOrigins 生效：白名单内 → 200，名单外 → 403', isOk(r2.ok) && is403(r2.bad),
        { cat: 'impl_mismatch', detail: `ok=${fmt(r2.ok)} bad=${fmt(r2.bad)}` })
    } else t('AUT-2e 显式 allowedOrigins 生效：白名单内 → 200，名单外 → 403', false, { cat: 'impl_missing' })
  }

  // ── AUT-3 CORS 不得 `*`（§10.5「不得用 * 开放写接口；默认不返回跨域许可」）──
  {
    const all = []
    const r = await withSrv({ db: mkDb(), nowMs: 0, token: null }, async (port) => {
      const O = `http://127.0.0.1:${port}`
      all.push(['200 无 Origin', await reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } })])
      all.push(['200 同源 Origin', await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: O } })])
      all.push(['403 错 Host', await reqRaw(port, { headers: { Host: 'evil.com' } })])
      all.push(['403 错 Origin', await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.com' } })])
      all.push(['404', await reqRaw(port, { pathName: '/api/nope', headers: { Host: `127.0.0.1:${port}` } })])
      all.push(['405 POST', await reqRaw(port, { method: 'POST', headers: { Host: `127.0.0.1:${port}` } })])
      all.push(['405 OPTIONS', await reqRaw(port, { method: 'OPTIONS', headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.com' } })])
      return all
    })
    const withTok = await withSrv({ db: mkDb(), nowMs: 0, token: 'tk1' }, async (port) => reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } }))
    if (withTok) all.push(['401 无令牌', withTok])
    const r3 = await withSrv({ db: mkDb(), nowMs: 0, token: null, allowedOrigins: ['https://ok.example'] },
      async (port) => reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: 'https://ok.example' } }))
    if (r3) all.push(['200 白名单 Origin', r3])
    if (!r) { t('AUT-3 夹具不可用', false, { cat: 'impl_missing' }) } else {
      const acao = (x) => x?.headers?.['access-control-allow-origin']
      const star = all.filter(([, x]) => String(acao(x) ?? '') === '*' || String(acao(x) ?? '').includes('*')).map(([k, x]) => `${k}→${acao(x)}`)
      t('AUT-3a 任何响应（200/401/403/404/405）都不得出现 access-control-allow-origin 含 `*`', star.length === 0,
        { cat: 'impl_mismatch', detail: star.join(' ｜ ') })
      const present = all.filter(([, x]) => acao(x) !== undefined).map(([k, x]) => `${k}→${acao(x)}`)
      t('AUT-3b 默认不返回跨域许可：所有上述响应的 ACAO 头都不存在（含同源请求；理想形态）', present.length === 0,
        { cat: 'impl_mismatch', detail: `出现了 ACAO：${present.join(' ｜ ')}` })
      const cred = all.filter(([, x]) => String(x?.headers?.['access-control-allow-credentials'] ?? '') === 'true'
        && String(acao(x) ?? '') === '*').map(([k]) => k)
      t('AUT-3c 不得出现 "ACAO: *  +  allow-credentials: true" 组合', cred.length === 0, { cat: 'impl_mismatch', detail: cred.join(',') })
      const methods = all.filter(([, x]) => x?.headers?.['access-control-allow-methods'] !== undefined).map(([k]) => k)
      t('AUT-3d 不得声明 access-control-allow-methods（声明了就等于宣告跨域写入口）', methods.length === 0,
        { cat: 'impl_mismatch', detail: methods.join(',') })
    }
  }

  // ── AUT-4 OPTIONS 预检（不得被当成跨域放行信号）──
  {
    const r = await withSrv({ db: mkDb(), nowMs: 0, token: null }, async (port) => {
      const pre = await reqRaw(port, {
        method: 'OPTIONS',
        headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.com', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' },
      })
      const preSame = await reqRaw(port, { method: 'OPTIONS', headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` } })
      const preNoOrigin = await reqWire(port, `OPTIONS /api/diag/boot HTTP/1.1\r\nHost: 127.0.0.1:${port}`)
      return { pre, preSame, preNoOrigin }
    })
    if (!r || r.__listenErr) { t('AUT-4 夹具不可用', false, { cat: 'impl_missing' }) } else {
      t('AUT-4a OPTIONS → 405（不得 200/204；预检绝不能被当成放行信号）',
        r.pre.status === 405 && r.preSame.status === 405 && r.preNoOrigin.status === 405,
        { cat: 'impl_mismatch', detail: `跨站=${fmt(r.pre)} 同源=${fmt(r.preSame)} 无Origin=${fmt(r.preNoOrigin)}` })
      const acao = [r.pre, r.preSame, r.preNoOrigin].map((x) => x?.headers?.['access-control-allow-origin'])
      t('AUT-4b OPTIONS 响应不得带 ACAO / ACAM / allow-credentials（任何形态都不行）',
        acao.every((v) => v === undefined)
        && [r.pre, r.preSame, r.preNoOrigin].every((x) => x?.headers?.['access-control-allow-methods'] === undefined)
        && [r.pre, r.preSame, r.preNoOrigin].every((x) => x?.headers?.['access-control-allow-credentials'] === undefined),
        { cat: 'impl_mismatch', detail: JSON.stringify(acao) })
      t('AUT-4c OPTIONS 的拒信是 §9.3 信封（有 code/reason_code/retryable，不是空体）',
        !!r.pre.body?.error && typeof r.pre.body.error.code === 'string' && Object.hasOwn(PC, r.pre.body.error.code)
        && typeof r.pre.body.error.retryable === 'boolean',
        { cat: 'impl_mismatch', detail: JSON.stringify(r.pre.body?.error) })
    }
  }

  // ── AUT-5 CSRF（有副作用方法必须有第二道；本服务只挂 GET，所以对判定入口做单测）──
  {
    const af = (req, opt) => { try { return SRV.authorizeFull ? SRV.authorizeFull(req, opt) : { __missing: true } } catch (e) { return { __threw: e.message } } }
    const H = '127.0.0.1:55999'
    const O = 'http://127.0.0.1:55999'
    const mk = (over = {}) => ({ method: 'GET', headers: { host: H }, socket: { remoteAddress: '127.0.0.1' }, ...over })
    const withOrigin = (extra = {}) => mk({ method: 'POST', headers: { host: H, origin: O, ...extra } })
    const base = af(withOrigin({ 'x-csrf-token': 'c1' }), { token: null })
    const noCsrf = af(withOrigin(), { token: null })
    const tokNoCsrf = af(mk({ method: 'POST', headers: { host: H, authorization: 'Bearer tk1' } }), { token: 'tk1' })
    const tokCsrf = af(mk({ method: 'POST', headers: { host: H, authorization: 'Bearer tk1', 'x-csrf-token': 'c1' } }), { token: 'tk1' })
    const getNoCsrf = af(mk({ method: 'GET', headers: { host: H, origin: O } }), { token: null })
    const others = ['PUT', 'PATCH', 'DELETE'].map((m) => [m, af(mk({ method: m, headers: { host: H, origin: O } }), { token: null })])
    const xsrf = af(withOrigin({ 'x-xsrf-token': 'c1' }), { token: null })
    const emptyCsrf = af(withOrigin({ 'x-csrf-token': '' }), { token: null })
    t('AUT-5a 基线：development_local + 同源 Origin + 有副作用 POST + CSRF 头 → 允许', base?.ok === true,
      { cat: 'impl_mismatch', detail: JSON.stringify(base) })
    t('AUT-5b 有副作用 POST 缺 CSRF 第二道 → 拒（令牌不能替代 CSRF）', noCsrf?.ok === false,
      { cat: 'impl_mismatch', detail: JSON.stringify(noCsrf) })
    t('AUT-5c 配了令牌 + 正确 Bearer 的 POST，缺 CSRF → 仍必须拒（否则"带令牌就能被跨站写"）',
      tokNoCsrf?.ok === false, { cat: 'impl_mismatch', detail: JSON.stringify(tokNoCsrf) })
    t('AUT-5d 反向对照：配令牌 + 正确 Bearer + CSRF 头 → 允许（5c 的拒绝不是"一律拒 POST"）', tokCsrf?.ok === true,
      { cat: 'impl_mismatch', detail: JSON.stringify(tokCsrf) })
    t('AUT-5e 只读 GET 带同源 Origin 且无 CSRF → 允许（不得把只读请求也当副作用）', getNoCsrf?.ok === true,
      { cat: 'impl_mismatch', detail: JSON.stringify(getNoCsrf) })
    const badOthers = others.filter(([, v]) => v?.ok !== false).map(([m, v]) => `${m}→${JSON.stringify(v).slice(0, 60)}`)
    t('AUT-5f 副作用方法集 PUT/PATCH/DELETE 缺 CSRF 也全拒（不得只防 POST）', badOthers.length === 0,
      { cat: 'impl_mismatch', detail: badOthers.join(' ｜ ') })
    t('AUT-5g 冒充不算数：x-xsrf-token / 空 x-csrf-token 都不满足第二道', xsrf?.ok === false && emptyCsrf?.ok === false,
      { cat: 'impl_mismatch', detail: `xsrf=${JSON.stringify(xsrf)} empty=${JSON.stringify(emptyCsrf)}` })
    const viaOld = (() => { try { return SRV.authorize(withOrigin(), { token: null }) } catch (e) { return { __threw: e.message } } })()
    t('AUT-5h 旧签名 authorize(req,{token}) 与 authorizeFull 同一判定（POST 缺 CSRF 同样拒）', viaOld?.ok === false,
      { cat: 'impl_mismatch', detail: JSON.stringify(viaOld) })
  }

  // ── AUT-6 本地令牌优先级（§10.5 ⑤ dataDir/approval-token.txt 优先）──
  {
    const RL = SRV.resolveLocalToken
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aut6-'))
    try {
      const p = path.join(dir, 'approval-token.txt')
      fs.writeFileSync(p, '  file-token-9  \n')
      const fileWin = RL ? RL({ dataDir: dir, env: { PERSONAL_MEMORY_TOKEN: 'env-token' } }) : { __missing: true }
      t('AUT-6a 文件优先：approval-token.txt 存在时返回文件值（去空白），source 指向该文件',
        String(fileWin?.token ?? '') === 'file-token-9' && /approval-token\.txt/.test(String(fileWin?.source ?? ''))
        && String(fileWin?.path ?? '').replace(/\\/g, '/').endsWith('approval-token.txt'),
        { cat: 'impl_mismatch', detail: JSON.stringify(fileWin) })
      fs.unlinkSync(p)
      const envOnly = RL ? RL({ dataDir: dir, env: { PERSONAL_MEMORY_TOKEN: 'env-token' } }) : { __missing: true }
      t('AUT-6b 删文件后回落到环境变量（source 指向 env）',
        String(envOnly?.token ?? '') === 'env-token' && /env|PERSONAL_MEMORY_TOKEN/i.test(String(envOnly?.source ?? '')),
        { cat: 'impl_mismatch', detail: JSON.stringify(envOnly) })
      const none = RL ? RL({ dataDir: dir, env: {} }) : { __missing: true }
      t('AUT-6c 两者都没有 → token 为 null（不得返回空串/占位值冒充令牌）',
        none?.token === null, { cat: 'impl_mismatch', detail: JSON.stringify(none) })
      fs.writeFileSync(p, '   \n')
      const blank = RL ? RL({ dataDir: dir, env: { PERSONAL_MEMORY_TOKEN: 'env-token' } }) : { __missing: true }
      t('AUT-6d 文件只有空白 → 视为无令牌并回落 env（不得把空串当令牌：那等于"人人都有令牌"）',
        String(blank?.token ?? '') === 'env-token', { cat: 'impl_mismatch', detail: JSON.stringify(blank) })
      fs.unlinkSync(p)
      fs.writeFileSync(p, 'from-file')
      const integ = await withSrv({ db: mkDb(), nowMs: 0, dataDir: dir, env: { PERSONAL_MEMORY_TOKEN: 'env-token' } }, async (port) => {
        const noneTok = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } })
        const fileTok = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, authorization: 'Bearer from-file' } })
        const envTok = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, authorization: 'Bearer env-token' } })
        return { noneTok, fileTok, envTok }
      })
      t('AUT-6e 接线：createServer({dataDir}) 真的用文件里的令牌（无令牌 401 / 文件令牌 200 / env 令牌 401）',
        !!integ && !integ.__listenErr && integ.noneTok.status === 401 && integ.fileTok.status === 200 && integ.envTok.status === 401,
        { cat: 'impl_mismatch', detail: integ && !integ.__listenErr ? `无=${fmt(integ.noneTok)} 文件令牌=${fmt(integ.fileTok)} env令牌=${fmt(integ.envTok)}` : JSON.stringify(integ) })
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* 忽略 */ } }
  }

  // ── AUT-7 令牌必带（401 而不是 403；不得泄漏令牌值）──
  {
    const TK = 'tk_secret_value_7'
    const r = await withSrv({ db: mkDb(), nowMs: 0, token: TK }, async (port) => {
      const H = { Host: `127.0.0.1:${port}` }
      return {
        none: await reqRaw(port, { headers: H }),
        wrong: await reqRaw(port, { headers: { ...H, authorization: 'Bearer nope' } }),
        good: await reqRaw(port, { headers: { ...H, authorization: `Bearer ${TK}` } }),
        lower: await reqRaw(port, { headers: { ...H, authorization: `bearer ${TK}` } }),
      }
    })
    if (!r || r.__listenErr) { t('AUT-7 夹具不可用', false, { cat: 'impl_missing' }) } else {
      const e = r.none.body?.error ?? {}
      t('AUT-7a 无令牌 → 401，信封 POLICY_DENIED / PRIVACY_DENIED / retryable=false',
        r.none.status === 401 && e.code === 'POLICY_DENIED' && e.reason_code === 'PRIVACY_DENIED' && e.retryable === false,
        { cat: 'impl_mismatch', detail: `${r.none.status} ${JSON.stringify(e)}` })
      t('AUT-7b 错令牌 → 401（不得 403，也不得 200）', r.wrong.status === 401, { cat: 'impl_mismatch', detail: fmt(r.wrong) })
      t('AUT-7c 正确 Bearer → 200 且返回 diag 体', isOk(r.good) && Array.isArray(r.good.body?.body?.checks),
        { cat: 'impl_mismatch', detail: `${fmt(r.good)} checks=${Array.isArray(r.good.body?.body?.checks) ? r.good.body.body.checks.length : '—'}` })
      t('AUT-7d 401 响应体不得回显期望令牌值（也不得回显所提供的错令牌）',
        !String(r.none.text).includes(TK) && !String(r.wrong.text).includes('nope') && !String(r.wrong.text).includes(TK),
        { cat: 'impl_mismatch', detail: String(r.none.text).slice(0, 200) })
      t('AUT-7e Bearer 方案大小写不敏感（RFC 7235：scheme 大小写无关）', isOk(r.lower), { cat: 'impl_mismatch', detail: fmt(r.lower) })
    }
  }

  // ── AUT-8 令牌可越过传输层（令牌比"必须回环"更强），但不得越过 Host/Origin ──
  {
    const AF = SRV.authorizeFull
    const req = (over = {}) => ({ method: 'GET', headers: { host: '127.0.0.1:1', ...(over.headers ?? {}) }, socket: { remoteAddress: '127.0.0.1' }, ...over })
    const remote = { remoteAddress: '10.0.0.5' }
    const noTokRemoteNoCfg = AF ? AF(req({ socket: remote }), { token: null }) : { __missing: true }
    const noTokRemoteCfg = AF ? AF(req({ socket: remote }), { token: 'tk' }) : { __missing: true }
    const withTokRemote = AF ? AF(req({ headers: { authorization: 'Bearer tk' }, socket: remote }), { token: 'tk' }) : { __missing: true }
    const withTokRemoteBadHost = AF ? AF(req({ headers: { authorization: 'Bearer tk', host: 'evil.com' }, socket: remote }), { token: 'tk' }) : { __missing: true }
    const loopLocal = AF ? AF(req(), { token: null }) : { __missing: true }
    t('AUT-8a 非回环 + 未配令牌 + 无令牌 → 拒，reason=TOKEN_REQUIRED，guards 含 transport',
      noTokRemoteNoCfg?.ok === false && String(noTokRemoteNoCfg?.reason) === 'TOKEN_REQUIRED'
      && Array.isArray(noTokRemoteNoCfg?.guards) && noTokRemoteNoCfg.guards.includes('transport'),
      { cat: 'impl_mismatch', detail: JSON.stringify(noTokRemoteNoCfg) })
    t('AUT-8b 非回环 + 配了令牌 + 无令牌 → 拒（reason ∈ {AUTH_TOKEN_MISSING, TOKEN_REQUIRED}，不得放行）',
      noTokRemoteCfg?.ok === false && ['AUTH_TOKEN_MISSING', 'TOKEN_REQUIRED'].includes(String(noTokRemoteCfg?.reason)),
      { cat: 'impl_mismatch', detail: JSON.stringify(noTokRemoteCfg) })
    t('AUT-8c 非回环 + 正确 Bearer → 放行（令牌越过"传输层必须回环"），via=token',
      withTokRemote?.ok === true && String(withTokRemote?.via) === 'token', { cat: 'impl_mismatch', detail: JSON.stringify(withTokRemote) })
    t('AUT-8d 令牌**不得**越过 Host 校验：非回环 + 正确 Bearer + Host=evil.com → 仍拒',
      withTokRemoteBadHost?.ok === false, { cat: 'impl_mismatch', detail: JSON.stringify(withTokRemoteBadHost) })
    t('AUT-8e 反向对照：回环 + 未配令牌 + 无令牌 → 放行（8a 的拒绝不是"一律拒"）', loopLocal?.ok === true,
      { cat: 'impl_mismatch', detail: JSON.stringify(loopLocal) })
    const LB = SRV.isLoopbackTransport
    const lb = (a) => (LB ? LB({ socket: { remoteAddress: a } }) : null)
    const yes = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    const no = ['10.0.0.5', '192.168.1.2', '::ffff:10.0.0.5']
    t('AUT-8f isLoopbackTransport 矩阵：IPv4/IPv6 回环 true，私网/公网 false（逐条）',
      yes.every((a) => lb(a) === true) && no.every((a) => lb(a) === false),
      { cat: 'impl_mismatch', detail: `true 侧=${yes.map((a) => `${a}:${lb(a)}`).join(',')} false 侧=${no.map((a) => `${a}:${lb(a)}`).join(',')}` })
  }

  // ── AUT-9 三档 profile（§10.5 表）──
  {
    const AF = SRV.authorizeFull
    const req = (over = {}) => ({ method: 'GET', headers: { host: '127.0.0.1:1', ...(over.headers ?? {}) }, socket: { remoteAddress: '127.0.0.1' }, ...over })
    const dev = AF ? AF(req(), { token: null, profile: 'development_local' }) : { __missing: true }
    const sec = AF ? AF(req(), { token: null, profile: 'single_user_secure' }) : { __missing: true }
    const rem = AF ? AF(req(), { token: null, profile: 'remote_or_multi_user' }) : { __missing: true }
    const secTok = AF ? AF(req({ headers: { authorization: 'Bearer tk' } }), { token: 'tk', profile: 'single_user_secure' }) : { __missing: true }
    const remTok = AF ? AF(req({ headers: { authorization: 'Bearer tk' } }), { token: 'tk', profile: 'remote_or_multi_user' }) : { __missing: true }
    const unknown = AF ? AF(req(), { token: null, profile: 'no_such_profile' }) : { __missing: true }
    t('AUT-9a development_local + 无令牌 → 放行（默认关）', dev?.ok === true, { cat: 'impl_mismatch', detail: JSON.stringify(dev) })
    t('AUT-9b single_user_secure / remote_or_multi_user + 无令牌 → 拒，reason=AUTH_TOKEN_MISSING',
      sec?.ok === false && rem?.ok === false && String(sec?.reason) === 'AUTH_TOKEN_MISSING' && String(rem?.reason) === 'AUTH_TOKEN_MISSING',
      { cat: 'impl_mismatch', detail: `secure=${JSON.stringify(sec)} remote=${JSON.stringify(rem)}` })
    t('AUT-9c 反向对照：两档 + 正确令牌 → 放行（9b 的拒绝不是"高两档一律拒"）',
      secTok?.ok === true && remTok?.ok === true, { cat: 'impl_mismatch', detail: `secure=${JSON.stringify(secTok)} remote=${JSON.stringify(remTok)}` })
    t('AUT-9d 未知 profile → 拒，且 code/reason 均属已登记目录（FIELD_OUT_OF_RANGE / VALIDATION_ERROR）',
      unknown?.ok === false && String(unknown?.code) === 'VALIDATION_ERROR' && String(unknown?.reason) === 'FIELD_OUT_OF_RANGE'
      && Object.hasOwn(RC, String(unknown?.reason)) && Object.hasOwn(PC, String(unknown?.code)),
      { cat: 'impl_mismatch', detail: JSON.stringify(unknown) })
    const apA = SRV.AUTH_PROFILES
    const apB = SEC.AUTH_PROFILES
    t('AUT-9e server.js 与 security.js 的 AUTH_PROFILES 同源（键集一致，不得各写一份）',
      !!apA && !!apB && JSON.stringify(Object.keys(apA).sort()) === JSON.stringify(Object.keys(apB).sort()),
      { cat: 'impl_mismatch', detail: `${JSON.stringify(Object.keys(apA ?? {}))} vs ${JSON.stringify(Object.keys(apB ?? {}))}` })
  }

  // ── AUT-10 鉴权失败不得写库（§10.5 [规范]）──
  {
    const db = mkDb()
    const TABLES = ['memories', 'quarantine', 'audit_logs', 'outbox']
    const j = (v) => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x))
    const dumpOf = (d) => Object.fromEntries(TABLES.map((tb) => [tb, j(d.prepare(`SELECT * FROM ${tb}`).all())]))
    const changesOf = (d) => Number(d.prepare('SELECT total_changes() AS c').get().c)
    const before = dumpOf(db)
    const c0 = changesOf(db)
    const seen = []
    const rNull = await withSrv({ db, nowMs: 0, token: null }, async (port) => {
      const H = { Host: `127.0.0.1:${port}` }
      seen.push(['错 Host', await reqRaw(port, { headers: { Host: 'evil.com' } })])
      seen.push(['错 Origin', await reqRaw(port, { headers: { ...H, Origin: 'https://evil.com' } })])
      seen.push(['404 路径', await reqRaw(port, { pathName: '/api/nope', headers: H })])
      seen.push(['405 方法', await reqRaw(port, { method: 'POST', headers: H })])
      seen.push(['405 OPTIONS', await reqRaw(port, { method: 'OPTIONS', headers: { ...H, Origin: 'https://evil.com' } })])
      return seen
    })
    const rTok = await withSrv({ db, nowMs: 0, token: 'tk1' }, async (port) => {
      const bad = await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, authorization: 'Bearer wrong' } })
      seen.push(['401 错令牌', bad])
      return bad
    })
    const after = dumpOf(db)
    const c1 = changesOf(db)
    const changed = TABLES.filter((tb) => before[tb] !== after[tb])
    const statuses = seen.map(([k, x]) => `${k}:${x?.status}`).join(' ')
    if (!rNull || !rTok) { t('AUT-10 夹具不可用', false, { cat: 'impl_missing' }) } else {
      t('AUT-10a 被拒请求（错 Host / 错 Origin / 404 / 405×2 / 401 错令牌）后四表逐行 dump 完全不变',
        changed.length === 0 && seen.every(([, x]) => x?.status >= 400),
        { cat: 'impl_mismatch', detail: `变化表=${changed.join(',') || '无'} ｜ ${statuses}` })
      t('AUT-10b 连接级 total_changes 全程不增（抓"写回同一个值"这类 dump 看不出的写）', c0 === c1,
        { cat: 'impl_mismatch', detail: `${c0}→${c1}` })
      t('AUT-10c 成功请求（GET /api/diag/boot）也不写库（只读诊断不得产生副作用）',
        (() => { const d2 = dumpOf(db); return TABLES.every((tb) => d2[tb] === after[tb]) })(),
        { cat: 'impl_mismatch' })
      // 检测器自证：**真的写一次，四张表都必须被看见**
      db.prepare("INSERT INTO memories (id,memory_type,gist,status,created_at) VALUES ('aut10','semantic','g','active','2026-01-01T00:00:00Z')").run()
      db.prepare("INSERT INTO quarantine (id,reason,payload_hash,raw_path,chars,created_at) VALUES ('q-aut10','x','h','p',1,'2026-01-01T00:00:00Z')").run()
      db.prepare("INSERT INTO audit_logs (at,action,target_type,target_id) VALUES ('2026-01-01T00:00:00Z','aut10','memory','aut10')").run()
      db.prepare("INSERT INTO outbox (id,type,payload,created_at) VALUES ('ob-aut10','turn.ended','{}','2026-01-01T00:00:00Z')").run()
      const after2 = dumpOf(db)
      const moved = TABLES.filter((tb) => after2[tb] !== after[tb])
      t('AUT-10d 检测器自证：手工各插 1 行后四张表的 dump **都**会变（说明 10a 的"不变"不是检测器失灵）',
        moved.length === 4 && changesOf(db) > c1, { cat: 'impl_mismatch', detail: `只变了 ${moved.join(',') || '无'}` })
    }
  }

  // ── AUT-11 单一判定入口（security.authorize 必须真被调用，且不得另写一份）──
  {
    const src = fs.readFileSync(path.join(CORE, 'server.js'), 'utf8')
    const importHit = src.includes("from './security.js'") || /from\s+['"]\.\/security\.js['"]/.test(src)
    const callIdx = src.indexOf('authorizeRequestCore(')
    const call = callIdx >= 0 ? src.slice(callIdx, callIdx + 700) : ''
    const callHasFields = /host:/.test(call) && /origin:/.test(call) && /method:/.test(call) && /profile/.test(call)
    t('AUT-11a 静态：server.js 导入 security.js 且**真的调用**判定入口，并把 host/origin/method/profile 传进去',
      importHit && callIdx >= 0 && callHasFields,
      { cat: 'impl_mismatch', detail: `import=${importHit} 调用点=${callIdx} 传参齐全=${callHasFields}` })
    // 自写令牌比较：把 `=== null` / `=== undefined` / `=== ''` / `=== 数字` 这类"判空"先抠掉，剩下算自写比较
    const cmpRe = /(===|!==|(?<![=!<>])(?:==|!=)(?!=))/
    const tokRe = /(?:\bprovidedToken\b|\bexpectedToken\b|\bresolved\b|\bbearerOf\b|\btoken\b|\bToken\b)/
    const cmpLines = src.split('\n').map((l, i) => [i + 1, l])
      .filter(([, l]) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .map(([n, l]) => [n, l.replace(/(===|!==|==|!=)\s*(null|undefined|''|""|\d+)/g, ' CMP_NULL ')])
      .filter(([, l]) => cmpRe.test(l) && tokRe.test(l))
    t('AUT-11b 静态：server.js 不得自写令牌比较（令牌判定只许在 security.js；此处把判空比较排除后仍应无命中）',
      cmpLines.length === 0,
      { cat: 'impl_mismatch', detail: cmpLines.map(([n, l]) => `L${n}: ${l.trim()}`).join(' ｜ ') })

    // 动态反向验证：把 security.authorize 换成 `()=>({ok:true})` 的桩 → 被拒用例必须变绿
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aut11-'))
    let STUB = null
    let wiring = []
    try {
      const urlOf = (f) => pathToFileURL(path.join(CORE, f)).href
      let patched = src
      for (const f of ['errors.js', 'assembly.js', 'route-diag.js']) {
        const from = `from './${f}'`
        if (!patched.includes(from)) wiring.push(f)
        patched = patched.split(from).join(`from '${urlOf(f)}'`)
      }
      const stubPath = path.join(tmp, 'security-stub.mjs')
      const secFrom = "from './security.js'"
      if (!patched.includes(secFrom)) wiring.push('security.js')
      patched = patched.split(secFrom).join(`from '${pathToFileURL(stubPath).href}'`)
      fs.writeFileSync(path.join(tmp, 'server-stub.mjs'), patched, 'utf8')
      // 桩模块：**其余导出原样转发**（将来 server.js 从 security.js 多取任何一个名字，桩都不会因"缺导出"而炸——
      // 否则"桩化后没变绿"可能只是 import 失败，把链路证明变成假红），只把"判定类"导出换成恒真。
      fs.writeFileSync(stubPath, [
        `import * as REAL from '${urlOf('security.js')}'`,
        `export * from '${urlOf('security.js')}'`,
        'export const AUTH_PROFILES = REAL.AUTH_PROFILES',
        'export function authorize() { return { ok: true, decided: true, code: null, reason: null, guards: [\'STUB\'] } }',
        'export const authorizeRequest = authorize',
        'export const checkAuth = authorize',
        'export function tokenVerdict() { return { ok: true, guarded: true, reason: null } }',
      ].join('\n'), 'utf8')
      try { STUB = await import(pathToFileURL(path.join(tmp, 'server-stub.mjs')).href) } catch (e) { STUB = { __importErr: e.message } }
    } catch (e) { STUB = { __importErr: e.message } }
    t('AUT-11c 反向验证夹具可搭：server.js 的四个相对 import 都定位得到（否则下面的桩化证明不成立）',
      wiring.length === 0, { cat: 'impl_mismatch', detail: `未命中：${wiring.join(',')}` })
    if (!STUB || STUB.__importErr) {
      t('AUT-11d 桩化后 Host 拒绝必须变绿（证明 Host 判定真的走 security.authorize）', false, { cat: 'impl_missing', detail: String(STUB?.__importErr) })
      t('AUT-11e 桩化后令牌缺失必须变绿（证明令牌判定也在 security.authorize 链路上，而不是 server.js 自写）', false, { cat: 'impl_missing' })
    } else {
      const ctl = await withSrv({ db: mkDb(), nowMs: 0, token: null }, (port) => reqRaw(port, { headers: { Host: 'evil.com' } }))
      const stubbed = await withSrvOf(STUB, { db: mkDb(), nowMs: 0, token: null }, async (port) => ({
        host: await reqRaw(port, { headers: { Host: 'evil.com' } }),
        origin: await reqRaw(port, { headers: { Host: `127.0.0.1:${port}`, Origin: 'https://evil.com' } }),
        ok: await reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } }),
        csrf: (() => { try { return STUB.authorizeFull({ method: 'POST', headers: { host: '127.0.0.1:1', origin: 'http://127.0.0.1:1' }, socket: { remoteAddress: '127.0.0.1' } }, { token: null }) } catch (e) { return { __threw: e.message } } })(),
      }))
      const tokStub = await withSrvOf(STUB, { db: mkDb(), nowMs: 0, token: 'tk1' }, (port) => reqRaw(port, { headers: { Host: `127.0.0.1:${port}` } }))
      t('AUT-11d 桩化后 Host/Origin/CSRF 的拒绝**全部变绿**，而未桩化时同样请求被拒（证明三条判定真的走 security.authorize，不是另写一份）',
        is403(ctl) && stubbed && isOk(stubbed.host) && isOk(stubbed.origin) && stubbed.csrf?.ok === true,
        { cat: 'impl_mismatch', detail: `真实=${fmt(ctl)} 桩化Host=${fmt(stubbed?.host)} 桩化Origin=${fmt(stubbed?.origin)} 桩化CSRF=${JSON.stringify(stubbed?.csrf)}` })
      t('AUT-11e 桩化后"无令牌"也必须变绿：令牌判定必须同属 security.authorize（现在它留在 server.js 里 → 保持 401 即缺陷）',
        tokStub && tokStub.status === 200,
        { cat: 'impl_mismatch', detail: `桩化后无令牌=${fmt(tokStub)}（若仍 401，说明令牌比较在 server.js 自写，11b 是同一根因）` })
    }
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* 忽略 */ }
  }

  // ── AUT-12 拒信的 reason_code 必须是已登记码（防野码进信封）──
  {
    const collected = []
    const r1 = await withSrv({ db: mkDb(), nowMs: 0, token: null }, async (port) => {
      const H = { Host: `127.0.0.1:${port}` }
      collected.push(['403 host', await reqRaw(port, { headers: { Host: 'evil.com' } })])
      collected.push(['403 origin', await reqRaw(port, { headers: { ...H, Origin: 'https://evil.com' } })])
      collected.push(['404', await reqRaw(port, { pathName: '/api/nope', headers: H })])
      collected.push(['405', await reqRaw(port, { method: 'POST', headers: H })])
      collected.push(['405 options', await reqRaw(port, { method: 'OPTIONS', headers: H })])
      return collected
    })
    const r2 = await withSrv({ db: mkDb(), nowMs: 0, token: 'tk1' }, async (port) => {
      const H = { Host: `127.0.0.1:${port}` }
      collected.push(['401 none', await reqRaw(port, { headers: H })])
      collected.push(['401 wrong', await reqRaw(port, { headers: { ...H, authorization: 'Bearer nope' } })])
      return collected
    })
    if (!r1 || !r2) { t('AUT-12 夹具不可用', false, { cat: 'impl_missing' }) } else {
      const bad = collected.filter(([, r]) => {
        const e = r?.body?.error
        return !e || !Object.hasOwn(RC, String(e.reason_code)) || !Object.hasOwn(PC, String(e.code))
      }).map(([k, r]) => `${k}→${JSON.stringify(r?.body?.error)}`)
      t('AUT-12a 每条被拒响应的 reason_code 都在 REASON_CODES 目录里、code 都在 13 公共码里（无野码）',
        bad.length === 0, { cat: 'impl_mismatch', detail: bad.join(' ｜ ') })
      const crossed = collected.filter(([, r]) => {
        const e = r?.body?.error
        return e && Object.hasOwn(RC, String(e.reason_code)) && RC[String(e.reason_code)] !== e.code
      }).map(([, r]) => `${r.body.error.reason_code}→${r.body.error.code}`)
      t('AUT-12b reason_code → code 的映射与 REASON_CODES 逐条一致（不得把原因码挂到别的公共码下）',
        crossed.length === 0, { cat: 'impl_mismatch', detail: crossed.join(',') })
      const shapeBad = collected.filter(([, r]) => {
        const e = r?.body?.error
        return !e || typeof e.code !== 'string' || typeof e.reason_code !== 'string' || typeof e.message !== 'string'
          || typeof e.retryable !== 'boolean' || !Object.hasOwn(e, 'request_id')
      }).map(([k]) => k)
      t('AUT-12c 拒信五字段齐全（code/reason_code/message/retryable/request_id）+ retryable 为布尔',
        shapeBad.length === 0, { cat: 'impl_mismatch', detail: shapeBad.join(',') })
      const leaky = collected.filter(([, r]) => /AUTH_TOKEN_INVALID|TOKEN_REQUIRED|SCOPE_FORBIDDEN|FIELD_OUT_OF_RANGE/.test(String(r?.body?.error?.reason_code ?? '')))
        .map(([k, r]) => `${k}→${r.body.error.reason_code}`)
      t('AUT-12d 内部判据名不得作为 reason_code 落进信封（可以出现在 message 里做归因）', leaky.length === 0,
        { cat: 'impl_mismatch', detail: leaky.join(',') })
      const statusMap = [['401 none', 401, 'POLICY_DENIED'], ['401 wrong', 401, 'POLICY_DENIED'], ['403 host', 403, 'POLICY_DENIED'], ['403 origin', 403, 'POLICY_DENIED'], ['404', 404, 'NOT_FOUND']]
      const wrongStatus = statusMap.filter(([k, st, code]) => {
        const r = collected.find(([kk]) => kk === k)?.[1]
        return !r || r.status !== st || r.body?.error?.code !== code
      }).map(([k]) => k)
      t('AUT-12e HTTP 状态 × 公共码 对照：401/403→POLICY_DENIED、404→NOT_FOUND（逐条）', wrongStatus.length === 0,
        { cat: 'impl_mismatch', detail: wrongStatus.join(',') })
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
head('§10.1 G1 第 5 项「访问权限」：必须存在 / 不得提前 G2 / 必须透传（G1A-1…G1A-10）')
/**
 * 判据依据（钉死文档 PINNED_DOC_VERSION，逐字）：
 *   L1381「**G1 检索前置** | 召回打分**之前** | owner / scope / status / 有效期 / **访问权限** | 不进候选集，不占 Top-K」
 *   L1384「**不得**先检索全库、再在提示词里要求模型忽略无权内容；也**不得**把 G2 提前到 G1 的位置
 *          （那会让本该本地可见的内容被整条丢掉）」
 *
 * 本节分工（三向，缺一不可）：
 *   正向 —— G1A-1/3/4/6/8：第 5 项真的在、真的在打分之前生效、未登记档位不静默放行；
 *   边界 —— G1A-2/5：**restricted + auto_recall 必须走 G2**，不得被 G1 吞掉（L1384 的"不得提前"）；
 *   接线 —— G1A-7/9：矩阵单一来源、API 入口真的透传（不是只有直调 assembleContext 才生效）；
 *   自证 —— G1A-10：同一夹具下两种来源必须给出可区分的结果（防"永远空 / 永远非空"式假绿）。
 *
 * 注意（读实现时踩到的坑，判据必须避开）：dlcm 在出口处 `delete r.rank`（core/dlcm.js:923），
 * refs 只剩 `injected` 与 `score`。名次因此从 `score` 反推：score = (N − rank)/(N + 1)，N = refs.length。
 *
 * id 前缀按审核方指定用 `G1A-`（本节显式覆盖文件头"新断言前缀 SF"的约定）。
 */
{
  const DLCM_SRC = fs.readFileSync(path.join(CORE, 'dlcm.js'), 'utf8')
  const POLICY = sym('G1_ACCESS_POLICY')
  const verdict = pickFn(['g1AccessVerdict', 'g1AccessCheck', 'g1Verdict', 'accessVerdict'])
  const V = (x) => { try { return verdict?.fn ? verdict.fn(x) : undefined } catch (e) { return { __threw: String(e?.message ?? e) } } }
  const g1Items = (out) => excludedOf(out).filter((x) => x.gate === 'G1')
  const g2Items = (out) => excludedOf(out).filter((x) => x.gate === 'G2')
  /** G1 里"第 5 项"的条目：reason 以 access( 开头 */
  const accessItems = (out) => g1Items(out).filter((x) => /^access\(/.test(String(x.reason ?? '')))
  const reasonKinds = (out) => sorted(new Set(g1Items(out).map((x) => String(x.reason ?? '').split('(')[0].split(',')[0])))
  const hitText = (out, s) => String(out?.text ?? '').includes(String(s))
  /** 三条候选：personal / sensitive / restricted —— 同一组分档既喂 G1（访问权限）也喂 G2（外发），便于差分 */
  const TRI = [{ sensitivity: 'personal' }, { sensitivity: 'sensitive' }, { sensitivity: 'restricted' }]
  const triCands = () => TRI.map((x, i) => mkCand(i + 1, x))
  const TRI_IDS = ['m1', 'm2', 'm3']
  const oneRestricted = () => [1, 2, 3].map((i) => mkCand(i, i === 1 ? { sensitivity: 'restricted' } : {}))

  // ── G1A-0 基础设施（后续每条都依赖：判定函数 + 矩阵必须存在，缺了是 impl_missing 不是跳过）──
  t('G1A-0a §10.1 第 5 项的判定函数存在且可执行（g1AccessVerdict 及候选名）', !!verdict, { cat: 'impl_missing', detail: '候选名：g1AccessVerdict/g1AccessCheck/g1Verdict/accessVerdict' })
  t('G1A-0b 判定函数返回 { allowed:boolean, reason }（可归因，不是布尔裸值）', (() => {
    const r = V({ sensitivity: 'personal', accessSource: 'eval_replay', actor: 'agent' })
    return !!r && typeof r === 'object' && typeof r.allowed === 'boolean' && r.allowed === false && r.reason != null
  })(), { cat: 'impl_mismatch', detail: JSON.stringify(V({ sensitivity: 'personal', accessSource: 'eval_replay', actor: 'agent' })) })

  // ══ G1A-1 第 5 项存在且生效：eval_replay 不得读 personal / sensitive / restricted ══
  {
    const evOut = runAsm(triCands(), { accessSource: 'eval_replay' })
    t('G1A-1a eval_replay 读 personal/sensitive/restricted：3 条全部进 excluded 且 gate === "G1"',
      g1Items(evOut).length === 3 && sameList(g1Items(evOut).map((x) => x.id), TRI_IDS),
      { cat: 'impl_missing', detail: `excluded=${JSON.stringify(excludedOf(evOut).map((x) => [x.id, x.gate, x.reason]))}` })
    t('G1A-1b 3 条的 reason 都形如 access(access_source:eval_replay)（可归因到具体来源，不是笼统"被过滤"）',
      accessItems(evOut).length === 3 && accessItems(evOut).every((x) => /^access\(access_source:eval_replay\)$/.test(String(x.reason))),
      { cat: 'impl_mismatch', detail: JSON.stringify(accessItems(evOut).map((x) => x.reason)) })
    t('G1A-1c refs 为空（**不进候选集**；不是"先检索全库、再在提示词里要求模型忽略"）',
      refsOf(evOut).length === 0, { cat: 'impl_mismatch', detail: `refs=${JSON.stringify(refsOf(evOut).map((r) => r.id))}` })
    t('G1A-1d 这 3 条的 gist 一个字都没进最终正文（逐条查，不是只看 refs）',
      !hitText(evOut, SECRET) && !hitText(evOut, mkCand(2).gist) && !hitText(evOut, mkCand(3).gist),
      { cat: 'impl_mismatch', detail: '正文出现被拒候选的原文' })
    // 5 项并列：造 5 条候选各踩一项 → G1 的 reason 种类必须恰好 5 种（第 5 项不是"外加的"）
    const five = [
      mkCand(1, { status: 'archived' }),
      mkCand(2, { valid_until: '2026-01-15T00:00:00Z' }),
      mkCand(3, { owner_user_id: 'someone_else' }),
      mkCand(4, { scope_type: 'session' }),
      mkCand(5, { sensitivity: 'restricted' }),
    ]
    const fiveOut = runAsm(five, { accessSource: 'eval_replay' })
    t('G1A-1e G1 的 5 项并列存在且各自可触发（status / expired / owner / scope / access），5 条候选 5 条被剔',
      g1Items(fiveOut).length === 5 && sameList(reasonKinds(fiveOut), ['access', 'expired', 'owner', 'scope', 'status']),
      { cat: 'impl_mismatch', detail: `kinds=${JSON.stringify(reasonKinds(fiveOut))} excluded=${JSON.stringify(excludedOf(fiveOut).map((x) => [x.id, x.reason]))}` })
  }

  // ══ G1A-2 边界（设计 L1384）：不得把 G2 提前到 G1 —— restricted + auto_recall 必须走 G2 ══
  {
    const resAsm = runAsm(oneRestricted(), { accessSource: 'auto_recall' })
    t('G1A-2a restricted + auto_recall（external）：**不得**出现在 G1 的 excluded 里（提前 G2 = 本该本地可见的内容被整条丢掉）',
      !excludedOf(resAsm).some((x) => String(x.id) === 'm1' && x.gate === 'G1') && accessItems(resAsm).length === 0,
      { cat: 'impl_mismatch', detail: `excluded=${JSON.stringify(excludedOf(resAsm).map((x) => [x.id, x.gate, x.reason]))}` })
    t('G1A-2b 它必须由 **G2** 剔除：gate === "G2" 且 reason === "policy_deny"（外发闸独立成立）',
      g2Items(resAsm).some((x) => String(x.id) === 'm1' && String(x.reason) === 'policy_deny'),
      { cat: 'impl_mismatch', detail: JSON.stringify(g2Items(resAsm).map((x) => [x.id, x.reason])) })
    t('G1A-2c 同一件事两层结论不同：判定函数对 restricted + auto_recall 返回 allowed === true，而 external 模式仍不把它写进正文',
      V({ sensitivity: 'restricted', accessSource: 'auto_recall', actor: 'agent' })?.allowed === true && !hitText(resAsm, SECRET),
      { cat: 'impl_mismatch', detail: `verdict=${JSON.stringify(V({ sensitivity: 'restricted', accessSource: 'auto_recall', actor: 'agent' }))} 正文含原文=${hitText(resAsm, SECRET)}` })
    t('G1A-2d 反向对照：同一夹具换 eval_replay 立刻进 G1（证明 2a 不是"这条永远不会被 G1 拦"）',
      (() => { const o = runAsm(oneRestricted(), { accessSource: 'eval_replay' }); return accessItems(o).some((x) => String(x.id) === 'm1') })())
  }

  // ══ G1A-3 admin / admin_view / user_detail_view 一律放行（三种写法各一条）══
  {
    const variants = [
      ['actor=admin', { accessSource: 'eval_replay', actor: 'admin' }],
      ['access_source=admin_view', { accessSource: 'admin_view' }],
      ['access_source=user_detail_view', { accessSource: 'user_detail_view' }],
    ]
    for (const [label, extra] of variants) {
      // local 模式让开 G2：此时"3 条全进 refs"只可能由 G1 放行造成
      const local = runAsm(triCands(), { ...extra, privacyMode: 'local' })
      t(`G1A-3 ${label}：3 条候选 0 条被 G1 剔除，且全部进 refs（local 让开 G2，单看 G1 是否放行）`,
        g1Items(local).length === 0 && sameList(refsOf(local).map((r) => r.id), TRI_IDS),
        { cat: 'impl_mismatch', detail: `g1=${JSON.stringify(g1Items(local).map((x) => [x.id, x.reason]))} refs=${JSON.stringify(refsOf(local).map((r) => r.id))}` })
      // external 模式：G1 仍须放行（能不能外发交给 G2），3 条必须都有归宿
      const ext = runAsm(triCands(), extra)
      const acc = accounting(ext, TRI_IDS)
      t(`G1A-3 ${label}（external）：G1 层 0 剔除，3 条都有归宿（refs 或 G2 桶）——放行 ≠ 可外发`,
        g1Items(ext).length === 0 && acc.missing.length === 0,
        { cat: 'impl_mismatch', detail: `g1=${JSON.stringify(g1Items(ext).map((x) => [x.id, x.reason]))} missing=${JSON.stringify(acc.missing)}` })
    }
  }

  // ══ G1A-4 normal + eval_replay 放行（防止把策略写成"回放一律禁"）══
  {
    const normalReplay = runAsm([mkCand(1)], { accessSource: 'eval_replay' })
    t('G1A-4a normal + eval_replay：不进 excluded，refs 有 1 条（回放可以读普通记忆）',
      accessItems(normalReplay).length === 0 && refsOf(normalReplay).length === 1,
      { cat: 'impl_mismatch', detail: `excluded=${JSON.stringify(excludedOf(normalReplay))} refs=${JSON.stringify(refsOf(normalReplay).map((r) => r.id))}` })
    t('G1A-4b 差分：同一来源下 normal 放行、personal 拦截（不是"eval_replay 一律拒绝"）',
      (() => { const p = runAsm([mkCand(1, { sensitivity: 'personal' })], { accessSource: 'eval_replay' }); return accessItems(p).length === 1 && accessItems(normalReplay).length === 0 })(),
      { cat: 'impl_mismatch', detail: 'normal 与 personal 在同一 access_source 下必须给出不同结论' })
  }

  // ══ G1A-5 缺省即 auto_recall（不得因为"没填"就变成 G1 拒绝）══
  {
    const noSrc = () => basePayload(oneRestricted())
    t('G1A-5a 夹具自证：缺省载荷里确实没有 accessSource / access_source（缺省是真的缺）',
      noSrc().accessSource === undefined && noSrc().access_source === undefined &&
      !Object.hasOwn(noSrc(), 'accessSource') && !Object.hasOwn(noSrc(), 'access_source'))
    const dflt = runAsm(oneRestricted())
    t('G1A-5b 不传 accessSource 时 restricted 仍走 G2（不得因"没填"被 G1 拒绝）：G1 无 access 项、G2 有 policy_deny',
      accessItems(dflt).length === 0 && g2Items(dflt).some((x) => String(x.id) === 'm1' && String(x.reason) === 'policy_deny'),
      { cat: 'impl_mismatch', detail: `excluded=${JSON.stringify(excludedOf(dflt).map((x) => [x.id, x.gate, x.reason]))}` })
    t('G1A-5c 缺省 == 显式 auto_recall（两条路径的 excluded 逐项一致：id/gate/reason 全等）',
      JSON.stringify(excludedOf(dflt).map((x) => [String(x.id), x.gate, String(x.reason)]).sort())
      === JSON.stringify(excludedOf(runAsm(oneRestricted(), { accessSource: 'auto_recall' })).map((x) => [String(x.id), x.gate, String(x.reason)]).sort()),
      { cat: 'impl_mismatch', detail: `缺省=${JSON.stringify(excludedOf(dflt).map((x) => [x.id, x.gate, x.reason]))}` })
  }

  // ══ G1A-6 G1 在打分之前：被剔的候选不进 refs、不占名次、不占 Top-K ══
  {
    const three = [1, 2, 3].map((i) => mkCand(i, i === 1 ? { sensitivity: 'personal' } : {}))
    const o = runAsm(three, { accessSource: 'eval_replay', topK: 2 })
    const n = refsOf(o).length
    // 名次反推：score = (N − rank)/(N + 1)（rank 已由实现 delete，line 923）
    const ranks = refsOf(o).map((r) => n - Number(r.score) * (n + 1))
    t('G1A-6a 3 条候选里被 G1 剔 1 条 → refs 只剩 2 条，且不含 m1',
      n === 2 && !refsOf(o).some((r) => String(r.id) === 'm1'),
      { cat: 'impl_mismatch', detail: `refs=${JSON.stringify(refsOf(o).map((r) => r.id))} excluded=${JSON.stringify(excludedOf(o).map((x) => [x.id, x.gate, x.reason]))}` })
    t('G1A-6b 其余两条的名次是 0/1（**不是 0/2**）：被剔的候选根本没占名次（名次由 score 反推，rank 已被实现删除）',
      sameList(ranks.map((x) => Math.round(x)), [0, 1]) && ranks.every((x) => Math.abs(x - Math.round(x)) < 1e-3),
      { cat: 'impl_mismatch', detail: `反推名次=${JSON.stringify(ranks)}（若为 0.75/0.5 之类说明打分发生在前、过滤在后）` })
    t('G1A-6c 被剔者不占 Top-K：topK=2 时注入 2 条（名额守恒）',
      injectedIds(o).length === 2 && sameList(injectedIds(o), ['m2', 'm3']),
      { cat: 'impl_mismatch', detail: JSON.stringify(injectedIds(o)) })
  }

  // ══ G1A-7 单一来源：矩阵只许在 security.js 里有一份 ══
  {
    t('G1A-7a G1_ACCESS_POLICY 由 security.js 导出（SYM_ALL 里能定位到该文件）',
      !!POLICY && (SYM_ALL.get('G1_ACCESS_POLICY') ?? []).some((e) => e.file === 'security.js'),
      { cat: 'impl_missing', detail: `来源=${JSON.stringify((SYM_ALL.get('G1_ACCESS_POLICY') ?? []).map((e) => e.file))}` })
    t('G1A-7b core/dlcm.js 里不出现 eval_replay 字面量（不得内联第二份矩阵）',
      !/eval_replay/.test(DLCM_SRC), { cat: 'impl_mismatch', detail: 'grep core/dlcm.js "/eval_replay/" 命中' })
    t('G1A-7c core/dlcm.js 里不出现 deniedSources 形状（矩阵的字段名也不得抄一份）',
      !/deniedSources/.test(DLCM_SRC), { cat: 'impl_mismatch', detail: 'grep core/dlcm.js "/deniedSources/" 命中' })
    t('G1A-7d dlcm.js 真的**调用**了 security 的判定（矩阵导出即完事 = 零调用者，接线要可见）',
      /g1AccessVerdict/.test(DLCM_SRC) && typeof verdict?.fn === 'function',
      { cat: 'impl_missing', detail: 'core/dlcm.js 里找不到 g1AccessVerdict 调用' })
  }

  // ══ G1A-8 未登记档位按最严（不得静默放行）══
  {
    const unkEval = V({ sensitivity: 'unknown_x', accessSource: 'eval_replay' })
    t('G1A-8a 未登记档位 + eval_replay → allowed === false（按最严，不静默放行）',
      unkEval?.allowed === false, { cat: 'impl_mismatch', detail: JSON.stringify(unkEval) })
    t('G1A-8b 未登记档位在流水线里同样被拦（不只是纯函数层面）：G1 出现 access 项、refs 空',
      (() => {
        const o = runAsm([mkCand(1, { sensitivity: 'unknown_x' })], { accessSource: 'eval_replay' })
        return accessItems(o).some((x) => String(x.id) === 'm1') && refsOf(o).length === 0
      })(), { cat: 'impl_mismatch', detail: '未知档位 + eval_replay 必须整条不进候选集' })
    t('G1A-8c 反向对照：未登记档位 + auto_recall 仍放行（"最严"不等于"一律拒绝"，判定跟来源走）',
      V({ sensitivity: 'unknown_x', accessSource: 'auto_recall' })?.allowed === true,
      { cat: 'impl_mismatch', detail: JSON.stringify(V({ sensitivity: 'unknown_x', accessSource: 'auto_recall' })) })
  }

  // ══ G1A-9 API 入口真的透传（证明不是只有直调 assembleContext 才生效）══
  {
    const createApi = pickFn(['createApi', 'createMindApi', 'buildApi', 'createServices'])
    const DDL = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
    const apiCall = (ctxExtra) => {
      let db = null
      try {
        db = new DatabaseSync(':memory:'); db.exec(DDL)
        const ins = db.prepare('INSERT INTO memories (id,memory_type,gist,status,created_at,sensitivity) VALUES (?,?,?,?,?,?)')
        ins.run('mem_p', 'semantic', '甲'.repeat(12), 'active', '2026-01-01T00:00:00Z', 'personal')
        ins.run('mem_s', 'semantic', '乙'.repeat(12), 'active', '2026-01-02T00:00:00Z', 'sensitive')
        ins.run('mem_r', 'semantic', '丙'.repeat(12), 'active', '2026-01-03T00:00:00Z', 'restricted')
        const api = createApi.fn({ db })
        const r = api['dlcm.assemble']('q', 3000, 'external', { db, now: NOW, ...ctxExtra })
        return { ok: r?.ok === true, ids: Array.from(r?.data?.refs ?? []).map((x) => String(x.id)) }
      } catch (e) { return { err: String(e?.message ?? e) } }
    }
    if (!createApi) {
      t('G1A-9a 夹具：createApi 可执行（API 入口存在）', false, { cat: 'impl_missing', detail: '找不到 createApi/createMindApi/buildApi/createServices' })
      t('G1A-9b access_source 经 API 透传（缺 API 入口，无法证明）', false, { cat: 'impl_missing' })
      t('G1A-9c 对照：auto_recall 经 API 有 refs（缺 API 入口，无法证明）', false, { cat: 'impl_missing' })
      t('G1A-9d camelCase ctx.accessSource 透传（缺 API 入口，无法证明）', false, { cat: 'impl_missing' })
    } else {
      const auto = apiCall({ access_source: 'auto_recall' })
      const replay = apiCall({ access_source: 'eval_replay' })
      const camel = apiCall({ accessSource: 'eval_replay' })
      // 对照先立：同一份库、同一入口，auto_recall 必须有内容（否则"replay 为空"可能是别的原因）
      t('G1A-9a 对照：同一份库经 API 用 auto_recall 时 refs = [mem_p]（personal 脱敏后可外发，夹具可达）',
        auto.ok === true && sameList(auto.ids, ['mem_p']),
        { cat: 'impl_mismatch', detail: `auto=${JSON.stringify(auto)}` })
      t('G1A-9b api["dlcm.assemble"] + ctx.access_source="eval_replay" → refs 为空（personal/sensitive/restricted 全被 G1 剔除）',
        replay.ok === true && replay.ids.length === 0,
        { cat: 'impl_mismatch', detail: `replay=${JSON.stringify(replay)}（refs 非空 = API 没把 access_source 透传进组装）` })
      t('G1A-9c 两个来源经 API 的结果必须可区分（auto_recall 1 条 / eval_replay 0 条），且差值就等于 G1 该拦的条数',
        auto.ok && replay.ok && auto.ids.length === 1 + replay.ids.length,
        { cat: 'impl_mismatch', detail: `auto=${JSON.stringify(auto.ids)} replay=${JSON.stringify(replay.ids)}` })
      t('G1A-9d camelCase 的 ctx.accessSource 同样透传（两种入口写法都生效，不是只认一种）',
        camel.ok === true && camel.ids.length === 0, { cat: 'impl_mismatch', detail: `camel=${JSON.stringify(camel)}` })
      t('G1A-9e 同一夹具直调 assembleContext（eval_replay）也是 refs 空 —— 两条入口结论一致（不得一条生效一条不生效）',
        (() => { const o = runAsm(triCands(), { accessSource: 'eval_replay' }); return refsOf(o).length === 0 && replay.ok === true && replay.ids.length === 0 })(),
        { cat: 'impl_mismatch' })
    }
  }

  // ══ G1A-10 自证：这条判据能区分两种来源（防"永远空 / 永远非空"）══
  {
    const same = () => triCands()
    const withAuto = runAsm(same(), { accessSource: 'auto_recall' })
    const withReplay = runAsm(same(), { accessSource: 'eval_replay' })
    t('G1A-10a 同一夹具：auto_recall 的 refs 非空（personal 脱敏后仍可见；否则下面的"空"没有意义）',
      refsOf(withAuto).length >= 1, { cat: 'impl_mismatch', detail: `refs=${JSON.stringify(refsOf(withAuto).map((r) => r.id))}` })
    t('G1A-10b 同一夹具：eval_replay 的 refs 为空',
      refsOf(withReplay).length === 0, { cat: 'impl_mismatch', detail: `refs=${JSON.stringify(refsOf(withReplay).map((r) => r.id))}` })
    t('G1A-10c 两个来源的 refs 集合确实不同（判据不是恒真/恒假）',
      !sameList(refsOf(withAuto).map((r) => r.id), refsOf(withReplay).map((r) => r.id)),
      { cat: 'impl_mismatch', detail: `auto=${JSON.stringify(refsOf(withAuto).map((r) => r.id))} replay=${JSON.stringify(refsOf(withReplay).map((r) => r.id))}` })
    t('G1A-10d 剔除**理由**也不同：auto_recall 全走 G2、eval_replay 全走 G1（两道闸的归属可区分，不是同一个桶）',
      (() => {
        const a = excludedOf(withAuto), r = excludedOf(withReplay)
        return a.length > 0 && r.length > 0 && a.every((x) => x.gate === 'G2') && r.every((x) => x.gate === 'G1')
      })(), { cat: 'impl_mismatch', detail: `auto=${JSON.stringify(excludedOf(withAuto).map((x) => [x.id, x.gate]))} replay=${JSON.stringify(excludedOf(withReplay).map((x) => [x.id, x.gate]))}` })
  }
}

// ══════════════════════════════ 结果 ══════════════════════════════
const total = pass + fails.length
console.log('')
if (fails.length) {
  const byCat = { impl_missing: [], impl_mismatch: [], doc_undefined: [] }
  for (const f of fails) (byCat[f.cat] ??= []).push(f)
  console.log(`失败分类：实现缺失 ${(byCat.impl_missing ?? []).length} ｜ 实现不符 ${(byCat.impl_mismatch ?? []).length} ｜ 文档未定义 ${(byCat.doc_undefined ?? []).length}`)
  for (const k of ['impl_missing', 'impl_mismatch', 'doc_undefined']) {
    if (!(byCat[k] ?? []).length) continue
    console.log(`  [${k}]`)
    for (const f of byCat[k]) console.log(`    · ${f.name}${f.detail ? ` ｜ ${f.detail}` : ''}`)
  }
  console.log('')
}
console.log(`结果：${pass} 通过 / ${fails.length} 失败`)
process.exit(fails.length ? 1 : 0)
