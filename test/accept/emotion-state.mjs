#!/usr/bin/env node
/**
 * 状态层验收（EM 系列，P3）。
 * 验证：三层衰减、事件推动、余震、疤、表达无裸数字、确定性。
 * 用法：node test/accept/emotion-state.mjs
 */
import { EMOTION_LAYERS, emptyState, advance, applyEvent, addScar, describeLayers } from '../../lib/persona/state.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`) }
const near = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error(`${m}: 期望约 ${b}，实际 ${a}`) }

const T0 = Date.parse('2026-11-19T12:00:00+08:00')

await check('EM-1', '三层衰减：各层按半衰期回落', async () => {
  let s = emptyState(T0)
  s = applyEvent(s, { deltas: { pleasure: 4 }, nowMs: T0 }).state
  const after40 = advance(s, T0 + EMOTION_LAYERS.primary)
  near(after40.layers.primary.pleasure, 2, 0.5, 'primary 40 分钟后约一半')
  const bg = { ...s, layers: { ...s.layers, background: { ...s.layers.background, pleasure: 4 } } }
  const after16h = advance(bg, T0 + EMOTION_LAYERS.background)
  near(after16h.layers.background.pleasure, 2, 0.5, 'background 16 小时约一半')
  return 'primary/background 半衰期正确'
})

await check('EM-2', '事件推动：只进 primary，高冲击留余震', async () => {
  let s = emptyState(T0)
  const r1 = applyEvent(s, { deltas: { pleasure: 5 }, nowMs: T0 })
  eq(r1.aftershock, false, '小冲击不余震')
  eq(r1.state.layers.primary.pleasure, 5, 'primary +5')
  eq(r1.state.layers.background.pleasure, 0, 'background 不动')
  const r2 = applyEvent(s, { deltas: { pleasure: 10 }, nowMs: T0 })
  eq(r2.aftershock, true, '大冲击应余震')
  assert(Number(r2.state.aftershock.until) > T0, '余震有结束时间')
  return '小事件 / 余震'
})

await check('EM-3', '疤：不衰减的基线位移', async () => {
  let s = emptyState(T0)
  s = addScar(s, { dim: 'connection', delta: 10, nowMs: T0 }).state
  const far = advance(s, T0 + 30 * 24 * 3600 * 1000)
  near(far.layers.background.connection, 10, 1, '疤不衰减')
  return '疤保留'
})

await check('EM-4', '表达：翻成人话，不含裸数字', async () => {
  let s = emptyState(T0)
  s = applyEvent(s, { deltas: { pleasure: 20, connection: 10 }, nowMs: T0 }).state
  const text = describeLayers(s)
  assert(text.length > 0, '应有描述')
  assert(!/\d/.test(text), '不应含数字：' + text)
  return text.slice(0, 40)
})

await check('EM-5', '确定性：同输入同输出', async () => {
  const s = emptyState(T0)
  const a = advance(applyEvent(s, { deltas: { arousal: 8 }, nowMs: T0 }).state, T0 + 3600 * 1000)
  const b = advance(applyEvent(s, { deltas: { arousal: 8 }, nowMs: T0 }).state, T0 + 3600 * 1000)
  eq(JSON.stringify(a), JSON.stringify(b), '两次计算结果一致')
  return '可复算'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 状态层验收（EM）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
