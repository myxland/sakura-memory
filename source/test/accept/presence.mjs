#!/usr/bin/env node
/**
 * 在场运行循环验收（P 系列）：确定性时钟 + 注入模型/通道，逐条验证 §7 的行为。
 *
 * 用法：node test/accept/presence.mjs
 * 退出码：0 全过；1 有失败。
 *
 * 注意：这里验的是「她会不会自己开口」这件事本身，不涉及 §16.5 的删除/恢复语义。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMind } from '../../lib/api.js'
import { appendEvent, readEvents } from '../../lib/self/eventlog.js'
import { layout } from '../../lib/sys/paths.js'

const here = path.dirname(fileURLToPath(import.meta.url))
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

const T0 = Date.parse('2026-11-18T15:00:00+08:00')

/** 建一个确定性环境 */
function makePresenceEnv(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-'))
  const dataDir = path.join(root, 'data')
  const keystore = path.join(root, 'keys')
  const state = { delivered: [], deliverMode: 'ok', compose: () => '（主动）我想起你提过的事。' }
  const mind = createMind({
    dataDir,
    keystore,
    tz: 'Asia/Hong_Kong',
    presence: {
      now: () => T0,
      anchorMs: opts.anchorMs ?? T0 - 10 * 3600e3, // 10h 前有行动 → 底噪足够
      window: opts.window ?? [0, 1440],
      minGapMs: 0,
      materials: opts.materials ?? (() => ({ echo: 1, gaps: 1 })),
      model: { compose: (...a) => state.compose(...a) },
      deliver: async (msg) => {
        if (state.deliverMode === 'unknown') return { delivered: false, reason: 'channel_no_ack' }
        if (state.deliverMode === 'throw') throw new Error('channel_down')
        state.delivered.push(msg)
        return { delivered: true }
      },
    },
  })
  return {
    root,
    dataDir,
    mind,
    state,
    cleanup() {
      try {
        mind.close()
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* Windows 偶发 EBUSY */
      }
    },
  }
}

const eventsOf = (env) => readEvents(layout(env.dataDir).events).events
const setMeta = (env, k, v) => env.mind.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v))

await check('P1', '未同意 → 不开口、不投递、不留「已确认」', async () => {
  const env = makePresenceEnv()
  const r = await env.mind.presence.tick({ nowMs: T0 })
  eq(r.data.action, 'skip', '未同意时动作')
  assert(r.data.reasons.includes('consent_none'), `原因应为 consent_none：${r.data.reasons}`)
  eq(env.state.delivered.length, 0, '投递次数')
  eq(eventsOf(env).filter((e) => e.type === 'utterance').length, 0, 'utterance 事件数')
  env.cleanup()
  return 'consent_none 拦下，零投递、零事件'
})

await check('P2', '同意 + 四条件 + 劲儿够 → 开口一次并落盘', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  const before = eventsOf(env).length
  const r = await env.mind.presence.tick({ nowMs: T0 })
  eq(r.data.action, 'wake', '动作')
  eq(env.state.delivered.length, 1, '投递次数')
  const evs = eventsOf(env)
  assert(evs.length > before, '应写入事件')
  // 开口之后还会写 `proactive_inflight:done` 审计，所以按类型取，不取最后一条
  const last = evs.filter((e) => e.type === 'utterance').pop()
  assert(last, '应有 utterance 事件')
  eq(last.type, 'utterance', '事件类型')
  eq(last.source, 'agent', '事件来源')
  assert(String(last.note ?? '').includes('proactive-turn'), `note 应含 proactive-turn，实际 ${last.note}`)
  assert(last.payload_ref, '事件应带载荷引用（正文外置）')
  const wakeMeta = env.mind.db.prepare("SELECT v FROM meta WHERE k='presence.last_wake_ms'").get()
  assert(wakeMeta && Number(wakeMeta.v) === T0, 'last_wake_ms 应记账')
  env.cleanup()
  return `wake，投递 1 次，事件 ${last.event_id.slice(-6)}（payload 外置），last_wake 已记`
})

await check('P3', '热窗（刚有用户回合）→ 不打扰', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  setMeta(env, 'presence.last_turn_ms', T0 - 60_000) // 1 分钟前说过话
  const r = await env.mind.presence.tick({ nowMs: T0 })
  eq(r.data.action, 'skip', '动作')
  assert(r.data.reasons.includes('hot_window'), `原因应含 hot_window：${r.data.reasons}`)
  eq(env.state.delivered.length, 0, '投递次数')
  env.cleanup()
  return 'hot_window 拦下（10 分钟内不插话）'
})

await check('P4', '空桌（没有材料）→ 不开口', async () => {
  const env = makePresenceEnv({ materials: () => ({}) })
  env.mind.presence.set({ consentDecision: 'granted' })
  const r = await env.mind.presence.tick({ nowMs: T0 })
  eq(r.data.action, 'skip', '动作')
  assert(r.data.reasons.includes('empty_desk'), `原因应含 empty_desk：${r.data.reasons}`)
  eq(env.state.delivered.length, 0, '投递次数')
  env.cleanup()
  return 'empty_desk 拦下（没有材料就不开口）'
})

await check('P5', '投递不确定 → unknown_delivery 标记，且同 intent 重试不重发', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  env.state.deliverMode = 'unknown'
  const r1 = await env.mind.presence.tick({ nowMs: T0, intentId: 'intent-fixed-1' })
  eq(r1.data.action, 'silent', '首次动作')
  eq(r1.data.delivery, 'unknown_delivery', '投递状态')
  eq(env.state.delivered.length, 0, '不应计入已投递')
  const silentNote = eventsOf(env).filter((e) => e.type === 'system_audit').map((e) => String(e.note ?? ''))
  assert(silentNote.some((n) => n.includes('unknown_delivery')), `应写入 silent 事件：${JSON.stringify(silentNote)}`)

  // 同 intent 重试：即使通道恢复，也不得重发
  env.state.deliverMode = 'ok'
  const r2 = await env.mind.presence.tick({ nowMs: T0, intentId: 'intent-fixed-1' })
  eq(r2.data.action, 'skip', '重试动作')
  assert(r2.data.reasons.includes('already_delivered'), `原因应为 already_delivered：${r2.data.reasons}`)
  eq(env.state.delivered.length, 0, '重试不得补发')
  env.cleanup()
  return 'unknown_delivery 已标记；同 intent 重试被 already_delivered 拦下，零补发'
})

await check('P6', '紧急停止 → 立即不开口', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  env.mind.presence.set({ stop: true })
  const r = await env.mind.presence.tick({ nowMs: T0 })
  eq(r.data.action, 'skip', '动作')
  assert(r.data.reasons.includes('emergency_stop'), `原因应为 emergency_stop：${r.data.reasons}`)
  eq(env.state.delivered.length, 0, '投递次数')
  env.cleanup()
  return 'emergency_stop 立即生效'
})

await check('P7', '额度用尽 → 不再开口', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  env.mind.presence.set({ dailyQuota: 1 })
  const first = await env.mind.presence.tick({ nowMs: T0 })
  eq(first.data.action, 'wake', '第一次应开口')
  // 让劲儿重新够（把锚点推到更早，模拟时间流逝）
  setMeta(env, 'presence.last_wake_ms', 0)
  setMeta(env, 'presence.last_turn_ms', 0)
  env.state.deliverMode = 'ok'
  const env2ed = env
  env2ed.mind.db.prepare("DELETE FROM meta WHERE k='presence.anchor'").run()
  const r2 = await env2ed.mind.presence.tick({ nowMs: T0 + 3 * 3600e3 })
  // 底噪按 lastWake=0 计算会极大 → 但 dailyQuota=1 已被消耗 → daily_cap
  eq(r2.data.action, 'skip', '第二拍动作')
  assert(r2.data.reasons.some((x) => x === 'daily_cap'), `原因应含 daily_cap：${r2.data.reasons}`)
  env.cleanup()
  return `额度 1：首拍 wake，第二拍 daily_cap 拦下（投递总数 ${env.state.delivered.length}）`
})

await check('P8', '计划可复现 + 循环启停', async () => {
  const env = makePresenceEnv()
  env.mind.presence.set({ consentDecision: 'granted' })
  const p1 = env.mind.presence.plan({ nowMs: T0 })
  const p2 = env.mind.presence.plan({ nowMs: T0 })
  eq(JSON.stringify(p1.data.times), JSON.stringify(p2.data.times), '同输入同计划')
  assert(p1.data.times.length >= 1, '默认额度下应有唤醒点')

  const s1 = env.mind.presence.loopStart()
  eq(s1.data.ok, true, '启动循环')
  eq(env.mind.presence.runnerState().data.running, true, '运行中')
  const s2 = env.mind.presence.loopStop()
  eq(s2.data.ok, true, '停止循环')
  eq(env.mind.presence.runnerState().data.running, false, '已停止')
  env.cleanup()
  return `计划确定性 OK（${p1.data.times.length} 个点/日）；loop start/stop 正常`
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 在场运行循环验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

const outFile = path.join(here, 'out', 'presence.json')
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 2))
process.exit(summary.fail > 0 ? 1 : 0)
