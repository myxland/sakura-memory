#!/usr/bin/env node
/**
 * 情绪 → 表达参数验收（EM 系列，D-045）。
 *
 * 设计依据：§1.2 判据 4「有脾气」——情绪影响表达参数，并且**可观测**（句长/语气词/主动性）。
 * 本实现**不存情绪状态**，从 7 天内的事件推导；只影响呈现，不影响安全/权限/召回准入。
 *
 * 用法：node test/accept/mood.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { deriveMood, expressionOf, moodLine, MOOD_WINDOW_MS } from '../../lib/self/mood.js'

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
const ev = (type, at) => ({ type, created_at: new Date(at).toISOString() })

await check('EM-1', '没有事件 → 平静（mid / 句长正常 / 语气词正常 / 主动性 1.0）', async () => {
  const m = deriveMood({ events: [], nowMs: T0 })
  eq(m.valence, 0, 'valence')
  eq(m.arousal, 0, 'arousal')
  const e = expressionOf(m)
  eq(e.band, 'mid', 'band')
  eq(e.sentence, 'normal', '句长')
  eq(e.particles, 'normal', '语气词')
  eq(e.initiative, 1, '主动性')
  return '中性默认'
})

await check('EM-2', '正向事件多 → high 档（语气词多、主动性 > 1）', async () => {
  const events = [ev('utterance', T0 - 1000), ev('utterance', T0 - 2000), ev('reunion', T0 - 3000)]
  const m = deriveMood({ events, nowMs: T0 })
  assert(m.valence > 0.3, `valence 应 >0.3：${m.valence}`)
  const e = expressionOf(m)
  eq(e.band, 'high', 'band')
  eq(e.particles, 'rich', '语气词')
  assert(e.initiative > 1, `主动性应 >1：${e.initiative}`)
  return `valence=${m.valence} band=high initiative=${e.initiative}`
})

await check('EM-3', '负向事件多 → low 档（句子更短、语气词少、主动性 < 1）', async () => {
  const events = [ev('refusal', T0 - 1000), ev('scar_candidate', T0 - 2000), ev('user_correction', T0 - 3000)]
  const m = deriveMood({ events, nowMs: T0 })
  assert(m.valence < -0.3, `valence 应 <-0.3：${m.valence}`)
  const e = expressionOf(m)
  eq(e.band, 'low', 'band')
  eq(e.sentence, 'short', '句长')
  eq(e.particles, 'minimal', '语气词')
  assert(e.initiative < 1, `主动性应 <1：${e.initiative}`)
  return `valence=${m.valence} band=low initiative=${e.initiative}`
})

await check('EM-4', '窗口：7 天外的事件不计入', async () => {
  const events = [ev('utterance', T0 - 8 * 86400e3), ev('refusal', T0 - 9 * 86400e3)]
  const m = deriveMood({ events, nowMs: T0 })
  eq(m.considered, 0, '窗口外不应计入')
  eq(m.valence, 0, 'valence 应回到 0')
  assert(MOOD_WINDOW_MS === 7 * 86400e3, '窗口常量应为 7 天')
  return '8/9 天前的事件被排除'
})

await check('EM-5', '互动密度抬高 arousal 与主动性（有上限）', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ev('utterance', T0 - (i + 1) * 60000))
  const m = deriveMood({ events: many, nowMs: T0 })
  eq(m.arousal, 1, '20 条互动应到上限 1')
  const e = expressionOf(m)
  assert(e.initiative <= 1.4, `主动性不得超上限：${e.initiative}`)
  assert(e.initiative > 1.2, `主动性应被抬高：${e.initiative}`)
  return `arousal=${m.arousal} initiative=${e.initiative}（≤1.4）`
})

await check('EM-6', 'report 暴露 mood/expression；状态卡含「现在心情」', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'em-6-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  mind.memory.remember({ text: '她喜欢草莓', gist: '草莓', salience: 0.9, sensitivity: 'normal', nowMs: T0 })
  mind.turn.end({ turnId: 'em-6-1', reply: '嗯，草莓。', delivered: true, nowMs: T0 + 1000 })
  const rep = mind.self.report({ nowMs: T0 + 2000 })
  const mood = rep.data?.mood
  assert(mood, 'report 应带 mood')
  assert(mood.expression && typeof mood.expression.initiative === 'number', 'report 应带 expression')
  const turn = mind.turn.begin({ text: '今天怎么样', nowMs: T0 + 3000 })
  const text = JSON.stringify(turn.data?.context ?? {})
  assert(text.includes('现在心情'), '状态卡应含「现在心情」')
  assert(text.includes('主动性×'), '状态卡应含主动性倍数')
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
  return `mood band=${mood.expression.band}；状态卡含心情行`
})

await check('EM-7', 'moodLine 输出稳定且短', async () => {
  const m = deriveMood({ events: [ev('refusal', T0 - 1000)], nowMs: T0 })
  const line = moodLine(m, expressionOf(m))
  assert(line.startsWith('现在心情：'), `格式：${line}`)
  assert([...line].length < 80, `应足够短：${[...line].length}`)
  return line
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 情绪 → 表达参数验收（D-045）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 180)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
