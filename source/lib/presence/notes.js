/**
 * 便条与预约：两个独立小台账（不进事件流、不做哈希、删了就没了）。
 *
 * 设计依据：v4.0 §7.3（便条不是记忆：≤5 条进上下文，带「第 N 天/共 M 天」；
 * 预约不是「提醒服务」：列表里不能塞无关内容）、§7.9（预约受三重约束：带来源事实、
 * 不塞无关内容、不打探；宽限 0–30 分钟；`unknown_delivery` 等待结算但不重发）。
 *
 * 约束：文件级原子写；损坏时另存原件并从空表继续（不阻断主流程）。
 */

import fs from 'node:fs'
import { writeJsonAtomic, statSafe, quarantineFile } from '../util/atomic.js'
import { layout } from '../sys/paths.js'
import { ulid } from '../util/ids.js'
import { APPOINTMENT } from '../constants.js'

const MAX_DISPLAY_NOTES = 5

function readJson(file, fallback) {
  if (!statSafe(file)) return fallback
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    return raw && typeof raw === 'object' ? raw : fallback
  } catch {
    quarantineFile(file)
    return fallback
  }
}

function writeJson(file, value) {
  writeJsonAtomic(file, value)
}

// ── 便条 ──────────────────────────────────────────────────────
export function readNotes(dataDir) {
  const f = layout(dataDir).notes
  const raw = readJson(f, { version: 1, items: [] })
  return Array.isArray(raw.items) ? raw.items : []
}

/**
 * 加一条便条。
 * @param {{kind?:'progress'|'observation'|'reminder', text:string, total?:number, done?:number,
 *          sourceRef?:string, nowMs?:number}} input
 */
export function addNote(dataDir, input = {}) {
  if (!input.text || typeof input.text !== 'string') return { ok: false, error: '缺少 text' }
  const f = layout(dataDir).notes
  const items = readNotes(dataDir)
  const now = input.nowMs ?? Date.now()
  const note = {
    id: ulid(now),
    kind: input.kind ?? 'observation',
    text: input.text.slice(0, 40),
    total: input.total ?? null,
    done: input.done ?? null,
    source_ref: input.sourceRef ?? null,
    created_at: new Date(now).toISOString(),
  }
  items.unshift(note)
  writeJson(f, { version: 1, items: items.slice(0, 50) })
  return { ok: true, note }
}

/** 推进一条连续型便条（「第 N 天/共 M 天」） */
export function advanceNote(dataDir, id, delta = 1) {
  const f = layout(dataDir).notes
  const items = readNotes(dataDir)
  const i = items.findIndex((n) => n.id === id)
  if (i < 0) return { ok: false, error: 'not_found' }
  const n = items[i]
  n.done = Math.min(n.total ?? Number.MAX_SAFE_INTEGER, Math.max(0, (n.done ?? 0) + delta))
  if (n.total != null && n.done >= n.total) items.splice(i, 1) // 完成即消失
  writeJson(f, { version: 1, items })
  return { ok: true, note: n, removed: n.total != null && n.done >= n.total }
}

export function removeNote(dataDir, id) {
  const f = layout(dataDir).notes
  const items = readNotes(dataDir).filter((n) => n.id !== id)
  writeJson(f, { version: 1, items })
  return { ok: true, count: items.length }
}

/**
 * 选出进上下文的便条（≤5 条，带进度）。紧急停止时清空显示。
 * @returns {{items:Array<{text:string, display:string}>, count:number}}
 */
export function notesForDisplay(dataDir, opts = {}) {
  if (opts.emergencyStop) return { items: [], count: 0 }
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const L = layout(dataDir)
  // §13.5：**无日期**的便条 7 天一提（有进度的「第 N 天/共 M 天」不受此限）
  const ledger = readJson(L.notesMentions, { version: 1, at: {} })
  const at = ledger && typeof ledger.at === 'object' && ledger.at !== null ? ledger.at : {}
  const REMIND = 7 * 24 * 3600 * 1000
  const picked = []
  let changed = false
  for (const note of readNotes(dataDir)) {
    if (picked.length >= MAX_DISPLAY_NOTES) break
    const dated = note.total != null && note.done != null
    if (!dated) {
      const last = at[note.id] ? Date.parse(at[note.id]) : 0
      if (Number.isFinite(last) && last > 0 && nowMs - last < REMIND) continue // 7 天内已提过 → 不再摆
      at[note.id] = new Date(nowMs).toISOString()
      changed = true
    }
    picked.push({
      id: note.id,
      text: note.text,
      display: dated ? `${note.text}（第 ${note.done} 天/共 ${note.total} 天）` : note.text,
    })
  }
  if (changed) {
    try {
      writeJson(L.notesMentions, { version: 1, at })
    } catch {
      /* 台账写失败不影响展示 */
    }
  }
  return { items: picked, count: picked.length }
}

// ── 预约 ──────────────────────────────────────────────────────
export function readAppointments(dataDir) {
  const f = layout(dataDir).appointments
  const raw = readJson(f, { version: 1, items: [] })
  return Array.isArray(raw.items) ? raw.items : []
}

/**
 * 建预约（必须带来源事实；§7.9 三重约束）。
 * @param {{dueAtMs:number, text:string, sourceRef:string, graceMin?:number, nowMs?:number,
 *          consentEpoch?:number, kind?:'appointment'|'followup'}} input
 */
export function addAppointment(dataDir, input = {}) {
  if (!input.text) return { ok: false, error: '缺少 text' }
  if (!input.sourceRef) return { ok: false, error: '预约必须带来源事实（§7.9）' }
  if (!Number.isFinite(input.dueAtMs)) return { ok: false, error: '缺少 dueAtMs' }
  const graceMin = Math.min(
    APPOINTMENT.graceMinMax,
    Math.max(APPOINTMENT.graceMinDefault, Number(input.graceMin ?? 0)),
  )
  const f = layout(dataDir).appointments
  const items = readAppointments(dataDir)
  const ap = {
    id: ulid(input.nowMs ?? Date.now()),
    due_at: new Date(input.dueAtMs).toISOString(),
    text: String(input.text).slice(0, 60),
    source_ref: input.sourceRef,
    grace_min: graceMin,
    status: 'pending',
    consent_epoch: input.consentEpoch ?? null,
    kind: input.kind ?? 'appointment',
    created_at: new Date(input.nowMs ?? Date.now()).toISOString(),
  }
  items.push(ap)
  writeJson(f, { version: 1, items })
  return { ok: true, appointment: ap }
}

/**
 * 到期的预约（含宽限）。
 * @returns {{fire:Array, expired:Array, pending:number}}
 */
export function dueAppointments(dataDir, opts = {}) {
  const now = opts.nowMs ?? Date.now()
  const items = readAppointments(dataDir)
  const fire = []
  const expired = []
  for (const ap of items) {
    if (ap.status !== 'pending') continue
    const due = Date.parse(ap.due_at)
    const graceMs = (ap.grace_min ?? 0) * 60_000
    if (now >= due && now <= due + graceMs) fire.push(ap)
    else if (now > due + graceMs) expired.push(ap)
  }
  return { fire, expired, pending: items.filter((a) => a.status === 'pending').length }
}

/** 标记已交付；unknown_delivery 表示「已发出但渠道未确认」，等结算不重发 */
export function markAppointment(dataDir, id, status) {
  const f = layout(dataDir).appointments
  const items = readAppointments(dataDir)
  const i = items.findIndex((a) => a.id === id)
  if (i < 0) return { ok: false, error: 'not_found' }
  items[i].status = status
  items[i].settled_at = new Date().toISOString()
  writeJson(f, { version: 1, items: items.filter((a) => a.status === 'pending' || a.status === 'unknown_delivery') })
  return { ok: true, item: items[i] }
}

/** 同意撤回 → 清空全部预约（§7.5：用户说停要立刻停止并清空预约） */
export function clearAppointments(dataDir) {
  const f = layout(dataDir).appointments
  const before = readAppointments(dataDir).length
  writeJson(f, { version: 1, items: [] })
  return { ok: true, cleared: before }
}

/**
 * 预约内容检查：不得塞无关内容、不得打探（§7.9）。
 * @returns {{ok:boolean, reason?:string}}
 */
export function checkAppointmentContent(ap, ctx = {}) {
  const text = String(ap.text ?? '')
  if (/(你(最近|在|有没有)|是不是|为什么)/.test(text) && !ctx.allowProbe) {
    return { ok: false, reason: '不得在预约里打探' }
  }
  if (ctx.relatedFacts && ctx.relatedFacts.length > 0) {
    const unrelated = ctx.relatedFacts.filter((f) => !text.includes(f.slice(0, 2)))
    if (unrelated.length === ctx.relatedFacts.length) {
      return { ok: false, reason: '预约内容与来源事实无关（不得塞无关内容）' }
    }
  }
  return { ok: true }
}

export const __internals = { MAX_DISPLAY_NOTES }
