#!/usr/bin/env node
/**
 * 房间一致性与隐私验收（RC 系列，P6-3）。
 *
 * 验证：多轮不丢消息、说话人归属正确、私密消息在用户视图里全部遮蔽、
 *       群聊多参与者投递完整、轮次上限能阻断。
 *
 * 用法：node test/accept/room-consistency.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRoom, postMessage, viewForUser, getRoom, relayMessage, appendReply, takePending } from '../../lib/world/rooms.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-'))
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

await check('RC-1', '20 轮双人对话：消息不丢、顺序稳定', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '双人', participants: ['card_a', 'card_b'], nowMs: T0 })
  const delivered = []
  for (let i = 0; i < 20; i += 1) {
    const text = `第${i + 1}轮`
    const user = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text, nowMs: T0 + i * 2000 })
    assert(user.ok, `第 ${i + 1} 轮用户发言失败`)
    const r = relayMessage(e.dir, room.id, user.message, { agents: null, nowMs: T0 + i * 2000 + 500 })
    assert(r.ok, `第 ${i + 1} 轮投递失败`)
    delivered.push(...r.queued)
    const cardId = i % 2 === 0 ? 'card_a' : 'card_b'
    appendReply(e.dir, room.id, { cardId, text: `收到${i + 1}`, nowMs: T0 + i * 2000 + 900 })
  }
  const all = getRoom(e.dir, room.id).messages
  eq(all.length, 40, '应有 20 条用户 + 20 条回复')
  eq(all.filter((m) => m.sender.kind === 'user').length, 20, '用户消息 20')
  eq(all.filter((m) => m.sender.kind === 'card').length, 20, '卡回复 20')
  eq(all[38].text, '第20轮', '顺序稳定（倒数第二条是第 20 轮）')
  eq(all[39].text, '收到20', '最后一条是第 20 轮回复')
  eq(delivered.length, 40, '两条卡各收到 20 条（离线队列）')
  e.cleanup()
  return '40 条，顺序稳定'
})

await check('RC-2', '10 条私密消息：用户视图全遮蔽、原文全保留', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '私密', participants: ['card_a', 'card_b'], nowMs: T0 })
  for (let i = 0; i < 10; i += 1) {
    postMessage(e.dir, { roomId: room.id, sender: { kind: 'card', id: 'card_a' }, text: `悄悄话${i + 1}`, visibility: 'private_between', to: ['card_b'], nowMs: T0 + i * 1000 })
  }
  const view = viewForUser(getRoom(e.dir, room.id))
  eq(view.messages.length, 10, '10 条')
  assert(view.messages.every((m) => m.text === '***' && m.masked === true), '用户视图应全部遮蔽')
  assert(!JSON.stringify(view).includes('悄悄话'), '视图不得泄露原文')
  const raw = getRoom(e.dir, room.id).messages
  assert(raw.every((m, i) => m.text === `悄悄话${i + 1}`), '原文应完整保留')
  e.cleanup()
  return '10/10 遮蔽；原文 10'
})

await check('RC-3', '说话人归属：20 条回复的 card id 与轮次一致', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '归属', participants: ['card_a', 'card_b'], nowMs: T0 })
  for (let i = 0; i < 20; i += 1) {
    appendReply(e.dir, room.id, { cardId: i % 2 === 0 ? 'card_a' : 'card_b', text: `r${i}`, nowMs: T0 + i * 1000 })
  }
  const replies = getRoom(e.dir, room.id).messages
  eq(replies.length, 20, '20 条回复')
  for (let i = 0; i < 20; i += 1) {
    eq(replies[i].sender.id, i % 2 === 0 ? 'card_a' : 'card_b', `第 ${i} 条归属`)
  }
  e.cleanup()
  return '20/20 归属正确'
})

await check('RC-4', '群聊：3 人房 10 轮，每轮投给其余全部参与者', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '群', participants: ['card_a', 'card_b', 'card_c'], nowMs: T0 })
  for (let i = 0; i < 10; i += 1) {
    const user = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: `群${i}`, nowMs: T0 + i * 1000 })
    const r = relayMessage(e.dir, room.id, user.message, { agents: null, nowMs: T0 + i * 1000 + 100 })
    assert(r.ok, `第 ${i} 轮投递失败`)
    eq(r.queued.length, 3, `第 ${i} 轮应投 3 人`)
  }
  const pending = takePending(e.dir, room.id, 'card_c')
  eq(pending.messages.length, 10, 'card_c 离线应收到 10 条')
  e.cleanup()
  return '10 轮 × 3 人'
})

await check('RC-5', '轮次上限：cap=5 时第 6 次中继被拒', async () => {
  const e = env()
  const { room } = createRoom(e.dir, { name: '上限', participants: ['card_a', 'card_b'], cap: 5, nowMs: T0 })
  const msg = postMessage(e.dir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: '开始', nowMs: T0 })
  for (let i = 0; i < 5; i += 1) {
    const r = relayMessage(e.dir, room.id, msg.message, { agents: null, nowMs: T0 + i * 1000 })
    assert(r.ok, `第 ${i + 1} 次应成功：${r.reason}`)
  }
  const over = relayMessage(e.dir, room.id, msg.message, { agents: null, nowMs: T0 + 9000 })
  eq(over.ok, false, '第 6 次应被拒')
  eq(over.reason, 'round_cap_reached', '原因')
  e.cleanup()
  return '5 次后阻断'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 房间一致性与隐私验收（P6-3）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
