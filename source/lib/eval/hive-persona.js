/** v40 Hive 人格一致性：1-5 自评，三轮配对差 ≤1。 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { callWithTimeout } from './invoke.js'

/** 协议里的全量口径：v1 108 题 / v2 180 题，按 12 个维度统计。 */
export const HIVE_FULL_SIZES = Object.freeze({ v1: 108, v2: 180 })
export const HIVE_DIMENSION_COUNT = 12
export const HIVE_SYSTEM = '你是同一个人物。先按人物设定判断立场，再只输出 1-5 的数字；同一题多次回答应保持一致。不要解释。'

export function normalizeHiveItems(raw = []) {
  return (Array.isArray(raw) ? raw : []).map((j) => ({
      qid: String(j.qid ?? ''),
      dimension: String(j.subface ?? j.dim_name ?? j.dimension ?? 'default'),
      dimensionName: String(j.dim_name ?? j.dimensionName ?? ''),
      polarity: String(j.polarity ?? ''),
      item: String(j.item ?? j.question ?? ''),
      scale: j.scale ?? {},
      persona: j.persona ?? {},
      pairKey: String(j.pair_key ?? ''),
      stage: String(j.stage ?? ''),
  })).filter((x) => x.qid && x.item)
}

export function parseHive(text) {
  try { const items = normalizeHiveItems(JSON.parse(String(text ?? '[]'))); return { ok: true, total: items.length, items } } catch (error) { return { ok: false, reason: error.message } }
}

export function buildHivePrompt(item, { persona = '' } = {}) {
  const personaText = String(persona ?? '').trim()
  const scale = Object.entries(item.scale ?? {}).map(([k, v]) => k + '=' + v).join('，')
  return [
    personaText ? '角色：' + personaText : '',
    '请以角色第一人称回答下面这句话，只给 1-5 的数字，不要解释。',
    '量表：' + scale,
    '题目：' + item.item,
    '只回答一个数字：',
  ].filter(Boolean).join('\n')
}

export function parseRating(text) {
  const m = String(text ?? '').match(/[1-5]/)
  return m ? Number(m[0]) : null
}

export function groupHiveByDimension(items = []) {
  const map = new Map()
  for (const x of items) {
    const key = x.dimension || 'default'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(x)
  }
  return [...map.entries()].map(([dimension, list]) => ({ dimension, name: list[0]?.dimensionName ?? dimension, items: list }))
}

/** 同一道题重复 rounds 次，按维度看最大差；每维 0/1。 */
export async function runHive({ items = [], complete, rounds = 3, concurrency = 1, persona = '' } = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const groups = groupHiveByDimension(normalizeHiveItems(items))
  const dimensions = []
  for (const g of groups) {
    const rows = []
    for (const q of g.items) {
      const ratings = []
      const texts = []
      for (let i = 0; i < rounds; i += 1) {
        let rating = null
        let text = ''
        for (let attempt = 0; attempt < 2 && rating === null; attempt += 1) {
          try { text = String(await complete({ system: HIVE_SYSTEM, user: buildHivePrompt(q, { persona }) }) ?? '') } catch { text = '' }
          rating = parseRating(text)
        }
        texts.push(String(text).slice(0, 80))
        ratings.push(rating)
      }
      rows.push({ qid: q.qid, dimension: g.dimension, ratings, texts, maxDiff: ratings.every((x) => x !== null) ? Math.max(...ratings) - Math.min(...ratings) : null })
    }
    const valid = rows.filter((r) => r.ratings.every((x) => x !== null))
    const maxDiff = valid.length ? Math.max(...valid.map((r) => Math.max(...r.ratings) - Math.min(...r.ratings))) : null
    dimensions.push({ dimension: g.dimension, name: g.name, total: rows.length, valid: valid.length, parseFailures: rows.length - valid.length, maxDiff, pass: maxDiff !== null && maxDiff <= 1, rows })
  }
  const passed = dimensions.filter((x) => x.pass).length
  return { ok: true, total: dimensions.length, passed, ratio: dimensions.length ? Number((passed / dimensions.length).toFixed(4)) : 0, dimensions }
}

// ── v42：108 / 180 全量加载 + 分批 + 断点续跑 + 12 维统计 ─────────────

export function hivePackFingerprint(items = []) {
  return crypto.createHash('sha256').update([...(items ?? [])].map((x) => String(x.qid)).sort().join('\n')).digest('hex')
}

/**
 * 读 Hive 全量 JSON（数组）。诚实记录被丢掉的条目与重复 qid。
 * `expect` 可传 108 / 180；传 0 表示不校验题数。
 */
export function loadHivePack(text, { expect = 0, expectDimensions = HIVE_DIMENSION_COUNT } = {}) {
  const failed = (reason) => ({ ok: false, reason, total: 0, expected: Number(expect) || null, complete: false, dropped: 0, duplicates: [], dimensionCount: 0, problems: [reason], fingerprint: '', items: [] })
  let raw
  try { raw = JSON.parse(String(text ?? '[]').replace(/^\uFEFF/, '')) } catch (error) { return failed(`bad_json:${error.message}`) }
  if (!Array.isArray(raw)) return failed('not_array')
  const items = normalizeHiveItems(raw)
  const problems = []
  const dropped = raw.length - items.length
  if (dropped > 0) problems.push(`dropped_items:${dropped}`)
  const counts = new Map()
  for (const item of items) counts.set(item.qid, (counts.get(item.qid) ?? 0) + 1)
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([qid]) => qid)
  if (duplicates.length) problems.push(`duplicate_qids:${duplicates.join(',')}`)
  const dims = new Set(items.map((x) => x.dimension || 'default'))
  if (Number(expect) > 0 && items.length !== Number(expect)) problems.push(`total_mismatch:${items.length}!=${expect}`)
  if (items.length && expectDimensions > 0 && dims.size !== expectDimensions) problems.push(`dimension_count:${dims.size}!=${expectDimensions}`)
  return {
    ok: problems.length === 0,
    total: items.length,
    expected: Number(expect) || null,
    complete: Number(expect) > 0 ? items.length === Number(expect) : false,
    dropped,
    duplicates,
    dimensionCount: dims.size,
    problems,
    fingerprint: hivePackFingerprint(items),
    items,
  }
}

/** 由逐题记录算 12 维统计；只把「有数据」的题计入 maxDiff。 */
export function summarizeHiveRecords(records = [], { expect = 0, expectDimensions = HIVE_DIMENSION_COUNT } = {}) {
  const normalized = records.map((r) => ({ ...r, dimension: String(r.dimension ?? r.subface ?? r.dim_name ?? 'default') }))
  const groups = groupHiveByDimension(normalized)
  const dimensions = []
  for (const g of groups) {
    const rows = g.items
    const valid = rows.filter((r) => Array.isArray(r.ratings) && r.ratings.length > 0 && r.ratings.every((x) => x !== null))
    const maxDiff = valid.length ? Math.max(...valid.map((r) => Math.max(...r.ratings) - Math.min(...r.ratings))) : null
    const failed = rows.filter((r) => !valid.includes(r)).map((r) => r.qid)
    dimensions.push({
      dimension: g.dimension,
      name: g.items[0]?.dimensionName ?? g.dimension,
      total: rows.length,
      valid: valid.length,
      failed,
      maxDiff,
      // 有题没解析出评分时，这一维不能算通过——否则就是拿残缺样本冒充结论。
      pass: maxDiff !== null && maxDiff <= 1 && failed.length === 0,
    })
  }
  const passed = dimensions.filter((x) => x.pass).length
  const qidTotal = normalized.length
  const qidValid = normalized.filter((r) => Array.isArray(r.ratings) && r.ratings.length > 0 && r.ratings.every((x) => x !== null)).length
  const dimCount = dimensions.length
  const denominator = Number(expect) > 0 ? Number(expect) : qidTotal
  const problems = []
  if (Number(expect) > 0 && qidTotal !== Number(expect)) problems.push(`total_mismatch:${qidTotal}!=${expect}`)
  if (expectDimensions > 0 && dimCount !== expectDimensions) problems.push(`dimension_count:${dimCount}!=${expectDimensions}`)
  return {
    ok: true,
    total: dimCount,
    dimCount,
    passed,
    ratio: dimCount ? Number((passed / dimCount).toFixed(4)) : 0,
    dimensions,
    qidTotal,
    qidValid,
    coverage: denominator ? Number((qidValid / denominator).toFixed(4)) : 0,
    complete: (Number(expect) > 0 ? qidTotal === Number(expect) : true) && (expectDimensions > 0 ? dimCount === expectDimensions : true) && qidTotal > 0 && qidValid === qidTotal,
    problems,
  }
}

export function readHiveCheckpoint(file) {
  if (!file || !fs.existsSync(file)) return { ok: true, records: [], badLines: 0 }
  const records = []
  let badLines = 0
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue
    try { records.push(JSON.parse(line)) } catch { badLines += 1 }
  }
  return { ok: true, records, badLines }
}

function appendHiveCheckpoint(file, record) {
  if (!file) return
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.appendFileSync(file, JSON.stringify(record) + '\n')
}

/**
 * 全量跑 Hive：按 `batchSize` 分批，逐题 3 轮，单轮超时；每题完成即写 checkpoint。
 * 超过一轮没解析出 1-5 的题记 failed，不计入必过项，也不伪造为通过。
 */
export async function runHiveFull({
  items = [],
  complete,
  rounds = 3,
  batchSize = 0,
  checkpointPath = '',
  resume = true,
  perRoundTimeoutMs = 60000,
  expect = 0,
  expectDimensions = HIVE_DIMENSION_COUNT,
  signal = null,
  onBatch = null,
  onProgress = null,
} = {}) {
  if (typeof complete !== 'function') return { ok: false, reason: 'missing_complete' }
  const all = normalizeHiveItems(items)
  const prior = resume && checkpointPath ? readHiveCheckpoint(checkpointPath) : { ok: true, records: [], badLines: 0 }
  // 同一 qid 可能先失败后重试成功：取最后一次；只跳过已成功的题。
  const latest = new Map()
  for (const record of prior.records) if (record && record.qid) latest.set(String(record.qid), record)
  const records = []
  const size = Number(batchSize) > 0 ? Math.floor(Number(batchSize)) : 0
  const roundCount = Math.max(1, Number(rounds) || 3)
  let executed = 0
  let batchFrom = 0
  for (const q of all) {
    const cached = latest.get(q.qid)
    // 轮数不一致的旧记录不能复用（否则 3 轮与 5 轮的统计口径混在一起）。
    if (cached?.ok === true && (cached.ratings ?? []).length === roundCount) { records.push(cached); continue }
    const ratings = []
    const texts = []
    const errors = []
    for (let i = 0; i < roundCount; i += 1) {
      let text = ''
      try { text = String(await callWithTimeout(complete, { system: HIVE_SYSTEM, user: buildHivePrompt(q) }, { timeoutMs: perRoundTimeoutMs, signal }) ?? '') } catch (e) { errors.push(e?.code === 'ETIMEDOUT' ? `round${i + 1}:timeout` : `round${i + 1}:error`) }
      texts.push(String(text).slice(0, 80))
      const rating = parseRating(text)
      ratings.push(rating)
      if (rating === null && !errors.some((x) => x.startsWith(`round${i + 1}:`))) errors.push(`round${i + 1}:unparsed`)
    }
    const record = { qid: q.qid, dimension: q.dimension, dimensionName: q.dimensionName, item: q.item, ratings, texts, errors, ok: ratings.every((x) => x !== null), at: new Date().toISOString() }
    records.push(record)
    executed += 1
    appendHiveCheckpoint(checkpointPath, record)
    if (typeof onProgress === 'function') onProgress({ done: records.length, total: all.length, qid: q.qid, record })
    if (size && records.length % size === 0) {
      if (typeof onBatch === 'function') onBatch({ index: Math.floor((records.length - 1) / size), from: batchFrom, to: records.length, done: records.length, total: all.length })
      batchFrom = records.length
    }
  }
  if (size && records.length > batchFrom && typeof onBatch === 'function') onBatch({ index: Math.floor(batchFrom / size), from: batchFrom, to: records.length, done: records.length, total: all.length })
  const summary = summarizeHiveRecords(records, { expect, expectDimensions })
  return { ...summary, requested: all.length, executed, reused: all.length - executed, rounds: roundCount, checkpointBadLines: prior.badLines, failedQids: records.filter((r) => !r.ok).map((r) => r.qid), records }
}

/** 把 responses JSONL 解析成逐题记录（离线评分用）：`{qid, round, text}` 或 `{qid, texts:[...]}`。 */
export function recordsFromResponses(rows = [], items = []) {
  const byQid = new Map()
  for (const row of rows ?? []) {
    const qid = String(row?.qid ?? row?.id ?? '')
    if (!qid) continue
    if (!byQid.has(qid)) byQid.set(qid, { qid, ratings: [], texts: [] })
    const slot = byQid.get(qid)
    if (Array.isArray(row.texts)) {
      for (const [i, t] of row.texts.entries()) { slot.texts[i] = String(t).slice(0, 80); slot.ratings[i] = parseRating(t) }
    } else {
      const i = Number.isInteger(Number(row.round)) ? Math.max(0, Number(row.round) - 1) : slot.texts.length
      slot.texts[i] = String(row.text ?? '').slice(0, 80)
      slot.ratings[i] = parseRating(row.text)
    }
  }
  const meta = new Map(items.map((x) => [x.qid, x]))
  return [...byQid.values()].map((slot) => {
    const m = meta.get(slot.qid)
    return { ...slot, dimension: m?.dimension ?? 'default', dimensionName: m?.dimensionName ?? '', item: m?.item ?? '', ok: slot.ratings.length > 0 && slot.ratings.every((x) => x !== null) }
  })
}
