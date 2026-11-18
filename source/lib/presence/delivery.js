/**
 * 交付语义（§7.9 五条路径里可落地的部分）。
 *
 * 三件事：
 *   1. **额度原子预留**：发送前按日/周原子占额（跨渠道共享），失败即不发声；
 *      投递成功 → 提交（占额生效）；结果不确定（unknown_delivery）→ **保守占额**，不自动返还。
 *   2. **工具副作用两阶段**：调工具前写 `intent` → 成功后写 `did`；
 *      只有 intent 且超过 timeout → `unknown_delivery`，**不自动重发**。
 *   3. **预约跳过原因**：约束不满足时记 `appointment_skipped:<原因码>` 的审计事件，
 *      并把预约标成 skipped（带原因），而不是静默丢掉。
 *
 * 为什么不塞进 runner：这些是**交付协议**，不是调度策略；runner 只调用它们。
 */

import nodeFs from 'node:fs'
import path from 'node:path'
import { getMeta, setMeta, withTx } from '../db/db.js'
import { appendEvent } from '../self/eventlog.js'
import { layout } from '../sys/paths.js'

/** 删掉一条 meta（清预留用；留空字符串会让「预留列表」多出空行） */
const dropMeta = (db, k) => {
  try {
    db.prepare('DELETE FROM meta WHERE k = ?').run(k)
  } catch {
    /* ignore */
  }
}

/** 交给审计与预约的跳过原因码（§7.9） */
export const SKIP_REASONS = Object.freeze([
  'no_consent',
  'outside_window',
  'daily_quota',
  'weekly_quota',
  'min_gap',
  'hot_window',
  'busy',
  'emergency_stop',
  'no_materials',
  'unknown_delivery_pending',
  'expired',
])

const Q = Object.freeze({
  daily: 'presence.quota.daily.',
  weekly: 'presence.quota.weekly.',
  reservation: 'presence.quota.res.',
  skip: 'presence.skip.',
  intent: 'presence.quota.intent.',
  unknown: 'presence.quota.unknown.',
})

/** ISO 周键（周一为一周之始，按传入的时区日期字符串） */
export function weekKey(localDay) {
  const [y, m, d] = String(localDay).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() || 7 // 1..7（周一=1）
  dt.setUTCDate(dt.getUTCDate() - (day - 1))
  return `${dt.getUTCFullYear()}-W${String(Math.ceil(((dt - Date.UTC(dt.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7)).padStart(2, '0')}`
}

/**
 * 原子预留一次发送额度。
 * @param {object} db
 * @param {{localDay:string, dailyLimit:number, weeklyLimit:number, channel?:string, nowMs?:number}} args
 * @returns {{ok:boolean, token?:string, reason?:string, daily?:number, weekly?:number}}
 */
export function reserveQuota(db, args = {}) {
  const day = String(args.localDay ?? '')
  if (!day) return { ok: false, reason: 'missing_local_day' }
  const dailyLimit = Math.max(0, Number(args.dailyLimit ?? 0))
  const weeklyLimit = Math.max(0, Number(args.weeklyLimit ?? 0))
  const week = weekKey(day)
  const nowMs = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  try {
    return withTx(db, () => {
      const dKey = `${Q.daily}${day}`
      const wKey = `${Q.weekly}${week}`
      const used = Number(getMeta(db, dKey, 0)) || 0
      const usedWeek = Number(getMeta(db, wKey, 0)) || 0
      if (used >= dailyLimit) return { ok: false, reason: 'daily_quota', daily: used, weekly: usedWeek }
      if (usedWeek >= weeklyLimit) return { ok: false, reason: 'weekly_quota', daily: used, weekly: usedWeek }
      setMeta(db, dKey, String(used + 1))
      setMeta(db, wKey, String(usedWeek + 1))
      const token = `q_${nowMs.toString(36)}_${(used + 1).toString(36)}`
      setMeta(db, `${Q.reservation}${token}`, JSON.stringify({ day, week, channel: args.channel ?? null, at: nowMs, intentId: args.intentId ?? null }))
        if (args.intentId) setMeta(db, `${Q.intent}${args.intentId}`, token)
      return { ok: true, token, daily: used + 1, weekly: usedWeek + 1 }
    })
  } catch (error) {
    return { ok: false, reason: `reserve_failed:${error.message}` }
  }
}

/** 提交（占额生效；只是清掉预留标记） */
export function commitQuota(db, token) {
  if (!token) return { ok: false }
  try {
    dropMeta(db, `${Q.reservation}${token}`)
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

/** 释放（确认未送达才可释放；unknown_delivery 保守占额，不得自动释放） */
export function releaseQuota(db, token) {
  if (!token) return { ok: false }
  try {
    const raw = getMeta(db, `${Q.reservation}${token}`, null)
    if (!raw) return { ok: true, already: true }
    const info = JSON.parse(raw)
    const dKey = `${Q.daily}${info.day}`
    const wKey = `${Q.weekly}${info.week}`
    const used = Math.max(0, (Number(getMeta(db, dKey, 0)) || 0) - 1)
    const usedWeek = Math.max(0, (Number(getMeta(db, wKey, 0)) || 0) - 1)
    setMeta(db, dKey, String(used))
    setMeta(db, wKey, String(usedWeek))
    dropMeta(db, `${Q.reservation}${token}`)
    return { ok: true, daily: used, weekly: usedWeek }
  } catch {
    return { ok: false }
  }
}

/** 记一次「跳过」：审计事件 + 计数（按当地日 + 原因） */
export function recordSkip(dataDir, db, { reason, localDay, nowMs } = {}) {
  const code = SKIP_REASONS.includes(reason) ? reason : String(reason ?? 'unknown')
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  try {
    if (db && localDay) {
      const k = `${Q.skip}${localDay}.${code}`
      setMeta(db, k, String((Number(getMeta(db, k, 0)) || 0) + 1))
    }
    appendEvent(layout(dataDir).events, {
      type: 'system_audit',
      source: 'system',
      session_id: 'sess_presence',
      note: `presence_skip:${code}`.slice(0, 200),
      created_at: new Date(now).toISOString(),
    })
    return { ok: true, code }
  } catch {
    return { ok: false, code }
  }
}

/** 当天的跳过计数（给观测台） */
export function skipCounts(db, localDay) {
  const out = {}
  for (const code of SKIP_REASONS) {
    const n = Number(getMeta(db, `${Q.skip}${localDay}.${code}`, 0)) || 0
    if (n > 0) out[code] = n
  }
  return out
}

// ── 工具副作用：intent → did ─────────────────────────────────

/**
 * 写一条 intent（调工具**之前**必须落盘）。
 * @returns {{ok:boolean, opId?:string, reason?:string}}
 */
export function beginSideEffect(db, args = {}) {
  const opId = String(args.opId ?? '')
  if (!opId) return { ok: false, reason: 'missing_op_id' }
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  try {
    db.prepare(
      `INSERT INTO side_effect_ops(op_id, tool, args_hash, state, created_at, updated_at)
       VALUES(?,?,?,?,?,?)
       ON CONFLICT(op_id) DO NOTHING`,
    ).run(opId, String(args.tool ?? 'unknown').slice(0, 60), String(args.argsHash ?? '').slice(0, 80), 'intent', new Date(now).toISOString(), new Date(now).toISOString())
    return { ok: true, opId }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 工具成功 → did（只有工具真成功才记） */
export function completeSideEffect(db, args = {}) {
  const opId = String(args.opId ?? '')
  if (!opId) return { ok: false, reason: 'missing_op_id' }
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  try {
    db.prepare("UPDATE side_effect_ops SET state='did', updated_at=? WHERE op_id=? AND state='intent'").run(new Date(now).toISOString(), opId)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/**
 * 对账：只有 intent 且超过 timeout 的 → unknown_delivery（**不自动重发**）。
 * @returns {{ok:boolean, promoted:number, unknown:Array}}
 */
export function reconcileSideEffects(db, args = {}) {
  const timeoutMs = Number.isFinite(args.timeoutMs) ? args.timeoutMs : 5 * 60 * 1000
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const cutoff = now - timeoutMs
  try {
    const rows = db.prepare("SELECT op_id, tool, args_hash, created_at FROM side_effect_ops WHERE state='intent'").all()
    let promoted = 0
    for (const row of rows) {
      if (Date.parse(row.created_at) > cutoff) continue
      db.prepare("UPDATE side_effect_ops SET state='unknown_delivery', updated_at=? WHERE op_id=?").run(new Date(now).toISOString(), row.op_id)
      promoted += 1
    }
    const unknown = listSideEffects(db, { state: 'unknown_delivery' })
    return { ok: true, promoted, unknown }
  } catch (error) {
    return { ok: false, promoted: 0, unknown: [], reason: error.message }
  }
}

/** 列出副作用记录 */
export function listSideEffects(db, { state = null, limit = 20 } = {}) {
  try {
    const n = Math.max(1, Math.min(100, Number(limit) || 20))
    const rows = state
      ? db.prepare('SELECT op_id, tool, state, created_at, updated_at FROM side_effect_ops WHERE state=? ORDER BY created_at DESC LIMIT ?').all(state, n)
      : db.prepare('SELECT op_id, tool, state, created_at, updated_at FROM side_effect_ops ORDER BY created_at DESC LIMIT ?').all(n)
    return rows
  } catch {
    return []
  }
}

/**
 * 预约被跳过：标状态 + 写审计。
 * @returns {{ok:boolean, reason?:string}}
 */
export function skipAppointment(dataDir, appointmentId, reason, nowMs = Date.now()) {
  const code = SKIP_REASONS.includes(reason) ? reason : String(reason ?? 'unknown')
  try {
    const f = layout(dataDir).appointments
    const raw = nodeFs.existsSync(f) ? JSON.parse(nodeFs.readFileSync(f, 'utf8')) : { version: 1, items: [] }
    const items = Array.isArray(raw.items) ? raw.items : []
    const ap = items.find((a) => a.id === appointmentId)
    if (!ap) return { ok: false, reason: 'not_found' }
    ap.status = 'skipped'
    ap.skip_reason = code
    ap.settled_at = new Date(nowMs).toISOString()
    const tmp = `${f}.tmp-${process.pid}-${Date.now().toString(36)}`
    nodeFs.mkdirSync(path.dirname(f), { recursive: true })
    nodeFs.writeFileSync(tmp, JSON.stringify({ version: 1, items: items.filter((a) => a.status === 'pending' || a.status === 'unknown_delivery') }, null, 2) + '\n')
    nodeFs.renameSync(tmp, f)
    appendEvent(layout(dataDir).events, {
      type: 'system_audit',
      source: 'system',
      session_id: 'sess_presence',
      note: `appointment_skipped:${code}`.slice(0, 200),
      created_at: new Date(nowMs).toISOString(),
    })
    return { ok: true, code }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}


/** 列出所有未结算的预留（对账与观测用） */
export function listReservations(db) {
  try {
    const rows = db.prepare("SELECT k, v FROM meta WHERE k LIKE 'presence.quota.res.%'").all()
    return rows.map((r) => {
      let info = null
      try {
        info = JSON.parse(r.v)
      } catch {
        info = null
      }
      if (!info) return null
      return { token: String(r.k).slice('presence.quota.res.'.length), info }
    })
  } catch {
    return []
  }
}

/**
 * 自动对账（§7.9「额度必须先占、不确定就保守占额」的补齐）。
 *
 * 规则：
 * - 有 `presence.delivered.<intentId>`（投递已落定）→ 提交，清掉预留；
 * - 没有落定且**超过 ttl**（默认 24h）→ 判 `unknown_delivery`：**保留额度**（保守），
 *   把预留挪到 `presence.quota.unknown.*` 并写审计，不自动返还；
 * - 其余（还年轻）→ 原样等待。
 *
 * @returns {{delivered:number, unknown:number, pending:number}}
 */
export function reconcileReservations(db, args = {}) {
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const ttlMs = Number.isFinite(args.ttlMs) ? args.ttlMs : 24 * 3600 * 1000
  const dataDir = args.dataDir ?? null
  let delivered = 0
  let unknown = 0
  let pending = 0
  try {
    for (const { token, info } of listReservations(db)) {
      if (!info) {
        dropMeta(db, `${Q.reservation}${token}`)
        continue
      }
      const intentId = info.intentId ?? null
      const deliveredMark = intentId ? getMeta(db, `presence.delivered.${intentId}`, null) : null
      if (deliveredMark) {
        dropMeta(db, `${Q.reservation}${token}`)
        if (intentId) dropMeta(db, `${Q.intent}${intentId}`)
        delivered += 1
        continue
      }
      const age = now - Number(info.at ?? now)
      if (age > ttlMs) {
        setMeta(db, `${Q.unknown}${token}`, JSON.stringify({ ...info, reconciledAt: now, why: 'no_delivery_mark' }))
        dropMeta(db, `${Q.reservation}${token}`)
        if (intentId) dropMeta(db, `${Q.intent}${intentId}`)
        unknown += 1
        if (dataDir) {
          try {
            appendEvent(layout(dataDir).events, {
              type: 'system_audit',
              source: 'system',
              session_id: 'sess_presence',
              note: `quota_reservation_unknown:${token}`.slice(0, 200),
              created_at: new Date(now).toISOString(),
            })
          } catch {
            /* 审计失败不影响对账结果 */
          }
        }
        continue
      }
      pending += 1
    }
    return { delivered, unknown, pending }
  } catch (error) {
    return { delivered, unknown, pending, error: String(error && error.message ? error.message : error) }
  }
}
