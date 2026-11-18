#!/usr/bin/env node
/**
 * 承诺实体验收（PR 系列，D-048）。
 *
 * 用法：node test/accept/promises.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { layout } from '../../lib/sys/paths.js'
import { readEvents } from '../../lib/self/eventlog.js'
import { promiseSummary } from '../../lib/self/promises.js'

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

function freshEnv(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pr-${label}-`))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
    dataDir,
    mind,
    events: () => readEvents(layout(dataDir).events).events,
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

await check('PR-1', '立承诺：写入投影表 + 事件流（refs 指回 id）', async () => {
  const env = freshEnv('1')
  const r = env.mind.self.promise({ text: '周六陪你去图书室', dueAt: T0 + 2 * 86400e3, nowMs: T0 })
  assert(r.ok, `立承诺应成功：${JSON.stringify(r)}`)
  assert(r.data.id, '应返回 id')
  const row = env.mind.db.prepare('SELECT text, state, due_at FROM promises WHERE id = ?').get(r.data.id)
  assert(row, '投影表应有这行')
  eq(row.state, 'open', '初始状态')
  eq(row.text, '周六陪你去图书室', '正文')
  const evs = env.events().filter((e) => e.type === 'promise')
  eq(evs.length, 1, '应有 1 条 promise 事件')
  assert(Array.isArray(evs[0].refs) && evs[0].refs[0] === r.data.id, 'refs 应指回承诺 id')
  eq(evs[0].note, 'made', 'note=made')
  env.cleanup()
  return `id=${r.data.id}；事件 note=made`
})

await check('PR-2', '未完成列表：按截止时间升序，无截止排最后', async () => {
  const env = freshEnv('2')
  env.mind.self.promise({ text: '没截止的一条', nowMs: T0 })
  env.mind.self.promise({ text: '晚的那条', dueAt: T0 + 3 * 86400e3, nowMs: T0 + 1 })
  env.mind.self.promise({ text: '早的那条', dueAt: T0 + 86400e3, nowMs: T0 + 2 })
  const r = env.mind.self.promises({ state: 'open' })
  const texts = r.data.items.map((x) => x.text)
  eq(texts[0], '早的那条', '最早的在前')
  eq(texts[1], '晚的那条', '其次')
  eq(texts[2], '没截止的一条', '无截止排最后')
  const limited = env.mind.self.promises({ state: 'open', limit: 1 })
  eq(limited.data.items.length, 1, 'limit 生效')
  env.cleanup()
  return texts.join(' → ')
})

await check('PR-3', '结算：kept 终态；重复结算被拒；非法状态被拒', async () => {
  const env = freshEnv('3')
  const a = env.mind.self.promise({ text: '会兑现的承诺', nowMs: T0 })
  const b = env.mind.self.promise({ text: '会食言的承诺', nowMs: T0 })
  const s1 = env.mind.self.settlePromise({ id: a.data.id, state: 'kept', nowMs: T0 + 1000 })
  eq(s1.data.to, 'kept', '应结算为 kept')
  let threw = null
  try {
    env.mind.self.settlePromise({ id: a.data.id, state: 'broken', nowMs: T0 + 2000 })
  } catch (error) {
    threw = error
  }
  assert(threw, '重复结算应报错')
  threw = null
  try {
    env.mind.self.settlePromise({ id: b.data.id, state: 'whatever' })
  } catch (error) {
    threw = error
  }
  assert(threw, '非法状态应报错')
  const s2 = env.mind.self.settlePromise({ id: b.data.id, state: 'broken', nowMs: T0 + 3000 })
  eq(s2.data.to, 'broken', '应结算为 broken')
  const evs = env.events().filter((e) => e.type === 'promise')
  assert(evs.some((e) => e.note === 'kept'), '应有 kept 事件')
  assert(evs.some((e) => e.note === 'broken'), '应有 broken 事件')
  env.cleanup()
  return 'kept / broken 都留痕；重复与非法被拒'
})

await check('PR-4', '装配状态卡里能看到未完成的承诺', async () => {
  const env = freshEnv('4')
  env.mind.self.promise({ text: '周三前把书还给你', dueAt: T0 + 86400e3, nowMs: T0 })
  const turn = env.mind.turn.begin({ text: '今天下午去图书室吗', nowMs: T0 })
  const d = turn.data ?? turn
  assert(d, '回合应返回结果')
  // 装配后的上下文在 data.context 里（prefix 段包含状态卡）
  const all = JSON.stringify(d.context ?? {}) + '\n' + JSON.stringify(d.snapshot ?? '')
  assert(all.includes('答应过'), `装配里应出现承诺段：${all.slice(0, 200)}`)
  assert(all.includes('周三前把书还给你'), '应含承诺正文')
  env.cleanup()
  return '状态卡含「答应过：周三前把书还给你…」'
})

await check('PR-5', '汇总：open/kept/broken 计数正确', async () => {
  const env = freshEnv('5')
  const a = env.mind.self.promise({ text: 'A', nowMs: T0 })
  const b = env.mind.self.promise({ text: 'B', nowMs: T0 })
  env.mind.self.promise({ text: 'C', nowMs: T0 })
  env.mind.self.settlePromise({ id: a.data.id, state: 'kept', nowMs: T0 + 1 })
  env.mind.self.settlePromise({ id: b.data.id, state: 'broken', nowMs: T0 + 2 })
  const sum = promiseSummary(env.mind.db)
  eq(sum.open, 1, 'open')
  eq(sum.kept, 1, 'kept')
  eq(sum.broken, 1, 'broken')
  eq(sum.total, 3, 'total')
  const r = env.mind.self.promises({})
  eq(r.data.summary.total, 3, '接口里的汇总')
  env.cleanup()
  return JSON.stringify(sum)
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 承诺实体验收（D-048）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
