#!/usr/bin/env node
/**
 * 人物卡 token 记账与每日预算验收（TK 系列）。
 *
 * 验证：按天聚合、总计、历史、预算禁言、预算持久化、跨卡摘要。
 *
 * 用法：node test/accept/tokens.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureTokenTable, recordTokenUsage, tokenStats, checkMuted, cardTokenSummary } from '../../lib/cards/tokens.js'
import { createCardLibrary } from '../../lib/cards/library.js'
import { openAndMigrate } from '../../lib/db/db.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

const T0 = Date.parse('2026-11-18T12:00:00+08:00')
const TZ = 'Asia/Hong_Kong'
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `tk-${label}-`))
  const db = openAndMigrate({ file: path.join(root, 'mind.db'), dataDir: root })
  return {
    root,
    db,
    cleanup() {
      try {
        db.close?.()
      } catch {
        /* ignore */
      }
      fs.rmSync(root, { recursive: true, force: true })
    },
  }
}

await check('TK-1', '同一天累加：input/output/total', async () => {
  const e = env('1')
  ensureTokenTable(e.db)
  recordTokenUsage(e.db, { inputTokens: 100, outputTokens: 20, totalTokens: 120 }, { nowMs: T0, tz: TZ })
  recordTokenUsage(e.db, { inputTokens: 50, outputTokens: 10, totalTokens: 60 }, { nowMs: T0 + 1000, tz: TZ })
  const s = tokenStats(e.db, { nowMs: T0, tz: TZ })
  eq(s.today.total, 180, '今日合计')
  eq(s.today.input, 150, '输入')
  eq(s.today.output, 30, '输出')
  eq(s.daily.length, 1, '同一天只一行')
  e.cleanup()
  return `今日 ${s.today.total}`
})

await check('TK-2', '跨天：总计与历史都保留', async () => {
  const e = env('2')
  recordTokenUsage(e.db, { inputTokens: 10, outputTokens: 10 }, { nowMs: T0, tz: TZ })
  recordTokenUsage(e.db, { inputTokens: 20, outputTokens: 20 }, { nowMs: T0 + 86400000, tz: TZ })
  const s = tokenStats(e.db, { nowMs: T0 + 86400000, tz: TZ })
  eq(s.daily.length, 2, '两天两行')
  eq(s.total.total, 60, '总计 60')
  eq(s.today.total, 40, '今日 40')
  e.cleanup()
  return `2 天 / 共 ${s.total.total}`
})

await check('TK-3', '预算：用完即禁言', async () => {
  const e = env('3')
  recordTokenUsage(e.db, { inputTokens: 60, outputTokens: 40 }, { nowMs: T0, tz: TZ })
  const a = checkMuted(e.db, { budgetPerDay: 100, nowMs: T0, tz: TZ })
  eq(a.muted, true, '100/100 应禁言')
  const b = checkMuted(e.db, { budgetPerDay: 200, nowMs: T0, tz: TZ })
  eq(b.muted, false, '没到预算不应禁言')
  const c = checkMuted(e.db, { budgetPerDay: 0, nowMs: T0, tz: TZ })
  eq(c.muted, false, '0 = 不限')
  e.cleanup()
  return '100 禁言 / 200 放行 / 0 不限'
})

await check('TK-4', '预算持久化：写进卡注册表，可改可清', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-4-'))
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: '# 阿测\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 阿测 |\n' })
  const r1 = lib.setBudget(made.id, 500)
  assert(r1.ok && r1.budget === 500, '应设成 500')
  eq(lib.list().find((c) => c.id === made.id).tokenBudgetPerDay, 500, '注册表里应有 500')
  const r2 = lib.setBudget(made.id, 0)
  assert(r2.ok, '应可清零')
  assert(!('tokenBudgetPerDay' in lib.list().find((c) => c.id === made.id)), '清零后不应留字段')
  fs.rmSync(root, { recursive: true, force: true })
  return '500 → 清零'
})

await check('TK-5', '跨卡摘要：今日/总计/预算', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-5-'))
  const lib = createCardLibrary({ root })
  const a = lib.create({ markdown: '# 甲\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 甲 |\n' })
  const b = lib.create({ markdown: '# 乙\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 乙 |\n' })
  lib.setBudget(a.id, 1000)
  const dbA = openAndMigrate({ file: path.join(lib.dataDirOf(a.id), 'mind.db'), dataDir: lib.dataDirOf(a.id) })
  recordTokenUsage(dbA, { inputTokens: 30, outputTokens: 20 }, { nowMs: T0, tz: TZ })
  dbA.close()
  const sum = cardTokenSummary(
    lib.list().map((c) => ({ ...c, dataDir: lib.dataDirOf(c.id) })),
    { nowMs: T0, tz: TZ },
  )
  eq(sum[a.id].today, 50, '甲今日 50')
  eq(sum[a.id].total, 50, '甲总计 50')
  eq(sum[a.id].budget, 1000, '甲预算')
  eq(sum[b.id].today, 0, '乙无库 → 0')
  fs.rmSync(root, { recursive: true, force: true })
  return '甲 50 / 乙 0'
})

await check('TK-6', '按模型统计：同一天不同模型分开累加', async () => {
  const e = env('6')
  ensureTokenTable(e.db)
  recordTokenUsage(e.db, { inputTokens: 10, outputTokens: 0 }, { nowMs: T0, tz: TZ, model: 'model-a' })
  recordTokenUsage(e.db, { inputTokens: 20, outputTokens: 0 }, { nowMs: T0, tz: TZ, model: 'model-b' })
  const s = tokenStats(e.db, { nowMs: T0, tz: TZ })
  const map = Object.fromEntries((s.byModel ?? []).map((x) => [x.model, x.total]))
  eq(map['model-a'], 10, 'a=10')
  eq(map['model-b'], 20, 'b=20')
  e.cleanup()
  return '按模型分开'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人物卡 token 记账与预算验收')
console.log('')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
