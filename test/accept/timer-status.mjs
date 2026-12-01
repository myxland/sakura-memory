#!/usr/bin/env node
/**
 * v42 清单 34：定时器可观测性（lib/ops/timer-status.js）。
 *
 * 全部用假时钟 + 假 setInterval，不产生真实等待，也不依赖宿主。
 * 语义：skip（未执行）不得计入 pass；failure 必须留下 lastError。
 */
import {
  TIMER_LIMITS,
  createTimerRegistry,
  createTimerStatus,
  findStaleTimers,
  nextTickAt,
  normalizeIntervalMs,
  observeTimerTick,
  recordTimerTick,
  sanitizeTimerError,
  snapshotTimerStatus,
  startObservedInterval,
} from '../../lib/ops/timer-status.js'

let pass = 0
let fail = 0
const check = async (name, fn) => {
  try {
    await fn()
    pass += 1
    console.log(`- ✅ ${name}`)
  } catch (error) {
    fail += 1
    console.log(`- ❌ ${name}：${error.message}`)
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (actual, expected, m) => {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${m}: 期望 ${b}，实际 ${a}`)
}

const START = Date.parse('2026-11-30T12:00:00+08:00')

function fakeClock(start = START) {
  let ms = start
  const now = () => ms
  now.advance = (delta) => {
    ms += delta
    return ms
  }
  now.set = (value) => {
    ms = value
    return ms
  }
  return now
}

function fakeTimers() {
  let seq = 0
  const jobs = new Map()
  return {
    jobs,
    setInterval(fn, ms) {
      const handle = {
        id: ++seq,
        fn,
        ms,
        unrefs: 0,
        unref() {
          this.unrefs += 1
        },
      }
      jobs.set(handle.id, handle)
      return handle
    },
    clearInterval(handle) {
      if (handle && jobs.has(handle.id)) jobs.delete(handle.id)
    },
  }
}

await check('TS-1 间隔收敛：非法值回退、过小/过大夹取、四舍五入', () => {
  eq(normalizeIntervalMs(60000), 60000, '正常值不变')
  eq(normalizeIntervalMs(10), TIMER_LIMITS.minIntervalMs, '过小夹到 50')
  eq(normalizeIntervalMs(99 * 60 * 60 * 1000), TIMER_LIMITS.maxIntervalMs, '过大夹到 1h')
  eq(normalizeIntervalMs('1500.6'), 1501, '字符串数字四舍五入')
  eq(normalizeIntervalMs(null), TIMER_LIMITS.defaultIntervalMs, 'null 回退 60s')
  eq(normalizeIntervalMs(0), TIMER_LIMITS.defaultIntervalMs, '0 回退 60s')
  eq(normalizeIntervalMs(NaN), TIMER_LIMITS.defaultIntervalMs, 'NaN 回退 60s')
  eq(normalizeIntervalMs(undefined, 5000), 5000, '自定义 fallback')
})

await check('TS-2 初始快照：lastTick 为空、nextTick = startedAt + interval、counts 全 0', () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'learn', intervalMs: 60000, now: clock })
  const snap = snapshotTimerStatus(status, { now: clock })
  eq(snap.name, 'learn', 'name')
  eq(snap.intervalMs, 60000, 'interval')
  eq(snap.lastTick, null, 'lastTick')
  eq(snap.lastError, null, 'lastError')
  eq(snap.counts, { ticks: 0, success: 0, failure: 0, skipped: 0, overlap: 0 }, 'counts')
  eq(snap.nextTick, new Date(START + 60000).toISOString(), 'nextTick')
  eq(snap.startedAt, new Date(START).toISOString(), 'startedAt')
  eq(snap.running, true, 'running')
})

await check('TS-3 成功 tick：lastTick/nextTick 推进、ticks/success/lastDuration 记录', async () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'drain', intervalMs: 60000, now: clock })
  const tick = observeTimerTick(status, async () => {
    clock.advance(25)
    return 'ok'
  }, { now: clock })
  clock.advance(60000)
  const out = await tick()
  assert(out.ok && out.result === 'ok', JSON.stringify(out))
  const snap = snapshotTimerStatus(status, { now: clock })
  eq(snap.counts.ticks, 1, 'ticks')
  eq(snap.counts.success, 1, 'success')
  eq(snap.counts.failure, 0, 'failure')
  eq(snap.lastTickMs, START + 60000, 'lastTick 是 tick 开始时间')
  eq(snap.lastDurationMs, 25, 'duration')
  eq(snap.nextTickMs, START + 120000, 'nextTick = lastTick + interval')
  assert(snap.lastTick && !Number.isNaN(Date.parse(snap.lastTick)), 'lastTick 是 ISO')
})

await check('TS-4 失败 tick：failure 计数 + lastError，且不向调用方抛错', async () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'learn', intervalMs: 60000, now: clock })
  const tick = observeTimerTick(status, async () => {
    throw new Error('model_unavailable: 502')
  }, { now: clock })
  const out = await tick()
  assert(out.ok === false, JSON.stringify(out))
  assert(out.error.includes('model_unavailable'), JSON.stringify(out))
  const snap = snapshotTimerStatus(status, { now: clock })
  eq(snap.counts.ticks, 1, 'ticks')
  eq(snap.counts.failure, 1, 'failure')
  eq(snap.lastError, 'model_unavailable: 502', 'lastError')
  assert(snap.lastErrorAt, 'lastErrorAt 记录时间')
  eq(status.inFlight, false, 'inFlight 复位')
})

await check('TS-5 重入：上一次未结束时到点记为 overlap，不并发执行', async () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'learn', intervalMs: 1000, now: clock })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const tick = observeTimerTick(status, async () => {
    await gate
    return 'done'
  }, { now: clock })
  const first = tick()
  clock.advance(10)
  const second = await tick()
  assert(second.ok === false && second.skipped === true && second.reason === 'overlap', JSON.stringify(second))
  release()
  const firstOut = await first
  assert(firstOut.ok === true, JSON.stringify(firstOut))
  eq(status.counts, { ticks: 1, success: 1, failure: 0, skipped: 1, overlap: 1 }, 'counts')
  eq(status.lastSkipReason, 'overlap', 'lastSkipReason')
})

await check('TS-6 stop：清掉真实句柄、之后 tick 记 skipped、nextTick 为 null', async () => {
  const clock = fakeClock()
  const timers = fakeTimers()
  const entry = startObservedInterval({ name: 'learn', intervalMs: 60000, run: async () => 'ok', now: clock, timers })
  eq(timers.jobs.size, 1, '已登记一个 interval')
  const stopped = entry.stop()
  assert(stopped.ok === true, JSON.stringify(stopped))
  eq(timers.jobs.size, 0, 'stop 后无句柄')
  const status = entry.status
  eq(status.stopped, true, 'stopped')
  await entry.tickNow()
  eq(status.counts.skipped, 1, 'stop 后 tick 记 skipped')
  eq(status.counts.ticks, 0, 'stop 后不算执行')
  eq(status.lastSkipReason, 'stopped', 'reason')
  const snap = entry.snapshot()
  eq(snap.stopped, true, 'snapshot.stopped')
  eq(snap.nextTick, null, 'stop 后 nextTick 为 null')
  const again = entry.stop()
  eq(again.alreadyStopped, true, '重复 stop 幂等')
})

await check('TS-7 nextTick 不漂移：按 tick 开始时间推进，而不是按完成时间', () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'drain', intervalMs: 60000, now: clock, startedAt: START })
  clock.set(START + 60000)
  recordTimerTick(status, { atMs: clock(), ok: true, durationMs: 5000 })
  eq(nextTickAt(status), START + 120000, 'nextTick = tick 开始 + interval')
})

await check('TS-8 lastError 压缩为单行并截断到 300 字符', () => {
  const long = '第一行\n第二行\t带制表符 ' + 'x'.repeat(1000)
  const text = sanitizeTimerError(new Error(long))
  assert(!text.includes('\n'), '不含换行')
  assert(!text.includes('\t'), '不含制表符')
  assert(text.length <= TIMER_LIMITS.maxErrorLength, '长度 ' + text.length)
  eq(sanitizeTimerError('plain'), 'plain', '字符串原样')
  assert(sanitizeTimerError({ code: 'E_X' }).includes('E_X'), '对象 JSON 化')
})

await check('TS-9 startObservedInterval：注入假定时器、unref 一次、间隔被收敛', () => {
  const clock = fakeClock()
  const timers = fakeTimers()
  const entry = startObservedInterval({ name: 'learn', intervalMs: 10, run: async () => 'ok', now: clock, timers })
  eq(entry.intervalMs, 50, '间隔收敛到 50')
  const handle = [...timers.jobs.values()][0]
  assert(handle && handle.ms === 50, '假 setInterval 的间隔')
  eq(handle.unrefs, 1, 'unref 调用一次')
  assert(typeof entry.tickNow === 'function' && typeof entry.snapshot === 'function', '返回可观测入口')
})

await check('TS-10 假定时器触发：回调执行 run 并记成功', async () => {
  const clock = fakeClock()
  const timers = fakeTimers()
  let ran = 0
  const entry = startObservedInterval({ name: 'drain', intervalMs: 60000, run: async () => { ran += 1 }, now: clock, timers })
  const handle = [...timers.jobs.values()][0]
  handle.fn()
  await new Promise((resolve) => setImmediate(resolve))
  eq(ran, 1, 'run 执行一次')
  eq(entry.status.counts.success, 1, '回调触发后记成功')
  eq(entry.snapshot().lastTickMs, START, 'lastTick 记录')
})

await check('TS-11 登记表：按名字去重、list 排序、snapshot 返回全部快照', () => {
  const clock = fakeClock()
  const timers = fakeTimers()
  const registry = createTimerRegistry({ now: clock })
  const learn = startObservedInterval({ name: 'learn', intervalMs: 60000, run: async () => {}, now: clock, timers })
  const drain = startObservedInterval({ name: 'channel-drain', intervalMs: 30000, run: async () => {}, now: clock, timers })
  registry.register(learn)
  registry.register(drain)
  eq(registry.list(), ['channel-drain', 'learn'], 'list 排序')
  assert(registry.get('learn') === learn, 'get 返回登记项')
  const snaps = registry.snapshot()
  eq(snaps.map((s) => s.name), ['channel-drain', 'learn'], 'snapshot 排序')
  assert(registry.unregister('learn') === true, 'unregister')
  eq(registry.list(), ['channel-drain'], '删除后')
  registry.clear()
  eq(registry.snapshot(), [], 'clear')
})

await check('TS-12 手工 skip：只进 skipped，不进 failure，不伪造成功', () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'drain', intervalMs: 60000, now: clock })
  recordTimerTick(status, { atMs: clock(), skipped: true, reason: 'auto_drain_disabled' })
  eq(status.counts, { ticks: 0, success: 0, failure: 0, skipped: 1, overlap: 0 }, 'counts')
  eq(status.lastSkipReason, 'auto_drain_disabled', 'reason')
  eq(status.lastError, null, 'skip 不产生 lastError')
  eq(snapshotTimerStatus(status, { now: clock }).lastTick, null, 'skip 不算 tick')
})

await check('TS-13 onError：失败时回调收到原始错误（报警用），不影响 lastError', async () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'learn', intervalMs: 60000, now: clock })
  const seen = []
  const tick = observeTimerTick(status, async () => {
    throw new Error('boom')
  }, { now: clock, onError: (error) => seen.push(error.message) })
  await tick()
  eq(seen, ['boom'], 'onError 收到错误')
  eq(snapshotTimerStatus(status, { now: clock }).lastError, 'boom', 'lastError 仍在')
})

await check('TS-14 僵尸定时器：超过 3 倍 interval 未 tick 才报，已停止的不报', () => {
  const clock = fakeClock()
  const alive = createTimerStatus({ name: 'learn', intervalMs: 60000, now: clock })
  const dead = createTimerStatus({ name: 'channel-drain', intervalMs: 60000, now: clock })
  const fresh = createTimerStatus({ name: 'fresh', intervalMs: 60000, now: clock })
  const stopped = createTimerStatus({ name: 'old', intervalMs: 60000, now: clock })
  recordTimerTick(dead, { atMs: START, ok: true })
  stopped.stopped = true
  clock.advance(60000 * 4)
  recordTimerTick(fresh, { atMs: clock(), ok: true })
  const snapshots = [alive, dead, fresh, stopped].map((s) => snapshotTimerStatus(s, { now: clock }))
  const stale = findStaleTimers(snapshots, { nowMs: clock() })
  eq(stale.map((s) => s.name), ['learn', 'channel-drain'], '两个超时（都没有近期 tick）')
  eq(stale.filter((s) => s.name === 'old'), [], '已停止的不报')
  eq(stale.filter((s) => s.name === 'fresh'), [], '刚 tick 过的不报（自定义时间点）')
  const threshold = findStaleTimers(snapshots, { nowMs: clock(), staleAfterMs: 60000 * 10 })
  eq(threshold, [], '阈值放大后不报')
})

await check('TS-15 快照纯 JSON：可序列化、无函数、ISO 时间可解析', () => {
  const clock = fakeClock()
  const status = createTimerStatus({ name: 'learn', intervalMs: 60000, now: clock })
  recordTimerTick(status, { atMs: clock(), ok: false, error: new Error('x') })
  const snap = snapshotTimerStatus(status, { now: clock })
  const round = JSON.parse(JSON.stringify(snap))
  eq(round.counts, snap.counts, 'counts 往返一致')
  assert(typeof snap.lastTick === 'string' && !Number.isNaN(Date.parse(snap.lastTick)), 'lastTick ISO')
  assert(typeof snap.nextTick === 'string' && !Number.isNaN(Date.parse(snap.nextTick)), 'nextTick ISO')
  assert(!JSON.stringify(snap).includes('function'), '无函数')
})

await check('TS-16 供 drain/learn 接入的形状：status 里有 lastTick/nextTick/lastError/counts', () => {
  const clock = fakeClock()
  const timers = fakeTimers()
  const entry = startObservedInterval({ name: 'channel-drain', intervalMs: 60000, run: async () => {}, now: clock, timers })
  const status = entry.status
  for (const key of ['lastTickAt', 'lastError', 'counts']) assert(key in status, `status 缺 ${key}`)
  const snap = entry.snapshot()
  for (const key of ['lastTick', 'nextTick', 'lastError', 'counts']) assert(key in snap, `snapshot 缺 ${key}`)
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
