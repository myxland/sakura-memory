#!/usr/bin/env node
/**
 * 批 3 独立判据（A 级）—— §5.6.1 的 **L / V / G 三路** + 「意图 → 通道」映射 + 通道隔离
 *
 * 纪律（违反必被打回）：
 *   · 期望值一律来自设计文档 `.md`（本文件只做解析，不写死"我认为应该是"的数字）
 *   · 双向：既查"文档要求的有"，也查"多出来的"
 *   · 数组：排序后逐元素相等 + 无重复 + 元素类型正确（不用 Set 掩盖重复）
 *   · 对象：允许键集从 `PRAGMA table_info(memories)` 反推（列 ∪ camelCase ∪ 冻结别名表），
 *           不写白名单；别名表本身单独断言（长度 / 内容 / Object.isFrozen）
 *   · 契约常量必须住在 `core/`（本判据不自建常量再断言它）
 *   · 纯函数与管线成对测：通道函数（纯排序）+ evaluateChannels 报告（管线接入）
 *   · 文档没定义的点：**不发明期望值** → 断言"实现必须显式声明"，或记为"文档未定义·跳过"
 *
 * ── 本文件声明的契约面（批 3 必须由 `core/` 提供；命名未在文档里规定，语义来自文档） ──
 *   const INTENT_CHANNELS / INTENT_ROUTES         §5.6.1 「意图 → 六路」表（7 行）
 *   fn   channelsForIntent(意图标签) → string[]    §5.6.1；`闲聊` 必须返回 []（"不检索"）
 *   fn   lexicalChannel({db, query, limit})       §5.6.1 L 路：BM25（2-gram + trigram + FTS 三索引）
 *   fn   vectorChannel({items, queryEmbedding, limit})  §5.6.1 V 路：cosine top-k，无 embedding 退化
 *   fn   graphChannel({db, seeds, hops, minEdge, limit}) §5.6.1 G 路：1 跳强边，边权 <0.35 截断
 *   fn   evaluateChannels({db, query, intent, channels, seeds, graphHops, embeddings, items, limit})
 *          → { enabled: string[], channels: { [L|V|G|T|A|P]: { enabled: boolean, hits: [{id, score}] } } }
 *        · enabled 只能含 §5.6.1 六路里的名字，无重复
 *        · 六路**每一路**都要有键（否则"未启用"无法表达）——这是"空 vs 未启用可区分"的载体
 *        · channels[id].enabled 必须与 enabled 数组一致（双向）
 *        · `seeds` 是 G 的起点（由上游锚点给出，不是 G 自己去找），与 query 分离
 *   常量  图边权下限 0.35：值来自文档 §5.6.1，必须住在 core（§11 未登记该参数，
 *          故不能只放到 params）；导出名不限，按"名字含 graph/edge/weight + 数值 0.35"识别
 *   常量  CHANNEL_HIT_FIELDS（可选；不导出则 hit 只允许 DB 列 / camelCase / 冻结别名表）
 *
 * 通过 `node batch3-channels.test.mjs` 运行；`--doc=<路径>` 可换基准文档（会破锚，慎用）。
  * 断言 id 前缀 = CH —— 第八轮 A 组 §18.1：本文件新增/改动的断言必须带此前缀（历史标签保留，不重命名）。
*/

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import { ADMIT, CHANNEL_WEIGHTS as VALUES_CHANNEL_WEIGHTS } from '../../core/values.js'
import { CHANNEL_WEIGHTS as CONST_CHANNEL_WEIGHTS } from '../../core/constants.js'
import { getParam } from '../../core/params.js'
import { wMax } from '../../core/recall.js'
import { VIEW_ALIAS } from '../../core/memory.js'
import { loadPinnedDoc, PINNED_DOC_VERSION } from '../_doc.mjs'

// ════════════════════════════════════════════════════════════════
// 0. 基础设施：文档加载 / 解析、断言计数、DB 夹具
// ════════════════════════════════════════════════════════════════

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NEXT = path.resolve(HERE, '..', '..')            // mind-persona/next
const CORE = path.join(NEXT, 'core')
const WORKSPACE = path.resolve(NEXT, '..', '..')        // DshMemory

/** 钉死的设计版本：**从 test/_doc.mjs 的 PINNED_DOC_VERSION 派生**（换基准只改那一处），
 *  不允许"自动挑最新 md"，也不在这里写死版本号（写死的那次在切锚后立刻变成硬编码过期断言） */
const PINNED_DOC = `心智系统-总体设计-${PINNED_DOC_VERSION}.md`

let PASS = 0
let FAIL = 0
let SKIP = 0
const FAILURES = []
const SKIPS = []

function ok(name, cond, detail) {
  if (cond) { PASS += 1; return true }
  FAIL += 1
  FAILURES.push(`${name}${detail ? ` — ${detail}` : ''}`)
  return false
}
function fail(name, detail) { return ok(name, false, detail) }
function skip(name, why) { SKIP += 1; SKIPS.push(`${name} — ${why}`); return true }

function section(title) {
  console.log(`\n── ${title}`)
}

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sortedCopy = (a) => [...a].sort()

/** 数组契约：排序后逐元素相等 + 无重复 + 元素类型正确 */
function sameIdSet(name, actualIds, expectedIds, extra = '') {
  if (!Array.isArray(actualIds)) return fail(name, `不是数组：${typeof actualIds}`)
  const badType = actualIds.filter((x) => typeof x !== 'string' || !x)
  if (badType.length) return fail(name, `元素不是非空字符串：${JSON.stringify(badType.slice(0, 4))}`)
  const dup = actualIds.filter((x, i) => actualIds.indexOf(x) !== i)
  if (dup.length) return fail(name, `返回数组有重复 id（调用方按长度迭代会重复处理）：${JSON.stringify([...new Set(dup)])}`)
  const a = sortedCopy(actualIds)
  const b = sortedCopy(expectedIds)
  return ok(name, eq(a, b), `${extra}实际 ${JSON.stringify(a)} ≠ 期望 ${JSON.stringify(b)}`)
}

function exactOrder(name, actualIds, expectedIds, extra = '') {
  if (!Array.isArray(actualIds)) return fail(name, `不是数组：${typeof actualIds}`)
  const dup = actualIds.filter((x, i) => actualIds.indexOf(x) !== i)
  if (dup.length) return fail(name, `有重复 id：${JSON.stringify([...new Set(dup)])}`)
  return ok(name, eq(actualIds, expectedIds), `${extra}实际 ${JSON.stringify(actualIds)} ≠ 期望 ${JSON.stringify(expectedIds)}`)
}

/** sameIdSet 的静默版：只返回布尔，供复合条件使用 */
function sameIdSetQuiet(actual, expected) {
  if (!Array.isArray(actual)) return false
  if (actual.some((x) => typeof x !== 'string')) return false
  if (new Set(actual).size !== actual.length) return false
  return eq(sortedCopy(actual), sortedCopy(expected))
}

function loadDoc() {
  // 统一走 test/_doc.mjs（单一真源）；这里只做命名适配
  return loadPinnedDoc()
}

function slice(text, startMarker, endMarker) {
  const i = text.indexOf(startMarker)
  if (i < 0) return ''
  const j = endMarker ? text.indexOf(endMarker, i + startMarker.length) : -1
  return text.slice(i, j > 0 ? j : text.length)
}

const cells = (line) => line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((s) => s.trim())
const stripMd = (s) => s.replace(/[`*]/g, '').trim()

/** 解析 §5.6.1 的两张表（意图 → 主通道 / 六路通道权重） */
function parse561(docText) {
  const sec = slice(docText, '#### 5.6.1', '#### 5.6.2')
  const lines = sec.split(/\r?\n/)
  const intents = []
  const channels = []
  const iIdx = lines.findIndex((l) => /^\|\s*意图\s*\|/.test(l))
  const cIdx = lines.findIndex((l) => /^\|\s*通道\s*\|/.test(l))
  if (iIdx >= 0) {
    for (let i = iIdx + 2; i < lines.length; i += 1) {
      if (!/^\s*\|/.test(lines[i])) break
      const c = cells(lines[i])
      if (c.length < 2) break
      const label = stripMd(c[0])
      const routeCell = c[1]
      const noRetrieval = /不检索/.test(routeCell)
      const tokens = noRetrieval ? [] : stripMd(routeCell).split('+').map((t) => t.trim()).filter(Boolean)
      intents.push({ label, tokens, noRetrieval })
    }
  }
  if (cIdx >= 0) {
    for (let i = cIdx + 2; i < lines.length; i += 1) {
      if (!/^\s*\|/.test(lines[i])) break
      const c = cells(lines[i])
      if (c.length < 3) break
      const id = stripMd(c[0]).split(/\s+/)[0]
      const impl = stripMd(c[1])
      const wm = stripMd(c[2]).match(/(\d+(?:\.\d+)?)/)
      channels.push({ id, label: stripMd(c[0]), impl, weight: wm ? Number(wm[1]) : NaN, weightCell: stripMd(c[2]) })
    }
  }
  // 图：默认 hops 与"1 跳"、边权截断（含不等号方向）
  const hopsDefault = (sec.match(/默认\s*hops\s*=\s*(\d+)/) || [])[1]
  const hopsCount = (sec.match(/(\d+)\s*跳强边/) || [])[1]
  const cut = sec.match(/边权\s*(<|≤|<=)\s*(\d+(?:\.\d+)?)\s*截断/)
  return {
    intents,
    channels,
    hopsDefault: hopsDefault === undefined ? null : Number(hopsDefault),
    hopsCount: hopsCount === undefined ? null : Number(hopsCount),
    edgeCutOp: cut ? cut[1] : null,
    edgeCutValue: cut ? Number(cut[2]) : null,
    bm25Impl: channels.find((c) => c.id === 'L')?.impl ?? '',
    vectorImpl: channels.find((c) => c.id === 'V')?.impl ?? '',
    graphImpl: channels.find((c) => c.id === 'G')?.impl ?? '',
  }
}

/** 解析 §5.6.2 的 k（"k = 60（常数，不可调）"） */
function parseK(docText) {
  const sec = slice(docText, '#### 5.6.2', '#### 5.6.3')
  const m = sec.match(/k\s*=\s*(\d+)/)
  return m ? Number(m[1]) : null
}

/** 解析 §4.3 的「索引」行，拿到三个索引表名 */
function parseIndexTables(docText) {
  const line = docText.split(/\r?\n/).find((l) => /^\|\s*索引\s*\|/.test(l))
  if (!line) return []
  return [...line.matchAll(/`([A-Za-z0-9_]+)`/g)].map((m) => m[1])
}

const SCHEMA_SQL = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')

function newDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA_SQL)
  return db
}
function mem(db, id, o = {}) {
  db.prepare(`INSERT INTO memories (id, memory_type, gist, detail, content, status, occurred_at,
              valence, arousal, fact_key, created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, o.type ?? 'episodic', o.gist ?? id, o.detail ?? null, o.content ?? (o.gist ?? id),
    o.status ?? 'active', o.occurred ?? null, o.valence ?? null, o.arousal ?? null, o.fact ?? null,
    '2026-01-01T00:00:00.000Z',
  )
}
const ftsIn = (db, id, gist, detail = null, content = null) =>
  db.prepare('INSERT INTO memory_fts (memory_id, gist, detail, content) VALUES (?,?,?,?)').run(id, gist, detail, content ?? gist)
const triIn = (db, id, gist, detail = null) =>
  db.prepare('INSERT INTO memory_fts_tri (memory_id, gist, detail) VALUES (?,?,?)').run(id, gist, detail)
const gramIn = (db, id, gram, pos = 0) =>
  db.prepare('INSERT INTO memory_gram (memory_id, gram, pos) VALUES (?,?,?)').run(id, gram, pos)
const relIn = (db, id, from, to, weight, relation = 'related') =>
  db.prepare('INSERT INTO memory_relations (id, from_memory_id, to_memory_id, relation, weight, created_at) VALUES (?,?,?,?,?,?)')
    .run(id, from, to, relation, weight, '2026-01-01T00:00:00.000Z')

/** 命中对象的归一（不同实现可能用 id / memoryId；score / bm25 / rank / weight） */
function hitId(h) {
  if (typeof h === 'string') return h
  if (h && typeof h === 'object') return h.id ?? h.memoryId ?? h.memory_id ?? h.docId ?? null
  return null
}
function hitScore(h) {
  if (typeof h === 'number') return h
  if (h && typeof h === 'object') {
    for (const k of ['score', 'similarity', 'cosine', 'sim', 'bm25', 'weight', 'rank', 'value']) {
      if (typeof h[k] === 'number') return h[k]
    }
  }
  return NaN
}
function unwrapHits(r) {
  if (Array.isArray(r)) return r
  if (r && typeof r === 'object') {
    for (const k of ['hits', 'results', 'items', 'list', 'rows']) if (Array.isArray(r[k])) return r[k]
  }
  return null
}

/**
 * 名次表归一：Map(id→rank) / {id:rank} / [id,…] → [[id, rank], …]（按名次升序）
 * 用于 T / A / P 三路"产排名"的通道（§5.6.2 分工表：通道身份 = 产排名）
 */
function rankPairs(m) {
  if (!m) return null
  const entries = m instanceof Map ? [...m.entries()]
    : Array.isArray(m) ? m.map((x, i) => [x && typeof x === 'object' ? (x.id ?? x.memoryId ?? x.memory_id) : x, i + 1])
      : (typeof m === 'object' ? Object.entries(m) : [])
  return entries
    .map(([id, r]) => [String(id), Number(r)])
    .filter(([id, r]) => id !== 'undefined' && Number.isFinite(r))
    .sort((a, b) => a[1] - b[1])
}

/** 统一 runner 报告形态；返回 null 表示形态不可识别 */
function normalizeReport(r) {
  if (!r || typeof r !== 'object') return null
  let map = null
  for (const k of ['channels', 'results', 'hits', 'byChannel']) {
    const v = r[k]
    if (v && typeof v === 'object' && !Array.isArray(v)) { map = v; break }
  }
  if (!map) return null
  let enabled = Array.isArray(r.enabled) ? r.enabled.map(String) : null
  if (!enabled) {
    enabled = Object.keys(map).filter((k) => {
      const v = map[k]
      if (Array.isArray(v)) return v.length > 0
      return !!(v && typeof v === 'object' && v.enabled === true)
    })
  }
  const out = {}
  for (const id of Object.keys(map)) {
    const v = map[id]
    let hits = []
    let en = enabled.includes(id)
    if (Array.isArray(v)) hits = v
    else if (v && typeof v === 'object') {
      hits = Array.isArray(v.hits) ? v.hits : Array.isArray(v.results) ? v.results : []
      if (typeof v.enabled === 'boolean') en = v.enabled
    }
    out[id] = { enabled: en, hits }
  }
  return { enabled, channels: out }
}

function reportAnswerShape(r) {
  const n = normalizeReport(r)
  return {
    enabled: n ? n.enabled : null,
    keys: n ? Object.keys(n.channels).sort() : null,
    totalHits: n ? Object.values(n.channels).reduce((s, c) => s + c.hits.length, 0) : null,
    perChannel: n ? n.channels : null,
  }
}

// ════════════════════════════════════════════════════════════════
// 1. 加载 core/ 全部模块，按导出名发现角色（命名未在文档里规定，故做候选发现）
// ════════════════════════════════════════════════════════════════

function walkJs(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walkJs(p))
    else if (e.isFile() && p.toLowerCase().endsWith('.js')) out.push(p)
  }
  return out
}

const MODULES = []
const LOAD_ERRORS = []
const SEEKERS = {
  intentTable: ['INTENT_CHANNELS', 'INTENT_ROUTES', 'INTENT_CHANNEL_MAP', 'INTENT_MAP', 'INTENT_CHANNEL_TABLE'],
  channelsForIntent: ['channelsForIntent', 'channelsOfIntent', 'selectChannels', 'intentChannels', 'channelsFor'],
  lexical: ['lexicalChannel', 'lexicalSearch', 'searchLexical', 'lexicalRank', 'bm25Channel', 'searchLexicalChannel'],
  vector: ['vectorChannel', 'vectorRank', 'cosineTopK', 'vectorSearch', 'cosineChannel', 'rankVectors'],
  graph: ['graphChannel', 'graphRank', 'graphExpand', 'expandGraph', 'graphSearch', 'graphNeighbors'],
  runner: ['evaluateChannels', 'runChannels', 'retrieveChannels', 'searchChannels', 'runRetrieval', 'evaluateRetrieval'],
  channelImpl: ['CHANNEL_IMPL', 'CHANNEL_DECLS', 'CHANNEL_DECLARATIONS', 'CHANNEL_SPEC'],
  time: ['timeChannel', 'timeRank', 'temporalChannel', 'tChannel'],
  prospective: ['prospectiveChannel', 'prospectiveRank', 'pChannel', 'intentionChannel'],
  affect: ['affectChannel', 'affectRank', 'aChannel', 'moodChannel'],
  hitFields: ['CHANNEL_HIT_FIELDS', 'HIT_FIELDS', 'HIT_EXTRA_FIELDS', 'CHANNEL_HIT_EXTRA'],
}

function findExport(candidates) {
  for (const name of candidates) {
    for (const m of MODULES) {
      if (m.ns && Object.hasOwn(m.ns, name)) return { name, value: m.ns[name], file: m.file }
    }
  }
  return null
}

const ROLE = {}

/** 图边权下限：文档 §5.6.1 的 0.35 必须住在 core（§11 未登记同名参数） */
function findEdgeCutoff(target) {
  const hits = []
  for (const m of MODULES) {
    for (const [name, value] of Object.entries(m.ns || {})) {
      if (typeof value === 'number' && Math.abs(value - target) < 1e-12 && /edge|graph|weight/i.test(name)) {
        hits.push({ name, value, file: m.file })
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [k, v] of Object.entries(value)) {
          if (typeof v === 'number' && Math.abs(v - target) < 1e-12 && /edge|graph|weight|cut/i.test(`${name}.${k}`)) {
            hits.push({ name: `${name}.${k}`, value: v, file: m.file })
          }
        }
      }
    }
  }
  return hits
}

// ════════════════════════════════════════════════════════════════
// main
// ════════════════════════════════════════════════════════════════

async function main() {
  const doc = loadDoc()
  const DOC = parse561(doc.text)
  const K = parseK(doc.text)
  const DOC_INDEX_TABLES = parseIndexTables(doc.text)

  console.log('批 3 独立判据 —— §5.6.1 L / V / G 三路 + 意图→通道映射')
  console.log(`基准文档：${doc.name}`)

  for (const file of walkJs(CORE)) {
    const rel = path.relative(CORE, file)
    try {
      const ns = await import(pathToFileURL(file).href)
      MODULES.push({ file: rel, ns })
    } catch (e) {
      LOAD_ERRORS.push({ file: rel, error: e && e.message })
    }
  }
  for (const k of Object.keys(SEEKERS)) {
    ROLE[k] = findExport(SEEKERS[k])
  }

  // ────────────────────────────────────────────────────────────
  section('S0 文档解析自检（保证期望值真的来自文档，而不是解析器静默吐空）')
  // ────────────────────────────────────────────────────────────
  ok(`S0.1 基准文档是钉死的 ${PINNED_DOC}`, doc.name === PINNED_DOC, `实际 ${doc.name}`)
  ok('S0.2 §5.6.1「意图 → 主通道」解析出 7 行',
    DOC.intents.length === 7, `实际 ${DOC.intents.length} 行：${JSON.stringify(DOC.intents.map((i) => i.label))}`)
  ok('S0.3 意图标签与文档逐字一致',
    eq(DOC.intents.map((i) => i.label), ['时间型', '人物型', '事实型', '事件型', '偏好型', '未完成型', '闲聊']),
    JSON.stringify(DOC.intents.map((i) => i.label)))
  ok('S0.4 六路表解析出 6 行且 id = L,V,G,T,A,P',
    eq(DOC.channels.map((c) => c.id), ['L', 'V', 'G', 'T', 'A', 'P']),
    JSON.stringify(DOC.channels.map((c) => c.id)))
  ok('S0.5 六路权重解析 = {L:1.0,V:1.0,G:0.6,T:0.8,A:0.5,P:1.2}',
    eq(Object.fromEntries(DOC.channels.map((c) => [c.id, c.weight])), { L: 1, V: 1, G: 0.6, T: 0.8, A: 0.5, P: 1.2 }),
    JSON.stringify(DOC.channels.map((c) => [c.id, c.weight])))
  ok('S0.6 §5.6.2 的 rrfK 解析为 60（常数，不可调）', K === 60, `实际 ${K}`)
  ok('S0.7 §5.6.1 解析出「默认 hops=0」与「1 跳强边」',
    DOC.hopsDefault === 0 && DOC.hopsCount === 1, `hopsDefault=${DOC.hopsDefault} hopsCount=${DOC.hopsCount}`)
  ok('S0.8 §5.6.1 解析出边权截断（数值 + 不等号方向）',
    DOC.edgeCutValue !== null && !!DOC.edgeCutOp, `op=${DOC.edgeCutOp} value=${DOC.edgeCutValue}`)
  ok('S0.9 §4.3 解析出三个索引表名',
    DOC_INDEX_TABLES.length === 3 && DOC_INDEX_TABLES.includes('memory_fts')
    && DOC_INDEX_TABLES.includes('memory_fts_tri') && DOC_INDEX_TABLES.includes('memory_gram'),
    JSON.stringify(DOC_INDEX_TABLES))
  ok('S0.10 L 路的实现描述里同时出现 2-gram / trigram / FTS',
    /2-gram/.test(DOC.bm25Impl) && /trigram/i.test(DOC.bm25Impl) && /FTS/.test(DOC.bm25Impl),
    `L 行实现列：${DOC.bm25Impl}`)
  ok('S0.11 V 路的实现描述写明 cosine 与"无 embedding 自动退化"',
    /cosine/i.test(DOC.vectorImpl) && /退化/.test(DOC.vectorImpl), `V 行实现列：${DOC.vectorImpl}`)
  console.log(`   · core 模块载入 ${MODULES.length} 个${LOAD_ERRORS.length ? `，失败 ${LOAD_ERRORS.length} 个：${LOAD_ERRORS.map((e) => `${e.file}(${e.error})`).join('; ')}` : ''}`)

  const six = DOC.channels.map((c) => c.id)
  const docWeights = Object.fromEntries(DOC.channels.map((c) => [c.id, c.weight]))

  // ────────────────────────────────────────────────────────────
  section('S1 意图 → 通道映射（§5.6.1，含"闲聊 → 不检索"）')
  // ────────────────────────────────────────────────────────────
  const intentFn = ROLE.channelsForIntent
  const intentTable = ROLE.intentTable

  ok('S1.1 core 提供意图→通道映射（常量表或 channelsForIntent 函数）',
    !!(intentTable || intentFn),
    `候选导出名都未找到：表 ${SEEKERS.intentTable.join('/')}；函数 ${SEEKERS.channelsForIntent.join('/')}`)

  /** 归一：既支持 [{label,intent,channels,routes}]，也支持 {标签: [通道]} */
  function normIntentTable(v) {
    if (!v) return null
    const arr = Array.isArray(v)
      ? v
      : Object.entries(v).map(([k, val]) => ({ label: k, channels: val }))
    return arr.map((row) => {
      const label = row.label ?? row.intent ?? row.name ?? row.zh ?? row.type ?? row.key
      const ch = row.channels ?? row.routes ?? row.channel ?? row.paths ?? row.main
      let list
      if (Array.isArray(ch)) list = ch.map(String)
      else if (typeof ch === 'string') list = ch.split('+').map((s) => s.trim()).filter(Boolean)
      else list = []
      return { label: label === undefined ? '<undefined>' : String(label), channels: list }
    })
  }

  let implIntents = intentTable ? normIntentTable(intentTable.value) : null
  if (!implIntents && intentFn) {
    implIntents = DOC.intents.map((d) => {
      let r
      try { r = intentFn.value(d.label) } catch (e) { r = { __error: e.message } }
      const list = Array.isArray(r) ? r.map(String)
        : (r && typeof r === 'object' && Array.isArray(r.channels)) ? r.channels.map(String) : []
      return { label: d.label, channels: list }
    })
  }

  if (!implIntents) {
    const why = '实现缺失：既没有意图表常量，channelsForIntent 也不可用'
    fail('S1.2 意图条数与文档一致（7，双向：多一条少一条都红）', why)
    fail('S1.3 意图标签无重复', why)
    fail('S1.4 意图标签集合与文档一致（双向）', why)
    for (const d of DOC.intents) fail(`S1.5[${d.label}] 通道集合与文档一致`, why)
  } else {
    ok('S1.2 意图条数与文档一致（7，双向：多一条少一条都红）',
      implIntents.length === DOC.intents.length,
      `实现 ${implIntents.length} 条：${JSON.stringify(implIntents.map((i) => i.label))}；文档 ${DOC.intents.length} 条`)
    const implLabels = implIntents.map((i) => i.label)
    const dupLabels = implLabels.filter((x, i) => implLabels.indexOf(x) !== i)
    ok('S1.3 意图标签无重复', dupLabels.length === 0, JSON.stringify([...new Set(dupLabels)]))
    sameIdSet('S1.4 意图标签集合与文档一致（双向）', implLabels, DOC.intents.map((i) => i.label))

    for (const d of DOC.intents) {
      const found = implIntents.find((i) => i.label === d.label)
      if (!found) { fail(`S1.5[${d.label}] 通道集合与文档一致`, '实现缺失该意图行'); continue }
      // sameIdSet 已同时校验：元素类型 / 无重复 / 排序后逐元素相等
      sameIdSet(`S1.5[${d.label}] 通道集合与文档一致`, found.channels, d.tokens,
        `文档「${d.tokens.length ? d.tokens.join(' + ') : '不检索'}」→ `)
    }

    // 闲聊：必须是空集，不能是"六路全开"
    const chat = implIntents.find((i) => i.label === '闲聊')
    ok('S1.6 「闲聊 → 不检索」实现为**空**通道集（不得回退成六路全开）',
      !!chat && chat.channels.length === 0, chat ? JSON.stringify(chat.channels) : '缺该行')
    if (intentFn) {
      let r = null
      try { r = intentFn.value('闲聊') } catch (e) { r = `throw: ${e.message}` }
      const asList = Array.isArray(r) ? r
        : (r && typeof r === 'object' && Array.isArray(r.channels)) ? r.channels : null
      ok('S1.7 channelsForIntent("闲聊") 返回空数组', Array.isArray(asList) && asList.length === 0, JSON.stringify(r))
    } else {
      skip('S1.7 channelsForIntent("闲聊") 返回空数组', '实现用常量表而非函数（等价）')
    }
  }

  // 文档自相矛盾点 1：意图表里的 S / E / fact_key / semantic 不在六路表里
  //
  // `[规范]` 这类"文档自己没说清"的点不许由判据发明期望值（不许私自把 S 当成 social 通道）。
  // 判据只要求：实现侧必须把它们**显式声明**在 doc-ambiguities.md（唯一登记的歧义台账），
  // 且声明必须与「意图 / §5.6.1」在同一段上下文里——只出现一个孤零零的字母不算声明。
  const allIntentTokens = [...new Set(DOC.intents.flatMap((i) => i.tokens))]
  const notChannels = allIntentTokens.filter((t) => !six.includes(t))
  const ambText = (() => {
    try { return fs.readFileSync(path.join(CORE, 'doc-ambiguities.md'), 'utf8') } catch { return '' }
  })()
  const declaredNear = (token) => {
    const re = new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    let m
    while ((m = re.exec(ambText))) {
      const w = ambText.slice(Math.max(0, m.index - 300), m.index + 300)
      if (/意图|§5\.6\.1|主通道/.test(w)) return true
    }
    return false
  }
  const undeclared = notChannels.filter((t) => !declaredNear(t))
  ok('S1.8 文档矛盾（意图表出现非六路符号）已在 doc-ambiguities.md 显式登记',
    notChannels.length === 0 || undeclared.length === 0,
    `§5.6.1 意图表出现 ${JSON.stringify(notChannels)}，它们不在六路表 ${JSON.stringify(six)} 里（文档未定义其含义，`
    + `判据不替它决定）；doc-ambiguities.md 里缺少与「意图/§5.6.1」同段的声明：${JSON.stringify(undeclared)}`)

  // 文档自相矛盾点 2：六路里的 V 没有被任何意图路由；而 §12.7 第 7/10 条要求"只有 V 命中"可构造
  const routedChannels = allIntentTokens.filter((t) => six.includes(t))
  const unrouted = six.filter((c) => !routedChannels.includes(c))
  ok('S1.9 文档矛盾（六路中没被任何意图路由的通道）已在 doc-ambiguities.md 显式登记',
    unrouted.length === 0 || unrouted.every(declaredNear),
    `§5.6.1 六路 ${JSON.stringify(six)} 中 ${JSON.stringify(unrouted)} 未被任何意图路由，`
    + '但 §12.7 第 7/10 条要求"只有向量通道命中"的用例可构造 → 必须说明"意图表是**限制**还是**排序**"')

  // 权重：文档 ↔ core 两处（values 字面量 + params 运行期），双向无多余通道
  sameIdSet('S1.10 values.CHANNEL_WEIGHTS 的通道集合 == 文档六路',
    Object.keys(VALUES_CHANNEL_WEIGHTS), six)
  sameIdSet('S1.11 params.memory.scoring.channelWeights 的通道集合 == 文档六路',
    Object.keys(getParam('memory.scoring.channelWeights')), six)
  ok('S1.12 values 权重值与文档逐一相等',
    eq(Object.fromEntries(Object.entries(VALUES_CHANNEL_WEIGHTS)), docWeights),
    `${JSON.stringify(VALUES_CHANNEL_WEIGHTS)} vs ${JSON.stringify(docWeights)}`)
  ok('S1.13 params 权重值与文档逐一相等',
    eq(Object.fromEntries(Object.entries(getParam('memory.scoring.channelWeights'))), docWeights),
    `${JSON.stringify(getParam('memory.scoring.channelWeights'))} vs ${JSON.stringify(docWeights)}`)
  ok('S1.14 权重表在 core 的冻结视图里不可改写（§5.6.1 权重不得被运行期就地改写）',
    Object.isFrozen(CONST_CHANNEL_WEIGHTS) && eq(CONST_CHANNEL_WEIGHTS, docWeights),
    `Object.isFrozen(constants.CHANNEL_WEIGHTS)=${Object.isFrozen(CONST_CHANNEL_WEIGHTS)} 内容=${JSON.stringify(CONST_CHANNEL_WEIGHTS)}`)

  // ────────────────────────────────────────────────────────────
  section('S2 L 词法通道：BM25（2-gram + trigram + FTS 三索引）')
  // ────────────────────────────────────────────────────────────
  const lex = ROLE.lexical

  // 2.1 三索引表存在（名字来自 §4.3），且没有多余的"索引表"
  {
    const db = newDb()
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    for (const t of DOC_INDEX_TABLES) {
      ok(`S2.1 索引表 ${t} 存在（§4.3）`, rows.includes(t), `实际表：${rows.filter((n) => /memory_/.test(n)).join(',')}`)
    }
    // FTS5 的影子表（_data/_idx/_content/_docsize/_config/_segdir/_segments/_stat）不算
    const base = (n) => n.replace(/_(data|idx|content|docsize|config|segdir|segments|stat)$/, '')
    const indexish = [...new Set(rows.filter((n) => /^memory_(fts|fts_tri|gram)/.test(n)).map(base))]
    sameIdSet('S2.2 没有多余的索引表（双向：多一个索引就红）', indexish, DOC_INDEX_TABLES)
    db.close()
  }

  // 2.3 对照：2 字符中文在 unicode61 / trigram 上都不命中 —— 保证"2-gram 探针"有鉴别力
  {
    const db = newDb()
    mem(db, 'probe_a', { gist: '我喜欢喝咖啡聊天' })
    ftsIn(db, 'probe_a', '我喜欢喝咖啡聊天')
    triIn(db, 'probe_a', '我喜欢喝咖啡聊天')
    const c1 = db.prepare('SELECT count(*) AS c FROM memory_fts WHERE memory_fts MATCH ?').get('咖啡').c
    const c2 = db.prepare('SELECT count(*) AS c FROM memory_fts_tri WHERE memory_fts_tri MATCH ?').get('咖啡').c
    ok('S2.3 对照：2 字符中文查询在 memory_fts(unicode61) 与 memory_fts_tri(trigram) 上都不命中',
      c1 === 0 && c2 === 0,
      `unicode61=${c1} trigram=${c2}（若某天变了，S2.7 的 2-gram 探针就失去鉴别力，必须复核）`)
    db.close()
  }

  // 2.4~2.6 三个"只 seed 一个索引"的探针：证明三个索引都被真正使用（不是只建不用）
  {
    const cases = [
      ['S2.4 只写 memory_fts_tri（trigram）→ L 必须命中', (db) => triIn(db, 'only_tri', '周末去公园散步')],
      ['S2.5 只写 memory_gram（2-gram）→ L 必须命中', (db) => gramIn(db, 'only_gram', '公园', 2)],
      ['S2.6 只写 memory_fts（unicode61，英文 token）→ L 必须命中', (db) => ftsIn(db, 'only_fts', 'coffee beans')],
    ]
    // 3 字符中文子串『公园散』只可能由 trigram 命中；2 字符『公园』只可能由 2-gram 命中；英文 token 只可能由 unicode61 命中
    const queries = ['公园散', '公园', 'coffee']
    const ids = ['only_tri', 'only_gram', 'only_fts']
    for (let i = 0; i < cases.length; i += 1) {
      const [name, seed] = cases[i]
      const db = newDb()
      mem(db, ids[i], { gist: '周末去公园散步' })
      seed(db)
      if (!lex) { fail(name, `实现缺失：core 未导出 ${SEEKERS.lexical.join('/')}`); db.close(); continue }
      let r
      try { r = await lex.value({ db, query: queries[i], q: queries[i], text: queries[i], limit: 10, topK: 10 }) }
      catch (e) { r = { __throw: e.message } }
      const hits = r && r.__throw ? null : unwrapHits(r)
      ok(name, Array.isArray(hits) && hits.map(hitId).includes(ids[i]),
        r && r.__throw ? `抛出 ${r.__throw}` : `返回 ${JSON.stringify(hits && hits.map(hitId))}`)
      db.close()
    }
  }

  // 2.7/2.8 中文 2-gram / 3-gram 各能命中
  {
    const db = newDb()
    mem(db, 'zh_2', { gist: '我喜欢喝咖啡聊天' })
    ftsIn(db, 'zh_2', '我喜欢喝咖啡聊天'); triIn(db, 'zh_2', '我喜欢喝咖啡聊天')
    for (const g of ['我喜', '喜欢', '欢喝', '喝咖', '咖啡', '啡聊', '聊天']) gramIn(db, 'zh_2', g, 0)

    if (!lex) {
      fail('S2.7 中文 2-gram 查询（2 字符）命中（只能走 2-gram 索引，见 S2.3 对照）', '实现缺失：core 未导出 lexicalChannel')
      fail('S2.8 中文 3-gram 查询（3 字符）命中（trigram 索引）', '实现缺失：core 未导出 lexicalChannel')
    } else {
      const run = async (q) => {
        try { return await lex.value({ db, query: q, q, text: q, limit: 10, topK: 10 }) }
        catch (e) { return { __throw: e.message } }
      }
      const r2 = await run('咖啡')
      const h2 = r2 && r2.__throw ? null : unwrapHits(r2)
      ok('S2.7 中文 2-gram 查询（2 字符）命中（只能走 2-gram 索引，见 S2.3 对照）',
        Array.isArray(h2) && h2.map(hitId).includes('zh_2'), JSON.stringify(r2))
      const r3 = await run('喝咖啡')
      const h3 = r3 && r3.__throw ? null : unwrapHits(r3)
      ok('S2.8 中文 3-gram 查询（3 字符）命中（trigram 索引）',
        Array.isArray(h3) && h3.map(hitId).includes('zh_2'), JSON.stringify(r3))
    }
    db.close()
  }

  // 2.9~2.13 排序必须来自 BM25 相关度（不是插入顺序、不是 id 顺序）
  {
    const FILLER = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon'
    const db = newDb()
    // id 刻意让"字典序"与 BM25 期望**完全相反**（a_* 是差文档、z_* 是好文档）
    const zTf3 = 'coffee coffee coffee beans one two three'   // tf=3 / 长度 7（好）
    const aTf1 = 'coffee beans one two three four five'       // tf=1 / 长度 7（差：同长度但词频低）
    const zShort = 'coffee'                                   // tf=1 / 长度 1（好：短文档）
    const aLong = `coffee ${FILLER}`                          // tf=1 / 长度很长（差：长度归一化惩罚）
    const fixture = [['z_tf3', zTf3], ['a_tf1', aTf1], ['z_short', zShort], ['a_long', aLong]]
    for (const [id, t] of fixture) mem(db, id, { gist: t })
    // 插入顺序故意与期望相反：a_long → z_short → a_tf1 → z_tf3
    for (const [id, t] of [['a_long', aLong], ['z_short', zShort], ['a_tf1', aTf1], ['z_tf3', zTf3]]) ftsIn(db, id, t)
    const INSERT_ORDER = ['a_long', 'z_short', 'a_tf1', 'z_tf3']
    const ID_ORDER = [...fixture.map(([id]) => id)].sort()
    if (!lex) {
      for (const n of ['S2.9 BM25 单调性：同长度下词频更高者排在前（z_tf3 在 a_tf1 前）',
        'S2.10 BM25 单调性：同词频下文档更短者排在前（z_short 在 a_long 前，长度归一化 b>0）',
        'S2.11 排序既不是插入顺序也不是 id 顺序',
        'S2.12 hit.score 全是有限数值（§5.6.2 R23 规则 3）',
        'S2.13 分数序列与排序一致（允许升/降两种方向，但必须单调）']) fail(n, '实现缺失：core 未导出 lexicalChannel')
    } else {
      let r
      try { r = await lex.value({ db, query: 'coffee', q: 'coffee', limit: 10, topK: 10 }) }
      catch (e) { r = { __throw: e.message } }
      const hits = r && r.__throw ? null : unwrapHits(r)
      const ids = Array.isArray(hits) ? hits.map(hitId) : []
      ok('S2.9 BM25 单调性：同长度下词频更高者排在前（z_tf3 在 a_tf1 前）',
        ids.includes('z_tf3') && ids.includes('a_tf1') && ids.indexOf('z_tf3') < ids.indexOf('a_tf1'), JSON.stringify(ids))
      ok('S2.10 BM25 单调性：同词频下文档更短者排在前（z_short 在 a_long 前，长度归一化 b>0）',
        ids.includes('z_short') && ids.includes('a_long') && ids.indexOf('z_short') < ids.indexOf('a_long'), JSON.stringify(ids))
      ok('S2.11 排序既不是插入顺序也不是 id 顺序',
        !eq(ids, INSERT_ORDER) && !eq(ids, ID_ORDER), JSON.stringify(ids))
      const scores = Array.isArray(hits) ? hits.map(hitScore) : []
      const finite = scores.filter((s) => Number.isFinite(s))
      const monoUp = finite.every((s, i) => i === 0 || s >= finite[i - 1])
      const monoDown = finite.every((s, i) => i === 0 || s <= finite[i - 1])
      ok('S2.12 hit.score 全是有限数值（§5.6.2 R23 规则 3）', finite.length === scores.length && scores.length > 0,
        JSON.stringify(scores))
      ok('S2.13 分数序列与排序一致（允许升/降两种方向，但必须单调）', monoUp || monoDown, JSON.stringify(scores))
      skip('S2.14 与纯 FTS5 bm25 序完全一致',
        '§5.6.1 只说"2-gram + trigram + FTS 三索引"，**未定义三路如何合成一个 L 排序** → 只断言 BM25 的单调性质')
    }
    db.close()
  }

  // 2.15~2.19 空查询 / 无命中 / 数组契约 / hit 键集
  {
    const db = newDb()
    mem(db, 'e1', { gist: 'coffee beans' }); ftsIn(db, 'e1', 'coffee beans')
    if (!lex) {
      for (const n of ['S2.15 空查询 → 空数组且不抛', 'S2.16 空白查询 → 空数组且不抛',
        'S2.17 纯标点查询 → 空数组且不抛', 'S2.17b 纯停用词查询不抛且返回数组',
        'S2.17c 无命中查询 → []，且**对照**：有命中时非空（防恒空实现）',
        'S2.18 limit 生效（limit=1 → 至多 1 条）', 'S2.18b 返回数组元素 id 为非空字符串',
        'S2.18c 返回数组无重复 id',
        'S2.19 hit 对象的键 ⊆ PRAGMA(memories) ∪ camelCase ∪ 冻结别名表 ∪ 已声明 hit 字段']) {
        fail(n, '实现缺失：lexicalChannel 未导出')
      }
    } else {
      const run = async (q, limit = 10) => {
        try { return { value: await lex.value({ db, query: q, q, text: q, limit, topK: limit }) } }
        catch (e) { return { error: e.message } }
      }
      const r1 = await run('')
      ok('S2.15 空查询 → 空数组且不抛', !r1.error && Array.isArray(unwrapHits(r1.value)) && unwrapHits(r1.value).length === 0,
        r1.error ? `抛出 ${r1.error}` : JSON.stringify(r1.value))
      const r2 = await run('   ')
      ok('S2.16 空白查询 → 空数组且不抛', !r2.error && Array.isArray(unwrapHits(r2.value)) && unwrapHits(r2.value).length === 0,
        r2.error ? `抛出 ${r2.error}` : JSON.stringify(r2.value))
      const r2b = await run('，。！？；')
      ok('S2.17 纯标点查询 → 空数组且不抛', !r2b.error && Array.isArray(unwrapHits(r2b.value)) && unwrapHits(r2b.value).length === 0,
        r2b.error ? `抛出 ${r2b.error}` : JSON.stringify(r2b.value))
      // 纯停用词：文档无停用词表 → 不发明期望值，只要求"不抛 + 返回数组"
      const r2c = await run('的 了 是')
      skip('S2.17b 纯停用词查询 → 空结果',
        '文档未给停用词表（§5.6.1 未定义）→ 只断言不抛且返回数组；若要空结果，实现须在 core 显式声明停用词表')
      ok('S2.17b 纯停用词查询不抛且返回数组', !r2c.error && Array.isArray(unwrapHits(r2c.value)),
        r2c.error ? `抛出 ${r2c.error}` : JSON.stringify(r2c.value))

      // 无命中：对照（同一函数、同一库，命中查询必须非空）——防"恒空"实现骗过空查询断言
      const rN = await run('zzz_no_such_token_qq')
      const rHit = await run('coffee')
      ok('S2.17c 无命中查询 → []，且**对照**：有命中时非空（防恒空实现）',
        !rN.error && Array.isArray(unwrapHits(rN.value)) && unwrapHits(rN.value).length === 0
        && !rHit.error && Array.isArray(unwrapHits(rHit.value)) && unwrapHits(rHit.value).length > 0,
        `无命中=${JSON.stringify(rN.value)} 有命中=${JSON.stringify(rHit.value)}`)

      const rL = await run('coffee', 1)
      const hl = unwrapHits(rL.value) || []
      ok('S2.18 limit 生效（limit=1 → 至多 1 条）', hl.length <= 1, `实际 ${hl.length} 条`)
      const ids = hl.map(hitId)
      ok('S2.18b 返回数组元素 id 为非空字符串', ids.every((x) => typeof x === 'string' && x.length > 0), JSON.stringify(ids))
      const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
      ok('S2.18c 返回数组无重复 id', dup.length === 0, JSON.stringify(dup))

      // 键集：从 PRAGMA 反推允许集，不写白名单
      const cols = db.prepare("PRAGMA table_info('memories')").all().map((r) => r.name)
      const camel = (c) => c.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase())
      const allowed = new Set([...cols, ...cols.map(camel), ...Object.keys(VIEW_ALIAS)])
      const declared = ROLE.hitFields ? (Array.isArray(ROLE.hitFields.value) ? ROLE.hitFields.value.map(String) : []) : null
      if (declared) for (const f of declared) allowed.add(f)
      const extraKeys = new Set()
      for (const h of hl) {
        if (!h || typeof h !== 'object') continue
        for (const k of Object.keys(h)) if (!allowed.has(k)) extraKeys.add(k)
      }
      ok('S2.19 hit 对象的键 ⊆ PRAGMA(memories) ∪ camelCase ∪ 冻结别名表 ∪ 已声明 hit 字段',
        extraKeys.size === 0,
        `多出的键 ${JSON.stringify([...extraKeys])}；允许集来自 PRAGMA（${cols.length} 列）+ camelCase + VIEW_ALIAS(${Object.keys(VIEW_ALIAS).length})`
        + (declared ? ` + CHANNEL_HIT_FIELDS(${declared.length})` : '（未导出 CHANNEL_HIT_FIELDS，故只允许 DB 列/别名）'))
    }
    db.close()
  }

  // 冻结别名表本身（长度 / 内容 / Object.isFrozen）
  ok('S2.20 VIEW_ALIAS 是冻结的且内容恰为 {type:"memory_type"}',
    Object.isFrozen(VIEW_ALIAS) && eq(VIEW_ALIAS, { type: 'memory_type' }) && Object.keys(VIEW_ALIAS).length === 1,
    `frozen=${Object.isFrozen(VIEW_ALIAS)} 内容=${JSON.stringify(VIEW_ALIAS)}`)

  // 2.21/2.21b limit 必须在"命中数远大于 limit"时真正截断（且不得恒返回 limit 条）
  {
    const db = newDb()
    for (let i = 0; i < 8; i += 1) {
      mem(db, `many_${i}`, { gist: 'coffee beans' })
      ftsIn(db, `many_${i}`, 'coffee beans')
    }
    if (!lex) {
      fail('S2.21 命中 8 条时 limit=3 只返回 3 条（截断真的生效）', '实现缺失：lexicalChannel 未导出')
      fail('S2.21b 对照：limit=99 时返回全部 8 条（防"恒返回 3 条"的假实现）', '实现缺失：lexicalChannel 未导出')
    } else {
      const run = async (limit) => {
        try { return await lex.value({ db, query: 'coffee', q: 'coffee', limit, topK: limit }) }
        catch (e) { return { __throw: e.message } }
      }
      const r3 = await run(3)
      const h3 = r3 && r3.__throw ? null : unwrapHits(r3)
      ok('S2.21 命中 8 条时 limit=3 只返回 3 条（截断真的生效）',
        Array.isArray(h3) && h3.length === 3, JSON.stringify(h3 && h3.map(hitId)))
      const r99 = await run(99)
      const h99 = r99 && r99.__throw ? null : unwrapHits(r99)
      ok('S2.21b 对照：limit=99 时返回全部 8 条（防"恒返回 3 条"的假实现）',
        Array.isArray(h99) && h99.length === 8, JSON.stringify(h99 && h99.map(hitId)))
    }
    db.close()
  }

  // ────────────────────────────────────────────────────────────
  section('S3 V 向量通道：cosine top-k，无 embedding 必须"退化退出"（不是按 0 分参与）')
  // ────────────────────────────────────────────────────────────
  const vec = ROLE.vector
  const V_ITEMS = [
    // id 顺序故意与期望名次**相反**；插入顺序也故意不同
    { id: 'q_fourth', embedding: [-1, 0] },        // cos = -1
    { id: 'a_third', embedding: [0, 1] },          // cos = 0（真实向量，必须保留）
    { id: 'no_vec_null', embedding: null },        // 无 embedding → 必须退出
    { id: 'm_second', embedding: [1, 1] },         // cos = 0.7071
    { id: 'no_vec_undef' },                        // 无 embedding 字段 → 必须退出
    { id: 'z_first', embedding: [1, 0] },          // cos = 1
  ]
  const EXPECT_V_ORDER = ['z_first', 'm_second', 'a_third', 'q_fourth']

  if (!vec) {
    const why = `实现缺失：core 未导出 ${SEEKERS.vector.join('/')}`
    for (const n of ['S3.1 有向量时按余弦相似度降序（顺序逐元素相等）', 'S3.2 分数 ≈ 余弦值（容差 1e-6）',
      'S3.3 分数在 [-1,1]（cosine 而非点积）',
      'S3.4 无 embedding 的候选必须"退化退出"（不得以 0 分出现在结果里）',
      'S3.5 对照（守卫不该触发）：真实存在且余弦恰为 0 的候选**必须**保留',
      'S3.6 对照（守卫不该触发）：余弦为负的候选**必须**保留',
      'S3.7 结果无重复 id / 元素类型正确',
      'S3.8 limit 生效（limit=2 → 2 条，且是 top-2）',
      'S3.9 全部候选都无 embedding → 通道退化（enabled=false 或返回空数组，且不抛）']) fail(n, why)
  } else {
    const callV = async (args) => {
      try { return { value: await vec.value(args) } } catch (e) { return { error: e.message } }
    }
    const r = await callV({
      queryEmbedding: [1, 0], queryVector: [1, 0], vector: [1, 0], query: [1, 0],
      items: V_ITEMS, candidates: V_ITEMS, embeddings: V_ITEMS, limit: 10, topK: 10,
    })
    const hits = r.error ? null : unwrapHits(r.value)
    const ids = Array.isArray(hits) ? hits.map(hitId) : []
    if (r.error) fail('S3.1 有向量时按余弦相似度降序（顺序逐元素相等）', `抛出 ${r.error}`)
    else exactOrder('S3.1 有向量时按余弦相似度降序（顺序逐元素相等）', ids, EXPECT_V_ORDER)

    const scoreOf = (id) => {
      const h = (hits || []).find((x) => hitId(x) === id)
      return h === undefined ? NaN : hitScore(h)
    }
    const s = EXPECT_V_ORDER.map(scoreOf)
    const cos = [1, Math.SQRT1_2, 0, -1]
    ok('S3.2 分数 ≈ 余弦值（容差 1e-6）',
      s.every((v, i) => Number.isFinite(v) && Math.abs(v - cos[i]) < 1e-6),
      `实际 ${JSON.stringify(s)} 期望 ${JSON.stringify(cos.map((x) => Number(x.toFixed(6))))}`)
    ok('S3.3 分数在 [-1,1]（cosine 而非点积）', s.every((v) => Math.abs(v) <= 1 + 1e-9), JSON.stringify(s))

    ok('S3.4 无 embedding 的候选必须"退化退出"（不得以 0 分出现在结果里）',
      !ids.includes('no_vec_null') && !ids.includes('no_vec_undef'),
      `结果里出现了缺 embedding 的候选：${JSON.stringify(ids.filter((x) => String(x).startsWith('no_vec')))}`)
    ok('S3.5 对照（守卫不该触发）：真实存在且余弦恰为 0 的候选**必须**保留',
      ids.includes('a_third'), '若被丢弃，说明实现按"分数低"过滤而不是按"缺数据"退化 → 与 §5.6.2 冲突')
    ok('S3.6 对照（守卫不该触发）：余弦为负的候选**必须**保留', ids.includes('q_fourth'), JSON.stringify(ids))

    const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
    ok('S3.7 结果无重复 id / 元素类型正确',
      dup.length === 0 && ids.every((x) => typeof x === 'string'), `dup=${JSON.stringify(dup)} ids=${JSON.stringify(ids)}`)
    const rl = await callV({
      queryEmbedding: [1, 0], queryVector: [1, 0], vector: [1, 0], query: [1, 0],
      items: V_ITEMS, candidates: V_ITEMS, embeddings: V_ITEMS, limit: 2, topK: 2,
    })
    const hl = unwrapHits(rl.value) || []
    ok('S3.8 limit 生效（limit=2 → 2 条，且是 top-2）',
      hl.length === 2 && eq(hl.map(hitId).slice(0, 2), ['z_first', 'm_second']), JSON.stringify(hl.map(hitId)))

    // 全部无 embedding → 退化
    const none = V_ITEMS.map((x) => ({ id: x.id, embedding: null }))
    const rd = await callV({ queryEmbedding: [1, 0], queryVector: [1, 0], items: none, candidates: none, embeddings: none, limit: 10, topK: 10 })
    const dh = rd.error ? null : unwrapHits(rd.value)
    const degradedFlag = rd.value && typeof rd.value === 'object' && rd.value.enabled === false
    ok('S3.9 全部候选都无 embedding → 通道退化（enabled=false 或返回空数组，且不抛）',
      !rd.error && (degradedFlag || (Array.isArray(dh) && dh.length === 0)),
      rd.error ? `抛出 ${rd.error}` : JSON.stringify(rd.value))
  }

  // 3.10~3.14 退化后 **不计入 enabled**，W_max 随之变小（§5.6.2 ③ + "通道开关"段）
  {
    const runner = ROLE.runner
    if (!runner) {
      const why = `实现缺失：core 未导出 ${SEEKERS.runner.join('/')}`
      for (const n of ['S3.10 无 embedding 时 V 不在 enabled 里（退化 = 从 ② 的求和里剔除）',
        'S3.11 对照（守卫不该触发）：有 embedding 时 V 在 enabled 里',
        'S3.12 退化使 W_max 变小，且差值恰为 w_V/(k+1)（k、w 均取自文档）',
        'S3.13 有 embedding 时（L+V）W_max == (w_L+w_V)/(k+1)，不是六路全开值',
        'S3.14 退化的 W_max 等于只用 L 的 W_max（不是按 0 分参与）']) fail(n, why)
    } else {
      const db = newDb()
      mem(db, 'lv1', { gist: 'coffee beans' }); ftsIn(db, 'lv1', 'coffee beans')
      const runR = async (extra) => {
        try {
          return { value: await runner.value({ db, query: 'coffee', channels: ['L', 'V'], enabled: ['L', 'V'], limit: 5, topK: 5, ...extra }) }
        } catch (e) { return { error: e.message } }
      }
      const noEmb = await runR({ embeddings: null, items: [{ id: 'lv1', embedding: null }] })
      const withEmb = await runR({
        embeddings: [{ id: 'lv1', embedding: [1, 0] }], items: [{ id: 'lv1', embedding: [1, 0] }],
        queryEmbedding: [1, 0], queryVector: [1, 0],
      })
      const nNo = noEmb.error ? null : reportAnswerShape(noEmb.value)
      const nYes = withEmb.error ? null : reportAnswerShape(withEmb.value)

      ok('S3.10 无 embedding 时 V 不在 enabled 里（退化 = 从 ② 的求和里剔除）',
        !!nNo && Array.isArray(nNo.enabled) && !nNo.enabled.includes('V'),
        noEmb.error ? `抛出 ${noEmb.error}` : JSON.stringify(nNo && nNo.enabled))
      ok('S3.11 对照（守卫不该触发）：有 embedding 时 V 在 enabled 里',
        !!nYes && Array.isArray(nYes.enabled) && nYes.enabled.includes('V'),
        withEmb.error ? `抛出 ${withEmb.error}` : JSON.stringify(nYes && nYes.enabled))

      const wV = docWeights.V
      const expectDelta = wV / (K + 1)
      if (nNo && nYes && Array.isArray(nNo.enabled) && Array.isArray(nYes.enabled)) {
        const wNo = wMax(nNo.enabled, docWeights, K)
        const wYes = wMax(nYes.enabled, docWeights, K)
        ok('S3.12 退化使 W_max 变小，且差值恰为 w_V/(k+1)（k、w 均取自文档）',
          Math.abs((wYes - wNo) - expectDelta) < 1e-12,
          `W_max(有V)=${wYes} W_max(无V)=${wNo} 差=${wYes - wNo} 期望=${expectDelta}`)
        ok('S3.13 有 embedding 时（L+V）W_max == (w_L+w_V)/(k+1)，不是六路全开值',
          Math.abs(wYes - (docWeights.L + wV) / (K + 1)) < 1e-12,
          `实际 ${wYes} 期望 ${(docWeights.L + wV) / (K + 1)}`)
        ok('S3.14 退化的 W_max 等于只用 L 的 W_max（不是按 0 分参与）',
          Math.abs(wNo - docWeights.L / (K + 1)) < 1e-12, `实际 ${wNo}`)
      } else {
        for (const n of ['S3.12 退化使 W_max 变小，且差值恰为 w_V/(k+1)（k、w 均取自文档）',
          'S3.13 有 embedding 时（L+V）W_max == (w_L+w_V)/(k+1)，不是六路全开值',
          'S3.14 退化的 W_max 等于只用 L 的 W_max（不是按 0 分参与）']) fail(n, '报告形态不可识别，无法取 enabled')
      }
      db.close()
    }
  }

  // 3.15~3.18 混合候选 + 分母不被稀释
  //
  // 负例支（只做正向用例的话，"多给"的实现全能过）：
  //   §5.6.2「通道开关」原话："V 无 embedding 时自动退化并从 ② 的求和里剔除
  //   （**不是按 0 分参与，否则会稀释其他通道**）"
  // 所以必须同时断言两件事：
  //   ① 缺 embedding 的候选**不进 hits**（不是 score=0 挂在那儿）
  //   ② 它们也不进 `W_max` 分母 —— 即使 `queryVector` 存在，只要没有候选带 embedding，V 就得剔除
  {
    const runner = ROLE.runner
    const MIX = [
      { id: 'v_has', embedding: [1, 0] },    // cos = 1
      { id: 'v_missing' },                   // 无 embedding 字段 → 必须缺席
      { id: 'v_zero', embedding: [0, 1] },   // cos = 0（真实向量）→ 必须在场
      { id: 'v_empty', embedding: [] },      // 空向量（数据缺失）→ 必须缺席
    ]
    if (!runner) {
      const why = `实现缺失：core 未导出 ${SEEKERS.runner.join('/')}`
      for (const n of ['S3.15 混合场景：缺 embedding 的候选缺席（不是 score=0 出现在 hits 里）',
        'S3.15b 混合场景对照：cos=0 的真实向量在场且 score 恰为 0',
        'S3.16 queryVector 存在但候选全无 embedding → V 必须退化（不在 enabled 里）',
        'S3.16b 退化时 W_max == w_L/(k+1)（V 的权重没被稀释进分母）',
        'S3.17 对照：候选都有 embedding → V 在 enabled 里且 W_max == (w_L+w_V)/(k+1)',
        'S3.18 分母与"缺 embedding 的候选个数"无关（删掉它们，W_max 不变）']) fail(n, why)
    } else {
      const db = newDb()
      mem(db, 'lv1', { gist: 'coffee beans' }); ftsIn(db, 'lv1', 'coffee beans')
      const runR = async (extra) => {
        try {
          return { value: await runner.value({ db, query: 'coffee', channels: ['L', 'V'], limit: 5, topK: 5, ...extra }) }
        } catch (e) { return { error: e.message } }
      }

      // ① 混合场景（只开 V，避免 L 的命中混进来）
      const mix = await runR({ channels: ['V'], items: MIX, candidates: MIX, queryVector: [1, 0], queryEmbedding: [1, 0] })
      const mV = mix.error ? null : normalizeReport(mix.value)
      const vHits = mV && mV.channels.V ? mV.channels.V.hits : []
      const vIds = vHits.map(hitId)
      const zeroHit = vHits.find((h) => hitId(h) === 'v_zero')
      ok('S3.15 混合场景：缺 embedding 的候选缺席（不是 score=0 出现在 hits 里）',
        !mix.error && !vIds.includes('v_missing') && !vIds.includes('v_empty'),
        mix.error ? `抛出 ${mix.error}` : JSON.stringify(vIds))
      ok('S3.15b 混合场景对照：cos=0 的真实向量在场且 score 恰为 0',
        !!zeroHit && Math.abs(hitScore(zeroHit)) < 1e-9,
        zeroHit ? `score=${hitScore(zeroHit)}` : `结果里没有 v_zero：${JSON.stringify(vIds)}`)

      // ② queryVector 在、候选全无 embedding → V 必须退化（这是"按 0 分参与"最隐蔽的形态）
      const allMissing = await runR({
        items: [{ id: 'lv1', embedding: null }, { id: 'lv2' }],
        embeddings: [{ id: 'lv1', embedding: null }],
        queryVector: [1, 0], queryEmbedding: [1, 0],
      })
      const mAll = allMissing.error ? null : normalizeReport(allMissing.value)
      ok('S3.16 queryVector 存在但候选全无 embedding → V 必须退化（不在 enabled 里）',
        !!mAll && !mAll.enabled.includes('V'),
        allMissing.error ? `抛出 ${allMissing.error}` : JSON.stringify(mAll && mAll.enabled))

      const wV = docWeights.V
      if (mAll) {
        const wm = wMax(mAll.enabled, docWeights, K)
        ok('S3.16b 退化时 W_max == w_L/(k+1)（V 的权重没被稀释进分母）',
          Math.abs(wm - docWeights.L / (K + 1)) < 1e-12,
          `W_max=${wm} 期望 ${docWeights.L / (K + 1)}（若等于 ${(docWeights.L + wV) / (K + 1)} 说明 V 按 0 分参与）`)
      } else {
        fail('S3.16b 退化时 W_max == w_L/(k+1)（V 的权重没被稀释进分母）', '报告形态不可识别')
      }

      // ③ 对照：候选都有 embedding → V 在 enabled 里，分母含 V
      const allHave = await runR({
        items: [{ id: 'lv1', embedding: [1, 0] }, { id: 'lv2', embedding: [0, 1] }],
        queryVector: [1, 0], queryEmbedding: [1, 0],
      })
      const mYes = allHave.error ? null : normalizeReport(allHave.value)
      ok('S3.17 对照：候选都有 embedding → V 在 enabled 里且 W_max == (w_L+w_V)/(k+1)',
        !!mYes && mYes.enabled.includes('V')
        && Math.abs(wMax(mYes.enabled, docWeights, K) - (docWeights.L + wV) / (K + 1)) < 1e-12,
        allHave.error ? `抛出 ${allHave.error}` : JSON.stringify(mYes && mYes.enabled))

      // ④ 分母与"缺 embedding 的候选个数"无关
      const mixed = await runR({
        items: [{ id: 'lv1', embedding: [1, 0] }, { id: 'lv2' }, { id: 'lv3' }],
        queryVector: [1, 0], queryEmbedding: [1, 0],
      })
      const cleaned = await runR({
        items: [{ id: 'lv1', embedding: [1, 0] }],
        queryVector: [1, 0], queryEmbedding: [1, 0],
      })
      const mMix = mixed.error ? null : normalizeReport(mixed.value)
      const mClean = cleaned.error ? null : normalizeReport(cleaned.value)
      ok('S3.18 分母与"缺 embedding 的候选个数"无关（删掉它们，W_max 不变）',
        !!mMix && !!mClean
        && Math.abs(wMax(mMix.enabled, docWeights, K) - wMax(mClean.enabled, docWeights, K)) < 1e-12,
        `混合=${mMix && wMax(mMix.enabled, docWeights, K)} 去掉后=${mClean && wMax(mClean.enabled, docWeights, K)}`)
      db.close()
    }
  }

  // ────────────────────────────────────────────────────────────
  section('S4 G 图通道：1 跳强边、边权截断、默认 hops=0 关闭、边来自 memory_relations')
  // ────────────────────────────────────────────────────────────
  const graph = ROLE.graph

  ok('S4.1 默认 graphHops=0（§11 params）', Number(getParam('memory.retrieval').graphHops) === DOC.hopsDefault,
    `params=${getParam('memory.retrieval').graphHops} 文档=${DOC.hopsDefault}`)
  ok('S4.2 默认 graphHops=0（§5.6.2 values 字面量）', Number(ADMIT.graphHops) === DOC.hopsDefault,
    `values.ADMIT.graphHops=${ADMIT.graphHops} 文档=${DOC.hopsDefault}`)

  {
    const hits = DOC.edgeCutValue === null ? [] : findEdgeCutoff(DOC.edgeCutValue)
    ok(`S4.3 图边权下限 ${DOC.edgeCutValue} 住在 core（§11 未登记该参数，不能只放 params）`,
      hits.length > 0,
      `未在 core 任何模块的导出里找到数值 ${DOC.edgeCutValue} 且名字含 graph/edge/weight 的常量`
      + `（试过 ${MODULES.length} 个模块）。命中：${JSON.stringify(hits)}`)
    skip('S4.4 边权下限是否只有一处定义',
      '文档未规定常量的物理位置（只规定了值）；多处出现不判红，但需人工确认同源')
  }

  const G_FIX = (db) => {
    for (const id of ['g_seed', 'g_n1', 'g_n2', 'g_n3', 'g_2hop', 'g_src_only']) mem(db, id, { gist: id })
    relIn(db, 'r1', 'g_seed', 'g_n1', 0.9)
    relIn(db, 'r2', 'g_seed', 'g_n2', DOC.edgeCutValue)          // 恰等于阈值 → 文档写法是 "w < θ 截断"，故必须保留
    relIn(db, 'r3', 'g_seed', 'g_n3', DOC.edgeCutValue - 0.01)   // 低于阈值 → 截断
    relIn(db, 'r4', 'g_n1', 'g_2hop', 0.9)                       // 2 跳
    // 对照：只在别的表里建立"关系"，不得被当作图边
    db.prepare('INSERT INTO memory_sources (id, memory_id, created_at) VALUES (?,?,?)').run('ms1', 'g_seed', '2026-01-01T00:00:00.000Z')
    db.prepare('INSERT INTO memory_sources (id, memory_id, created_at) VALUES (?,?,?)').run('ms2', 'g_src_only', '2026-01-01T00:00:00.000Z')
    db.prepare('INSERT INTO facts (fact_key, value, memory_id, updated_at) VALUES (?,?,?,?)').run('fk_demo', 'v', 'g_seed', '2026-01-01T00:00:00.000Z')
  }

  if (!graph) {
    const why = `实现缺失：core 未导出 ${SEEKERS.graph.join('/')}`
    for (const n of ['S4.5 hops=0（默认）→ 该通道不产出任何候选',
      'S4.6 hops=1 → 只返回 1 跳强边邻居（集合精确，排除 seed 自身与 2 跳）',
      'S4.7 2 跳候选不得出现（§5.6.1 定义 G 只有「1 跳强边」）',
      'S4.8 边权边界按文档字面：w<0.35 截断 → 0.35 保留、0.34 截断',
      'S4.9 关系边只来自 memory_relations（对照：memory_sources / facts 里的连线不产生候选）',
      'S4.10 hops=2 时也不得出现 2 跳候选（或必须显式拒绝 / 声明）',
      'S4.11 重复边（同一 from→to 两条）不得产生重复 id',
      'S4.12 更强边先出（通道身份是"产排名"，G 的唯一排序键是边权）',
      'S4.13 空 seeds → 空结果且不抛',
      'S4.17 同一目标有多条边时必须取最大边权（弱边在后插入也不得覆盖强边）',
      'S4.17b 对照：只有弱边的目标仍是 0.4（不是恒返回 0.9 这种常量）',
      'S4.18 自环（seed → seed）不得产生候选（1 跳 = 距离恰好 1）']) fail(n, why)
  } else {
    const dbg = newDb()
    G_FIX(dbg)
    const callG = async (args) => {
      try { return { value: await graph.value({ db: dbg, seeds: ['g_seed'], seedIds: ['g_seed'], ids: ['g_seed'], limit: 10, topK: 10, ...args }) } }
      catch (e) { return { error: e.message } }
    }
    const r0 = await callG({ hops: 0, graphHops: 0 })
    const h0 = r0.error ? null : unwrapHits(r0.value)
    ok('S4.5 hops=0（默认）→ 该通道不产出任何候选',
      !r0.error && Array.isArray(h0) && h0.length === 0,
      r0.error ? `抛出 ${r0.error}` : JSON.stringify(h0 && h0.map(hitId)))

    const r1 = await callG({ hops: 1, graphHops: 1, minEdge: DOC.edgeCutValue, edgeMin: DOC.edgeCutValue })
    const ids1 = r1.error ? null : (unwrapHits(r1.value) || []).map(hitId)
    ok('S4.6 hops=1 → 只返回 1 跳强边邻居（集合精确，排除 seed 自身与 2 跳）',
      Array.isArray(ids1) && sameIdSetQuiet(ids1, ['g_n1', 'g_n2']), r1.error ? `抛出 ${r1.error}` : JSON.stringify(ids1))
    ok('S4.7 2 跳候选不得出现（§5.6.1 定义 G 只有「1 跳强边」）',
      Array.isArray(ids1) && !ids1.includes('g_2hop'), JSON.stringify(ids1))
    ok('S4.8 边权边界按文档字面：w<0.35 截断 → 0.35 保留、0.34 截断',
      Array.isArray(ids1) && ids1.includes('g_n2') && !ids1.includes('g_n3'),
      `文档写法「边权 ${DOC.edgeCutOp}${DOC.edgeCutValue} 截断」→ 应保留 g_n2(=${DOC.edgeCutValue})、`
      + `截断 g_n3(=${DOC.edgeCutValue - 0.01})；实际 ${JSON.stringify(ids1)}`)
    ok('S4.9 关系边只来自 memory_relations（对照：memory_sources / facts 里的连线不产生候选）',
      Array.isArray(ids1) && !ids1.includes('g_src_only'), JSON.stringify(ids1))

    const r2 = await callG({ hops: 2, graphHops: 2, minEdge: DOC.edgeCutValue })
    const ids2 = r2.error ? null : (unwrapHits(r2.value) || []).map(hitId)
    ok('S4.10 hops=2 时也不得出现 2 跳候选（或必须显式拒绝 / 声明）',
      Array.isArray(ids2) && !ids2.includes('g_2hop'),
      r2.error ? `抛出 ${r2.error}（可接受，但须在台账里登记为自设）` : JSON.stringify(ids2))

    // 重复边：同一目标两条边 → 结果不得重复
    relIn(dbg, 'r5', 'g_seed', 'g_n1', 0.8)
    const r3 = await callG({ hops: 1, graphHops: 1, minEdge: DOC.edgeCutValue })
    const ids3 = r3.error ? null : (unwrapHits(r3.value) || []).map(hitId)
    ok('S4.11 重复边（同一 from→to 两条）不得产生重复 id',
      Array.isArray(ids3) && ids3.filter((x, i) => ids3.indexOf(x) !== i).length === 0, JSON.stringify(ids3))

    // 强边先出：g_n1(0.9) 在 g_n2(0.35) 前
    ok('S4.12 更强边先出（通道身份是"产排名"，G 的唯一排序键是边权）',
      Array.isArray(ids3) && ids3.includes('g_n1') && ids3.includes('g_n2')
      && ids3.indexOf('g_n1') < ids3.indexOf('g_n2'), JSON.stringify(ids3))

    const r4 = await (async () => {
      try { return { value: await graph.value({ db: dbg, seeds: [], seedIds: [], hops: 1, graphHops: 1, minEdge: DOC.edgeCutValue, limit: 10 }) } }
      catch (e) { return { error: e.message } }
    })()
    ok('S4.13 空 seeds → 空结果且不抛',
      !r4.error && Array.isArray(unwrapHits(r4.value)) && unwrapHits(r4.value).length === 0,
      r4.error ? `抛出 ${r4.error}` : JSON.stringify(r4.value))

    // 4.17 同目标多条边：取**最大**权重（弱边即使在后插入也不得覆盖强边）
    for (const id of ['g_dup', 'g_dup_to', 'g_dup_other']) mem(dbg, id, { gist: id })
    relIn(dbg, 'r_dup_strong', 'g_dup', 'g_dup_to', 0.9)
    relIn(dbg, 'r_dup_weak', 'g_dup', 'g_dup_to', 0.4)       // 后插入的弱边
    relIn(dbg, 'r_dup_only_weak', 'g_dup', 'g_dup_other', 0.4)
    const rd = await (async () => {
      try {
        return { value: await graph.value({ db: dbg, seeds: ['g_dup'], seedIds: ['g_dup'], hops: 1, graphHops: 1, minEdge: DOC.edgeCutValue, limit: 10 }) }
      } catch (e) { return { error: e.message } }
    })()
    const hd = rd.error ? [] : (unwrapHits(rd.value) || [])
    const scoreOf = (id) => {
      const h = hd.find((x) => hitId(x) === id)
      return h === undefined ? NaN : hitScore(h)
    }
    ok('S4.17 同一目标有多条边时必须取最大边权（弱边在后插入也不得覆盖强边）',
      Math.abs(scoreOf('g_dup_to') - 0.9) < 1e-9,
      rd.error ? `抛出 ${rd.error}` : `g_dup_to 的 score=${scoreOf('g_dup_to')}（期望 0.9；0.4 说明"后写的赢"）`)
    ok('S4.17b 对照：只有弱边的目标仍是 0.4（不是恒返回 0.9 这种常量）',
      Math.abs(scoreOf('g_dup_other') - 0.4) < 1e-9,
      rd.error ? `抛出 ${rd.error}` : `g_dup_other 的 score=${scoreOf('g_dup_other')}`)

    // 4.18 自环不得算命中：§5.6.1 的 G 是"1 跳"，1 跳 = 距离恰好 1，不含距离 0
    //      对照（同时给一条真实出边）防止"恒返回空"骗过
    for (const id of ['g_loop', 'g_loop_n']) mem(dbg, id, { gist: id })
    relIn(dbg, 'r_loop_self', 'g_loop', 'g_loop', 0.9)
    relIn(dbg, 'r_loop_out', 'g_loop', 'g_loop_n', 0.9)
    const r5 = await (async () => {
      try {
        return { value: await graph.value({ db: dbg, seeds: ['g_loop'], seedIds: ['g_loop'], hops: 1, graphHops: 1, minEdge: DOC.edgeCutValue, limit: 10 }) }
      } catch (e) { return { error: e.message } }
    })()
    const ids5 = r5.error ? [] : (unwrapHits(r5.value) || []).map(hitId)
    ok('S4.18 自环（seed → seed）不得产生候选（1 跳 = 距离恰好 1）',
      !ids5.includes('g_loop') && ids5.includes('g_loop_n'), JSON.stringify(ids5))

    skip('S4.14 seed 被别的边再次指向时是否出现在结果里', '文档未规定 1 跳结果是否排除"既是起点又是终点"的候选（不发明期望值）')
    dbg.close()
  }

  // 4.15/4.16 runner 层：hops=0 → G 未启用；hops=1 → G 启用（纯函数 vs 管线成对）
  {
    const runner = ROLE.runner
    if (!runner) {
      fail('S4.15 runner 层：graphHops=0 时 G 不在 enabled 里且 hits 为空', '实现缺失：runner 未导出')
      fail('S4.16 runner 层：graphHops=1 时 G 在 enabled 里且产出邻居', '实现缺失：runner 未导出')
    } else {
      const db = newDb()
      G_FIX(db)
      const runR = async (extra) => {
        try {
          return { value: await runner.value({ db, query: 'g_seed', channels: ['L', 'G'], enabled: ['L', 'G'], seeds: ['g_seed'], limit: 5, topK: 5, ...extra }) }
        } catch (e) { return { error: e.message } }
      }
      const rOff = await runR({ graphHops: 0, hops: 0 })
      const rOn = await runR({ graphHops: 1, hops: 1, minEdge: DOC.edgeCutValue })
      const off = rOff.error ? null : reportAnswerShape(rOff.value)
      const on = rOn.error ? null : reportAnswerShape(rOn.value)
      ok('S4.15 runner 层：graphHops=0 时 G 不在 enabled 里且 hits 为空',
        !!off && Array.isArray(off.enabled) && !off.enabled.includes('G')
        && !!off.perChannel && Array.isArray(off.perChannel.G && off.perChannel.G.hits) && off.perChannel.G.hits.length === 0,
        rOff.error ? `抛出 ${rOff.error}` : JSON.stringify(off && { enabled: off.enabled, G: off.perChannel && off.perChannel.G }))
      ok('S4.16 runner 层：graphHops=1 时 G 在 enabled 里且产出邻居',
        !!on && Array.isArray(on.enabled) && on.enabled.includes('G')
        && !!on.perChannel && (on.perChannel.G.hits || []).map(hitId).includes('g_n1'),
        rOn.error ? `抛出 ${rOn.error}` : JSON.stringify(on && on.perChannel && on.perChannel.G))
      db.close()
    }
  }

  // ────────────────────────────────────────────────────────────
  section('S5 通道隔离 + "空结果"与"未启用"可区分（§10.3 失败语义 / §7.5 第 8 项）')
  // ────────────────────────────────────────────────────────────
  {
    const runner = ROLE.runner
    if (!runner) {
      const why = `实现缺失：core 未导出 ${SEEKERS.runner.join('/')}`
      for (const n of ['S5.1 报告可识别：enabled 数组 + 六路各自的键（"未启用"要能表达，就得有键）',
        'S5.2 报告的通道键恰为文档六路（双向：多出 S/E 等就红）',
        'S5.3 enabled 数组 与 channels[c].enabled 双向一致',
        'S5.4 enabled 无重复且 ⊆ 六路',
        'S5.5 未启用通道的 hits 必须是空数组（不得"关着却还返回命中"）',
        'S5.6 单通道故障（trigram 索引缺失）不得拖垮整次召回（不抛）',
        'S5.7 故障时**其它通道**（G）的命中与对照实验完全一致（通道隔离）',
        'S5.8 故障通道仍然出现在报告里（"坏了"必须可观测，不得静默消失）',
        'S5.9 "通道启用但返回空"(L) 与 "通道未启用"(G) 在报告里可区分（enabled 布尔不同）',
        'S5.10 W_max 用同一套 enabled 集合逐通道求和（§5.6.2 ③ / §12.7 第 5 条）',
        'S5.11 W_max 的上界是六路全开 w 之和 /(k+1)（多出通道会立刻破界）',
        'S5.12 对照：放开 G/V 时它们确实产出命中（证明下面"关掉=空"不是恒空）',
        'S5.13 未启用通道（G/V）的 hits 必须为空数组，即使它本可产出命中（"关着却还返回命中" = 红）',
        'S5.14 单通道故障（G 依赖的 memory_relations 缺失）不得拖垮整次召回（不抛）',
        'S5.15 故障时其它通道（L）的命中与对照逐 id 完全一致（隔离，且对照非空）',
        'S5.16 故障必须可观测：报告里能看出 G 这一路出错（字段名不限，但要能与"正常但空"区分）',
        'S5.17 对照（守卫不该触发）：健康时不得把 G 标成故障']) fail(n, why)
    } else {
      const mk = () => {
        const db = newDb()
        G_FIX(db)
        ftsIn(db, 'g_seed', 'g_seed coffee')
        triIn(db, 'g_seed', 'g_seed coffee')
        return db
      }
      const runR = async (db, extra) => {
        try {
          return { value: await runner.value({ db, query: 'coffee', channels: ['L', 'G'], enabled: ['L', 'G'], seeds: ['g_seed'], graphHops: 1, hops: 1, minEdge: DOC.edgeCutValue, limit: 5, topK: 5, ...extra }) }
        } catch (e) { return { error: e.message } }
      }

      const dbA = mk()
      const okRun = await runR(dbA, {})
      const rep = okRun.error ? null : normalizeReport(okRun.value)

      ok('S5.1 报告可识别：enabled 数组 + 六路各自的键（"未启用"要能表达，就得有键）',
        !!rep && Array.isArray(rep.enabled) && !!rep.channels, okRun.error ? `抛出 ${okRun.error}` : JSON.stringify(okRun.value))
      ok('S5.2 报告的通道键恰为文档六路（双向：多出 S/E 等就红）',
        !!rep && sameIdSetQuiet(Object.keys(rep.channels), six), rep ? JSON.stringify(Object.keys(rep.channels)) : '')
      if (rep) {
        const enabledSet = [...rep.enabled]
        const flagged = Object.entries(rep.channels).filter(([, v]) => v.enabled === true).map(([k]) => k)
        ok('S5.3 enabled 数组 与 channels[c].enabled 双向一致',
          eq(sortedCopy([...new Set(enabledSet)]), sortedCopy(flagged)),
          `enabled=${JSON.stringify(sortedCopy([...new Set(enabledSet)]))} flagged=true ${JSON.stringify(sortedCopy(flagged))}`)
        const dupEn = enabledSet.filter((x, i) => enabledSet.indexOf(x) !== i)
        ok('S5.4 enabled 无重复且 ⊆ 六路',
          dupEn.length === 0 && enabledSet.every((c) => six.includes(c)),
          `dup=${JSON.stringify(dupEn)} enabled=${JSON.stringify(enabledSet)}`)
        const badEmpty = Object.entries(rep.channels).filter(([, v]) => v.enabled === false && v.hits.length > 0).map(([k]) => k)
        ok('S5.5 未启用通道的 hits 必须是空数组（不得"关着却还返回命中"）',
          badEmpty.length === 0, JSON.stringify(badEmpty))
      } else {
        for (const n of ['S5.3 enabled 数组 与 channels[c].enabled 双向一致',
          'S5.4 enabled 无重复且 ⊆ 六路',
          'S5.5 未启用通道的 hits 必须是空数组（不得"关着却还返回命中"）']) fail(n, '报告形态不可识别')
      }

      // 单通道故障：L 依赖的 memory_fts_tri 被移除 → 整次召回不得失败，其它通道结果不变
      const dbB = mk()
      dbB.exec('DROP TABLE memory_fts_tri')
      const fault = await runR(dbB, {})
      const repF = fault.error ? null : normalizeReport(fault.value)
      ok('S5.6 单通道故障（trigram 索引缺失）不得拖垮整次召回（不抛）',
        !fault.error, fault.error ? `抛出 ${fault.error}` : '')
      const gA = rep && rep.channels.G ? rep.channels.G.hits.map(hitId) : []
      const gB = repF && repF.channels.G ? repF.channels.G.hits.map(hitId) : []
      ok('S5.7 故障时**其它通道**（G）的命中与对照实验完全一致（通道隔离）',
        !!repF && gA.length > 0 && sameIdSetQuiet(gB, gA), `对照 ${JSON.stringify(gA)} 故障期 ${JSON.stringify(gB)}`)
      ok('S5.8 故障通道仍然出现在报告里（"坏了"必须可观测，不得静默消失）',
        !!repF && !!repF.channels.L, JSON.stringify(repF && Object.keys(repF.channels)))

      // "空" 与 "未启用" 可区分：L 启用但无命中 vs G 未启用
      const dbC = mk()
      const emptyRun = await runR(dbC, { query: 'zzz_no_hit_token', graphHops: 0, hops: 0 })
      const repE = emptyRun.error ? null : normalizeReport(emptyRun.value)
      ok('S5.9 "通道启用但返回空"(L) 与 "通道未启用"(G) 在报告里可区分（enabled 布尔不同）',
        !!repE && !!repE.channels.L && !!repE.channels.G
        && repE.channels.L.enabled === true && repE.channels.L.hits.length === 0
        && repE.channels.G.enabled === false,
        JSON.stringify(repE && { L: repE.channels.L.enabled, G: repE.channels.G.enabled }))

      if (rep) {
        const wAll = Object.values(docWeights).reduce((s, w) => s + w, 0)
        const fromDoc = rep.enabled.reduce((s, c) => s + (docWeights[c] ?? NaN) / (K + 1), 0)
        ok('S5.10 W_max 用同一套 enabled 集合逐通道求和（§5.6.2 ③ / §12.7 第 5 条）',
          Math.abs(wMax(rep.enabled, docWeights, K) - fromDoc) < 1e-12 && Number.isFinite(fromDoc),
          `wMax=${wMax(rep.enabled, docWeights, K)} 逐通道和=${fromDoc}`)
        ok('S5.11 W_max 的上界是六路全开 w 之和 /(k+1)（多出通道会立刻破界）',
          wMax(rep.enabled, docWeights, K) <= (wAll / (K + 1)) + 1e-12,
          `实际 ${wMax(rep.enabled, docWeights, K)} 上界 ${wAll / (K + 1)}`)
      } else {
        for (const n of ['S5.10 W_max 用同一套 enabled 集合逐通道求和（§5.6.2 ③ / §12.7 第 5 条）',
          'S5.11 W_max 的上界是六路全开 w 之和 /(k+1)（多出通道会立刻破界）']) fail(n, '报告形态不可识别')
      }
      // ── 5.12/5.13 未启用通道的 hits 必须为空 ──
      // 负例必须放在"该通道本可产出命中"的场景里，否则"关着一律空"这类实现会白过。
      const dbD = mk()
      const wouldRun = await runR(dbD, { channels: ['L', 'G', 'V'], items: [{ id: 'v_a', embedding: [1, 0] }], queryVector: [1, 0] })
      const repW = wouldRun.error ? null : normalizeReport(wouldRun.value)
      ok('S5.12 对照：放开 G/V 时它们确实产出命中（证明下面"关掉=空"不是恒空）',
        !!repW && (repW.channels.G?.hits.length ?? 0) > 0 && (repW.channels.V?.hits.length ?? 0) > 0,
        wouldRun.error ? `抛出 ${wouldRun.error}`
          : JSON.stringify(repW && { G: repW.channels.G?.hits.length, V: repW.channels.V?.hits.length }))

      const dbE = mk()
      const onlyL = await runR(dbE, { channels: ['L'], items: [{ id: 'v_a', embedding: [1, 0] }], queryVector: [1, 0] })
      const repOnly = onlyL.error ? null : normalizeReport(onlyL.value)
      ok('S5.13 未启用通道（G/V）的 hits 必须为空数组，即使它本可产出命中（"关着却还返回命中" = 红）',
        !!repOnly
        && repOnly.channels.G?.enabled === false && (repOnly.channels.G?.hits.length ?? -1) === 0
        && repOnly.channels.V?.enabled === false && (repOnly.channels.V?.hits.length ?? -1) === 0,
        onlyL.error ? `抛出 ${onlyL.error}`
          : JSON.stringify(repOnly && { G: repOnly.channels.G, V: repOnly.channels.V }))

      // ── 5.14~5.17 单通道故障：不抛 / 其它通道逐 id 不变 / 故障可观测 / 健康时不误报 ──
      // 故意让 **G** 坏掉（DROP memory_relations 会让 graphChannel 的 prepare 抛），
      // 而 L 依赖的表保持完好 —— 这样"隔离"与"可观测"才测得到。
      // `faults` 之类的字段名文档未规定，故只要求"能区分故障与正常空"，形态不限。
      const faultMarkers = (r) => {
        const marks = new Set()
        for (const k of ['faults', 'errors', 'degraded', 'warnings', 'degradations', 'degradedChannels']) {
          const v = r?.[k]
          if (Array.isArray(v)) for (const it of v) marks.add(String(it?.channel ?? it?.name ?? it))
          else if (v && typeof v === 'object') for (const kk of Object.keys(v)) marks.add(kk)
        }
        for (const [name, c] of Object.entries(r?.channels || {})) {
          if (!c || typeof c !== 'object') continue
          if (c.ok === false || c.degraded === true || c.error != null) marks.add(name)
          else if (typeof c.status === 'string' && /error|fail|fault|degrad|broken/i.test(c.status)) marks.add(name)
        }
        return marks
      }

      const dbF = mk()
      dbF.exec('DROP TABLE memory_relations')
      const faultG = await runR(dbF, {})
      const repFG = faultG.error ? null : normalizeReport(faultG.value)
      ok('S5.14 单通道故障（G 依赖的 memory_relations 缺失）不得拖垮整次召回（不抛）',
        !faultG.error, faultG.error ? `抛出 ${faultG.error}` : '')
      const lA = rep && rep.channels.L ? rep.channels.L.hits.map(hitId) : []
      const lF = repFG && repFG.channels.L ? repFG.channels.L.hits.map(hitId) : []
      ok('S5.15 故障时其它通道（L）的命中与对照逐 id 完全一致（隔离，且对照非空）',
        !!repFG && lA.length > 0 && sameIdSetQuiet(lF, lA),
        `对照 ${JSON.stringify(lA)} 故障期 ${JSON.stringify(lF)}`)
      ok('S5.16 故障必须可观测：报告里能看出 G 这一路出错（字段名不限，但要能与"正常但空"区分）',
        !!repFG && faultMarkers(faultG.value).has('G'),
        `报告里的故障标记：${JSON.stringify([...(faultG.error ? [] : [...faultMarkers(faultG.value)])])}`)
      ok('S5.17 对照（守卫不该触发）：健康时不得把 G 标成故障',
        !!rep && !faultMarkers(okRun.value).has('G'), JSON.stringify([...(okRun.error ? [] : [...faultMarkers(okRun.value)])]))

      dbA.close(); dbB.close(); dbC.close(); dbD.close(); dbE.close(); dbF.close()
    }
  }

  // ════════════════════════════════════════════════════════════════
  // S6 声明 ↔ 行为成对
  // ════════════════════════════════════════════════════════════════
  //
  // 方法论（本轮检验者点出的模式）：**凡是声明了某个策略的字段，都要有一条
  // "行为与该策略一致"的用例**。只断言"声明里写了 closest_to_anchor_center"、
  // 不断言"真的按最近排"，等于把策略交给注释——声明与行为可以各走各的。
  // 所以这里两条一起卡：① 声明值必须可被解释；② 行为必须与声明换算出的期望序一致。
  // （文档没有规定 T 的排序键，所以**不写死**某个策略，只要求"自洽且可验证"。）
  section('S6 T / A / P：声明字段必须有行为锚（§5.6.1 六路剩余三路）')
  {
    const DAY = 86400000
    const M = Date.parse('2026-03-16T00:00:00.000Z')
    const iso = (ms) => new Date(ms).toISOString()
    const DECL = ROLE.channelImpl ? ROLE.channelImpl.value : null

    // ── T：三个候选**都在区间内**，锚心 = 中点；closest / earliest / latest 三种排序互不相同 ──
    const tCands = [
      { id: 't_B', occurred_at: iso(M - 9 * DAY) },  // 距锚心 9 天（最早）
      { id: 't_A', occurred_at: iso(M - 2 * DAY) },  // 距锚心 2 天（最近）
      { id: 't_C', occurred_at: iso(M + 4 * DAY) },  // 距锚心 4 天（最晚）
    ]
    const tAnchor = { from: iso(M - 15 * DAY), to: iso(M + 15 * DAY) }
    const T_ORDERS = {
      closest_to_anchor_center: ['t_A', 't_C', 't_B'],
      closest: ['t_A', 't_C', 't_B'],
      earliest_first: ['t_B', 't_A', 't_C'],
      latest_first: ['t_C', 't_A', 't_B'],
    }
    const tDecl = String(DECL && DECL.T ? (DECL.T.tiebreak ?? DECL.T.order ?? '') : '')
    const tExpect = T_ORDERS[tDecl] || null
    ok('S6.1 T 的排序策略已显式声明，且该声明可被行为验证',
      !!tExpect,
      `声明值=${JSON.stringify(tDecl)}；可解释的取值目前只有 ${JSON.stringify(Object.keys(T_ORDERS))}`
      + '（未知声明 → 无法判断行为对不对；要加新策略请在 core 里登记并在此补一条行为用例）')
    if (!ROLE.time) {
      fail('S6.2 T 的排名顺序与该声明一致（声明换算成期望序，再与真实名次逐元素比）',
        `实现缺失：core 未导出 ${SEEKERS.time.join('/')}`)
      fail('S6.3 T 对照：三个候选都在区间内（顺序差异不是"被过滤掉"造成的）', '实现缺失：timeChannel 未导出')
    } else {
      const tPairs = rankPairs(ROLE.time.value({ candidates: tCands, anchor: tAnchor }))
      const tOrder = tPairs ? tPairs.map(([id]) => id) : null
      ok('S6.2 T 的排名顺序与该声明一致（声明换算成期望序，再与真实名次逐元素比）',
        !!tExpect && eq(tOrder, tExpect),
        `声明 ${JSON.stringify(tDecl)} → 期望 ${JSON.stringify(tExpect)}；实际 ${JSON.stringify(tOrder)}`)
      ok('S6.3 T 对照：三个候选都在区间内（顺序差异不是"被过滤掉"造成的）',
        Array.isArray(tOrder) && tOrder.length === 3, JSON.stringify(tOrder))
    }

    // ── P：同一 memory 挂多条未到期 intention → 只出现一次，且名次必须连续 1..n ──
    // 名次连续性才是"去重真的做了"的硬证据：不去重时 Map 会把 m-x 覆盖成 rank 2/3，
    // size 仍是 2，只有名次出现空洞（1,3）才暴露。
    const pNow = Date.parse('2026-11-09T00:00:00.000Z')
    const pIntents = [
      { id: 'i1', status: 'open', due_at: '2026-12-01T00:00:00.000Z', memory_id: 'm-x' },
      { id: 'i2', status: 'open', due_at: '2026-12-02T00:00:00.000Z', memory_id: 'm-x' },
      { id: 'i3', status: 'open', due_at: '2026-12-03T00:00:00.000Z', memory_id: 'm-y' },
    ]
    const pCands = [{ id: 'm-x' }, { id: 'm-y' }, { id: 'm-z' }]
    if (!ROLE.prospective) {
      fail('S6.4 同一 memory 的多条 intention 只出现一次（按 memory_id 去重，名次连续 1..n）',
        `实现缺失：core 未导出 ${SEEKERS.prospective.join('/')}`)
      fail('S6.4b 对照：不同 memory 的 intention 各自出现，且没有 live intention 的候选不出现', '实现缺失')
    } else {
      const pPairs = rankPairs(ROLE.prospective.value({ intentions: pIntents, candidates: pCands, now: pNow }))
      const pIds = pPairs ? pPairs.map(([id]) => id) : []
      const pRanks = pPairs ? pPairs.map(([, r]) => r) : []
      ok('S6.4 同一 memory 的多条 intention 只出现一次（按 memory_id 去重，名次连续 1..n）',
        pIds.length === 2 && pIds.every((x, i) => pIds.indexOf(x) === i) && eq(pRanks, [1, 2]),
        `ids=${JSON.stringify(pIds)} ranks=${JSON.stringify(pRanks)}（名次有空洞 = 重复项各占了一个名次）`)
      ok('S6.4b 对照：不同 memory 的 intention 各自出现，且没有 live intention 的候选不出现',
        sameIdSetQuiet(pIds, ['m-x', 'm-y']) && !pIds.includes('m-z'), JSON.stringify(pIds))
    }

    // ── A：§5.6.1「mood 与 valence 同号加分」——声明与行为成对 ──
    const aDecl = String(DECL && DECL.A ? (DECL.A.signRule ?? '') : '')
    ok('S6.5 A 的 signRule 声明与 §5.6.1「同号」一致',
      /same/i.test(aDecl), `声明值=${JSON.stringify(aDecl)}（§5.6.1：mood 与 valence 同号加分）`)
    if (!ROLE.affect) {
      fail('S6.6 A 行为：mood 与 valence 同号才命中（异号与 0 一律不命中）',
        `实现缺失：core 未导出 ${SEEKERS.affect.join('/')}`)
    } else {
      const aPairs = rankPairs(ROLE.affect.value({
        candidates: [{ id: 'a_same', valence: 0.6 }, { id: 'a_opp', valence: -0.6 }, { id: 'a_zero', valence: 0 }],
        mood: { valence: 0.5 },
      }))
      const aIds = aPairs ? aPairs.map(([id]) => id) : []
      ok('S6.6 A 行为：mood 与 valence 同号才命中（异号与 0 一律不命中）',
        sameIdSetQuiet(aIds, ['a_same']), JSON.stringify(aIds))
      skip('S6.6b A 通道"上限 0.10"的量纲',
        '§5.6.1 写「同号加分（上限 0.10）」，但那是融合后的加分量；通道本身按 §5.6.2 只产名次，'
        + '两者量纲不同，文档未规定 A 的分数形态 → 不发明期望值')
    }
  }

  // ════════════════════════════════════════════════════════════════
  // 汇总
  // ════════════════════════════════════════════════════════════════
  console.log('')
  if (SKIPS.length) {
    console.log(`文档未定义·跳过 ${SKIPS.length} 项：`)
    for (const s of SKIPS) console.log(`  · ${s}`)
    console.log('')
  }
  if (FAILURES.length) {
    console.log(`失败 ${FAILURES.length} 项：`)
    for (const f of FAILURES) console.log(`  ✗ ${f}`)
    console.log('')
  }
  console.log(`结果：${PASS} 通过 / ${FAIL} 失败`)
  if (FAIL > 0) process.exit(1)
}

main().catch((e) => {
  console.error('\n判据脚本自身出错：', e && e.stack ? e.stack : e)
  process.exit(2)
})
