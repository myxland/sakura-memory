/**
 * 承诺（§5.1 的 L-Self 实体之一）。
 *
 * 设计取舍（如实）：
 * - 正文落在 `promises` 投影表（`text`），事件流里只写 `type:'promise'` + `refs:[id]` + `note`（made/kept/broken/dropped）。
 *   这与「事件是真源」的严格版本有差距：本实现把投影表当正文来源，事件当审计轨迹。
 *   之所以这样：§5.10 禁止正文进事件行，而我们没有为承诺单独开外置载荷仓。
 * - 状态机很小：open → kept / broken / dropped，一次性终态，不回退。
 */

import { ulid } from '../util/ids.js'
import { appendEvent } from './eventlog.js'
import { layout } from '../sys/paths.js'

export function ensurePromisePersonColumn(db) {
  try {
    const cols = db.prepare('PRAGMA table_info(promises)').all().map((c) => c.name)
    if (!cols.includes('person_id')) db.exec('ALTER TABLE promises ADD COLUMN person_id TEXT')
  } catch { /* ignore */ }
}

export const PROMISE_STATES = Object.freeze(['open', 'kept', 'broken', 'dropped'])

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/**
 * 立一条承诺。
 * @param {{db:object, dataDir:string, text:string, dueAt?:string|number, sourceId?:string, nowMs?:number}} args
 * @returns {{ok:boolean, id?:string, reason?:string}}
 */
export function makePromise(args = {}) {
  ensurePromisePersonColumn(args.db)
  const text = String(args.text ?? '').trim()
  if (!text) return { ok: false, reason: 'empty_text' }
  if (!args.db) return { ok: false, reason: 'missing_db' }
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  const id = `pr_${ulid(now)}`
  let dueAt = null
  if (args.dueAt !== undefined && args.dueAt !== null && args.dueAt !== '') {
    const t = typeof args.dueAt === 'number' ? args.dueAt : Date.parse(String(args.dueAt))
    if (!Number.isFinite(t)) return { ok: false, reason: 'invalid_due_at' }
    dueAt = new Date(t).toISOString()
  }
  try {
    if (args.dataDir) {
      const ev = appendEvent(layout(args.dataDir).events, {
        type: 'promise',
        source: 'agent',
        session_id: 'sess_promise',
        refs: [id],
        note: 'made',
        created_at: nowIso(now),
      })
      if (ev && ev.ok === false) return { ok: false, reason: ev.reason ?? ev.error ?? 'event_append_failed' }
    }
    args.db
      .prepare(
        `INSERT INTO promises(id, text, due_at, state, source_id, created_at, settled_at)
         VALUES(?,?,?,?,?,?,?)`,
      )
      .run(id, text.slice(0, 500), dueAt, 'open', args.sourceId ?? null, nowIso(now), null)
    try { if (args.personId) args.db.prepare('UPDATE promises SET person_id = ? WHERE id = ?').run(String(args.personId), id) } catch { /* ignore */ }
    return { ok: true, id }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/**
 * 结算一条承诺（open → kept/broken/dropped）。
 * @returns {{ok:boolean, reason?:string, from?:string, to?:string}}
 */
export function settlePromise(args = {}) {
  const id = String(args.id ?? '')
  const state = String(args.state ?? '')
  if (!id) return { ok: false, reason: 'missing_id' }
  if (!['kept', 'broken', 'dropped'].includes(state)) return { ok: false, reason: 'invalid_state' }
  const now = Number.isFinite(args.nowMs) ? args.nowMs : Date.now()
  try {
    const row = args.db.prepare('SELECT id, state FROM promises WHERE id = ?').get(id)
    if (!row) return { ok: false, reason: 'not_found' }
    if (row.state !== 'open') return { ok: false, reason: `already_${row.state}` }
    if (args.dataDir) {
      const ev = appendEvent(layout(args.dataDir).events, {
        type: 'promise',
        source: 'agent',
        session_id: 'sess_promise',
        refs: [id],
        note: state,
        created_at: nowIso(now),
      })
      if (ev && ev.ok === false) return { ok: false, reason: ev.reason ?? ev.error ?? 'event_append_failed' }
    }
    args.db.prepare('UPDATE promises SET state = ?, settled_at = ? WHERE id = ?').run(state, nowIso(now), id)
    return { ok: true, from: 'open', to: state }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 未完成的承诺（按截止时间升序，没有截止的排后面） */
export function openPromises(db, { limit = 5 } = {}) {
  try {
    const n = Math.max(1, Math.min(20, Number(limit) || 5))
    return db
      .prepare(
        `SELECT id, text, due_at, created_at FROM promises
         WHERE state = 'open'
         ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END, due_at ASC, created_at ASC
         LIMIT ?`,
      )
      .all(n)
  } catch {
    return []
  }
}

/** 全部承诺（含已结算） */
export function listPromises(db, { state = null, limit = 20, personId = null } = {}) {
  ensurePromisePersonColumn(db)
  try {
    const n = Math.max(1, Math.min(100, Number(limit) || 20))
    const where = []; const args = []
    if (state) { where.push('state = ?'); args.push(state) }
    if (personId) { where.push('person_id = ?'); args.push(String(personId)) }
    const sql = 'SELECT id, text, due_at, state, person_id, created_at, settled_at FROM promises' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY created_at DESC LIMIT ?'
    return db.prepare(sql).all(...args, n)
  } catch {
    return []
  }
}

/** 计数汇总（给观测台与状态卡） */
export function promiseSummary(db) {
  const out = { open: 0, kept: 0, broken: 0, dropped: 0, total: 0 }
  try {
    for (const row of db.prepare('SELECT state, COUNT(*) AS c FROM promises GROUP BY state').all()) {
      const n = Number(row.c) || 0
      if (Object.hasOwn(out, row.state)) out[row.state] = n
      out.total += n
    }
  } catch {
    /* 表不存在时返回全 0 */
  }
  return out
}

/** 状态卡用的一行（短）：截止最近的两条 */
export function promiseLine(db, { nowMs, tz } = {}) {
  const open = openPromises(db, { limit: 3 })
  if (open.length === 0) return ''
  const fmt = (iso) => {
    if (!iso) return ''
    try {
      return new Intl.DateTimeFormat('zh-CN', { timeZone: tz ?? 'Asia/Hong_Kong', month: '2-digit', day: '2-digit' }).format(new Date(iso))
    } catch {
      return String(iso).slice(5, 10)
    }
  }
  const items = open.map((p) => (p.due_at ? `${p.text}（${fmt(p.due_at)} 前）` : p.text))
  return `答应过：${items.join('；')}`
}
