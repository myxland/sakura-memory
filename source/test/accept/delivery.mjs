#!/usr/bin/env node
/**
 * 交付语义验收（DL 系列，D-049）。
 *
 * 覆盖 §7.9 的可落地部分：
 *   DL-1/2 额度原子预留（日/周上限、释放）
 *   DL-3   工具副作用 intent→did 两阶段；超时 → unknown_delivery，不自动重发
 *   DL-4   跳过原因会写审计并计数
 *   DL-5   预约被跳过会标状态并写 appointment_skipped 审计
 *   DL-6   runner 里：预留失败 → 不投递、记 daily_quota；投递不确定 → 保守占额
 *
 * 用法：node test/accept/delivery.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { layout } from '../../lib/sys/paths.js'
import { readEvents } from '../../lib/self/eventlog.js'
import {
  reserveQuota,
  commitQuota,
  releaseQuota,
  beginSideEffect,
  completeSideEffect,
  reconcileSideEffects,
  listSideEffects,
  recordSkip,
  skipCounts,
  skipAppointment,
  weekKey,
  reconcileReservations,
  listReservations,
} from '../../lib/presence/delivery.js'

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

function freshDb(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `dl-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  return {
    root,
    mind,
    db: mind.db,
    cleanup() {
      try {
        mind.close?.()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

const DAY = '2026-11-18'

await check('DL-1', '额度原子预留：日上限生效，释放后可再占', async () => {
  const env = freshDb('q1')
  const a = reserveQuota(env.db, { localDay: DAY, dailyLimit: 2, weeklyLimit: 10, nowMs: 1 })
  const b = reserveQuota(env.db, { localDay: DAY, dailyLimit: 2, weeklyLimit: 10, nowMs: 2 })
  eq(a.ok, true, '第一次应成功')
  eq(b.ok, true, '第二次应成功')
  const c = reserveQuota(env.db, { localDay: DAY, dailyLimit: 2, weeklyLimit: 10, nowMs: 3 })
  eq(c.ok, false, '第三次应失败')
  eq(c.reason, 'daily_quota', '原因应是 daily_quota')
  releaseQuota(env.db, a.token)
  const d = reserveQuota(env.db, { localDay: DAY, dailyLimit: 2, weeklyLimit: 10, nowMs: 4 })
  eq(d.ok, true, '释放后应能再占')
  env.cleanup()
  return `2 次成功 → 第 3 次 daily_quota → 释放后可再占（日=${d.daily}）`
})

await check('DL-2', '额度原子预留：周上限独立生效', async () => {
  const env = freshDb('q2')
  const first = reserveQuota(env.db, { localDay: DAY, dailyLimit: 100, weeklyLimit: 1, nowMs: 1 })
  eq(first.ok, true, '第一次应成功')
  const second = reserveQuota(env.db, { localDay: DAY, dailyLimit: 100, weeklyLimit: 1, nowMs: 2 })
  eq(second.ok, false, '第二次应失败')
  eq(second.reason, 'weekly_quota', '原因应是 weekly_quota')
  assert(typeof weekKey(DAY) === 'string' && weekKey(DAY).includes('W'), '周键应形如 2026-W47')
  env.cleanup()
  return `周上限 1 → 第二次 ${second.reason}（周键 ${weekKey(DAY)}）`
})

await check('DL-3', '副作用两阶段：intent → did；超时 → unknown_delivery 且不重发', async () => {
  const env = freshDb('se')
  const T = Date.parse('2026-11-18T10:00:00+08:00')
  beginSideEffect(env.db, { opId: 'op-1', tool: 'send_message', argsHash: 'h1', nowMs: T })
  let rec = reconcileSideEffects(env.db, { timeoutMs: 5 * 60_000, nowMs: T + 60_000 })
  eq(rec.promoted, 0, '未超时不应升级')
  eq(listSideEffects(env.db, { state: 'intent' }).length, 1, '仍是 intent')
  completeSideEffect(env.db, { opId: 'op-1', nowMs: T + 60_000 })
  eq(listSideEffects(env.db, { state: 'did' }).length, 1, '应记为 did')

  beginSideEffect(env.db, { opId: 'op-2', tool: 'send_message', argsHash: 'h2', nowMs: T })
  rec = reconcileSideEffects(env.db, { timeoutMs: 5 * 60_000, nowMs: T + 6 * 60_000 })
  eq(rec.promoted, 1, '超时应升为 unknown_delivery')
  const unknown = listSideEffects(env.db, { state: 'unknown_delivery' })
  eq(unknown.length, 1, '应有 1 条 unknown_delivery')
  eq(unknown[0].op_id, 'op-2', '升级的应是 op-2')
  // 不自动重发：再次对账不会改变状态
  const again = reconcileSideEffects(env.db, { timeoutMs: 5 * 60_000, nowMs: T + 30 * 60_000 })
  eq(again.promoted, 0, 'unknown_delivery 不应被再次处理')
  env.cleanup()
  return 'intent→did；超时→unknown_delivery；不自动重发'
})

await check('DL-4', '跳过会写审计并计数', async () => {
  const env = freshDb('sk')
  const T = Date.parse('2026-11-18T11:00:00+08:00')
  const r = recordSkip(path.join(env.root, 'd'), env.db, { reason: 'daily_quota', localDay: DAY, nowMs: T })
  eq(r.ok, true, '记录应成功')
  const counts = skipCounts(env.db, DAY)
  eq(counts.daily_quota, 1, '应计数 1 次')
  const evs = readEvents(layout(path.join(env.root, 'd')).events).events
  assert(evs.some((e) => String(e.note ?? '').includes('presence_skip:daily_quota')), '应有审计事件')
  env.cleanup()
  return '审计事件 + 计数 1'
})

await check('DL-5', '预约被跳过：状态与审计都留痕', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-ap-'))
  const dataDir = path.join(root, 'd')
  fs.mkdirSync(dataDir, { recursive: true })
  const f = layout(dataDir).appointments
  fs.writeFileSync(
    f,
    JSON.stringify({
      version: 1,
      items: [{ id: 'ap-1', due_at: '2026-11-18T03:00:00.000Z', status: 'pending', grace_min: 0, text: '提醒她喝水' }],
    }),
  )
  const r = skipAppointment(dataDir, 'ap-1', 'daily_quota', Date.parse('2026-11-18T11:10:00+08:00'))
  eq(r.ok, true, `跳过应成功：${JSON.stringify(r)}`)
  const after = JSON.parse(fs.readFileSync(f, 'utf8'))
  eq(after.items.filter((a) => a.id === 'ap-1').length, 0, 'pending 列表里不应再有它')
  const evs = readEvents(layout(dataDir).events).events
  assert(evs.some((e) => String(e.note ?? '').includes('appointment_skipped:daily_quota')), '应写 appointment_skipped 审计')
  fs.rmSync(root, { recursive: true, force: true })
  return '标 skipped + appointment_skipped:daily_quota'
})

await check('DL-6', 'runner：预留失败不发；投递不确定则保守占额', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-run-'))
  const T0 = Date.parse('2026-11-18T15:00:00+08:00')
  const state = { delivered: 0, mode: 'unknown' }
  const mind = createMind({
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    tz: 'Asia/Hong_Kong',
    presence: {
      now: () => T0,
      anchorMs: T0 - 10 * 3600e3,
      window: [0, 1440],
      minGapMs: 0,
      materials: () => ({ echo: 1, gaps: 1, stale: 3, wish: 2 }),
      model: { compose: () => '（主动）我想起你提过的事。' },
      deliver: async () => {
        state.delivered += 1
        if (state.mode === 'unknown') return { delivered: false, reason: 'channel_no_ack' }
        return { delivered: true }
      },
    },
  })
  const setMeta = (k, v) => mind.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v))
  setMeta('presence.daily_quota', '1')
  mind.presence.set({ consentDecision: 'granted' })

  const r1 = await mind.presence.tick({ nowMs: T0, intentId: 'dl-6-1' })
  eq(r1.data.delivery ?? r1.data.action, 'unknown_delivery', `第一次应 unknown_delivery：${JSON.stringify(r1.data)}`)
  eq(state.delivered, 1, '只投递一次')
  const used = Number(mind.db.prepare("SELECT v FROM meta WHERE k LIKE 'presence.quota.daily.%'").get()?.v ?? 0)
  eq(used, 1, '不确定的投递应保守占额')

  const r2 = await mind.presence.tick({ nowMs: T0 + 8 * 3600e3, intentId: 'dl-6-2' })
  eq(r2.data.action, 'skip', `第二次应 skip：${JSON.stringify(r2.data)}`)
  assert(r2.data.reasons.includes('daily_quota'), `原因应是 daily_quota：${r2.data.reasons}`)
  eq(state.delivered, 1, '预留失败不应再投递')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return '第一次 unknown_delivery 且占额；第二次 daily_quota 且零投递'
})

await check('DL-7', '在途消息：发送后复查同意，期间撤回则审计 + 清空预约', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl7-'))
  const T0 = Date.parse('2026-11-18T15:00:00+08:00')
  let mind = null
  const box = {}
  let revoked = false
  mind = createMind({
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    tz: 'Asia/Hong_Kong',
    presence: {
      now: () => T0,
      anchorMs: T0 - 10 * 3600e3,
      window: [0, 1440],
      minGapMs: 0,
      materials: () => ({ echo: 1, gaps: 1 }),
      model: { compose: () => '（主动）我想起你提过的事。' },
      deliver: async () => {
        box.mind.presence.set({ consentDecision: 'declined' })
        revoked = true
        return { delivered: true }
      },
    },
  })
  box.mind = mind
  mind.presence.set({ consentDecision: 'granted' })
  const r = await mind.presence.tick({ nowMs: T0, intentId: 'dl7-1' })
  eq(revoked, true, '投递时应触发过撤回')
  eq(r.data.inflightRevoked, true, '应标记在途撤回')
  assert(String(r.data.delivery).includes('inflight_revoked'), '送达状态应标 inflight_revoked')
  const notes = readEvents(layout(path.join(root, 'd')).events).events.map((e) => String(e.note ?? ''))
  assert(notes.includes('consent_revoked_inflight:dl7-1'), '应有 consent_revoked_inflight 审计')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return '在途撤回被标记并审计'
})

await check('DL-8', '在途消息的独立审计：start / done', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl8-'))
  const T0 = Date.parse('2026-11-18T15:00:00+08:00')
  const mind = createMind({
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    tz: 'Asia/Hong_Kong',
    presence: {
      now: () => T0,
      anchorMs: T0 - 10 * 3600e3,
      window: [0, 1440],
      minGapMs: 0,
      materials: () => ({ echo: 1, gaps: 1 }),
      model: { compose: () => '（主动）我想起你提过的事。' },
      deliver: async () => ({ delivered: true }),
    },
  })
  mind.presence.set({ consentDecision: 'granted' })
  await mind.presence.tick({ nowMs: T0, intentId: 'dl8-1' })
  const notes = readEvents(layout(path.join(root, 'd')).events).events.map((e) => String(e.note ?? ''))
  assert(notes.includes('proactive_inflight:start:dl8-1'), '应有 start 审计')
  assert(notes.includes('proactive_inflight:done:dl8-1'), '应有 done 审计')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return 'start 与 done 各一条'
})

await check('DL-9', '明确未发出 → 释放预留（不占额）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl9-'))
  const T0 = Date.parse('2026-11-18T15:00:00+08:00')
  const mind = createMind({
    dataDir: path.join(root, 'd'),
    keystore: path.join(root, 'k'),
    tz: 'Asia/Hong_Kong',
    presence: {
      now: () => T0,
      anchorMs: T0 - 10 * 3600e3,
      window: [0, 1440],
      minGapMs: 0,
      materials: () => ({ echo: 1, gaps: 1 }),
      model: { compose: () => '（主动）我想起你提过的事。' },
      deliver: async () => ({ delivered: false, definitelyNotSent: true, reason: 'channel_refused' }),
    },
  })
  mind.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run('presence.daily_quota', '1')
  mind.presence.set({ consentDecision: 'granted' })
  await mind.presence.tick({ nowMs: T0, intentId: 'dl9-1' })
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date(T0))
  const used = Number(mind.db.prepare('SELECT v FROM meta WHERE k = ?').get('presence.quota.daily.' + day)?.v ?? 0)
  eq(used, 0, '明确未发出应释放额度')
  const notes = readEvents(layout(path.join(root, 'd')).events).events.map((e) => String(e.note ?? ''))
  assert(notes.includes('proactive_inflight:not_sent:dl9-1'), '应有 not_sent 审计')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return '额度已释放，审计 not_sent'
})

await check('DL-10', '额度对账：有投递标记的提交；超期无标记判 unknown 且不返还', async () => {
  const env = freshDb('q10')
  const T = Date.parse('2026-11-18T10:00:00+08:00')
  const a = reserveQuota(env.db, { localDay: DAY, dailyLimit: 10, weeklyLimit: 100, intentId: 'ia', nowMs: T })
  const b = reserveQuota(env.db, { localDay: DAY, dailyLimit: 10, weeklyLimit: 100, intentId: 'ib', nowMs: T - 30 * 3600e3 })
  const c = reserveQuota(env.db, { localDay: DAY, dailyLimit: 10, weeklyLimit: 100, intentId: 'ic', nowMs: T })
  assert(a.ok && b.ok && c.ok, '三次预留都应成功')
  env.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run('presence.delivered.ia', 'h1')
  const r = reconcileReservations(env.db, { nowMs: T, dataDir: path.join(env.root, 'd') })
  eq(r.delivered, 1, '有标记的应提交')
  eq(r.unknown, 1, '超期无标记的应判 unknown')
  eq(r.pending, 1, '还在有效期内的应保持 pending')
  const res = listReservations(env.db)
  eq(res.length, 1, '只剩一条 pending 预留')
  eq(res[0].info.intentId, 'ic', '剩下的是 ic')
  const unknownRows = env.db.prepare("SELECT COUNT(*) AS c FROM meta WHERE k LIKE 'presence.quota.unknown.%'").get()
  assert(Number(unknownRows.c) === 1, 'unknown 台账应有一条')
  env.cleanup()
  return `delivered ${r.delivered} / unknown ${r.unknown} / pending ${r.pending}`
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 交付语义验收（D-049）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
