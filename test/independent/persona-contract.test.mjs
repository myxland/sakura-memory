#!/usr/bin/env node
/**
 * 独立合同检查（persona-contract）—— 第 1 批：基础层
 *
 * 判据来源**只有**设计文档：`心智系统-总体设计-<PINNED_DOC_VERSION>.md`（版本由 test/_doc.mjs 的
 * PINNED_DOC_VERSION 钉死；本文件内不写死版本号）。
 * 本文件**故意不读** `next/test/*.test.mjs` / `next/test/mutants.mjs`，以免判据被现有测试污染。
 * 可以读实现代码（`next/core/*`），但每条断言的期望值都从文档解析或写出并注明章节与依据。
 *
 * 覆盖：§6（人格）/ §7（预算、快照）/ §9（事件、错误码、RequestMeta）/ §10（删除、隐私、鉴权）/ §11（参数）。
 *
 * 三条写法纪律：
 *   1. 双向：集合相等，不是子集——既查"文档要求的代码里有"，也查"代码有文档没有的"。
 *   2. 行为优先：能插库验证的一律插库验证，不用 grep 字符串/typeof/length>0 代替行为。
 *   3. 不自证：期望值一律来自文档；仅在明确标注处做跨文件一致性检查（values ↔ params ↔ schema），
 *      这类检查失败同样有意义（漂移）。
 *
 * 运行：node next/test/independent/persona-contract.test.mjs
  * 断言 id 前缀 = PC —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import * as V from '../../core/values.js'
import * as C from '../../core/constants.js'
import * as P from '../../core/params.js'
import * as E from '../../core/errors.js'
import * as DECAY from '../../core/decay.js'
import * as PEND from '../../core/pending.js'
import { loadPinnedDoc } from '../_doc.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DOC_PATH = loadPinnedDoc().path
const SCHEMA_PATH = path.resolve(HERE, '../../core/schema.sql')
const CORE = path.resolve(HERE, '../../core')

// ────────────────────────────── 计数与断言工具 ──────────────────────────────
let pass = 0
let fail = 0
const failures = []
const notes = []

function t(label, fn) {
  try {
    fn()
    pass++
  } catch (e) {
    fail++
    failures.push(`✗ ${label}\n    ${e.message}`)
  }
}
function ok(cond, msg) {
  if (!cond) throw new Error(msg)
}
function eq(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}：实际 ${JSON.stringify(actual)}，文档要求 ${JSON.stringify(expected)}`)
  }
}
/** 对象比较忽略键序（键集仍需相同，否则 setEq 会先报） */
function eqObj(actual, expected, what) {
  const norm = (o) =>
    JSON.stringify(Object.keys(o || {}).sort().reduce((acc, k) => ((acc[k] = o[k]), acc), {}))
  if (norm(actual) !== norm(expected)) {
    throw new Error(`${what}：实际 ${JSON.stringify(actual)}，文档要求 ${JSON.stringify(expected)}`)
  }
}
function eqNum(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}：实际 ${actual}，文档要求 ${expected}`)
}
function setEq(actualList, expectedList, what) {
  const a = [...new Set(actualList)].sort()
  const b = [...new Set(expectedList)].sort()
  const missing = b.filter((x) => !a.includes(x))
  const extra = a.filter((x) => !b.includes(x))
  if (missing.length || extra.length) {
    throw new Error(`${what}：文档有但代码无 [${missing.join(', ')}]；代码有但文档无 [${extra.join(', ')}]`)
  }
}
function throws(fn, what) {
  try {
    fn()
  } catch {
    return
  }
  throw new Error(`${what}：本应被拒，实际通过了`)
}
function rejects(db, sql) {
  try {
    db.exec(sql)
    return false
  } catch {
    return true
  }
}
function freshDb() {
  const d = new DatabaseSync(':memory:')
  d.exec(readFileSync(SCHEMA_PATH, 'utf8'))
  return d
}
const cols = (d, table) => d.prepare(`PRAGMA table_info('${table}')`).all()
const colNames = (d, table) => cols(d, table).map((c) => c.name)
const tableSql = (d, table) => d.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(table)?.sql || ''
function uniqueIndexColumns(d, table) {
  const out = []
  for (const idx of d.prepare(`PRAGMA index_list('${table}')`).all()) {
    if (!idx.unique) continue
    out.push(d.prepare(`PRAGMA index_info('${idx.name}')`).all().map((c) => c.name))
  }
  return out
}
const memInsert = (id, sens, pol) =>
  `INSERT INTO memories (id,memory_type,gist,created_at,sensitivity,cloud_policy) VALUES ('${id}','semantic','g','2026-01-01','${sens}','${pol}')`

// ────────────────────────────── 文档解析 ──────────────────────────────
function parseDoc() {
  const text = readFileSync(DOC_PATH, 'utf8')
  const lines = text.split(/\r?\n/)
  const ANY_HEADING = /^#{2,4} /
  const sec = (startRe, endRe) => {
    const i = lines.findIndex((l) => startRe.test(l))
    if (i < 0) throw new Error(`文档缺章节：${startRe}`)
    const end = endRe || ANY_HEADING
    let j = i + 1
    while (j < lines.length && !end.test(lines[j])) j++
    return lines.slice(i, j)
  }
  const ticks = (s) => [...String(s).matchAll(/`([^`]+)`/g)].map((m) => m[1])
  const num = (s, re, what) => {
    const m = String(s).match(re)
    if (!m) throw new Error(`文档解析失败（${what}）：${re}`)
    return Number(m[1])
  }
  const cellsOf = (l) => l.split('|').slice(1, -1).map((c) => c.trim())
  const tableAfter = (secLines, headerText) => {
    const i = secLines.findIndex((l) => l.includes(headerText))
    if (i < 0) throw new Error(`文档缺表格：${headerText}`)
    const rows = []
    for (let j = i + 1; j < secLines.length && secLines[j].startsWith('|'); j++) {
      if (/^\|[-: |]+\|$/.test(secLines[j])) continue
      rows.push(cellsOf(secLines[j]))
    }
    return rows
  }
  const kvPairs = (txt) => {
    const out = {}
    for (const m of String(txt).matchAll(/([A-Za-z_][A-Za-z0-9_]*)=([A-Za-z0-9_.]+)/g)) {
      const raw = m[2]
      out[m[1]] = raw === 'true' ? true : raw === 'false' ? false : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw
    }
    return out
  }

  // §6.3 19 维
  const s63 = sec(/^### 6\.3 /)
  const s63t = s63.join('\n')
  const baseTraits = ticks(s63.find((l) => /^\| \*\*6 个基础/.test(l)))
  const extTraits = ticks(s63.find((l) => /^\| \*\*13 个扩展/.test(l)))
  const ruleMinPerDim = num(s63t, /≥(\d+) 条可执行规则/, '§6.3 每维规则数')
  const rulesUndecided = /\[未决\][^\n]*规则文本/.test(s63t)
  const sevenElements = (s63.find((l) => /^\s*name \//.test(l)) || '')
    .split('/')
    .map((s) => s.trim().split('（')[0])
    .filter(Boolean)

  // §6.4 情绪
  const s64 = sec(/^### 6\.4 /)
  const s64t = s64.join('\n')
  const appraisal = {}
  let agencyEnum = null
  for (const l of s64.filter((x) => /^\| `/.test(x))) {
    const cells = cellsOf(l)
    const dim = ticks(cells[0])[0]
    const toks = ticks(cells[1])
    // 取值域单元格只有两种字面量：`[0,1]` 与 `[−1,1]`（U+2212 减号）
    const m = String(toks[0]).match(/^\[\s*(−1|-1|0)\s*,\s*1\s*\]$/)
    if (m) appraisal[dim] = m[1] === '0' ? [0, 1] : [-1, 1]
    else {
      appraisal[dim] = 'enum'
      agencyEnum = toks
    }
  }
  const emoLine = s64.find((l) => l.includes('12 类情绪'))
  const emotions = emoLine
    .split('：')[1]
    .replace(/（[^）]*）/g, '')
    .replace(/[。．.]\s*$/, '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
  const intIdx = s64.findIndex((l) => l.includes('intensity = relevance'))
  const intBlock = s64.slice(intIdx, intIdx + 3).join(' ')
  const intensity = {
    certaintyBase: num(intBlock, /\(([\d.]+) \+ [\d.]+·certainty\)/, '§6.4 intensity certainty 基'),
    certaintySlope: num(intBlock, /\([\d.]+ \+ ([\d.]+)·certainty\)/, '§6.4 intensity certainty 斜率'),
    selfBase: num(intBlock, /\(([\d.]+) \+ [\d.]+·self_involvement\)/, '§6.4 intensity self 基'),
    selfSlope: num(intBlock, /\([\d.]+ \+ ([\d.]+)·self_involvement\)/, '§6.4 intensity self 斜率'),
  }
  const gainBlock = s64.find((l) => l.includes('trait_gain = '))
  const traitGain = {
    base: num(gainBlock, /trait_gain = ([\d.]+) \+ [\d.]+/, '§6.4 trait_gain 基'),
    slope: num(gainBlock, /trait_gain = [\d.]+ \+ ([\d.]+)/, '§6.4 trait_gain 斜率'),
  }
  const padLine = s64.find((l) => l.includes('clamp01('))
  const pad = {
    base: num(padLine, /clamp01\(([\d.]+) \+ [\d.]+·confidence/, '§6.4 PAD 基'),
    conf: num(padLine, /clamp01\([\d.]+ \+ ([\d.]+)·confidence/, '§6.4 PAD confidence 权重'),
    stress: num(padLine, /confidence [−-] ([\d.]+)·stress/, '§6.4 PAD stress 权重'),
  }
  const affectDims = s64.find((l) => /S = \[/.test(l)).match(/S = \[([^\]]+)\]/)[1].split(',').map((s) => s.trim())

  // §6.5 关系 / 阶段 / 习惯
  const s65 = sec(/^### 6\.5 /)
  const relation = {}
  for (const cells of tableAfter(s65, '| 维度 | 更新 | 衰减 | 说明 |')) {
    const dim = (cells[0].match(/([a-z_]+)/) || [])[1]
    if (!dim) continue
    // 成对解析：+0.02 正向 / −0.05 冲突 —— 正负必须分开，否则互换也能通过
    const pos = []
    const neg = []
    for (const m of cells[1].matchAll(/([+−-])\s*(\d+\.\d+)/g)) (m[1] === '+' ? pos : neg).push(Number(m[2]))
    const half = (cells[2].match(/半衰期\s*(\d+)\s*天/) || [])[1]
    relation[dim] = { pos, neg, nums: [...pos, ...neg].concat(half ? [Number(half)] : []), noDecay: cells[2].includes('不衰减') }
  }
  const stages = tableAfter(s65, '| 跃迁 | 阈值 | 必要证据 | 回退条件 |').map((cells) => {
    const need = {}
    for (const m of cells[1].matchAll(/([a-z_]+)\s*≥\s*([\d.]+)/g)) need[m[1]] = Number(m[2])
    const evNums = [...cells[2].matchAll(/≥\s*(\d+)/g)].map((m) => Number(m[1]))
    const kind = ticks(cells[2])[0] || null
    const fb = cells[3].includes('不自动回退')
      ? null
      : (() => {
          const m = cells[3].match(/([a-z_]+)\s*<\s*([\d.]+)/)
          return m ? { dim: m[1], below: Number(m[2]) } : null
        })()
    return { label: cells[0], need, evNums, kind, fb }
  })
  const s65t = s65.join('\n')
  const habit = {
    gain: num(s65t, /h \+ ([\d.]+)·\(1−h\)/, '§6.5 习惯命中增益'),
    periodDays: num(s65t, /连续 (\d+) 天未触发/, '§6.5 消退周期'),
    decay: num(s65t, /h − ([\d.]+)\)/, '§6.5 消退扣减'),
    auto: num(s65t, /h ≥ ([\d.]+) 时该 habit/, '§6.5 自动档阈值'),
    promoteFires: num(s65t, /≥(\d+) 次（\*\*\d+ 次独立事件/, '§6.5 升格次数'),
    promoteWindow: num(s65t, /统计窗口默认 (\d+) 天/, '§6.5 升格窗口'),
  }
  const habitKey = (s65t.match(/`?\((habit_id, period_start)\)`?/) || [])[1]
  const relKey = (s65t.match(/`?\((person_id, evidence_id, event_kind)\)`?/) || [])[1]

  // §6.4 状态更新方向表（12 情绪 × 6 维）：文档唯一方向表
  const dirRows = tableAfter(s64, '| 情绪 | valence | arousal | stress | curiosity | confidence | social_warmth |')
  const sym = (s) => s.trim().replace('−', '-')
  const emotionDirections = {}
  for (const cells of dirRows) {
    const name = cells[0].trim()
    if (!name) continue
    emotionDirections[name] = cells.slice(1, 7).map(sym)
  }

  // 同一数字的第二处来源：§5.6.2 正文表 / §6.4 四闸正文（§11 是第三处）
  const s562 = sec(/^#### 5\.6\.2 /)
  const absFloorRow = cellsOf(s562.find((l) => /^\| `absFloor` \|/.test(l)))
  const absFloorText = Number(ticks(absFloorRow[2])[0])
  const hysteresisText = num(s64t, /迟滞\s+新强度 > 当前 × ([\d.]+)/, '§6.4 ②迟滞正文')
  const breakThroughText = num(s64t, /破门\s+反效价 且 强度 ≥ ([\d.]+)/, '§6.4 ③破门正文')

  // §9.2 退避在 schema.sql 注释里的第二处写法
  const schemaText = readFileSync(SCHEMA_PATH, 'utf8')
  const boComment = schemaText.match(/指数退避\s*(\d+)s→(\d+)s→(\d+)s，上限\s*(\d+)min/)
  const schemaBackoff = boComment
    ? { backoffMs: [Number(boComment[1]) * 1000, Number(boComment[2]) * 1000, Number(boComment[3]) * 1000], capMs: Number(boComment[4]) * 60 * 1000 }
    : null

  // §6.6 漂移预算 / 三开关 / 弧线
  const s66 = sec(/^### 6\.6 /)
  const s66t = s66.join('\n')
  const drift = {}
  for (const l of s66.filter((x) => /^\| `/.test(x) || /^\| 习惯 `h`/.test(x))) {
    const cells = cellsOf(l)
    if (cells.length < 5) continue
    const single = cells[2].replace(/\*/g, '').trim()
    const monthly = cells[3].replace(/\*/g, '').trim()
    if (!/^\d+$/.test(single) || !/^\d+$/.test(monthly)) continue
    for (const dim of ticks(cells[0])) drift[dim === 'h' ? 'habit' : dim] = [Number(single), Number(monthly)]
  }
  const scaleMax = num(s66t, /维度分值一律 \*\*0–(\d+)\*\*/, '§6.6 分制')
  const growthBand = num(s66t, /±(\d+) 演化带/, '§6.6 演化带')
  const switches = {
    enabled: /6 基础 = true；13 扩展 = false/.test(s66t),
    evolution: /6 基础 = true；13 扩展 = 需显式开启/.test(s66t),
    injection: /已配齐 ≥3 条规则且 enabled/.test(s66t),
  }

  // §7.2 档案拆分
  const s72 = sec(/^### 7\.2 /)
  const [anchorLen, prefsLen] = [...s72.find((l) => l.includes('≤120 字')).matchAll(/≤(\d+) 字/g)].map((m) => Number(m[1]))

  // §7.3 预算
  const s73 = sec(/^### 7\.3 /)
  const sumLine = s73.find((l) => l.includes('内容预算 =')).match(/内容预算 = ([\d+]+) = (\d+)/)
  const budgetParts = sumLine[1].split('+').map(Number)
  const budgetTotalDoc = Number(sumLine[2])
  const pre = s73.find((l) => l.includes('稳定前缀（不参与裁剪）'))
  const tail = s73.find((l) => l.includes('可变尾部'))
  const toolLine = s73.find((l) => l.includes('工具 schema'))
  const splitLine = s73.find((l) => l.includes('身份锚 120 + 动态偏好 180'))
  const grandLine = s73.find((l) => l.includes('合计目标 ='))
  const budget = {
    constitution: num(pre, /宪法 ≤(\d+)/, '§7.3 宪法预算'),
    anchor: num(pre, /身份锚 ≤(\d+)/, '§7.3 身份锚预算'),
    stateCard: num(tail, /状态卡 ≤(\d+)/, '§7.3 状态卡预算'),
    memory: num(tail, /记忆包 ≤(\d+)/, '§7.3 记忆包预算'),
    task: num(tail, /任务 ≤(\d+)/, '§7.3 任务预算'),
    overview: num(tail, /概览 ≤(\d+)/, '§7.3 概览预算'),
    prefs: num(tail, /动态偏好 ≤(\d+)/, '§7.3 动态偏好预算'),
    toolSchema: num(toolLine, /≤(\d+)/, '§7.3 工具 schema 预算'),
    grandTotal: num(grandLine, /合计目标 = [\d+ ]+= (\d+)/, '§7.3 合计目标'),
  }
  const split = splitLine.match(/身份锚 (\d+) \+ 动态偏好 (\d+) = (\d+)/).slice(1).map(Number)

  // §7.4 快照字段
  const s74 = sec(/^### 7\.4 /)
  const snapshotFields = ticks(s74.find((l) => l.includes('**快照字段**')))
    .find((s) => s.includes('snapshot_id'))
    .split('/')
    .map((s) => s.trim())

  // §9.1 RequestMeta —— **必须显式给结束锚**：v3.2.7 在 §9.1 中间插入了 `### 9.1.1`
  // （`memory.maintain` 契约小节），而默认结束锚是"任意标题"，会把 §9.1 截断在 9.1.1 处，
  // 于是 RequestMeta 的 actor/access_source 两行被切走（实测：Cannot read properties of undefined）。
  // 结束锚定在 §9.2，语义仍是"§9.1 整节"（含 9.1.1 子节），不靠行号。
  const s91 = sec(/^### 9\.1 /, /^### 9\.2 /)
  const actors = [...s91.find((l) => /^\s*actor:/.test(l)).matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
  const accessSources = [...s91.find((l) => /^\s*access_source:/.test(l)).matchAll(/'([a-z_]+)'/g)].map((m) => m[1])

  // §9.2 事件总线
  const s92 = sec(/^### 9\.2 /)
  const events = ticks(s92.find((l) => l.includes('turn.ended')))
  const bo = s92.join(' ').match(/(\d+)s→(\d+)s→(\d+)s，上限 (\d+)min，(\d+) 次/)
  const outbox = {
    backoffMs: [Number(bo[1]) * 1000, Number(bo[2]) * 1000, Number(bo[3]) * 1000],
    capMs: Number(bo[4]) * 60 * 1000,
    attempts: Number(bo[5]),
  }

  // §9.3 错误码
  const s93 = sec(/^### 9\.3 /)
  const publicCodes = {}
  for (const l of s93.filter((x) => /^\| `[A-Z_]+` \|/.test(x))) {
    const cells = cellsOf(l)
    publicCodes[ticks(cells[0])[0]] = { http: Number(cells[1]), retryText: cells[2] }
  }
  const jsonStart = s93.findIndex((l) => l.trim() === '```json')
  const jsonEnd = s93.findIndex((l, i) => i > jsonStart && l.trim() === '```')
  const errorShapeKeys = [...s93.slice(jsonStart + 1, jsonEnd).join(' ').matchAll(/"([a-z_]+)":/g)].map((m) => m[1])
  const errorExample = JSON.parse(s93.slice(jsonStart + 1, jsonEnd).join(' '))

  // §10.1 隐私派生
  const s101 = sec(/^### 10\.1 /)
  const sensCells = cellsOf(s101.find((l) => l.includes('`sensitivity`')))
  const sensValues = sensCells[1].split('/').map((s) => s.trim())
  const sensDefault = sensCells[2].replace(/\*\*/g, '').trim()
  const cloudRow = cellsOf(s101.find((l) => l.includes('`cloud_policy`') && l.includes('→')))
  const cloudValues = cloudRow[1].split('/').map((s) => s.trim())
  const cloudMap = {}
  for (const m of cloudRow[2].matchAll(/([a-z]+)→([a-z]+)/g)) cloudMap[m[1]] = m[2]

  // §10.4 删除七步 / 回执四态 / §10.5 鉴权
  const s104 = sec(/^### 10\.4 /)
  const stepLine = s104.find((l) => l.includes('deletion_jobs') && l.includes('→'))
  const deletionSteps = stepLine
    .slice(stepLine.indexOf('：') + 1, stepLine.indexOf('。'))
    .split('→')
    .map((s) => s.replace(/\*\*/g, '').replace(/（[^）]*）/g, '').trim())
  const rIdx = s104.findIndex((l) => l.includes('回执状态'))
  const fenceA = s104.findIndex((l, i) => i > rIdx && l.trim() === '```')
  const fenceB = s104.findIndex((l, i) => i > fenceA && l.trim() === '```')
  const receiptStates = s104.slice(fenceA + 1, fenceB).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\s+/)[0])
  const s105 = sec(/^### 10\.5 /)
  const authProfiles = []
  for (const l of s105) {
    const m = l.match(/^\| `(development_local|single_user_secure|remote_or_multi_user)`/)
    if (m) authProfiles.push(m[1])
  }
  const guardRows = tableAfter(s105, '| 防护 | 要求 |')
  const tokenFile = s105.join('\n').match(/([a-z-]+\.txt)/)[1]

  // §11 参数
  const s11 = sec(/^## 11\. /, /^## 12\. /)
  const params = {}
  for (const l of s11) {
    if (!/^\| `/.test(l)) continue
    const cells = cellsOf(l)
    params[ticks(cells[0])[0]] = cells[1]
  }
  const s11t = s11.join('\n')

  return {
    baseTraits, extTraits, ruleMinPerDim, rulesUndecided, sevenElements,
    appraisal, agencyEnum, emotions, intensity, traitGain, pad, affectDims,
    relation, stages, habit, habitKey, relKey,
    emotionDirections, absFloorText, hysteresisText, breakThroughText, schemaBackoff,
    drift, scaleMax, growthBand, switches,
    anchorLen, prefsLen, budget, budgetParts, budgetTotalDoc, split,
    snapshotFields, actors, accessSources, events, outbox,
    publicCodes, errorShapeKeys, errorExample,
    sensValues, sensDefault, cloudValues, cloudMap,
    deletionSteps, receiptStates, authProfiles, guardRows, tokenFile,
    params, s11t, s66t, s11Doc: s11t, docText: text,
  }
}

let D
try {
  D = parseDoc()
} catch (e) {
  console.log(`✗ 文档解析失败（判据无法建立）：${e.message}`)
  console.log('\n结果：0 通过 / 1 失败')
  process.exit(1)
}

// ══════════════════ 文档自检（判据本身是否还成立；失败=我的判据错，不是实现错） ══════════════════
t('文档自检 §6.3 6+13=19', () => {
  eqNum(D.baseTraits.length, 6, '§6.3 基础维个数')
  eqNum(D.extTraits.length, 13, '§6.3 扩展维个数')
  eqNum(new Set([...D.baseTraits, ...D.extTraits]).size, 19, '§6.3 19 维去重后个数')
})
t('文档自检 §6.4 9 维 appraisal / 12 类情绪 / 七要素 / 方向表 12×6', () => {
  eqNum(Object.keys(D.appraisal).length, 9, '§6.4 appraisal 维数')
  eqNum(D.emotions.length, 12, '§6.4 情绪类数')
  eq(D.sevenElements, ['name', 'when', 'input', 'logic', 'output', 'conflict', 'test'], '§6.3 七要素')
  eqNum(D.ruleMinPerDim, 3, '§6.3 每维最少规则数')
  eqNum(Object.keys(D.emotionDirections).length, 12, '§6.4 方向表行数')
  for (const [em, arr] of Object.entries(D.emotionDirections)) {
    eqNum(arr.length, 6, `§6.4 方向表 ${em} 列数`)
    eq(arr.filter((s) => !['+', '-', '0'].includes(s)), [], `§6.4 方向表 ${em} 出现非法符号`)
  }
})
t('文档自检 §6.5/§6.6/§10 表格计数与幂等键', () => {
  eqNum(Object.keys(D.relation).length, 4, '§6.5 关系维数')
  eqNum(D.stages.length, 4, '§6.5 阶段跃迁数')
  eqNum(Object.keys(D.drift).length, 19 + 2, '§6.6 预算行维度数')
  eqNum(D.deletionSteps.length, 7, '§10.4 删除步数')
  eqNum(D.receiptStates.length, 4, '§10.4 回执状态数')
  eq(D.habitKey, 'habit_id, period_start', '§6.5 习惯幂等键')
  eq(D.relKey, 'person_id, evidence_id, event_kind', '§6.5 关系幂等键')
})
t('文档自检 §9.3 13 码 / §11 16 键 / §10.5 五条防护 / §9.2 11 事件', () => {
  eqNum(Object.keys(D.publicCodes).length, 13, '§9.3 公共码数')
  eqNum(Object.keys(D.params).length, 16, '§11 参数键数')
  eqNum(D.guardRows.length, 5, '§10.5 浏览器防护条数')
  eqNum(D.events.length, 11, '§9.2 事件数')
})
t('文档自检 §6.6 口径（0–100 / ±5 / 三开关默认）与 §11 关键判据原文', () => {
  eqNum(D.scaleMax, 100, '§6.6 分制')
  eqNum(D.growthBand, 5, '§6.6 演化带')
  ok(D.switches.enabled && D.switches.evolution && D.switches.injection, '§6.6 三开关默认值表格缺失或改写')
  ok(D.s11t.includes('sal ≥ 0.45'), '§11 gate 判定口径（含等号）已改')
  ok(D.s11t.includes('archiveBelow') && D.s11t.includes('已废弃'), '§11 memory.decay 废弃说明已改')
  ok(D.s11t.includes('dormantBelow') && D.s11t.includes('已废弃'), '§11 memory.lifecycle 废弃说明已改')
  ok(D.s11t.includes('自进入 dormant 起算'), '§11 archiveAfterDays 起算点说明已改')
})

const ALL_TRAITS = [...D.baseTraits, ...D.extTraits]

// ══════════════════════════ §6.3 特质 19 维 ══════════════════════════
t('§6.3 6 个基础维名字（双向）', () => {
  setEq(V.BASE_TRAITS, D.baseTraits, '§6.3 基础维名')
})
t('§6.3 13 个扩展维名字（双向）', () => {
  setEq(V.EXTENDED_TRAITS, D.extTraits, '§6.3 扩展维名')
})
t('§6.3 19 维 = 6 + 13，无重复、无遗漏', () => {
  setEq([...V.BASE_TRAITS, ...V.EXTENDED_TRAITS], ALL_TRAITS, '§6.3 19 维并集')
  eqNum([...V.BASE_TRAITS, ...V.EXTENDED_TRAITS].length, 19, '§6.3 合并后条数')
})
t('§6.3 traits 种子表恰好 19 行、维名与分组同文档（双向）', () => {
  const db = freshDb()
  const rows = db.prepare('SELECT dim, kind FROM traits').all()
  eqNum(rows.length, 19, '§6.3 traits 行数')
  setEq(rows.map((r) => r.dim), ALL_TRAITS, '§6.3 traits 维名')
  setEq(rows.filter((r) => r.kind === 'basic').map((r) => r.dim), D.baseTraits, '§6.3 traits basic 分组')
  setEq(rows.filter((r) => r.kind === 'extended').map((r) => r.dim), D.extTraits, '§6.3 traits extended 分组')
})
t('§6.3+§11 基础维种子分值 = §11 默认值 ×100（两章交叉）', () => {
  const db = freshDb()
  const rows = db.prepare('SELECT dim, value FROM traits').all()
  for (const [dim, v] of Object.entries(V.TRAIT_DEFAULTS)) {
    const row = rows.find((r) => r.dim === dim)
    ok(row, `§6.3 traits 缺 ${dim} 种子`)
    eqNum(row.value, Math.round(v * 100), `§6.3/§11 ${dim} 种子分值（0–100 制）`)
  }
})
t('§6.3 规则正文仍是 [未决] 时，实现不得谎称已实现规则', () => {
  ok(D.rulesUndecided, '判据失效：§6.3 未再标注规则正文 [未决]，本批要求需重新裁量')
  const db = freshDb()
  for (const r of db.prepare('SELECT dim, rules_count, injection_enabled FROM traits').all()) {
    eqNum(r.rules_count, 0, `§6.3 ${r.dim}.rules_count（规则正文未决，不得声称已配齐）`)
    eqNum(r.injection_enabled, 0, `§6.6 ${r.dim}.injection_enabled（无 ≥3 条规则不得注入）`)
  }
  ok(!Object.keys({ ...V, ...C }).some((k) => /^(trait_?)?rules?$/i.test(k) || /(trait|dim).*rule/i.test(k) || /rule.*(trait|dim)/i.test(k)), '§6.3 代码出现特质规则目录/常量（文档仍 [未决]，不得自称已实现）')
  notes.push('§6.3 七要素规则模板在 batch1 无可执行物，实现正确保持 rules_count=0；规则正文仍属 §15-5 [未决]。')
})
t('§6.3/§6.6 注入闸：无 ≥3 条规则不得开启注入（行为）', () => {
  const db = freshDb()
  const ins = (dim, inj, rules) =>
    `INSERT INTO traits (dim,value,kind,enabled,injection_enabled,evolution_enabled,rules_count,updated_at) VALUES ('${dim}',50,'basic',1,${inj},1,${rules},'t')`
  ok(rejects(db, ins('zz_bad', 1, 0)), '§6.3 无规则却允许 injection_enabled=1')
  ok(rejects(db, ins('zz_bad2', 1, 2)), '§6.3 只有 2 条规则却允许注入（要求 ≥3）')
  db.exec(ins('zz_ok', 1, 3))
  eqNum(db.prepare("SELECT injection_enabled FROM traits WHERE dim='zz_ok'").get().injection_enabled, 1, '§6.3 配齐 3 条规则后应允许注入')
  ok(rejects(db, "INSERT INTO traits (dim,value,kind,enabled,injection_enabled,evolution_enabled,rules_count,updated_at) VALUES ('zz_off',50,'basic',0,1,1,5,'t')"), '§6.3 未 enabled 却允许注入')
})
t('§6.6 维度分值 0–100（越界拒绝）', () => {
  const db = freshDb()
  ok(rejects(db, "UPDATE traits SET value=101 WHERE dim='warmth'"), '§6.6 维度分值允许 >100')
  ok(rejects(db, "UPDATE traits SET value=-1 WHERE dim='warmth'"), '§6.6 维度分值允许 <0')
})

// ══════════════════════════ §6.4 情绪 ══════════════════════════
t('§6.4 九维 appraisal 名字（双向）', () => {
  setEq(V.APPRAISAL_DIMS, Object.keys(D.appraisal), '§6.4 appraisal 维名')
})
t('§6.4 appraisal 取值域逐维（[0,1] / [−1,1]）', () => {
  for (const [dim, range] of Object.entries(D.appraisal)) {
    if (range === 'enum') continue
    eq(V.APPRAISAL_RANGES[dim], range, `§6.4 ${dim} 取值域`)
  }
  setEq(Object.keys(V.APPRAISAL_RANGES), Object.keys(D.appraisal).filter((d) => D.appraisal[d] !== 'enum'), '§6.4 数值型 appraisal 维集合')
})
t('§6.4 agency 是枚举（双向）', () => {
  setEq(V.APPRAISAL_AGENCY, D.agencyEnum, '§6.4 agency 枚举')
})
t('§6.4 12 类情绪名字（双向）', () => {
  setEq(V.EMOTIONS, D.emotions, '§6.4 情绪名')
})
t('§6.4 intensity 系数 + trait_gain 系数', () => {
  eqObj(V.INTENSITY_COEF, D.intensity, '§6.4 intensity 系数')
  eqObj(V.TRAIT_GAIN, D.traitGain, '§6.4 trait_gain = 0.7 + 0.6·affect_display')
})
t('§6.4 PAD 派生式 D = clamp01(.5 + .5·confidence − .5·stress)', () => {
  eqObj(
    V.PAD_DERIVE,
    { dominanceBase: D.pad.base, confidenceWeight: D.pad.conf, stressWeight: D.pad.stress },
    '§6.4 PAD 派生系数',
  )
})
t('§6.4 状态六维（PAD 为派生视图）', () => {
  setEq(V.AFFECT_DIMS, D.affectDims, '§6.4 六维状态名')
})
t('§6.4/§11 情绪参数 β / ΔS_max / 迟滞 / 破门', () => {
  const txt = D.params['emotion']
  eqNum(V.EMOTION.beta, Number(txt.match(/β=([\d.]+)/)[1]), '§11 emotion β')
  eqNum(V.EMOTION.deltaSMax, Number(txt.match(/ΔS_max=([\d.]+)/)[1]), '§11 emotion ΔS_max')
  eqNum(V.EMOTION.hysteresisFactor, Number(txt.match(/迟滞 ×([\d.]+)/)[1]), '§11 emotion 迟滞')
  eqNum(V.EMOTION.breakThrough, Number(txt.match(/破门 ([\d.]+)/)[1]), '§11 emotion 破门')
})
t('§6.4+§11 validateAppraisal 接受合法满值（含边界）', () => {
  const r = DECAY.validateAppraisal({
    relevance: 1, congruence: -1, agency: 'self', certainty: 0, coping: 1,
    norm: 1, novelty: 1, expectedness: 0, self_involvement: 0.5,
  })
  eq(r.ok, true, `§6.4 合法 appraisal 应通过（errors=${JSON.stringify(r.errors)}）`)
  eq(DECAY.validateAppraisal({ ...{ relevance: 0.5, congruence: 0.5, agency: 'other', certainty: 0.5, coping: 0.5, norm: 0.5, novelty: 0.5, expectedness: 0.5, self_involvement: 0.5 }, congruence: 1 }).ok, true, '§6.4 congruence=+1 边界应通过')
  eq(DECAY.validateAppraisal({ ...{ relevance: 0.5, congruence: 0.5, agency: 'other', certainty: 0.5, coping: 0.5, norm: 0.5, novelty: 0.5, expectedness: 0.5, self_involvement: 0.5 }, norm: -1 }).ok, true, '§6.4 norm=−1 边界应通过')
})
t('§6.4 validateAppraisal 缺维/越界/枚举/多余一律拒收，不补 0.5', () => {
  const good = {
    relevance: 0.5, congruence: 0.2, agency: 'other', certainty: 0.5, coping: 0.5,
    norm: -0.2, novelty: 0.5, expectedness: 0.5, self_involvement: 0.5,
  }
  eq(DECAY.validateAppraisal({}).ok, false, '§6.4 空 appraisal 必须拒收（不得默认补 0.5）')
  eq(DECAY.validateAppraisal({ ...good, congruence: 1.2 }).ok, false, '§6.4 congruence=1.2 越界必须拒收')
  eq(DECAY.validateAppraisal({ ...good, relevance: -0.1 }).ok, false, '§6.4 relevance=-0.1 越界必须拒收')
  eq(DECAY.validateAppraisal({ ...good, norm: -1.2 }).ok, false, '§6.4 norm=-1.2 越界必须拒收')
  eq(DECAY.validateAppraisal({ ...good, agency: 'robot' }).ok, false, '§6.4 agency 非枚举必须拒收')
  eq(DECAY.validateAppraisal({ ...good, extra_dim: 0.5 }).ok, false, '§6.4 未登记维度必须拒收')
  const missing = { ...good }
  delete missing.novelty
  eq(DECAY.validateAppraisal(missing).ok, false, '§6.4 缺 novelty 必须拒收')
})

// ══════ §5.6.2 / §6.4 正文 ↔ §11 参数表 ↔ 实现：同一数字的三处锚 ══════
// 只改正文（§5.6.2 / §6.4 四闸）不改 §11，或只改 §11 不改正文，都必须红。
t('§5.6.2↔§11↔实现 absFloor 三处一致', () => {
  const fromParam = Number(D.params['memory.retrieval'].match(/absFloor=([0-9.]+)/)[1])
  eqNum(D.absFloorText, fromParam, '§5.6.2 正文 absFloor ↔ §11 参数表')
  eqNum(V.ADMIT.absFloor, fromParam, '§11 absFloor ↔ 实现常量')
  eqNum(P.getParam('memory.retrieval').absFloor, fromParam, '§11 absFloor ↔ 运行期参数')
})
t('§6.4↔§11↔实现 迟滞 ×1.3 三处一致', () => {
  const fromParam = Number(D.params['emotion'].match(/迟滞 ×([\d.]+)/)[1])
  eqNum(D.hysteresisText, fromParam, '§6.4 ②迟滞正文 ↔ §11 参数表')
  eqNum(V.EMOTION.hysteresisFactor, fromParam, '§11 迟滞 ↔ 实现常量')
  eqNum(P.getParam('emotion').hysteresisFactor, fromParam, '§11 迟滞 ↔ 运行期参数')
})
t('§6.4↔§11↔实现 破门 0.35 三处一致', () => {
  const fromParam = Number(D.params['emotion'].match(/破门 ([\d.]+)/)[1])
  eqNum(D.breakThroughText, fromParam, '§6.4 ③破门正文 ↔ §11 参数表')
  eqNum(V.EMOTION.breakThrough, fromParam, '§11 破门 ↔ 实现常量')
  eqNum(P.getParam('emotion').breakThrough, fromParam, '§11 破门 ↔ 运行期参数')
})
t('§6.4 12×6 情绪方向表：实现它，或显式登记"待批 4"（不得静默通过）', () => {
  const exported = Object.entries({ ...V, ...C }).filter(
    ([k, val]) => /EMOTION_(DIR|DIRECTION|IMPACT)|AFFECT_DIR|EMOTION_EFFECT/i.test(k) && val && typeof val === 'object',
  )
  const sym = (x) =>
    typeof x === 'number' ? (x > 0 ? '+' : x < 0 ? '-' : '0') : String(x).trim().replace('−', '-')
  if (exported.length) {
    const [name, table] = exported[0]
    for (const em of D.emotions) {
      const row = table[em]
      ok(row, `§6.4 ${name} 缺情绪 ${em}`)
      const arr = Array.isArray(row) ? row : V.AFFECT_DIMS.map((d) => row[d])
      eq(arr.map(sym), D.emotionDirections[em], `§6.4 ${name}.${em} 方向（valence/arousal/stress/curiosity/confidence/social_warmth）`)
    }
    notes.push(`§6.4 方向表已由 ${name} 提供并与文档逐格一致。`)
    return
  }
  // 未实现：必须按 id 在 pending.js 里登记（不用关键词匹配：hasPending('§6.4') 会被同节其它条目蒙混）
  const hit = PEND.pendingById('P4-EMOTION-DIRECTIONS')
  ok(
    hit,
    `§6.4 情绪方向表（12×6）既未实现，也未在 pending.js 登记 id=P4-EMOTION-DIRECTIONS——只能靠文档自检，等于静默通过。\n` +
      `    修法（二选一）：① values.js 提供 EMOTION_DIRECTIONS 并经 constants 导出；② 在 pending.js 登记该 id（batch=4, docRef='§6.4', docAnchor=方向表其中一行）。\n` +
      `    文档表（valence/arousal/stress/curiosity/confidence/social_warmth）：${JSON.stringify(D.emotionDirections)}`,
  )
  eqNum(hit.batch, 4, '§6.4 方向表登记的批次（应属批 4）')
  eq(hit.docRef, '§6.4', '§6.4 方向表登记的章节引用')
  eq(PEND.anchorMissingIds(D.docText).includes('P4-EMOTION-DIRECTIONS'), false, '§6.4 方向表登记的 docAnchor 在当前文档里已失效')
  notes.push('§6.4 方向表尚未实现，已在 pending.js 以 P4-EMOTION-DIRECTIONS 登记（批 4），docAnchor 锚住 anger 行——改表即失效。')
})

// ══════════════════════════ §6.5 关系 / 习惯 ══════════════════════════
t('§6.5 关系四维（不多不少，双向）', () => {
  setEq(V.RELATION_DIMS, Object.keys(D.relation), '§6.5 关系维名')
})
t('§6.5 关系四维更新/衰减数值逐维（更新量 + 半衰期）', () => {
  const numeric = (obj) => {
    const out = []
    const walk = (o) => {
      for (const v of Object.values(o)) {
        if (typeof v === 'number') out.push(v)
        else if (v && typeof v === 'object') walk(v)
      }
    }
    walk(obj)
    return out.sort((a, b) => a - b)
  }
  const keyOf = { mood_debt: 'moodDebt' }
  for (const [dim, spec] of Object.entries(D.relation)) {
    const impl = V.RELATION[keyOf[dim] || dim]
    ok(impl, `§6.5 RELATION 缺 ${dim}`)
    eq(numeric(impl), spec.nums.slice().sort((a, b) => a - b), `§6.5 ${dim} 数值（更新量 + 半衰期）`)
    eqNum(impl.decay, !spec.noDecay, `§6.5 ${dim} 是否衰减`)
  }
})
t('§6.5 关系增减成对（正向/负向不得互换，如 +0.02 / −0.05）', () => {
  const findNum = (obj, re) => Object.entries(obj).find(([k, v]) => typeof v === 'number' && re.test(k))
  const keyOf = { mood_debt: 'moodDebt' }
  for (const [dim, spec] of Object.entries(D.relation)) {
    const impl = V.RELATION[keyOf[dim] || dim]
    if (spec.pos.length) {
      const up = findNum(impl, /gain|up|plus|positive|increase|reward/i)
      ok(up, `§6.5 ${dim} 找不到正向增量键（现有 ${JSON.stringify(impl)}）`)
      eqNum(up[1], spec.pos[0], `§6.5 ${dim} 正向增量`)
    }
    if (spec.neg.length) {
      const down = findNum(impl, /loss|down|minus|negative|conflict|deceive|penalt/i)
      ok(down, `§6.5 ${dim} 找不到负向量键（现有 ${JSON.stringify(impl)}）`)
      eqNum(down[1], spec.neg[0], `§6.5 ${dim} 负向量`)
    }
  }
})
t('§6.5 stages 阈值成对（familiarity/trust、closeness/trust 不得互换）', () => {
  D.stages.forEach((s, i) => {
    const impl = V.STAGES[i].need
    for (const [dim, v] of Object.entries(s.need)) eqNum(impl[dim], v, `§6.5 第 ${i + 1} 跃迁 ${dim}`)
    eqNum(Object.keys(impl).length, Object.keys(s.need).length, `§6.5 第 ${i + 1} 跃迁条件个数`)
  })
})
t('§6.5 阶段跃迁阈值（4 行逐行）', () => {
  eqNum(V.STAGES.length, 4, '§6.5 阶段跃迁条数')
  D.stages.forEach((s, i) => {
    eqObj(V.STAGES[i].need, s.need, `§6.5 第 ${i + 1} 跃迁阈值（${s.label}）`)
  })
})
t('§6.5 阶段跃迁证据要求（条数/跨天/事件类型）', () => {
  const numsOf = (o) => {
    const out = []
    const walk = (x) => {
      for (const v of Object.values(x || {})) {
        if (typeof v === 'number') out.push(v)
        else if (v && typeof v === 'object') walk(v)
      }
    }
    walk(o)
    return out.sort((a, b) => a - b)
  }
  D.stages.forEach((s, i) => {
    const ev = V.STAGES[i].evidence || {}
    eq(numsOf(ev), s.evNums.slice().sort((a, b) => a - b), `§6.5 第 ${i + 1} 跃迁证据数量（${s.label}）`)
    if (s.kind) ok(Object.keys(ev).some((k) => k.toLowerCase().includes(s.kind)), `§6.5 第 ${i + 1} 跃迁证据未体现类型 ${s.kind}：${JSON.stringify(ev)}`)
  })
})
t('§6.5 阶段回退条件（4 行逐行）', () => {
  D.stages.forEach((s, i) => {
    const fb = V.STAGES[i].fallback
    if (!s.fb) {
      eq(fb, null, `§6.5 第 ${i + 1} 跃迁（${s.label}）不得自动回退`)
      return
    }
    ok(fb && typeof fb === 'object', `§6.5 第 ${i + 1} 跃迁缺回退条件`)
    eqNum(fb[s.fb.dim], s.fb.below, `§6.5 第 ${i + 1} 跃迁回退阈值 ${s.fb.dim}`)
  })
})
t('§6.5 persons 含关系四维且区间 [0,1]（行为）', () => {
  const db = freshDb()
  const names = colNames(db, 'persons')
  for (const dim of Object.keys(D.relation)) ok(names.includes(dim), `§6.5 persons 缺列 ${dim}`)
  db.exec("INSERT INTO persons (id,updated_at) VALUES ('p1','t')")
  for (const dim of ['closeness', 'trust', 'mood_debt']) {
    ok(rejects(db, `UPDATE persons SET ${dim}=1.5 WHERE id='p1'`), `§6.5 ${dim} 允许 >1`)
    ok(rejects(db, `UPDATE persons SET ${dim}=-0.1 WHERE id='p1'`), `§6.5 ${dim} 允许 <0`)
    db.exec(`UPDATE persons SET ${dim}=1 WHERE id='p1'`)
  }
})
t('§6.5 persons.stage 允许集合与文档五档相等（解析 + 行为）', () => {
  const db = freshDb()
  const m = tableSql(db, 'persons').match(/stage TEXT\s*CHECK \(stage IN \(([\s\S]*?)\)\)/)
  ok(m, '§6.5 persons.stage 缺 CHECK 枚举')
  setEq([...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]), ['stranger', 'acquaintance', 'familiar', 'close', 'dependent'], '§6.5 stage 枚举集合')
  db.exec("INSERT INTO persons (id,stage,updated_at) VALUES ('p3','close','t')")
  ok(rejects(db, "UPDATE persons SET stage='lover' WHERE id='p3'"), '§6.5 stage 非法值被接受')
})
t('§6.5 persons.stage 五档枚举与 STAGES 链一致', () => {
  const db = freshDb()
  db.exec("INSERT INTO persons (id,stage,updated_at) VALUES ('p2','dependent','t')")
  ok(rejects(db, "UPDATE persons SET stage='lover' WHERE id='p2'"), '§6.5 stage 允许未登记取值')
  const chain = [V.STAGES[0].from, ...V.STAGES.map((s) => s.to)]
  eqNum(new Set(chain).size, 5, '§6.5 阶段链应覆盖 5 档')
  setEq(chain, ['stranger', 'acquaintance', 'familiar', 'close', 'dependent'], '§6.5 阶段名')
})
t('§6.5 习惯周期/增量/自动档/升格参数（文档解析值）', () => {
  eqNum(V.HABIT.gain, D.habit.gain, '§6.5 命中增量')
  eqNum(V.HABIT.decayPerPeriod, D.habit.decay, '§6.5 每周期扣减')
  eqNum(V.HABIT.periodDays, D.habit.periodDays, '§6.5 消退周期天数')
  eqNum(V.HABIT.autoThreshold, D.habit.auto, '§6.5 自动档阈值')
  eqNum(V.HABIT.promoteFires, D.habit.promoteFires, '§6.5 升格次数')
  eqNum(V.HABIT.promoteWindowDays, D.habit.promoteWindow, '§6.5 升格统计窗口')
})
t('§6.5 习惯幂等键 = (habit_id, period_start)，同周期重复扣减被拒', () => {
  const db = freshDb()
  const uniq = uniqueIndexColumns(db, 'habit_events')
  ok(uniq.some((c) => JSON.stringify([...c].sort()) === JSON.stringify(['habit_id', 'period_start'])), `§6.5 habit_events 缺 (habit_id, period_start) 唯一键：${JSON.stringify(uniq)}`)
  ok(!uniq.some((c) => c.includes('kind')), '§6.5 habit_events 唯一键不得含 kind')
  for (const c of ['habit_id', 'period_start']) {
    eqNum(cols(db, 'habit_events').find((x) => x.name === c).notnull, 1, `§6.5 habit_events.${c} 必须 NOT NULL（NULL 会绕过唯一键）`)
  }
  db.exec("INSERT INTO habit_events (id,habit_id,kind,at,period_start) VALUES ('h1','hb','decay','t','2026-01-01')")
  ok(rejects(db, "INSERT INTO habit_events (id,habit_id,kind,at,period_start) VALUES ('h2','hb','decay','t','2026-01-01')"), '§6.5 同一周期重复扣减未被拒')
  ok(rejects(db, "INSERT INTO habit_events (id,habit_id,kind,at,period_start) VALUES ('h3','hb','promote','t','2026-01-01')"), '§6.5 同周期不同 kind 仍应被拒（键不含 kind）')
  db.exec("INSERT INTO habit_events (id,habit_id,kind,at,period_start) VALUES ('h4','hb','decay','t','2026-01-08')")
})
t('§6.5 关系事件幂等键 = (person_id, evidence_id, event_kind)', () => {
  const db = freshDb()
  const uniq = uniqueIndexColumns(db, 'relationship_events')
  ok(uniq.some((c) => JSON.stringify([...c].sort()) === JSON.stringify(['event_kind', 'evidence_id', 'person_id'])), `§6.5 relationship_events 缺 (person_id, evidence_id, event_kind) 唯一键：${JSON.stringify(uniq)}`)
  for (const c of ['person_id', 'evidence_id', 'event_kind']) {
    eqNum(cols(db, 'relationship_events').find((x) => x.name === c).notnull, 1, `§6.5 relationship_events.${c} 必须 NOT NULL`)
  }
  db.exec("INSERT INTO relationship_events (id,person_id,evidence_id,event_kind,at) VALUES ('r1','p','e','deceive','t')")
  ok(rejects(db, "INSERT INTO relationship_events (id,person_id,evidence_id,event_kind,at) VALUES ('r2','p','e','deceive','t')"), '§6.5 同一次欺骗重复扣减未被拒')
})
t('§6.5 habits.h ∈ [0,1]（行为）', () => {
  const db = freshDb()
  db.exec("INSERT INTO habits (id,cue,routine,h,created_at) VALUES ('hb2','c','r',0.5,'t')")
  ok(rejects(db, "UPDATE habits SET h=1.5 WHERE id='hb2'"), '§6.5 habit h 允许 >1')
  db.exec("UPDATE habits SET h=1 WHERE id='hb2'")
  eqNum(db.prepare("SELECT h FROM habits WHERE id='hb2'").get().h, 1, '§6.5 habit h 允许 =1')
})

// ══════════════════════════ §6.6 漂移预算 / 三开关 / 弧线 ══════════════════════════
t('§6.6 漂移预算逐维数值（21 行：19 维 + closeness + habit）', () => {
  for (const [dim, [single, monthly]] of Object.entries(D.drift)) {
    const bucket = C.DRIFT_BUCKETS[dim]
    ok(bucket, `§6.6 DRIFT_BUCKETS 缺 ${dim}`)
    eq(C.DRIFT_BUDGET[bucket], [single, monthly], `§6.6 ${dim} 的 [单次, 30 天] 预算`)
  }
})
t('§6.6 维度→桶映射无多余、无遗漏（双向）', () => {
  setEq(Object.keys(C.DRIFT_BUCKETS), Object.keys(D.drift), '§6.6 预算维度集合')
  ok(C.DRIFT_BUCKETS.closeness && C.DRIFT_BUCKETS.habit, '§6.6 closeness / habit 必须各有预算桶（非 19 维特质）')
  ok(!Object.keys(C.GROWTH_ARC).includes('closeness'), '§6.6 closeness 不是第 20 个特质，不得进入特质弧线表')
})
t('§6.6 boundary_sense 用"覆盖"预算 1/4（不叠加）', () => {
  eq(C.DRIFT_BUDGET[C.DRIFT_BUCKETS.boundary_sense], D.drift.boundary_sense, '§6.6 boundary_sense 预算')
})
t('§6.6 三开关默认值：enabled / evolution（6 基础开、13 扩展关）', () => {
  const db = freshDb()
  for (const r of db.prepare('SELECT dim, enabled, evolution_enabled, injection_enabled FROM traits').all()) {
    const isBasic = D.baseTraits.includes(r.dim)
    eqNum(r.enabled, isBasic ? 1 : 0, `§6.6 ${r.dim} enabled 默认值`)
    eqNum(r.evolution_enabled, isBasic ? 1 : 0, `§6.6 ${r.dim} evolution_enabled 默认值`)
    eqNum(r.injection_enabled, 0, `§6.6 ${r.dim} injection_enabled 默认值（须配齐 ≥3 条规则才可为 true）`)
  }
})
t('§6.6 成长弧线：19 维每维有方向 + ±5 演化带', () => {
  setEq(Object.keys(C.GROWTH_ARC), ALL_TRAITS, '§6.6 弧线覆盖的维集合')
  for (const [dim, arc] of Object.entries(C.GROWTH_ARC)) {
    ok(C.ARC_DIRECTIONS.includes(arc.direction), `§6.6 ${dim} 方向 ${arc.direction} 不在 ${JSON.stringify(C.ARC_DIRECTIONS)}`)
    eqNum(arc.band, D.growthBand, `§6.6 ${dim} 演化带`)
  }
})

// ══════════════════════════ §7 预算 / 快照 ══════════════════════════
t('§7.3 七项内容预算逐项（600/120/250/400/300/200/180）', () => {
  for (const k of ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']) {
    eqNum(C.BUDGET[k], D.budget[k], `§7.3 ${k} 预算`)
  }
})
t('§7.3 内容预算合计 = 2050（文档加法自洽 + 代码自洽）', () => {
  eqNum(D.budgetParts.reduce((a, b) => a + b, 0), D.budgetTotalDoc, '§7.3 文档自身加法')
  eqNum(C.BUDGET_TOTAL, D.budgetTotalDoc, '§7.3 内容预算合计')
  eqNum(
    C.BUDGET.constitution + C.BUDGET.anchor + C.BUDGET.stateCard + C.BUDGET.memory + C.BUDGET.task + C.BUDGET.overview + C.BUDGET.prefs,
    C.BUDGET_TOTAL,
    '§7.3 代码七项之和须等于其声明合计',
  )
})
t('§7.3 工具 schema 600，合计 2650', () => {
  eqNum(C.BUDGET.toolSchema, D.budget.toolSchema, '§7.3 工具 schema 预算')
  eqNum(C.BUDGET_GRAND_TOTAL, D.budget.grandTotal, '§7.3 合计目标')
  eqNum(C.BUDGET_GRAND_TOTAL, C.BUDGET_TOTAL + C.BUDGET.toolSchema, '§7.3 合计 = 内容 + 工具 schema')
})
t('§7.2 身份锚 120 + 动态偏好 180 = 300（拆分而非缩水）', () => {
  eqNum(C.BUDGET.anchor, D.anchorLen, '§7.2 身份锚上限')
  eqNum(C.BUDGET.prefs, D.prefsLen, '§7.2 动态偏好上限')
  eq([C.BUDGET.anchor, C.BUDGET.prefs, C.BUDGET.anchor + C.BUDGET.prefs], D.split, '§7.2 120+180=300')
})
t('§7.3 参数与常量视图同值（跨文件漂移检查）', () => {
  const b = P.getParam('dlcm.budget')
  for (const k of ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']) {
    eqNum(b[k], C.BUDGET[k], `§7.3 params.dlcm.budget.${k}`)
  }
  eqNum(b.total, C.BUDGET_TOTAL, '§7.3 params.dlcm.budget.total')
})
t('§7.4 快照字段逐个存在（11 个）', () => {
  const db = freshDb()
  const names = colNames(db, 'context_snapshots')
  eq(D.snapshotFields.filter((f) => !names.includes(f)), [], '§7.4 快照缺字段')
})
t('§7.4 快照表文档外多出的列必须在 schema-extra-columns.md 登记', () => {
  const names = colNames(freshDb(), 'context_snapshots')
  const extra = names.filter((n) => !D.snapshotFields.includes(n))
  if (!extra.length) return
  const regPath = path.join(CORE, 'schema-extra-columns.md')
  ok(readdirSync(CORE).includes('schema-extra-columns.md'), `§7.4 快照表有文档外列 [${extra.join(', ')}]，但没有 schema-extra-columns.md 登记`)
  const reg = readFileSync(regPath, 'utf8')
  const unregistered = extra.filter((c) => !reg.includes('`' + c + '`'))
  eq(unregistered, [], '§7.4 快照表文档外列未在 schema-extra-columns.md 登记')
})
t('§7.4 明细进 context_snapshot_items（snapshot_id + layer）', () => {
  const db = freshDb()
  eq(colNames(db, 'context_snapshot_items').filter((n) => ['snapshot_id', 'layer', 'ref_id'].includes(n)), ['snapshot_id', 'layer', 'ref_id'], '§7.4 明细表关键列')
})

// ══════════════════════════ §9 事件 / 错误码 ══════════════════════════
t('§9.2 十一种事件名（双向）', () => {
  setEq(V.EVENT_TYPES, D.events, '§9.2 事件名')
})
t('§9.2 outbox.type CHECK 与文档 11 种一致（逐条可写入、未知被拒）', () => {
  const db = freshDb()
  D.events.forEach((ev, i) => db.exec(`INSERT INTO outbox (id,type,created_at) VALUES ('o${i}','${ev}','2026-01-01')`))
  ok(rejects(db, "INSERT INTO outbox (id,type,created_at) VALUES ('ox','persona.forgotten','2026-01-01')"), '§9.2 outbox 接受未登记事件类型')
})
t('§9.2 outbox.type 允许集合与文档 11 种双向相等（解析 CHECK）', () => {
  const m = tableSql(freshDb(), 'outbox').match(/type TEXT NOT NULL\s*CHECK \(type IN \(([\s\S]*?)\)\)/)
  ok(m, '§9.2 outbox.type 缺 CHECK 枚举')
  setEq([...m[1].matchAll(/'([a-z.]+)'/g)].map((x) => x[1]), D.events, '§9.2 outbox 允许集合')
})
t('§9.2 退避序列在 schema.sql 注释与实现两处一致（同一事实两处写法）', () => {
  ok(D.schemaBackoff, '§9.2 schema.sql 的 next_attempt_at 注释未记录退避序列，无法交叉核对')
  eq(D.schemaBackoff.backoffMs, D.outbox.backoffMs, '§9.2 schema 注释 ↔ 文档正文')
  eq(V.OUTBOX.backoffMs, D.schemaBackoff.backoffMs, '§9.2 schema 注释 ↔ 实现常量')
  eqNum(V.OUTBOX.backoffCapMs, D.schemaBackoff.capMs, '§9.2 退避上限（注释 ↔ 实现）')
})
t('§9.2 退避 1s→2s→4s、上限 5min、5 次', () => {
  eq(V.OUTBOX.backoffMs, D.outbox.backoffMs, '§9.2 退避序列')
  eqNum(V.OUTBOX.backoffCapMs, D.outbox.capMs, '§9.2 退避上限')
  eqNum(V.OUTBOX.maxAttempts, D.outbox.attempts, '§9.2 最大次数')
})
t('§9.3 十三个公共码字符串（双向）', () => {
  setEq(Object.keys(E.PUBLIC_CODES), Object.keys(D.publicCodes), '§9.3 公共码集合')
})
t('§9.3 每个公共码的 HTTP 状态（逐行）', () => {
  for (const [code, spec] of Object.entries(D.publicCodes)) {
    eqNum(E.PUBLIC_CODES[code]?.http, spec.http, `§9.3 ${code} HTTP`)
  }
})
t('§9.3 可重试语义逐行（否 / 重读后可 / 审批后 / 处理后可 / 有限重试 / 可 / 可续跑）', () => {
  for (const [code, spec] of Object.entries(D.publicCodes)) {
    eqNum(E.PUBLIC_CODES[code].retryable, spec.retryText !== '否', `§9.3 ${code} retryable`)
    eq(E.PUBLIC_CODES[code].retryNote, spec.retryText, `§9.3 ${code} 可重试说明原文`)
  }
})
t('§9.3 内部原因码必须映射到 13 公共码之一（无孤立原因）', () => {
  const bad = Object.keys(E.REASON_CODES).filter((r) => !Object.hasOwn(D.publicCodes, E.REASON_CODES[r]))
  eq(bad, [], '§9.3 孤立原因码')
  ok(Object.hasOwn(E.REASON_CODES, D.errorExample.reason_code), `§9.3 文档示例的原因码 ${D.errorExample.reason_code} 未登记`)
})
/**
 * §9.3 原因码 → 公共码：逐条判据。
 *   pinned   = 文档明文（该错误在正文里被直接指到某个公共码，或 §9.3 表头语义唯一锁定）
 *   inferred = 由 §9.3 表格（HTTP 状态 + 可重试语义）+ 该错误发生章节的场景唯一推出
 *   open     = 文档无法判定 → 只列备注，不判失败（不瞎猜）
 */
const REASON_EXPECT = {
  MISSING_FIELD: ['VALIDATION_ERROR', 'inferred', '§9.3 400 校验；入参缺字段属请求校验'],
  FIELD_OUT_OF_RANGE: ['VALIDATION_ERROR', 'inferred', '§9.3 400；appraisal 越界有专用原因 APPRAISAL_INVALID（§6.4 明文走 EXTRACTION_INVALID）'],
  SCHEMA_MISMATCH: ['VALIDATION_ERROR', 'inferred', '§9.3 400 请求结构不符'],
  UNKNOWN_STATUS: ['VALIDATION_ERROR', 'inferred', '§4.5 六值之外的 status = 入参非法 400'],
  MEMORY_NOT_FOUND: ['NOT_FOUND', 'inferred', '§9.3 404 查找'],
  PERSON_NOT_FOUND: ['NOT_FOUND', 'inferred', '§9.3 404 查找'],
  ROUTE_NOT_FOUND: ['NOT_FOUND', 'inferred', '§9.3 404 路由不存在'],
  STALE_VERSION: ['VERSION_CONFLICT', 'pinned', '§9.1「幂等键重复但请求内容不同 → 返回 VERSION_CONFLICT」；§9.3 409 重读后可'],
  IDEMPOTENCY_KEY_REUSED: ['VERSION_CONFLICT', 'pinned', '§9.1 明文 VERSION_CONFLICT'],
  DUPLICATE_CONTENT: ['MEMORY_CONFLICT', 'inferred', '§5.2 去重/合并；§9.3 409 处理后可'],
  FACT_SUPERSEDED: ['MEMORY_CONFLICT', 'inferred', '§5.2 取代；§9.3 409 处理后可'],
  PRIVACY_DENIED: ['POLICY_DENIED', 'pinned', '§10.1 G2 deny → 不外发；§9.3 403 否'],
  SCOPE_FORBIDDEN: ['POLICY_DENIED', 'inferred', '§10.1 G1 owner/scope 权限 → 403'],
  AUTH_TOKEN_MISSING: ['POLICY_DENIED', 'inferred', '§10.5 鉴权失败 → 403，且不得写正文'],
  AUTH_TOKEN_INVALID: ['POLICY_DENIED', 'inferred', '§10.5 同上'],
  APPROVAL_PENDING: ['APPROVAL_REQUIRED', 'pinned', '§10.1 confirm 未审批不得进入模型请求；§9.3 428 审批后'],
  APPROVAL_EXPIRED: ['APPROVAL_REQUIRED', 'inferred', '§10.1 ⑤ 审批超时 → fail-closed → 重新审批（428）'],
  APPROVAL_BINDING_CHANGED: ['APPROVAL_REQUIRED', 'inferred', '§10.1 绑定项任一变化 → 审批立即失效，需重新审批'],
  QUOTE_NOT_IN_SOURCE: ['EXTRACTION_INVALID', 'pinned', '§5.1 quote 必须 indexOf 命中属抽取管线；§9.3 422 有限重试'],
  APPRAISAL_INVALID: ['EXTRACTION_INVALID', 'pinned', '§6.4 明文：appraisal 越界/缺失 → 整条拒收 EXTRACTION_INVALID'],
  BUDGET_UNSATISFIABLE: ['CONTEXT_BUILD_FAILED', 'inferred', '§7.3 预算不足 → 组装失败 500'],
  CONSTITUTION_MISSING: ['CONTEXT_BUILD_FAILED', 'open', '§7.4 第 1 步取身份版本/宪法；文档未指名公共码，NOT_FOUND 亦可辩'],
  PROVIDER_CONNECTION_REFUSED: ['MODEL_UNAVAILABLE', 'pinned', '§9.3 错误响应示例原样'],
  PROVIDER_TIMEOUT: ['MODEL_TIMEOUT', 'pinned', '§9.3 504 MODEL_TIMEOUT'],
  MODEL_JSON_INVALID: ['MODEL_OUTPUT_INVALID', 'pinned', '§9.3 422 有限重试；模型输出非法 JSON'],
  SQLITE_BUSY: ['DATABASE_BUSY', 'pinned', '§9.3 503 可'],
  DELETION_STEP_REMAINING: ['DELETION_INCOMPLETE', 'pinned', '§10.4 未完成步骤 → 409 可续跑'],
}
t('§9.3 每个原因码的映射逐条核对（依据见注释）', () => {
  setEq(Object.keys(E.REASON_CODES), Object.keys(REASON_EXPECT), '§9.3 原因码目录（新增原因码必须在独立检查里登记映射依据）')
  for (const [reason, [expected, kind, why]] of Object.entries(REASON_EXPECT)) {
    if (kind === 'open') continue
    eq(E.REASON_CODES[reason], expected, `§9.3 ${reason} 应映射到 ${expected}（${kind}：${why}）`)
  }
})
t('§9.3 文档未定的原因码处理（只登记，不猜）', () => {
  const open = Object.entries(REASON_EXPECT).filter(([, v]) => v[1] === 'open').map(([k]) => k)
  for (const r of open) notes.push(`§9.3 ${r} 映射到 ${E.REASON_CODES[r]}：文档未定，仅记录（${REASON_EXPECT[r][2]}）`)
})
t('§9.3 第 1 批不得谎称原因码已接线：台账覆盖全部原因码', () => {
  setEq(Object.keys(E.PENDING_REASONS), Object.keys(E.REASON_CODES), '§9.3 原因码台账')
  const src = readFileSync(path.resolve(HERE, '../../core/errors.js'), 'utf8')
  const thrown = [...src.matchAll(/reason:\s*'([A-Z_]+)'/g)].map((m) => m[1])
  eq(thrown.filter((r) => E.PENDING_REASONS[r]), [], '§9.3 台账里的原因码其实已有抛出点（台账失真）')
  const wired = Object.keys(E.REASON_CODES).filter((r) => !Object.hasOwn(E.PENDING_REASONS, r))
  eq(wired, [], '§9.3 声称已接线但无待接线登记的原因码（批 1 尚无抛出点）')
})
t('§9.3 错误响应形状与文档示例逐键一致（行为）', () => {
  const err = new E.MindError('MODEL_UNAVAILABLE', '模型服务暂时不可用', {
    reason: 'PROVIDER_CONNECTION_REFUSED',
    requestId: 'req_x',
  })
  const body = err.toResponse()
  setEq(Object.keys(body), D.errorShapeKeys, '§9.3 错误响应键集')
  eqObj(body, D.errorExample, '§9.3 错误响应取值（与文档示例逐键相同）')
})
t('§9.3 未知公共码 / 原因码错挂必须拒收（行为）', () => {
  throws(() => new E.MindError('NOT_A_CODE', 'x'), '§9.3 未登记公共码')
  throws(() => new E.MindError('POLICY_DENIED', 'x', { reason: 'STALE_VERSION' }), '§9.3 原因码挂错公共码')
  throws(() => new E.MindError('POLICY_DENIED', 'x', { reason: 'NO_SUCH_REASON' }), '§9.3 未登记原因码')
  eqNum(new E.MindError('POLICY_DENIED', 'x').http, 403, '§9.3 http 由公共码决定')
  eqNum(new E.MindError('POLICY_DENIED', 'x').retryable, false, '§9.3 POLICY_DENIED 不可重试')
  eqNum(new E.MindError('MODEL_TIMEOUT', 'x').http, 504, '§9.3 MODEL_TIMEOUT 504')
})
t('§9.3 未分类异常收敛到注册码，不冒充具体码、不外泄内部信息', () => {
  const r = E.toErrorResponse(new Error('boom secret payload'))
  ok(Object.hasOwn(D.publicCodes, r.body.code), '§9.3 未分类异常收敛到文档外码')
  eqNum(r.http, E.PUBLIC_CODES[r.body.code].http, '§9.3 http 与码一致')
  eq(r.body.reason_code, undefined, '§9.3 未分类异常不得捏造 reason_code')
  ok(!JSON.stringify(r.body).includes('boom secret payload'), '§9.3 未分类异常把内部错误原文外泄到响应')
})
t('§9.1 RequestMeta 的 actor / access_source 取值（双向）', () => {
  setEq(V.ACTORS, D.actors, '§9.1 actor 枚举')
  setEq(V.ACCESS_SOURCES, D.accessSources, '§9.1 access_source 枚举')
})
t('§9.1/§4.4 access_log 的 actor×access_source CHECK 生效（行为）', () => {
  const db = freshDb()
  D.actors.forEach((a, i) => db.exec(`INSERT INTO access_log (actor,access_source,at) VALUES ('${a}','${D.accessSources[i % D.accessSources.length]}','2026-01-01')`))
  D.accessSources.forEach((s) => db.exec(`INSERT INTO access_log (actor,access_source,at) VALUES ('user','${s}','2026-01-01')`))
  ok(rejects(db, "INSERT INTO access_log (actor,access_source,at) VALUES ('robot','explicit_query','2026-01-01')"), '§9.1 access_log 接受未登记 actor')
  ok(rejects(db, "INSERT INTO access_log (actor,access_source,at) VALUES ('user','click','2026-01-01')"), '§9.1 access_log 接受未登记 access_source')
})
t('§9.1/§4.4 access_log 两个枚举集合与文档双向相等（解析 CHECK）', () => {
  const sql = tableSql(freshDb(), 'access_log')
  const a = sql.match(/actor TEXT NOT NULL\s*CHECK \(actor IN \(([\s\S]*?)\)\)/)
  const s = sql.match(/access_source TEXT NOT NULL\s*CHECK \(access_source IN \(([\s\S]*?)\)\)/)
  ok(a, '§9.1 access_log.actor 缺 CHECK 枚举')
  ok(s, '§9.1 access_log.access_source 缺 CHECK 枚举')
  setEq([...a[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]), D.actors, '§9.1 actor 允许集合')
  setEq([...s[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]), D.accessSources, '§9.1 access_source 允许集合')
})

// ══════════════════════════ §10 删除 / 隐私 / 鉴权 ══════════════════════════
t('§10.4 删除七步顺序与名字逐字一致', () => {
  eqNum(V.DELETION_STEPS.length, D.deletionSteps.length, '§10.4 删除步数')
  eq(V.DELETION_STEPS.map((s) => V.DELETION_STEP_LABELS[s]), D.deletionSteps, '§10.4 七步顺序与中文名')
})
t('§10.4 deletion_jobs 拒绝第八步（插入与更新都校验）', () => {
  const db = freshDb()
  ok(rejects(db, "INSERT INTO deletion_jobs (id,target_id,steps_json,created_at) VALUES ('d1','m','{\"raw\":\"done\",\"eight\":\"done\"}','t')"), '§10.4 steps_json 接受未登记步骤')
  db.exec("INSERT INTO deletion_jobs (id,target_id,steps_json,created_at) VALUES ('d2','m','{\"raw\":\"done\"}','t')")
  ok(rejects(db, "UPDATE deletion_jobs SET steps_json='{\"raw\":\"done\",\"eight\":1}' WHERE id='d2'"), '§10.4 更新时未校验步骤键')
})
t('§10.4 触发器里的步骤键集合与文档七步双向相等（解析）', () => {
  const rows = freshDb().prepare("select sql from sqlite_master where type='trigger' and name like 'trg_deletion%'").all()
  ok(rows.length >= 2, `§10.4 删除步骤触发器缺失（实际 ${rows.length} 个）`)
  for (const r of rows) {
    const m = r.sql.match(/key NOT IN \(([\s\S]*?)\)/)
    ok(m, '§10.4 触发器未使用 key NOT IN 白名单')
    setEq([...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]), V.DELETION_STEPS, '§10.4 触发器关键集合 ↔ 实现七步')
  }
})
t('§10.4/§10.1 审计表不得承载正文（结构 + 行为）', () => {
  const db = freshDb()
  const names = colNames(db, 'audit_logs')
  eq(names.filter((n) => /^(content|body|text|payload|quote|gist|raw|message|note)$/i.test(n)), [], '§10.4 审计表出现正文承载列')
  ok(rejects(db, `INSERT INTO audit_logs (at,action,detail) VALUES ('t','view','${'x'.repeat(600)}')`), '§10.4 审计 detail 600 字符未被拒（正文可被塞进审计）')
  db.exec(`INSERT INTO audit_logs (at,action,detail) VALUES ('t','view','${'y'.repeat(512)}')`)
  eqNum(db.prepare('SELECT length(detail) AS l FROM audit_logs').get().l, 512, '§10.4 审计 detail 512 字符应可写入')
})
t('§10.4 四种回执状态可写入、无第五种回执', () => {
  const db = freshDb()
  D.receiptStates.forEach((s, i) => db.exec(`INSERT INTO deletion_jobs (id,target_id,status,created_at) VALUES ('dj${i}','m','${s}','t')`))
  const m = tableSql(db, 'deletion_jobs').match(/status TEXT NOT NULL DEFAULT '[a-z_]+'\s*CHECK \(status IN \(([\s\S]*?)\)\)/)
  ok(m, '§10.4 deletion_jobs.status 缺 CHECK 枚举')
  const allowed = [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])
  const extra = allowed.filter((s) => !D.receiptStates.includes(s) && !['pending', 'running'].includes(s))
  eq(extra, [], '§10.4 回执状态出现文档外取值（只允许 pending/running 作为进行中态）')
  eqNum(allowed.length, D.receiptStates.length + 2, '§10.4 status 枚举 = 4 回执 + pending/running')
  ok(rejects(db, "INSERT INTO deletion_jobs (id,target_id,status,created_at) VALUES ('djx','m','cancelled','t')"), '§10.4 未登记回执状态被接受')
})
t('§10.4 关系边：只删边不级联删记录（结构验证）', () => {
  const db = freshDb()
  eq(colNames(db, 'memory_relations').filter((c) => c.endsWith('_memory_id')).length, 2, '§10.4 关系边两端都要能定位')
  const cascade = [...readFileSync(SCHEMA_PATH, 'utf8').matchAll(/ON DELETE\s+(CASCADE|SET NULL)/gi)].map((m) => m[0])
  eq(cascade, [], '§10.4 出现级联删除（删节点会误删共享边或对端记录）')
})
t('§10.5 三个鉴权 profile 名字（双向）', () => {
  setEq(V.AUTH_PROFILES, D.authProfiles, '§10.5 profile 名')
})
t('§10.5 五条浏览器侧防护，逐条有对应（不多不少）', () => {
  const guards = V.BROWSER_GUARDS
  eqNum(guards.length, D.guardRows.length, '§10.5 防护条数')
  eqNum(new Set(guards).size, guards.length, '§10.5 防护名不得重复')
  const topics = [
    { doc: 'Host 校验（防 DNS rebinding）', kw: ['host'] },
    { doc: 'Origin 白名单', kw: ['origin'] },
    { doc: 'CSRF/一次性票据', kw: ['csrf', 'xsrf'] },
    { doc: 'CORS 不得 *', kw: ['cors'] },
    { doc: '本地随机令牌', kw: ['token'] },
  ]
  for (const topic of topics) {
    ok(guards.some((g) => topic.kw.some((k) => g.toLowerCase().includes(k))), `§10.5 缺防护：${topic.doc}（现有 ${JSON.stringify(guards)}）`)
  }
})
t('§10.5 本地随机令牌文件名 = 文档中的 approval-token.txt', () => {
  eq(V.LOCAL_TOKEN_FILE, D.tokenFile, '§10.5 本地令牌文件名')
})
t('§10.5 鉴权失败不得把正文落库（quarantine 无正文列）', () => {
  eqNum(C.AUTH_FAILURE_NO_BODY, true, '§10.5 鉴权失败不得写正文')
  eq(colNames(freshDb(), 'quarantine').filter((n) => /^(content|body|text|payload|quote|detail|raw|gist)$/i.test(n)), [], '§10.5/§5.1 quarantine 出现正文字段')
})
t('§10.1 sensitivity 四值与默认值（文档解析）', () => {
  const db = freshDb()
  setEq(V.SENSITIVITY_VALUES, D.sensValues, '§10.1 sensitivity 取值')
  eq(String(cols(db, 'memories').find((c) => c.name === 'sensitivity').dflt_value), `'${D.sensDefault}'`, '§10.1 sensitivity 默认值')
})
// 变异杀手：把 sensitive→confirm 改成 allow，必须红。四档 × 四种候选策略共 16 次真实插库。
t('§10.1 cloud_policy 四值且派生关系被 DB 强制（4×4 行为矩阵）', () => {
  const db = freshDb()
  setEq(V.CLOUD_POLICY_VALUES, D.cloudValues, '§10.1 cloud_policy 取值')
  const derived = D.cloudMap
  setEq(Object.keys(derived), D.sensValues, '§10.1 派生表覆盖全部 sensitivity 档')
  for (const sens of D.sensValues) {
    for (const pol of D.cloudValues) {
      const sql = memInsert(`x_${sens}_${pol}`, sens, pol)
      if (pol === derived[sens]) {
        db.exec(sql) // 正确组合必须能写入
      } else {
        ok(rejects(db, sql), `§10.1 sensitivity=${sens} 配 cloud_policy=${pol} 未被拒（应只允许 ${derived[sens]}）`)
      }
    }
    const row = db.prepare(`SELECT cloud_policy FROM memories WHERE id='x_${sens}_${derived[sens]}'`).get()
    eq(row.cloud_policy, derived[sens], `§10.1 sensitivity=${sens} 落库后的 cloud_policy`)
  }
})
t('§10.1 默认组合满足派生关系（不显式给任何隐私列时）', () => {
  const db = freshDb()
  db.exec("INSERT INTO memories (id,memory_type,gist,created_at) VALUES ('dflt','semantic','g','2026-01-01')")
  const row = db.prepare("SELECT sensitivity, cloud_policy FROM memories WHERE id='dflt'").get()
  eq([row.sensitivity, row.cloud_policy], [D.sensDefault, D.cloudMap[D.sensDefault]], '§10.1 默认 sensitivity/cloud_policy')
})
// 变异杀手（IMPL-11）：派生若由触发器/引擎完成，必须走"只给 sensitivity、不给 cloud_policy"的路径才能真正验证。
// 断言读的是**插入语句里根本没有出现的那一列**，因此只能来自派生路径（触发器/后续 UPDATE），读回传值的情况不存在。
t('§10.1 只给 sensitivity 时 cloud_policy 必须按文档派生（四档逐一）', () => {
  const db = freshDb()
  for (const sens of D.sensValues) {
    db.exec(`INSERT INTO memories (id,memory_type,gist,created_at,sensitivity) VALUES ('dv_${sens}','semantic','g','2026-01-01','${sens}')`)
    const row = db.prepare(`SELECT cloud_policy FROM memories WHERE id='dv_${sens}'`).get()
    ok(row && row.cloud_policy !== null, `§10.1 sensitivity=${sens} 插入后 cloud_policy 仍为 NULL（派生根本没跑）`)
    eq(row.cloud_policy, D.cloudMap[sens], `§10.1 sensitivity=${sens} 省略 cloud_policy 时应派生为 ${D.cloudMap[sens]}`)
  }
  eqNum(db.prepare('SELECT count(*) AS c FROM memories WHERE cloud_policy IS NULL').get().c, 0, '§10.1 存在 cloud_policy 为 NULL 的行（派生漏行）')
})

// ══════════════════════════ §11 参数 ══════════════════════════
t('§11 十六个参数键（双向）', () => {
  setEq(Object.keys(P.PARAM_DEFAULTS), Object.keys(D.params), '§11 参数键集合')
})
t('§11 dlcm.budget 子键与逐值', () => {
  const b = P.getParam('dlcm.budget')
  setEq(Object.keys(b), ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs', 'total'], '§11 dlcm.budget 子键')
  for (const k of ['constitution', 'anchor', 'stateCard', 'memory', 'task', 'overview', 'prefs']) {
    eqNum(b[k], D.budget[k], `§11 dlcm.budget.${k}`)
  }
  eqNum(b.total, D.budgetTotalDoc, '§11 dlcm.budget.内容合计')
})
t('§11 dlcm.toolSchema 600 / 2650', () => {
  const x = P.getParam('dlcm.toolSchema')
  eqNum(x.max, D.budget.toolSchema, '§11 dlcm.toolSchema 上限')
  eqNum(x.grandTotal, D.budget.grandTotal, '§11 dlcm.toolSchema 合计目标')
})
t('§11 memory.retrieval 逐值（topK/minRel/absFloor/finalMin/mmrλ/graphHops/rrfK）', () => {
  const want = {}
  for (const m of D.params['memory.retrieval'].matchAll(/([A-Za-zλ]+)=([0-9.]+)/g)) {
    want[m[1] === 'mmrλ' ? 'mmrLambda' : m[1]] = Number(m[2]) // §11 写 mmrλ，代码用 ASCII 别名，值必须一致
  }
  const got = P.getParam('memory.retrieval')
  setEq(Object.keys(got), Object.keys(want), '§11 memory.retrieval 子键')
  for (const [k, v] of Object.entries(want)) eqNum(got[k], v, `§11 memory.retrieval.${k}`)
})
t('§11 memory.scoring.weights 逐值 + algorithmVersion 落库可往返', () => {
  const want = {}
  for (const seg of D.params['memory.scoring.weights'].match(/\{([^}]+)\}/)[1].split(',')) {
    const [k, v] = seg.split(':').map((s) => s.trim())
    want[k] = Number(v)
  }
  const got = P.getParam('memory.scoring.weights')
  for (const [k, v] of Object.entries(want)) eqNum(got[k], v, `§11 scoring.weights.${k}`)
  setEq(Object.keys(got), [...Object.keys(want), 'algorithmVersion'], '§11 scoring.weights 子键')
  const stored = JSON.parse(P.dumpForStorage()).values['memory.scoring.weights']
  ok(stored.algorithmVersion === got.algorithmVersion, '§11 algorithmVersion 未随参数落库（§11 要求必记）')
})
t('§11 memory.scoring.channelWeights {L,V,G,T,A,P}（双向）', () => {
  const want = {}
  for (const seg of D.params['memory.scoring.channelWeights'].match(/\{([^}]+)\}/)[1].split(',')) {
    const [k, v] = seg.split(':').map((s) => s.trim())
    want[k] = Number(v)
  }
  const got = P.getParam('memory.scoring.channelWeights')
  setEq(Object.keys(got), Object.keys(want), '§11 channelWeights 通道')
  for (const [k, v] of Object.entries(want)) eqNum(got[k], v, `§11 channelWeights.${k}`)
})
t('§11 memory.gate threshold=.45（含等号）/ dailyQuota=60（软，超 2× 告警）', () => {
  const txt = D.params['memory.gate']
  const gate = P.getParam('memory.gate')
  eqNum(gate.threshold, Number(txt.match(/threshold=([0-9.]+)/)[1]), '§11 gate.threshold')
  eqNum(gate.dailyQuota, Number(txt.match(/dailyQuota=(\d+)/)[1]), '§11 gate.dailyQuota')
  eqNum(gate.quotaSoft, true, '§11 dailyQuota 是软配额（只挡自动抽取写入）')
  eqNum(gate.alertRatio, Number(txt.match(/超 (\d+)× 告警/)[1]), '§11 超 2× 告警')
})
t('§11 memory.decay 逐值，且 archiveBelow 已废弃', () => {
  const txt = D.params['memory.decay']
  const got = P.getParam('memory.decay')
  eqNum(got.alpha, Number(txt.match(/alpha=([0-9.]+)/)[1]), '§11 decay.alpha')
  eqNum(got.reviewDiscount, Number(txt.match(/reviewDiscount=([0-9.]+)/)[1]), '§11 decay.reviewDiscount')
  eqNum(got.rFloor, Number(txt.match(/rFloor=([0-9.]+)/)[1]), '§11 decay.rFloor')
  eqNum(got.normalThreshold, Number(txt.match(/normalThreshold=([0-9.]+)/)[1]), '§11 decay.normalThreshold')
  eqNum(got.fuzzyThreshold, Number(txt.match(/fuzzyThreshold=([0-9.]+)/)[1]), '§11 decay.fuzzyThreshold')
  ok(!Object.hasOwn(got, 'archiveBelow'), '§11 memory.decay 仍带已废弃的 archiveBelow')
})
t('§11 memory.lifecycle 逐值，且 dormantBelow 已废弃', () => {
  const txt = D.params['memory.lifecycle']
  const got = P.getParam('memory.lifecycle')
  eqNum(got.dormantAfterDays, Number(txt.match(/dormantAfterDays=(\d+)/)[1]), '§11 lifecycle.dormantAfterDays')
  eqNum(got.archiveAfterDays, Number(txt.match(/archiveAfterDays=(\d+)/)[1]), '§11 lifecycle.archiveAfterDays')
  eqNum(got.restoreMaxItems, Number(txt.match(/restoreMaxItems=(\d+)/)[1]), '§11 lifecycle.restoreMaxItems')
  ok(!Object.hasOwn(got, 'dormantBelow'), '§11 memory.lifecycle 仍带已废弃的 dormantBelow')
})
t('§11 memory.fuzzy maxItems/maxChars/enabled', () => {
  const txt = D.params['memory.fuzzy']
  const got = P.getParam('memory.fuzzy')
  eqNum(got.maxItems, Number(txt.match(/maxItems=(\d+)/)[1]), '§11 fuzzy.maxItems')
  eqNum(got.maxChars, Number(txt.match(/maxChars=(\d+)/)[1]), '§11 fuzzy.maxChars')
  eqNum(got.enabled, txt.match(/enabled=(true|false)/)[1] === 'true', '§11 fuzzy.enabled')
})
t('§11 memory.half_life 七类型逐值（含 ∞）', () => {
  const want = {}
  for (const seg of D.params['memory.half_life'].split('/')) {
    const m = seg.trim().replace(/\*/g, '').replace(/（[^）]*）/g, '').trim().match(/^([a-z_]+) (∞|\d+)$/)
    if (m) want[m[1]] = m[2] === '∞' ? Infinity : Number(m[2])
  }
  eqNum(Object.keys(want).length, 7, '§11 half_life 类型数（文档解析）')
  const got = P.getParam('memory.half_life')
  setEq(Object.keys(got), Object.keys(want), '§11 half_life 类型')
  for (const [k, v] of Object.entries(want)) eqNum(got[k], v, `§11 half_life.${k}`)
})
t('§11 memory.half_life 可 JSON 往返（∞ 不得变 null）', () => {
  const dump = P.dumpForStorage()
  P.loadFromStorage(dump)
  eqNum(P.getParam('memory.half_life').identity, Infinity, '§11 往返后 identity')
  eqNum(P.getParam('memory.half_life').prospective, Infinity, '§11 往返后 prospective')
  eqNum(P.getParam('memory.half_life').semantic, 277, '§11 往返后 semantic')
})
t('§11 personality 19 维 + 六个默认值', () => {
  const txt = D.params['personality']
  const got = P.getParam('personality')
  eqNum(Number(got.dims), Number(txt.match(/(\d+) 维/)[1]), '§11 personality 维数（文档）')
  eqNum(Number(got.dims), ALL_TRAITS.length, '§11 personality 维数 = §6.3 的 19')
  for (const dim of ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity']) {
    eqNum(got.defaults[dim], Number(txt.match(new RegExp(`${dim} (\\d*\\.\\d+)`))[1]), `§11 personality 默认 ${dim}`) // 文档写 .80，无前导 0
  }
  setEq(Object.keys(got.defaults), D.baseTraits, '§11 personality 默认值只登记 6 基础维')
})
t('§11 emotion 参数（β/ΔS_max/迟滞/破门/baseline）', () => {
  const txt = D.params['emotion']
  const got = P.getParam('emotion')
  eqNum(got.beta, Number(txt.match(/β=([\d.]+)/)[1]), '§11 emotion.β')
  eqNum(got.deltaSMax, Number(txt.match(/ΔS_max=([\d.]+)/)[1]), '§11 emotion.ΔS_max')
  eqNum(got.hysteresisFactor, Number(txt.match(/迟滞 ×([\d.]+)/)[1]), '§11 emotion.迟滞')
  eqNum(got.breakThrough, Number(txt.match(/破门 ([\d.]+)/)[1]), '§11 emotion.破门')
  const base = txt.match(/baseline valence ([\d.]+) arousal ([\d.]+) stress ([\d.]+) curiosity ([\d.]+) confidence ([\d.]+) social_warmth ([\d.]+)/)
  const want = { valence: +base[1], arousal: +base[2], stress: +base[3], curiosity: +base[4], confidence: +base[5], social_warmth: +base[6] }
  eqObj(got.baseline, want, '§11 emotion.baseline')
  setEq(Object.keys(got), ['beta', 'deltaSMax', 'hysteresisFactor', 'breakThrough', 'baseline'], '§11 emotion 子键')
})
t('§11 learning.threshold 置信度 ≥.7 / 证据 ≥3 / 跨 ≥7 天', () => {
  const txt = D.params['learning.threshold']
  const got = P.getParam('learning.threshold')
  eqNum(got.confidenceMin, Number(txt.match(/置信度 ≥([\d.]+)/)[1]), '§11 learning 置信度')
  eqNum(got.evidenceMin, Number(txt.match(/证据 ≥(\d+)/)[1]), '§11 learning 证据数')
  eqNum(got.spanDaysMin, Number(txt.match(/跨 ≥(\d+) 天/)[1]), '§11 learning 跨天数')
})
t('§11 evaluation.common 六键逐值', () => {
  const want = kvOf(D.params['evaluation.common'])
  const got = P.getParam('evaluation.common')
  setEq(Object.keys(got), Object.keys(want), '§11 evaluation.common 子键')
  for (const [k, v] of Object.entries(want)) eq(got[k], v, `§11 evaluation.common.${k}`)
})
t('§11 evaluation.experiment_a 十三键逐值', () => {
  const want = kvOf(D.params['evaluation.experiment_a'])
  eqNum(Object.keys(want).length, 13, '§11 experiment_a 键数（文档解析）')
  const got = P.getParam('evaluation.experiment_a')
  setEq(Object.keys(got), Object.keys(want), '§11 experiment_a 子键')
  for (const [k, v] of Object.entries(want)) eq(got[k], v, `§11 experiment_a.${k}`)
})
t('§11 evaluation.experiment_b 四项显式值（其余沿用生产门槛，不得造键）', () => {
  const want = kvOf(D.params['evaluation.experiment_b'])
  eqNum(Object.keys(want).length, 4, '§11 experiment_b 显式键数（文档解析）')
  const got = P.getParam('evaluation.experiment_b')
  setEq(Object.keys(got), Object.keys(want), '§11 experiment_b 子键')
  for (const [k, v] of Object.entries(want)) eq(got[k], v, `§11 experiment_b.${k}`)
})
t('§11 参数注册表与消费者台账键集一致', () => {
  setEq(Object.keys(P.PENDING_CONSUMERS), Object.keys(P.PARAM_DEFAULTS), '§11 注册表 ↔ 台账')
})
t('§11 参数写入必须守形状（缺字段 / 已废弃字段 / 未登记键都拒绝）', () => {
  throws(() => P.setParam('memory.fuzzy', { maxItems: 1 }), '§11 缺字段的写入')
  throws(() => P.setParam('memory.decay', { ...P.getParam('memory.decay'), archiveBelow: 0.1 }), '§11 已废弃字段 archiveBelow 仍可写入')
  throws(() => P.setParam('no.such.key', 1), '§11 未登记参数键')
})
t('§11 改参数 = 新版本（configVersion 递增）', () => {
  const cur = P.getParam('memory.fuzzy')
  const before = P.configVersion()
  P.setParam('memory.fuzzy', { ...cur, maxItems: cur.maxItems }, { by: 'test', reason: 'contract' })
  eqNum(P.configVersion(), before + 1, '§11 configVersion 递增')
})

function kvOf(txt) {
  const out = {}
  for (const m of String(txt).matchAll(/([A-Za-z_][A-Za-z0-9_]*)=([A-Za-z0-9_.]+)/g)) {
    const raw = m[2]
    out[m[1]] = raw === 'true' ? true : raw === 'false' ? false : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw
  }
  return out
}

// ══════════════ 跨文件一致性：待实现台账（pending.js v2）══════════════
t('§11/§10.5 跨文件一致性：pending.js 台账卫生（ledgerProblems 为空）', () => {
  eq(PEND.ledgerProblems(), [], 'pending.js 台账卫生（缺字段 / 重复 id / batch 非整数 / docRef 不以 § 开头）')
})
t('§11/§10.5 跨文件一致性：pending.js 文档锚全部命中当前文档（anchorMissingIds 为空）', () => {
  eq(PEND.anchorMissingIds(D.docText), [], 'pending.js 的 docAnchor 在当前文档里已失效（文档改了、台账没跟上）')
})
t('§11/§10.5 跨文件一致性：pending.js 的 id / 批次合法', () => {
  const ids = PEND.pendingIds()
  eq(ids.filter((x) => typeof x !== 'string' || !x.trim()), [], 'pending.js 存在空 id')
  eqNum(new Set(ids).size, ids.length, 'pending.js id 唯一')
  const badBatch = ids.map((id) => PEND.pendingById(id)).filter((p) => !Number.isInteger(p.batch) || p.batch < 1 || p.batch > 7).map((p) => p.id)
  eq(badBatch, [], 'pending.js 存在越界批次（应为 1–7 的整数）')
  const badRef = ids.map((id) => PEND.pendingById(id)).filter((p) => !/^§\d+(\.\d+)*$/.test(p.docRef)).map((p) => p.id)
  eq(badRef, [], 'pending.js 的 docRef 不是形如 §6.4 的章节号')
})

// ────────────────────────────── 输出 ──────────────────────────────
if (notes.length) {
  console.log('备注（不计入判定）：')
  for (const n of notes) console.log(`  · ${n}`)
  console.log('')
}
if (failures.length) {
  console.log('失败明细：')
  for (const f of failures) console.log(f)
  console.log('')
}
console.log(`结果：${pass} 通过 / ${fail} 失败`)
if (fail) process.exit(1)
