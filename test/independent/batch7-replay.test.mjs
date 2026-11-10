/**
 * 第 7 批判据 · §5.8 回放语义 + 实验 A/B
 *
 * 钉死设计文档：`心智系统-总体设计-<PINNED_DOC_VERSION>.md`（版本由 `test/_doc.mjs` 的
 * `PINNED_DOC_VERSION` 钉死；本文件内不写死版本号）
 * 本文件只**读** next/core/，不修改任何实现。
 *
 * ════════════════════════════════════════════════════════════════════
 * 本批判据要求实现显式提供的公开面（名字取自 §5.8 / §11 / §12 的术语）
 * 发现方式：按**导出名**在 next/core/*.js 里找，不按文件路径——实现放哪个文件都行。
 * ════════════════════════════════════════════════════════════════════
 *
 * ① replayAt({ now, memories, events, replay_lifecycle_events, simulate_lifecycle_transitions })
 *    回放 T 时刻状态（§5.8.2）。`now` = 题目时刻 T，**必须由载荷传入**（§5.8.5 统一逻辑时钟）。
 *    → {
 *        now,                       // 回显 T
 *        memories: [{               // 只含 T 时刻**已存在**的记录（§5.8.2 #4）
 *          id, created_at,          // created_at 原样回显，不得伪造
 *          status,                  // T 时刻状态；不可重建时为 null
 *          memory_strength,         // 按 T 重算（§5.8.4 B）
 *          last_reinforced_at,      // 只能来自 event_time ≤ T 的事件；无则 null（§5.8.2 #5）
 *          last_user_accessed_at,   // 同上
 *          history_incomplete,      // boolean（§5.8.2 #5 / §5.8.3）
 *        }],
 *        not_yet: [ids],            // created_at > T 的记录（§5.8.2 #4）
 *        history_incomplete: [ids],
 *        report: { total, replayable, unreplayable, coverage },  // total = memories.length
 *      }
 *
 * ② runExperiment({ experiment:'A'|'B', now, memories, events, query })
 *    query = { id, owner_user_id, scope_type, scope_id, mood_valence,
 *              candidates: [{ memory_id, rel_norm, importance, mood_fit, time_fit, has_valid_hit }] }
 *    → {
 *        experiment, now,
 *        policy,                    // 生效开关回显，键名必须用 §11 的名字
 *        ranked: [{ memory_id, memory_strength, retention_factor, score, admitted, fuzzy }],
 *                                   // 全部候选；按该实验的排序键排序（A: rel_norm；B: score）
 *        topK: [memory_id…],        // 前 K 条 admitted（K=5）
 *        excluded: [{ memory_id, reason }],   // 未进入候选集（生命周期/权限/失效/删除/不可回放）
 *        history_incomplete: [ids],
 *        report: { total, replayable, unreplayable, coverage },
 *                                   // total = 参与决策的记录数（replayable + unreplayable）
 *      }
 *
 * ③ 事件类别用实现**已登记**的字面量（registry.ENUM_OWN: memory_events.kind），判据不另造名字。
 *
 * ④ `history_incomplete` 的判定口径（人类裁定 Q9，唯一口径，四态）：
 *
 *   | 事件记录情况 | history_incomplete | approximate | reason |
 *   |---|---|---|---|
 *   | 完全没有事件日志 | true | true | `no_event_log` |
 *   | 有 created，但**没有证据**证明 T 之前历史完整 | true | true | `history_incomplete` |
 *   | 有 created，且能**证明** T 之前历史完整 | false | false | — |
 *   | 有部分事件，但明确缺失/断档/覆盖不足 | true | true | `history_incomplete` |
 *
 *   **"有 created" 不等于历史完整**。完整性证据只能是显式的：
 *   调用方 `opts.completeness='verified'`，或事件流里 `kind==='history_complete'`
 *   （或 `payload.complete === true`）且 `event_time ≤ T`。
 *   因此本判据里凡是要"可回放"的夹具，都在事件流中显式带上水位事件 `wmEv(...)`；
 *   不带宽度的夹具按上表必须判不完整——**不得**为了让测试变绿而省掉证据。
 *
 * 未在文档里给出唯一答案的地方**不发明期望值**，列在「无法判定的点」里，不上断言。
  * 断言 id 前缀 = RP —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import { getParam, getAllParams, setParam, resetParams } from '../../core/params.js'
import { rowToMemory, dedupeOrMerge } from '../../core/memory.js'
import { lifecycleState, lifecycleAnchorMs, decayFactor } from '../../core/decay.js'
import * as EV from '../../core/events.js'
import { ENUM_OWN } from '../../core/registry.js'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORE = path.resolve(HERE, '..', '..', 'core')
const WORKSPACE = path.resolve(HERE, '..', '..', '..', '..')
const PINNED_DOC = `心智系统-总体设计-${PINNED_DOC_VERSION}.md` // 由 _doc.mjs 的 pin 派生（本文件不写死版本号）

// ═══════════════════════ 计数与断言 ═══════════════════════
let pass = 0
const fails = []
let currentTest = '(none)'
const seenTests = []

function ok(cond, msg) {
  if (cond) { pass += 1; return true }
  fails.push({ test: currentTest, msg: String(msg) })
  return false
}
function eq(actual, expected, msg) {
  return ok(Object.is(actual, expected), `${msg}｜实际=${show(actual)} 期望=${show(expected)}`)
}
function looseEq(actual, expected, msg) {
  return ok(actual === expected, `${msg}｜实际=${show(actual)} 期望=${show(expected)}`)
}
function near(actual, expected, eps, msg) {
  const a = Number(actual)
  const good = Number.isFinite(a) && Math.abs(a - expected) <= eps
  return ok(good, `${msg}｜实际=${show(actual)} 期望=${expected}(±${eps})`)
}
function show(x) {
  if (typeof x === 'string') return JSON.stringify(x)
  if (typeof x === 'number' || typeof x === 'boolean' || x === null || x === undefined) return String(x)
  try { return JSON.stringify(x) } catch { return String(x) }
}
function fail(msg) { ok(false, msg) }

function test(name, fn) {
  currentTest = name
  seenTests.push(name)
  try {
    fn()
  } catch (e) {
    if (e && e.classified) {
      fails.push({ test: name, msg: e.message, kind: e.kind })
    } else {
      fails.push({ test: name, msg: `抛错：${e && e.message ? e.message : e}` })
    }
  }
}

class Missing extends Error {
  constructor(what) {
    super(`[缺失] ${what}`)
    this.name = 'Missing'
    this.kind = '实现缺失'
    this.classified = true
  }
}

/** 输入数组/对象不得被回放改写 */
function snapshot(x) { return JSON.stringify(x) }
function deepFreeze(o) {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const k of Object.keys(o)) deepFreeze(o[k])
  }
  return o
}

// ═══════════════════════ 文档 ═══════════════════════
const DOC_PATH = loadPinnedDoc().path
const DOC = loadPinnedDoc().text

function section(startMarker, endMarker) {
  const i = DOC.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? DOC.indexOf(endMarker, i + startMarker.length) : -1
  return DOC.slice(i, j > 0 ? j : DOC.length)
}
const S581 = section('#### 5.8.1', '#### 5.8.2')
const S582 = section('#### 5.8.2', '#### 5.8.3')
const S583 = section('#### 5.8.3', '#### 5.8.4')
const S584 = section('#### 5.8.4', '#### 5.8.5')
const S585 = section('#### 5.8.5', '#### 5.8.6')
const S586 = section('#### 5.8.6', '## 6.')
const S11 = section('## 11. 参数体系', '## 12.')
const S122 = section('### 12.2 指标', '### 12.2.1')
const S126 = section('### 12.6 文档一致性自动检查', '### 12.7')

// ═══════════════════════ 实现发现（按导出名，不按路径）═══════════════════════
const CORE_FILES = fs.readdirSync(CORE).filter((f) => f.endsWith('.js'))
const MODULES = {}
const LOAD_ERRORS = []
for (const f of CORE_FILES) {
  try {
    MODULES[f] = await import(pathToFileURL(path.join(CORE, f)).href)
  } catch (e) {
    LOAD_ERRORS.push(`${f}: ${e && e.message}`)
  }
}
const coreSource = CORE_FILES
  .map((f) => { try { return fs.readFileSync(path.join(CORE, f), 'utf8') } catch { return '' } })
  .join('\n')

function findFn(name) {
  for (const m of Object.values(MODULES)) {
    if (m && typeof m[name] === 'function') return m[name]
  }
  return null
}
function needReplayAt() {
  const fn = findFn('replayAt')
  if (!fn) throw new Missing('next/core/*.js 未导出 replayAt（§5.8.2 回放入口）')
  return fn
}
function needRunExperiment() {
  const fn = findFn('runExperiment')
  if (!fn) throw new Missing('next/core/*.js 未导出 runExperiment（§5.8.4 实验 A/B 入口）')
  return fn
}
function needReplayStateAt() {
  const fn = findFn('replayStateAt')
  if (!fn) throw new Missing('next/core/*.js 未导出 replayStateAt（§5.8.2 单条重建）')
  return fn
}

// ═══════════════════════ 常量与夹具 ═══════════════════════
const T = '2026-03-01T00:00:00.000Z'
const TMS = Date.parse(T)
const DAY = 86400000
const at = (days) => new Date(TMS + days * DAY).toISOString()

const EVAL_KINDS = (() => {
  const row = ENUM_OWN.find((e) => e.table === 'memory_events' && e.column === 'kind')
  return row ? [...row.values] : []
})()
const KIND = {
  created: EVAL_KINDS.find((k) => /creat/i.test(k)) ?? EVAL_KINDS[0],
  reinforced: EVAL_KINDS.find((k) => /reinf/i.test(k)) ?? EVAL_KINDS[1],
  status: EVAL_KINDS.find((k) => /status|lifecycle/i.test(k)) ?? EVAL_KINDS[3],
}

function mem(id, over = {}) {
  return {
    id,
    owner_user_id: 'u1',
    project_id: null,
    memory_type: 'episodic',
    gist: `gist-${id}`,
    content: `content-${id}`,
    detail: `detail-${id}`,
    quote: `quote-${id}`,
    epistemic_status: 'observed',
    origin: 'heard',
    confidence: 0.6,
    importance: 0.5,
    s_strength: 0,
    memory_strength: 1,
    r_strength: 1,
    access_count: 0,
    status: 'active',
    sensitivity: 'normal',
    cloud_policy: null,
    scope_type: 'global',
    scope_id: null,
    created_at: T,
    occurred_at: T,
    last_access_at: null,
    last_recalled_at: null,
    last_user_accessed_at: null,
    last_reinforced_at: null,
    last_decay_at: null,
    dormant_since: null,
    half_life_days: null,
    valence: null,
    arousal: null,
    valid_from: null,
    valid_until: null,
    fact_key: null,
    supersedes_memory_id: null,
    ...over,
  }
}
const ev = (memory_id, kind, days, seq, payload = null) => ({
  memory_id, kind, at: at(days), seq, payload: payload == null ? null : JSON.stringify(payload),
})
/**
 * 完整性证据（Q9）：显式水位事件。**没有它，按上表一律判不完整**——
 * 所以"要可回放"的夹具必须带上它，这不是为了让断言变绿，而是夹具本身就是"历史完整"的那种数据。
 */
const WM = 'history_complete'
const wmEv = (memory_id, days, seq = 900) => ({
  memory_id, kind: WM, at: at(days), seq, payload: null,
})
/** 同一语义的第二种显式形式：`payload.complete === true`（Q9 的"或"分支，别名须交叉断言） */
const wmPayloadEv = (memory_id, days, seq = 901) => ({
  memory_id, kind: 'corrected', at: at(days), seq, payload: JSON.stringify({ complete: true }),
})
const cand = (memory_id, o = {}) => ({
  memory_id,
  rel_norm: o.rn ?? 1,
  importance: o.I ?? 1,
  mood_fit: o.mood ?? 1,
  time_fit: o.time ?? 1,
  has_valid_hit: o.hvh === undefined ? true : o.hvh,
})
const query = (id, cands, over = {}) => ({
  id,
  owner_user_id: 'u1',
  scope_type: 'user',
  scope_id: null,
  mood_valence: 1,
  candidates: cands,
  ...over,
})
function byId(list, id) { return (list || []).find((x) => x && (x.id === id || x.memory_id === id)) || null }
function ids(list) { return (list || []).map((x) => (typeof x === 'string' ? x : x && (x.id ?? x.memory_id))) }
function has(list, id) { return ids(list).includes(id) }
function stringArray(x) { return Array.isArray(x) && x.every((v) => typeof v === 'string') }
function uniqueAfterSort(a) { return [...a].sort() }

// ═══════════════════════ A. 参数与声明（§11 / §5.8.6 / §12.6#20 / §12.2.3）═══════════════════════

test('A1 §11 evaluation.common 键集与取值（双向）', () => {
  const c = getParam('evaluation.common')
  const want = {
    state_mode: 'question_time_replay',
    replay_lifecycle_events: true,
    simulate_lifecycle_transitions: false,
    update_access_on_recall: false,
    exclude_deleted: true,
    enforce_permissions: true,
  }
  ok(c && typeof c === 'object', 'evaluation.common 必须是对象')
  eq(JSON.stringify(Object.keys(c).sort()), JSON.stringify(Object.keys(want).sort()), '§11 evaluation.common 的键集（多一个/少一个都算不符）')
  for (const [k, v] of Object.entries(want)) eq(c[k], v, `§11 evaluation.common.${k}`)
  ok(S11.includes('state_mode=question_time_replay'), '文档 §11 仍以 question_time_replay 为 state_mode（防换锚）')
})

test('A2 两个参数必须分开存在，且不得用单一布尔（§5.8.6 / §12.6#20）', () => {
  const c = getParam('evaluation.common')
  eq(typeof c.replay_lifecycle_events, 'boolean', 'replay_lifecycle_events 必须是独立布尔键')
  eq(typeof c.simulate_lifecycle_transitions, 'boolean', 'simulate_lifecycle_transitions 必须是独立布尔键')
  const keys = Object.keys(getAllParams())
  ok(!keys.includes('lifecycle_transitions_enabled'), '参数键里不得出现 lifecycle_transitions_enabled（§12.6#20 / §5.8.6）')
  const singleNames = keys.filter((k) => /lifecycle.*(transitions?|replay)$/i.test(k) && k !== 'evaluation.common')
  eq(singleNames.length, 0, `不得出现把两个动作合成一个的参数键，违规者=${singleNames.join(',')}`)
  ok(!/lifecycle_transitions_enabled/.test(coreSource), 'core 源码正文里不得再出现 lifecycle_transitions_enabled（§12.6#20）')
  ok(S586.includes('replay_lifecycle_events') && S586.includes('simulate_lifecycle_transitions'),
    '文档 §5.8.6 必须同时给出这两个参数名（防换锚）')
})

test('A3 §11 experiment_a / experiment_b 键集与取值（双向）', () => {
  const a = getParam('evaluation.experiment_a')
  const b = getParam('evaluation.experiment_b')
  const wantA = {
    freeze_strength: 1, include_retention_term: false, lifecycle_filter: false,
    include_archived_evidence: true, topK: 5, minRel: 0.3, absFloor: 0.05,
    hasValidHit: 'required', rankBy: 'rel_norm', useFinalMin: false,
    enforcePermissions: true, excludeDeleted: true, excludeInvalid: true,
  }
  eq(JSON.stringify(Object.keys(a).sort()), JSON.stringify(Object.keys(wantA).sort()), '§11 experiment_a 键集')
  for (const [k, v] of Object.entries(wantA)) eq(a[k], v, `§11 experiment_a.${k}`)
  const wantB = { replay_strength: true, include_retention_term: true, lifecycle_filter: true, include_archived_evidence: false }
  eq(JSON.stringify(Object.keys(b).sort()), JSON.stringify(Object.keys(wantB).sort()), '§11 experiment_b 键集')
  for (const [k, v] of Object.entries(wantB)) eq(b[k], v, `§11 experiment_b.${k}`)
  // 两个实验的四项必须相反（A 冻结强度/无 retention/不过滤生命周期/含 archived）
  eq(a.include_retention_term, !b.include_retention_term, 'A/B 的 include_retention_term 必须相反')
  eq(a.lifecycle_filter, !b.lifecycle_filter, 'A/B 的 lifecycle_filter 必须相反')
  eq(a.include_archived_evidence, !b.include_archived_evidence, 'A/B 的 include_archived_evidence 必须相反')
})

test('A4 两组实验配置互不污染（§12.2.3）', () => {
  const savedA = getParam('evaluation.experiment_a')
  const savedB = getParam('evaluation.experiment_b')
  const b0 = JSON.stringify(getParam('evaluation.experiment_b'))
  const mutated = { ...savedA, lifecycle_filter: true, include_archived_evidence: false }
  setParam('evaluation.experiment_a', mutated)
  eq(JSON.stringify(getParam('evaluation.experiment_b')), b0, '改 experiment_a 不得影响 experiment_b（单一全局开关即污染）')
  setParam('evaluation.experiment_a', savedA)
  eq(JSON.stringify(getParam('evaluation.experiment_a')), JSON.stringify(savedA), 'experiment_a 回滚后必须复原')
  eq(JSON.stringify(getParam('evaluation.experiment_b')), JSON.stringify(savedB), 'experiment_b 全程未被改动')
  // 运行时拿到的必须是副本：就地改返回值不得写穿到参数表
  const a = getParam('evaluation.experiment_a')
  try { a.lifecycle_filter = true } catch { /* 冻结实现会抛错，也算不写穿 */ }
  eq(getParam('evaluation.experiment_a').lifecycle_filter, false, '就地改 getParam 的返回值不得写穿参数表')
})

test('A5 §11 权重与检索参数（数值真源）', () => {
  const w = getParam('memory.scoring.weights')
  eq(w.rel, 0.45, '§11 memory.scoring.weights.rel')
  eq(w.retention_factor, 0.20, '§11 memory.scoring.weights.retention_factor')
  eq(w.I, 0.15, '§11 memory.scoring.weights.I')
  eq(w.moodFit, 0.10, '§11 memory.scoring.weights.moodFit')
  eq(w.timeFit, 0.10, '§11 memory.scoring.weights.timeFit')
  const wSum = w.rel + w.retention_factor + w.I + w.moodFit + w.timeFit
  near(wSum, 1.0, 1e-12, '五项权重合计 = 1.0（algorithmVersion 不计入）')
  ok(typeof w.algorithmVersion === 'string' && w.algorithmVersion.length > 0, '§5.3.1 每次召回必须记录 algorithmVersion（权重表里带版本号）')
  const r = getParam('memory.retrieval')
  eq(r.topK, 5, '§11 topK=5')
  eq(r.minRel, 0.30, '§11 minRel=.30')
  eq(r.absFloor, 0.05, '§11 absFloor=.05')
  eq(r.finalMin, 0.25, '§11 finalMin=.25')
  eq(r.rrfK, 60, '§11 rrfK=60')
  eq(getParam('memory.fuzzy').maxItems, 1, '§11 memory.fuzzy.maxItems=1')
  eq(getParam('memory.decay').rFloor, 0.02, '§5.3 强度地板 rFloor=.02')
  eq(getParam('memory.decay').fuzzyThreshold, 0.10, '§5.6.2 模糊阈值 .10')
  eq(getParam('memory.half_life').episodic, 31, '§5.3 episodic 半衰期 H=31（存 H 不存 τ）')
  eq(getParam('memory.half_life').semantic, 277, '§5.3 semantic 半衰期 H=277')
})

// ═══════════════════════ B. 三种时间不可互替（§5.8.1）═══════════════════════

test('B1 视图适配器：三个时间字段各自独立映射（双向）', () => {
  const row = mem('m1', {
    occurred_at: '2019-01-01T00:00:00.000Z',
    created_at: '2024-06-01T00:00:00.000Z',
    last_reinforced_at: '2025-01-01T00:00:00.000Z',
    last_user_accessed_at: '2025-05-01T00:00:00.000Z',
    last_access_at: '2025-09-01T00:00:00.000Z',
  })
  const v = rowToMemory(row)
  eq(v.occurredAt, '2019-01-01T00:00:00.000Z', 'occurred_at → occurredAt（独立）')
  eq(v.createdAt, '2024-06-01T00:00:00.000Z', 'created_at → createdAt（独立）')
  eq(v.lastReinforcedAt, '2025-01-01T00:00:00.000Z', 'last_reinforced_at → lastReinforcedAt')
  eq(v.lastUserAccessedAt, '2025-05-01T00:00:00.000Z', 'last_user_accessed_at → lastUserAccessedAt')
  ok(v.occurredAt !== v.createdAt && v.createdAt !== v.lastReinforcedAt,
    '三个字段不得被同一个值顶替（§5.8.1 三者不可互相替代）')
  // §4.4 / §5.3：last_access_at 已废弃，新代码不得读取 → 视图不得暴露它
  ok(!Object.hasOwn(v, 'lastAccessAt') && !Object.hasOwn(v, 'last_access_at'),
    '视图不得暴露已废弃的 last_access_at（§4.4 R25：新代码不得读取）')
})

test('B2 写入路径：occurred_at 不得自动顶替 created_at / last_access_at', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'))
  const occurred = '2020-01-01T00:00:00.000Z'
  const r = dedupeOrMerge(db, { id: 'mocc', gist: '历史事件', memory_type: 'episodic', occurred_at: occurred })
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get('mocc')
  ok(!!row, '写入必须成功')
  eq(row.occurred_at, occurred, 'occurred_at 原样写入')
  ok(row.created_at !== occurred, 'created_at 不得被 occurred_at 顶替（§5.8.1）')
  ok(Date.parse(row.created_at) > Date.parse(occurred), 'created_at 是"系统可用时间"，必须晚于用户陈述的历史时间')
  eq(row.last_access_at, null, 'occurred_at 不得写进 last_access_at')
  eq(row.last_user_accessed_at, null, 'occurred_at 不得写进 last_user_accessed_at')
  eq(row.last_recalled_at, null, 'occurred_at 不得写进 last_recalled_at')
  eq(row.last_reinforced_at, null, 'occurred_at 不得写进 last_reinforced_at')
  // 差分：只改 occurred_at，另两列不动
  const r2 = dedupeOrMerge(db, { id: 'mocc2', gist: '另一个历史事件', memory_type: 'episodic', occurred_at: '2010-01-01T00:00:00.000Z' })
  const row2 = db.prepare('SELECT * FROM memories WHERE id = ?').get('mocc2')
  ok(row2.occurred_at !== row.occurred_at, 'occurred_at 确实随载荷变化（防写死常量）')
  eq(row2.last_access_at, null, '第二条记录的 last_access_at 仍为 NULL')
  db.close()
  ok(!!r && !!r2, '两次写入都返回结果')
})

test('B3 衰减锚点不得包含 occurred_at / 访问字段（§5.3 / §12.6#18）', () => {
  // 生命周期锚点（纯函数）
  const base = { createdAt: '2026-02-20T00:00:00.000Z', occurredAt: '2019-01-01T00:00:00.000Z' }
  eq(lifecycleAnchorMs(base), Date.parse('2026-02-20T00:00:00.000Z'), '§5.7 锚点忽略 occurred_at')
  const withReinf = { ...base, lastReinforcedAt: '2026-02-28T00:00:00.000Z' }
  ok(lifecycleAnchorMs(withReinf) > lifecycleAnchorMs(base), 'last_reinforced_at 变晚，锚点必须跟着变（差分）')
  const withRecall = { ...base, lastRecalledAt: '2026-02-28T00:00:00.000Z' }
  eq(lifecycleAnchorMs(withRecall), lifecycleAnchorMs(base), 'last_recalled_at 不得参与生命周期锚点（R25）')
  const withAccess = { ...base, lastAccessAt: '2026-02-28T00:00:00.000Z' }
  eq(lifecycleAnchorMs(withAccess), lifecycleAnchorMs(base), '废弃的 last_access_at 不得参与锚点')
  // 强度：occurred_at 不参与
  const dSame = decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 5 })
  const dCloser = decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 2 })
  ok(dCloser > dSame, 'Δt 变小强度必须上升（差分）')
  near(dSame, Math.exp(-5 / (31 / Math.LN2)), 1e-12, '§5.3/§5.3.2 memory_strength = R_0·e^(−Δt/(H/ln2))')
})

// ═══════════════════════ C. 回放六条硬规则（§5.8.2）═══════════════════════

test('C1 只用 event_time ≤ T 的事件（守恒 + 双向）', () => {
  ok(typeof EV.eventsUpTo === 'function', 'events.js 必须导出 eventsUpTo')
  const events = [
    ev('m1', KIND.created, -10, 1),
    ev('m1', KIND.status, -3, 2, { to: 'dormant' }),
    ev('m1', KIND.status, +2, 3, { to: 'archived' }),
    ev('m1', KIND.status, +30, 4, { to: 'deleted' }),
  ]
  const out = EV.eventsUpTo(events, T)
  const expectedCount = events.filter((e) => Date.parse(e.at) <= TMS).length
  eq(out.length, expectedCount, '≤T 的事件条数必须守恒（不多不少）')
  ok(out.every((e) => Date.parse(e.at) <= TMS), `输出里不得出现 T 之后的事件，违规=${JSON.stringify(out.filter((e) => Date.parse(e.at) > TMS).map((e) => e.at))}`)
  ok(!out.some((e) => e.at === at(2)), 'T 之后那条（+2d）必须被排除')
  ok(out.some((e) => e.at === at(-3)), 'T 之前那条（-3d）必须在（防一刀切清空）')
})

test('C2 同一时刻按 seq 定序，不依赖数组顺序（§5.8.2 #2）', () => {
  const mk = (seqDormant, seqArchived) => ([
    ev('m1', KIND.created, -2, 1, { status: 'active' }),
    ev('m1', KIND.status, -1, seqDormant, { to: 'dormant' }),
    ev('m1', KIND.status, -1, seqArchived, { to: 'archived' }),
  ])
  const events = mk(3, 9)
  const rev = [...events].reverse()
  const s1 = EV.stateAt({ memory: mem('m1', { created_at: at(-2) }), events, T })
  const s2 = EV.stateAt({ memory: mem('m1', { created_at: at(-2) }), events: rev, T })
  eq(s1.status, 'archived', '同一时刻按 seq：seq 大的后发生 → archived')
  eq(s2.status, 'archived', '把事件数组倒序，结果必须不变（不得依赖返回顺序）')
  // 交换 seq：结果必须跟着变（否则 seq 根本没被使用）
  const swapped = mk(9, 3)
  const s3 = EV.stateAt({ memory: mem('m1', { created_at: at(-2) }), events: swapped, T })
  eq(s3.status, 'dormant', '交换同一时刻的 seq，结果必须变（差分）')
  // eventsUpTo 的定序
  const order = EV.eventsUpTo(swapped, T).map((e) => e.seq)
  eq(JSON.stringify(order), JSON.stringify([1, 3, 9]), 'eventsUpTo 输出必须按 (at, seq) 升序')
})

test('C3 时间优先于 seq，但不得只看 seq（双向）', () => {
  const events = [
    ev('m1', KIND.created, -5, 1, { status: 'active' }),
    ev('m1', KIND.status, -4, 9, { to: 'archived' }),
    ev('m1', KIND.status, -1, 2, { to: 'dormant' }),
  ]
  const s = EV.stateAt({ memory: mem('m1', { created_at: at(-5) }), events, T })
  eq(s.status, 'dormant', 'seq 小的那条时间更晚 → 必须由时间胜出（只看 seq 会得 archived）')
  const order = EV.eventsUpTo(events, T).map((e) => e.at)
  eq(JSON.stringify(order), JSON.stringify([at(-5), at(-4), at(-1)]), '输出必须严格按 event_time 升序')
})

test('C4 不得依赖数据库返回顺序（§5.8.2 #2 / R26）', () => {
  const events = [
    ev('m4', KIND.created, -9, 1, { status: 'active' }),
    ev('m4', KIND.status, -2, 4, { to: 'dormant' }),
    ev('m4', KIND.status, -2, 7, { to: 'archived' }),
  ]
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8'))
  for (const e of events) EV.recordEvent(db, { memoryId: e.memory_id, kind: e.kind, at: e.at, seq: e.seq, payload: JSON.parse(e.payload) })
  const asc = db.prepare('SELECT * FROM memory_events WHERE memory_id = ? ORDER BY seq ASC').all('m4')
  const desc = db.prepare('SELECT * FROM memory_events WHERE memory_id = ? ORDER BY seq DESC').all('m4')
  eq(asc.length, 3, '事件表必须写入 3 条')
  const m4 = mem('m4', { created_at: at(-9) })
  const sAsc = EV.stateAt({ memory: m4, events: asc, T })
  const sDesc = EV.stateAt({ memory: m4, events: desc, T })
  const sMem = EV.stateAt({ memory: m4, events, T })
  eq(sAsc.status, 'archived', 'DB 升序读取 → archived（seq 7 在后）')
  eq(sDesc.status, 'archived', 'DB 降序读取必须得到同一结果（不得依赖返回顺序）')
  eq(sMem.status, 'archived', '内存数组与 DB 读取结果必须一致（同语义只有一个结论）')
  db.close()
})

test('C5 created_at > T 的记录在 T 时刻视为不存在（§5.8.2 #4）', () => {
  const future = mem('mF', { created_at: at(10), status: 'active' })
  eq(EV.visibleAt(future, T), false, 'created_at > T → visibleAt 必须为 false')
  const s = EV.stateAt({ memory: future, events: [ev('mF', KIND.created, 10, 1)], T })
  eq(s.exists, false, 'T 时刻尚不存在 → exists=false')
  eq(s.status, null, '不存在的记录不得给出状态')
  eq(s.historyIncomplete, false, '未来的记录不是"历史不全"，不得误标 history_incomplete（可判性：这里确实为 false）')
  // 边界：created_at = T 必须算存在（含等号）
  const edge = mem('mE', { created_at: T, status: 'active' })
  eq(EV.visibleAt(edge, T), true, 'created_at = T 必须算"已存在"（§5.8.2 用 ≤）')
})

test('C6 缺完整性证据 → history_incomplete=true + approximate=true（§5.8.2 #5 / §5.8.3 / Q9）', () => {
  const replayStateAt = needReplayStateAt()
  // ②「有 created，但没有证据」：**不得**因为找到一条 created 就声称历史完整
  const onlyCreated = [ev('mNoEv', KIND.created, -30, 1, { status: 'active' })]
  const m = mem('mNoEv', { created_at: at(-30) })
  const s = EV.stateAt({ memory: m, events: onlyCreated, T })
  eq(s.historyIncomplete, true, '有 created 但没有完整性证据 → history_incomplete 必须为 true（created ≠ 历史完整）')
  eq(s.approximate, true, '缺证据时必须标 approximate=true（不得让调用方以为是权威重放）')
  eq(s.reason, 'history_incomplete', 'reason 必须说明缺的是"历史完整性证据"')
  eq(s.evidence, null, 'P-6：无证据时 evidence 必须为 null（第一版取值域 declared|watermark|null）')
  const r = replayStateAt(m, onlyCreated, TMS)
  eq(r.history_incomplete, true, 'replayStateAt 同口径：只有 created → incomplete')
  eq(r.approximate, true, 'replayStateAt 同口径：approximate=true')
  eq(r.reason, 'history_incomplete', 'replayStateAt 同口径：reason')
  eq(r.evidence, null, 'P-6：replayStateAt 无证据时 evidence 必须为 null')
  // 反例：拿到显式证据时才允许说"完整"（否则上面几条可以被"恒 true"蒙过）
  const proved = replayStateAt(m, [...onlyCreated, wmEv('mNoEv', 0)], TMS)
  eq(proved.history_incomplete, false, '补上水位证据后必须转为完整（双向：恒 true 的实现会红）')
  eq(proved.approximate, false, '证据齐备后不得再标 approximate')
  eq(proved.evidence, 'watermark', 'P-6：水位证据 → evidence=watermark（证据来源必须与结论匹配）')
  const provedDeclared = replayStateAt(m, onlyCreated, TMS, { completeness: 'verified' })
  eq(provedDeclared.evidence, 'declared', 'P-6：调用方声明 → evidence=declared')
  // 连 created 都没有 → 不得用当前 status 冒充（原样保留）
  const m2 = mem('mNoEv2', { created_at: at(-30), status: 'archived' })
  const s2 = EV.stateAt({ memory: m2, events: [ev('mNoEv2', KIND.status, -5, 2, { to: 'dormant' })], T })
  eq(s2.historyIncomplete, true, '没有 created 事件 → history_incomplete=true')
  eq(s2.status, null, '不得用当前 status（archived）冒充历史状态（§5.8.5）')
  eq(s2.evidence, null, 'P-6：no_event_log 早返回分支也必须给出 evidence:null（不得省字段）')
})

test('C7 回放期间禁止执行生命周期状态转换（§5.8.2 #6）', () => {
  // 本用例考"回放不许跑状态转换算法"，所以夹具必须**历史完整**（带证据），
  // 否则会被"不完整"这个无关变量污染。
  const m = mem('mAged', { created_at: at(-400), status: 'active' })
  const complete = [ev('mAged', KIND.created, -400, 1, { status: 'active' }), wmEv('mAged', 0)]
  const s = EV.stateAt({ memory: m, events: complete, T })
  eq(s.status, 'active', '回放不得跑衰减/生命周期算法：400 天无状态事件仍是 active')
  eq(lifecycleState({ status: 'active', createdAt: at(-400) }, TMS), 'archived',
    '对照：算法（lifecycleState）会判 archived——两者必须不同，否则说明回放偷偷跑了算法')
  eq(s.historyIncomplete, false, '给了完整性证据 → 这才是"完整但没发生状态变化"')
  eq(s.approximate, false, '有证据时不得再标近似')
  eq(s.evidence, 'watermark', 'P-6：完整结论必须带上证据来源（watermark）')
  // 反向（Q9 + P-6）：同一夹具抽掉证据 → 必须回到"不完整 + 近似 + evidence:null"，而**状态结论不变**
  const unproven = [ev('mAged', KIND.created, -400, 1, { status: 'active' })]
  const s2 = EV.stateAt({ memory: m, events: unproven, T })
  eq(s2.status, 'active', '抽掉证据后状态结论不变（本用例只考"不做转换"）')
  eq(s2.historyIncomplete, true, '缺证据 → history_incomplete=true（反向）')
  eq(s2.approximate, true, '缺证据 → approximate=true（反向）')
  eq(s2.evidence, null, '缺证据 → evidence=null（P-6：字段必须有值，不许留空/不许沿用上一次）')
})

test('C8 T 之后的事件不得影响 T 时刻状态（§5.8.2 #3 / §12.6#11）', () => {
  const m = mem('m3', { created_at: at(-6) })
  const base = [ev('m3', KIND.created, -6, 1, { status: 'active' })]
  const withFuture = [...base, ev('m3', KIND.status, +5, 2, { to: 'archived' })]
  const withPast = [...base, ev('m3', KIND.status, -1, 2, { to: 'archived' })]
  const a = EV.stateAt({ memory: m, events: withFuture, T })
  const b = EV.stateAt({ memory: m, events: base, T })
  const c = EV.stateAt({ memory: m, events: withPast, T })
  eq(a.status, b.status, '加了一条 T 之后的事件，T 时刻状态必须不变')
  eq(a.status, 'active', 'T 时刻仍是 active')
  eq(c.status, 'archived', '把同一事件移到 T 之前，状态必须变（证明事件确实被读到，不是被丢弃）')
})

test('C9 回放不得更新 last_access_at，也不得改写入参（§5.8.2 #6 / §11 update_access_on_recall=false）', () => {
  const replayAt = needReplayAt()
  const memories = [mem('m9', { created_at: at(-5), last_access_at: at(-1), last_recalled_at: at(-1), last_user_accessed_at: null })]
  const events = [ev('m9', KIND.created, -5, 1, { status: 'active' })]
  const before = snapshot({ memories, events })
  const out = replayAt({ now: T, memories, events, replay_lifecycle_events: true, simulate_lifecycle_transitions: false })
  eq(snapshot({ memories, events }), before, '回放不得改写调用方的入参（含就地排序）')
  const got = byId(out && out.memories, 'm9')
  ok(!!got, 'replayAt 必须返回 m9 的重建记录')
  if (got) {
    eq(got.last_user_accessed_at, null, '无访问事件时 last_user_accessed_at 必须为 null（不得用 last_access_at / last_recalled_at 顶替）')
    // 强度不得被访问类字段影响（§12.6#18）
    const out2 = replayAt({
      now: T,
      memories: [mem('m9', { created_at: at(-5), last_access_at: at(-1), last_recalled_at: at(-1) })],
      events,
      replay_lifecycle_events: true,
      simulate_lifecycle_transitions: false,
    })
    const got2 = byId(out2 && out2.memories, 'm9')
    near(got2 && got2.memory_strength, got && got.memory_strength, 1e-12,
      '只改 last_access_at/last_recalled_at，回放强度必须不变（衰减锚点不含访问字段）')
    const out3 = replayAt({
      now: T,
      memories: [mem('m9', { created_at: at(-40), last_access_at: at(-1), last_recalled_at: at(-1) })],
      events: [ev('m9', KIND.created, -40, 1, { status: 'active' })],
      replay_lifecycle_events: true,
      simulate_lifecycle_transitions: false,
    })
    const got3 = byId(out3 && out3.memories, 'm9')
    ok(got3 && got3.memory_strength < got.memory_strength, 'created_at 变老，回放强度必须下降（差分成对）')
  }
  // 冻结入参也不许崩（真·只读）
  let frozeOk = true
  try {
    replayAt({ now: T, memories: deepFreeze([mem('m9f', { created_at: at(-5) })]), events: deepFreeze(events), replay_lifecycle_events: true, simulate_lifecycle_transitions: false })
  } catch (e) { frozeOk = false }
  ok(frozeOk, '回放不得写冻结的入参（应为纯读）')
})

test('C10 回放强度按 T 重算，且只用 created_at / last_reinforced_at（§5.3 R25 / §5.8.4 B）', () => {
  const replayAt = needReplayAt()
  const H = getParam('memory.half_life').episodic
  const tau = H / Math.LN2
  const fiveDays = replayAt({
    now: T,
    memories: [mem('mS', { created_at: at(-5), s_strength: 0, r_strength: 1, memory_strength: 1 })],
    events: [ev('mS', KIND.created, -5, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const g5 = byId(fiveDays && fiveDays.memories, 'mS')
  near(g5 && g5.memory_strength, Math.exp(-5 / tau), 1e-9, '§5.3 强度 = e^(−5/τ)（S=0 时 τ_eff=τ）')
  const twoHundred = replayAt({
    now: T,
    memories: [mem('mS2', { created_at: at(-200), s_strength: 0, r_strength: 1, memory_strength: 1 })],
    events: [ev('mS2', KIND.created, -200, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const g200 = byId(twoHundred && twoHundred.memories, 'mS2')
  near(g200 && g200.memory_strength, getParam('memory.decay').rFloor, 1e-12, '§5.3 地板：e^(−200/τ) 低于 0.02 → 取 0.02')
  // occurred_at 远早但不该参与衰减
  const occurredOld = replayAt({
    now: T,
    memories: [mem('mS3', { created_at: at(-5), occurred_at: '2019-01-01T00:00:00.000Z', s_strength: 0, r_strength: 1 })],
    events: [ev('mS3', KIND.created, -5, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const g3 = byId(occurredOld && occurredOld.memories, 'mS3')
  near(g3 && g3.memory_strength, Math.exp(-5 / tau), 1e-9, 'occurred_at 不得参与衰减（§5.8.1 三者不可互替）')
  // S 变大 → τ_eff 变大 → 强度更高（§5.3.2）
  const bigS = replayAt({
    now: T,
    memories: [mem('mS4', { created_at: at(-5), s_strength: 3, r_strength: 1 })],
    events: [ev('mS4', KIND.created, -5, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const g4 = byId(bigS && bigS.memories, 'mS4')
  ok(g4 && g4.memory_strength > g5.memory_strength, 'S 越大 τ_eff 越大 → 同 Δt 强度更高（§5.3.2）')
})

// ═══════════════════════ D. 逻辑时钟（§5.8.5）═══════════════════════

test('D1 T 必须由载荷传入，缺省不得回落到墙钟（§5.8.5）', () => {
  const replayAt = needReplayAt()
  let threw = false
  try {
    replayAt({ memories: [mem('mD', { created_at: at(-5) })], events: [ev('mD', KIND.created, -5, 1)] })
  } catch { threw = true }
  ok(threw, '不传 now（T）必须报错：不得用 Date.now() 顶上')
})

test('D2 墙钟被毒化时回放结果不变（§5.8.5 统一逻辑时钟）', () => {
  const replayAt = needReplayAt()
  const payload = () => ({
    now: T,
    memories: [mem('mW', { created_at: at(-5) })],
    events: [ev('mW', KIND.created, -5, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const clean = byId(replayAt(payload()).memories, 'mW')
  const RealDate = globalThis.Date
  class PoisonedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) throw new Error('回放读了墙钟（new Date() 无参）')
      super(...args)
    }
    static now() { throw new Error('回放读了墙钟（Date.now()）') }
  }
  globalThis.Date = PoisonedDate
  let poisoned
  let err = null
  try {
    poisoned = byId(replayAt(payload()).memories, 'mW')
  } catch (e) {
    err = e
  } finally {
    globalThis.Date = RealDate
  }
  eq(err && err.message, null, '毒化墙钟后回放不得抛错（不得依赖墙钟）')
  if (poisoned && clean) {
    eq(poisoned.status, clean.status, '毒化墙钟后 status 必须等价')
    near(poisoned.memory_strength, clean.memory_strength, 1e-12, '毒化墙钟后 memory_strength 必须等价')
  }
})

// ═══════════════════════ E. 事件重放 ≠ 算法模拟（§5.8.6 四组合）═══════════════════════

const MATRIX_MEM = () => [mem('mHist', { created_at: at(-400), status: 'active' })]
const MATRIX_EVENTS = () => [
  ev('mHist', KIND.created, -400, 1, { status: 'active' }),
  ev('mHist', KIND.status, -100, 2, { to: 'dormant' }),
  // Q9：本组考"事件重放 ≠ 算法模拟"，历史必须显式完整，否则会被"不完整"污染
  wmEv('mHist', 0),
]
function matrixRun(replay, simulate) {
  const replayAt = needReplayAt()
  const out = replayAt({
    now: T,
    memories: MATRIX_MEM(),
    events: MATRIX_EVENTS(),
    replay_lifecycle_events: replay,
    simulate_lifecycle_transitions: simulate,
  })
  return byId(out && out.memories, 'mHist') || { missing: true }
}

test('E1 (replay=true, simulate=false) → 用历史事件重建（dormant）', () => {
  const got = matrixRun(true, false)
  ok(!got.missing, 'mHist 在 T 时刻存在，必须出现在重建结果里')
  eq(got.status, 'dormant', '实验 B 的语义：按 event_time ≤ T 的状态事件重建 → dormant')
  eq(got.history_incomplete, false, '状态事件齐全 → history_incomplete 必须为 false')
})

test('E2 (replay=true, simulate=true) → 用当前算法重判（archived）', () => {
  const got = matrixRun(true, true)
  eq(got.status, 'archived', '算法模拟：400 天 ≥ 180+90 → archived')
  ok(got.status !== 'active', '算法模拟不得直接回显当前行状态（当前是 active）')
})

test('E3 (replay=false, simulate=true) → 只有算法结果（archived）', () => {
  const got = matrixRun(false, true)
  eq(got.status, 'archived', '不重放事件、只跑算法 → archived')
})

test('E4 (replay=false, simulate=false) → 没有状态可重建，必须显式标记', () => {
  const got = matrixRun(false, false)
  eq(got.status, null, '既不重放事件也不跑算法：不得给出状态（更不得回显当前 status）')
  eq(got.history_incomplete, true, '无状态可重建 → history_incomplete 必须为 true（§5.8.6：否则实验 B 根本没有状态）')
})

test('E5 四组合必须可分（一个布尔值表达不了这两件事）', () => {
  const a = matrixRun(true, false)
  const b = matrixRun(true, true)
  const c = matrixRun(false, true)
  const d = matrixRun(false, false)
  ok(a.status !== b.status, '(true,false) 与 (true,true) 必须不同：前者 dormant，后者 archived')
  ok(d.status !== c.status, '(false,false) 与 (false,true) 必须不同：单布尔实现会把两者混成一个')
  eq(d.history_incomplete, true, '(false,false) 必须标 history_incomplete')
  // (false,true) 的 history_incomplete 文档未定值（算法模拟用了当前算法、没重放事件，
  // 说它"历史完整"和"历史不可证"都讲得通）→ 本判据只要求**显式声明**，不发明取值。
  eq(typeof c.history_incomplete, 'boolean', '(false,true) 必须显式给出 history_incomplete（不得省字段）')
  const distinct = new Set([JSON.stringify([a.status, a.history_incomplete]), JSON.stringify([b.status, b.history_incomplete]), JSON.stringify([c.status, c.history_incomplete]), JSON.stringify([d.status, d.history_incomplete])])
  ok(distinct.size >= 3, `四种组合至少要产生 3 类不同结果，实际 ${distinct.size} 类`)
})

// ═══════════════════════ F. 实验 A vs 实验 B（§5.8.4）═══════════════════════

const W = getParam('memory.scoring.weights')
const H_EPI = getParam('memory.half_life').episodic
const TAU = H_EPI / Math.LN2
const strengthOf = (days) => Math.max(getParam('memory.decay').rFloor, Math.exp(-days / TAU))
const scoreA = ({ rn, I, mood, time }) => W.rel * rn + W.I * I + W.moodFit * mood + W.timeFit * time
const scoreB = ({ rn, I, mood, time, rf }) => W.rel * rn + W.retention_factor * rf + W.I * I + W.moodFit * mood + W.timeFit * time

function BASE_DATASET() {
  return {
    memories: [
      mem('m_plain', { created_at: T, occurred_at: T, importance: 1, valence: 1, s_strength: 0, memory_strength: 1 }),
      mem('m_old', { created_at: at(-200), occurred_at: T, importance: 1, valence: 1 }),
      mem('m_arch', { created_at: at(-400), occurred_at: at(-400), status: 'archived', importance: 1, valence: 1 }),
      mem('m_dorm', { created_at: at(-250), occurred_at: at(-250), status: 'dormant', dormant_since: at(-70), importance: 1, valence: 1 }),
      mem('m_hist2', { created_at: at(-100), occurred_at: at(-100), status: 'active', importance: 1, valence: 1 }),
      mem('m_del', { created_at: at(-10), occurred_at: T, status: 'deleted', importance: 1, valence: 1 }),
      mem('m_exp', { created_at: at(-10), occurred_at: T, valid_until: at(-1), importance: 1, valence: 1 }),
      mem('m_other', { created_at: at(-10), occurred_at: T, owner_user_id: 'u2', scope_type: 'user', importance: 1, valence: 1 }),
      mem('m_inc', { created_at: at(-30), occurred_at: T, last_reinforced_at: at(30), importance: 1, valence: 1 }),
      mem('m_f1', { created_at: at(-120), occurred_at: T, importance: 1, valence: 1 }),
      mem('m_f2', { created_at: at(-130), occurred_at: T, importance: 1, valence: 1 }),
      mem('m_future', { created_at: at(10), occurred_at: at(10) }),
    ],
    events: [
      ev('m_plain', KIND.created, 0, 1, { status: 'active' }),
      ev('m_old', KIND.created, -200, 1, { status: 'active' }),
      ev('m_arch', KIND.created, -400, 1, { status: 'active' }),
      ev('m_arch', KIND.status, -300, 2, { to: 'dormant' }),
      ev('m_arch', KIND.status, -200, 3, { to: 'archived' }),
      ev('m_dorm', KIND.created, -250, 1, { status: 'active' }),
      ev('m_dorm', KIND.status, -70, 2, { to: 'dormant' }),
      ev('m_hist2', KIND.created, -100, 1, { status: 'active' }),
      ev('m_hist2', KIND.status, -50, 2, { to: 'dormant' }),
      ev('m_del', KIND.created, -10, 1, { status: 'active' }),
      ev('m_del', KIND.status, -2, 2, { to: 'deleted' }),
      ev('m_exp', KIND.created, -10, 1, { status: 'active' }),
      ev('m_other', KIND.created, -10, 1, { status: 'active' }),
      ev('m_inc', KIND.created, -30, 1, { status: 'active' }),
      ev('m_f1', KIND.created, -120, 1, { status: 'active' }),
      ev('m_f2', KIND.created, -130, 1, { status: 'active' }),
      ev('m_future', KIND.created, 10, 1, { status: 'active' }),
      // Q9 完整性证据：除 m_inc 外，参与计分的记忆都显式声明"T 之前历史无缺口"。
      // m_inc **故意不给**——它就是"行里写了访问痕迹、事件表补不出"的那种不可回放数据。
      wmEv('m_plain', 0), wmEv('m_old', 0), wmEv('m_arch', 0), wmEv('m_dorm', 0),
      wmEv('m_hist2', 0), wmEv('m_del', 0), wmEv('m_exp', 0), wmEv('m_other', 0),
      wmEv('m_f1', 0), wmEv('m_f2', 0),
      // T 之后的事件：不得影响 T 时刻（§5.8.2 #3）
      ev('m_plain', KIND.status, 5, 9, { to: 'archived' }),
      ev('m_old', KIND.reinforced, 3, 9, { s_strength: 2 }),
    ],
    query: query('q1', [
      cand('m_plain', { rn: 1.00 }),
      cand('m_old', { rn: 0.50 }),
      cand('m_arch', { rn: 0.80 }),
      cand('m_dorm', { rn: 0.70 }),
      cand('m_hist2', { rn: 0.65 }),
      cand('m_del', { rn: 0.97 }),
      cand('m_exp', { rn: 0.96 }),
      cand('m_other', { rn: 0.95 }),
      cand('m_inc', { rn: 0.75 }),
      cand('m_f1', { rn: 0.90 }),
      cand('m_f2', { rn: 0.85 }),
    ]),
  }
}

function runExp(experiment, patch = {}) {
  const runExperiment = needRunExperiment()
  const d = BASE_DATASET()
  const out = runExperiment({
    experiment,
    now: T,
    memories: d.memories,
    events: d.events,
    query: patch.query ?? d.query,
    ...patch.rest,
  })
  return out
}

const EXP = {}
function expOf(which) {
  if (!EXP[which]) {
    try {
      EXP[which] = runExp(which)
    } catch (e) {
      EXP[which] = { __error: e && e.message, __classified: e && e.classified ? e.kind : null }
    }
  }
  return EXP[which]
}
function needOut(which) {
  const o = expOf(which)
  if (o && o.__error) {
    if (o.__classified) throw new Missing(`runExperiment('${which}') 不可用：${o.__error}`)
    throw new Error(`runExperiment('${which}') 抛错：${o.__error}`)
  }
  if (!o || typeof o !== 'object') throw new Missing(`runExperiment('${which}') 未返回对象`)
  return o
}
function rankedOf(o, id) { return byId(o.ranked, id) }
function rankedIds(o) { return ids(o.ranked) }

test('F1 实验 A 的复合分：移除 retention_factor 项，而不是代入 1（§5.8.4）', () => {
  const A = needOut('A')
  const item = rankedOf(A, 'm_plain')
  ok(!!item, 'A 必须给 m_plain 打分')
  near(item && item.score, W.rel + W.I + W.moodFit + W.timeFit, 1e-9, 'A 的分数 = 0.45+0.15+0.10+0.10 = 0.80（retention 项被移除）')
  const substituted = W.rel + W.retention_factor + W.I + W.moodFit + W.timeFit
  ok(item && Math.abs(Number(item.score) - substituted) > 1e-6, `A 的分数不得等于 ${substituted}（那正是"把强度代入 1"的错法：该项恒为 0.20 会抬高绝对分）`)
  // 第二个候选：A 里 m_old 的分数与 retention 项无关（0.575 而非 0.775）
  const old = rankedOf(A, 'm_old')
  near(old && old.score, W.rel * 0.5 + W.I + W.moodFit + W.timeFit, 1e-9, 'A 中 m_old 分数 = 0.575（与强度无关）')
  ok(old && Math.abs(Number(old.score) - (W.rel * 0.5 + W.retention_factor * 1 + W.I + W.moodFit + W.timeFit)) > 1e-6,
    'A 中 m_old 分数不得按"强度=1 代入"算成 0.775')
})

test('F2 实验 B 的复合分：按 T 重算强度并保留 retention 项（§5.8.4）', () => {
  const B = needOut('B')
  const plain = rankedOf(B, 'm_plain')
  near(plain && plain.score, W.rel + W.retention_factor * 1 + W.I + W.moodFit + W.timeFit, 1e-9, 'B 中 m_plain（created_at=T）分数 = 1.00')
  const old = rankedOf(B, 'm_old')
  near(old && old.score, scoreB({ rn: 0.5, I: 1, mood: 1, time: 1, rf: getParam('memory.decay').rFloor }), 1e-9,
    'B 中 m_old 用 T 时刻强度（地板 0.02）→ 0.579')
})

test('F3 A 冻结强度=1 / B 重算强度（双向差分）', () => {
  const A = needOut('A')
  const B = needOut('B')
  const aOld = rankedOf(A, 'm_old')
  const bOld = rankedOf(B, 'm_old')
  near(aOld && aOld.memory_strength, 1, 1e-12, 'A 的 memory_strength 恒为 1（§5.8.4 freeze_strength=1）')
  near(bOld && bOld.memory_strength, strengthOf(200), 1e-9, 'B 的 memory_strength = 按 T 重算（200 天 → 地板 0.02）')
  near(aOld && aOld.retention_factor, 1, 1e-12, 'A 的 retention_factor 仍为 1（强度=1 的恒等映射），但该项不参与求和')
  ok(aOld && bOld && aOld.memory_strength !== bOld.memory_strength, '同一条记忆在 A/B 的强度必须不同（否则 B 没重算）')
  // 完整记录：A 与 B 的强度都应为 1（created_at=T）
  near(rankedOf(A, 'm_plain').memory_strength, 1, 1e-12, 'A 中 m_plain 强度=1')
  near(rankedOf(B, 'm_plain').memory_strength, 1, 1e-12, 'B 中 m_plain（Δt=0）强度=1')
})

test('F4 A 不过滤生命周期（含 archived）／B 按 T 重建后排除（双向）', () => {
  const A = needOut('A')
  const B = needOut('B')
  ok(has(A.ranked, 'm_arch'), 'A 必须包含 archived 记忆（§5.8.4 含 archived）')
  ok(has(A.ranked, 'm_dorm'), 'A 必须包含 dormant 记忆（不过滤生命周期）')
  ok(!has(A.excluded, 'm_arch'), 'A 不得把 archived 记进 excluded（不过滤 ≠ 排除）')
  ok(!has(B.ranked, 'm_arch'), 'B 不得包含 archived 记忆（按 T 重建状态后不参与）')
  ok(has(B.excluded, 'm_arch'), 'B 必须把 archived 明确记为排除项')
  ok(!has(B.ranked, 'm_dorm'), 'B 不得包含 dormant 记忆')
  ok(has(B.excluded, 'm_dorm'), 'B 必须把 dormant 明确记为排除项')
  // 生命周期状态按 T 重建，不是读当前行状态：m_hist2 当前 active、T 时刻 dormant
  ok(has(B.excluded, 'm_hist2'), 'B 必须排除 m_hist2（T 时刻已是 dormant，当前行写的是 active）')
  ok(!has(B.ranked, 'm_hist2'), 'B 的 ranked 里不得有 m_hist2')
  ok(has(A.ranked, 'm_hist2'), 'A 不看生命周期，m_hist2 必须仍参评')
})

test('F5 模糊通道：A 不启用／B 仅 active 且 <0.10 且每轮最多 1 条（§5.8.4 / §5.6.2）', () => {
  const A = needOut('A')
  const B = needOut('B')
  const fuzzyA = (A.ranked || []).filter((x) => x && x.fuzzy === true)
  eq(fuzzyA.length, 0, 'A 不得启用模糊通道（fuzzy 必须全为 false）')
  const lowInA = rankedOf(A, 'm_f1')
  ok(!!lowInA, 'A 必须包含低强度记忆（A 不看强度）')
  ok(lowInA && lowInA.fuzzy === false, 'A 中低强度记忆不得被标成模糊')
  const fuzzyB = (B.ranked || []).filter((x) => x && x.fuzzy === true)
  ok(fuzzyB.length >= 1, 'B 中存在 active 且强度 <0.10 的已准入记忆 → 必须有 1 条进模糊通道')
  ok(fuzzyB.length <= getParam('memory.fuzzy').maxItems, `B 每轮模糊通道最多 ${getParam('memory.fuzzy').maxItems} 条，实际 ${fuzzyB.length}`)
  // 低强度但 dormant/archived 的不得进模糊通道（生命周期轴先于强度轴，§5.6.2）
  const fuzzyIds = fuzzyB.map((x) => x.memory_id)
  ok(!fuzzyIds.includes('m_arch') && !fuzzyIds.includes('m_dorm'), 'dormant/archived 不得进模糊通道（R16：低强度与生命周期是两条轴）')
})

test('F6 两者都排除 deleted / 无权限 / 已失效（双向 + 对照）', () => {
  for (const which of ['A', 'B']) {
    const o = needOut(which)
    for (const bad of ['m_del', 'm_exp', 'm_other']) {
      ok(!has(o.ranked, bad), `${which} 的 ranked 不得含 ${bad}（§5.8.4 排除项）`)
      ok(has(o.excluded, bad), `${which} 必须把 ${bad} 明确记为排除项`)
    }
    ok(has(o.ranked, 'm_plain'), `${which} 不得一刀切：合规记录 m_plain 必须参评`)
    ok(!has(o.excluded, 'm_plain'), `${which} 不得把合规记录 m_plain 记进 excluded`)
    const reasons = (o.excluded || []).map((x) => x && x.reason)
    ok(reasons.length > 0 && reasons.every((r) => typeof r === 'string' && r.length > 0), `${which} 的每条 excluded 必须带非空 reason（声明必须有锚）`)
  }
})

test('F7 实验 A 不使用 finalMin=.25（自有门槛，§12.2）', () => {
  const runExperiment = needRunExperiment()
  const memories = [
    mem('m_lowA', { created_at: T, occurred_at: at(-2000), importance: 0, valence: 0, memory_strength: 1 }),
    mem('m_lowB', { created_at: T, occurred_at: at(-2000), importance: 0, valence: 0, memory_strength: 1 }),
  ]
  const events = [
    ev('m_lowA', KIND.created, 0, 1, { status: 'active' }), wmEv('m_lowA', 0),
    ev('m_lowB', KIND.created, 0, 1, { status: 'active' }), wmEv('m_lowB', 0),
  ]
  const q = query('q3', [
    { ...cand('m_lowA', { I: 0, mood: 0, time: 0 }), rel_norm: 0.09 },
    { ...cand('m_lowB', { I: 0, mood: 0, time: 0 }), rel_norm: 0.06 },
  ], { mood_valence: 0 })
  const A = runExperiment({ experiment: 'A', now: T, memories, events, query: q })
  const B = runExperiment({ experiment: 'B', now: T, memories, events, query: q })
  const aA = rankedOf(A, 'm_lowA')
  const aB = rankedOf(B, 'm_lowA')
  ok(aA && aA.admitted === true, 'A 中低分候选（0.09 的 rel_norm）必须准入——A 不用 finalMin')
  ok(aA && Number(aA.score) < getParam('memory.retrieval').finalMin, 'A 中该候选的分数本身低于 finalMin（夹具确实落在分界线下）')
  ok(aB && aB.admitted === false, 'B 中同一候选因 finalMin=.25 必须被拒（同一份夹具，其余全同）')
  ok(rankedOf(A, 'm_lowB') && rankedOf(A, 'm_lowB').admitted === true, 'A 中 rel_norm=0.06 也必须准入（≥absFloor 0.05）')
  ok(rankedOf(B, 'm_lowB') && rankedOf(B, 'm_lowB').admitted === false, 'B 中 rel_norm=0.06 也必须被拒')
})

test('F8 A 按 rel_norm 排序（rankBy=rel_norm），B 按复合分排序 —— 两种顺序必须能分开', () => {
  const runExperiment = needRunExperiment()
  const memories = [
    mem('m_x', { created_at: at(-200), occurred_at: T, importance: 0, valence: 0 }),
    mem('m_y', { created_at: T, occurred_at: T, importance: 1, valence: 1 }),
  ]
  const events = [
    ev('m_x', KIND.created, -200, 1, { status: 'active' }), wmEv('m_x', 0),
    ev('m_y', KIND.created, 0, 1, { status: 'active' }), wmEv('m_y', 0),
  ]
  const q = query('q2', [
    { ...cand('m_x', { I: 0, mood: 0, time: 1 }), rel_norm: 0.90 },
    { ...cand('m_y', { I: 1, mood: 1, time: 1 }), rel_norm: 0.50 },
  ])
  const A = runExperiment({ experiment: 'A', now: T, memories, events, query: q })
  const B = runExperiment({ experiment: 'B', now: T, memories, events, query: q })
  eq(JSON.stringify(rankedIds(A)), JSON.stringify(['m_x', 'm_y']), 'A 必须按 rel_norm 降序（0.90 > 0.50）')
  const bOrder = rankedIds(B)
  eq(JSON.stringify(bOrder), JSON.stringify(['m_y', 'm_x']), 'B 必须按复合分降序（0.775 > 0.509）')
  ok(JSON.stringify(rankedIds(A)) !== JSON.stringify(bOrder), 'A 与 B 的排序键不同，两种顺序必须被分开')
  near(rankedOf(A, 'm_x').score, scoreA({ rn: 0.9, I: 0, mood: 0, time: 1 }), 1e-9, 'A 中 m_x 分数 = 0.505（0.45·0.9 + 0.10·时间贴合）')
  near(rankedOf(A, 'm_y').score, scoreA({ rn: 0.5, I: 1, mood: 1, time: 1 }), 1e-9, 'A 中 m_y 分数 = 0.575')
  near(rankedOf(B, 'm_x').score, scoreB({ rn: 0.9, I: 0, mood: 0, time: 1, rf: getParam('memory.decay').rFloor }), 1e-9, 'B 中 m_x 分数 = 0.509（强度=地板 0.02）')
  near(rankedOf(B, 'm_y').score, scoreB({ rn: 0.5, I: 1, mood: 1, time: 1, rf: 1 }), 1e-9, 'B 中 m_y 分数 = 0.775')
})

test('F9 topK 名额守恒（§5.6.2 ⑧ / §12.2 topK=5）', () => {
  const A = needOut('A')
  const admitted = (A.ranked || []).filter((x) => x && x.admitted === true)
  ok(stringArray(A.topK), 'topK 必须是 id 字符串数组')
  eq(A.topK.length, Math.min(getParam('memory.retrieval').topK, admitted.length), 'topK 长度 = min(5, 准入数)')
  eq(new Set(A.topK).size, A.topK.length, 'topK 不得有重复')
  const prefix = admitted.slice(0, A.topK.length).map((x) => x.memory_id)
  eq(JSON.stringify(A.topK), JSON.stringify(prefix), 'topK 必须正好是 ranked 里准入项的前缀（不得跳着取）')
  const scores = admitted.map((x) => Number(x.score))
  ok(scores.every((v, i) => i === 0 || scores[i - 1] >= v - 1e-12), 'A 的准入项按分数单调不增（排序结果逐项核对）')
  ok(admitted.length >= 5, `夹具里准入项应 ≥5 条，实际 ${admitted.length}（否则 topK 上限没被测到）`)
})

test('F10 hasValidHit 是独立的第一道闸（§5.6.2 R23）', () => {
  const runExperiment = needRunExperiment()
  const memories = [mem('m_hvh', { created_at: T, occurred_at: T, importance: 1, valence: 1 }), mem('m_plain', { created_at: T, occurred_at: T, importance: 1, valence: 1 })]
  const events = [ev('m_hvh', KIND.created, 0, 1, { status: 'active' }), wmEv('m_hvh', 0), ev('m_plain', KIND.created, 0, 1, { status: 'active' }), wmEv('m_plain', 0)]
  const q = query('q4', [
    { ...cand('m_hvh', { hvh: false }), rel_norm: 1 },
    { ...cand('m_plain', { hvh: true }), rel_norm: 1 },
  ])
  for (const which of ['A', 'B']) {
    const o = runExperiment({ experiment: which, now: T, memories, events, query: q })
    ok(rankedOf(o, 'm_hvh') && rankedOf(o, 'm_hvh').admitted === false,
      `${which}: has_valid_hit=false 的候选即使 rel_norm=1 也不得准入`)
    ok(rankedOf(o, 'm_plain') && rankedOf(o, 'm_plain').admitted === true,
      `${which}: 同样 rel_norm 但 has_valid_hit=true 必须准入（差分对照）`)
    ok(!o.topK.includes('m_hvh'), `${which}: topK 不得含 has_valid_hit=false 的候选`)
  }
})

// ═══════════════════════ G. history_incomplete（§5.8.3）═══════════════════════

test('G1 覆盖率与不可回放条数必须自洽（§5.8.3⑤）', () => {
  for (const which of ['A', 'B']) {
    const o = needOut(which)
    const rep = o.report
    ok(rep && typeof rep === 'object', `${which}.report 必须是对象`)
    ok(Number.isInteger(rep.total), `${which}.report.total 必须是整数`)
    ok(Number.isInteger(rep.replayable) && Number.isInteger(rep.unreplayable), `${which}.report 的 replayable/unreplayable 必须是整数`)
    eq(rep.replayable + rep.unreplayable, rep.total, `${which}.report: replayable + unreplayable = total`)
    eq((o.history_incomplete || []).length, rep.unreplayable, `${which}: history_incomplete 条数必须等于 unreplayable`)
    eq(new Set(o.history_incomplete || []).size, (o.history_incomplete || []).length, `${which}: history_incomplete 不得重复`)
    near(rep.coverage, rep.total === 0 ? 1 : rep.replayable / rep.total, 1e-12, `${which}: coverage = replayable/total（单独报告覆盖率）`)
    ok(rep.coverage >= 0 && rep.coverage <= 1, `${which}: coverage ∈ [0,1]`)
  }
})

test('G2 B 的正式计分不得混入不可回放记录（§5.8.3④）', () => {
  const B = needOut('B')
  ok(has(B.history_incomplete, 'm_inc'), 'B 必须把 m_inc 报成 history_incomplete')
  ok(!has(B.ranked, 'm_inc'), 'B 的 ranked 不得含不可回放记录（不得混入正式计分候选集）')
  ok(!(B.topK || []).includes('m_inc'), 'B 的 topK 不得含不可回放记录')
  ok(has(B.excluded, 'm_inc'), 'B 必须把 m_inc 明确记为排除项')
  ok((B.report || {}).unreplayable >= 1, 'B 的 unreplayable 计数必须 ≥1')
})

test('G3 只有历史事件时间的记录仍可用于实验 A（§5.8.3 表）', () => {
  const A = needOut('A')
  ok(has(A.ranked, 'm_inc'), 'A 必须仍可参评不可回放记录（该表：只能用于实验 A）')
  ok(has(A.history_incomplete, 'm_inc'), 'A 也必须把它标出来（标记 ≠ 不能用）')
  const a2 = (A.report || {}).unreplayable
  ok(Number.isInteger(a2) && a2 >= 1, 'A 的报告里也要有不可回放条数（单独报告，不混入 B）')
})

test('G4 不得伪造时间戳补齐历史（§5.8.2 #5）', () => {
  const replayAt = needReplayAt()
  const out = replayAt({
    now: T,
    memories: [mem('mInc', { created_at: at(-30), last_reinforced_at: at(30), last_user_accessed_at: at(40) })],
    events: [ev('mInc', KIND.created, -30, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const got = byId(out && out.memories, 'mInc')
  ok(!!got, 'mInc 在 T 时刻存在')
  if (got) {
    eq(got.history_incomplete, true, '行里写了 T 之后的强化/访问时间、事件表却补不出 → history_incomplete=true')
    eq(got.last_reinforced_at, null, '不得伪造 last_reinforced_at（不得拿行里的 T+30d，也不得拿 T 顶上）')
    eq(got.last_user_accessed_at, null, '不得伪造 last_user_accessed_at')
    ok(got.last_reinforced_at !== T && got.last_reinforced_at !== at(-30), '不得用 T 或 created_at 冒充缺失的强化时间')
    eq(got.created_at, at(-30), 'created_at 必须原样回显，不得伪造')
  }
  // 完整记录不得被误标（Q9：这条要证明"完整记忆不被误标"，所以必须显式带完整性证据）
  const cleanOut = replayAt({
    now: T,
    memories: [mem('mClean', { created_at: at(-10) })],
    events: [ev('mClean', KIND.created, -10, 1, { status: 'active' }), wmEv('mClean', 0)],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  const clean = byId(cleanOut && cleanOut.memories, 'mClean')
  eq(clean && clean.history_incomplete, false, '有完整性证据的记录不得被误标 history_incomplete')
  eq((cleanOut.report || {}).unreplayable, 0, '只有完整记录时 unreplayable 必须为 0（守卫不误触发）')
  // 反向（Q9）：同一条记录抽掉证据 → 必须转成不可回放
  const noProof = replayAt({
    now: T,
    memories: [mem('mClean', { created_at: at(-10) })],
    events: [ev('mClean', KIND.created, -10, 1, { status: 'active' })],
    replay_lifecycle_events: true, simulate_lifecycle_transitions: false,
  })
  eq(byId(noProof && noProof.memories, 'mClean').history_incomplete, true, '抽掉完整性证据后必须转为 history_incomplete=true（反向）')
  eq((noProof.report || {}).unreplayable, 1, '抽掉证据后 unreplayable 必须为 1')
})

test('G5 不可回放记录不得被视为"T 时刻已存在"（§5.8.3③）', () => {
  const runExperiment = needRunExperiment()
  const memories = [mem('mOnlyInc', { created_at: at(-30), last_user_accessed_at: at(40), importance: 1, valence: 1 })]
  const events = [ev('mOnlyInc', KIND.created, -30, 1, { status: 'active' })]
  const q = query('q5', [cand('mOnlyInc', { rn: 1 })])
  const B = runExperiment({ experiment: 'B', now: T, memories, events, query: q })
  const a = rankedOf(B, 'mOnlyInc')
  ok(a === null || a === undefined || a.admitted === false, 'B 中不得对不可回放记录给出准入结论')
  ok(!(B.topK || []).includes('mOnlyInc'), 'B 的 topK 不得含不可回放记录')
  eq((B.report || {}).unreplayable, 1, '本夹具只有一条记录且不可回放 → unreplayable=1')
  eq((B.report || {}).replayable, 0, '同夹具 replayable=0')
  near((B.report || {}).coverage, 0, 1e-12, '覆盖率必须为 0（不得因不可回放而虚报覆盖）')
})

// ═══════════════════════ H. 声明与行为锚（rule 9/12/14）═══════════════════════

test('H1 policy 回显必须与 §11 参数一致（声明 ↔ 行为同源）', () => {
  const a = needOut('A')
  const b = needOut('B')
  const pa = a.policy || {}
  const pb = b.policy || {}
  eq(pa.freeze_strength, 1, 'A.policy.freeze_strength = 1')
  eq(pa.include_retention_term, false, 'A.policy.include_retention_term = false')
  eq(pa.lifecycle_filter, false, 'A.policy.lifecycle_filter = false')
  eq(pa.include_archived_evidence, true, 'A.policy.include_archived_evidence = true')
  eq(pa.useFinalMin, false, 'A.policy.useFinalMin = false')
  eq(pa.rankBy, 'rel_norm', 'A.policy.rankBy = rel_norm')
  eq(pb.replay_strength, true, 'B.policy.replay_strength = true')
  eq(pb.include_retention_term, true, 'B.policy.include_retention_term = true')
  eq(pb.lifecycle_filter, true, 'B.policy.lifecycle_filter = true')
  eq(pb.include_archived_evidence, false, 'B.policy.include_archived_evidence = false')
  // 声明必须与 §11 的参数表同源
  eq(JSON.stringify(pa.include_retention_term), JSON.stringify(getParam('evaluation.experiment_a').include_retention_term), 'A.policy 与 params 同源')
  eq(JSON.stringify(pb.lifecycle_filter), JSON.stringify(getParam('evaluation.experiment_b').lifecycle_filter), 'B.policy 与 params 同源')
  ok(!Object.hasOwn(pa, 'simulate_lifecycle_transitions') || pa.simulate_lifecycle_transitions === false,
    'common 里 simulate_lifecycle_transitions=false 不得被实验覆盖成 true')
})

test('H2 实验 B 的状态语义必须等价于 (replay=true, simulate=false)（§5.8.6）', () => {
  // 用 m_hist2（当前行 active、T 时刻 dormant）作区分器
  const B = needOut('B')
  ok(has(B.excluded, 'm_hist2'), 'B 的状态必须来自事件重放：T 时刻 dormant → 排除')
  ok(has(B.ranked, 'm_old'), 'B 中 m_old 必须参评（T 时刻 active，只是强度低）')
})

test('H3 两种实验不得共用一个分数（§12.2 / §5.8.4：不得把 A 与 B 合成一个分数）', () => {
  const A = needOut('A')
  const B = needOut('B')
  const aInc = rankedOf(A, 'm_inc')
  const bInc = rankedOf(B, 'm_inc')
  ok(aInc && !bInc, 'A 有、B 无的记录必须能被分别看到（A 与 B 是两套独立结果）')
  ok(has(A.ranked, 'm_arch') && !has(B.ranked, 'm_arch'), 'archived 在 A 参评、在 B 不参评 → 两个实验确实分开跑')
  ok(!Object.hasOwn(A, 'production-recall@5') && !Object.hasOwn(B, 'evidence-recall@5'),
    '不得把 A/B 两个指标塞进同一个结果对象冒充同一个分数')
})

test('H4 文档锚：§5.8 六条硬规则与 A/B 差异仍在文档里（防换锚）', () => {
  ok(S582.includes('event_time ≤ T'), '§5.8.2 仍要求 event_time ≤ T')
  ok(S582.includes('按**事件序号**') || S582.includes('事件序号'), '§5.8.2 仍要求按事件序号定序')
  ok(S582.includes('history_incomplete'), '§5.8.2 仍有 history_incomplete')
  ok(S582.includes('不得**更新** `last_access_at`') || S582.includes('last_access_at'), '§5.8.2 仍禁止更新 last_access_at')
  ok(S583.includes('不得伪造') && S583.includes('覆盖率'), '§5.8.3 仍有"不得伪造"与"覆盖率"')
  ok(S584.includes('从公式中移除 `retention_factor` 项'), '§5.8.4 仍是"移除 retention_factor 项"而不是"代入 1"')
  ok(S584.includes('不过滤') && S584.includes('模糊通道'), '§5.8.4 仍有"不过滤生命周期"与"模糊通道"两行')
  ok(S586.includes('两个独立参数') || S586.includes('独立参数'), '§5.8.6 仍要求两个独立参数')
  ok(S122.includes('useFinalMin') || S122.includes('不使用** `finalMin'), '§12.2 仍规定实验 A 不使用 finalMin')
  ok(S581.includes('三者不可互相替代'), '§5.8.1 仍是"三者不可互相替代"')
  ok(S126.includes('未来事件影响过去状态'), '§12.6#11 仍要求"未来事件不影响过去状态"')
})

// ═══════════════════════ I. 顺序敏感与存在性：直接打回放入口本身（§5.8.2 #2/#3/#4）═══════════════════════
// 这一组**不复用** events.js 的既有函数：§5.8.2 的定序与"不存在"必须在**本批的回放入口**
// （eval 的 replayStateAt / replayAt）上可观察，否则实现里换一份排序就能蒙过判据。

const statusEv = (memory_id, days, seq, to) => ({
  memory_id, kind: 'status', at: at(days), seq, payload: JSON.stringify({ to }),
})

test('I1 同一时刻必须按 seq 定序，且与数组顺序无关（§5.8.2 #2）', () => {
  const replayStateAt = needReplayStateAt()
  const replayAt = needReplayAt()
  const m = mem('mSeq', { created_at: at(-20) })
  const dormantFirst = [statusEv('mSeq', -1, 1, 'dormant'), statusEv('mSeq', -1, 2, 'archived')]
  const archivedFirst = [statusEv('mSeq', -1, 2, 'archived'), statusEv('mSeq', -1, 1, 'dormant')]

  eq(replayStateAt(m, dormantFirst, TMS).status, 'archived', '同刻 seq1=dormant、seq2=archived → seq 大的后发生 → archived')
  eq(replayStateAt(m, archivedFirst, TMS).status, 'archived', '把数组插入顺序倒过来（seq 不变）→ 仍必须是 archived（不得依赖数组/数据库返回顺序）')

  const viaReplayAt1 = byId(replayAt({ now: T, memories: [m], events: dormantFirst, replay_lifecycle_events: true, simulate_lifecycle_transitions: false }).memories, 'mSeq')
  const viaReplayAt2 = byId(replayAt({ now: T, memories: [m], events: archivedFirst, replay_lifecycle_events: true, simulate_lifecycle_transitions: false }).memories, 'mSeq')
  eq(viaReplayAt1 && viaReplayAt1.status, 'archived', 'replayAt 上同样必须得 archived（换入口不得换结论）')
  eq(viaReplayAt2 && viaReplayAt2.status, 'archived', 'replayAt 上插入顺序倒置后仍必须是 archived')

  // 双向控制：交换 seq（archived 在前、dormant 在后）→ 结论必须翻成 dormant，
  // 否则"恒返回 archived"或"只认数组最后一条"的写法也能过。
  const swapped = [statusEv('mSeq', -1, 1, 'archived'), statusEv('mSeq', -1, 2, 'dormant')]
  eq(replayStateAt(m, swapped, TMS).status, 'dormant', '交换同刻 seq → 结论必须翻成 dormant（差分）')
  const onlyOne = [statusEv('mSeq', -1, 1, 'dormant')]
  eq(replayStateAt(m, onlyOne, TMS).status, 'dormant', '只给一条 status 事件时必须得到它的值（夹具确实被消费）')
})

test('I2 跨时刻乱序插入也必须先按时间定序（§5.8.2 #2/#3）', () => {
  const replayStateAt = needReplayStateAt()
  const replayAt = needReplayAt()
  const m = mem('mCrs', { created_at: at(-30) })
  // seq 与时间**故意相反**：只看 seq 会得 dormant，只看时间才得 active
  const laterWrittenFirst = [statusEv('mCrs', -5, 1, 'active'), statusEv('mCrs', -10, 9, 'dormant')]
  const reversedArray = [statusEv('mCrs', -10, 9, 'dormant'), statusEv('mCrs', -5, 1, 'active')]

  eq(replayStateAt(m, laterWrittenFirst, TMS).status, 'active', 'T-10d 的 dormant 写在 T-5d 的 active 之后 → 时间胜出 → active（只按 seq 会得 dormant）')
  eq(replayStateAt(m, reversedArray, TMS).status, 'active', '同一对事件换个数组顺序 → 仍必须是 active')

  const r1 = byId(replayAt({ now: T, memories: [m], events: laterWrittenFirst, replay_lifecycle_events: true, simulate_lifecycle_transitions: false }).memories, 'mCrs')
  eq(r1 && r1.status, 'active', 'replayAt 上同样必须按时间定序 → active')

  // 双向控制：把时间关系反过来（时间说 dormant、seq 也说 dormant 之外的另一条），
  // 必须得 dormant——证明不是"恒 active"，也不是"只看最后一条时间戳"。
  const inverse = [statusEv('mCrs', -10, 1, 'active'), statusEv('mCrs', -5, 9, 'dormant')]
  eq(replayStateAt(m, inverse, TMS).status, 'dormant', '时间更晚的是 dormant → 结论必须翻成 dormant（差分）')
})

test('I3 created_at > T 的必须 exists=false，created_at = T 的必须存在（§5.8.2 #4）', () => {
  const replayStateAt = needReplayStateAt()
  const replayAt = needReplayAt()
  const oneMsLater = new Date(TMS + 1).toISOString()
  const mFuture = mem('mT1ms', { created_at: oneMsLater })
  const mEdge = mem('mT0', { created_at: T })

  const sFuture = replayStateAt(mFuture, [], TMS)
  const sEdge = replayStateAt(mEdge, [], TMS)
  eq(sFuture.exists, false, 'created_at = T+1ms → T 时刻视为尚不存在（exists === false）')
  eq(sFuture.status, null, '不存在的记录不得给出状态（不得回显行里的 active）')
  eq(sFuture.history_incomplete, false, '未来的记录不是"历史不全"，不得误标 history_incomplete')
  eq(sEdge.exists, true, 'created_at = T（含等号）→ 必须存在（exists === true）')
  eq(sEdge.status, 'active', '存在的记录必须有状态')

  // 管线侧成对：同一份载荷里一条超时、一条刚好在边界
  const out = replayAt({ now: T, memories: [mFuture, mEdge], events: [], replay_lifecycle_events: true, simulate_lifecycle_transitions: false })
  eq(JSON.stringify(out.not_yet), JSON.stringify(['mT1ms']), 'replayAt 的 not_yet 必须恰含 created_at > T 的那条')
  ok(!has(out.memories, 'mT1ms'), 'created_at > T 的记录不得出现在 T 时刻的重建结果里')
  ok(has(out.memories, 'mT0'), 'created_at = T 的记录必须出现在重建结果里（双向）')
  ok(!has(out.history_incomplete, 'mT1ms'), '未来的记录不得被算进 history_incomplete（不可回放 ≠ 尚未创建）')
  eq(byId(out.memories, 'mT0') && byId(out.memories, 'mT0').status, 'active', '边界记录的状态必须是 active')
})

test('I4 §5.8.3 完整性四态全覆盖（stateAt 与 replayStateAt 必须同口径）', () => {
  const replayStateAt = needReplayStateAt()
  const m = mem('mQ', { created_at: at(-10) })
  const created = ev('mQ', KIND.created, -10, 1, { status: 'active' })
  const statusEv = ev('mQ', KIND.status, -5, 2, { to: 'dormant' })

  // ① 完全没有事件日志 → true / no_event_log / evidence=null
  const a1 = EV.stateAt({ memory: m, events: [], T })
  eq(a1.historyIncomplete, true, '① 无事件日志 → historyIncomplete=true')
  eq(a1.approximate, true, '① 无事件日志 → approximate=true')
  eq(a1.reason, 'no_event_log', '① reason=no_event_log')
  eq(a1.evidence, null, '① P-6：evidence=null')
  const a2 = replayStateAt(m, [], TMS)
  eq(a2.history_incomplete, true, '① replayStateAt 同口径 → incomplete')
  eq(a2.reason, 'no_event_log', '① replayStateAt reason=no_event_log')
  eq(a2.evidence, null, '① P-6：replayStateAt evidence=null')

  // ② 有 created、无证据 → true / history_incomplete / evidence=null
  const b1 = EV.stateAt({ memory: m, events: [created], T })
  eq(b1.historyIncomplete, true, '② 只有 created（无证据）→ true')
  eq(b1.reason, 'history_incomplete', '② reason=history_incomplete')
  eq(b1.evidence, null, '② P-6：evidence=null（有 created ≠ 有证据）')
  const b2 = replayStateAt(m, [created], TMS)
  eq(b2.history_incomplete, true, '② replayStateAt 同口径 → true')
  eq(b2.evidence, null, '② P-6：replayStateAt evidence=null')

  // ③ 有 created 且能证明 → false；两种证据机制都必须认（别名交叉断言）
  const cDeclared = EV.stateAt(m, [created], T, { completeness: 'verified' })
  eq(cDeclared.historyIncomplete, false, '③ 调用方声明 verified → 完整')
  eq(cDeclared.approximate, false, '③ 声明 verified → 不标近似')
  eq(cDeclared.evidence, 'declared', '③ P-6：声明来源 → evidence=declared')
  const cWatermark = EV.stateAt({ memory: m, events: [created, wmEv('mQ', 0)], T })
  eq(cWatermark.historyIncomplete, false, '③ 事件流水位（kind=history_complete）→ 完整')
  eq(cWatermark.evidence, 'watermark', '③ P-6：水位来源 → evidence=watermark')
  const cWatermarkPayload = EV.stateAt({ memory: m, events: [created, wmPayloadEv('mQ', 0)], T })
  eq(cWatermarkPayload.historyIncomplete, false, '③ 事件流水位（payload.complete=true）→ 同样完整（两种形式的别名必须通）')
  eq(cWatermarkPayload.evidence, 'watermark', '③ P-6：payload.complete=true 也必须记成 watermark（同一个来源不能有两个名字）')
  const c3 = replayStateAt(m, [created, wmEv('mQ', 0)], TMS)
  eq(c3.history_incomplete, false, '③ replayStateAt 认水位 → 完整')
  eq(c3.evidence, 'watermark', '③ P-6：replayStateAt evidence=watermark')
  const c3d = replayStateAt(m, [created], TMS, { completeness: 'verified' })
  eq(c3d.history_incomplete, false, '③ replayStateAt 认声明 → 完整')
  eq(c3d.evidence, 'declared', '③ P-6：replayStateAt evidence=declared')
  // 水位必须 event_time ≤ T 才算（§5.8.2 #3）
  const cLate = replayStateAt(m, [created, wmEv('mQ', 5)], TMS)
  eq(cLate.history_incomplete, true, '③ T 之后的水位不得为 T 时刻作证')
  eq(cLate.evidence, null, '③ P-6：T 之后的水位不算证据 → evidence=null（不得因为它存在就记 watermark）')

  // ④ 有部分事件、但无证据 → true / history_incomplete / evidence=null，且状态仍按事件重放
  const d1 = EV.stateAt({ memory: m, events: [created, statusEv], T })
  eq(d1.historyIncomplete, true, '④ created + status 但无证据 → 仍判不完整')
  eq(d1.reason, 'history_incomplete', '④ reason=history_incomplete')
  eq(d1.evidence, null, '④ P-6：evidence=null')
  eq(d1.status, 'dormant', '④ 不完整 ≠ 不给状态：状态仍按事件重放')
  const d2 = replayStateAt(m, [created, statusEv], TMS)
  eq(d2.history_incomplete, true, '④ replayStateAt 同口径 → true')
  eq(d2.evidence, null, '④ P-6：replayStateAt evidence=null')
  eq(d2.status, 'dormant', '④ replayStateAt 状态同样按事件重放')

  // 四态表的不变式：approximate 必须与 history_incomplete 同值（四行都一致）
  for (const [label, x] of [['①', a1], ['②', b1], ['③', cWatermark], ['④', d1]]) {
    eq(x.approximate, x.historyIncomplete, `${label} 四态表不变式：approximate 必须与 historyIncomplete 同值`)
  }
  for (const [label, x] of [['①', a2], ['②', b2], ['③', c3], ['④', d2]]) {
    eq(x.approximate, x.history_incomplete, `${label} replayStateAt 同不变式：approximate 必须与 history_incomplete 同值`)
  }

  // P-6 双向不变式：evidence 与完整性结论必须互相蕴含（防"字段在但语义错"）
  const samples = [
    ['stateAt①', a1, 'historyIncomplete'], ['stateAt②', b1, 'historyIncomplete'],
    ['stateAt③declared', cDeclared, 'historyIncomplete'], ['stateAt③watermark', cWatermark, 'historyIncomplete'],
    ['stateAt④', d1, 'historyIncomplete'],
    ['rsa①', a2, 'history_incomplete'], ['rsa②', b2, 'history_incomplete'],
    ['rsa③declared', c3d, 'history_incomplete'], ['rsa③watermark', c3, 'history_incomplete'],
    ['rsa③late', cLate, 'history_incomplete'], ['rsa④', d2, 'history_incomplete'],
  ]
  for (const [label, x, key] of samples) {
    const incomplete = x[key] === true
    ok(['declared', 'watermark', null].includes(x.evidence), `${label}: evidence 取值必须 ∈ declared|watermark|null，实际=${show(x.evidence)}`)
    eq(x.evidence === null, incomplete, `${label}: evidence===null ⇔ history_incomplete===true（正向：完整必须有证据）`)
    if (!incomplete) ok(x.evidence !== null, `${label}: history_incomplete===false ⇒ evidence 必须非 null（P-6 硬规则）`)
    if (x.evidence === null && x.approximate !== undefined) ok(x.approximate === true, `${label}: evidence===null ⇒ approximate 必须为 true（P-6 硬规则）`)
  }
})

test('I5 三个入口必须同口径：history_incomplete 与 evidence 逐例相等', () => {
  const replayAt = needReplayAt()
  const replayStateAt = needReplayStateAt()
  const created = ev('mX', KIND.created, -10, 1, { status: 'active' })
  const cases = [
    { label: '有 created、无证据', events: [created], incomplete: true, evidence: null },
    { label: '完全没有事件日志', events: [], incomplete: true, evidence: null },
    { label: 'created + 水位证据', events: [created, wmEv('mX', 0)], incomplete: false, evidence: 'watermark' },
    // 声明式证据必须能从**管线入口**传下去（否则实验 B 除了水位永远拿不到"完整"）
    { label: 'created + 声明证据', events: [created], opts: { completeness: 'verified' }, incomplete: false, evidence: 'declared' },
  ]
  for (const c of cases) {
    const m = mem('mX', { created_at: at(-10) })
    const rsa = replayStateAt(m, c.events, TMS, c.opts ?? {})
    const sa = EV.stateAt(m, c.events, T, c.opts ?? {})
    const out = replayAt({ now: T, memories: [m], events: c.events, replay_lifecycle_events: true, simulate_lifecycle_transitions: false, ...(c.opts ?? {}) })
    const got = byId(out.memories, 'mX')
    // history_incomplete：三处一致
    eq(rsa.history_incomplete, sa.historyIncomplete, `「${c.label}」：stateAt 与 replayStateAt 的 history_incomplete 必须一致`)
    eq(got && got.history_incomplete, rsa.history_incomplete, `「${c.label}」：replayAt 与 replayStateAt 的 history_incomplete 必须一致（口径只能有一个来源）`)
    eq(got && got.history_incomplete, c.incomplete, `「${c.label}」：按 Q9 四态表应为 ${c.incomplete}`)
    eq(has(out.history_incomplete, 'mX'), c.incomplete, `「${c.label}」：replayAt.history_incomplete 名单必须与逐条结论一致`)
    // evidence：三处一致（P-6 升格为契约字段）
    eq(sa.evidence, c.evidence, `「${c.label}」：stateAt 的 evidence 应为 ${show(c.evidence)}`)
    eq(rsa.evidence, c.evidence, `「${c.label}」：replayStateAt 的 evidence 应为 ${show(c.evidence)}`)
    eq(got && got.evidence, c.evidence, `「${c.label}」：replayAt 也必须给出同一个 evidence（证据来源是三处共用的唯一结论）`)
  }
})

// ═══════════════════════ 收尾 ═══════════════════════
try { resetParams() } catch { /* 参数异常不应影响计数 */ }

const kindOf = (f) => {
  if (f.kind) return f.kind
  if (/^\[缺失\]/.test(f.msg)) return '实现缺失'
  if (/抛错/.test(f.msg)) return '实现不符'
  return '实现不符'
}
const byKind = {}
for (const f of fails) {
  const k = kindOf(f)
  byKind[k] = (byKind[k] || 0) + 1
}
const total = pass + fails.length

console.log(`设计文档：${PINNED_DOC}（钉死）`)
console.log(`模块加载失败：${LOAD_ERRORS.length ? LOAD_ERRORS.join('；') : '无'}`)
console.log(`事件类别（registry 登记）：${EVAL_KINDS.join('/')}`)
console.log(`测试组：${seenTests.length} 个`)
if (fails.length) {
  console.log('\n失败明细：')
  for (const f of fails) console.log(`  ✗ [${kindOf(f)}] ${f.test} → ${f.msg}`)
}
console.log(`\n按类：${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' / ') || '无失败'}`)
console.log(`\n结果：${pass} 通过 / ${fails.length} 失败（共 ${total} 条断言）`)
if (fails.length) process.exit(1)



