#!/usr/bin/env node
/**
 * 人格漂移验收（DR 系列，P4）。
 *
 * 验证：漂移生效并留痕（trait_history + 事件流）；单次/30 天预算；成长弧线；
 *       回滚；习惯累计。
 *
 * 用法：node test/accept/drift.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { applyDrift, traitHistory, revertTo, recordHabit, listHabits, autoDriftOnInput } from '../../lib/persona/drift.js'
import { getTraits } from '../../lib/persona/traits.js'
import { buildInjection } from '../../lib/index.js'
import { readEvents } from '../../lib/self/eventlog.js'
import { layout } from '../../lib/sys/paths.js'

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
function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `dr-${label}-`))
  const dataDir = path.join(root, 'd')
  const mind = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    mind,
    db: mind.db,
    eventsFile: layout(dataDir).events,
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
const valueOf = (db, dim = 'warmth') => Number(db.prepare('SELECT value FROM traits WHERE dim = ?').get(dim).value)

await check('DR-1', '漂移生效：值变了、历史有、事件流有', async () => {
  const e = env('1')
  const before = valueOf(e.db)
  const r = applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 2, evidence: 'ev-1', nowMs: T0 })
  assert(r.ok, `应成功：${JSON.stringify(r)}`)
  eq(r.to, before + 2, '目标值')
  eq(valueOf(e.db), before + 2, '落库值')
  const hist = traitHistory(e.db, { dim: 'warmth' })
  eq(hist.length, 1, '应有 1 条历史')
  const events = readEvents(e.eventsFile).events.filter((ev) => ev.type === 'drift')
  eq(events.length, 1, '事件流应有 drift')
  assert(/^warmth:\d+(\.\d+)?->\d+(\.\d+)?$/.test(String(events[0].note ?? '')), `note 应记 dim:from->to，实际 ${events[0].note}`)
  e.cleanup()
  return `50 → ${before + 2}；历史 1；事件 1`
})

await check('DR-2', '单次上限：delta 4 超过上限 3 → 拒绝', async () => {
  const e = env('2')
  const r = applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 4, nowMs: T0 })
  eq(r.ok, false, '应拒绝')
  eq(r.code, 'POLICY_DENIED', '错误码')
  eq(valueOf(e.db), 50, '值不变')
  e.cleanup()
  return '单次超限被拒'
})

await check('DR-3', '30 天预算：9 之后再加 3 超 10 → 拒绝', async () => {
  const e = env('3')
  e.db.prepare("UPDATE traits SET arc_lo = 0, arc_hi = 100 WHERE dim = 'warmth'").run()
  for (let i = 0; i < 3; i += 1) {
    const r = applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 3, nowMs: T0 + i * 1000 })
    assert(r.ok, `第 ${i + 1} 次应成功：${JSON.stringify(r)}`)
  }
  const over = applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 3, nowMs: T0 + 5000 })
  eq(over.ok, false, '第 4 次应超月预算')
  assert(String(over.reason).includes('30 天'), `原因：${over.reason}`)
  e.cleanup()
  return '3 次 9 → 第 4 次被拒'
})

await check('DR-4', '成长弧线：目标超出 [lo, hi] → 拒绝', async () => {
  const e = env('4')
  e.db.prepare("UPDATE traits SET arc_lo = 49, arc_hi = 51 WHERE dim = 'warmth'").run()
  const r = applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 2, nowMs: T0 })
  eq(r.ok, false, '应拒绝')
  assert(String(r.reason).includes('弧线'), `原因：${r.reason}`)
  e.cleanup()
  return '越出弧线被拒'
})

await check('DR-5', '回滚：回滚到漂移之前，值恢复', async () => {
  const e = env('5')
  const before = valueOf(e.db)
  applyDrift(e.db, { eventsFile: e.eventsFile, dim: 'warmth', delta: 2, nowMs: T0 + 1000 })
  eq(valueOf(e.db), before + 2, '先变')
  const rev = revertTo(e.db, { at: new Date(T0).toISOString(), nowMs: T0 + 2000 })
  assert(rev.ok, '回滚应成功')
  eq(rev.reverted, 1, '应回滚 1 条')
  eq(valueOf(e.db), before, '值恢复')
  e.cleanup()
  return '52 → 50'
})

await check('DR-6', '习惯：同 kind+key 累计次数', async () => {
  const e = env('6')
  recordHabit(e.db, { kind: 'topic', key: '樱花', nowMs: T0 })
  const r = recordHabit(e.db, { kind: 'topic', key: '樱花', nowMs: T0 + 1000 })
  eq(r.count, 2, '应累计到 2')
  const list = listHabits(e.db)
  eq(list.length, 1, '应一条')
  eq(Number(list[0].count), 2, '次数')
  e.cleanup()
  return '樱花 ×2'
})

await check('DR-7', '自动漂移：关键词触发、小步长、10 分钟冷却', async () => {
  const e = env('7')
  const before = Number(getTraits(e.db).warmth?.value ?? 0)
  const r1 = autoDriftOnInput(e.db, { text: '谢谢你，你真温柔', nowMs: T0 })
  assert(r1.ok, '应触发自动漂移：' + JSON.stringify(r1).slice(0, 120))
  const after1 = Number(getTraits(e.db).warmth?.value ?? 0)
  assert(after1 > before, '温度应上升')
  const r2 = autoDriftOnInput(e.db, { text: '谢谢你，你真温柔', nowMs: T0 + 1000 })
  eq(r2.reason, 'cooldown', '冷却期应拒绝')
  const r3 = autoDriftOnInput(e.db, { text: '谢谢你', nowMs: T0 + 11 * 60 * 1000 })
  assert(r3.ok, '冷却过后应再触发')
  e.cleanup()
  return '自动漂移 + 冷却'
})

await check('DR-8', '习惯进入注入：常聊主题 + 常来时段', async () => {
  const e = env('8')
  recordHabit(e.db, { kind: 'time', key: '晚上', nowMs: T0 })
  recordHabit(e.db, { kind: 'topic', key: '樱花', nowMs: T0 })
  recordHabit(e.db, { kind: 'topic', key: '樱花', nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '樱花' })
  assert(String(inj.tail).includes('【习惯】'), '尾部应带习惯：' + String(inj.tail).slice(0, 200))
  assert(String(inj.tail).includes('樱花'), '常聊主题应出现')
  e.cleanup()
  return '习惯已注入'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人格漂移验收（P4）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
