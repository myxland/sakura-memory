/**
 * v42 HeartBench 296 全量：加载 / 窗口切分 / 分批执行 / 断点续跑 / 合并统计。
 *
 * 设计约束（与 HEARTBENCH-HIVE-PROTOCOL.md 的「不能做」一致）：
 * - 不伪造分数：调用失败、超时、空回复、judge 缺失时，该题记 `ok:false` / `unjudged`，
 *   绝不写成 0 分；`ratio` 只对真正评过的部分计算，并同时给出 `coverage` / `partial`。
 * - 不单次长请求：按 `limit`/`batchSize` 切窗口，逐题调用并带单次超时；
 *   每完成一题立刻追加到 checkpoint，可跨进程续跑。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { parseHeartBench, buildHeartPrompt, scoreHeartItemDetailed, summarizeHeart } from './heartbench.js'
import { HEART_SYSTEM, STYLE_RULES } from './round.js'
import { callWithTimeout } from './invoke.js'

export const HEARTBENCH_FULL_SIZE = 296

export function heartPackFingerprint(items = []) {
  return crypto.createHash('sha256').update((items ?? []).map((x) => String(x.id)).join('\n')).digest('hex')
}

/**
 * 读 296 题 JSONL。诚实记录：解析失败的题数、重复 id、总数是否等于期望。
 * `expect` 传 0 表示不校验题数（只做加载）。
 */
export function loadHeartPack(text, { expect = HEARTBENCH_FULL_SIZE } = {}) {
  const body = String(text ?? '').replace(/^\uFEFF/, '')
  const lines = body.split(/\r?\n/).filter((line) => line.trim())
  const parsed = parseHeartBench(body)
  const items = parsed.items ?? []
  const problems = []
  const skipped = lines.length - items.length
  if (skipped > 0) problems.push(`skipped_lines:${skipped}`)
  const counts = new Map()
  for (const item of items) counts.set(item.id, (counts.get(item.id) ?? 0) + 1)
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id)
  if (duplicates.length) problems.push(`duplicate_ids:${duplicates.join(',')}`)
  if (Number(expect) > 0 && items.length !== Number(expect)) problems.push(`total_mismatch:${items.length}!=${expect}`)
  return {
    ok: problems.length === 0,
    total: items.length,
    expected: Number(expect) || null,
    complete: Number(expect) > 0 ? items.length === Number(expect) : false,
    skipped,
    duplicates,
    problems,
    fingerprint: heartPackFingerprint(items),
    items,
  }
}

/** 把 `--offset` / `--limit` 规范化；非法值直接抛错，不静默当 0。 */
export function normalizeWindow({ offset = 0, limit = 0 } = {}) {
  const o = Number(offset)
  const l = Number(limit)
  if (!Number.isInteger(o) || o < 0) throw new Error(`offset 非法：${offset}`)
  if (!Number.isInteger(l) || l < 0) throw new Error(`limit 非法：${limit}`)
  return { offset: o, limit: l }
}

export function selectWindow(items = [], { offset = 0, limit = 0 } = {}) {
  const w = normalizeWindow({ offset, limit })
  const total = items.length
  const start = Math.min(w.offset, total)
  const end = w.limit > 0 ? Math.min(start + w.limit, total) : total
  return { items: items.slice(start, end), offset: w.offset, limit: w.limit, start, end, total, empty: start >= end }
}

/** 把窗口再切成分批边界（dataset 绝对 offset），供单次进程/单次请求限流。 */
export function planBatches({ total = 0, offset = 0, limit = 0, batchSize = 0 } = {}) {
  const w = normalizeWindow({ offset, limit })
  const size = Number(batchSize) > 0 ? Math.floor(Number(batchSize)) : 0
  const start = Math.min(w.offset, total)
  const end = w.limit > 0 ? Math.min(start + w.limit, total) : total
  if (!size) return [{ index: 0, offset: start, count: Math.max(0, end - start) }]
  const out = []
  for (let from = start, index = 0; from < end; from += size, index += 1) out.push({ index, offset: from, count: Math.min(size, end - from) })
  return out
}

// ── checkpoint ────────────────────────────────────────────────
export function readCheckpoint(file) {
  if (!file || !fs.existsSync(file)) return { ok: true, records: [], badLines: 0 }
  const records = []
  let badLines = 0
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue
    try { records.push(JSON.parse(line)) } catch { badLines += 1 }
  }
  return { ok: true, records, badLines }
}

function appendCheckpoint(file, record) {
  if (!file) return
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.appendFileSync(file, JSON.stringify(record) + '\n')
}

// ── 执行 ──────────────────────────────────────────────────────
/**
 * 跑一个窗口。逐题生成 + 评分；单题失败只影响该题。
 * @param {object} opts
 * @param {Array} opts.items 已切好的题（一般来自 selectWindow）
 * @param {Function} opts.complete `({system,user,signal}) => Promise<string>`
 * @param {Function} [opts.judge] `(rubric, response) => Promise<boolean|{hit,quote}>`
 */
export async function runHeartBatch({
  items = [],
  complete,
  judge = null,
  persona = '',
  system = HEART_SYSTEM,
  stylePolicy = '',
  attempts = 2,
  perItemTimeoutMs = 90000,
  checkpointPath = '',
  resume = true,
  signal = null,
  onProgress = null,
} = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const list = Array.isArray(items) ? items : []
  const prior = resume && checkpointPath ? readCheckpoint(checkpointPath) : { ok: true, records: [], badLines: 0 }
  // 同一 id 可能先失败后被重试成功：取最后一次；只有已成功的题才跳过（失败题可重试）。
  const latest = new Map()
  for (const record of prior.records) if (record && record.id) latest.set(String(record.id), record)
  const records = []
  let executed = 0
  const failures = []
  for (const item of list) {
    const id = String(item.id ?? '')
    if (latest.get(id)?.ok === true) { records.push(latest.get(id)); continue }
    const policy = await (typeof stylePolicy === 'function' ? stylePolicy(item) : stylePolicy)
    const rule = STYLE_RULES[policy] ?? ''
    let response = ''
    let error = ''
    let used = 0
    for (let attempt = 0; attempt < Math.max(1, Number(attempts) || 1); attempt += 1) {
      used += 1
      try {
        const text = await callWithTimeout(complete, { system: String(system ?? '') + rule, user: buildHeartPrompt(item, { persona }) }, { timeoutMs: perItemTimeoutMs, signal })
        response = String(text ?? '')
        error = ''
      } catch (e) {
        error = e?.code === 'ETIMEDOUT' ? 'timeout' : `complete_error:${e?.message ?? e}`
        response = ''
      }
      if (response.trim()) break
      if (!error) error = 'empty_response'
    }
    let record
    if (!response.trim()) {
      record = { id, ok: false, error: error || 'empty_response', attempts: used, policy, at: new Date().toISOString() }
    } else {
      const scored = await scoreHeartItemDetailed({ item, response, judge })
      record = {
        id,
        ok: true,
        score: scored.score,
        max: scored.max,
        maxAll: scored.maxAll,
        ratio: scored.ratio,
        fullyJudged: scored.complete,
        unjudged: scored.unjudged.map((x) => ({ dimension: x.dimension, reason: x.reason })),
        hits: scored.hits,
        policy,
        response: response.slice(0, 500),
        at: new Date().toISOString(),
      }
    }
    executed += 1
    records.push(record)
    appendCheckpoint(checkpointPath, record)
    if (!record.ok) failures.push({ id: record.id, error: record.error })
    if (typeof onProgress === 'function') onProgress({ done: records.length, total: list.length, record, executed })
  }
  return { ok: true, requested: list.length, executed, reused: list.length - executed, checkpointBadLines: prior.badLines, ...summarizeHeartRecords(records, { requested: list.length }) }
}

/** 记录级汇总：失败题不计入分数，也不占满分。 */
export function summarizeHeartRecords(records = [], { requested = records.length } = {}) {
  const scored = records.filter((x) => x && x.ok)
  const failed = records.filter((x) => x && !x.ok)
  const unjudgedRubrics = scored.reduce((n, x) => n + (Array.isArray(x.unjudged) ? x.unjudged.length : 0), 0)
  const notFullyJudged = scored.filter((x) => x.fullyJudged === false).length
  const score = scored.reduce((n, x) => n + Number(x.score ?? 0), 0)
  const max = scored.reduce((n, x) => n + Number(x.max ?? 0), 0)
  const summary = summarizeHeart(scored)
  return {
    requested,
    scored: scored.length,
    failed: failed.length,
    failures: failed.map((x) => ({ id: x.id, error: x.error })),
    score,
    max,
    ratio: max ? Number(Math.max(0, score / max).toFixed(4)) : 0,
    coverage: requested ? Number((scored.length / requested).toFixed(4)) : 0,
    partial: failed.length > 0 || notFullyJudged > 0,
    complete: requested > 0 && scored.length === requested && failed.length === 0 && notFullyJudged === 0,
    notFullyJudged,
    unjudgedRubrics,
    byDimension: summary.byDimension,
    items: records,
  }
}

/**
 * 合并多批结果（可来自不同进程的 report 文件）：按 id 去重，冲突即报错，不静默取一个。
 * @param {Array<{items:Array}>|Array} parts 批报告或题记录数组
 */
export function mergeHeartReports(parts = [], { expect = 0 } = {}) {
  const records = new Map()
  const conflicts = []
  const duplicated = []
  for (const part of parts ?? []) {
    const rows = Array.isArray(part) ? part : part?.items ?? []
    for (const row of rows) {
      if (!row || row.id === undefined) continue
      const id = String(row.id)
      if (!records.has(id)) { records.set(id, row); continue }
      const prev = records.get(id)
      duplicated.push(id)
      if (prev.ok !== row.ok || Number(prev.score ?? NaN) !== Number(row.score ?? NaN)) conflicts.push({ id, prev: { ok: prev.ok, score: prev.score }, next: { ok: row.ok, score: row.score } })
    }
  }
  const merged = [...records.values()]
  const summary = summarizeHeartRecords(merged, { requested: Number(expect) > 0 ? Number(expect) : merged.length })
  return {
    ok: conflicts.length === 0,
    reason: conflicts.length ? 'conflicting_records' : '',
    conflicts,
    duplicated,
    total: merged.length,
    complete: Number(expect) > 0 ? merged.length === Number(expect) : false,
    ...summary,
    requested: Number(expect) > 0 ? Number(expect) : merged.length,
  }
}

/** 便捷入口：给整份 pack 文本 + 窗口，直接跑一批。 */
export async function runHeartWindow(rawText, { offset = 0, limit = 0, complete, judge = null, persona = '', stylePolicy = '', perItemTimeoutMs = 90000, checkpointPath = '', resume = true } = {}) {
  const pack = loadHeartPack(rawText, { expect: 0 })
  if (!pack.total) return { ok: false, reason: 'empty_pack' }
  const win = selectWindow(pack.items, { offset, limit })
  const result = await runHeartBatch({ items: win.items, complete, judge, persona, stylePolicy, perItemTimeoutMs, checkpointPath, resume })
  return { ...result, packFingerprint: pack.fingerprint, window: { offset: win.offset, limit: win.limit, start: win.start, end: win.end, total: win.total } }
}
