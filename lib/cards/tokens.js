/**
 * 人物卡 token 记账（按天）与每日预算（P6-5）。
 *
 * 数据放**卡自己的库**（cards/<id>/data/mind.db），不碰全局库：
 * - token_usage(day, input, output, total)：按本地日期聚合；
 * - 预算存在卡注册表（cards.json）的 tokenBudgetPerDay 字段；
 * - 用完了 = 当天禁言：pre-step 直接拒绝回合（不花 token），工具里能查。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { localDate } from '../util/time.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/** 确保卡库里有 token_usage 表（懒建，不改 schema 版本） */
export function ensureTokenTable(db) {
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS token_usage_model (
      day TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (day, model)
    )`)
    db.exec(`CREATE TABLE IF NOT EXISTS token_usage (
      day TEXT PRIMARY KEY,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`)
    return true
  } catch {
    return false
  }
}

/** 读一份 usage（宿主 assistant/message 的 event.data.usage） */
export function usageNumbers(usage) {
  const input = Number(usage?.inputTokens ?? 0) + Number(usage?.cacheReadTokens ?? 0) + Number(usage?.cacheWriteTokens ?? 0)
  const output = Number(usage?.outputTokens ?? 0)
  const total = Number(usage?.totalTokens ?? input + output)
  return { input: Math.max(0, Math.round(input)), output: Math.max(0, Math.round(output)), total: Math.max(0, Math.round(total)) }
}

/** 记一笔（同一天累加） */
export function recordTokenUsage(db, usage, { nowMs, tz = 'Asia/Hong_Kong', model = null } = {}) {
  const n = usageNumbers(usage)
  if (n.total <= 0 && n.input <= 0 && n.output <= 0) return { ok: false, reason: 'empty_usage' }
  if (!ensureTokenTable(db)) return { ok: false, reason: 'no_table' }
  const day = localDate(nowMs, tz)
  try {
    if (model) {
      db.prepare(
        `INSERT INTO token_usage_model(day, model, input_tokens, output_tokens, total_tokens, updated_at) VALUES(?,?,?,?,?,?)
         ON CONFLICT(day, model) DO UPDATE SET
           input_tokens = input_tokens + excluded.input_tokens,
           output_tokens = output_tokens + excluded.output_tokens,
           total_tokens = total_tokens + excluded.total_tokens,
           updated_at = excluded.updated_at`,
      ).run(day, String(model), n.input, n.output, n.total, nowIso(nowMs))
    }
    db.prepare(
      `INSERT INTO token_usage(day, input_tokens, output_tokens, total_tokens, updated_at) VALUES(?,?,?,?,?)
       ON CONFLICT(day) DO UPDATE SET
         input_tokens = input_tokens + excluded.input_tokens,
         output_tokens = output_tokens + excluded.output_tokens,
         total_tokens = total_tokens + excluded.total_tokens,
         updated_at = excluded.updated_at`,
    ).run(day, n.input, n.output, n.total, nowIso(nowMs))
    return { ok: true, day, total: n.total }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 今日 / 总计 / 按天历史 */
export function tokenStats(db, { nowMs, tz = 'Asia/Hong_Kong', days = 30 } = {}) {
  const day = localDate(nowMs, tz)
  const empty = { day, input: 0, output: 0, total: 0 }
  try {
    ensureTokenTable(db)
    const today = db.prepare('SELECT input_tokens, output_tokens, total_tokens FROM token_usage WHERE day = ?').get(day)
    const sum = db.prepare('SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(total_tokens),0) AS t FROM token_usage').get()
    let byModel = []
    try {
      byModel = db.prepare('SELECT model, COALESCE(SUM(total_tokens),0) AS t FROM token_usage_model GROUP BY model ORDER BY t DESC LIMIT 10').all().map((r) => ({ model: r.model, total: Number(r.t) }))
    } catch { byModel = [] }
    const daily = db
      .prepare('SELECT day, input_tokens, output_tokens, total_tokens FROM token_usage ORDER BY day DESC LIMIT ?')
      .all(Math.max(1, Math.min(365, Number(days) || 30)))
      .map((r) => ({ day: r.day, input: Number(r.input_tokens), output: Number(r.output_tokens), total: Number(r.total_tokens) }))
    return {
      day,
      today: today ? { day, input: Number(today.input_tokens), output: Number(today.output_tokens), total: Number(today.total_tokens) } : empty,
      total: { input: Number(sum?.i ?? 0), output: Number(sum?.o ?? 0), total: Number(sum?.t ?? 0) },
      daily,
      byModel,
    }
  } catch {
    return { day, today: empty, total: { input: 0, output: 0, total: 0 }, daily: [], byModel: [] }
  }
}

/** 可写打开卡库（仅用于插件自己的卡库写入；调用方保证单进程） */
export function withCardDb(dataDir, fn) {
  const file = path.join(String(dataDir), 'mind.db')
  if (!fs.existsSync(file)) return null
  let db = null
  try {
    db = new DatabaseSync(file)
    return fn(db)
  } catch {
    return null
  } finally {
    try { db?.close() } catch { /* ignore */ }
  }
}

/** 只读打开卡库（不带锁、不建库） */
export function withCardDbReadOnly(dataDir, fn) {
  const file = path.join(String(dataDir), 'mind.db')
  if (!fs.existsSync(file)) return null
  let db = null
  try {
    db = new DatabaseSync(file, { readOnly: true })
    return fn(db)
  } catch {
    return null
  } finally {
    try {
      db?.close()
    } catch {
      /* ignore */
    }
  }
}

/** 是否已用完今日额度（budget<=0 视为不限） */
export function checkMuted(db, { budgetPerDay = 0, nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const budget = Math.max(0, Number(budgetPerDay) || 0)
  const stats = tokenStats(db, { nowMs, tz, days: 1 })
  const used = stats.today.total
  return { muted: budget > 0 && used >= budget, used, budget }
}

/** 跨卡汇总（给面板列表用） */
export function cardTokenSummary(cards, { nowMs, tz = 'Asia/Hong_Kong' } = {}) {
  const out = {}
  for (const c of cards ?? []) {
    const stats = withCardDbReadOnly(c.dataDir, (db) => tokenStats(db, { nowMs, tz, days: 1 }))
    out[c.id] = stats
      ? { today: stats.today.total, total: stats.total.total, budget: Number(c.tokenBudgetPerDay ?? 0) || 0 }
      : { today: 0, total: 0, budget: Number(c.tokenBudgetPerDay ?? 0) || 0 }
  }
  return out
}
