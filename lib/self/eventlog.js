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
import { sha256Hex } from '../util/hash.js'
import { ulid } from '../util/ids.js'
import { MindError } from '../errors.js'

/** 归档段目录：events.jsonl → events.d；其它路径 → 同目录下 <文件名>.d */
export function segmentsDirFor(filePath) {
  const base = path.basename(filePath)
  const name = base === 'events.jsonl' ? 'events.d' : `${base}.d`
  return path.join(path.dirname(filePath), name)
}

function manifestPathFor(filePath) {
  return path.join(segmentsDirFor(filePath), 'manifest.json')
}

/** 只读 manifest（不扫描目录） */
function readManifestFile(filePath) {
  const mp = manifestPathFor(filePath)
  if (!statSafe(mp)) return { exists: false, entries: [], error: null }
  try {
    const raw = JSON.parse(fs.readFileSync(mp, 'utf8'))
    if (!raw || !Array.isArray(raw.entries)) return { exists: true, entries: [], error: 'segment_manifest_invalid' }
    const entries = raw.entries
      .filter((e) => e && typeof e.name === 'string' && Number.isSafeInteger(e.first_sequence) && Number.isSafeInteger(e.last_sequence))
      .map((e) => ({ ...e }))
      .sort((a, b) => a.first_sequence - b.first_sequence)
    return { exists: true, entries, error: null }
  } catch (error) {
    return { exists: true, entries: [], error: `segment_manifest_corrupt:${error.message}` }
  }
}

/** 扫描段目录（manifest 丢失时的可读性兜底，同时用于恢复 manifest） */
function scanSegmentDir(dir) {
  const out = []
  let names = []
  try { names = fs.readdirSync(dir).filter((n) => /^seg-\d+-\d+.*\.jsonl$/.test(n)).sort() } catch { return out }
  for (const name of names) {
    const abs = path.join(dir, name)
    const st = statSafe(abs)
    if (!st || !st.isFile()) continue
    let buf
    try { buf = fs.readFileSync(abs) } catch { continue }
    const { items } = readJsonLines(abs)
    const seqs = items.map((e) => e?.sequence).filter((n) => Number.isSafeInteger(n))
    const m = /^seg-(\d+)-(\d+)/.exec(name)
    const first = seqs.length ? Math.min(...seqs) : (m ? Number(m[1]) : 0)
    const last = seqs.length ? Math.max(...seqs) : (m ? Number(m[2]) : 0)
    out.push({ name, first_sequence: first, last_sequence: last, count: seqs.length, bytes: buf.length, sha256: sha256Hex(buf), sealed_at: null, recovered: true })
  }
  return out
}

/** 列出已归档段（manifest 优先；缺失/损坏时回退扫描目录） */
export function listEventSegments(filePath) {
  const m = readManifestFile(filePath)
  if (m.exists && !m.error) return { entries: m.entries, manifestError: null, dir: segmentsDirFor(filePath) }
  const dir = segmentsDirFor(filePath)
  const scanned = scanSegmentDir(dir)
  return { entries: scanned, manifestError: m.error ?? (scanned.length ? 'segment_manifest_missing' : null), dir }
}

function writeManifest(filePath, entries) {
  const dir = segmentsDirFor(filePath)
  ensureDir(dir)
  const sorted = [...entries].sort((a, b) => a.first_sequence - b.first_sequence)
  const payload = { format: 'dsh-mind-events-segments', version: 1, updated_at: new Date().toISOString(), entries: sorted }
  const mp = manifestPathFor(filePath)
  const tmp = `${mp}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n')
  fs.renameSync(tmp, mp)
  return sorted
}

function segmentBytesAndCount(filePath) {
  const { entries, dir } = listEventSegments(filePath)
  let bytes = 0
  for (const e of entries) {
    const st = statSafe(path.join(dir, e.name))
    if (st?.isFile()) bytes += st.size
  }
  const active = statSafe(filePath)?.size ?? 0
  return { segmentBytes: bytes, activeBytes: active, totalBytes: bytes + active, segmentCount: entries.length, manifestCount: entries.reduce((n, e) => n + (Number(e.count) || 0), 0) }
}

/**
 * 把当前活动文件封存为一个不可变归档段（写 sha256 清单后清空活动文件）。
 * 只做本地文件操作，不改变 sequence。失败时不截断活动文件。
 * @returns {{ok:boolean, rotated?:boolean, reason?:string, error?:string, segment?:string, firstSequence?:number, lastSequence?:number, count?:number, sha256?:string}}
 */
export function sealActiveSegment(filePath, opts = {}) {
  const st = statSafe(filePath)
  if (!st || !st.isFile() || st.size === 0) return { ok: true, rotated: false, reason: 'empty' }
  if (hasTruncatedTail(filePath)) return { ok: false, rotated: false, error: 'active_tail_truncated' }
  const before = readManifestFile(filePath)
  if (before.error) return { ok: false, rotated: false, error: before.error }
  let raw
  try { raw = fs.readFileSync(filePath) } catch (error) { return { ok: false, rotated: false, error: error.message } }
  const text = raw.toString('utf8')
  const lines = text.split('\n').filter((l) => l.trim())
  if (!lines.length) return { ok: true, rotated: false, reason: 'empty' }
  const events = []
  for (const line of lines) {
    try {
      const ev = JSON.parse(line)
      if (!ev || !Number.isSafeInteger(ev.sequence)) return { ok: false, rotated: false, error: 'active_bad_event' }
      events.push(ev)
    } catch {
      return { ok: false, rotated: false, error: 'active_bad_line' }
    }
  }
  const first = events[0].sequence
  const last = events[events.length - 1].sequence
  const sha256 = sha256Hex(raw)
  const dir = segmentsDirFor(filePath)
  ensureDir(dir)
  const base = `seg-${String(first).padStart(8, '0')}-${String(last).padStart(8, '0')}.jsonl`
  let name = base
  let n = 1
  while (statSafe(path.join(dir, name))) {
    const existing = path.join(dir, name)
    try {
      if (sha256Hex(fs.readFileSync(existing)) === sha256) break
    } catch { /* fall through to next name */ }
    name = base.replace(/\.jsonl$/, `-${n}.jsonl`)
    n += 1
  }
  const target = path.join(dir, name)
  if (!statSafe(target)) {
    const tmp = `${target}.tmp`
    fs.writeFileSync(tmp, raw)
    fs.renameSync(tmp, target)
  }
  const existingEntries = before.exists ? before.entries : scanSegmentDir(dir).filter((e) => e.name !== name)
  if (!existingEntries.some((e) => e.name === name && e.sha256 === sha256)) {
    const entry = {
      name,
      first_sequence: first,
      last_sequence: last,
      count: events.length,
      bytes: raw.length,
      sha256,
      sealed_at: new Date(opts.nowMs ?? Date.now()).toISOString(),
    }
    const nowSt = statSafe(filePath)
    if (!nowSt || nowSt.size !== raw.length) return { ok: false, rotated: false, error: 'active_changed' }
    writeManifest(filePath, [...existingEntries, entry])
  }
  const nowSt = statSafe(filePath)
  if (nowSt && nowSt.size === raw.length) fs.truncateSync(filePath, 0)
  return { ok: true, rotated: true, segment: name, firstSequence: first, lastSequence: last, count: events.length, sha256 }
}

/** 校验归档段清单与每个段文件的 sha256/大小 */
export function verifyEventSegments(filePath) {
  const { dir, entries, manifestError } = listEventSegments(filePath)
  const errors = []
  if (manifestError) errors.push(manifestError)
  const checked = []
  for (const e of entries) {
    const abs = path.join(dir, e.name)
    const st = statSafe(abs)
    if (!st || !st.isFile()) { errors.push(`missing:${e.name}`); continue }
    if (Number.isFinite(e.bytes) && st.size !== e.bytes) errors.push(`size:${e.name}`)
    let sha = null
    try { sha = sha256Hex(fs.readFileSync(abs)) } catch { errors.push(`unreadable:${e.name}`); continue }
    if (e.sha256 && sha !== e.sha256) errors.push(`sha256:${e.name}`)
    checked.push({ name: e.name, bytes: st.size, sha256: sha, ok: !e.sha256 || sha === e.sha256 })
  }
  return { ok: errors.length === 0, dir, entries, checked, errors }
}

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
  const st = statSafe(filePath)
  if (st) {
    const tail = readTail(filePath)
    if (tail) {
      const lines = tail.split('\n').filter((l) => l.trim())
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const ev = JSON.parse(lines[i])
          if (Number.isSafeInteger(ev.sequence)) return ev.sequence
        } catch {
          // 尾部坏行：继续往前找
        }
      }
    }
  }
  const { entries } = listEventSegments(filePath)
  const last = entries.length ? entries[entries.length - 1] : null
  return last && Number.isSafeInteger(last.last_sequence) ? last.last_sequence : 0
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
  let segmentCount = 0
  try {
    const b = segmentBytesAndCount(filePath)
    bytes = b.totalBytes
    segmentCount = b.segmentCount
  } catch {
    bytes = statSafe(filePath)?.size ?? 0
  }
  let count = Number.isFinite(opts.count) ? opts.count : null
  if (count === null && bytes > 0) count = lastSequence(filePath)
  const byteRatio = capBytes > 0 ? bytes / capBytes : 0
  const countRatio = count !== null && hardCount > 0 ? count / hardCount : 0
  const ratio = Math.max(byteRatio, countRatio)
  const level = ratio >= 1 ? 'full' : ratio >= PORT.warnRatio ? 'warn' : 'ok'
  return { ok: level !== 'full', level, bytes, count, capBytes, hardCount, ratio: Number(ratio.toFixed(4)), segmentCount }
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
  let rotation = null
  const segmentBytes = Number.isFinite(opts.segmentBytes) ? opts.segmentBytes : PORT.eventsSegmentBytes
  if (opts.rotate !== false && segmentBytes > 0) {
    try {
      const st = statSafe(filePath)
      if (st && st.size >= segmentBytes) rotation = sealActiveSegment(filePath, { nowMs: now })
    } catch (error) {
      rotation = { ok: false, error: error.message }
    }
  }
  return { ok: true, event: ev, capacity, ...(rotation?.rotated ? { segment: rotation.segment } : {}), ...(rotation && rotation.ok === false ? { rotationError: rotation.error } : {}) }
}

/**
 * 读取事件（可按 sequence 过滤）。
 * @param {string} filePath
 * @param {{fromSequence?: number, limit?: number}} [opts]
 */
export function readEvents(filePath, opts = {}) {
  const segments = listEventSegments(filePath)
  let items = []
  let badLines = []
  let truncatedTail = false
  for (const e of segments.entries) {
    const segPath = path.join(segments.dir, e.name)
    const r = readJsonLines(segPath)
    items = items.concat(r.items)
    if (r.badLines.length) badLines = badLines.concat(r.badLines.map((b) => b.index ?? b))
    if (r.truncatedTail) truncatedTail = true
  }
  const active = readJsonLines(filePath)
  items = items.concat(active.items)
  if (active.badLines.length) badLines = badLines.concat(active.badLines.map((b) => b.index ?? b))
  if (active.truncatedTail) truncatedTail = true
  const from = Number.isSafeInteger(opts.fromSequence) ? opts.fromSequence : null
  let out = items.filter((e) => e && Number.isSafeInteger(e.sequence))
  out.sort((a, b) => a.sequence - b.sequence)
  if (from !== null) out = out.filter((e) => e.sequence > from)
  if (Number.isSafeInteger(opts.limit)) out = out.slice(0, opts.limit)
  return { events: out, badLines, truncatedTail, segments: segments.entries.length, ...(segments.manifestError ? { manifestError: segments.manifestError } : {}) }
}

/**
 * 完整性扫描（§10.7-1：缺口/重复/乱序；§10.7-4：尾部损坏）。
 */
export function scanIntegrity(filePath) {
  const read = readEvents(filePath)
  const events = read.events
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
  const segVerify = verifyEventSegments(filePath)
  const st = statSafe(filePath)
  const segmentBytes = segVerify.entries.reduce((n, e) => n + (Number(e.bytes) || 0), 0)
  return {
    ok: gaps.length === 0 && outOfOrder.length === 0 && dupIds.length === 0 && read.badLines.length === 0 && !read.truncatedTail && segVerify.ok,
    count: events.length,
    lastSequence: events.length ? events[events.length - 1].sequence : 0,
    gaps,
    outOfOrder,
    duplicateIds: dupIds,
    badLines: read.badLines,
    truncatedTail: read.truncatedTail,
    segmentErrors: segVerify.errors,
    segments: { count: segVerify.entries.length, ok: segVerify.ok, bytes: segmentBytes },
    bytes: (st?.size ?? 0) + segmentBytes,
  }
}

/** 容量监控（§10.7-2/3） */
export function capacity(filePath, opts = {}) {
  const seg = segmentBytesAndCount(filePath)
  const bytes = seg.totalBytes
  const softCap = opts.softCapBytes ?? 256 * 1024 * 1024
  const warn = opts.warnRatio ?? 0.8
  const ratio = bytes / softCap
  return {
    bytes,
    activeBytes: seg.activeBytes,
    segmentBytes: seg.segmentBytes,
    segmentCount: seg.segmentCount,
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
