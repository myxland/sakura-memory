#!/usr/bin/env node
/**
 * 房间中继验收（RO 系列，P5 最小闭环）。
 *
 * 验证：造房、公开发言、私密对用户遮蔽、投递（在线/离线）、待取、回复归属、轮次上限。
 *
 * 用法：node test/accept/rooms.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRoom, listRooms, getRoom, postMessage, viewForUser, relayMessage, autoRelay, takePending, appendReply, closeRoom, deleteRoom, setParticipants, setRoomOptions, boundOnly, attachRoom, roomOfSession, pickAddressed, cleanAliases, wakeCard, summarizeForNewcomer, resolveAgentTarget, assistantTextOf } from '../../lib/world/rooms.js'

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
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-'))
  return {
    dir: root,
    cleanup() {
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

await check('RO-1', '造房：参与者与默认值', async () => {
  const e = env()
  const r = createRoom(e.dir, { name: '图书室', participants: ['card_a', 'card_b'], nowMs: T0 })
  assert(r.ok, '应成功')
  eq(r.room.participants.length, 2, '参与者')
  eq(r.room.cap, 0, '默认无轮次上限')
  eq(listRooms(e.dir).length, 1, '列表可见')
  e.cleanup()
  return r.room.id
})

await check('RO-2', '公开发言：用户与卡都能看见', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '你们好', nowMs: T0 + 1000 })
  assert(p.ok, '应成功')
  const view = viewForUser(getRoom(e.dir, room.id))
  eq(view.messages.length, 1, '消息数')
  eq(view.messages[0].text, '你们好', '文字')
  eq(view.messages[0].masked, false, '不遮蔽')
  e.cleanup()
  return '公开可见'
})

await check('RO-3', '私密消息：用户看到 ***，房里仍是原文', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], nowMs: T0 })
  postMessage(e.dir, { roomId: room.id, sender: { kind: 'card', id: 'card_a' }, text: '悄悄话', visibility: 'private_between', to: ['card_b'], nowMs: T0 + 1000 })
  const view = viewForUser(getRoom(e.dir, room.id))
  eq(view.messages[0].text, '***', '用户视图遮蔽')
  eq(view.messages[0].masked, true, '标记遮蔽')
  eq(getRoom(e.dir, room.id).messages[0].text, '悄悄话', '房里原文还在')
  e.cleanup()
  return '*** 遮蔽 / 原文保留'
})

await check('RO-4', '投递：在线卡收到，离线卡进 pending', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '你们好', nowMs: T0 + 1000 })
  const calls = []
  const agents = { get: (id) => (id === 'card_b' ? { followup: (m) => calls.push([id, m.text]) } : null) }
  const r = relayMessage(e.dir, room.id, p.message, { agents, nowMs: T0 + 2000 })
  eq(r.delivered.join(','), 'card_b', '在线卡收到')
  eq(r.queued.join(','), 'card_a', '离线卡排队')
  eq(calls.length, 1, 'followup 一次')
  e.cleanup()
  return '1 投递 / 1 排队'
})

await check('RO-5', '离线取件：上线后拉走自己的 pending', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '在吗', nowMs: T0 + 1000 })
  relayMessage(e.dir, room.id, p.message, { agents: null })
  const pend = takePending(e.dir, room.id, 'card_a')
  eq(pend.messages.length, 1, '应取到 1 条')
  eq(takePending(e.dir, room.id, 'card_a').messages.length, 0, '取走后清空')
  e.cleanup()
  return '离线消息 1 条'
})

await check('RO-6', '回复归属：卡说话记在卡名下', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], nowMs: T0 })
  appendReply(e.dir, room.id, { cardId: 'card_b', text: '嗯，知道了。', nowMs: T0 + 1000 })
  const view = viewForUser(getRoom(e.dir, room.id))
  eq(view.messages[0].sender.kind, 'card', '发送者类型')
  eq(view.messages[0].sender.id, 'card_b', '发送者')
  e.cleanup()
  return 'card_b 回复'
})

await check('RO-7', '轮次上限：cap=1 时第二次中继被拒', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a', 'card_b'], cap: 1, nowMs: T0 })
  const p1 = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '一', nowMs: T0 + 1000 })
  const r1 = relayMessage(e.dir, room.id, p1.message, { agents: null, nowMs: T0 + 2000 })
  assert(r1.ok, '第一次应成功')
  // 同一用户消息的第二轮中继（没有新的用户发言）应被 cap 挡住
  const r2 = relayMessage(e.dir, room.id, p1.message, { agents: null, nowMs: T0 + 4000 })
  eq(r2.ok, false, '第二次应被拒')
  eq(r2.reason, 'round_cap_reached', '原因')
  e.cleanup()
  return 'cap 生效'
})

await check('RO-8', '关房：关后不能再发言', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: 'r', participants: ['card_a'], nowMs: T0 })
  closeRoom(e.dir, room.id)
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '还在吗', nowMs: T0 + 1000 })
  eq(p.ok, false, '应拒绝')
  eq(p.reason, 'room_closed', '原因')
  e.cleanup()
  return '关房拒绝发言'
})

await check('RO-9', '群聊：3 人房，一条消息投给其余两人', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '三人', participants: ['card_a', 'card_b', 'card_c'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '都在吗', nowMs: T0 + 1000 })
  const calls = []
  const agents = { get: (id) => ({ followup: (m) => calls.push(id) }) }
  const r = relayMessage(e.dir, room.id, p.message, { agents, nowMs: T0 + 2000 })
  eq(r.delivered.length, 3, '三人房应投给 3 张卡')
  eq(calls.sort().join(','), 'card_a,card_b,card_c', '投给全部卡')
  e.cleanup()
  return '3 人各收到一次'
})

await check('RO-10', '双人互投：卡的回复继续投给另一张卡', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '双人', participants: ['card_a', 'card_b'], nowMs: T0 })
  appendReply(e.dir, room.id, { cardId: 'card_a', text: '你也来看书吗', nowMs: T0 + 1000 })
  const reply = getRoom(e.dir, room.id).messages.at(-1)
  const calls = []
  const agents = { get: (id) => ({ followup: (m) => calls.push([id, m.text]) }) }
  const r = autoRelay(e.dir, room.id, reply, { agents, nowMs: T0 + 2000 })
  assert(r.ok, `应成功：${JSON.stringify(r)}`)
  eq(r.delivered.join(','), 'card_b', '应投给 card_b')
  eq(calls[0][1], '你也来看书吗', '原文')
  e.cleanup()
  return 'a → b'
})

await check('RO-11', '停止词：回复含停止词不再往下投', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '双人', participants: ['card_a', 'card_b'], stopWords: ['晚安'], nowMs: T0 })
  appendReply(e.dir, room.id, { cardId: 'card_a', text: '那我先睡了，晚安', nowMs: T0 + 1000 })
  const reply = getRoom(e.dir, room.id).messages.at(-1)
  const r = autoRelay(e.dir, room.id, reply, { agents: null, nowMs: T0 + 2000 })
  eq(r.ok, false, '应停止')
  eq(r.reason, 'stop_word', '原因')
  e.cleanup()
  return '晚安 → 停止'
})

await check('RO-12', '轮次上限：双人互投到 cap 后停止', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '双人', participants: ['card_a', 'card_b'], cap: 1, nowMs: T0 })
  appendReply(e.dir, room.id, { cardId: 'card_a', text: '第一句', nowMs: T0 + 1000 })
  const r1 = autoRelay(e.dir, room.id, getRoom(e.dir, room.id).messages.at(-1), { agents: null, nowMs: T0 + 2000 })
  assert(r1.ok, `第一轮应成功：${JSON.stringify(r1)}`)
  appendReply(e.dir, room.id, { cardId: 'card_b', text: '第二句', nowMs: T0 + 3000 })
  const r2 = autoRelay(e.dir, room.id, getRoom(e.dir, room.id).messages.at(-1), { agents: null, nowMs: T0 + 4000 })
  eq(r2.ok, false, '第二轮应被上限挡住')
  eq(r2.reason, 'round_cap_reached', '原因')
  e.cleanup()
  return 'cap=1 生效'
})

await check('RW-1', '唤醒：pending 逐条投递，投完清空', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '唤醒', participants: ['card_a', 'card_b'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '在吗', nowMs: T0 })
  relayMessage(e.dir, room.id, p.message, { agents: null, nowMs: T0 })
  relayMessage(e.dir, room.id, p.message, { agents: null, nowMs: T0 })
  const sent = []
  const r = await wakeCard(e.dir, room.id, {
    cardId: 'card_a',
    sessionId: 'sess_a',
    resolveAgent: async () => ({ agent: { ok: true } }),
    followup: (agent, text) => sent.push(text),
  })
  eq(r.ok, true, '应成功')
  eq(r.delivered, 2, '应投 2 条')
  eq(sent.length, 2, 'followup 2 次')
  eq(takePending(e.dir, room.id, 'card_a').messages.length, 0, '应清空')
  e.cleanup()
  return '2 条投递 + 清空'
})

await check('RW-2', '唤醒失败：pending 保留', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '唤醒', participants: ['card_a'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '在吗', nowMs: T0 })
  relayMessage(e.dir, room.id, p.message, { agents: null, nowMs: T0 })
  const r = await wakeCard(e.dir, room.id, {
    cardId: 'card_a',
    sessionId: 'sess_a',
    resolveAgent: async () => ({ error: 'session_not_found' }),
    followup: () => {},
  })
  eq(r.ok, false, '应失败')
  eq(r.reason, 'resolve_failed', '原因')
  eq(takePending(e.dir, room.id, 'card_a').messages.length, 1, 'pending 应保留')
  e.cleanup()
  return 'resolve 失败，pending 保留'
})

await check('RW-3', '没有 pending 时不唤醒', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '空', participants: ['card_a'], nowMs: T0 })
  let called = 0
  const r = await wakeCard(e.dir, room.id, {
    cardId: 'card_a',
    sessionId: 'sess_a',
    resolveAgent: async () => {
      called += 1
      return { agent: {} }
    },
    followup: () => {},
  })
  eq(r.ok, true, '应成功')
  eq(r.delivered, 0, '0 条')
  eq(called, 0, '不应唤醒')
  e.cleanup()
  return '无 pending 不唤醒'
})

await check('RW-4', '只取自己的 pending：唤醒 card_a 不影响 card_b', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '群', participants: ['card_a', 'card_b', 'card_c'], nowMs: T0 })
  const p = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '都在吗', nowMs: T0 })
  relayMessage(e.dir, room.id, p.message, { agents: null, nowMs: T0 })
  const r = await wakeCard(e.dir, room.id, {
    cardId: 'card_a',
    sessionId: 'sess_a',
    resolveAgent: async () => ({ agent: {} }),
    followup: () => {},
  })
  eq(r.delivered, 1, 'card_a 1 条')
  eq(takePending(e.dir, room.id, 'card_b').messages.length, 1, 'card_b 应还在')
  eq(takePending(e.dir, room.id, 'card_c').messages.length, 1, 'card_c 应还在')
  e.cleanup()
  return '只取 card_a'
})

﻿await check('RO-13', '入房摘要：节选最近消息，私密只显示 ***', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '摘要', participants: ['card_a', 'card_b'], nowMs: T0 })
  postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '第一句', nowMs: T0 })
  postMessage(e.dir, { roomId: room.id, sender: { kind: 'card', id: 'card_a' }, text: '悄悄话', visibility: 'private_between', to: ['card_b'], nowMs: T0 + 1000 })
  postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '最后一句', nowMs: T0 + 2000 })
  const s = summarizeForNewcomer(e.dir, room.id, { max: 6 })
  assert(s.ok, '应成功')
  assert(s.text.includes('第一句') && s.text.includes('最后一句'), '应含公开消息')
  assert(!s.text.includes('悄悄话'), '私密不得泄露')
  assert(s.text.includes('***'), '私密应显示遮蔽')
  e.cleanup()
  return `节选 ${s.count} 条`
})

﻿await check('RO-14', '参与者映射：卡 id → 绑定会话 agent；未绑定返回 null', async () => {
  const cards = [{ id: 'card_a', sessionId: 'sess_a' }, { id: 'card_b', sessionId: null }]
  const agents = { get: (sid) => (sid === 'sess_a' ? { followup() {} } : null) }
  const a = resolveAgentTarget('card_a', { cards, agents })
  eq(a.sessionId, 'sess_a', '应解析到绑定会话')
  assert(a.agent, '应拿到 agent')
  const b = resolveAgentTarget('card_b', { cards, agents })
  eq(b.sessionId, null, '未绑定应为 null')
  eq(b.agent, null, '未绑定无 agent')
  const c = resolveAgentTarget('card_x', { cards, agents })
  eq(c.sessionId, null, '未知卡也是 null')
  return '绑定 / 未绑定 / 未知 三种都对'
})

﻿await check('RO-15', '从宿主 session/event 取回复文本：只拼 text 块', async () => {
  const ev = { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '嗯。' }, { type: 'tool-call', id: 'x' }, { type: 'text', text: '知道了。' }] } } }
  eq(assistantTextOf(ev), '嗯。知道了。', '只拼 text')
  eq(assistantTextOf({ type: 'turn/end', data: {} }), '', '其他事件不取')
  eq(assistantTextOf(null), '', '空值安全')
  return '形状对'
})

﻿await check('RO-16', '删房：房间与消息一起删', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '要删的', participants: ['card_a'], nowMs: T0 })
  postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '留个念', nowMs: T0 })
  const r = deleteRoom(e.dir, room.id)
  assert(r.ok, '应成功')
  eq(r.removedMessages, 1, '应删 1 条消息')
  eq(getRoom(e.dir, room.id), null, '房间应不存在')
  eq(listRooms(e.dir).length, 0, '列表应为空')
  e.cleanup()
  return '删 1 条消息'
})

await check('RO-17', '参与者：去重、可增可减', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '参与者', participants: ['card_a'], nowMs: T0 })
  const r1 = setParticipants(e.dir, room.id, ['card_a', 'card_b', 'card_b'])
  eq(r1.room.participants.join(','), 'card_a,card_b', '应去重')
  const r2 = setParticipants(e.dir, room.id, ['card_b'])
  eq(r2.room.participants.join(','), 'card_b', '应可减')
  e.cleanup()
  return '增/减/去重'
})

﻿await check('RO-18', '房间选项：自动接力必须配轮次上限', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '选项', participants: ['card_a'], nowMs: T0 })
  const bad = setRoomOptions(e.dir, room.id, { auto: true })
  eq(bad.ok, false, '没上限应拒绝')
  eq(bad.reason, 'auto_requires_cap', '原因')
  const ok = setRoomOptions(e.dir, room.id, { auto: true, cap: 3 })
  assert(ok.ok, '给上限应成功')
  eq(ok.room.auto, true, 'auto 开')
  eq(ok.room.cap, 3, 'cap 3')
  e.cleanup()
  return '无上限拒绝 / 有上限通过'
})

﻿await check('RO-19', '只允许已绑定会话的卡进房间（未绑定被滤掉）', async () => {
  const cards = [
    { id: 'card_a', sessionId: 's1' },
    { id: 'card_b', sessionId: null },
    { id: 'card_c', sessionId: 's2' },
  ]
  const out = boundOnly(['card_a', 'card_b', 'card_a', 'card_c'], cards)
  eq(out.join(','), 'card_a,card_c', '应去掉未绑定并去重')
  eq(boundOnly(['card_b'], cards).length, 0, '全未绑定 → 空')
  return 'a,c 两个'
})

﻿await check('RO-20', 'attachRoom：把卡聊天升级成同聊房间，重复调用改参与者', async () => {
  const e = env()
  const a = attachRoom(e.dir, { sessionId: 'sess-x', cardId: 'card_a', participants: ['card_a', 'card_b'] })
  assert(a.ok, '应成功')
  eq(a.room.sessionId, 'sess-x', '挂会话')
  eq(a.room.sessionCardId, 'card_a', '当前卡')
  eq(a.room.participants.join(','), 'card_a,card_b', '参与者')
  const b = attachRoom(e.dir, { sessionId: 'sess-x', participants: ['card_a'] })
  eq(b.room.participants.join(','), 'card_a', '重复调用应更新')
  eq(roomOfSession(e.dir, 'sess-x').id, a.room.id, '按会话能找回')
  e.cleanup()
  return '升级 + 改人 + 按会话找'
})

﻿await check('RO-21', '点名：只有被点名的卡收到消息', async () => {
  const names = { card_a: '小樱', card_b: '澪' }
  const who = (id) => names[id]
  eq(pickAddressed('小樱，早上好', ['card_a', 'card_b'], who).join(','), 'card_a', '开头名字')
  eq(pickAddressed('@澪 在么', ['card_a', 'card_b'], who).join(','), 'card_b', '@名字')
  eq(pickAddressed('大家早上好', ['card_a', 'card_b'], who).length, 0, '没点名 → 空（投给所有人）')
  eq(pickAddressed('我想找小樱', ['card_a', 'card_b'], who).length, 0, '不在开头不算点名')
  return '点名/不点名 都对'
})

﻿await check('RO-22', '房间别名：可点名、清洗为数组', async () => {
  const names = { card_a: '澪' }
  const aliases = { card_a: ['小澪', '阿澪'] }
  const who = (id) => [names[id], ...(aliases[id] ?? [])]
  eq(pickAddressed('阿澪，在么', ['card_a', 'card_b'], who).join(','), 'card_a', '别名可点名')
  eq(pickAddressed('@小澪 早', ['card_a'], who).join(','), 'card_a', '@别名')
  eq(pickAddressed('澪，早', ['card_a'], who).join(','), 'card_a', '本名仍可')
  const cleaned = cleanAliases({ a: '阿澪,小澪、澪酱', b: [], c: ['x'.repeat(30)] })
  eq(cleaned.a.length, 3, '逗号/顿号切分')
  eq(cleaned.c[0].length, 20, '单个别名截到 20 字')
  assert(!('b' in cleaned), '空别名不保留')
  return '别名点名 + 清洗'
})

﻿await check('RO-23', '自动接力冷却：冷却期内不再互投', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '冷却', participants: ['card_a', 'card_b'], auto: true, cap: 5, cooldownMs: 60000, nowMs: T0 })
  const first = autoRelay(e.dir, room.id, { cardId: 'card_a', text: '第一句', sender: { kind: 'card', id: 'card_a' } }, { nowMs: T0 })
  assert(first.ok, '第一句应投：' + JSON.stringify(first).slice(0, 120))
  const blocked = autoRelay(e.dir, room.id, { cardId: 'card_a', text: '第二句', sender: { kind: 'card', id: 'card_a' } }, { nowMs: T0 + 1000 })
  eq(blocked.ok, false, '冷却期应拒绝')
  eq(blocked.reason, 'cooldown', '原因')
  const later = autoRelay(e.dir, room.id, { cardId: 'card_a', text: '第三句', sender: { kind: 'card', id: 'card_a' } }, { nowMs: T0 + 61000 })
  assert(later.ok, '冷却过后应放行')
  e.cleanup()
  return '冷却生效'
})

﻿await check('RO-24', '旧「房间 HH:mm」名字读出来自动归一为聊天广场', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '房间 21:49', participants: [] })
  eq(listRooms(e.dir)[0].name, '聊天广场', '列表应为聊天广场')
  eq(getRoom(e.dir, room.id).name, '聊天广场', '详情应为聊天广场')
  e.cleanup()
  return '旧名归一'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 房间中继验收（P5 最小闭环）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
