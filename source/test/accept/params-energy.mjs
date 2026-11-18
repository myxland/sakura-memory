#!/usr/bin/env node
/**
 * 参数覆盖层与劲儿/材料/重要性/便条的验收（D-028 ~ D-032 的固化）。
 *
 * 用法：node test/accept/params-energy.mjs
 * 退出码：0 全过；1 有失败。
 *
 * 这些用例是**审计后补的**：在补之前，这几条规则只存在于文档里，代码里没有对应实现。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getParams, resetParams, PARAM_SPEC } from '../../lib/params.js'
import { materialScore, computeEnergy } from '../../lib/presence/energy.js'
import { importance, rank } from '../../lib/sem/scoring.js'
import { addNote, notesForDisplay } from '../../lib/presence/notes.js'
import { planDay, canWake } from '../../lib/presence/schedule.js'
import { createMind } from '../../lib/api.js'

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

const T0 = Date.parse('2026-11-18T12:00:00Z')

// ── D-028：Energy 合成 ────────────────────────────────────────
await check('PE-1', 'D-028 Energy = noise + min(0.3, Σ材料)，可超过 0.9（上限 1.2）', async () => {
  const e = computeEnergy({
    nowMs: T0,
    stage: 'integration',
    lastActionMs: T0 - 48 * 3600e3,
    materials: { echo: [{ id: 'e', at: T0 }], gaps: [{ id: 'a', at: T0 }, { id: 'b', at: T0 }] },
  })
  eq(e.noise, 0.9, '底噪应封顶 0.9')
  assert(e.material > 0.2, `材料应 >0.2，实际 ${e.material}`)
  assert(Math.abs(e.energy - (e.noise + e.material)) < 1e-6, `energy 应等于 noise+material：${e.energy} vs ${e.noise}+${e.material}`)
  assert(e.energy > 0.9 && e.energy <= 1.2, `应落在 (0.9, 1.2]，实际 ${e.energy}`)
  return `noise=${e.noise} + material=${e.material} = ${e.energy}（>0.9 成立）`
})

// ── D-029：材料三规则 ───────────────────────────────────────
await check('PE-2', 'D-029 材料按 id 去重', async () => {
  const one = materialScore({ gaps: [{ id: 'x', at: T0 }] }, { nowMs: T0 })
  const dup = materialScore({ gaps: [{ id: 'x', at: T0 }, { id: 'x', at: T0 }, { id: 'x', at: T0 }] }, { nowMs: T0 })
  eq(dup.total, one.total, '同一 id 重复不应增加材料')
  return `3 条同 id = 1 条（${dup.total}）`
})

await check('PE-3', 'D-029 材料 72 小时后权重减半', async () => {
  const fresh = materialScore({ gaps: [{ id: 'x', at: T0 }] }, { nowMs: T0 })
  const stale = materialScore({ gaps: [{ id: 'x', at: T0 - 73 * 3600e3 }] }, { nowMs: T0 })
  eq(Number((fresh.total / stale.total).toFixed(2)), 2, '陈旧材料应只有一半')
  return `新鲜 ${fresh.total} / 陈旧 ${stale.total}`
})

await check('PE-4', 'D-029 已消费材料不计入', async () => {
  const a = materialScore({ gaps: [{ id: 'x', at: T0 }, { id: 'y', at: T0 }] }, { nowMs: T0 })
  const b = materialScore({ gaps: [{ id: 'x', at: T0 }, { id: 'y', at: T0, consumed: true }] }, { nowMs: T0 })
  assert(b.total < a.total, `剔除已消费后应更少：${b.total} vs ${a.total}`)
  return `${a.total} → ${b.total}`
})

// ── D-030：重要性 ──────────────────────────────────────────
await check('PE-5', 'D-030 I 含提及加成（+0.05/次，封顶 4 次）', async () => {
  const base = importance({ origin: 'userStated', mentions: 0 })
  const m2 = importance({ origin: 'userStated', mentions: 2 })
  const m9 = importance({ origin: 'userStated', mentions: 9 })
  eq(base.I, 0.9, '基准')
  eq(Number(m2.I.toFixed(2)), 1.0, '2 次提及 → 0.9+0.1')
  eq(m9.I, 1, '提及封顶后不超 1')
  return `0→${base.I} / 2→${m2.I} / 9→${m9.I}`
})

await check('PE-6', 'D-030 无来源时标 source_missing', async () => {
  const miss = importance({ origin: 'none' })
  const ok = importance({ origin: 'userStated' })
  eq(miss.sourceMissing, true, 'none 应标记缺失')
  eq(ok.sourceMissing, false, 'userStated 不应标记')
  return `none→missing=${miss.sourceMissing} / userStated→missing=${ok.sourceMissing}`
})

await check('PE-7', 'D-030 命中项带 reasons（缺失分量可追溯）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pe7-'))
  const mind = createMind({ dataDir: path.join(tmp, 'd'), keystore: path.join(tmp, 'k') })
  mind.memory.remember({ text: '一条没有明确来源的记忆', gist: '无来源', salience: 0.5, sensitivity: 'normal' })
  const r = mind.memory.recall({ query: '无来源', k: 3 })
  const hit = (r.data.hits ?? [])[0]
  assert(hit, '应命中')
  assert(Array.isArray(hit.reasons), 'hits 应带 reasons')
  mind.close()
  fs.rmSync(tmp, { recursive: true, force: true })
  return `命中 reasons=${JSON.stringify(hit.reasons)}`
})

// ── D-031：参数治理 ────────────────────────────────────────
await check('PE-8', 'D-031 越界夹取上限并告警', async () => {
  process.env.DSH_MIND_PARAMS = JSON.stringify({ 'scoring.threshold': 999 })
  resetParams()
  const p = getParams()
  eq(p.scoring.threshold, PARAM_SPEC['scoring.threshold'].max, '应夹到上限')
  assert(
    p.warnings.some((w) => w.includes('越界夹取上限')),
    `应留下告警：${JSON.stringify(p.warnings)}`,
  )
  delete process.env.DSH_MIND_PARAMS
  resetParams()
  return `999 → ${p.scoring.threshold}；告警 ${p.warnings.length} 条`
})

await check('PE-9', 'D-031 未知参数被忽略且告警（不静默生效）', async () => {
  process.env.DSH_MIND_PARAMS = JSON.stringify({ 'nope.key': 1 })
  resetParams()
  const p = getParams()
  assert(
    p.warnings.some((w) => w.includes('未知参数被忽略')),
    `应告警未知键：${JSON.stringify(p.warnings)}`,
  )
  delete process.env.DSH_MIND_PARAMS
  resetParams()
  return '未知键被忽略并告警'
})

await check('PE-10', 'D-031 权重之和不为 1 时退回初值', async () => {
  process.env.DSH_MIND_PARAMS = JSON.stringify({ 'scoring.weights.rel': 0.9 })
  resetParams()
  const p = getParams()
  eq(p.scoring.weights.rel, 0.6, '应退回 0.6')
  assert(
    p.warnings.some((w) => w.includes('权重之和')),
    '应告警',
  )
  delete process.env.DSH_MIND_PARAMS
  resetParams()
  return '权重和 0.9+0.2+0.2=1.3 → 退回 0.6/0.2/0.2'
})

await check('PE-11', 'D-031 版本号随参数变化，且默认稳定', async () => {
  resetParams()
  const a1 = getParams().versions.algorithmVersion
  resetParams()
  const a2 = getParams().versions.algorithmVersion
  eq(a1, a2, '同一参数应得同一版本')
  process.env.DSH_MIND_PARAMS = JSON.stringify({ 'scoring.threshold': 0.4 })
  resetParams()
  const b = getParams().versions.algorithmVersion
  delete process.env.DSH_MIND_PARAMS
  resetParams()
  assert(a1 !== b, `参数变化后版本应改变：${a1} vs ${b}`)
  return `${a1} → ${b}`
})

await check('PE-12', 'D-031 trace 带 algorithmVersion/configVersion', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pe12-'))
  const mind = createMind({ dataDir: path.join(tmp, 'd'), keystore: path.join(tmp, 'k') })
  mind.memory.remember({ text: '版本测试用记忆', gist: '版本', salience: 0.8, sensitivity: 'normal' })
  const r = mind.memory.recall({ query: '版本', k: 3 })
  const params = r.data.trace?.params
  assert(params, 'trace 应有 params')
  assert(/^v1-[0-9a-f]{8}$/.test(params.algorithmVersion), `算法版本格式不对：${params.algorithmVersion}`)
  assert(/^v1-[0-9a-f]{8}$/.test(params.configVersion), `配置版本格式不对：${params.configVersion}`)
  mind.close()
  fs.rmSync(tmp, { recursive: true, force: true })
  return `${params.algorithmVersion} / ${params.configVersion}`
})

// ── D-031（补）：在场参数接入 ───────────────────────────────
const withParams = async (obj, fn) => {
  const prev = process.env.DSH_MIND_PARAMS
  process.env.DSH_MIND_PARAMS = JSON.stringify(obj)
  resetParams()
  try {
    return await fn()
  } finally {
    if (prev === undefined) delete process.env.DSH_MIND_PARAMS
    else process.env.DSH_MIND_PARAMS = prev
    resetParams()
  }
}

/** 把 epoch 毫秒换成指定时区的「当天分钟」 */
const minuteOf = (ms, tz) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms))
  const h = Number(parts.find((p) => p.type === 'hour').value)
  const m = Number(parts.find((p) => p.type === 'minute').value)
  return h * 60 + m
}

await check('PE-14', 'D-031 presence.minGapMs 可覆盖并影响计划间隔', async () => {
  const big = await withParams(
    { 'presence.minGapMs': 90 * 60 * 1000, 'presence.wakeWindowStartMin': 0, 'presence.wakeWindowEndMin': 720 },
    () => planDay({ date: '2026-11-18', tz: 'Asia/Hong_Kong', quota: 4 }),
  )
  const gaps = big.times.slice(1).map((t2, i) => Math.round((t2 - big.times[i]) / 60000))
  assert(gaps.length > 0, '应有多个点')
  const minGap = Math.min(...gaps)
  assert(minGap >= 90, `最小间隔应 ≥90 分钟，实际 ${minGap}`)
  return `间隔 ${gaps.join('/')} 分钟（均 ≥90）`
})

await check('PE-15', 'D-031 presence.dailyDefault 可覆盖并进入额度判定', async () => {
  const T = Date.parse('2026-11-18T12:00:00+08:00')
  const r = await withParams({ 'presence.dailyDefault': 1 }, () =>
    canWake({
      nowMs: T,
      tz: 'Asia/Hong_Kong',
      window: [0, 1440],
      turnsToday: 1,
      silentToday: 0,
      lastWakeMs: null,
      lastTurnAt: null,
      minGapMs: 0,
      consent: 'granted',
      emergencyStop: false,
      materials: 2,
    }),
  )
  assert(r.reasons.includes('daily_cap'), `应因额度耗尽被拦：${JSON.stringify(r.reasons)}`)
  return `dailyDefault=1 且今日已用 1 → ${r.reasons.join(',')}`
})

await check('PE-16', 'D-031 presence.hotWindowMs 可覆盖', async () => {
  const T = Date.parse('2026-11-18T12:00:00+08:00')
  const r = await withParams({ 'presence.hotWindowMs': 60 * 60 * 1000 }, () =>
    canWake({
      nowMs: T,
      tz: 'Asia/Hong_Kong',
      window: [0, 1440],
      dailyQuota: 2,
      turnsToday: 0,
      silentToday: 0,
      lastWakeMs: null,
      lastTurnAt: T - 30 * 60e3,
      minGapMs: 0,
      consent: 'granted',
      emergencyStop: false,
      materials: 1,
    }),
  )
  assert(r.reasons.includes('hot_window'), `应被热窗拦：${JSON.stringify(r.reasons)}`)
  return '热窗 60 分钟 + 30 分钟前说过话 → hot_window'
})

await check('PE-17', 'D-031 presence.wakeWindow 可覆盖（点落在时段内）', async () => {
  const plan = await withParams(
    { 'presence.wakeWindowStartMin': 600, 'presence.wakeWindowEndMin': 720, 'presence.minGapMs': 0 },
    () => planDay({ date: '2026-11-18', tz: 'Asia/Hong_Kong', quota: 2 }),
  )
  assert(plan.times.length >= 1, '应有计划点')
  const mins = plan.times.map((ms) => minuteOf(ms, 'Asia/Hong_Kong'))
  for (const m of mins) assert(m >= 600 && m <= 720, `点 ${m} 不在 10:00-12:00 内（全部：${mins.join(',')}）`)
  return `点=${JSON.stringify(mins)} 分钟（均在 600..720）`
})

await check('PE-18', 'D-031 非法时段退回默认并告警', async () => {
  const r = await withParams({ 'presence.wakeWindowStartMin': 700, 'presence.wakeWindowEndMin': 600 }, () => getParams())
  assert(r.warnings.some((w) => w.includes('醒着时段非法')), `应告警：${JSON.stringify(r.warnings)}`)
  eq(r.presence.wakeWindow[0], 12 * 60, '应退回默认起点')
  eq(r.presence.wakeWindow[1], 26 * 60, '应退回默认终点')
  return `end≤start → 退回 [${r.presence.wakeWindow.join(', ')}]`
})

// ── D-032：便条 7 天一提 ────────────────────────────────────
await check('PE-13', 'D-032 无日期便条 7 天一提；有进度不受限', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pe13-'))
  addNote(root, { text: '无日期', nowMs: T0 })
  addNote(root, { text: '有进度', total: 6, done: 2, nowMs: T0 })
  const first = notesForDisplay(root, { nowMs: T0 }).items.map((i) => i.text)
  const soon = notesForDisplay(root, { nowMs: T0 + 3600e3 }).items.map((i) => i.text)
  const later = notesForDisplay(root, { nowMs: T0 + 8 * 24 * 3600e3 }).items.map((i) => i.text)
  assert(first.includes('无日期'), '首次应出现')
  assert(!soon.includes('无日期'), '1 小时后不应再出现')
  assert(soon.includes('有进度'), '有进度的应保留')
  assert(later.includes('无日期'), '8 天后应回来')
  fs.rmSync(root, { recursive: true, force: true })
  return `首见→隐藏→8 天后复现：${JSON.stringify([first.length, soon.length, later.length])}`
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 参数层 / 劲儿 / 重要性 / 便条 验收（D-028 ~ D-032）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

try {
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
  fs.mkdirSync(path.join(here, 'out'), { recursive: true })
  fs.writeFileSync(path.join(here, 'out', 'params-energy.json'), JSON.stringify({ summary, rows }, null, 2))
} catch {
  /* ignore */
}
process.exit(summary.fail > 0 ? 1 : 0)
