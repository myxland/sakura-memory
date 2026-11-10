/**
 * batch3-pipeline.test.mjs —— 独立判据（A 级）
 *
 * 范围（只此三项，不外扩）：
 *   §5.6.1  T / A / P 三条通道
 *   §5.6.2  管线串联顺序（融合 → 准入 → 干扰 → MMR → finalMin → topK）
 *   §5.6.3  三档精度（gist / detail / quote 的体积、配额、降档顺序）
 *
 * 唯一权威：`test/_doc.mjs` 的 `PINNED_DOC_VERSION` 指向的那份设计文档（不自动挑版本号）
 * 本文件**只写判据**，不实现、不修改 `next/core/` 任何文件。
 *
 * ── 预期：初次运行会大面积失败 ──
 * 批 3（六路检索）实现尚未落地，失败是预期的。失败按三类记：
 *   impl-missing   实现缺失（批 3 还没写）——正常
 *   impl-wrong     做了但与文档不符 —— 真错
 *   doc-ambiguous  文档没定义，判据只要求"实现必须显式声明"——按纪律 9
 * 本文件的任务是"判据正确"，不是"变绿"。
 *
 * ── 写法纪律（来自批 1/批 2 六轮变异检验）──
 *  1. 期望值全部来自文档，注释标章节；不发明期望值（纪律 9）
 *  2. 双向：既查"该有"，也查"不该多"（键集、去重、上限）
 *  3. 数组：排序后逐元素相等 + 无重复 + 元素类型正确
 *  4. 对象：allowed 集从 `PRAGMA table_info` / core 里的声明反推，不在此处列举
 *  5. 契约常量必须住在 core，本文件只核对（不重复写字面量真源）
 *  6. 串联顺序单独断言（本文件核心）
 *  7. 每条守卫配一个"不该触发时确实没触发"的对照
 *  8. 转 map 前先验无重复（Object.fromEntries 会静默塌陷）
 *  9. 文档未定义 → 断言"实现必须显式声明"
 * 10. 单文件、自带计数、末尾 `结果：N 通过 / M 失败`、有失败 exit 1
 *
 * ── 关于"实现侧入口名"（文档未规定函数名，故本判据不钉死名字）──
 * 文档只规定**行为与顺序**，没规定函数名。因此本文件：
 *   · 内置一组候选名（`probe`），任一命中即算实现存在；
 *   · 全部不命中 → 记 `impl-missing`，并在 detail 里列出找过的名字；
 *   · 行为类断言允许"超集载荷"（同一对象里放多种命名），避免把判据写成命名考试；
 *   · 但**声明类**断言（CHANNEL_IMPL / RERANK_FEATURES / PIPELINE_ORDER）要求
 *     机器可读、frozen、可逐项核对——这正是纪律 4/5 的用法。
  * 断言 id 前缀 = PL —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import * as R from '../../core/recall.js'
import * as PRM from '../../core/params.js'
import * as VAL from '../../core/values.js'
import * as CST from '../../core/constants.js'
import * as MEM from '../../core/memory.js'
import { loadPinnedDoc } from '../_doc.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORE_DIR = join(HERE, '..', '..', 'core')
const DOC_PATH = loadPinnedDoc().path
const EPS = 1e-9

/* ══════════════════ 计数与断言原语 ══════════════════ */
let pass = 0
const failures = []

function ok(cond, name, { cat = 'impl-wrong', detail = '' } = {}) {
  if (cond === true) { pass += 1; return true }
  failures.push({ name, cat, detail })
  return false
}
const finite = (v) => typeof v === 'number' && Number.isFinite(v)
function near(actual, expected, eps = EPS) {
  return finite(actual) && Math.abs(actual - expected) <= eps
}
function okNum(name, actual, expected, eps = EPS, opts = {}) {
  return ok(near(actual, expected, eps), name, { ...opts, detail: `期望 ${expected}，实际 ${String(actual)}` })
}
function okArr(name, actual, expected, opts = {}) {
  const same = Array.isArray(actual) && actual.length === expected.length
    && actual.every((v, i) => v === expected[i])
  return ok(same, name, { ...opts, detail: `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}` })
}
function okIn(name, value, allowed, opts = {}) {
  return ok(allowed.includes(value), name, { ...opts, detail: `期望 ∈ ${JSON.stringify(allowed)}，实际 ${JSON.stringify(value)}` })
}
function dupsOf(list) {
  const seen = new Set(); const d = []
  for (const x of list || []) { if (seen.has(x)) d.push(x); seen.add(x) }
  return d
}
function okNoDup(name, list, opts = {}) {
  const d = dupsOf(list)
  return ok(Array.isArray(list) && d.length === 0, name, { ...opts, detail: `重复项：${JSON.stringify(d)}` })
}
/** 数组三件套：类型正确 + 无重复 + 逐元素相等（纪律 3） */
function okArrStrict(name, actual, expected, typeCheck = () => true, opts = {}) {
  const a = ok(Array.isArray(actual), `${name}／必须是数组（不得 null/undefined）`, opts)
  if (!a) return false
  const b = okNoDup(`${name}／无重复`, actual, opts)
  const c = ok(actual.every(typeCheck), `${name}／元素类型正确`, opts)
  const d = okArr(`${name}／逐元素相等`, actual, expected, opts)
  return b && c && d
}
const sortedKeys = (o) => Object.keys(o).sort()

/* ══════════════════ core 模块载入 + 入口探测 ══════════════════ */
const MODS = { recall: R, params: PRM, values: VAL, constants: CST, memory: MEM }
// 批 3 可能新增的模块（文档未规定文件名，故按常见命名尝试，缺失不算错）
for (const name of ['channels', 'retrieval', 'pipeline', 'precision', 'prospective', 'timefit', 'affect']) {
  try {
    MODS[name] = await import(`../../core/${name}.js`)
  } catch { /* 尚未新增该文件 */ }
}

function findFn(names) {
  for (const n of names) {
    for (const [modName, mod] of Object.entries(MODS)) {
      if (mod && typeof mod[n] === 'function') return { fn: mod[n], name: n, mod: modName }
    }
  }
  return null
}
/**
 * 找"契约常量"。
 *
 * 修（第 2 轮）：上一版这里写死 `typeof === 'object'`，却又用 `typeof bonusHit.value === 'number'`
 * 去读前瞻加成 0.10 —— 两处互斥，数值常量永远找不到，断言不可满足。
 * 现在：默认接受任意非空值（数值常量合法）；需要"必须是对象"的声明表调用方显式传 objectOnly。
 * 数值常量天然不可变，不要求 Object.isFrozen（对 number 无从谈起）。
 */
function findConst(names, { objectOnly = false } = {}) {
  for (const n of names) {
    for (const [modName, mod] of Object.entries(MODS)) {
      if (!mod || mod[n] === undefined || mod[n] === null) continue
      if (objectOnly && typeof mod[n] !== 'object') continue
      return { value: mod[n], name: n, mod: modName }
    }
  }
  return null
}
/** 返回函数或 null；null 时记 impl-missing（并说明找过什么名字） */
function needFn(names, label) {
  const hit = findFn(names)
  if (!hit) {
    failures.push({
      name: label, cat: 'impl-missing',
      detail: `找不到实现入口；已尝试：${names.join(' / ')}（可新增任一命名，文档未规定函数名）`,
    })
    return null
  }
  return hit
}
/**
 * 宽容调用：依次尝试多种参数形状，返回第一个非 undefined 的结果。
 * `shapes` 的每个元素**必须是"参数数组"**（`fn(...args)`）。
 * 第 2 轮修正：上一版有调用点把"对象本身"当形状传（`fn(...payload)` 必抛），
 * 那会让"第一个形态永远失败"、错误信息失真。这里再加一道归一化兜底。
 */
function tryCall(fn, shapes) {
  const errors = []
  for (const shape of shapes) {
    const args = Array.isArray(shape) ? shape : [shape]
    try {
      const value = fn(...args)
      if (value !== undefined) return { value, args, errors }
    } catch (e) { errors.push(String(e && e.message ? e.message : e)) }
  }
  return { value: undefined, args: null, errors }
}
/** 结果字段的宽容读取（同一语义多种命名） */
const fieldOf = (o, names) => {
  for (const n of names) if (o && o[n] !== undefined && o[n] !== null) return o[n]
  return undefined
}

/* ══════════════════ 文档 & core 文本（只读） ══════════════════ */
let DOC = ''
try { DOC = readFileSync(DOC_PATH, 'utf8') } catch { DOC = '' }
let AMBIG = ''
try { AMBIG = readFileSync(join(CORE_DIR, 'doc-ambiguities.md'), 'utf8') } catch { AMBIG = '' }
let SCHEMA = ''
try { SCHEMA = readFileSync(join(CORE_DIR, 'schema.sql'), 'utf8') } catch { SCHEMA = '' }

function assertDocAnchor(name, needle, anchorRef) {
  return ok(DOC.includes(needle), `[文档锚] ${name}`, {
    cat: 'doc-ambiguous',
    detail: `文档 ${anchorRef} 里找不到原文片段「${needle}」；文档被改动就必须同步判据`,
  })
}

/* ══════════════════ 数据库（:memory:） ══════════════════ */
function newDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return db
}
function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name)
}
function insertRow(db, table, row) {
  const cols = Object.keys(row)
  const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`
  db.prepare(sql).run(...cols.map((c) => row[c]))
  return row
}
function snapshotRows(db, ids) {
  const rows = []
  for (const id of ids) rows.push(db.prepare('SELECT * FROM memories WHERE id = ?').get(id))
  return rows
}

/* ══════════════════ 领域常量（判据侧的"读数"，不重复定义真源） ══════════════════ */
const K = CST.RECALL.rrfK          // §5.6.2 ① k = 60
const CHW = CST.CHANNEL_WEIGHTS    // §5.6.1 表
const ADMIT = CST.ADMIT            // §11 memory.retrieval
const SW = CST.SCORING_WEIGHTS     // §5.6.2 ⑤ / §11
const PREC = CST.PRECISION         // §5.6.3
const rankCeil = (k = K) => 1 / (k + 1)

/* ════════════════════════════════════════════════════════════════════════════
 * §0 契约常量必须住在 core（判据只核对，不搬字面量）
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §0 契约常量住在 core ──')
{
  // §5.6.1 六路通道表 + §11 memory.scoring.channelWeights：六路，一个不多一个不少
  okArr('§5.6.1 通道键集恰为六路（双向）', sortedKeys(CHW), ['A', 'G', 'L', 'P', 'T', 'V'])
  okArr('§5.6.1 通道权重数值', ['L', 'V', 'G', 'T', 'A', 'P'].map((c) => CHW[c]), [1.0, 1.0, 0.6, 0.8, 0.5, 1.2])
  ok(Object.isFrozen(CHW), '§5.6.1 CHANNEL_WEIGHTS 必须冻结（判据只读它）', { cat: 'impl-wrong' })
  ok(CHW.P === Math.max(...Object.values(CHW)), '§5.6.1 P 前瞻权重 1.2 为六路最高（"前瞻优先"的价格表现）', {
    detail: `实际 ${CHW.P}`,
  })

  // §11 memory.retrieval 七项
  okArr('§11 ADMIT 键集（双向：不多不少）', sortedKeys(ADMIT), ['absFloor', 'finalMin', 'graphHops', 'minRel', 'mmrLambda', 'topK'])
  okNum('§11 topK=5', ADMIT.topK, 5)
  okNum('§11 minRel=.30', ADMIT.minRel, 0.30)
  okNum('§11 absFloor=.05', ADMIT.absFloor, 0.05)
  okNum('§11 finalMin=.25', ADMIT.finalMin, 0.25)
  okNum('§11 mmrλ=.7', ADMIT.mmrLambda, 0.7)
  okNum('§11 graphHops=0（G 通道默认关闭）', ADMIT.graphHops, 0)
  ok(Object.isFrozen(ADMIT), '§11 ADMIT 冻结')

  // §5.6.2 ⑤ 五项权重，和为 1
  okArr('§5.6.2⑤ 打分权重键集（双向）', sortedKeys(SW), ['I', 'moodFit', 'rel', 'retention_factor', 'timeFit'])
  okArr('§5.6.2⑤ 打分权重数值', [SW.rel, SW.retention_factor, SW.I, SW.moodFit, SW.timeFit], [0.45, 0.20, 0.15, 0.10, 0.10])
  okNum('§5.6.2⑤ 五项权重和为 1', SW.rel + SW.retention_factor + SW.I + SW.moodFit + SW.timeFit, 1.0, 1e-12)
  ok(Object.isFrozen(SW), '§5.6.2⑤ SCORING_WEIGHTS 冻结')

  // §5.6.2 ③ 归一化规则纳入 algorithmVersion
  ok(CST.ALGORITHM_VERSION === 'rrf-rank-k60-wmax-v1', '§5.6.2③ algorithmVersion = rrf-rank-k60-wmax-v1（k 与归一化规则同版本）', {
    detail: `实际 ${CST.ALGORITHM_VERSION}`,
  })
  okNum('§5.6.2① k=60（常数）', K, 60)
  okNum('§5.6.2① k 与参数 rrfK 同源', PRM.getParam('memory.retrieval').rrfK, 60)

  // §5.6.3 三档体积/配额
  okArr('§5.6.3 PRECISION 键集（双向）', sortedKeys(PREC),
    ['detailArousalMin', 'detailMaxChars', 'detailMaxDays', 'detailPerTurn', 'gistMaxChars', 'gistMinChars', 'quoteMaxChars'])
  okArr('§5.6.3 gist 20–40 字', [PREC.gistMinChars, PREC.gistMaxChars], [20, 40])
  okNum('§5.6.3 detail ≤150 字', PREC.detailMaxChars, 150)
  okNum('§5.6.3 quote ≤120 字', PREC.quoteMaxChars, 120)
  okNum('§5.6.3 detail 1 张/轮', PREC.detailPerTurn, 1)
  okNum('§5.6.3 detail 适用 ≤7 天', PREC.detailMaxDays, 7)
  okNum('§5.6.3 detail 适用 arousal ≥0.7', PREC.detailArousalMin, 0.7)
  ok(Object.isFrozen(PREC), '§5.6.3 PRECISION 冻结')

  // §5.6.3 降档顺序是本节的契约常量
  okArrStrict('§5.6.3 降档轴 PRECISION_TIERS 顺序', R.PRECISION_TIERS, ['quote', 'detail', 'gist'], (x) => typeof x === 'string')
  ok(Object.isFrozen(R.PRECISION_TIERS), '§5.6.3 PRECISION_TIERS 冻结')

  // §5.6.2 三档召回与生命周期解耦：档名不得与 status 六值撞名
  const tierVals = Object.values(R.TIER || {})
  ok(tierVals.length === 3, '§5.6.2 三档档名恰为三档（normal / reduced / fuzzy）', { detail: `实际 ${JSON.stringify(tierVals)}` })
  ok(tierVals.every((t) => !CST.STATUS_VALUES.includes(t)), '§5.6.2 三档档名与 status 六值不相交（与生命周期解耦）', {
    detail: `交集：${JSON.stringify(tierVals.filter((t) => CST.STATUS_VALUES.includes(t)))}`,
  })

  // 参数是 core 常量视图，不得漂移（双向：两边相等）
  ok(JSON.stringify(PRM.getParam('memory.scoring.channelWeights')) === JSON.stringify(CHW),
    '§11 channelWeights 参数与 core CHANNEL_WEIGHTS 一致（单一真源）')
  const retr = PRM.getParam('memory.retrieval')
  ok(['topK', 'minRel', 'absFloor', 'finalMin', 'mmrLambda', 'graphHops', 'rrfK'].every((k) => retr[k] === ADMIT[k] || (k === 'rrfK' && retr[k] === K)),
    '§11 memory.retrieval 参数与 core ADMIT/rrfK 一致（单一真源）',
    { detail: JSON.stringify(retr) })

  // §5.6.1 权重列必须真的进入融合（不是只写了个数字）；§5.6.2 "w_c 不做二次归一"
  const perChannel = Object.keys(CHW).map((c) => [c, R.fuse({ ranks: { [c]: 1 }, enabled: [c] }).relRaw, CHW[c] / (K + 1)])
  ok(perChannel.every(([, got, want]) => near(got, want, 1e-15)),
    '§5.6.1 六路权重逐路计入 rel_raw = w_c/(k+1)（六路都核对）',
    { detail: JSON.stringify(perChannel) })
  const allSix = R.fuse({ ranks: { L: 1, V: 1, G: 1, T: 1, A: 1, P: 1 }, enabled: Object.keys(CHW) })
  okNum('§5.6.2 六路全排第一 → rel_norm = 1（w_c 直接使用配置值，不做二次归一）', allSix.relNorm, 1, 1e-12)
  okNum('§5.6.2 六路全排第一 → rel_raw = 5.1/61（保留原始量级）', allSix.relRaw, 5.1 / 61, 1e-15)

  // 文档锚：判据所依据的原文必须仍在文档里（文档改动即红）
  assertDocAnchor('T 说明「不得由 T 通道复用」', '不由 T 通道复用', '§5.6.2')
  assertDocAnchor('A 说明「不由 A 通道复用」', '不由 A 通道复用', '§5.6.2')
  assertDocAnchor('P「置顶」', '`intentions` 命中置顶', '§5.6.1')
  assertDocAnchor('降档顺序 quote → detail → gist → 不注入', 'quote → detail → gist → 不注入', '§5.6.3')
  assertDocAnchor('管线总序「六路 → 融合 → 抑制 → MMR → 门槛 → 三档」', '六路 → 融合 → 抑制 → MMR → 门槛 → 三档', '§2.3 步5')
  assertDocAnchor('前瞻加成 +0.10 属 ⑦（与置顶分开）', '命中未到期 intention 且该记忆是其证据', '§5.6.2⑦')
}

/* ════════════════════════════════════════════════════════════════════════════
 * §1 T 时间通道（§5.6.1 第 4 行 / §5.6.2 重排特征表）
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §1 T 时间通道：通道 vs 重排特征必须分开 ──')
{
  const chan = findConst(['CHANNEL_IMPL', 'CHANNEL_IMPLS', 'CHANNELS', 'CHANNEL_TABLE', 'CHANNEL_REGISTRY'], { objectOnly: true })
  const feat = findConst(['RERANK_FEATURES', 'SCORING_FEATURES', 'RERANK_TABLE', 'FEATURES'], { objectOnly: true })
  const hasChan = ok(!!chan, '§5.6.1 六路通道必须机器可读声明（CHANNEL_IMPL 之类，frozen）', {
    cat: 'doc-ambiguous',
    detail: '文档只说"分开"，未规定字段名 → 按纪律 9 要求实现显式声明六路：{kind,source,feature,valueRange}',
  })
  const hasFeat = ok(!!feat, '§5.6.2⑤ 重排特征必须机器可读声明（RERANK_FEATURES 之类，frozen）', {
    cat: 'doc-ambiguous',
    detail: '⑤ 只列五个加数，未规定内部字段名 → 要求实现显式声明 {source,range,weight}',
  })

  if (hasChan && hasFeat) {
    const C = chan.value
    const F = feat.value
    ok(Object.isFrozen(C), '§5.6.1 CHANNEL_IMPL 冻结')
    ok(Object.isFrozen(F), '§5.6.2⑤ RERANK_FEATURES 冻结')
    okArr('§5.6.1 CHANNEL_IMPL 键集恰为六路（双向）', sortedKeys(C), ['A', 'G', 'L', 'P', 'T', 'V'])
    okArr('§5.6.2⑤ RERANK_FEATURES 键集恰为四项（双向）', sortedKeys(F), ['I', 'mood_congruence', 'retention_factor', 'time_fit'])

    /* ══ §5.6.2 · A12：`valueRange` 说的是**哪一层**（原始分还是 RRF 名次分）必须机器可读 ══
     * 文档歧义：§5.6.2 明说"用 rank 而不是原始相似度"，但 §5.6.1 通道表没说通道函数返回哪一层。
     * 后果：`valueRange` 只写 (0, 1/(k+1)] 而不写"这是融合后的名次分"，读者会以为通道返回 RRF 分；
     *       删掉 `valueRangeStage` 后，A12 就只剩散文，判据也无从核对。
     * 形态（实现侧已声明）：六路 valueRange 相同、端点可由 k 与最大名次反推。
     * 纪律 5：合同住在 core；k 从参数体系取，**不写死 60**（rrfK 可调时判据不能漂）。
     */
    const NEEDED = ['feature', 'kind', 'source', 'valueRange', 'valueRangeMaxRank', 'valueRangeStage', 'weight']
    // 允许的"额外键"：每一项都能在文档/歧义登记里找到出处，不是随手挂上去的
    //   hops / edgeMin  → §5.6.1 "1 跳强边，边权 <0.35 截断"
    //   tiebreak / interval → doc-ambiguities（区间内名次口径 / 区间开闭）
    //   signRule        → doc-ambiguities（"同号"是否要求非零）
    // 双向：必需键齐全；且不得出现这两张单子之外的键（多一个就红，逼声明走审核）
    const EXTRA_OK = ['edgeMin', 'hops', 'interval', 'signRule', 'tiebreak']
    for (const c of Object.keys(C)) {
      const keys = Object.keys(C[c] || {}).sort()
      const missing = NEEDED.filter((x) => !keys.includes(x))
      const extra = keys.filter((x) => !NEEDED.includes(x) && !EXTRA_OK.includes(x))
      ok(missing.length === 0 && extra.length === 0,
        `§5.6.2 A12 通道 ${c} 的声明键集必须恰为"七项必需 + 五项可选"（双向）`,
        {
          cat: 'doc-ambiguous',
          detail: `缺：${JSON.stringify(missing)}；未登记：${JSON.stringify(extra)}；`
            + `实际 ${JSON.stringify(keys)}。新增字段必须先进这张单子（并在 doc-ambiguities 有出处）`,
        })
    }
    const stageVals = Object.keys(C).map((c) => C[c] && C[c].valueRangeStage)
    const badStage = Object.keys(C).filter((c) => C[c] && C[c].valueRangeStage !== 'rrf_rank_score')
    ok(stageVals.length === 6 && badStage.length === 0,
      '§5.6.2 A12 六路 valueRangeStage 必须逐字为 rrf_rank_score（删字段或改成 raw_score 都红）',
      {
        cat: 'doc-ambiguous',
        detail: `违规通道 ${JSON.stringify(badStage)}；实际值 ${JSON.stringify(stageVals)}。`
          + '写成 raw_score 会让 valueRange 与 A12 的"融合后名次分"语义不符',
      })

    const kParam = Number(PRM.getParam('memory.retrieval').rrfK)
    for (const c of Object.keys(C)) {
      const ch = C[c] || {}
      const maxRank = ch.valueRangeMaxRank
      ok(Number.isInteger(maxRank) && maxRank > 0,
        `§5.6.2③ 通道 ${c} 的 valueRangeMaxRank 必须是正整数（端点要能反推）`,
        { detail: `实际 ${JSON.stringify(maxRank)}` })
      const lo = Array.isArray(ch.valueRange) ? ch.valueRange[0] : NaN
      const hi = Array.isArray(ch.valueRange) ? ch.valueRange[1] : NaN
      const wantLo = 1 / (kParam + Number(maxRank))
      const wantHi = 1 / (kParam + 1)
      ok(near(lo, wantLo, 1e-15) && near(hi, wantHi, 1e-15),
        `§5.6.2③ 通道 ${c} 的 valueRange 两端必须由 k 与最大名次反推：1/(k+maxRank) 与 1/(k+1)`,
        {
          detail: `lo=${lo} 期望 ${wantLo}；hi=${hi} 期望 ${wantHi}（k=${kParam}, maxRank=${maxRank}）`,
        })
      // 双向：值域必须真的能用 maxRank 解释（不是随便填了个区间）
      ok(lo < hi && lo > 0 && hi <= 1,
        `§5.6.2③ 通道 ${c} 的 valueRange 是 (0,1] 内的升序二元组`,
        { detail: `[${lo}, ${hi}]` })
    }
    // 字段 ↔ 文档登记成对：删字段则 A12 只剩散文（这是我给门禁文档留的同一条纪律）
    ok(/A12/.test(AMBIG) && /rrf/i.test(AMBIG) && /(原始|raw)/i.test(AMBIG),
      '§5.6.2 A12「通道返回原始分还是 RRF 名次分」必须在 doc-ambiguities 登记，valueRangeStage 才有依据',
      { cat: 'doc-ambiguous', detail: 'doc-ambiguities.md 里没有 A12 条目（或没有同时提到 rrf 与原始分）' })

    // ★ 核心分离断言：T 通道不得复用 time_fit（§5.6.2 表 + 注）
    ok(C.T && C.T.feature === null, '§5.6.2 T 通道不得声明 time_fit 作为自己的特征（feature 必须为 null）', {
      detail: `CHANNEL_IMPL.T.feature = ${JSON.stringify(C.T && C.T.feature)}`,
    })
    ok(String(C.T && C.T.source).includes('occurred_at'), '§5.6.1 T 通道来源是 occurred_at（"时间锚 → occurred_at 区间"）', {
      detail: `source=${JSON.stringify(C.T && C.T.source)}`,
    })
    ok(String(F.time_fit && F.time_fit.source).includes('now') || String(F.time_fit && F.time_fit.source).includes('|'),
      '§5.6.2 time_fit 来源是"离现在多久"（新鲜度），与 T 通道的区间归属不同源', {
        cat: 'doc-ambiguous',
        detail: `time_fit.source=${JSON.stringify(F.time_fit && F.time_fit.source)}；文档原话：T 回答"落在问的时间段里吗"，time_fit 回答"离现在多久"`,
      })
    // 值域必须不同：通道分是 1/(k+rank)（≤1/61），time_fit 是 [0,1] 连续量
    const tRange = C.T && C.T.valueRange
    ok(Array.isArray(tRange) && finite(tRange[0]) && finite(tRange[1])
      && tRange[1] <= rankCeil() + 1e-12 && tRange[0] > 0,
      '§5.6.2 T 通道值域 ⊆ (0, 1/(k+1)]（RRF 名次分，不含 0.10 那种加分量）',
      { detail: `CHANNEL_IMPL.T.valueRange=${JSON.stringify(tRange)}，1/(k+1)=${rankCeil()}` })
    const tfRange = F.time_fit && F.time_fit.range
    ok(Array.isArray(tfRange) && tfRange[0] === 0 && tfRange[1] === 1,
      '§5.6.2 time_fit 值域 [0,1]（与 T 通道值域不同 → 两者不可能"同一个量"）',
      { detail: `range=${JSON.stringify(tfRange)}` })
    ok(JSON.stringify(tRange) !== JSON.stringify(tfRange), '§5.6.2 T 通道与 time_fit 值域不同（双向：不是同一个量乘两遍）')
    okNum('§5.6.2⑤ time_fit 权重 = .10 且与参数同源', Number(F.time_fit && F.time_fit.weight), SW.timeFit, 1e-12)

    // 文档未定义"区间内如何排名次（最近？最早？）" → 只要求显式声明
    ok(typeof C.T.tiebreak === 'string' && C.T.tiebreak.length > 0,
      '§5.6.1 T 区间内名次口径（最近/最早）文档未定义 → 实现必须显式声明 tiebreak',
      { cat: 'doc-ambiguous', detail: '文档只写"时间锚 → occurred_at 区间"，未规定区间内排序键' })
    // 文档同样没明说区间开闭（半开 [from,to) 与闭区间在端点差一条记忆）→ 必须显式声明，
    // 且声明必须与行为一致（行为侧在下面用"恰等于端点"的夹具核对）
    ok(typeof C.T.interval === 'string' && /closed|含端点|\[.*\]/.test(C.T.interval),
      '§5.6.1 T 区间开闭（闭/半开）文档未定义 → 实现必须显式声明 interval',
      {
        cat: 'doc-ambiguous',
        detail: `CHANNEL_IMPL.T.interval = ${JSON.stringify(C.T && C.T.interval)}；`
          + '文档只写"时间锚 → occurred_at 区间"。声明为 closed 时，occurred_at === from/to 必须命中（§1 端点夹具核对）',
      })
  } else {
    ok(false, '§1 T 通道分离断言（因声明缺失而无法核对，记实现缺失）', {
      cat: 'impl-missing', detail: 'CHANNEL_IMPL / RERANK_FEATURES 未落地，分离性无法逐项核对',
    })
  }

  // ── 行为侧：time_fit 是"新鲜度"连续量，不是"区间命中" ──
  const tf = needFn(['timeFitOf', 'computeTimeFit', 'timeFitScore', 'timeFit'], '§5.6.2⑤ time_fit 计算入口')
  if (tf) {
    const now = Date.parse('2026-11-09T12:00:00Z')
    const at = (days) => new Date(now - days * 86400000).toISOString()
    const call = (args) => tryCall(tf.fn, [
      [args],
      [args.occurredAt, args.now],
      [args.memory, args.now],
    ])
    const r1 = call({ occurredAt: at(1), now, memory: { occurred_at: at(1) }, occurred_at: at(1), memoryOccurredAt: at(1) })
    const r30 = call({ occurredAt: at(30), now, memory: { occurred_at: at(30) }, occurred_at: at(30), memoryOccurredAt: at(30) })
    const r365 = call({ occurredAt: at(365), now, memory: { occurred_at: at(365) }, occurred_at: at(365), memoryOccurredAt: at(365) })
    const v1 = Number(r1.value); const v30 = Number(r30.value); const v365 = Number(r365.value)
    ok(finite(v1) && finite(v30) && finite(v365), '§5.6.2⑤ time_fit 返回有限数值', {
      cat: 'impl-missing', detail: `1天=${r1.value} 30天=${r30.value} 365天=${r365.value}；错误：${r1.errors.slice(-1)[0] || ''}`,
    })
    ok([v1, v30, v365].every((v) => v >= 0 && v <= 1), '§5.6.2⑤ time_fit ∈ [0,1]', { detail: `[${v1},${v30},${v365}]` })
    ok(v1 >= v30 && v30 >= v365, '§5.6.2⑤ time_fit 随年龄单调不增（"离现在多久就降多少"）', { detail: `[${v1},${v30},${v365}]` })
    ok(v1 > v365, '§5.6.2⑤ time_fit 严格区分新旧（对照：不是恒等返回）', { detail: `${v1} vs ${v365}` })
    // ── 可判别地判"time_fit 只看 |Δt|，参考时刻是「现在」不是「时间锚」"（§5.6.2 L603）──
    // 旧写法只比"候选上带 anchor 字段 / 不带 anchor 字段"，而 `timeFitOf` 根本不读 anchor 字段
    // → 该断言恒真（实现改成"按锚算"也照样绿）。这里拆成三件事，每条都能被改坏：
    //   ① 只变 occurred_at（now 固定）→ 值单调不增（证明真的在看 occurred_at）；
    //   ② 只变 now（occurred_at 固定，往后推 30 天）→ 值单调不增（证明参考时刻真的是 now）；
    //   ③ 带 anchor / 不带 anchor 同值（与锚无关），**且**把同一个锚当 now 用时结果必须差得很大
    //      —— 后半句是对照组，用来证明第 ③ 条不是"函数什么都看不见"的空测。
    const fixedOccurred = at(3)
    const nearAnchor = { from: at(2), to: at(4) }
    const plainCall = () => tryCall(tf.fn, [[{ occurredAt: fixedOccurred, now }], [fixedOccurred, now]])
    const anchoredCall = (anchor) => tryCall(tf.fn, [
      [{ occurredAt: fixedOccurred, now, anchor, timeAnchor: anchor, from: anchor.from, to: anchor.to }],
      [fixedOccurred, now],
    ])
    // ② 只变"现在"：同一条记忆，"现在"往后推 30 天 → 它更老 → time_fit 必须不增
    const nowLater = Date.parse(at(-30))
    const vNow = Number(plainCall().value)
    const vNowLater = Number(tryCall(tf.fn, [[{ occurredAt: fixedOccurred, now: nowLater }], [fixedOccurred, nowLater]]).value)
    ok(finite(vNow) && finite(vNowLater) && vNow > vNowLater,
      '§5.6.2⑤ time_fit 的参考时刻是 now：只把"现在"往后推 30 天（occurred_at 不变），time_fit 必须变小',
      { detail: `now=${vNow} / now+30天=${vNowLater}（occurred_at=${fixedOccurred}）` })
    // ③ 与时间锚无关：anchor 字段不进计算（近锚）
    const anchoredNear = Number(anchoredCall(nearAnchor).value)
    ok(near(anchoredNear, vNow, 1e-12),
      '§5.6.2 time_fit 与时间锚无关：候选上带 anchor 字段与不带，结果必须相同',
      { detail: `带锚=${anchoredNear} 不带锚=${vNow}` })
    // ③-对照：同一个"锚"被当作 now 传进来时，结果必须明显不同 —— 否则上一条恒真
    const farAnchorMs = Date.parse(at(310))
    const farAnchor = { from: at(360), to: at(300) }
    const anchoredFar = Number(anchoredCall(farAnchor).value)
    const anchorAsNow = Number(tryCall(tf.fn, [[{ occurredAt: fixedOccurred, now: farAnchorMs }], [fixedOccurred, farAnchorMs]]).value)
    ok(near(anchoredFar, vNow, 1e-12), '§5.6.2 time_fit 与时间锚无关：把锚挪到 310 天前，结果仍不得变',
      { detail: `远锚=${anchoredFar} 不带锚=${vNow}` })
    ok(Math.abs(anchorAsNow - vNow) > 0.05,
      '§5.6.2 对照（证明上一条不是恒真）：把同一个锚当 now 用时 time_fit 必须明显不同（>0.05）',
      { detail: `锚∈[at(360),at(300)]、|锚−occurred|≈307天 → 当 now 用=${anchorAsNow}；不带锚=${vNow}` })
  }

  // ── 行为侧：T 通道区间命中 ──
  const tch = needFn(['timeChannel', 'channelTime', 'timeHit', 'recallTime', 'timeRanks'], '§5.6.1 T 通道产名次入口')
  if (tch) {
    const inside = { id: 'm-in', occurred_at: '2026-11-02T10:00:00Z', occurredAt: '2026-11-02T10:00:00Z', gist: '上周三去了书店' }
    const outside = { id: 'm-out', occurred_at: '2026-01-02T10:00:00Z', occurredAt: '2026-01-02T10:00:00Z', gist: '去年冬天搬家' }
    const payload = {
      anchor: { from: '2026-10-28T00:00:00Z', to: '2026-11-04T00:00:00Z' },
      timeAnchor: { from: '2026-10-28T00:00:00Z', to: '2026-11-04T00:00:00Z' },
      from: '2026-10-28T00:00:00Z', to: '2026-11-04T00:00:00Z',
      candidates: [inside, outside], memories: [inside, outside], query: '上周三',
    }
    const got = tryCall(tch.fn, [[payload], [payload.candidates, payload.anchor], [payload.candidates, { anchor: payload.anchor }]])
    const res = got.value
    const asMap = (v) => {
      if (!v) return null
      if (v instanceof Map) return new Map(v)
      if (Array.isArray(v)) {
        const ids = v.map((x) => (x && typeof x === 'object' ? (x.id ?? x.memoryId ?? x.memory_id) : x))
        if (dupsOf(ids).length) return { __dup: dupsOf(ids) }   // 纪律 8：转 map 前先验无重复
        return new Map(v.map((x, i) => [ids[i], (x && typeof x === 'object' ? (x.rank ?? i + 1) : i + 1)]))
      }
      if (typeof v === 'object') return new Map(Object.entries(v))
      return null
    }
    const map = asMap(res)
    const okType = ok(map instanceof Map, '§5.6.1 T 通道返回 id→名次 的结构（数组或对象）', {
      cat: 'impl-missing', detail: `实际 ${JSON.stringify(res)}；错误 ${got.errors.slice(-1)[0] || ''}`,
    })
    if (okType) {
      ok(map.has('m-in'), '§5.6.1 T 通道：落在区间内的候选必须命中', { detail: JSON.stringify([...map]) })
      ok(!map.has('m-out'), '§5.6.1 T 通道：区间外候选不得命中（对照）', { detail: JSON.stringify([...map]) })
      ok([...map.values()].every((r) => Number.isInteger(r) && r >= 1), '§5.6.1 T 通道名次为正整数（1 起）', {
        detail: JSON.stringify([...map]),
      })

      /* ── 等号点：区间开闭只看端点能不能命中（`<=→<` 变异体能骗过"内/外"两支）── */
      const anchor = { from: '2026-10-28T00:00:00Z', to: '2026-11-04T00:00:00Z' }
      const edgeTo = { id: 'm-edge-to', occurred_at: anchor.to, occurredAt: anchor.to, gist: '端点-上' }
      const edgeFrom = { id: 'm-edge-from', occurred_at: anchor.from, occurredAt: anchor.from, gist: '端点-下' }
      const before = { id: 'm-before', occurred_at: '2026-10-27T23:59:59.999Z', occurredAt: '2026-10-27T23:59:59.999Z', gist: '差1ms-前' }
      const after = { id: 'm-after', occurred_at: '2026-11-04T00:00:00.001Z', occurredAt: '2026-11-04T00:00:00.001Z', gist: '差1ms-后' }
      const edgeCands = [edgeTo, edgeFrom, before, after]
      const edgeRes = tryCall(tch.fn, [
        [{ candidates: edgeCands, memories: edgeCands, anchor }],
        [edgeCands, anchor],
      ]).value
      const edgeMap = asMap(edgeRes)
      if (ok(edgeMap instanceof Map, '§5.6.1 T 通道端点夹具可调用', {
        cat: 'impl-missing', detail: `实际 ${JSON.stringify(edgeRes)}`,
      })) {
        ok(edgeMap.has('m-edge-to'), '§5.6.1 区间上界是闭的：occurred_at === anchor.to 必须命中（等号点）', {
          detail: `命中集 ${JSON.stringify([...edgeMap.keys()])}`,
        })
        ok(edgeMap.has('m-edge-from'), '§5.6.1 区间下界是闭的：occurred_at === anchor.from 必须命中（等号点）', {
          detail: `命中集 ${JSON.stringify([...edgeMap.keys()])}`,
        })
        ok(!edgeMap.has('m-before'), '§5.6.1 对照：比 from 早 1ms 不得命中（区间不是无限宽）')
        ok(!edgeMap.has('m-after'), '§5.6.1 对照：比 to 晚 1ms 不得命中')
      }
    }
  }
}

/* ════════════════════════════════════════════════════════════════════════════
 * §2 A 情绪通道（§5.6.1 第 5 行 / §5.6.2 重排特征表）
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §2 A 情绪通道：通道 vs mood_congruence 必须分开 ──')
{
  const chan = findConst(['CHANNEL_IMPL', 'CHANNEL_IMPLS', 'CHANNELS', 'CHANNEL_TABLE', 'CHANNEL_REGISTRY'], { objectOnly: true })
  const feat = findConst(['RERANK_FEATURES', 'SCORING_FEATURES', 'RERANK_TABLE', 'FEATURES'], { objectOnly: true })
  if (chan && feat) {
    const C = chan.value
    const F = feat.value
    // ★ 核心分离断言：A 通道不得复用 mood_congruence
    ok(C.A && C.A.feature === null, '§5.6.2 A 通道不得声明 mood_congruence 作为自己的特征（feature 必须为 null）', {
      detail: `CHANNEL_IMPL.A.feature = ${JSON.stringify(C.A && C.A.feature)}`,
    })
    ok(String(C.A && C.A.source).includes('valence'), '§5.6.1 A 通道来源是 valence（"mood 与 valence 同号"）', {
      detail: `source=${JSON.stringify(C.A && C.A.source)}`,
    })
    const aRange = C.A && C.A.valueRange
    ok(Array.isArray(aRange) && aRange[1] <= rankCeil() + 1e-12,
      '§5.6.1 A 通道值域 ≤ 1/(k+1)（名次分，不是"上限 0.10 的加分量"）',
      { detail: `valueRange=${JSON.stringify(aRange)}` })
    ok(aRange && aRange[1] < 0.10 - 1e-12,
      '§5.6.1 A 通道自身贡献不得等于 0.10（0.10 是 mood_congruence 的权重，两者分离）',
      { detail: `A 通道上界=${JSON.stringify(aRange && aRange[1])}，mood_congruence 权重=${SW.moodFit}` })
    const mc = F.mood_congruence || {}
    ok(Array.isArray(mc.range) && mc.range[1] === 1, '§5.6.2⑤ mood_congruence 值域 [0,1]', { detail: JSON.stringify(mc.range) })
    okNum('§5.6.2⑤ mood_congruence 权重 = .10 且与参数同源', Number(mc.weight), SW.moodFit, 1e-12)
    ok(JSON.stringify(aRange) !== JSON.stringify(mc.range), '§5.6.1 A 通道与 mood_congruence 值域不同（不是同一个量）')
    ok(typeof C.A.signRule === 'string' || typeof mc.signRule === 'string',
      '§5.6.1 "同号加分"的口径（是/否要求非零 valence）文档未细化 → 实现必须显式声明 signRule',
      { cat: 'doc-ambiguous' })
  }

  // ── 行为侧：同号加分 / 异号不加 / 上限 0.10 ──
  const mc = needFn(['moodCongruenceOf', 'moodCongruence', 'computeMoodCongruence', 'moodFitOf', 'moodFit'], '§5.6.2⑤ mood_congruence 计算入口')
  if (mc) {
    const call = (memV, moodV) => tryCall(mc.fn, [
      [{ memoryValence: memV, memory_valence: memV, valence: memV, moodValence: moodV, mood_valence: moodV, mood: { valence: moodV }, memory: { valence: memV } }],
      [memV, moodV],
      [{ valence: memV }, moodV],
      [memV, { valence: moodV }],
    ]).value
    const pos = Number(call(0.8, 0.6))
    const neg = Number(call(-0.8, -0.6))
    const opp = Number(call(0.8, -0.6))
    const zero = Number(call(0.0, 0.6))
    ok(finite(pos) && pos > 0, '§5.6.1 同号（正/正）必须加分', { cat: 'impl-missing', detail: `mood_congruence(0.8,0.6)=${pos}` })
    ok(finite(neg) && neg > 0, '§5.6.1 同号（负/负）也必须加分（对照：不是只看正号）', { detail: `(-0.8,-0.6)=${neg}` })
    ok(finite(neg) && finite(pos) && near(neg, pos, 1e-9), '§5.6.1 加分量只取决于"同号"，不取决于符号方向', {
      detail: `正=${pos} 负=${neg}`,
    })
    ok(opp === 0, '§5.6.1 异号不得加分（"同号加分"的逆否）', { detail: `(0.8,-0.6)=${opp}` })
    ok(zero === 0, '§5.6.1 valence=0 不得加分（无符号即无同号）', { detail: `(0.0,0.6)=${zero}` })
    // 上限：无论"0.10 记在权重还是记在特征"，⑤ 里这一项的贡献都不得超过 0.10
    const maxContribution = SW.moodFit * Number(call(1, 1))
    ok(maxContribution <= 0.10 + 1e-12, '§5.6.1 mood 加分上限 0.10（按 ⑤ 的贡献额核对：w_mood × 值 ≤ 0.10）', {
      detail: `w=${SW.moodFit} × value=${call(1, 1)} = ${maxContribution}`,
    })
    const big = Number(call(1, 1))
    const small = Number(call(0.2, 0.2))
    ok(big >= small, '§5.6.1 同号强度越大，加分量不更小（单调）', { detail: `${big} vs ${small}` })
  }
  // 文档未写明"0.10 上限挂在特征还是挂在权重" → 只要求显式声明（与实现是否落地无关，必须现在就判）
  // 注意：不能用"文件里出现过 0.10"这种松口径（A6 的 +0.10 会把它蒙混过关）→ 要求"上限"与 mood 邻近
  ok(/(上限[\s\S]{0,80}(mood|情绪|valence))|((mood|情绪|valence)[\s\S]{0,80}上限)/.test(AMBIG),
    '§5.6.1 "上限 0.10"到底挂在特征还是权重，文档未定义 → doc-ambiguities.md 必须显式登记',
    { cat: 'doc-ambiguous', detail: 'doc-ambiguities.md 里没有"上限 + mood"相邻的条目（A1 只谈命名，A6 的 +0.10 是 ⑦ 的前瞻加成，不是这条）' })

  // ── 行为侧：A 通道同号命中断言 ──
  const ach = needFn(['affectChannel', 'channelAffect', 'moodChannel', 'affectHit', 'moodRanks'], '§5.6.1 A 通道产名次入口')
  if (ach) {
    const same = { id: 'm-same', valence: 0.7, gist: '一起看烟火很开心' }
    const oppo = { id: 'm-oppo', valence: -0.7, gist: '那天很难过' }
    const payload = {
      mood: { valence: 0.6 }, affect: { valence: 0.6 }, currentValence: 0.6, moodValence: 0.6,
      candidates: [same, oppo], memories: [same, oppo],
    }
    const res = tryCall(ach.fn, [[payload], [payload.candidates, payload.mood], [payload.candidates, 0.6]]).value
    const map = res instanceof Map ? new Map(res)
      : Array.isArray(res) ? new Map(res.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId) : x, (x && x.rank) ?? i + 1]))
        : (res && typeof res === 'object' ? new Map(Object.entries(res)) : null)
    const okType = ok(map instanceof Map, '§5.6.1 A 通道返回 id→名次 的结构', { cat: 'impl-missing', detail: JSON.stringify(res) })
    if (okType) {
      ok(map.has('m-same'), '§5.6.1 A 通道：同号候选命中', { detail: JSON.stringify([...map]) })
      ok(!map.has('m-oppo'), '§5.6.1 A 通道：异号候选不得命中（对照）', { detail: JSON.stringify([...map]) })

      /* ── 等号点：valence === 0 没有符号，不能"算作同号"（`v !== 0` 被删掉时会全绿）── */
      const zeroV = { id: 'm-zero', valence: 0, gist: '平静的一天' }
      const zeroCands = [zeroV, same]
      const zeroRes = tryCall(ach.fn, [
        [{ mood: { valence: 0.6 }, moodValence: 0.6, candidates: zeroCands, memories: zeroCands }],
        [zeroCands, { valence: 0.6 }],
      ]).value
      const zeroMap = zeroRes instanceof Map ? new Map(zeroRes)
        : Array.isArray(zeroRes) ? new Map(zeroRes.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId) : x, (x && x.rank) ?? i + 1]))
          : (zeroRes && typeof zeroRes === 'object' ? new Map(Object.entries(zeroRes)) : null)
      if (ok(zeroMap instanceof Map, '§5.6.1 A 通道 valence=0 夹具可调用', {
        cat: 'impl-missing', detail: JSON.stringify(zeroRes),
      })) {
        ok(!zeroMap.has('m-zero'), '§5.6.1 valence === 0 无符号 → 不得命中（等号点）', {
          detail: `命中集 ${JSON.stringify([...zeroMap.keys()])}`,
        })
        ok(zeroMap.has('m-same'), '§5.6.1 对照：同批里 valence 非零同号者仍命中', {
          detail: `命中集 ${JSON.stringify([...zeroMap.keys()])}`,
        })
      }
      // mood 自身为 0 时全场都不该命中（sign(0) 不存在，不能退化成"都算同号"）
      const moodZero = tryCall(ach.fn, [
        [{ mood: { valence: 0 }, moodValence: 0, candidates: zeroCands, memories: zeroCands }],
        [zeroCands, { valence: 0 }],
      ]).value
      const moodZeroMap = moodZero instanceof Map ? new Map(moodZero)
        : Array.isArray(moodZero) ? new Map(moodZero.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId) : x, i + 1]))
          : (moodZero && typeof moodZero === 'object' ? new Map(Object.entries(moodZero)) : null)
      ok(moodZeroMap instanceof Map && moodZeroMap.size === 0,
        '§5.6.1 mood valence === 0 时不得有任何 A 命中（sign(0) 不存在）',
        { detail: `实际 ${JSON.stringify(moodZeroMap ? [...moodZeroMap.keys()] : moodZero)}` })
    }
  }
}

/* ════════════════════════════════════════════════════════════════════════════
 * §3 P 前瞻通道：置顶（§5.6.1）与 ⑦ 加分（§5.6.2）是两件事
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §3 P 前瞻通道：置顶 ≠ +0.10 加分 ──')
{
  const chan = findConst(['CHANNEL_IMPL', 'CHANNEL_IMPLS', 'CHANNELS', 'CHANNEL_TABLE', 'CHANNEL_REGISTRY'], { objectOnly: true })
  if (chan) {
    const C = chan.value
    ok(C.P && C.P.kind === 'pin', '§5.6.1 P 通道身份是"置顶"（pin），不是加权求和', {
      detail: `CHANNEL_IMPL.P.kind=${JSON.stringify(C.P && C.P.kind)}`,
    })
    ok(C.P && C.P.feature === null, '§5.6.2 P 不是重排特征（feature 必须为 null）')
    ok(C.P && C.T && C.P.kind !== C.T.kind, '§5.6.1 P 与 T 的机制不同（置顶 vs 产名次）', {
      detail: `P=${C.P && C.P.kind} T=${C.T && C.T.kind}`,
    })
  }

  // ⑦ 的 +0.10 必须是 core 里的契约常量，且**不等于** P 的通道权重 1.2
  // 注意：数值常量天然不可变，故只要求"住在 core + 值正确 + 不是通道权重"，不要求 Object.isFrozen
  // （第 2 轮修正：上一版 findConst 只收 object，与"读 number"互斥，断言不可满足）
  const bonusHit = findConst(['PROSPECTIVE_BONUS', 'INTENTION_BONUS', 'P_BONUS', 'PROSPECTIVE_ADD', 'INTENTION_BONUS_VALUE'])
  const bonusVal = typeof bonusHit?.value === 'number' ? bonusHit.value : Number(bonusHit?.value)
  ok(finite(bonusVal) && near(bonusVal, 0.10, 1e-12) && bonusVal !== CHW.P,
    '§5.6.2⑦ 前瞻加成 +0.10 必须是住在 core 的契约常量，且不等于通道权重 P=1.2（两件事不得混成一个）',
    {
      cat: 'impl-missing',
      detail: `文档正文只给内联数字；找到 ${bonusHit ? `${bonusHit.mod}.${bonusHit.name}` : '（无该常量）'} = ${bonusHit && bonusHit.value}，CHW.P=${CHW.P}`,
    })
  // 双向：别名常量若同时存在，必须与主名同值（否则两处 .10 会各自漂移）
  const bonusAlias = findConst(['INTENTION_BONUS', 'P_BONUS', 'PROSPECTIVE_ADD', 'INTENTION_BONUS_VALUE'])
  ok(!bonusAlias || near(Number(bonusAlias.value), Number(bonusHit.value), 1e-12),
    '§5.6.2⑦ 若有多个加成别名常量，取值必须相同（不得各写一份 0.10）',
    { detail: `主名=${bonusHit && bonusHit.value} 别名 ${bonusAlias ? `${bonusAlias.name}=${bonusAlias.value}` : '（无）'}` })

  // ── 行为侧（走 §5.6.2 ⑥⑦⑧ 的排序器：rank 已是批 2 的成品） ──
  const nB = { id: 'nB', base: 0.90, gist: 'n-bravo' }
  const pA = { id: 'pA', base: 0.30, gist: 'p-alpha', isIntentionEvidence: true }
  const out = R.rank([pA, nB], { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const byId = (list) => {
    const ids = list.map((x) => x.id)
    okNoDup('§5.6.2 排序结果 id 无重复（纪律 8：转 map 前先验）', ids, { detail: JSON.stringify(ids) })
    return new Map(list.map((x) => [x.id, x]))
  }
  const M = byId(out)
  okArr('§5.6.1 P 命中必须置顶：排第一（尽管 final 更低）', out.map((x) => x.id).slice(0, 1), ['pA'], {
    cat: 'impl-missing',
    detail: `实际顺序 ${JSON.stringify(out.map((x) => x.id))}；pA.final=${M.get('pA')?.final} nB.final=${M.get('nB')?.final}；`
      + '"置顶"属批 3 §5.6.1（排序器目前只做了 ⑦ 的 +0.10）',
  })
  ok(out.every((x) => typeof x.injected === 'boolean'), '§5.6.2 排序结果必须带 injected 布尔（topK 的可判后果）')
  ok(M.get('pA') && M.get('pA').injected === true, '§5.6.2 P 置顶候选仍须过 ⑧ finalMin（此例 .40 ≥ .25，应注入）')
  okNum('§5.6.2⑦ P 加成不得写进 base（base 仍是 .30）', M.get('pA')?.base, 0.30, 1e-12)
  okNum('§5.6.2⑦ P 加成加在 final 上：.30 + .10 = .40', M.get('pA')?.final, 0.40, 1e-9)

  // 加成必须恰好 0.10（对照：同一候选去掉 P 标记）
  const withoutP = R.rank([{ id: 'pA', base: 0.30, gist: 'p-alpha' }], { topK: 5, finalMin: 0.25 })
  const withP = R.rank([{ id: 'pA', base: 0.30, gist: 'p-alpha', isIntentionEvidence: true }], { topK: 5, finalMin: 0.25 })
  okNum('§5.6.2⑦ 加成效额恰为 0.10（不是 0.20/1.0）',
    Number(withP[0]?.final) - Number(withoutP[0]?.final), 0.10, 1e-9,
    { detail: `带P=${withP[0]?.final} 不带P=${withoutP[0]?.final}` })

  // 封顶 1：min(1, final + 0.10)
  const capped = R.rank([{ id: 'cap', base: 0.95, gist: 'cap', isIntentionEvidence: true }], { topK: 5, finalMin: 0.25 })
  okNum('§5.6.2⑦ 加成后封顶 1（min(1, final+0.10)）', capped[0]?.final, 1.0, 1e-12)

  // 加成在"乘法之后"：base .30 × interference .2 = .06，再 +.10 = .16（先加再乘会得 (.40)×.2 = .08）
  const pinned = R.rank([
    { id: 'old', base: 0.30, gist: '甲', factKey: 'fp', createdAt: '2026-01-01T00:00:00Z', isIntentionEvidence: true },
    { id: 'new', base: 0.01, gist: '乙', factKey: 'fp', createdAt: '2026-02-01T00:00:00Z' },
  ], { topK: 5, finalMin: 0.25 })
  const pm = new Map(pinned.map((x) => [x.id, x]))
  okNum('§5.6.2⑦ 加成发生在 ⑥ 三次乘法之后（.30×.2+.10=.16，而非 (.30+.10)×.2=.08）',
    pm.get('old')?.final, 0.16, 1e-9,
    { detail: `final=${pm.get('old')?.final}；interference=${pm.get('old')?.interference}` })

  // 对照：置顶不得改变别人的分数
  const alone = R.rank([nB], { topK: 5, finalMin: 0.25 })
  okNum('§5.6.1 置顶只改顺序，不改他人 final（对照）', alone[0]?.final, M.get('nB')?.final, 1e-12)

  // 置顶 ≠ 免检：final < finalMin 的 P 候选必须 injected=false，但仍排第一
  const lowP = R.rank([
    { id: 'lowP', base: 0.10, gist: 'lp', isIntentionEvidence: true },
    { id: 'hiN', base: 0.80, gist: 'hn' },
  ], { topK: 5, finalMin: 0.25 })
  const lowM = new Map(lowP.map((x) => [x.id, x]))
  ok(lowP[0]?.id === 'lowP', '§5.6.1 置顶优先于分数（final .20 < .80 仍排第一）', {
    cat: 'impl-missing',
    detail: `顺序 ${JSON.stringify(lowP.map((x) => x.id))}；"置顶"属批 3 §5.6.1，排序器尚未实现该机制`,
  })
  // ⑧ 与"是否置顶"无关：按 id 取，保证本条独立可判
  ok(lowM.get('lowP')?.injected === false, '§5.6.2⑧ 终门槛无条件：不达 finalMin 者不得注入（.20 < .25），置顶也不能豁免', {
    detail: `injected=${lowM.get('lowP')?.injected} final=${lowM.get('lowP')?.final}`,
  })
  ok(lowM.get('hiN')?.injected === true, '§5.6.2⑧ 对照：达标者正常注入（.80）', {
    detail: `injected=${lowM.get('hiN')?.injected}`,
  })

  // ── 行为侧：只有"未到期"的前瞻才算命中（§5.6.2⑦ 原话） ──
  const pch = needFn(['prospectiveChannel', 'intentionChannel', 'channelProspective', 'prospectiveHit', 'prospectiveRanks'], '§5.6.1 P 通道产命中入口')
  if (pch) {
    const now = '2026-11-09T12:00:00Z'
    const live = { id: 'i1', status: 'open', due_at: '2026-12-01T00:00:00Z', memory_id: 'm-live' }
    const dead = { id: 'i2', status: 'open', due_at: '2026-10-01T00:00:00Z', memory_id: 'm-dead' }
    const done = { id: 'i3', status: 'done', due_at: '2026-12-01T00:00:00Z', memory_id: 'm-done' }
    const cand = [{ id: 'm-live', gist: 'a' }, { id: 'm-dead', gist: 'b' }, { id: 'm-done', gist: 'c' }]
    const payload = { intentions: [live, dead, done], candidates: cand, memories: cand, now, nowMs: Date.parse(now) }
    const res = tryCall(pch.fn, [[payload], [payload.intentions, payload.candidates, now], [payload.candidates, payload.intentions]]).value
    const map = res instanceof Map ? new Map(res)
      : Array.isArray(res) ? new Map(res.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId ?? x.memory_id) : x, (x && x.rank) ?? i + 1]))
        : (res && typeof res === 'object' ? new Map(Object.entries(res)) : null)
    const okType = ok(map instanceof Map, '§5.6.1 P 通道返回 id→命中 的结构', { cat: 'impl-missing', detail: JSON.stringify(res) })
    if (okType) {
      ok(map.has('m-live'), '§5.6.1 P 通道：未到期 open intention 的证据命中', { detail: JSON.stringify([...map]) })
      ok(!map.has('m-dead'), '§5.6.2⑦ 已到期 intention 不得命中（对照）', { detail: JSON.stringify([...map]) })
      ok(!map.has('m-done'), '§5.6.1 非 open intention 不得命中（对照）', { detail: JSON.stringify([...map]) })

      /* ── 等号点：「未到期」在 due_at === now 上到底算不算（`>`→`>=` 变异体能骗过"过去/未来"两支）── */
      const nowMs = Date.parse(now)
      const atNow = { id: 'i-at-now', status: 'open', due_at: new Date(nowMs).toISOString(), memory_id: 'm-at-now' }
      const lateBy1 = { id: 'i-late-1', status: 'open', due_at: new Date(nowMs + 1).toISOString(), memory_id: 'm-late-1' }
      const edgeCand = [{ id: 'm-at-now', gist: 'x' }, { id: 'm-late-1', gist: 'y' }]
      const edgeRes = tryCall(pch.fn, [
        [{ intentions: [atNow, lateBy1], candidates: edgeCand, memories: edgeCand, now, nowMs }],
        [[atNow, lateBy1], edgeCand, now],
      ]).value
      const edgeMap = edgeRes instanceof Map ? new Map(edgeRes)
        : Array.isArray(edgeRes) ? new Map(edgeRes.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId ?? x.memory_id) : x, (x && x.rank) ?? i + 1]))
          : (edgeRes && typeof edgeRes === 'object' ? new Map(Object.entries(edgeRes)) : null)
      if (ok(edgeMap instanceof Map, '§5.6.1 P 通道到期等号点夹具可调用', {
        cat: 'impl-missing', detail: JSON.stringify(edgeRes),
      })) {
        ok(!edgeMap.has('m-at-now'), '§5.6.2⑦「未到期」是严格大于：due_at === now 不算命中（等号点）', {
          detail: `命中集 ${JSON.stringify([...edgeMap.keys()])}`,
        })
        ok(edgeMap.has('m-late-1'), '§5.6.2⑦ 对照：due_at = now + 1ms 必须命中（不是把未来也挡掉）', {
          detail: `命中集 ${JSON.stringify([...edgeMap.keys()])}`,
        })
      }
    }
  }
}

/* ════════════════════════════════════════════════════════════════════════════
 * §4 管线串联顺序（本文件核心）
 *   文档依据：§5.6.2 ①..⑧ 的编号 + §2.3 步 5「六路 → 融合 → 抑制 → MMR → 门槛 → 三档」
 *   断言"顺序"而非单步：每条都构造成"换序就得到不同结果"的对照夹具
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §4 管线串联顺序 ──')
{
  /* ── 4.0 声明侧：实现必须显式声明阶段顺序 ── */
  const order = findConst(['PIPELINE_ORDER', 'PIPELINE_STAGES', 'RECALL_PIPELINE', 'STAGE_ORDER', 'PIPELINE'], { objectOnly: true })
  const hasOrder = ok(!!order, '§5.6.2 管线阶段顺序必须机器可读声明（PIPELINE_ORDER 之类，frozen）', {
    cat: 'doc-ambiguous',
    detail: '①..⑧ 与 §2.3 步5 两种表述必须落到一处显式声明，否则"串联顺序"无法复核',
  })
  if (hasOrder) {
    const seq = order.value
    ok(Array.isArray(seq) && Object.isFrozen(seq), '§5.6.2 PIPELINE_ORDER 是冻结数组', { detail: `实际 ${Object.prototype.toString.call(seq)}` })
    if (Array.isArray(seq)) {
      const names = seq.map((x) => (typeof x === 'string' ? x : (x && (x.name ?? x.stage ?? x.id)) || ''))
      okNoDup('§5.6.2 阶段不得重复（一个阶段一次）', names, { detail: JSON.stringify(names) })
      // 用文档自己的词表做锚，不发明阶段名；一律大小写不敏感（finalMin / final_min 都算）
      const tokens = [
        ['fuse', /fus|融合|rrf|norm/i],
        ['admit', /admit|准入/i],
        ['interference', /interf|抑制|干扰|suppress/i],
        ['mmr', /mmr|diversit|多样/i],
        ['finalMin', /finalmin|final_min|final-min|终门槛/i],
        ['topK', /topk|top_k|top-k|名额|cap/i],
      ]
      const idx = tokens.map(([label, re]) => [label, names.findIndex((n) => re.test(n))])
      const missing = idx.filter(([, i]) => i < 0).map(([l]) => l)
      ok(missing.length === 0, '§5.6.2 声明里六个阶段都能与文档词表对齐（融合/准入/抑制/MMR/终门槛/topK）', {
        cat: 'doc-ambiguous', detail: `未能对齐：${JSON.stringify(missing)}；实际 ${JSON.stringify(names)}`,
      })
      const ordered = idx.filter(([, i]) => i >= 0)
      const monotone = ordered.every(([, i], n) => n === 0 || i > ordered[n - 1][1])
      ok(monotone, '§5.6.2 声明顺序 = 融合 → 准入 → 干扰 → MMR → finalMin → topK', {
        detail: `实际下标 ${JSON.stringify(idx)}`,
      })
    }
  }

  /* ── 4.1 融合：固定分母，禁止按候选池 min–max 拉伸（§5.6.2③） ── */
  const f1 = R.fuse({ ranks: { L: 1 }, enabled: ['L'] })
  const f2 = R.fuse({ ranks: { L: 2 }, enabled: ['L'] })
  okNum('§5.6.2③ 单通道 rank1 → rel_normal = 1（分子分母同时只算返回的通道）', f1.relNorm, 1, 1e-12)
  okNum('§5.6.2③ 单通道 rank2 → rel_normal = 61/62（固定分母，不把 top1 拉成 1）', f2.relNorm, 61 / 62, 1e-12,
    { detail: `实测 ${f2.relNorm}；若为 1.0 说明做了 min–max 拉伸` })
  okNum('§5.6.2③ 两条名次之比 = 1/(k+rank) 之比（线性固定分母）', f1.relNorm / f2.relNorm, (1 / 61) / (1 / 62), 1e-12)
  // 分母只随 enabled∩returned 变（不是"六路全开就一定除以六路"）
  const fSingle = R.fuse({ ranks: { L: 1 }, enabled: ['L', 'V', 'G', 'T', 'A', 'P'] })
  okNum('§5.6.2③ 未返回的通道从分子分母同时剔除（不是按 0 分稀释）', fSingle.relNorm, 1, 1e-12,
    { detail: `relNorm=${fSingle.relNorm} relRaw=${fSingle.relRaw}` })
  okNum('§5.6.2③ W_max(六路全开) = 5.1/61', R.wMax(['L', 'V', 'G', 'T', 'A', 'P']), 5.1 / 61, 1e-15)

  /* ── 4.2 准入：两道门槛，作用在 rel_normal 上，且与 top1 比（§5.6.2④ + v3.2.6 笔误更正） ── */
  ok(R.admit({ hasValidHit: true, relNorm: 0.2, top1RelNorm: 0.9 }) === false,
    '§5.6.2④ 相对门槛与 top1 比：0.2 < 0.30×0.9（不得拿自己和自己比）', { detail: '若返回 true 说明实现用了自身 rel_norm 当 top1' })
  ok(R.admit({ hasValidHit: true, relNorm: 0.28, top1RelNorm: 0.9 }) === true,
    '§5.6.2④ 对照：0.28 ≥ 0.30×0.9′ = 0.27，且 ≥ absFloor → 通过', { detail: `0.27 vs 0.28` })
  ok(R.admit({ hasValidHit: true, relNorm: 0.049, top1RelNorm: 0.05 }) === false,
    '§5.6.2④ 绝对门槛独立生效：全场都差时排第一也不放行（absFloor=.05）')
  ok(R.admit({ hasValidHit: false, relNorm: 1, top1RelNorm: 1 }) === false,
    '§5.6.2④ hasValidHit=false 时 rel_norm 再高也不准入（两道独立判断）')
  // 「absFloor 不是多路命中门槛」：单通道高分的候选必须能过
  const oneCh = R.fuse({ ranks: { L: 1 }, enabled: ['L', 'V'] })
  ok(R.hasValidHit({ hits: { L: { score: 3.2 } }, enabled: ['L', 'V'] }) === true && R.admit({ hasValidHit: true, relNorm: oneCh.relNorm, top1RelNorm: oneCh.relNorm }) === true,
    '§5.6.2 单通道命中即可准入（不得以"通道命中数量"作隐式门槛）',
    { detail: `relNorm=${oneCh.relNorm}` })
  ok(R.hasValidHit({ hits: { L: { score: NaN } }, enabled: ['L'] }) === false,
    'R23 hasValidHit 要求分数为有限数值（NaN 不算命中）')
  ok(R.hasValidHit({ hits: { V: { score: 1 } }, enabled: ['L'] }) === false,
    'R23 hasValidHit 只统计已启用通道')

  /* ── 4.2b 等号点：④ 的两道门槛都写 `≥`，⑧ 写 `final < finalMin → 不进` ──
   * 这些边界只有"恰好等于阈值"的夹具能钉住；`≥→>` 或 `<→≤` 的变异体能骗过"高一点/低一点"两支。 */
  ok(R.admit({ hasValidHit: true, relNorm: 0.05, top1RelNorm: 0.1 }) === true,
    '§5.6.2④ absFloor 含等号：rel_norm === .05 通过（此时 .30×top1=.03 不更严）',
    { detail: '若 false 说明实现把 ≥ 写成了 >' })
  ok(R.admit({ hasValidHit: true, relNorm: 0.0499, top1RelNorm: 0.1 }) === false,
    '§5.6.2④ 对照：.0499 不通过')
  ok(R.admit({ hasValidHit: true, relNorm: 0.15, top1RelNorm: 0.5 }) === true,
    '§5.6.2④ minRel 含等号：rel_norm === .30×top1 = .15 通过',
    { detail: '若 false 说明相对门槛把 ≥ 写成了 >' })
  ok(R.admit({ hasValidHit: true, relNorm: 0.1499, top1RelNorm: 0.5 }) === false,
    '§5.6.2④ 对照：.1499 不通过（相对门槛确实生效，不是只剩 absFloor）')
  const eqMinPass = R.rank([{ id: 'eqp', base: 0.25, gist: '甲' }], { topK: 5, finalMin: 0.25 })
  const eqMinFail = R.rank([{ id: 'eqf', base: 0.2499, gist: '甲' }], { topK: 5, finalMin: 0.25 })
  ok(eqMinPass[0]?.injected === true,
    '§5.6.2⑧ finalMin 含等号：final === .25 必须注入（原文是"final **<** finalMin → 不进"）',
    { detail: `final=${eqMinPass[0]?.final} injected=${eqMinPass[0]?.injected}` })
  ok(eqMinFail[0]?.injected === false, '§5.6.2⑧ 对照：.2499 不注入', {
    detail: `final=${eqMinFail[0]?.final}`,
  })

  /* ── 4.3 干扰：同 fact_key 只留最新；同实体 >3 条逐条 ×0.8（§5.6.2⑥ + A7） ── */
  const factPool = [
    { id: 'f-new', base: 0.1, factKey: 'k', createdAt: '2026-03-01T00:00:00Z' },
    { id: 'f-old', base: 0.1, factKey: 'k', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'f-mid', base: 0.1, factKey: 'k', createdAt: '2026-02-01T00:00:00Z' },
  ]
  const fi = R.interference(factPool)
  okNum('§5.6.2⑥ 同 fact_key 最新一条不罚（对照）', fi['f-new'], 1, 1e-12)
  okNum('§5.6.2⑥ 同 fact_key 其余 ×0.2（中）', fi['f-mid'], 0.2, 1e-12)
  okNum('§5.6.2⑥ 同 fact_key 其余 ×0.2（旧）', fi['f-old'], 0.2, 1e-12)
  const entPool = [1, 2, 3, 4, 5].map((n) => ({ id: `e${n}`, base: 0.1, entityId: 'E', createdAt: `2026-0${n}-01T00:00:00Z` }))
  const ei = R.interference(entPool)
  okNum('§5.6.2⑥ 同实体前 3 条不罚（对照）', ei.e3, 1, 1e-12)
  okNum('§5.6.2⑥ 同实体第 4 条 ×0.8', ei.e4, 0.8, 1e-12)
  okNum('§5.6.2⑥ 同实体第 5 条 ×0.64（累计读法）', ei.e5, 0.64, 1e-12)
  ok(/累计/.test(AMBIG) && /0\.8/.test(AMBIG),
    '§5.6.2⑥「逐条 ×0.8」是累计还是固定，文档未定义 → A7 必须显式登记（且与实现同读法）',
    { cat: 'doc-ambiguous', detail: '若实现改成固定 0.8，本条与第 5 条 ×0.64 会同时红，形成互证' })

  /* ── 4.4 ★ 顺序 A：干扰在 MMR 之前（MMR 的贪心顺序按 base×interference 排） ── */
  // 夹具：X 与 Y 共享 0.8 相似度；X 被同 fact_key 罚到 0.2
  //   按 base 排：X(.60) → Y(.30)  ⇒ MMR 先吃 X，Y 被相似度罚 → Y.final=.228
  //   按 base×int 排：Y(.30) → X(.12) ⇒ 文档顺序 → Y.final=.30, X.final=.0912
  const X = { id: 'X', base: 0.60, gist: '甲乙丙丁戊己', factKey: 'fx', createdAt: '2026-01-01T00:00:00Z' }
  const Y = { id: 'Y', base: 0.30, gist: '甲乙丙丁戊庚' }
  const Z = { id: 'Z', base: 0.01, gist: '辛壬癸子丑寅', factKey: 'fx', createdAt: '2026-06-01T00:00:00Z' }
  const orderA = R.rank([X, Y, Z], { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const MA = new Map(orderA.map((x) => [x.id, x]))
  okNoDup('§4.4 排序结果 id 无重复', orderA.map((x) => x.id), { detail: JSON.stringify(orderA.map((x) => x.id)) })
  okArr('§4.4 干扰先于 MMR：第一顺位是 Y 而非 X（顺序随 ×0.2 翻转）',
    orderA.map((x) => x.id).slice(0, 1), ['Y'],
    { detail: `实际 ${JSON.stringify(orderA.map((x) => x.id))}` })
  okNum('§4.4 Y.final = .30（未被相似度罚，说明它先被 MMR 选中）', MA.get('Y')?.final, 0.30, 1e-9,
    { detail: `Y.final=${MA.get('Y')?.final}；若为 .228 说明 MMR 用了未经干扰的顺序` })
  okNum('§4.4 X.final = .60×.2×.76 = .0912（先干扰后 MMR）', MA.get('X')?.final, 0.0912, 1e-6,
    { detail: `X.final=${MA.get('X')?.final}；若为 .60 说明干扰在 MMR 之后` })
  ok(MA.get('X')?.injected === false, '§4.4 同一夹具下"先干扰"与"后干扰"得到不同注入集合：只注入 {Y}', {
    detail: `注入集合 ${JSON.stringify(orderA.filter((x) => x.injected).map((x) => x.id))}；若含 X 则顺序错`,
  })
  // 对照：去掉 fact_key（不再被罚）→ 顺序翻回 X 在前，证明上面差异确实来自干扰
  const orderActl = R.rank([{ ...X, factKey: null }, Y, Z], { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  ok(orderActl[0]?.id === 'X', '§4.4 对照：撤销 ×0.2 后 X 回到第一顺位（差异确实来自干扰，不是夹具巧合）', {
    detail: `实际 ${JSON.stringify(orderActl.map((x) => x.id))}`,
  })

  /* ── 4.5 ★ 顺序 B：MMR 在 finalMin 之前（不达门槛者仍参与"已选"，不许先过滤） ── */
  // 夹具：s 与 c2 相似(0.6)→c2 被罚到 .246 < .25（不注入）；c3 与 c2 相似(0.4)、与 s 相似(0)
  //   先 MMR 后 finalMin → c3 的 diversity 受 c2 影响 → final .2552
  //   先 finalMin 后 MMR → c2 已被删 → c3 的 diversity=1 → final .29
  const S = { id: 's', base: 0.60, gist: '甲乙丙丁戊己' }
  const C2 = { id: 'c2', base: 0.30, gist: '丙丁戊己庚辛' }
  const C3 = { id: 'c3', base: 0.29, gist: '己庚辛壬癸子' }
  const full = R.rank([S, C2, C3], { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const trimmed = R.rank([S, C3], { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const MF = new Map(full.map((x) => [x.id, x]))
  const MT = new Map(trimmed.map((x) => [x.id, x]))
  ok(MF.get('c2')?.injected === false, '§4.5 夹具自检：c2 确实不达 finalMin（.246 < .25）', {
    detail: `c2.final=${MF.get('c2')?.final}`,
  })
  ok(MF.get('c3')?.injected === true && MT.get('c3')?.injected === true, '§4.5 夹具自检：c3 两次都达标（对照非空转）', {
    detail: `full=${MF.get('c3')?.final} trimmed=${MT.get('c3')?.final}`,
  })
  ok(Number(MF.get('c3')?.mmrDiversity) < 1,
    '§4.5 c3 在完整池里被相似度惩罚（diversity < 1，说明 MMR 确实看到了 c2）',
    { detail: `diversity=${MF.get('c3')?.mmrDiversity}` })
  ok(Number(MF.get('c3')?.final) < Number(MT.get('c3')?.final) - 1e-6,
    '§4.5 ★ MMR 先于 finalMin：不达门槛的相似候选仍参与"已选"，故完整池的 c3.final 必须更小',
    { detail: `完整池=${MF.get('c3')?.final} 删掉c2后=${MT.get('c3')?.final}；相等即说明先按 finalMin 过滤了` })
  okNum('§4.5 定量核对 c3（先 MMR）= .29×.88 = .2552', MF.get('c3')?.final, 0.2552, 1e-4)
  okNum('§4.5 定量核对 c3（删掉 c2）= .29×1 = .29', MT.get('c3')?.final, 0.29, 1e-9)

  /* ── 4.6 ★ 顺序 C：finalMin 在 topK 之前（不够格的不得占名额） ── */
  // 夹具：c2 分数很高但不达 finalMin（被 c1 的同一 content_hash 罚到 .245）
  // 注意 gist 全为单字：2-gram 集为空 → 两两相似度为 0，只有 contentHash 那一对相似（夹具必须只剩一个变量）
  const fPool = [
    { id: 'c1', base: 0.40, gist: '甲', contentHash: 'H-ALPHA' },
    { id: 'c2', base: 0.35, gist: '甲', contentHash: 'H-ALPHA' },
    { id: 'c3', base: 0.30, gist: '乙' },
    { id: 'c4', base: 0.29, gist: '丙' },
    { id: 'c5', base: 0.28, gist: '丁' },
    { id: 'c6', base: 0.27, gist: '戊' },
    { id: 'c8', base: 0.26, gist: '己' },
    { id: 'c7', base: 0.05, gist: '庚' },
  ]
  const res1 = R.rank(fPool, { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const M1 = new Map(res1.map((x) => [x.id, x]))
  ok(res1.length === fPool.length, '§5.6.2 topK 满额后其余候选必须仍在返回列表里（不得静默截断）', {
    cat: 'doc-ambiguous',
    detail: `输入 ${fPool.length} 条，返回 ${res1.length} 条；文档未明说是否返回全量 → 已要求实现显式声明（见 4.8）`,
  })
  okNum('§4.6 夹具自检：c2 final = .245 < finalMin=.25（不占名额）', M1.get('c2')?.final, 0.245, 1e-9)
  okNum('§4.6 夹具自检：c8 final = .26 ≥ finalMin（够格，应能补位）', M1.get('c8')?.final, 0.26, 1e-9)
  const injectedIds = res1.filter((x) => x.injected).map((x) => x.id)
  okArrStrict('§4.6 ★ finalMin 先于 topK：注入集 = c1,c3,c4,c5,c6（c2 不占名额，c6 补位）',
    injectedIds, ['c1', 'c3', 'c4', 'c5', 'c6'], (x) => typeof x === 'string',
    { detail: `实际 ${JSON.stringify(injectedIds)}；若只有 4 条说明 c2 占了名额（topK 先于 finalMin）` })
  ok(injectedIds.length <= ADMIT.topK, '§5.6.2 注入数不得超过 topK=5', { detail: `实际 ${injectedIds.length}` })

  /* ── 4.7 ★ 顺序 D：topK 按 MMR 重排后的 final 取前 K（"重排"是动词） ── */
  // 夹具：6 条全部达标；c2 与 c1 同 hash → final .35 落到第 6 名
  const f2Pool = [
    { id: 'd1', base: 0.52, gist: '甲', contentHash: 'H-A' },
    { id: 'd2', base: 0.50, gist: '甲', contentHash: 'H-A' },
    { id: 'd3', base: 0.40, gist: '乙' },
    { id: 'd4', base: 0.39, gist: '丙' },
    { id: 'd5', base: 0.38, gist: '丁' },
    { id: 'd6', base: 0.36, gist: '戊' },
  ]
  const res2 = R.rank(f2Pool, { topK: 5, finalMin: 0.25, mmrLambda: 0.7 })
  const M2 = new Map(res2.map((x) => [x.id, x]))
  okNum('§4.7 夹具自检：d2 final = .35（相似度λ=.7 罚过）', M2.get('d2')?.final, 0.35, 1e-9)
  const inj2 = res2.filter((x) => x.injected).map((x) => x.id)
  okArrStrict('§4.7 ★ topK 取 MMR 重排后的前 5：d2 落到第 6 名，被挤掉的是 d2 而不是 d6',
    [...inj2].sort(), ['d1', 'd3', 'd4', 'd5', 'd6'], (x) => typeof x === 'string',
    {
      detail: `实际注入 ${JSON.stringify(inj2)}；若含 d2 说明 topK 用的是未经 MMR 的旧序。`
        + '本条读法：⑥"重排"在前、§11 topK 只封顶 → 取 final 前 5；若文档裁决"topK 按旧序取、MMR 只算分"，本条应改判 doc-ambiguous',
    })
  // 输出顺序本身必须是 final 降序（"重排"的可见后果）
  const finals = res2.map((x) => Number(x.final))
  ok(finals.every((v, i) => i === 0 || finals[i - 1] >= v - 1e-12),
    '§5.6.2⑥ MMR 是"重排"：返回顺序必须按 final 非增',
    {
      detail: `实际 final 序列 ${JSON.stringify(finals)}；`
        + '若实现按"base×干扰"旧序返回，则 MMR 只当了乘数、没当重排',
    })

  /* ── 4.8 文档未定义点：返回全量 vs 截断，必须显式声明 ── */
  ok(/topK[\s\S]{0,120}(全量|返回全部|返回列表|仍返回)/.test(AMBIG) || /(全量|返回全部)[\s\S]{0,120}topK/.test(AMBIG),
    '§5.6.2 「topK 满额后其余候选是否仍出现在返回列表」文档未定义 → 实现必须显式声明',
    { cat: 'doc-ambiguous', detail: '未见 doc-ambiguities.md 相关条目（本判据按"返回全量"核对，声明须与行为一致）' })

  /* ── 4.9 门槛参数必须来自参数体系（不是硬编码） ── */
  const retr = PRM.getParam('memory.retrieval')
  try {
    try {
      PRM.setParam('memory.retrieval', { ...retr, finalMin: 0.99 })
      const hiMin = R.rank([{ id: 'x', base: 0.9, gist: 'x' }], { topK: 5 })
      ok(hiMin[0]?.injected === false, '§11 finalMin 由参数驱动：调到 .99 后 .90 的候选不得注入')
      PRM.setParam('memory.retrieval', { ...retr, finalMin: retr.finalMin, topK: 1 })
      const resTk = R.rank([{ id: 'a', base: 0.9, gist: 'a' }, { id: 'b', base: 0.8, gist: 'b' }], {})
      ok(resTk.filter((x) => x.injected).length === 1, '§11 topK 由参数驱动：调到 1 后最多注入 1 条', {
        detail: `实际 ${resTk.filter((x) => x.injected).length}`,
      })
    } finally {
      PRM.setParam('memory.retrieval', retr)
    }
  } catch (e) {
    ok(false, '§11 门槛参数必须可经参数体系调整（setParam 路径可用，且不会被拒绝）', {
      cat: 'impl-wrong', detail: String(e && e.message ? e.message : e),
    })
  }

  /* ── 4.10 不得改写输入（判据的对照） ── */
  const before = JSON.stringify(fPool)
  R.rank(fPool, { topK: 5, finalMin: 0.25 })
  ok(JSON.stringify(fPool) === before, '§5.6.2 排序器不得就地改写候选对象（输入快照前后一致）')

  /* ── 4.11 ★ finalMin 与 topK 的**顺序**：不达门槛者不得占名额 ──
   * 为什么必须用"置顶且不达标"打头：
   *   输出已按 final 降序，而不达标者的 final 必然 < finalMin ≤ 达标者的 final，
   *   所以不达标者天然沉底 —— 此时"先占名额"与"先判门槛"结果完全相同（等价变异体，
   *   任何判据都抓不到，不该浪费断言）。只有"置顶"能把一个不达标者顶到队首，
   *   顺序差才会显形：先占名额 → 队首两张废牌吃掉名额 → 一条都注不进去。 */
  const slotPool = [
    { id: 'p-fail-hi', base: 0.14, gist: '甲', isIntentionEvidence: true },   // +.10 = .24 < .25
    { id: 'p-fail-lo', base: 0.10, gist: '乙', isIntentionEvidence: true },   // +.10 = .20 < .25
    { id: 'ok-1', base: 0.34, gist: '丙' },
    { id: 'ok-2', base: 0.32, gist: '丁' },
    { id: 'ok-3', base: 0.30, gist: '戊' },
  ]
  const slotRes = R.rank(slotPool, { topK: 2, finalMin: 0.25, mmrLambda: 0.7 })
  const slotM = new Map(slotRes.map((x) => [x.id, x]))
  okNum('§4.11 夹具自检：p-fail-hi final = .24 < finalMin（不达标）', slotM.get('p-fail-hi')?.final, 0.24, 1e-9,
    { detail: `final=${slotM.get('p-fail-hi')?.final}` })
  okNum('§4.11 夹具自检：ok-3 final = .30 ≥ finalMin（达标但名额只有 2）', slotM.get('ok-3')?.final, 0.30, 1e-9)
  ok(slotRes[0]?.id === 'p-fail-hi', '§4.11 夹具自检：不达标的置顶候选确实排在队首（否则本条无判别力）', {
    detail: `顺序 ${JSON.stringify(slotRes.map((x) => x.id))}`,
  })
  okArrStrict('§4.11 ★ 不达 finalMin 者不得占 topK 名额：注入集恰为 ok-1, ok-2',
    slotRes.filter((x) => x.injected).map((x) => x.id), ['ok-1', 'ok-2'], (x) => typeof x === 'string',
    {
      detail: `实际注入 ${JSON.stringify(slotRes.filter((x) => x.injected).map((x) => x.id))}；`
        + '注入为空/只有 1 条 ⇒ topK 先占名额、finalMin 后判（顺序反了）',
    })
  ok(slotM.get('p-fail-hi')?.injected === false && slotM.get('p-fail-lo')?.injected === false,
    '§4.11 对照：两张"置顶废牌"都不得注入（⑧ 无条件，置顶不豁免）')
  ok(slotRes.filter((x) => x.injected).length === 2,
    '§4.11 对照：名额确实被两个达标者用满（不是"少注入就绿"）',
    { detail: `实际 ${slotRes.filter((x) => x.injected).length}` })
}

/* ════════════════════════════════════════════════════════════════════════════
 * §5 §5.6.3 三档精度
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §5 §5.6.3 三档精度 ──')
{
  /* ── 5.1 降档链 quote → detail → gist → 不注入 ── */
  okArrStrict('§5.6.3 降档链 nextTier: quote→detail→gist→null',
    [R.nextTier('quote'), R.nextTier(R.nextTier('quote')), R.nextTier(R.nextTier(R.nextTier('quote')))],
    ['detail', 'gist', null], (x) => x === null || typeof x === 'string')
  ok(R.nextTier('gist') === null, '§5.6.3 gist 之后是"不注入"（不得从 gist 回到 quote）', {
    detail: `实际 ${JSON.stringify(R.nextTier('gist'))}`,
  })

  const db = newDb()
  const nowMs = Date.parse('2026-11-09T12:00:00Z')
  const idAt = (d) => new Date(nowMs - d * 86400000).toISOString()
  const quoteText = '原'.repeat(PREC.quoteMaxChars)          // 120 字
  const detailText = '细'.repeat(PREC.detailMaxChars)         // 150 字
  const gistText = '概'.repeat(PREC.gistMaxChars)            // 40 字
  const rows = {}
  rows.q = insertRow(db, 'memories', {
    id: 'm-quote', memory_type: 'episodic', status: 'active', memory_strength: 1, r_strength: 1,
    gist: gistText, detail: detailText, quote: quoteText, content: '原始正文-不可删',
    occurred_at: idAt(2), arousal: 0.9, valence: 0.5, created_at: idAt(2), content_hash: 'HQ',
  })
  // ★ detail 档只在"没有 quote"时可达：降档链是 quote 优先（§5.6.3 "quote → detail → gist"），
  //   而 quote(≤120) 一旦存在且放得下就永远先被选走 → 用带 quote 的行测 detail 配额是**空转**。
  rows.d = insertRow(db, 'memories', {
    id: 'm-detail', memory_type: 'episodic', status: 'active', memory_strength: 1, r_strength: 1,
    gist: gistText, detail: detailText, quote: null, content: '原始正文-不可删',
    occurred_at: idAt(3), arousal: 0.8, valence: 0.4, created_at: idAt(3), content_hash: 'HD',
  })
  rows.old = insertRow(db, 'memories', {
    id: 'm-old', memory_type: 'episodic', status: 'active', memory_strength: 1, r_strength: 1,
    gist: gistText, detail: detailText, quote: null, content: '原始正文-不可删',
    occurred_at: idAt(30), arousal: 0.2, valence: 0.1, created_at: idAt(30), content_hash: 'HO',
  })

  const ap = needFn(['applyPrecision', 'projectPrecision', 'fitPrecision', 'degradePrecision'], '§5.6.3 三档投影入口')
  const memOf = (r) => ({
    id: r.id, memoryId: r.id, memory_id: r.id, memory: r,
    gist: r.gist, detail: r.detail, quote: r.quote,
    arousal: r.arousal, occurred_at: r.occurred_at, occurredAt: r.occurred_at,
    memoryType: r.memory_type, memory_type: r.memory_type, now: nowMs, nowMs,
  })
  const runAp = (items, budgetChars) => {
    if (!ap) return null
    const got = tryCall(ap.fn, [
      [items, { budgetChars, now: nowMs, nowMs, memoryBudget: budgetChars }],
      [items, budgetChars],
      [{ items, budgetChars, now: nowMs }],
    ])
    if (got.value === undefined) {
      failures.push({ name: '§5.6.3 三档投影调用失败', cat: 'impl-missing', detail: JSON.stringify(got.errors.slice(-2)) })
      return null
    }
    const v = got.value
    if (Array.isArray(v)) return v.map((x, i) => ({ raw: x, id: fieldOf(x, ['id', 'memoryId', 'memory_id']) ?? items[i]?.id, tier: fieldOf(x, ['tier', 'precision', 'level']) ?? null, text: fieldOf(x, ['text', 'body', 'content']) ?? null, injected: fieldOf(x, ['injected', 'include', 'emit']) ?? null }))
    const list = v.items || v.results || v.list
    if (Array.isArray(list)) return list.map((x, i) => ({ raw: x, id: fieldOf(x, ['id', 'memoryId', 'memory_id']) ?? items[i]?.id, tier: fieldOf(x, ['tier', 'precision', 'level']) ?? null, text: fieldOf(x, ['text', 'body', 'content']) ?? null, injected: fieldOf(x, ['injected', 'include', 'emit']) ?? null }))
    return null
  }

  const bigBudget = runAp([memOf(rows.q)], 400)
  if (ok(!!bigBudget, '§5.6.3 三档投影返回按输入对齐的数组（或 {items}）', { cat: 'impl-missing' })) {
    const q = bigBudget[0]
    okArrStrict('§5.6.3 结果 tier 必须 ∈ PRECISION_TIERS ∪ {null}',
      [q.tier === null ? null : q.tier], ['quote'], (x) => x === null || R.PRECISION_TIERS.includes(x),
      { detail: `实际 ${JSON.stringify(q.tier)}` })
    ok(typeof q.injected === 'boolean', '§5.6.3 结果必须带 injected 布尔')

    // 体积（双向：不超上限，且不把内容削到无意义）
    ok(String(q.text ?? '').length <= PREC.quoteMaxChars, '§5.6.3 quote 档 ≤120 字', { detail: `${String(q.text ?? '').length}` })
    // 降档顺序（用**有 quote** 的行）：预算 200 时 quote(120) 与 detail(150) 都放得下 → 必须先给 quote
    const t200 = runAp([memOf(rows.q)], 200)
    const t145 = runAp([memOf(rows.q)], 145)
    const t100 = runAp([memOf(rows.q)], 100)
    const t45 = runAp([memOf(rows.q)], 45)
    const t30 = runAp([memOf(rows.q)], 30)
    ok(t200 && t200[0]?.tier === 'quote', '§5.6.3 降档顺序第一步：quote 放得下时优先给 quote（不是 detail）', {
      detail: `budget=200 → tier=${JSON.stringify(t200 && t200[0]?.tier)}；若给 detail 说明顺序反了`,
    })
    // 预算 145：quote(120) 放得下 → quote（detail 150 放不下）
    ok(t145 && t145[0]?.tier === 'quote', '§5.6.3 预算 145：quote(≤120) 仍应命中，不得跳过它直接降档', {
      detail: `tier=${JSON.stringify(t145 && t145[0]?.tier)}`,
    })
    // 预算 100：quote/detail 都放不下，gist(40) 放得下 → 必须降到 gist，而不是"不注入"
    ok(t100 && t100[0]?.tier === 'gist' && t100[0]?.injected === true,
      '§5.6.3 预算 100：必须降到 gist（不得从 quote 直接跳到"不注入"）',
      { detail: `tier=${JSON.stringify(t100 && t100[0]?.tier)} injected=${JSON.stringify(t100 && t100[0]?.injected)}` })
    ok(t100 && String(t100[0]?.text ?? '').length <= PREC.gistMaxChars, '§5.6.3 gist 档 ≤40 字', {
      detail: `${t100 && String(t100[0]?.text ?? '').length}`,
    })
    // 预算 45：只有 gist 放得下
    ok(t45 && t45[0]?.tier === 'gist', '§5.6.3 预算 45：gist(40) 仍放得下 → 仍注入 gist', {
      detail: `tier=${JSON.stringify(t45 && t45[0]?.tier)}`,
    })
    // 预算 30：连 gist 都放不下 → 不注入（§5.6.3 链尾）
    ok(t30 && t30[0]?.injected === false && (t30[0]?.tier === null || t30[0]?.tier === undefined),
      '§5.6.3 降档链尾：预算 30 时"不注入"（tier=null, injected=false）',
      { detail: `tier=${JSON.stringify(t30 && t30[0]?.tier)} injected=${JSON.stringify(t30 && t30[0]?.injected)}` })
    // "不注入"不得退化成"把正文截断到预算"（CUT-P0..P5 裁剪属批 5 §7.4，本批不做）
    const t30text = String((t30 && t30[0]?.text) ?? '')
    ok(t30text.length === 0,
      '§5.6.3 链尾是"不注入"，不是"截断到预算"（裁剪属批 5 CUT-P0..P5）',
      { detail: `返回文本长度 ${t30text.length}` })

    /* ── detail 档（用**无 quote** 的行，否则永远停在 quote → 这一段全是空转）──
     * detail(150) 比 quote(120) 更长，所以"预算够不够"永远不能让 detail 冒出来；
     * detail 只在 quote 缺席时才可达。上一版用带 quote 的行测 detail 配额，
     * 结果 every item 都是 quote，"detail 张数 ≤1"永远满足 —— 变异体能骗过。 */
    const d400 = runAp([memOf(rows.d)], 400)
    ok(d400 && d400[0]?.tier === 'detail', '§5.6.3 detail 档可达：无 quote 且 150 字放得下 → 必须给 detail', {
      detail: `tier=${JSON.stringify(d400 && d400[0]?.tier)}；若也是 quote/gist 说明 detail 档根本没实现`,
    })
    ok(d400 && d400[0]?.injected === true, '§5.6.3 detail 档注入（injected=true）')
    ok(d400 && String(d400[0]?.text ?? '').length <= PREC.detailMaxChars, '§5.6.3 detail 档 ≤150 字', {
      detail: `${d400 && String(d400[0]?.text ?? '').length}`,
    })
    const d145 = runAp([memOf(rows.d)], 145)
    ok(d145 && d145[0]?.tier === 'gist' && d145[0]?.injected === true,
      '§5.6.3 预算 145：detail(150) 差 5 字放不下 → 降到 gist（不得直接不注入）',
      { detail: `tier=${JSON.stringify(d145 && d145[0]?.tier)}` })
    const d100 = runAp([memOf(rows.d)], 100)
    ok(d100 && d100[0]?.tier === 'gist' && d100[0]?.injected === true,
      '§5.6.3 预算 100：detail(150) 放不下 → gist', { detail: `tier=${JSON.stringify(d100 && d100[0]?.tier)}` })

    // §5.6.3 "何时用" 作为 detail 资格判定（具体档位断言，不再只查"∈ 三档"）
    const elig = runAp([memOf(rows.d), memOf(rows.old)], 400)
    if (ok(Array.isArray(elig) && elig.length === 2, '§5.6.3 多输入时结果按输入对齐（长度相等）')) {
      const byId = new Map(elig.map((x) => [x.id, x]))
      ok(byId.get('m-detail')?.tier === 'detail',
        '§5.6.3 3 天且 arousal .8 的 episodic 有资格上 detail（"事件型且 ≤7 天 / arousal ≥.7"）',
        { detail: `tier=${JSON.stringify(byId.get('m-detail')?.tier)}` })
      ok(byId.get('m-old')?.tier === 'gist',
        '§5.6.3 30 天且 arousal .2 的记忆资格不满足 → 降到 gist（不是 detail，也不是不注入）',
        { detail: `tier=${JSON.stringify(byId.get('m-old')?.tier)}` })
      ok(byId.get('m-old')?.injected === true, '§5.6.3 对照：资格不满足只是降档，不是不注入')
      okNoDup('§5.6.3 结果 id 无重复（纪律 8）', elig.map((x) => x.id), { detail: JSON.stringify(elig.map((x) => x.id)) })
      // 1 张/轮：三条都 detail-eligible（且都无 quote），配额只够一张
      const many = runAp([memOf(rows.d), memOf({ ...rows.d, id: 'm-detail2', content_hash: 'HD2' }), memOf({ ...rows.d, id: 'm-detail3', content_hash: 'HD3' })], 1000)
      const detailCount = (many || []).filter((x) => x.tier === 'detail').length
      ok(detailCount === 1, '§5.6.3 detail 每轮**恰** 1 张（配额被消耗；不是"≤1 就绿"）', {
        detail: `实际 detail 张数 ${detailCount}，上限 ${PREC.detailPerTurn}；`
          + '若 3 张说明配额没递减，若 0 张说明 detail 档不可达',
      })
      ok((many || [])[0]?.tier === 'detail', '§5.6.3 配额给第一条（顺序确定，便于复核）', {
        detail: `首条 tier=${JSON.stringify((many || [])[0]?.tier)}`,
      })
      ok((many || [])[1]?.tier === 'gist' && (many || [])[2]?.tier === 'gist',
        '§5.6.3 超配额的第 2/3 条必须降到 gist（不是仍是 detail，也不是不注入）',
        { detail: `第2=${JSON.stringify((many || [])[1]?.tier)} 第3=${JSON.stringify((many || [])[2]?.tier)}` })
      ok((many || []).filter((x) => x.injected).length === 3, '§5.6.3 对照：降档者仍注入（配额只降档、不丢弃）', {
        detail: `注入数 ${(many || []).filter((x) => x.injected).length}`,
      })
    }
  }

  /* ── 5.2 ★ "不注入" ≠ 删除正文（§5.6.3 规范 + §5.5 detail 永不删除） ── */
  const cols = columnsOf(db, 'memories')
  const idsToWatch = ['m-quote', 'm-detail', 'm-old']
  const beforeRows = snapshotRows(db, idsToWatch)
  const beforeCols = cols.join(',')
  if (ap) runAp(idsToWatch.map((id) => memOf(db.prepare('SELECT * FROM memories WHERE id = ?').get(id))), 0)
  const afterRows = snapshotRows(db, idsToWatch)
  const sameRows = JSON.stringify(beforeRows) === JSON.stringify(afterRows)
  ok(sameRows, '§5.6.3「不注入」只是上下文呈现等级，不得删除/改写正文（整行逐列不变）', {
    detail: sameRows ? '' : `前后不同：${JSON.stringify(beforeRows)} → ${JSON.stringify(afterRows)}`,
  })
  // 逐列核对（列集来自 PRAGMA，不在此处列举）
  for (const col of ['detail', 'quote', 'gist', 'content']) {
    if (!cols.includes(col)) continue
    const a = db.prepare(`SELECT ${col} AS v FROM memories WHERE id = ?`).get('m-quote')?.v
    ok(a === rows.q[col], `§5.6.3 不注入后 ${col} 仍在库里且逐字节一致（${col}）`, {
      detail: `库内长度 ${String(a ?? '').length}，原长度 ${String(rows.q[col] ?? '').length}`,
    })
  }
  ok(columnsOf(db, 'memories').join(',') === beforeCols, '§5.6.3 投影前后 memories 列集不变（PRAGMA 反推，不列举）')
  ok(db.prepare('SELECT count(*) AS n FROM memories').get().n === 3, '§5.6.3 投影后行数不变（不得物理删除）', {
    detail: `实际 ${db.prepare('SELECT count(*) AS n FROM memories').get().n}`,
  })

  /* ── 5.3 投影不得就地改写输入 ── */
  if (ap) {
    const input = [memOf(rows.d)]
    const snap = JSON.stringify(input.map((x) => ({ id: x.id, tier: x.tier })))
    runAp(input, 100)
    ok(input.length === 1 && JSON.stringify(input.map((x) => ({ id: x.id, tier: x.tier }))) === snap,
      '§5.6.3 投影不得把降档结果写回输入对象（输入是只读视图）')
  }

  /* ── 5.4 DDL 必须承载本节所需字段（从文档反推，不靠人读 DDL） ── */
  const memCols = columnsOf(db, 'memories')
  for (const [col, why] of [['gist', '§5.6.3 gist 档'], ['detail', '§5.6.3 detail 档（永不删除）'], ['quote', '§5.6.3 quote 档'],
    ['occurred_at', '§5.6.1 T 通道 + §5.6.3 detail 天数资格'], ['valence', '§5.6.1 A 通道'], ['memory_strength', '§5.6.2 三档阈值'],
    ['arousal', '§5.6.3 detail 资格 arousal ≥.7']]) {
    ok(memCols.includes(col), `${why}：memories.${col} 必须存在`, { detail: `PRAGMA 里没有 ${col}` })
  }
  const intentCols = columnsOf(db, 'intentions')
  for (const [col, why] of [['memory_id', '§5.6.1 P 通道：记忆是 intention 的证据'], ['due_at', '§5.6.2⑦ 未到期'],
    ['status', '§5.6.2⑦ open 未完成']]) {
    ok(intentCols.includes(col), `${why}：intentions.${col} 必须存在`, { detail: `PRAGMA 里没有 ${col}` })
  }
  db.close()
}

/* ════════════════════════════════════════════════════════════════════════════
 * §6 空结果与全空候选集
 * ════════════════════════════════════════════════════════════════════════════ */
console.log('\n── §6 空结果与全空候选集 ──')
{
  let threw = null
  let empty
  try { empty = R.rank([], { topK: 5 }) } catch (e) { threw = String(e && e.message) }
  ok(threw === null, '§5.6.2 空候选集不得抛错', { detail: threw || '' })
  ok(Array.isArray(empty) && empty.length === 0, '§5.6.2 空候选集返回空数组（不得 null/undefined）', {
    detail: `实际 ${JSON.stringify(empty)}`,
  })
  let threw2 = null
  let nulRes
  try { nulRes = R.rank(null, { topK: 5 }) } catch (e) { threw2 = String(e && e.message) }
  ok(threw2 === null && Array.isArray(nulRes), '§5.6.2 入参为 null 时返回数组（不得抛错、不得返回 null）', {
    detail: `threw=${threw2} result=${JSON.stringify(nulRes)}`,
  })
  const fEmpty = R.fuse({ ranks: {}, enabled: ['L', 'V', 'G', 'T', 'A', 'P'] })
  okNum('§5.6.2③ 无任何命中时 rel_raw=0', fEmpty.relRaw, 0, 1e-12)
  okNum('§5.6.2③ 无任何命中时 rel_normal=0（不得 NaN/0÷0）', fEmpty.relNorm, 0, 1e-12)
  okNum('§5.6.2③ wMax(空启用集)=0', R.wMax([]), 0, 1e-12)
  ok(R.admit({ hasValidHit: false, relNorm: 0, top1RelNorm: 0 }) === false, '§5.6.2④ 零候选时准入为 false（不是 null）')

  // ★ "不得因为没有候选而跳过 finalMin"：单条也要判（两种对照）
  const oneFail = R.rank([{ id: 'solo-low', base: 0.10, gist: 'x' }], { topK: 5, finalMin: 0.25 })
  const onePass = R.rank([{ id: 'solo-ok', base: 0.30, gist: 'x' }], { topK: 5, finalMin: 0.25 })
  ok(oneFail.length === 1 && oneFail[0].injected === false,
    '§5.6.2⑧ 只有 1 条候选时 finalMin 仍要判（.10 < .25 → 不注入，"宁可空手"）',
    { detail: `injected=${oneFail[0]?.injected}` })
  ok(onePass.length === 1 && onePass[0].injected === true,
    '§5.6.2⑧ 对照：单条达标时正常注入', { detail: `injected=${onePass[0]?.injected}` })

  // 返回结构可 JSON 往返（不得出现 NaN / undefined 字段）
  const jr = R.rank([{ id: 'j', base: 0.4, gist: 'j' }], { topK: 5, finalMin: 0.25 })
  const rt = JSON.parse(JSON.stringify(jr))
  ok(JSON.stringify(rt) === JSON.stringify(jr), '§5.6.2 排序结果必须可 JSON 往返（无 NaN/Infinity/undefined 字段）', {
    detail: `原=${JSON.stringify(jr)} 往返=${JSON.stringify(rt)}`,
  })
  ok(jr.every((x) => ['base', 'interference', 'mmrDiversity', 'final'].every((k) => x[k] !== undefined && x[k] !== null && Number.isFinite(Number(x[k])))),
    '§5.6.2 结果数值字段必须是有限数（base/interference/mmrDiversity/final）', { detail: JSON.stringify(jr) })
}

/* ══════════════════ 汇总 ══════════════════ */
const byCat = { 'impl-missing': [], 'impl-wrong': [], 'doc-ambiguous': [] }
for (const f of failures) (byCat[f.cat] || byCat['impl-wrong']).push(f)

console.log('\n════════════════════ 明细 ════════════════════')
for (const cat of ['impl-wrong', 'impl-missing', 'doc-ambiguous']) {
  const list = byCat[cat]
  if (!list.length) continue
  const label = { 'impl-wrong': '实现与文档不符', 'impl-missing': '实现缺失（批 3 未落地）', 'doc-ambiguous': '文档未定义／未声明' }[cat]
  console.log(`\n[${label}] 共 ${list.length} 条`)
  for (const f of list) console.log(`  ✗ ${f.name}${f.detail ? `\n      ${f.detail}` : ''}`)
}

const failed = failures.length
console.log(`\n覆盖：§5.6.1 T/A/P 三通道 · §5.6.2 管线串联（融合→准入→干扰→MMR→finalMin→topK）· §5.6.3 三档精度 · 空结果`)
console.log(`\n结果：${pass} 通过 / ${failed} 失败`)
if (failed > 0) process.exit(1)
