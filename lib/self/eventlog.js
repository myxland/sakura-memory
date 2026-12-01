/**
 * 事件流：L-Self 的唯一真源（append-only，只追加、不改写）。
 *
 * 设计依据：v4.0 §5.1（只追加、可重建）、§5.2（写入协议、sequence 单调、尾部损坏检测）、
 * §5.10（事件行**只存元数据**，正文外置）、附录 E.1（字段与必填约束）、§10.7-1/4。
 *
 * 关键约束：
 * - 事件行**禁止出现任何形式的正文**（明文/密文/base64 片段都不行）。
 * - sequence 由文件尾部推导（真源即顺序来源），不依赖数据库。
 * - 尾部半行/坏行必须可检测，且不得让整库不可读。
 */

import path from 'node:path'
import fs from 'node:fs'
import { EVENT_TYPES, VERSIONS, PORT } from '../constants.js'
import { appendJsonLineSync, readJsonLines, readLinesTolerant, statSafe, ensureDir } from '../util/atomic.js'
import { ulid } from '../util/ids.js'
import { MindError } from '../errors.js'

/** 允许出现在事件行里的字段（其余一律拒绝，防止正文混入） */
export const EVENT_FIELDS = Object.freeze([
  'event_id',
  'sequence',
  'schema_version',
  'created_at',
  'session_id',
  'type',
  'refs',
  'verdict',
  'topic',
  'scene',
  'source',
  'payload_ref',
  'payload_kind',
  'payload_hash',
  'payload_commit_seq',
  'sensitivity',
  'writer_epoch',
  'note',
])

/** 明确禁止出现的正文字段名（出现即拒绝写入） */
export const FORBIDDEN_FIELDS = Object.freeze(['text', 'content', 'body', 'quote', 'detail', 'gist', 'text_cipher', 'ciphertext'])

const VERDICTS = new Set(['confirmed', 'refuted', 'refined'])
const REF_REQUIRED = new Set(['revise', 'reunion', 'evidence_link'])
const SOURCES = new Set(['user', 'agent', 'system', 'plugin', 'import', 'dream', 'external'])

/**
 * 校验一个事件对象（不写盘）。
 * @returns {{ok: true} | {ok: false, reason: string}}
 */
export function validateEvent(ev) {
  if (!ev || typeof ev !== 'object') return { ok: false, reason: '事件必须是对象' }
  for (const k of Object.keys(ev)) {
    if (FORBIDDEN_FIELDS.includes(k) && ev[k] != null && ev[k] !== '') {
      return { ok: false, reason: `事件行禁止包含正文字段 ${k}（正文必须外置，§5.10）` }
    }
    if (!EVENT_FIELDS.includes(k)) {
      return { ok: false, reason: `未登记的事件字段 ${k}（防止隐式契约，附录 E.1）` }
    }
  }
  for (const k of ['event_id', 'schema_version', 'created_at', 'session_id', 'type', 'source']) {
    if (ev[k] == null || ev[k] === '') return { ok: false, reason: `缺少必填字段 ${k}` }
  }
  if (!EVENT_TYPES.includes(ev.type)) return { ok: false, reason: `未知事件类型 ${ev.type}` }
  if (!SOURCES.has(ev.source)) return { ok: false, reason: `未知来源 ${ev.source}` }
  if (!Number.isSafeInteger(ev.schema_version)) return { ok: false, reason: 'schema_version 必须是安全整数' }
  if (ev.schema_version > VERSIONS.EVENT_SCHEMA_VERSION) {
    return { ok: false, reason: `schema_version ${ev.schema_version} 高于本实现支持的 ${VERSIONS.EVENT_SCHEMA_VERSION}` }
  }
  if (ev.refs !== undefined) {
    if (!Array.isArray(ev.refs)) return { ok: false, reason: 'refs 必须是数组' }
    if (ev.refs.some((r) => typeof r !== 'string' || !r)) return { ok: false, reason: 'refs 只能是非空字符串 id' }
  }
  if (REF_REQUIRED.has(ev.type) && (!Array.isArray(ev.refs) || ev.refs.length === 0)) {
    return { ok: false, reason: `${ev.type} 必须带 refs（指回原判断/原话，§5.4）` }
  }
  if (ev.verdict !== undefined && !VERDICTS.has(ev.verdict)) {
    return { ok: false, reason: `verdict 只能是 confirmed/refuted/refined` }
  }
  if (ev.payload_ref) {
    if (!ev.payload_commit_seq || !Number.isSafeInteger(ev.payload_commit_seq)) {
      return { ok: false, reason: '带 payload_ref 的事件必须带 payload_commit_seq（切点判据，§10.1）' }
    }
    if (!ev.payload_kind || !['plain', 'enc'].includes(ev.payload_kind)) {
      return { ok: false, reason: 'payload_kind 只能是 plain/enc' }
    }
  }
  if (ev.topic !== undefined && typeof ev.topic === 'string' && ev.topic.length > 12) {
    return { ok: false, reason: 'topic 不超过 12 字（§5.6）' }
  }
  return { ok: true }
}

/** 读文件尾部若干字节（用于快速取最后一条完整事件） */
function readTail(filePath, bytes = 65536) {
  const st = statSafe(filePath)
  if (!st || !st.isFile() || st.size === 0) return ''
  const start = Math.max(0, st.size - bytes)
  const fd = fs.openSync(filePath, 'r')
  try {
    const len = st.size - start
    const buf = Buffer.allocUnsafe(len)
    fs.readSync(fd, buf, 0, len, start)
    return buf.toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * 取最后一条完整事件的 sequence（真源即顺序来源）。
 * @returns {number} 空文件返回 0
 */
export function lastSequence(filePath) {
  if (!statSafe(filePath)) return 0
  const tail = readTail(filePath)
  if (!tail) return 0
  const lines = tail.split('\n').filter((l) => l.trim())
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const ev = JSON.parse(lines[i])
      if (Number.isSafeInteger(ev.sequence)) return ev.sequence
    } catch {
      // 尾部坏行：继续往前找
    }
  }
  return 0
}

/**
 * 尾部是否被截断（最后一行没有换行符）。
 * §10.7-4：截断时**拒绝**继续写入有身份影响的事件，先诊断处置。
 */
export function hasTruncatedTail(filePath) {
  const st = statSafe(filePath)
  if (!st || st.size === 0) return false
  const tail = readTail(filePath, 4096)
  if (!tail) return false
  return !tail.endsWith('\n')
}

/**
 * 追加一条事件。
 * @param {string} filePath events.jsonl 的路径
 * @param {object} input 事件（event_id/sequence 可省略，自动补齐）
 * @param {{sessionId?: string, nowMs?: number, writerEpoch?: number,
 *          guard?: () => {ok:boolean, reason:string}, allowTruncated?: boolean}} [opts]
 * @returns {{ok:true, event:object} | {ok:false, error:string, reason?:string}}
 */
/**
 * 事件流容量（§10.7-3）：字节 80% 告警、100% 拒绝；事件数上限同理。
 * @returns {{ok:boolean, level:'ok'|'warn'|'full', bytes:number, count:number|null,
 *            capBytes:number, hardCount:number, ratio:number}}
 */
export function eventCapacity(filePath, opts = {}) {
  const capBytes = Number.isFinite(opts.capBytes) ? opts.capBytes : PORT.eventsSoftCapBytes
  const hardCount = Number.isFinite(opts.hardCount) ? opts.hardCount : PORT.eventsHardCapCount
  let bytes = 0
  try {
    bytes = statSafe(filePath)?.size ?? 0
  } catch {
    bytes = 0
  }
  const count = Number.isFinite(opts.count) ? opts.count : null
  const byteRatio = capBytes > 0 ? bytes / capBytes : 0
  const countRatio = count !== null && hardCount > 0 ? count / hardCount : 0
  const ratio = Math.max(byteRatio, countRatio)
  const level = ratio >= 1 ? 'full' : ratio >= PORT.warnRatio ? 'warn' : 'ok'
  return { ok: level !== 'full', level, bytes, count, capBytes, hardCount, ratio: Number(ratio.toFixed(4)) }
}

export function appendEvent(filePath, input, opts = {}) {
  const now = opts.nowMs ?? Date.now()
  if (opts.guard) {
    const g = opts.guard()
    if (!g.ok) return { ok: false, error: g.reason, reason: 'STALE_WRITER_EPOCH' }
  }
  if (!opts.allowTruncated && hasTruncatedTail(filePath)) {
    return {
      ok: false,
      error: '事件流尾部被截断：拒绝写入（先按 §10.7 处置，不得在损坏流上继续追加）',
      reason: 'EVENTS_TRUNCATED',
    }
  }
  const ev = {
    event_id: input.event_id ?? ulid(now),
    sequence: input.sequence ?? lastSequence(filePath) + 1,
    schema_version: input.schema_version ?? VERSIONS.EVENT_SCHEMA_VERSION,
    created_at: input.created_at ?? new Date(now).toISOString(),
    session_id: input.session_id ?? opts.sessionId ?? 'sess_local',
    ...input,
  }
  const check = validateEvent(ev)
  if (!check.ok) return { ok: false, error: check.reason, reason: 'VALIDATION_ERROR' }
  ensureDir(path.dirname(filePath))
  const capacity = eventCapacity(filePath, { capBytes: opts.capBytes, hardCount: opts.hardCount, count: opts.count })
  if (!capacity.ok) {
    return { ok: false, error: '事件流容量已满：拒绝写入（§10.7-3）', reason: 'capacity_full', capacity }
  }
  const res = appendJsonLineSync(filePath, ev)
  if (!res.ok) return { ok: false, error: `追加失败：${res.error?.message ?? 'unknown'}` }
  return { ok: true, event: ev, capacity }
}

/**
 * 读取事件（可按 sequence 过滤）。
 * @param {string} filePath
 * @param {{fromSequence?: number, limit?: number}} [opts]
 */
export function readEvents(filePath, opts = {}) {
  const { items, badLines, truncatedTail } = readJsonLines(filePath)
  const from = Number.isSafeInteger(opts.fromSequence) ? opts.fromSequence : null
  let out = items.filter((e) => e && Number.isSafeInteger(e.sequence))
  out.sort((a, b) => a.sequence - b.sequence)
  if (from !== null) out = out.filter((e) => e.sequence > from)
  if (Number.isSafeInteger(opts.limit)) out = out.slice(0, opts.limit)
  return { events: out, badLines, truncatedTail }
}

/**
 * 完整性扫描（§10.7-1：缺口/重复/乱序；§10.7-4：尾部损坏）。
 */
export function scanIntegrity(filePath) {
  const { items, badLines, truncatedTail } = readJsonLines(filePath)
  const events = items.filter((e) => e && Number.isSafeInteger(e.sequence)).sort((a, b) => a.sequence - b.sequence)
  const seenIds = new Map()
  const dupIds = []
  const gaps = []
  const outOfOrder = []
  let expected = 1
  for (const e of events) {
    if (e.sequence !== expected) {
      if (e.sequence < expected) outOfOrder.push(e.sequence)
      else gaps.push({ from: expected, to: e.sequence - 1 })
      expected = e.sequence + 1
    } else {
      expected += 1
    }
    if (seenIds.has(e.event_id)) dupIds.push(e.event_id)
    else seenIds.set(e.event_id, e.sequence)
  }
  const st = statSafe(filePath)
  return {
    ok: gaps.length === 0 && outOfOrder.length === 0 && dupIds.length === 0 && badLines.length === 0 && !truncatedTail,
    count: events.length,
    lastSequence: events.length ? events[events.length - 1].sequence : 0,
    gaps,
    outOfOrder,
    duplicateIds: dupIds,
    badLines: badLines.map((b) => b.index),
    truncatedTail,
    bytes: st?.size ?? 0,
  }
}

/** 容量监控（§10.7-2/3） */
export function capacity(filePath, opts = {}) {
  const st = statSafe(filePath)
  const bytes = st?.size ?? 0
  const softCap = opts.softCapBytes ?? 256 * 1024 * 1024
  const warn = opts.warnRatio ?? 0.8
  const ratio = bytes / softCap
  return {
    bytes,
    softCapBytes: softCap,
    ratio,
    level: ratio >= 1 ? 'full' : ratio >= warn ? 'warn' : 'ok',
  }
}

/** 事件计数（不解析内容，按行数快速估算） */
export function countLines(filePath) {
  const { lines } = readLinesTolerant(filePath)
  return lines.length
}

/** 构造一个最小合法事件（供上层补齐字段） */
export function makeEvent(partial) {
  const now = Date.now()
  return {
    event_id: ulid(now),
    schema_version: VERSIONS.EVENT_SCHEMA_VERSION,
    created_at: new Date(now).toISOString(),
    source: 'agent',
    ...partial,
  }
}

export { FORBIDDEN_FIELDS as __forbidden }
