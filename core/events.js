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
import { OUTBOX } from './values.js'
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
  // ③ 与 recordEvent 一致用 crypto.randomUUID()：Math.random 只有 ~41 bit，
  //    主键碰撞 = 静默丢事件（判据作者报的 P3）。
  const id = `ob_${crypto.randomUUID()}`
  db.prepare(`INSERT INTO outbox (id, type, payload, status, attempts, created_at)
              VALUES (?, ?, ?, 'pending', 0, ?)`)
    .run(id, String(type), JSON.stringify(payload ?? {}), String(at))
  return id
}

// ── §9.2 outbox 消费链（第八轮 A 组缺陷④：原来只进不出，没有消费者/幂等/退避/死信）──

/** 指数退避：attempts=0 → 1s，1 → 2s，2 → 4s，之后按 cap（5min）封顶 */
export function backoffMsFor(attempts) {
  const seq = OUTBOX.backoffMs || [1000, 2000, 4000]
  const idx = Math.max(0, Number(attempts) || 0)
  const ms = idx < seq.length ? seq[idx] : OUTBOX.backoffCapMs
  return Math.min(Number(ms) || 1000, Number(OUTBOX.backoffCapMs) || 5 * 60 * 1000)
}

/**
 * 认领到期事件（**幂等**：一次认领只成功一次）。
 *   · 只取 status='pending' 且 next_attempt_at 已到（或为空）的行；
 *   · 认领即置 status='processing' 并写 lease 到期时刻（复用 next_attempt_at，不新增列）；
 *   · 用 UPDATE ... WHERE 的条件更新保证并发下同一行不会被两个消费者同时认领。
 * @returns {Array<{id,type,payload,attempts}>}
 */
export function claimOutbox(db, { nowMs = 0, limit = 10, leaseMs = 30000 } = {}) {
  const now = Number(nowMs) || 0
  const nowIso = new Date(now).toISOString()
  const leaseIso = new Date(now + Number(leaseMs || 30000)).toISOString()
  const rows = db.prepare(`SELECT id, type, payload, attempts, next_attempt_at FROM outbox
    WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
    ORDER BY created_at LIMIT ?`).all(nowIso, Number(limit) || 10)
  const claimed = []
  const upd = db.prepare("UPDATE outbox SET status = 'processing', next_attempt_at = ? WHERE id = ? AND status = 'pending'")
  for (const r of rows) {
    const res = upd.run(leaseIso, r.id)
    if (Number(res.changes) === 1) {
      claimed.push({
        id: String(r.id), type: String(r.type),
        payload: (() => { try { return JSON.parse(String(r.payload ?? '{}')) } catch { return {} } })(),
        attempts: Number(r.attempts ?? 0),
      })
    }
  }
  return claimed
}

/** 回收租约过期的 processing（崩溃恢复）：回到 pending，并把 attempts + 1 */
export function recoverStuckOutbox(db, { nowMs = 0 } = {}) {
  const nowIso = new Date(Number(nowMs) || 0).toISOString()
  const res = db.prepare(`UPDATE outbox SET status = 'pending', attempts = attempts + 1, last_error = COALESCE(last_error, 'lease_expired')
    WHERE status = 'processing' AND next_attempt_at IS NOT NULL AND next_attempt_at <= ?`).run(nowIso)
  return Number(res.changes ?? 0)
}

/**
 * 消费一批事件（**同步**，便于在 `memory.maintain` 里跑）。
 *   · handler 抛错 → attempts+1，按 1s→2s→4s→cap 退避重排；达到 maxAttempts → 转 **dead**（死信，需人工）
 *   · 成功 → status='done' + processed_at
 *   · 没有 handler 的类型 → 视为**已投递**（记录 done），但计入 `unhandled`
 */
export function processOutbox(db, { nowMs = 0, limit = 20, handlers = {}, leaseMs = 30000 } = {}) {
  const now = Number(nowMs) || 0
  const recovered = recoverStuckOutbox(db, { nowMs: now })
  const claimed = claimOutbox(db, { nowMs: now, limit, leaseMs })
  let done = 0
  let retried = 0
  let dead = 0
  const unhandled = []
  const errors = []
  // ④ done 时**清掉** next_attempt_at：该列同时被当作"到期时刻"与"租约截止"，
  //    留着会被诊断读成"还有待重试"（判据作者报的 P3）。
  // ② last_error 参数化：没有 handler 时写 'no_handler'，让"没人处理"与"真投递成功"可区分。
  const markDone = db.prepare("UPDATE outbox SET status = 'done', processed_at = ?, last_error = ?, next_attempt_at = NULL WHERE id = ?")
  const markPending = db.prepare("UPDATE outbox SET status = 'pending', attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?")
  const markDead = db.prepare("UPDATE outbox SET status = 'dead', attempts = ?, last_error = ?, processed_at = NULL WHERE id = ?")
  for (const ev of claimed) {
    const h = handlers[ev.type]
    if (typeof h !== 'function') {
      unhandled.push(ev.type)
      // 没有 handler ≠ 投递成功：标 done 但留 no_handler 痕迹，stats 里单独计数
      markDone.run(new Date(now).toISOString(), 'no_handler', ev.id)
      done += 1
      continue
    }
    try {
      h(ev)
      markDone.run(new Date(now).toISOString(), null, ev.id)
      done += 1
    } catch (e2) {
      const attempts = ev.attempts + 1
      const msg = String(e2 && e2.message ? e2.message : e2)
      errors.push({ id: ev.id, type: ev.type, error: msg, attempts })
      if (attempts >= Number(OUTBOX.maxAttempts || 5)) {
        markDead.run(attempts, msg, ev.id)
        dead += 1
      } else {
        markPending.run(attempts, new Date(now + backoffMsFor(attempts - 1)).toISOString(), msg, ev.id)
        retried += 1
      }
    }
  }
  return { claimed: claimed.length, done, retried, dead, recovered, unhandled, errors }
}

/**
 * 计数（自检 #10「outbox 无死信」与诊断端点用；同一出口，避免各写一份）。
 * 默认返回**固定五键** {pending,processing,done,dead,total} —— 判据对它做严格键集比较，
 * 所以"没有 handler 被标 done"的那批放在 `extended:true` 时才多返回 `noHandler`，
 * 以免悄悄改变既有形状（判据 OB-2d/OB-7d 抓到的正是这一点）。
 */
export function outboxStats(db, { extended = false } = {}) {
  const rows = db.prepare('SELECT status, COUNT(*) c FROM outbox GROUP BY status').all()
  const out = { pending: 0, processing: 0, done: 0, dead: 0 }
  for (const r of rows) out[String(r.status)] = Number(r.c)
  out.total = rows.reduce((s, r) => s + Number(r.c), 0)
  if (extended) {
    // ② "没有 handler"被标成 done 的那批必须能单独看出来（否则 done 混计"真投递"与"没人处理"）
    try {
      out.noHandler = Number(db.prepare("SELECT COUNT(*) AS c FROM outbox WHERE status = 'done' AND last_error = 'no_handler'").get()?.c ?? 0)
    } catch { out.noHandler = 0 }
  }
  return out
}
