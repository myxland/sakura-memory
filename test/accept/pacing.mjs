#!/usr/bin/env node
/** 时间感、短句节奏、房间发言时机（PACE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { gapPhrase, timeSense } from '../../lib/self/timesense.js'
import { shouldSpeak, pickSpeakers, interjectAllowed } from '../../lib/world/rooms.js'
import { deliveryPlan } from '../../lib/self/delivery.js'
import { proactiveDecision } from '../../lib/self/proactive.js'
import { getStatus, setStatus, canBeInterrupted, statusHistory } from '../../lib/self/presence-status.js'
import { addOutbox, listOutbox, setOutboxStatus } from '../../lib/self/outbox.js'
import { recordSample } from '../../lib/cards/samples.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('PACE-1', '时间短语：分钟/小时/天', async () => {
  assert(gapPhrase(30_000) === '刚刚', '刚刚')
  assert(gapPhrase(10 * 60_000) === '10 分钟前', '分钟')
  assert(gapPhrase(5 * 3600_000) === '5 小时前', '小时')
  assert(gapPhrase(3 * 86400_000) === '3 天前', '天')
  return '短语'
})

await check('PACE-2', '时间感进注入；短句要求简短', async () => {
  const e = env()
  recordSample(e.db, { assistantText: '在呢。', nowMs: T0 - 3 * 3600_000 })
  const sense = timeSense(e.db, { nowMs: T0 })
  assert(sense.gapMs >= 3 * 3600_000 - 1000, '间隔')
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '嗯', context: { nowMs: T0 } })
  const blob = String(inj.tail) + ' ' + String(inj.state)
  assert(blob.includes('【时间感】'), '应注入时间感：' + blob.slice(0, 200))
  assert(blob.includes('【这轮】'), '短句提示')
  e.cleanup()
  return '注入'
})

await check('PACE-3', '房间发言时机：太短/点别人/主动重复', async () => {
  const room = { messages: [{ sender: { kind: 'card', id: 'a' }, text: '在' }] }
  eq(shouldSpeak(room, { text: '嗯', sender: { kind: 'card', id: 'b' } }).ok, false, '太短')
  eq(shouldSpeak(room, { text: '你怎么看？', sender: { kind: 'card', id: 'b' }, to: ['a'] }).ok, false, '点别人')
  eq(shouldSpeak({ messages: [] }, { text: '在吗？', sender: { kind: 'card', id: 'a' }, reason: 'proactive' }).ok, true, '正常')
  const rep = shouldSpeak(room, { text: '在吗？', sender: { kind: 'card', id: 'a' }, reason: 'proactive' })
  eq(rep.ok, false, '主动连发')
  return '时机'
})

await check('ROOM-TURN-2', '房间发言顺序：被点名优先、刚说过排后', async () => {
  const room = { participants: ['a', 'b', 'c'], messages: [{ sender: { kind: 'card', id: 'a' }, text: '在', to: ['b'] }] }
  eq(pickSpeakers(room, { max: 2 })[0], 'b', '点名的先')
  eq(pickSpeakers(room, { max: 2 }).includes('a'), false, '刚说过排后')
  eq(interjectAllowed(room, { cardId: 'c', message: room.messages[0] }), false, '没点名不许插')
  eq(interjectAllowed(room, { cardId: 'b', message: room.messages[0] }), true, '被点名可接')
  return '顺序/插话'
})

await check('EXP-DELIV-1', '投递计划：模式/延迟/分段', async () => {
  const p = deliveryPlan('今天去书店了。看到一本讲植物的书。', { hour: 15 })
  assert(p.ok && p.chunks.length >= 1 && p.totalDelayMs > 0, '计划：' + JSON.stringify(p).slice(0, 160))
  return '投递计划'
})

await check('PROACT-1', '主动决定：预算/到点/闭环/承诺', async () => {
  const e = env()
  const r = proactiveDecision(e.db, { nowMs: T0 })
  assert(r.ok, '可以主动')
  eq(r.reason, 'nothing', '没理由')
  e.cleanup()
  return '决定'
})

await check('STATUS-1', '状态与打扰规则：忙/困/深夜不接', async () => {
  const e = env()
  setStatus(e.db, { state: 'busy', note: '在赶稿', nowMs: T0 })
  eq(getStatus(e.db).state, 'busy', '状态')
  eq(canBeInterrupted(e.db, { nowMs: T0 }).ok, false, '忙时不接')
  setStatus(e.db, { state: 'free', nowMs: T0 })
  eq(canBeInterrupted(e.db, { nowMs: T0 }).ok, true, '有空可接')
  const night = new Date('2026-11-19T01:00:00+08:00').getTime()
  eq(canBeInterrupted(e.db, { nowMs: night }).reason, 'night', '深夜不接')
  e.cleanup()
  return '状态/打扰'
})

await check('OUTBOX-1', '投递队列：待发/已发', async () => {
  const e = env()
  const r = addOutbox(e.db, { text: '今天想你了', hour: 15, nowMs: T0 })
  assert(r.ok && r.item.status === 'queued' && r.item.chunks.length >= 1, '入队：' + JSON.stringify(r))
  assert(setOutboxStatus(e.db, { id: r.item.id, status: 'sent', nowMs: T0 }).ok, '标记已发')
  eq(listOutbox(e.db)[0].status, 'sent', '状态')
  e.cleanup()
  return '投递队列'
})

await check('STATUS-HIST-1', '状态历史保留最近变更', async () => {
  const e = env()
  setStatus(e.db, { state: 'free', nowMs: T0 })
  setStatus(e.db, { state: 'busy', note: '赶稿', nowMs: T0 + 1000 })
  const h = statusHistory(e.db)
  assert(h.length === 2 && h[0].state === 'busy' && h[0].note === '赶稿', '历史：' + JSON.stringify(h))
  e.cleanup()
  return '状态历史'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 时间感/节奏（PACE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
