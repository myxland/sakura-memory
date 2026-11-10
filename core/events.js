/**
 * §5.8 时间语义与事件回放 + §5.7 生命周期作业 + §4.4 访问记录
 *
 * 关键纪律（文档原话）：
 *   · 事件筛选：`event_time ≤ T`，同一时刻按 `seq` 定序（§5.8.2）
 *   · `created_at > T` 的记录在 T 时刻**尚不存在**（§5.8.2 #4）
 *   · **不得**用当前状态反推历史；历史不全时要显式标记 `historyIncomplete`（§5.8.5）
 *   · 生命周期：`active --180d--> dormant --90d--> archived`，起点是**进入 dormant 的时刻**
 *     `archived→active` 只能显式恢复，每次 ≤3 条并写审计（§5.7）
 *   · 访问：只有 `actor=user` 且 `access_source ∈ {explicit_query, user_detail_view, timeline_view}`
 *     才更新 `last_user_accessed_at`；`admin_view` 不在名单（§4.4）
 */
import crypto from 'node:crypto'
import { getParam } from './params.js'

const DAY = 86400000

/** §5.8.6 事件类别（文档给的是语义类别；字面量属实现自设，已在 registry 登记） */
export const EVENT_KINDS = Object.freeze(['created', 'reinforced', 'corrected', 'status', 'restored'])

const USER_ACCESS_SOURCES = new Set(['explicit_query', 'user_detail_view', 'timeline_view'])

/** 写一条记忆事件（§5.8.5 的写入时机：created/status/corrected/restored/reinforced） */
export function recordEvent(db, { memoryId, kind, at, seq, payload = null }) {
  if (!EVENT_KINDS.includes(kind)) {
    const err = new Error(`事件类别不属于 ${EVENT_KINDS.join('/')}：${kind}`)
    err.code = 'VALIDATION_ERROR'
    throw err
  }
  const nextSeq = seq ?? (db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM memory_events').get().s)
  const id = `ev_${crypto.randomUUID()}`
  db.prepare('INSERT INTO memory_events (id, memory_id, kind, at, seq, payload) VALUES (?,?,?,?,?,?)')
    .run(id, String(memoryId), kind, String(at), Number(nextSeq), payload == null ? null : JSON.stringify(payload))
  return { id, memoryId, kind, at, seq: Number(nextSeq) }
}

/** §5.8.2：筛 `event_time ≤ T`，同一时刻按 seq 定序 */
export function eventsUpTo(events, T) {
  const limit = new Date(T).getTime()
  return Array.from(events || [])
    .filter((e) => new Date(e.at ?? e.event_time ?? e.eventTime).getTime() <= limit)
    .sort((a, b) => {
      const d = new Date(a.at ?? a.event_time).getTime() - new Date(b.at ?? b.event_time).getTime()
      if (d !== 0) return d
      return Number(a.seq ?? 0) - Number(b.seq ?? 0)
    })
}

/** §5.8.2 #4：T 时刻该记录是否已存在 */
export function visibleAt(memory, T) {
  const created = memory?.createdAt ?? memory?.created_at
  if (!created) return false
  return new Date(created).getTime() <= new Date(T).getTime()
}

/**
 * Q7（人类 2026-11-10 裁决）：**事件历史完整性**必须独立于"事件是否存在"来判定。
 *
 * 四态（唯一口径，`stateAt` 与 `eval.replayStateAt` 共用）：
 *
 * | 事件记录情况 | historyIncomplete | approximate | reason |
 * |---|---|---|---|
 * | 完全没有事件日志 | true | true | `no_event_log` |
 * | 有 created，但**没有证据**证明 T 之前历史完整 | true | true | `history_incomplete` |
 * | 有 created，且能**证明** T 之前历史完整 | false | false | 无 |
 * | 有部分事件，但明确缺失/断档/覆盖不足 | true | true | `history_incomplete` |
 *
 * 「完整性证据」**只能来自显式声明**，不能从"只有一条 created"反推：
 *   · 调用方声明 `opts.completeness === 'verified'`（宿主/评测 harness 已核对事件表无缺口）；或
 *   · 事件流里有**水位标记**：某条 `kind === 'history_complete'`（或 `payload.complete === true`）且 `event_time ≤ T`。
 * 宁可报告"不完整"，也不因为找到一条 `created` 就声称重建成功。
 *
 * @returns {{ complete: boolean, reason: string|null, evidence: string|null }}
 */
export function historyCompleteness(memory, eventsPast, opts = {}) {
  const list = Array.from(eventsPast || [])
  if (list.length === 0) return { complete: false, reason: 'no_event_log', evidence: null }
  const declared = String(opts.completeness ?? opts.historyCompleteness ?? '')
  if (declared === 'verified' || declared === 'complete') {
    return { complete: true, reason: null, evidence: 'declared' }
  }
  for (const e of list) {
    const kind = String(e?.kind ?? e?.type ?? '')
    const p = (() => {
      const raw = e?.payload
      if (raw == null) return {}
      if (typeof raw === 'object') return raw
      try { return JSON.parse(String(raw)) } catch { return {} }
    })()
    if (kind === 'history_complete' || p?.complete === true || p?.history_complete === true) {
      return { complete: true, reason: null, evidence: 'watermark' }
    }
  }
  // 有事件但**没有**完整性证据 → 保守判为不完整
  return { complete: false, reason: 'history_incomplete', evidence: null }
}

/**
 * §5.8.5：按事件重建 T 时刻的状态。
 * 历史不全（最早的 created 事件晚于记录创建时间，或根本没有 created）→ historyIncomplete=true，
 * **不得**用当前 status 冒充历史状态。
 */
export function stateAt(memoryOrPayload, eventsMaybe, tMaybe, optsMaybe) {
  let memory = memoryOrPayload
  let events = eventsMaybe
  let T = tMaybe
  let opts = optsMaybe ?? {}
  if (memoryOrPayload && typeof memoryOrPayload === 'object' && ('events' in memoryOrPayload)) {
    memory = memoryOrPayload.memory
    events = memoryOrPayload.events
    const argT = (typeof eventsMaybe === 'string' || typeof eventsMaybe === 'number' || eventsMaybe instanceof Date)
      ? eventsMaybe : tMaybe
    T = memoryOrPayload.T ?? memoryOrPayload.at ?? argT
    opts = memoryOrPayload.opts ?? optsMaybe ?? {}
  }
  if (!visibleAt(memory, T)) return { status: null, historyIncomplete: false, exists: false, approximate: false }

  const all = Array.from(events || [])
  const hasIds = all.some((e) => (e.memoryId ?? e.memory_id) !== undefined)
  const mine = hasIds ? all.filter((e) => String(e.memoryId ?? e.memory_id) === String(memory.id)) : all
  const past = eventsUpTo(mine, T)
  const completeness = historyCompleteness(memory, past, opts)
  const created = past.find((e) => (e.kind ?? e.type) === 'created')
  if (!created) {
    // 没有 created 事件 → 无法确认初始状态（不得用当前 status 冒充历史）
    // Q7 裁决：**返回值必须显式标注"近似"**，让调用方不必读注释就知道这不是权威重放。
    return {
      status: null, historyIncomplete: true, incomplete: true, exists: true,
      approximate: true, reason: 'no_event_log',
      // P-6 裁决：`evidence` 是契约字段，取值恒为 `declared | watermark | null`（不得缺字段）
      evidence: null,
    }
  }
  let status = created.payload ? (safeParse(created.payload)?.status ?? 'active') : 'active'
  for (const e of past) {
    const kind = e.kind ?? e.type
    if (kind === 'status') {
      const p = safeParse(e.payload) || {}
      if (p.to) status = p.to
      else if (e.to) status = e.to
    }
    if (kind === 'restored') status = 'active'
  }
  // Q7 统一口径：**有没有 created 不等于历史完整**。只有拿到显式完整性证据
  // （调用方声明 verified / 事件流里有水位标记）才敢说"权威重建"；否则保守判不完整并标近似。
  if (completeness.complete) {
    return { status, historyIncomplete: false, incomplete: false, exists: true, approximate: false, reason: null, evidence: completeness.evidence }
  }
  return {
    status, historyIncomplete: true, incomplete: true, exists: true,
    approximate: true, reason: completeness.reason ?? 'history_incomplete', evidence: null,
  }
}

function safeParse(x) {
  if (x == null) return null
  if (typeof x === 'object') return x
  try { return JSON.parse(x) } catch { return null }
}

/** §5.7：archived → active 只能显式恢复，每次 ≤3 条并写审计 */
export function restore(db, ids) {
  const list = Array.from(ids || [])
  const maxItems = (() => { try { return Number(getParam('memory.lifecycle').restoreMaxItems ?? 3) } catch { return 3 } })()
  if (list.length === 0) return { ok: true, restored: [] }
  if (list.length > maxItems) {
    const err = new Error(`每次最多恢复 3 条（§5.7），本次 ${list.length} 条`)
    err.code = 'VALIDATION_ERROR'
    err.reasonCode = 'FIELD_OUT_OF_RANGE'
    throw err
  }
  const at = new Date().toISOString()
  const done = []
  for (const id of list) {
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id))
    if (!row) {
      const err = new Error(`记忆不存在：${id}`)
      err.code = 'NOT_FOUND'
      throw err
    }
    if (row.status !== 'archived') {
      const err = new Error(`只有 archived 可恢复（§5.7），${id} 当前是 ${row.status}`)
      err.code = 'VALIDATION_ERROR'
      throw err
    }
    db.prepare("UPDATE memories SET status = 'active', dormant_since = NULL WHERE id = ?").run(String(id))
    recordEvent(db, { memoryId: id, kind: 'restored', at, payload: { from: 'archived', to: 'active' } })
    db.prepare(`INSERT INTO audit_logs (at, action, target_type, target_id, actor, detail)
                VALUES (?, 'memory_restored', 'memory', ?, 'user', ?)`).run(at, String(id), 'archived→active')
    done.push(String(id))
  }
  return { ok: true, restored: done }
}

/**
 * §5.7 生命周期作业：把到期的记录推进一档，并**写入 dormant_since**（否则 90 天无从计算）。
 * 返回 { toDormant: [ids], toArchived: [ids] }
 */
export function applyLifecycle(db, nowMs = Date.now(), opts = {}) {
  // 作业必须与纯函数同源：天数来自 §11 参数（原来是硬编码 180/90，改参数作业不跟着变）
  let p = {}
  try { p = getParam('memory.lifecycle') ?? {} } catch { p = {} }
  const dormantAfterDays = Number(opts.dormantAfterDays ?? p.dormantAfterDays ?? 180)
  const archiveAfterDays = Number(opts.archiveAfterDays ?? p.archiveAfterDays ?? 90)
  const toDormant = []
  const toArchived = []
  const at = new Date(nowMs).toISOString()

  for (const row of db.prepare("SELECT * FROM memories WHERE status = 'active'").all()) {
    // §5.7：lifecycle_anchor = max(created_at, last_user_accessed_at, last_reinforced_at)
    // 必须与纯函数版（decay.js 的 lifecycleAnchorMs）同口径，否则"用户刚看过"会被作业误沉。
    const anchor = Math.max(
      new Date(row.created_at ?? 0).getTime(),
      new Date(row.last_user_accessed_at ?? 0).getTime(),
      new Date(row.last_reinforced_at ?? 0).getTime(),
    )
    if ((nowMs - anchor) / DAY >= dormantAfterDays) {
      db.prepare("UPDATE memories SET status = 'dormant', dormant_since = ? WHERE id = ?").run(at, row.id)
      recordEvent(db, { memoryId: row.id, kind: 'status', at, payload: { from: 'active', to: 'dormant' } })
      toDormant.push(row.id)
    }
  }

  for (const row of db.prepare("SELECT * FROM memories WHERE status = 'dormant'").all()) {
    if (!row.dormant_since) continue // 起点未知 → 不推进（宁可不归档，也不能凭空算 90 天）
    if ((nowMs - new Date(row.dormant_since).getTime()) / DAY >= archiveAfterDays) {
      db.prepare("UPDATE memories SET status = 'archived' WHERE id = ?").run(row.id)
      recordEvent(db, { memoryId: row.id, kind: 'status', at, payload: { from: 'dormant', to: 'archived' } })
      toArchived.push(row.id)
    }
  }
  return { toDormant, toArchived }
}

/** §4.4：记录一次访问；只有 user + 三个来源才更新 last_user_accessed_at */
export function recordAccess(db, payload) {
  const p = payload || {}
  const at = p.at ?? new Date().toISOString()
  const actor = p.actor ?? 'user'
  const source = p.accessSource ?? p.access_source
  db.prepare('INSERT INTO access_log (memory_id, actor, access_source, query, channel, at) VALUES (?,?,?,?,?,?)')
    .run(p.memoryId ?? p.memory_id ?? null, actor, source, p.query ?? null, p.channel ?? null, at)
  const updates = actor === 'user' && USER_ACCESS_SOURCES.has(source)
  if (updates) {
    db.prepare('UPDATE memories SET last_user_accessed_at = ? WHERE id = ?').run(at, String(p.memoryId ?? p.memory_id))
  }
  return { ok: true, updatesUserAccess: updates, actor, accessSource: source, at }
}

/**
 * §9.2 outbox：事件与写库**同一事务**（这里由调用方提供事务边界）
 * `emitOutbox(db, type, payload, at)` 必须与业务写入同事务，失败即整体回滚。
 */
export function emitOutbox(db, type, payload = {}, at = '') {
  const id = `ob_${Math.random().toString(36).slice(2, 10)}`
  db.prepare(`INSERT INTO outbox (id, type, payload, status, attempts, created_at)
              VALUES (?, ?, ?, 'pending', 0, ?)`)
    .run(id, String(type), JSON.stringify(payload ?? {}), String(at))
  return id
}
